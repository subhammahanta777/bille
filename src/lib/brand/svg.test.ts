import { describe, expect, it } from "vitest";

import { sanitizeSvg, SvgRejectedError } from "./svg";

/**
 * `./svg.ts`'s own doc comment calls this "the piece most worth
 * unit-testing" — it is the one place standing between an uploaded SVG and
 * the browser executing it. These tests exist to prove the rewrite actually
 * removes the dangerous content, not just that it claims to.
 */

const wrap = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">${body}</svg>`;

describe("sanitizeSvg", () => {
  it("drops a <script> element and its contents entirely", () => {
    const { svg, removed } = sanitizeSvg(wrap('<script>alert(document.cookie)</script><rect x="0" y="0" width="10" height="10"/>'));
    expect(svg).not.toContain("script");
    expect(svg).not.toContain("alert");
    expect(svg).toContain("<rect");
    expect(removed).toContain("element:script");
  });

  it("strips every spelling of an on* event handler", () => {
    const { svg, removed } = sanitizeSvg(
      wrap('<rect onload="alert(1)" onClick="evil()" width="10" height="10"/>'),
    );
    expect(svg).not.toMatch(/on\w+\s*=/i);
    expect(removed).toContain("attribute:onload");
    expect(removed).toContain("attribute:onclick");
  });

  it("rejects a javascript: href, keeping only local fragments", () => {
    const { svg, removed } = sanitizeSvg(
      wrap('<use href="javascript:alert(1)"/><use href="#local-id"/>'),
    );
    expect(svg).not.toContain("javascript:");
    expect(svg).toContain('href="#local-id"');
    expect(removed).toContain("external-reference");
  });

  it("rejects an obfuscated javascript: href (entity-split scheme)", () => {
    const { svg } = sanitizeSvg(wrap('<use href="jav&#97;script:alert(1)"/>'));
    expect(svg).not.toContain("javascript:");
    expect(svg).not.toContain("href=");
  });

  it("rejects an external network reference on href", () => {
    const { svg, removed } = sanitizeSvg(wrap('<use href="https://evil.example/x.svg#exploit"/>'));
    expect(svg).not.toContain("evil.example");
    expect(removed).toContain("external-reference");
  });

  it("drops foreignObject and any HTML/script nested inside it", () => {
    const { svg, removed } = sanitizeSvg(
      wrap('<foreignObject><body onload="alert(1)"><script>alert(2)</script></body></foreignObject>'),
    );
    expect(svg).not.toContain("script");
    expect(svg).not.toContain("onload");
    expect(removed).toContain("element:foreignobject");
  });

  it("drops <image>, closing off external image loading entirely", () => {
    const { svg, removed } = sanitizeSvg(wrap('<image href="https://evil.example/track.png"/>'));
    expect(svg).not.toContain("evil.example");
    expect(removed).toContain("element:image");
  });

  it("strips url(), @import and expression() out of a style attribute", () => {
    const { svg, removed } = sanitizeSvg(
      wrap(
        `<rect style="fill:url(https://evil.example/x.svg#y); background:@import url('https://evil.example/x.css'); width:expression(alert(1))" width="10" height="10"/>`,
      ),
    );
    expect(svg).not.toContain("evil.example");
    expect(svg).not.toContain("expression(");
    expect(removed).toContain("css-url");
  });

  it("keeps a local url(#fragment) reference in style", () => {
    const { svg } = sanitizeSvg(wrap('<rect style="fill:url(#grad)" width="10" height="10"/>'));
    expect(svg).toContain("url(#grad)");
  });

  it("discards a DOCTYPE with an internal subset (XXE) without executing it", () => {
    const source =
      '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>' +
      wrap("<title>&xxe;</title>");
    const { svg, removed } = sanitizeSvg(source);
    expect(svg).not.toContain("ENTITY");
    expect(svg).not.toContain("SYSTEM");
    expect(removed).toContain("doctype");
    expect(removed).toContain("processing-instruction");
  });

  it("discards comments and CDATA sections", () => {
    const { svg, removed } = sanitizeSvg(
      wrap("<!-- <script>alert(1)</script> --><![CDATA[<script>alert(2)</script>]]>"),
    );
    expect(svg).not.toContain("script");
    expect(removed).toContain("comment");
    expect(removed).toContain("cdata");
  });

  it("unwraps an <a> link around artwork instead of dropping the artwork", () => {
    const { svg, removed } = sanitizeSvg(
      wrap('<a href="https://evil.example"><rect width="10" height="10"/></a>'),
    );
    expect(svg).toContain("<rect");
    expect(svg).not.toContain("<a ");
    expect(svg).not.toContain("evil.example");
    expect(removed).toContain("element:a");
  });

  it("reads intrinsic dimensions from width/height", () => {
    const { width, height } = sanitizeSvg(wrap(""));
    expect(width).toBe(100);
    expect(height).toBe(100);
  });

  it("falls back to viewBox when width/height are absent", () => {
    const { width, height } = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 60"></svg>',
    );
    expect(width).toBe(240);
    expect(height).toBe(60);
  });

  it("rejects input with no <svg> root", () => {
    expect(() => sanitizeSvg("<script>alert(1)</script>")).toThrow(SvgRejectedError);
  });
});
