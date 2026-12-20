import { AVATAR_PALETTE, paletteForId } from "../avatarPalette";

describe("avatar palette", () => {
  it("every entry is a soft tint with one hue for both themes", () => {
    for (const entry of AVATAR_PALETTE) {
      const m = entry.match(
        /^bg-([a-z]+)-100 text-([a-z]+)-800 dark:bg-([a-z]+)-400\/20 dark:text-([a-z]+)-300$/,
      );
      expect(m).not.toBeNull();
      const [, a, b, c, d] = m as RegExpMatchArray;
      expect(new Set([a, b, c, d]).size).toBe(1);
    }
  });

  it("has no solid bright fills and no repeated hue", () => {
    expect(AVATAR_PALETTE.join(" ")).not.toMatch(/-500|text-white/);
    expect(new Set(AVATAR_PALETTE).size).toBe(AVATAR_PALETTE.length);
  });

  it("gives the same person the same colour every time", () => {
    expect(paletteForId("worker-7")).toBe(paletteForId("worker-7"));
    expect(AVATAR_PALETTE).toContain(paletteForId("worker-7"));
  });
});
