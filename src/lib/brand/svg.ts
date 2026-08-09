/**
 * SVG sanitisation.
 *
 * An uploaded SVG is **executable content**: it is XML that a browser will parse
 * with the full DOM, script engine and network stack attached. `<script>`,
 * `onload=`, `<foreignObject>` with embedded HTML, an `<image href="https://…">`
 * that phones home, an `<!DOCTYPE>` internal subset that reads `/etc/passwd` —
 * all of that arrives inside something a user thinks of as "a picture of my
 * logo". §5.1.4 asks for uploaded assets to be "validated and stored securely";
 * for SVG that has to mean *rewritten*, not merely checked.
 *
 * So this module does not scan for bad substrings. It parses the markup, throws
 * away everything it does not positively recognise, and **re-serialises from the
 * parse tree**. What is stored on disk is this module's output, never the bytes
 * that were uploaded, so there is no path by which an unsanitised byte reaches
 * the filesystem or a response body.
 *
 * The rules:
 *
 *  - Only elements on `ALLOWED_ELEMENTS` survive. Anything else — `script`,
 *    `style`, `foreignObject`, `image`, `feImage`, `animate`, `iframe`, an
 *    element this parser has never heard of — is dropped **with its subtree**.
 *    `<a>` is unwrapped instead, so artwork wrapped in a link is not lost.
 *  - Comments, CDATA, processing instructions and the DOCTYPE (entity
 *    declarations, and therefore XXE) are discarded outright.
 *  - Attribute values are entity-decoded *before* they are inspected, so
 *    `java&#115;cript:` is judged as `javascript:`, then re-escaped on output.
 *  - Every `on*` handler is dropped. `href`/`xlink:href` survive only as a local
 *    `#fragment`. `style` survives only after its `url()`, `@import` and
 *    `expression()` parts are removed. Namespaced attributes other than a short
 *    allowlist are dropped.
 *
 * Deliberately dependency-free and pure: no `server-only`, no I/O. It is the
 * piece most worth unit-testing, and `./svg.test.ts` does exactly that.
 */

/** Elements that may appear in the output, with their attributes filtered. */
const ALLOWED_ELEMENTS = new Set([
  "svg",
  "g",
  "defs",
  "symbol",
  "use",
  "title",
  "desc",
  "clippath",
  "mask",
  "pattern",
  "marker",
  "lineargradient",
  "radialgradient",
  "stop",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "textpath",
  "filter",
  "feblend",
  "fecolormatrix",
  "fecomponenttransfer",
  "fecomposite",
  "feconvolvematrix",
  "fediffuselighting",
  "fedisplacementmap",
  "fedistantlight",
  "fedropshadow",
  "feflood",
  "fefunca",
  "fefuncb",
  "fefuncg",
  "fefuncr",
  "fegaussianblur",
  "femerge",
  "femergenode",
  "femorphology",
  "feoffset",
  "fepointlight",
  "fespecularlighting",
  "fespotlight",
  "fetile",
  "feturbulence",
]);

/**
 * The canonical spelling of every allowed element. SVG is XML and therefore
 * case-sensitive: `<lineargradient>` does not paint, `<linearGradient>` does.
 * Matching is done lowercased so `<SVG>` is recognised; output is written back
 * in the spelling the renderer needs.
 */
const CANONICAL_NAMES = new Map(
  [
    "svg",
    "g",
    "defs",
    "symbol",
    "use",
    "title",
    "desc",
    "clipPath",
    "mask",
    "pattern",
    "marker",
    "linearGradient",
    "radialGradient",
    "stop",
    "path",
    "rect",
    "circle",
    "ellipse",
    "line",
    "polyline",
    "polygon",
    "text",
    "tspan",
    "textPath",
    "filter",
    "feBlend",
    "feColorMatrix",
    "feComponentTransfer",
    "feComposite",
    "feConvolveMatrix",
    "feDiffuseLighting",
    "feDisplacementMap",
    "feDistantLight",
    "feDropShadow",
    "feFlood",
    "feFuncA",
    "feFuncB",
    "feFuncG",
    "feFuncR",
    "feGaussianBlur",
    "feMerge",
    "feMergeNode",
    "feMorphology",
    "feOffset",
    "fePointLight",
    "feSpecularLighting",
    "feSpotLight",
    "feTile",
    "feTurbulence",
  ].map((name) => [name.toLowerCase(), name] as const),
);

/** Dropped, but their children are kept: a link around artwork is still artwork. */
const UNWRAPPED_ELEMENTS = new Set(["a", "switch"]);

/** Namespaced attributes that survive. Everything else with a colon is dropped. */
const ALLOWED_NAMESPACED_ATTRIBUTES = new Map([
  ["xlink:href", "xlink:href"],
  ["xlink:title", "xlink:title"],
  ["xml:space", "xml:space"],
  ["xml:lang", "xml:lang"],
  ["xmlns:xlink", "xmlns:xlink"],
]);

/** Attributes carrying a reference that must stay inside the document. */
const REFERENCE_ATTRIBUTES = new Set(["href", "xlink:href"]);

const LOCAL_FRAGMENT = /^#[A-Za-z_][\w.:-]*$/;

/** What a sanitisation pass removed, in words a person can act on. */
export type SvgRemoval =
  | `element:${string}`
  | `attribute:${string}`
  | "doctype"
  | "comment"
  | "processing-instruction"
  | "cdata"
  | "external-reference"
  | "script-url"
  | "css-url";

export interface SanitizedSvg {
  /** The re-serialised, safe markup. This is what gets stored and served. */
  svg: string;
  /** Intrinsic width in pixels, from `width`/`height` or the `viewBox`. */
  width: number | null;
  height: number | null;
  /** Distinct removals, for showing the user what was stripped. */
  removed: SvgRemoval[];
}

export class SvgRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SvgRejectedError";
  }
}

/* -------------------------------------------------------------------------- */
/* Entities                                                                   */
/* -------------------------------------------------------------------------- */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * Decode the entity forms an attacker uses to hide a scheme from a substring
 * check. Anything unrecognised is left alone rather than guessed at.
 */
export function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body: string) => {
    if (body.startsWith("#")) {
      const hex = body[1] === "x" || body[1] === "X";
      const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}

/* -------------------------------------------------------------------------- */
/* Tokenising                                                                 */
/* -------------------------------------------------------------------------- */

interface RawAttribute {
  name: string;
  value: string;
}

interface RawTag {
  name: string;
  attributes: RawAttribute[];
  closing: boolean;
  selfClosing: boolean;
  /** Index just past the tag's `>`. */
  end: number;
}

const NAME_TERMINATORS = new Set([" ", "\t", "\n", "\r", "\f", "/", ">"]);
const ATTRIBUTE_NAME_TERMINATORS = new Set([" ", "\t", "\n", "\r", "\f", "=", "/", ">"]);

function isSpace(char: string | undefined): boolean {
  return char === " " || char === "\t" || char === "\n" || char === "\r" || char === "\f";
}

/** Reads one `<…>` starting at `start`, tolerantly. Returns null for `<` as text. */
function readTag(source: string, start: number): RawTag | null {
  let i = start + 1;
  const closing = source[i] === "/";
  if (closing) i += 1;

  const nameStart = i;
  while (i < source.length && !NAME_TERMINATORS.has(source[i]!)) i += 1;
  const name = source.slice(nameStart, i);
  if (name === "") return null;

  const attributes: RawAttribute[] = [];
  let selfClosing = false;

  while (i < source.length) {
    while (isSpace(source[i])) i += 1;
    const char = source[i];
    if (char === undefined) break;
    if (char === ">") {
      i += 1;
      break;
    }
    if (char === "/") {
      selfClosing = true;
      i += 1;
      continue;
    }

    const attributeStart = i;
    while (i < source.length && !ATTRIBUTE_NAME_TERMINATORS.has(source[i]!)) i += 1;
    const attributeName = source.slice(attributeStart, i);
    if (attributeName === "") {
      // Nothing consumed — a stray character. Skip it so the loop terminates.
      i += 1;
      continue;
    }

    while (isSpace(source[i])) i += 1;
    let value = "";
    if (source[i] === "=") {
      i += 1;
      while (isSpace(source[i])) i += 1;
      const quote = source[i];
      if (quote === '"' || quote === "'") {
        i += 1;
        const valueStart = i;
        while (i < source.length && source[i] !== quote) i += 1;
        value = source.slice(valueStart, i);
        i += 1;
      } else {
        const valueStart = i;
        while (i < source.length && !isSpace(source[i]) && source[i] !== ">") i += 1;
        value = source.slice(valueStart, i);
      }
    }

    attributes.push({ name: attributeName, value });
  }

  return { name, attributes, closing, selfClosing, end: i };
}

/** Skips `<!DOCTYPE …>`, including an internal subset in square brackets. */
function skipDeclaration(source: string, start: number): number {
  let i = start + 2;
  let inSubset = false;
  while (i < source.length) {
    const char = source[i];
    if (char === "[") inSubset = true;
    else if (char === "]") inSubset = false;
    else if (char === ">" && !inSubset) return i + 1;
    i += 1;
  }
  return source.length;
}

/* -------------------------------------------------------------------------- */
/* Attribute filtering                                                        */
/* -------------------------------------------------------------------------- */

const DANGEROUS_SCHEME = /(?:javascript|vbscript|livescript|mocha|data)\s*:/i;

/**
 * A `style` attribute with everything that can reach the network or the script
 * engine taken out. Returns null when nothing usable is left.
 */
function sanitizeStyle(value: string, removed: Set<SvgRemoval>): string | null {
  let cleaned = value;

  if (/@import/i.test(cleaned) || /expression\s*\(/i.test(cleaned)) {
    removed.add("css-url");
    cleaned = cleaned.replace(/@import[^;]*;?/gi, "").replace(/expression\s*\([^)]*\)/gi, "");
  }

  cleaned = cleaned.replace(/url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, (match, _quote, target: string) => {
    if (target.trim().startsWith("#")) return match;
    removed.add("css-url");
    return "none";
  });

  if (DANGEROUS_SCHEME.test(cleaned)) {
    removed.add("script-url");
    return null;
  }

  const trimmed = cleaned.trim();
  return trimmed === "" ? null : trimmed;
}

/** An attribute that survived filtering: name and already-decoded value. */
export interface SvgAttribute {
  name: string;
  value: string;
}

function sanitizeAttributes(
  elementName: string,
  attributes: readonly RawAttribute[],
  removed: Set<SvgRemoval>,
): SvgAttribute[] {
  const clean: SvgAttribute[] = [];

  for (const attribute of attributes) {
    const lower = attribute.name.toLowerCase();
    const value = decodeEntities(attribute.value);

    // Event handlers, in every spelling.
    if (lower.startsWith("on")) {
      removed.add(`attribute:${lower}`);
      continue;
    }

    if (lower.includes(":")) {
      const canonical = ALLOWED_NAMESPACED_ATTRIBUTES.get(lower);
      if (!canonical) {
        removed.add(`attribute:${lower}`);
        continue;
      }
    }

    // A default namespace is only meaningful on the root, and only as SVG's own.
    if (lower === "xmlns") {
      if (elementName !== "svg" || value.trim() !== "http://www.w3.org/2000/svg") {
        removed.add(`attribute:${lower}`);
        continue;
      }
      clean.push({ name: "xmlns", value: "http://www.w3.org/2000/svg" });
      continue;
    }

    if (REFERENCE_ATTRIBUTES.has(lower)) {
      if (!LOCAL_FRAGMENT.test(value.trim())) {
        removed.add("external-reference");
        continue;
      }
      clean.push({ name: ALLOWED_NAMESPACED_ATTRIBUTES.get(lower) ?? lower, value: value.trim() });
      continue;
    }

    if (lower === "style") {
      const style = sanitizeStyle(value, removed);
      if (style === null) continue;
      clean.push({ name: "style", value: style });
      continue;
    }

    if (DANGEROUS_SCHEME.test(value)) {
      removed.add("script-url");
      continue;
    }

    // A presentation attribute may legitimately reference a paint server, but
    // only one defined in this same document.
    if (/url\s*\(/i.test(value) && !/url\s*\(\s*['"]?#/i.test(value)) {
      removed.add("external-reference");
      continue;
    }

    clean.push({ name: ALLOWED_NAMESPACED_ATTRIBUTES.get(lower) ?? attribute.name, value });
  }

  return clean;
}

/* -------------------------------------------------------------------------- */
/* Dimensions                                                                 */
/* -------------------------------------------------------------------------- */

/** Absolute CSS length units, in pixels. Percentages are not intrinsic sizes. */
const UNIT_PIXELS: Record<string, number> = {
  "": 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
};

function parseLength(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const match = /^\s*([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-z%]*)\s*$/i.exec(raw);
  if (!match) return null;
  const magnitude = Number.parseFloat(match[1]!);
  const factor = UNIT_PIXELS[(match[2] ?? "").toLowerCase()];
  if (!Number.isFinite(magnitude) || factor === undefined) return null;
  const pixels = magnitude * factor;
  return pixels > 0 ? pixels : null;
}

function parseViewBox(raw: string | undefined): { width: number; height: number } | null {
  if (raw === undefined) return null;
  const parts = raw.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) return null;
  const [, , width, height] = parts as [number, number, number, number];
  return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * The intrinsic pixel size of a sanitised root element: explicit `width`/
 * `height` when both are absolute lengths, otherwise the `viewBox` extent.
 */
export function svgDimensions(
  attributes: readonly SvgAttribute[],
): { width: number | null; height: number | null } {
  const lookup = (name: string) =>
    attributes.find((attribute) => attribute.name.toLowerCase() === name)?.value;

  const width = parseLength(lookup("width"));
  const height = parseLength(lookup("height"));
  if (width !== null && height !== null) {
    return { width: Math.round(width), height: Math.round(height) };
  }

  const viewBox = parseViewBox(lookup("viewbox") ?? lookup("viewBox"));
  if (viewBox) {
    return { width: Math.round(viewBox.width), height: Math.round(viewBox.height) };
  }

  return { width: width === null ? null : Math.round(width), height: height === null ? null : Math.round(height) };
}

/* -------------------------------------------------------------------------- */
/* The pass itself                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Rewrite an SVG document as a safe one.
 *
 * Throws `SvgRejectedError` when the input has no `<svg>` root — an SVG that
 * cannot be parsed as SVG is not a logo, and storing it would only postpone the
 * failure to render time.
 */
export function sanitizeSvg(source: string): SanitizedSvg {
  const removed = new Set<SvgRemoval>();
  const out: string[] = [];
  /** Elements currently open in the *output*. */
  const open: string[] = [];
  /** When set, we are inside a dropped subtree: `{ name, depth }`. */
  let skipping: { name: string; depth: number } | null = null;
  let rootAttributes: SvgAttribute[] | null = null;
  let sawRoot = false;

  const text = source.replace(/^﻿/, "");
  let i = 0;

  while (i < text.length) {
    const lt = text.indexOf("<", i);

    if (lt === -1) {
      if (!skipping && sawRoot) out.push(escapeText(decodeEntities(text.slice(i))));
      break;
    }

    if (lt > i && !skipping && sawRoot) {
      out.push(escapeText(decodeEntities(text.slice(i, lt))));
    }

    if (text.startsWith("<!--", lt)) {
      removed.add("comment");
      const close = text.indexOf("-->", lt);
      i = close === -1 ? text.length : close + 3;
      continue;
    }

    if (text.startsWith("<![CDATA[", lt)) {
      removed.add("cdata");
      const close = text.indexOf("]]>", lt);
      i = close === -1 ? text.length : close + 3;
      continue;
    }

    if (text.startsWith("<!", lt)) {
      removed.add("doctype");
      i = skipDeclaration(text, lt);
      continue;
    }

    if (text.startsWith("<?", lt)) {
      removed.add("processing-instruction");
      const close = text.indexOf("?>", lt);
      i = close === -1 ? text.length : close + 2;
      continue;
    }

    const tag = readTag(text, lt);
    if (!tag) {
      if (!skipping && sawRoot) out.push("&lt;");
      i = lt + 1;
      continue;
    }

    i = tag.end;
    const lower = tag.name.toLowerCase();

    /* Inside a dropped subtree: track nesting, emit nothing. */
    if (skipping) {
      const current: { name: string; depth: number } = skipping;
      if (lower === current.name) {
        if (tag.closing) {
          skipping = current.depth === 0 ? null : { ...current, depth: current.depth - 1 };
        } else if (!tag.selfClosing) {
          skipping = { ...current, depth: current.depth + 1 };
        }
      }
      continue;
    }

    if (tag.closing) {
      if (UNWRAPPED_ELEMENTS.has(lower)) continue;
      const index = open.lastIndexOf(lower);
      if (index === -1) continue;
      // Close anything left open inside it, so the output stays well-formed.
      for (let depth = open.length - 1; depth >= index; depth -= 1) {
        out.push(`</${CANONICAL_NAMES.get(open[depth]!) ?? open[depth]}>`);
      }
      open.length = index;
      continue;
    }

    if (UNWRAPPED_ELEMENTS.has(lower)) {
      removed.add(`element:${lower}`);
      continue;
    }

    if (!ALLOWED_ELEMENTS.has(lower)) {
      removed.add(`element:${lower}`);
      if (!tag.selfClosing) skipping = { name: lower, depth: 0 };
      continue;
    }

    // Content before the root is prologue and is not kept.
    if (!sawRoot && lower !== "svg") {
      removed.add(`element:${lower}`);
      if (!tag.selfClosing) skipping = { name: lower, depth: 0 };
      continue;
    }

    const attributes = sanitizeAttributes(lower, tag.attributes, removed);
    const canonical = CANONICAL_NAMES.get(lower) ?? lower;

    if (lower === "svg" && !sawRoot) {
      sawRoot = true;
      rootAttributes = attributes;
      if (!attributes.some((attribute) => attribute.name === "xmlns")) {
        attributes.unshift({ name: "xmlns", value: "http://www.w3.org/2000/svg" });
      }
    }

    const serialised = attributes
      .map((attribute) => ` ${attribute.name}="${escapeAttribute(attribute.value)}"`)
      .join("");

    if (tag.selfClosing) {
      out.push(`<${canonical}${serialised}/>`);
    } else {
      out.push(`<${canonical}${serialised}>`);
      open.push(lower);
    }
  }

  if (!sawRoot || !rootAttributes) {
    throw new SvgRejectedError("That file does not contain an <svg> element.");
  }

  for (let depth = open.length - 1; depth >= 0; depth -= 1) {
    out.push(`</${CANONICAL_NAMES.get(open[depth]!) ?? open[depth]}>`);
  }

  const { width, height } = svgDimensions(rootAttributes);

  return { svg: out.join(""), width, height, removed: [...removed].sort() };
}
