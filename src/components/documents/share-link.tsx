"use client";

import * as React from "react";

import { Button, TextButton } from "@/components/ui";
import { createPublicLinkAction } from "@/lib/public-links/actions";

/**
 * "Copy a link your client can pay from" — the screen `createPublicLinkAction`
 * was built for and, until now, never called from. It mints a stateless,
 * tenant-safe `/pay/[token]` link (no row written, nothing to clean up) that
 * shows the recipient the invoice and lets them pay without an account. That
 * link is also where a business being invoiced first meets Finvoyce, so it is the
 * one control on the detail page that closes the growth loop.
 *
 * The action already guards `send_document` and refuses a draft, so this button
 * only appears where those hold; a failure still surfaces its message rather
 * than a dead button.
 */
export function ShareLink({ documentId }: { documentId: string }) {
  const [url, setUrl] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  const [copied, setCopied] = React.useState(false);

  const copy = React.useCallback(async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard denied (an insecure origin, or a browser that refuses without
      // a gesture it recognises). The link is on screen and selectable, so the
      // copy is a convenience, not the only way through.
    }
  }, []);

  const generate = () => {
    setError(null);
    startTransition(async () => {
      const result = await createPublicLinkAction(documentId, null);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setUrl(result.url);
      await copy(result.url);
    });
  };

  if (url) {
    return (
      <div className="flex flex-col gap-xs rounded-sm border border-hairline bg-canvas-parchment px-md py-sm">
        <p className="text-caption-strong text-ink">Payment link ready</p>
        <div className="flex flex-wrap items-center gap-sm">
          <input
            readOnly
            value={url}
            aria-label="Payment link"
            onFocus={(event) => event.currentTarget.select()}
            className="min-w-0 flex-1 rounded-sm border border-hairline bg-canvas px-sm py-xs text-caption text-ink"
          />
          <Button size="compact" onClick={() => copy(url)}>
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <p className="text-caption text-ink-muted-48">
          Anyone with this link can view and pay this invoice — no account needed.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-sm rounded-sm border border-hairline bg-canvas-parchment px-md py-sm">
      <p className="text-caption text-ink">
        Send your client a link to view and pay this invoice.
        <span className="text-ink-muted-80"> No account needed on their end.</span>
      </p>
      <div className="flex items-center gap-md">
        {error ? <span className="text-caption text-ink">{error}</span> : null}
        <TextButton className="text-caption-strong text-action" onClick={generate}>
          {pending ? "Creating…" : "Copy payment link"}
        </TextButton>
      </div>
    </div>
  );
}
