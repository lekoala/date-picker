import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { minifyCss } from "../../scripts/minify-css.js";

test("minifyCss preserves quoted strings verbatim", () => {
  // Outside strings the historical behavior is kept (space after `:` stays);
  // inside strings every byte survives, including comment/brace lookalikes.
  expect(minifyCss('.a { content: "a  b /* not comment */ ;}"; }')).toBe(
    '.a{content: "a  b /* not comment */ ;}"}',
  );
  expect(minifyCss('.a { background: url("x /* y */.png"); }')).toBe('.a{background: url("x /* y */.png")}');
  expect(minifyCss('.a [data-x="a > b"] { color: red; }')).toBe('.a [data-x="a > b"]{color: red}');
  expect(minifyCss(".a { content: 'it\\'s  fine'; }")).toBe(".a{content: 'it\\'s  fine'}");
});

test("minifyCss still strips comments and layout whitespace outside strings", () => {
  const css = "/* banner */\n.a,\n.b > .c {\n  color : red ;\n  margin: 0 ;\n}\n";
  expect(minifyCss(css)).toBe(".a,.b>.c{color : red;margin: 0}");
});

test("minifyCss leaves the shipped stylesheet's critical strings intact", () => {
  const css = readFileSync(new URL("../../src/date-picker.css", import.meta.url), "utf8");
  const minified = minifyCss(css);
  expect(css).toContain('content: ""');
  expect(minified).toContain('content: ""');
  expect(minified).not.toContain("/*");
  expect(minified.length).toBeLessThan(css.length);
});
