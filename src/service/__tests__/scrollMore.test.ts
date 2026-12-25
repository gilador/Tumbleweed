import {
  centredScrollTop,
  chevronPointing,
  computeHorizontalScrollMore,
  computeVerticalScrollMore,
  horizontalFadeMask,
  horizontalStep,
  pageDownDelta,
  verticalFadeMask,
} from "../scrollMore";

/** Bottoms of `count` rows of `height` px, stacked from the top of the content. */
const rows = (count: number, height = 40) => Array.from({ length: count }, (_, i) => (i + 1) * height);

describe("computeVerticalScrollMore", () => {
  it("15 positions, 5 visible: 10 hidden below, nothing above", () => {
    expect(
      computeVerticalScrollMore({ scrollTop: 0, clientHeight: 200, scrollHeight: 600, rowBottoms: rows(15) })
    ).toEqual({ canScrollUp: false, canScrollDown: true, hiddenBelow: 10 });
  });

  it("scrolled one page: more above and below, the count follows", () => {
    expect(
      computeVerticalScrollMore({ scrollTop: 200, clientHeight: 200, scrollHeight: 600, rowBottoms: rows(15) })
    ).toEqual({ canScrollUp: true, canScrollDown: true, hiddenBelow: 5 });
  });

  it("at the end: nothing below, so no pill", () => {
    expect(
      computeVerticalScrollMore({ scrollTop: 400, clientHeight: 200, scrollHeight: 600, rowBottoms: rows(15) })
    ).toEqual({ canScrollUp: true, canScrollDown: false, hiddenBelow: 0 });
  });

  it("a half-hidden row counts as hidden", () => {
    expect(
      computeVerticalScrollMore({ scrollTop: 0, clientHeight: 220, scrollHeight: 600, rowBottoms: rows(15) }).hiddenBelow
    ).toBe(10);
  });

  it("everything fits: no cue at all", () => {
    expect(
      computeVerticalScrollMore({ scrollTop: 0, clientHeight: 600, scrollHeight: 600, rowBottoms: rows(15) })
    ).toEqual({ canScrollUp: false, canScrollDown: false, hiddenBelow: 0 });
  });

  it("only padding below the last row (floating-button clearance) is not 'more'", () => {
    expect(
      computeVerticalScrollMore({ scrollTop: 0, clientHeight: 600, scrollHeight: 672, rowBottoms: rows(15) })
    ).toEqual({ canScrollUp: false, canScrollDown: false, hiddenBelow: 0 });
  });

  it("sub-pixel overflow (fractional row heights) is not 'more'", () => {
    expect(
      computeVerticalScrollMore({ scrollTop: 0, clientHeight: 599.5, scrollHeight: 600, rowBottoms: rows(15) })
        .canScrollDown
    ).toBe(false);
  });

  it("without a row model there is no count", () => {
    expect(computeVerticalScrollMore({ scrollTop: 0, clientHeight: 200, scrollHeight: 600 })).toEqual({
      canScrollUp: false,
      canScrollDown: true,
      hiddenBelow: null,
    });
  });

  it("30 staff with 3 visible: 27 more", () => {
    expect(
      computeVerticalScrollMore({ scrollTop: 0, clientHeight: 138, scrollHeight: 1380, rowBottoms: rows(30, 46) })
        .hiddenBelow
    ).toBe(27);
  });
});

describe("computeHorizontalScrollMore", () => {
  it("LTR at the start: more toward the end only", () => {
    expect(computeHorizontalScrollMore(0, 1200, 800)).toEqual({ canScrollStart: false, canScrollEnd: true });
  });

  it("RTL scrolled toward the end (negative scrollLeft): both ways", () => {
    expect(computeHorizontalScrollMore(-200, 1200, 800)).toEqual({ canScrollStart: true, canScrollEnd: true });
  });

  it("RTL at the end: more toward the start only", () => {
    expect(computeHorizontalScrollMore(-400, 1200, 800)).toEqual({ canScrollStart: true, canScrollEnd: false });
  });

  it("fits: no arrows", () => {
    expect(computeHorizontalScrollMore(0, 800, 800)).toEqual({ canScrollStart: false, canScrollEnd: false });
  });
});

describe("chevronPointing: an arrow points at the edge it sits on", () => {
  it("LTR: start (left edge) points left, end (right edge) points right", () => {
    expect(chevronPointing("start", "ltr")).toBe("left");
    expect(chevronPointing("end", "ltr")).toBe("right");
  });

  it("RTL: start (right edge) points right, end (left edge) points left", () => {
    expect(chevronPointing("start", "rtl")).toBe("right");
    expect(chevronPointing("end", "rtl")).toBe("left");
  });
});

describe("horizontalStep", () => {
  it("LTR: end is a positive delta, start negative", () => {
    expect(horizontalStep("end", "ltr", 0, 100)).toBe(100);
    expect(horizontalStep("start", "ltr", 300, 100)).toBe(-100);
  });

  it("RTL (negative scrollLeft): end moves left (negative), start moves right", () => {
    expect(horizontalStep("end", "rtl", 0, 100)).toBe(-100);
    expect(horizontalStep("start", "rtl", -300, 100)).toBe(100);
  });
});

describe("fade masks", () => {
  it("vertical: none when nothing is hidden", () => {
    expect(verticalFadeMask(false, false)).toBe("");
  });

  it("vertical: only the bottom edge fades while more is below", () => {
    const mask = verticalFadeMask(false, true);
    expect(mask).toContain("#000 0");
    expect(mask).toMatch(/transparent 100%\)$/);
  });

  it("vertical: both edges fade in the middle", () => {
    const mask = verticalFadeMask(true, true);
    expect(mask.startsWith("linear-gradient(to bottom, transparent 0")).toBe(true);
    expect(mask).toMatch(/transparent 100%\)$/);
  });

  it("horizontal: in RTL more toward the end fades the LEFT edge", () => {
    const mask = horizontalFadeMask(false, true, "rtl");
    expect(mask.startsWith("linear-gradient(to right, transparent 0")).toBe(true);
    expect(mask).toMatch(/#000 100%\)$/);
  });

  it("horizontal: in LTR more toward the end fades the RIGHT edge", () => {
    const mask = horizontalFadeMask(false, true, "ltr");
    expect(mask.startsWith("linear-gradient(to right, #000 0")).toBe(true);
    expect(mask).toMatch(/transparent 100%\)$/);
  });
});

describe("pageDownDelta", () => {
  it("scrolls most of a page, never less than a row-ish step", () => {
    expect(pageDownDelta(400)).toBe(360);
    expect(pageDownDelta(10)).toBe(24);
  });
});

describe("centredScrollTop", () => {
  const row = { scrollTop: 100, clientHeight: 200, scrollerTop: 50, rowTop: 450, rowHeight: 40 };

  it("puts the row in the middle, wherever the scroller is on the page", () => {
    expect(centredScrollTop(row)).toBe(420);
    expect(centredScrollTop({ ...row, scrollerTop: 0, rowTop: 400 })).toBe(420);
  });

  it("stays at the top for a row near the start", () => {
    expect(centredScrollTop({ ...row, scrollTop: 0, rowTop: 60 })).toBe(0);
  });
});
