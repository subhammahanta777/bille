import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";

import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  TBody,
  TCell,
  TH,
  THead,
  TRow,
  Table,
  TextLink,
} from "@/components/ui";
import { db } from "@/db/client";
import { themes } from "@/db/schema";
import { currentUserCan, requireUser } from "@/lib/auth";
import { DOCUMENT_TYPE_META, isDocumentType } from "@/lib/documents/types";
import { listBrandAssets, listThemes } from "@/lib/settings/queries";

import { LogoManager } from "./logo-manager";
import { ThemeEditor, ThemeRowActions } from "./theme-editor";

export const metadata: Metadata = {
  title: "Branding and themes",
  description: "Document themes, logos and the account default.",
};

export const dynamic = "force-dynamic";

/**
 * `/settings/branding` — §5.1's logo and theme management.
 *
 * The account-default theme is opened in the editor directly, because that is
 * the one nearly every change is aimed at; the rest are listed with their scope
 * and can be made default, duplicated or removed from there.
 */
export default async function BrandingPage() {
  const user = await requireUser();

  const [themeList, assets, canEdit] = await Promise.all([
    listThemes(),
    listBrandAssets(),
    currentUserCan("manage_branding"),
  ]);

  const defaultTheme = themeList.find((theme) => theme.isDefault && theme.scope === "account");
  const [editable] = defaultTheme
    ? await db
        .select()
        .from(themes)
        .where(and(eq(themes.id, defaultTheme.id), eq(themes.businessId, user.businessId)))
        .limit(1)
    : [];

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href="/settings" className="text-caption">
            ← Settings
          </TextLink>
        }
        title="Branding and themes"
        subtitle="How your documents look: palette, type, which fields print, and what the footer says."
      />

      {editable ? (
        <div className="mb-lg">
          <ThemeEditor theme={editable} canEdit={canEdit} />
        </div>
      ) : (
        <EmptyState
          title="No default theme"
          description="Documents fall back to the built-in classic layout until a theme is marked as the account default."
        />
      )}

      <Card padding="none" className="mb-lg">
        <div className="px-lg pt-lg">
          <CardHeader
            title="All themes"
            description="A theme can be the account default, or the default for one document type (§5.1.3)."
          />
        </div>
        <Table containerClassName="mt-md rounded-lg">
          <THead>
            <TRow>
              <TH>Theme</TH>
              <TH nowrap>Layout</TH>
              <TH nowrap>Applies to</TH>
              <TH nowrap>Logo</TH>
              {canEdit ? <TH /> : null}
            </TRow>
          </THead>
          <TBody>
            {themeList.map((theme) => (
              <TRow key={theme.id}>
                <TCell rowHeader>
                  {theme.name}
                  {theme.description ? (
                    <span className="mt-xxs block max-w-[52ch] text-caption text-ink-muted-48">
                      {theme.description}
                    </span>
                  ) : null}
                </TCell>
                <TCell nowrap>{theme.layoutTemplateKey}</TCell>
                <TCell nowrap>
                  {theme.scope === "account" ? (
                    theme.isDefault ? (
                      <Badge tone="strong">Every document</Badge>
                    ) : (
                      <span className="text-ink-muted-48">Not in use</span>
                    )
                  ) : isDocumentType(theme.documentType) ? (
                    <Badge tone="neutral">
                      {DOCUMENT_TYPE_META[theme.documentType].plural}
                    </Badge>
                  ) : (
                    <span className="text-ink-muted-48">—</span>
                  )}
                </TCell>
                <TCell nowrap>
                  {theme.brandAssetName ?? <span className="text-ink-muted-48">Inherited</span>}
                </TCell>
                {canEdit ? (
                  <TCell className="text-right">
                    <ThemeRowActions
                      themeId={theme.id}
                      isDefault={theme.isDefault}
                      isSystem={theme.isSystem}
                      canEdit={canEdit}
                    />
                  </TCell>
                ) : null}
              </TRow>
            ))}
          </TBody>
        </Table>
      </Card>

      <Card>
        <CardHeader
          title="Logos"
          description="Brand assets available to documents (§5.1.1). Upload one per brand for a multi-brand business, and point a theme or document at the one it needs."
        />
        <div className="mt-md">
          <LogoManager assets={assets} canEdit={canEdit} />
        </div>
      </Card>
    </>
  );
}
