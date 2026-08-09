/**
 * Public surface of the render pipeline (§5.1.3).
 *
 * Everything else in `src/lib/render` is an implementation detail other
 * modules should not need to reach into directly.
 */

export {
  renderDocumentHtml,
  renderDocumentEmailHtml,
  renderDocumentPrintHtml,
  renderDocumentPdf,
  closeRenderBrowser,
} from "./render";

export { buildDocumentRenderModel, type BuildDocumentRenderModelOptions } from "./view";

export { resolveRenderTheme, documentTitle, DEFAULT_RENDER_THEME, DEFAULT_LABELS } from "./theme";

export {
  formatMoney,
  formatUnitPrice,
  formatQuantity,
  formatPercent,
  documentFileTitle,
  documentFilename,
} from "./format";

export { DocumentSheet, type DocumentSheetProps } from "./document-template";

export type {
  DocumentRenderModel,
  DocumentView,
  RenderTheme,
  RenderMode,
  RenderOptions,
  RenderBusiness,
  RenderClient,
  RenderLineItem,
  RenderTotals,
  RenderTaxRow,
  RenderBankDetails,
  RenderSignature,
  RenderLogo,
} from "./types";
