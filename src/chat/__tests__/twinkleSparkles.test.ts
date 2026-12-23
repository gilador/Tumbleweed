import { readFileSync } from "fs";
import { join } from "path";

const read = (...p: string[]) => readFileSync(join(__dirname, "..", "..", ...p), "utf8");
const component = read("chat", "TwinkleSparkles.tsx");
const chatPanel = read("chat", "ChatPanel.tsx");
const peek = read("components", "mobile", "AssistantPeek.tsx");
const css = read("index.css");

describe("TwinkleSparkles", () => {
  it("draws three stars, each its own svg with a single path", () => {
    const icon = component.slice(0, component.indexOf("const EXTRA_STARS"));
    expect(icon.match(/^  "M[^"]+",/gm)).toHaveLength(3);
    expect(icon).toContain("STARS.map(");
    expect(icon.match(/<svg\b/g)).toHaveLength(1); // one svg in the map
    expect(icon.match(/<path\b/g)).toHaveLength(1);
    expect(icon).toContain("twinkle-star-${i + 1}");
  });

  it("is used by the chat header icon and the phone's assistant strip", () => {
    expect(chatPanel).toContain("<TwinkleSparkles");
    expect(chatPanel).toContain('data-testid="chat-model-icon-plain"');
    expect(peek).toMatch(/<IconAi\s+size=\{22\}\s+stroke=\{2\}/);
    // the glow sits on the letters, not on the wrapper that also holds the twinkling stars
    expect(peek).toContain('<span className="relative inline-flex flex-none text-foreground" data-testid="tab-assistant-icon">');
    expect(peek).toContain("<TwinkleExtraStars size={22} />");
    expect(peek).not.toContain("<TwinkleSparkles");
  });

  it("TwinkleExtraStars draws two separate svgs with their own classes", () => {
    const extra = component.slice(component.indexOf("export function TwinkleExtraStars"));
    expect(component.match(/^  "M[^"]+z",/gm)).toHaveLength(2);
    expect(extra).toContain("EXTRA_STARS.map(");
    expect(extra.match(/<svg\b/g)).toHaveLength(1); // one svg in the map -> two rendered
    expect(extra).toContain("twinkle-extra-${i + 1}");
  });

  it("animates the extra stars with opacity only, forever, and not for reduced motion", () => {
    for (const n of [1, 2]) {
      const rule = css.match(new RegExp(`\\.twinkle-extra-${n} \\{([^}]*)\\}`));
      expect(rule).not.toBeNull();
      expect(rule![1]).toContain("infinite");
    }
    for (const name of ["twinkle-extra-a", "twinkle-extra-b"]) {
      const kf = css.match(new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`));
      expect(kf).not.toBeNull();
      expect(kf![1]).toContain("opacity");
      expect(kf![1]).not.toContain("transform");
    }
    const media = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce) {\n  .twinkle-star-1"));
    expect(media).toMatch(/\.twinkle-extra-1,\s*\.twinkle-extra-2\s*\{\s*animation: none;/);
  });

  it("animates only opacity, forever, and is off for reduced motion", () => {
    for (const n of [1, 2, 3]) {
      const rule = css.match(new RegExp(`\\.twinkle-star-${n} \\{([^}]*)\\}`));
      expect(rule).not.toBeNull();
      expect(rule![1]).toContain("infinite");
    }
    for (const name of ["twinkle-large", "twinkle-small-a", "twinkle-small-b"]) {
      const kf = css.match(new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`));
      expect(kf).not.toBeNull();
      expect(kf![1]).toContain("opacity");
      expect(kf![1]).not.toContain("transform");
    }
    const media = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce) {\n  .twinkle-star-1"));
    expect(media).toMatch(/\.twinkle-star-3,\s*\.twinkle-extra-1,\s*\.twinkle-extra-2\s*\{\s*animation: none;/);
  });

  it("no longer uses the old whole-icon class", () => {
    for (const src of [chatPanel, peek, css]) expect(src).not.toContain("twinkle-icon");
  });
});
