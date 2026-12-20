import {
  fitRowHeight,
  flooredRowHeight,
  rowsListHeight,
  ROW_BASE_HEIGHT,
  ROW_MIN_HEIGHT,
  ROW_MAX_HEIGHT,
} from "../fitRowHeight";

describe("rowsListHeight", () => {
  const base = { scrollerChrome: 4, headHeight: 33, cardBorders: 2 };

  it("the scroller's whole height less its chrome, the head and the card borders (nothing kept under the cards)", () => {
    expect(rowsListHeight({ ...base, roomHeight: 400 })).toBe(400 - 4 - 33 - 2);
    expect(rowsListHeight({ ...base, roomHeight: 400.5 })).toBeCloseTo(400.5 - 39, 9);
  });

  it("does not depend on anything but the room and the chrome", () => {
    const a = rowsListHeight({ ...base, roomHeight: 300 });
    expect(rowsListHeight({ ...base, roomHeight: 300 })).toBe(a);
    expect(rowsListHeight({ ...base, roomHeight: 340 })).toBe(a + 40);
  });

  it("the owner's case: the 40px band once kept for the button now holds one more whole row", () => {
    // 8 posts; the room that used to give 5 rows + a 40px button band
    const room = 5 * 40 + 40 + 39;
    const list = rowsListHeight({ ...base, roomHeight: room });
    const row = flooredRowHeight(list, 8);
    expect(row).toBe(40);
    expect(Math.floor(list / row)).toBe(6);
    expect(row * 6).toBeLessThanOrEqual(list);
  });
});

describe("flooredRowHeight", () => {
  it("rounds down to 3 decimals, so the rows never overflow their room", () => {
    const list = 279;
    const r = flooredRowHeight(list, 10);
    expect(r).toBe(Math.floor((279 / 7) * 1000) / 1000);
    expect(r * 7).toBeLessThanOrEqual(list);
  });

  it("keeps the base height when everything fits", () => {
    expect(flooredRowHeight(400, 5)).toBe(40);
  });
});

describe("fitRowHeight", () => {
  it("squeezes to show one more row", () => {
    expect(fitRowHeight(279, 10)).toBeCloseTo(279 / 7, 9);
    expect(fitRowHeight(250, 10)).toBeCloseTo(250 / 6, 9);
  });

  it("keeps the base height when everything fits or nothing overflows", () => {
    expect(fitRowHeight(280, 10)).toBe(40);
    expect(fitRowHeight(279, 6)).toBe(40);
  });

  it("fits all rows when squeezing makes them just fit", () => {
    expect(fitRowHeight(279, 7)).toBeCloseTo(279 / 7, 9);
  });

  it("caps stretched rows at the maximum", () => {
    expect(fitRowHeight(100, 10)).toBe(ROW_MAX_HEIGHT);
  });

  it("falls back to the base height for unusable input", () => {
    expect(fitRowHeight(30, 10)).toBe(40);
    expect(fitRowHeight(NaN, 10)).toBe(40);
    expect(fitRowHeight(300, 0)).toBe(40);
  });

  it("always lands on a whole number of rows within bounds", () => {
    for (let h = 40; h <= 800; h++) {
      const r = fitRowHeight(h, 50);
      expect(r).toBeGreaterThanOrEqual(ROW_MIN_HEIGHT);
      expect(r).toBeLessThanOrEqual(ROW_MAX_HEIGHT);
      if (r < ROW_MAX_HEIGHT) {
        const n = h / r;
        expect(Math.abs(n - Math.round(n))).toBeLessThan(1e-6);
      }
    }
    expect(ROW_BASE_HEIGHT).toBe(40);
  });
});
