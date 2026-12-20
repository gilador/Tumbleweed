import { readFileSync } from "fs";
import { join } from "path";
import {
  SLIDE_CLOSED,
  SLIDE_OPEN,
  afterMeasure,
  armSlide,
  chooseSlideMode,
  prefersReducedMotion,
  settleSlide,
  slideLook,
  toggleSlide,
} from "../animateLayoutChange";
import type { SlideState } from "../animateLayoutChange";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const sizes = { staffPx: 300, assistantPx: 480 };
const measure = jest.fn(() => sizes);

beforeEach(() => measure.mockClear());

describe("chooseSlideMode", () => {
  it("is instant with reduced motion or in the compact layout, a slide otherwise", () => {
    expect(chooseSlideMode({ reducedMotion: true, compact: false })).toBe("instant");
    expect(chooseSlideMode({ reducedMotion: false, compact: true })).toBe("instant");
    expect(chooseSlideMode({ reducedMotion: false, compact: false })).toBe("slide");
  });
  it("reads prefers-reduced-motion", () => {
    const win = (matches: boolean) => ({ matchMedia: () => ({ matches }) }) as unknown as Window;
    expect(prefersReducedMotion(win(true))).toBe(true);
    expect(prefersReducedMotion(win(false))).toBe(false);
    expect(prefersReducedMotion({} as Window)).toBe(false);
  });
});

describe("slide state machine", () => {
  it("maximize: measure the open panes, commit them, then arm towards 0, then closed", () => {
    const closing = toggleSlide(SLIDE_OPEN, true, measure);
    expect(measure).toHaveBeenCalledTimes(1);
    expect(closing).toEqual({ phase: "closing", collapsed: false, armed: false, ...sizes });
    const armed = armSlide(closing);
    expect(armed).toEqual({ ...closing, armed: true, collapsed: true });
    expect(settleSlide(armed)).toBe(SLIDE_CLOSED);
  });

  it("restore: un-hide to measure, start at 0, arm towards the measured sizes, then open", () => {
    const measuring = toggleSlide(SLIDE_CLOSED, false, measure);
    expect(measuring.phase).toBe("measuring");
    expect(slideLook(measuring).panesHidden).toBe(false);
    const opening = afterMeasure(sizes);
    expect(opening).toEqual({ phase: "opening", collapsed: true, armed: false, ...sizes });
    const armed = armSlide(opening);
    expect(armed).toEqual({ ...opening, armed: true, collapsed: false });
    expect(settleSlide(armed)).toBe(SLIDE_OPEN);
  });

  it("reverses mid-slide from where it is, keeping the full sizes and the transition", () => {
    const closing = armSlide(toggleSlide(SLIDE_OPEN, true, measure));
    const reopening = toggleSlide(closing, false, measure);
    expect(reopening).toEqual({ ...closing, phase: "opening", collapsed: false });
    const reclosing = toggleSlide(reopening, true, measure);
    expect(reclosing).toEqual({ ...closing, phase: "closing", collapsed: true });
    expect(measure).toHaveBeenCalledTimes(1);
    expect(toggleSlide(toggleSlide(SLIDE_CLOSED, false, measure), true, measure)).toBe(SLIDE_CLOSED);
  });

  it("ignores repeats of the same target and never ends half-open", () => {
    expect(toggleSlide(SLIDE_OPEN, false, measure)).toBe(SLIDE_OPEN);
    expect(toggleSlide(SLIDE_CLOSED, true, measure)).toBe(SLIDE_CLOSED);
    expect(settleSlide(SLIDE_OPEN)).toBe(SLIDE_OPEN);
    expect(settleSlide(SLIDE_CLOSED)).toBe(SLIDE_CLOSED);
    expect(armSlide(SLIDE_OPEN)).toBe(SLIDE_OPEN);
  });
});

describe("slideLook", () => {
  it("open: the stored sizes apply, the lines are there", () => {
    const look = slideLook(SLIDE_OPEN);
    expect(look).toEqual({ panesHidden: false, linesShown: true, armed: false });
  });

  it("closed: the panes are hidden, the lines gone", () => {
    expect(slideLook(SLIDE_CLOSED)).toEqual({ panesHidden: true, linesShown: false, armed: false });
  });

  it("no transition until armed (the start sizes are committed first)", () => {
    const look = slideLook({ phase: "closing", collapsed: false, armed: false, ...sizes });
    expect(look.staffRowStyle).toMatchObject({ height: 300, opacity: 1, overflow: "hidden", transition: undefined });
    expect(look.assistantStyle).toMatchObject({ width: 480, transition: undefined });
    expect(look.dataSlide).toBe("expanded");
  });

  it("armed: both borders slide with one easing; content keeps its full size", () => {
    const look = slideLook({ phase: "closing", collapsed: true, armed: true, ...sizes });
    const ease = "240ms cubic-bezier(0.2, 0, 0, 1)";
    expect(look.staffRowStyle).toMatchObject({ height: 0, opacity: 0, transition: `height ${ease}, opacity ${ease}` });
    expect(look.assistantStyle).toMatchObject({ width: 0, opacity: 0, transition: `width ${ease}, opacity ${ease}` });
    expect(look.staffChildStyle).toEqual({ height: 300 });
    expect((look.assistantStyle as Record<string, unknown>)["--slide-frozen-width"]).toBe("480px");
    // the line's room is taken by the roster / main column, so nothing overflows or jumps at the end
    expect(look.rosterStyle).toEqual({ marginBottom: -16, transition: `margin-bottom ${ease}` });
    expect(look.mainStyle).toEqual({ marginInlineEnd: -16, transition: `margin-inline-end ${ease}` });
    expect(look.dataSlide).toBe("collapsed");
    expect(look.armed).toBe(true);
  });

  it("is pure: it never touches the stored sizes", () => {
    const s: SlideState = { phase: "opening", collapsed: false, armed: true, ...sizes };
    const copy = { ...s };
    slideLook(s);
    expect(s).toEqual(copy);
    const src = read("animateLayoutChange.ts");
    expect(src).not.toMatch(/write(StaffRowHeight|AssistantWidth)|localStorage/);
  });
});

describe("VariantLayout slide wiring (source)", () => {
  const layout = read("VariantLayout.tsx");
  const c = layout.slice(layout.indexOf('data-layout="c"'));
  const css = read("../../index.css");

  it("only the drag lines write the stored sizes", () => {
    expect(layout.match(/writeStaffRowHeight\(/g)).toHaveLength(1);
    expect(layout.match(/writeAssistantWidth\(/g)).toHaveLength(1);
    expect(layout).toMatch(/onResize=\{\(px\) => \{\s*setStaffRowHeight\(px\);\s*writeStaffRowHeight\(px\);/);
  });

  it("drives the slide from maximized, instant with reduced motion / compact, with a timeout safety", () => {
    expect(layout).toContain("chooseSlideMode({ reducedMotion: prefersReducedMotion(), compact })");
    expect(layout).toContain("setSlide(toggleSlide(slideRef.current, target, measurePanes));");
    expect(layout).toContain("setSlide(afterMeasure(measurePanes()));");
    expect(layout).toContain("void staffRowRef.current?.offsetHeight;");
    expect(layout).toContain("setSlide(armSlide(slide));");
    expect(layout).toContain("window.setTimeout(() => setSlide(settleSlide), SLIDE_MS + 60)");
  });

  it("applies the transient styles over the stored ones, and hides the closed panes", () => {
    expect(c).toContain('data-slide={look.dataSlide}');
    expect(c).toContain("style={look.mainStyle}");
    expect(c).toContain("style={look.rosterStyle}");
    expect(c).toContain("...look.staffRowStyle,");
    expect(c).toContain("...look.assistantStyle,");
    expect(c.match(/aria-hidden=\{look\.panesHidden \? true : undefined\}/g)).toHaveLength(2);
    expect(c).toContain('className={`${look.panesHidden ? "hidden" : "flex"} flex-none gap-4`}');
    expect(c).toContain('className={`${look.panesHidden ? "hidden" : "flex"} min-h-0 flex-none flex-col`}');
    expect(c).toMatch(/\{look\.linesShown && \(\s*<StaffRowResizeHandle/);
    expect(c).toMatch(/\{look\.linesShown && \(\s*<AssistantResizeHandle/);
  });

  it("CSS: the lines ignore the pointer and fade only while sliding; the closing assistant keeps its width", () => {
    expect(css).toMatch(/\[data-layout="c"\]\[data-slide\] \[data-testid="staff-row-resize"\],\s*\[data-layout="c"\]\[data-slide\] \[data-testid="assistant-resize"\] \{\s*pointer-events: none;/);
    expect(css).toMatch(/\[data-slide-armed\] \[data-testid="assistant-resize"\] \{\s*transition: opacity 240ms cubic-bezier\(0\.2, 0, 0, 1\);/);
    expect(css).toMatch(/\[data-slide\] \[data-slide-pane="assistant"\] > \* \{\s*width: var\(--slide-frozen-width\);/);
  });

  it("has no View Transition or FLIP code left", () => {
    for (const src of [css, layout, read("animateLayoutChange.ts"), read("../ShiftManager.tsx")]) {
      expect(src).not.toMatch(/view-transition|startViewTransition|flushSync|\.animate\(/);
    }
  });
});
