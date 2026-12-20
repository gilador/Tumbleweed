// Current layouts: secondary buttons are tonal (soft fill, no border). The rule lives in index.css
// and is scoped by [data-layout], which only the current layouts render (the legacy layout has none).
import { readFileSync } from "fs";
import { resolve } from "path";

const css = readFileSync(resolve(__dirname, "../../index.css"), "utf8");
const layout = readFileSync(resolve(__dirname, "../layout/VariantLayout.tsx"), "utf8");
const shiftManager = readFileSync(resolve(__dirname, "../ShiftManager.tsx"), "utf8");

describe("borderless (tonal) buttons in the current layouts", () => {
  it("bordered pill buttons lose the border and get a soft fill", () => {
    const i = css.indexOf("[data-layout] button.border.rounded-control:not(.border-dashed) {");
    expect(i).toBeGreaterThan(-1);
    const rule = css.slice(i, css.indexOf("}", i));
    expect(rule).toMatch(/border-color: transparent;/);
    expect(rule).toMatch(/background-color: color-mix\(in srgb, hsl\(var\(--foreground\)\) 6%, transparent\);/);
  });

  it("they darken on hover and while their menu is open", () => {
    expect(css).toMatch(/:hover:not\(:disabled\),\s*\[data-layout\] button\.border\.rounded-control:not\(\.border-dashed\)\[aria-expanded="true"\] \{\s*background-color: color-mix\(in srgb, hsl\(var\(--foreground\)\) 11%, transparent\);/);
  });

  it("the Time / Position switch is a soft track with the chosen side raised", () => {
    expect(css).toMatch(/\[data-layout\] \[role="group"\]\.border\.rounded-control \{[^}]*border-color: transparent;/);
    expect(css).toMatch(/> button\[aria-pressed="true"\] \{\s*background-color: hsl\(var\(--background\)\);/);
  });

  it("only the current layouts render [data-layout]; the legacy branch does not", () => {
    expect(layout).toMatch(/data-layout="c"/);
    expect(layout).toMatch(/data-layout="a" data-compact="true"/);
    expect(shiftManager).not.toMatch(/data-layout=/);
  });
});
