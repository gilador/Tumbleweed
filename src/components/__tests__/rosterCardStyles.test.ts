// Current layouts: the roster's shift cards are dense, keep their width while a post is being
// named, and settle on whole rows when a card scrolls inside itself. The rules live in index.css,
// scoped by [data-layout] (the legacy layout renders none).
import { readFileSync } from "fs";
import { resolve } from "path";

const css = readFileSync(resolve(__dirname, "../../index.css"), "utf8");

function rule(selector: string): string {
  const i = css.indexOf(`${selector} {`);
  expect(i).toBeGreaterThan(-1);
  return css.slice(i, css.indexOf("}", i));
}

describe("roster card styles in the current layouts", () => {
  it("every row is exactly the same dense height, assigned or not", () => {
    const row = rule("[data-layout] .schedule-scroll .row");
    expect(row).toContain("height: 2.5rem");
    expect(row).toContain("padding-block: 0");
  });

  it("layout C: a card is as tall as its rows, and a scrolling card ends on a whole row", () => {
    const card = rule('[data-layout="c"] .schedule-scroll .m-shift-block');
    expect(card).toContain("height: auto");
    expect(card).toContain("max-height: 100%");
    // 35px = the time header (33px) plus the card's two borders; rows are 2.5rem
    expect(
      rule('[data-layout="c"] .schedule-scroll:not([data-fit-rows]) .m-shift-block:has(> .head)')
    ).toContain("max-height: calc(round(down, 100% - 35px, 2.5rem) + 35px)");
  });

  it("layout C: while rows are fitted, they take the measured height", () => {
    const row = rule('[data-layout="c"] .schedule-scroll[data-fit-rows] .m-shift-block:has(> .head) .row');
    expect(row).toContain("height: var(--roster-row-h, 2.5rem)");
    expect(row).toContain("min-height: 0");
  });

  it("the table view measures the fitted row height and the roster opts in once", () => {
    const table = readFileSync(resolve(__dirname, "../AvailabilityTableView.tsx"), "utf8");
    expect(table).toMatch(/useFittedRowHeight\(\s*scrollContainerRef,\s*fitRows && groupBy === "time"/);
    expect(table).toContain("data-fit-rows");
    expect(table).toContain("--roster-row-h");
    const manager = readFileSync(resolve(__dirname, "../ShiftManager.tsx"), "utf8");
    expect(manager.split("fitRows={!isCurrent && !isShort}").length - 1).toBe(1);
  });

  it("layout C: the paddings under the cards are dropped so the card can use that room", () => {
    expect(
      rule('[data-layout="c"] [data-testid="roster-region"] .border-primary-rounded-lg')
    ).toContain("padding-bottom: 0 !important");
    expect(
      rule('[data-layout="c"] [data-testid="roster-region"] [data-testid="schedule-section-content"]')
    ).toContain("padding-bottom: 0");
  });

  it("a card that scrolls inside itself settles on a row boundary", () => {
    const list = rule("[data-layout] .schedule-scroll .m-shift-block > .overflow-y-auto");
    expect(list).toContain("scroll-snap-type: y proximity");
    expect(rule("[data-layout] .schedule-scroll .m-shift-block .row")).toContain(
      "scroll-snap-align: start"
    );
  });

  it("a card keeps only its vertical scroll to itself, so a sideways scroll over its rows moves the row of cards", () => {
    const list = rule("[data-layout] .schedule-scroll .m-shift-block > .overflow-y-auto");
    expect(list).toContain("overscroll-behavior-y: contain");
    // the shorthand would also contain the horizontal axis and swallow the sideways scroll
    expect(list).not.toMatch(/overscroll-behavior:/);
    expect(list).not.toMatch(/overscroll-behavior-x:/);
  });

  it("naming a new post does not widen the card: the field is as wide as its text", () => {
    const input = rule("input.pos-name[data-inline-rename]");
    expect(input).toContain("field-sizing: content");
    expect(input).toContain("flex: 0 1 auto");
  });
});
