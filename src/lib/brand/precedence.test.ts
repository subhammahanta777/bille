import { describe, expect, it } from "vitest";

import {
  brandAssetUrl,
  resolvePlacement,
  selectBrandAsset,
  selectTheme,
  type BrandAssetCandidate,
  type ThemeCandidate,
} from "./precedence";

/**
 * §5.1.3's precedence ladder, walked one rung at a time.
 *
 *   theme:  document → document-type default → account default → none
 *   logo:   document → theme → account default → none
 */
describe("selectTheme", () => {
  const accountDefault: ThemeCandidate = {
    id: "account",
    scope: "account",
    documentType: null,
    isDefault: true,
  };
  const invoiceDefault: ThemeCandidate = {
    id: "invoice-default",
    scope: "document_type",
    documentType: "invoice",
    isDefault: true,
  };
  const invoiceNonDefault: ThemeCandidate = {
    id: "invoice-saved",
    scope: "document_type",
    documentType: "invoice",
    isDefault: false,
  };
  const pinned: ThemeCandidate = {
    id: "pinned",
    scope: "account",
    documentType: null,
    isDefault: false,
  };

  const all = [accountDefault, invoiceDefault, invoiceNonDefault, pinned];

  it("rung 1: a theme chosen on the document wins over everything else", () => {
    const result = selectTheme(all, {
      documentThemeId: pinned.id,
      documentType: "invoice",
      accountDefaultThemeId: accountDefault.id,
    });
    expect(result).toEqual({ theme: pinned, source: "document" });
  });

  it("falls through when the document's theme id no longer resolves", () => {
    const result = selectTheme(all, {
      documentThemeId: "does-not-exist",
      documentType: "invoice",
    });
    expect(result).toEqual({ theme: invoiceDefault, source: "document_type" });
  });

  it("rung 2: the document type's default applies when no document override is set", () => {
    const result = selectTheme(all, { documentType: "invoice" });
    expect(result).toEqual({ theme: invoiceDefault, source: "document_type" });
  });

  it("a document-type theme that is not marked default is not picked up", () => {
    const result = selectTheme([accountDefault, invoiceNonDefault], {
      documentType: "invoice",
    });
    expect(result).toEqual({ theme: accountDefault, source: "account" });
  });

  it("a document-type default only applies to its own type", () => {
    const result = selectTheme(all, { documentType: "estimate" });
    expect(result).toEqual({ theme: accountDefault, source: "account" });
  });

  it("rung 3: the settings pointer wins the account rung when both exist", () => {
    const other: ThemeCandidate = { id: "other", scope: "account", documentType: null, isDefault: false };
    const result = selectTheme([accountDefault, other], { accountDefaultThemeId: other.id });
    expect(result).toEqual({ theme: other, source: "account" });
  });

  it("rung 3 fallback: the account is_default flag when no settings pointer is set", () => {
    const result = selectTheme(all, {});
    expect(result).toEqual({ theme: accountDefault, source: "account" });
  });

  it("resolves to none on an install with no themes at all", () => {
    expect(selectTheme([], {})).toEqual({ theme: null, source: "none" });
  });
});

describe("selectBrandAsset", () => {
  const accountDefault: BrandAssetCandidate = { id: "account-logo", isDefault: true };
  const themeLogo: BrandAssetCandidate = { id: "theme-logo", isDefault: false };
  const documentLogo: BrandAssetCandidate = { id: "document-logo", isDefault: false };
  const all = [accountDefault, themeLogo, documentLogo];

  it("rung 1: a logo pinned to the document wins", () => {
    const result = selectBrandAsset(all, {
      documentBrandAssetId: documentLogo.id,
      themeBrandAssetId: themeLogo.id,
      accountDefaultBrandAssetId: accountDefault.id,
    });
    expect(result).toEqual({ asset: documentLogo, source: "document" });
  });

  it("falls through when the document's pinned asset no longer resolves", () => {
    const result = selectBrandAsset(all, {
      documentBrandAssetId: "gone",
      themeBrandAssetId: themeLogo.id,
    });
    expect(result).toEqual({ asset: themeLogo, source: "theme" });
  });

  it("rung 2: the resolved theme's logo applies with no document pin", () => {
    const result = selectBrandAsset(all, { themeBrandAssetId: themeLogo.id });
    expect(result).toEqual({ asset: themeLogo, source: "theme" });
  });

  it("rung 3: the settings pointer wins the account rung when both exist", () => {
    const other: BrandAssetCandidate = { id: "other-logo", isDefault: false };
    const result = selectBrandAsset([accountDefault, other], { accountDefaultBrandAssetId: other.id });
    expect(result).toEqual({ asset: other, source: "account" });
  });

  it("rung 3 fallback: the is_default flag when no settings pointer is set", () => {
    const result = selectBrandAsset(all, {});
    expect(result).toEqual({ asset: accountDefault, source: "account" });
  });

  it("resolves to none with no assets at all", () => {
    expect(selectBrandAsset([], {})).toEqual({ asset: null, source: "none" });
  });
});

describe("resolvePlacement", () => {
  it("the theme's override wins over the asset's own placement", () => {
    expect(resolvePlacement("header_center", "header_left")).toBe("header_center");
  });

  it("falls back to the asset's placement with no theme override", () => {
    expect(resolvePlacement(null, "header_right")).toBe("header_right");
    expect(resolvePlacement(undefined, "header_right")).toBe("header_right");
  });

  it("defaults to header_left with neither set", () => {
    expect(resolvePlacement(null, null)).toBe("header_left");
    expect(resolvePlacement(undefined, undefined)).toBe("header_left");
  });
});

describe("brandAssetUrl", () => {
  it("is a row id under /api/brand, never a filesystem path", () => {
    expect(brandAssetUrl("abc-123")).toBe("/api/brand/abc-123");
  });
});
