#!/usr/bin/env bash
#
# Merge a pull request only if its checks actually passed.
#
# This exists because a red build reached main. The merge was run as:
#
#   gh pr checks 15 --watch | tail -2 && gh pr merge 15 --merge
#
# `gh pr checks` exits non-zero when a check fails, but piping it into `tail`
# replaces that with tail's own exit status, which is always 0. The `&&` saw
# success and merged, while the word "fail" was printed on screen.
#
# The usual answer is a branch protection rule, so the platform refuses the
# merge regardless of what the client does. GitHub only offers that on private
# repositories under a paid plan, and this one is private and free — so the
# guard lives here instead. Enable branch protection and this script becomes
# redundant, which is the preferred outcome.
#
# Usage:  scripts/merge-if-green.sh <pr-number> [--squash|--merge|--rebase]
#
set -euo pipefail

PR="${1:?usage: merge-if-green.sh <pr-number> [--merge|--squash|--rebase]}"
METHOD="${2:---merge}"

echo "Waiting for checks on PR #${PR}…"

# No pipeline. The exit status has to be this command's own, so it is captured
# directly and the output is written to a file to be shown afterwards.
status_file="$(mktemp)"
trap 'rm -f "$status_file"' EXIT

set +e
gh pr checks "$PR" --watch --interval 20 >"$status_file" 2>&1
checks_rc=$?
set -e

tail -n 20 "$status_file"

if [ "$checks_rc" -ne 0 ]; then
  echo
  echo "REFUSING TO MERGE: checks on PR #${PR} did not pass (gh pr checks exited ${checks_rc})."
  exit 1
fi

# A pull request can be un-mergeable for reasons no check reports — a conflict,
# or a base branch that moved. Ask before merging rather than after failing.
mergeable="$(gh pr view "$PR" --json mergeable --jq .mergeable)"
if [ "$mergeable" = "CONFLICTING" ]; then
  echo
  echo "REFUSING TO MERGE: PR #${PR} conflicts with its base branch."
  exit 1
fi

echo
echo "Checks green. Merging PR #${PR} (${METHOD})…"
gh pr merge "$PR" "$METHOD"

state="$(gh pr view "$PR" --json state --jq .state)"
echo "PR #${PR} is now ${state}."
[ "$state" = "MERGED" ]
