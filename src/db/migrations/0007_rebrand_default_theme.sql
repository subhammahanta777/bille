-- Rebrand backfill: the auto-provisioned default theme used to be named
-- "Bille Default" (see createOwnerRecord). The product is now Finvoyce, so
-- rename existing rows to match. Scoped to the exact auto-generated name only,
-- so a business that renamed its own theme is left untouched. `name` is a
-- display label, never a lookup key, so this is display-only and reversible.
UPDATE "themes" SET "name" = 'Finvoyce Default' WHERE "name" = 'Bille Default';
