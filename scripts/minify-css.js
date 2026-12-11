/**
 * String-aware CSS minifier: strip comments and layout whitespace only.
 *
 * Quoted strings are passed through verbatim, so `content`, `url()` and
 * attribute selectors can never be corrupted by the whitespace/comment
 * passes. Outside strings the historical regex behavior is preserved:
 * collapse whitespace runs, drop spaces around `{ } ; , >`, and drop the
 * trailing `;` before `}`. (Bun's CSS bundler lowers modern syntax for old
 * engines, which makes the output larger for a package that needs Popover.)
 * @param {string} css
 * @returns {string}
 */
export function minifyCss(css) {
  /** @type {{text: string, string: boolean}[]} */
  const tokens = [];
  let current = "";
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch === '"' || ch === "'") {
      if (current) {
        tokens.push({ text: current, string: false });
        current = "";
      }
      let literal = ch;
      i++;
      while (i < css.length) {
        const c = css[i];
        literal += c;
        i++;
        if (c === "\\" && i < css.length) {
          literal += css[i];
          i++;
        } else if (c === ch) {
          break;
        }
      }
      tokens.push({ text: literal, string: true });
      continue;
    }
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end === -1 ? css.length : end + 2;
      continue;
    }
    current += ch;
    i++;
  }
  if (current) tokens.push({ text: current, string: false });
  return tokens
    .map((token) =>
      token.string
        ? token.text
        : token.text
            .replace(/\s+/g, " ")
            .replace(/\s*([{};,>])\s*/g, "$1")
            .replace(/;}/g, "}"),
    )
    .join("")
    .trim();
}
