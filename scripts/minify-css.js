/**
 * Grammar-aware CSS minifier backed by Bun's CSS bundler/minifier.
 *
 * Strings, `url()` and attribute selectors are parsed as CSS, so comment and
 * whitespace passes can never corrupt quoted content. Bun 1.5 keeps modern
 * syntax (`:where`, `:has`, `color-mix`, logical properties) instead of
 * lowering it, which is what this Popover-era package ships.
 * @param {string} css
 * @returns {Promise<string>}
 */
export async function minifyCss(css) {
  const result = await Bun.build({
    entrypoints: ["date-picker.css"],
    minify: true,
    target: "browser",
    // Keep references to external assets verbatim: the stylesheet is shipped
    // as plain CSS, not as a bundle with rewritten asset URLs.
    external: ["*"],
    plugins: [
      {
        name: "inline-css",
        setup(build) {
          build.onResolve({ filter: /^date-picker\.css$/ }, () => ({
            path: "date-picker.css",
            namespace: "inline-css",
          }));
          build.onLoad({ filter: /.*/, namespace: "inline-css" }, () => ({ contents: css, loader: "css" }));
        },
      },
    ],
  });
  if (!result.success) {
    throw new Error(result.logs.map(String).join("\n"));
  }
  return (await result.outputs[0].text()).trim();
}
