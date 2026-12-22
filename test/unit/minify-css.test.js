import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { minifyCss } from "../../scripts/minify-css.js";

test("minifyCss preserves quoted strings verbatim", async () => {
  expect(await minifyCss('.a { content: "a  b /* not comment */ ;}"; }')).toBe(
    '.a{content:"a  b /* not comment */ ;}"}',
  );
  expect(await minifyCss('.a { background: url("x /* y */.png"); }')).toBe(
    '.a{background:url("x /* y */.png")}',
  );
  expect(await minifyCss('.a [data-x="a > b"] { color: red; }')).toBe('.a [data-x="a > b"]{color:red}');
  expect(await minifyCss(".a { content: 'it\\'s  fine'; }")).toBe('.a{content:"it\'s  fine"}');
});

test("minifyCss strips comments and layout whitespace outside strings", async () => {
  const css = "/* banner */\n.a,\n.b > .c {\n  color : red ;\n  margin: 0 ;\n}\n";
  expect(await minifyCss(css)).toBe(".a,.b>.c{color:red;margin:0}");
});

test("minifyCss keeps modern syntax instead of lowering it", async () => {
  const css = `:where(calendar) {
    --tone: color-mix(in srgb, currentColor 20%, transparent);
    inline-size: 1rem;
  }
  calendar:has(> .day) .day:is([data-selected="true"]) { color: var(--tone); }`;
  const minified = await minifyCss(css);
  expect(minified).toContain(":where(calendar)");
  expect(minified).toContain("color-mix(in srgb,currentColor 20%,transparent)");
  expect(minified).toContain("inline-size:1rem");
  expect(minified).toContain(":has(>.day)");
  expect(minified).toContain("[data-selected=true]");
  expect(minified).not.toContain("-webkit-");
});

test("minifyCss leaves the shipped stylesheet's critical strings intact", async () => {
  const css = readFileSync(new URL("../../src/date-picker.css", import.meta.url), "utf8");
  const minified = await minifyCss(css);
  expect(css).toContain('content: ""');
  expect(minified).toContain('content:""');
  expect(minified).not.toContain("/*");
  expect(minified.length).toBeLessThan(css.length);
});
