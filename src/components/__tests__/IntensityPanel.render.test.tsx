import { renderToStaticMarkup } from "react-dom/server";
import type { ShiftLevel } from "../../service/shiftLevels";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => {
      if (k === "intensityHours") return `${o?.hours} h`;
      if (k === "intensityBlockedNote") return "NOTE";
      if (k === "intensityQuestion") return "QUESTION";
      return k;
    },
  }),
}));

import { IntensityPanel } from "../IntensityPanel";

const lvl = (shifts: number, feasible: boolean, staffGap = 0): ShiftLevel =>
  ({
    shifts,
    duration: 24 / shifts,
    feasible,
    staffGap,
    postGap: 0,
    restBetween: 0,
    shiftsPerWorker: 1,
    workHours: 8,
  }) as unknown as ShiftLevel;

const render = (levels: ShiftLevel[], selected: ShiftLevel | null, variant: "desktop" | "mobile" = "mobile") =>
  renderToStaticMarkup(
    <IntensityPanel
      levels={levels}
      selectedLevel={selected}
      postsCount={2}
      staffCount={5}
      onLevelChange={() => {}}
      variant={variant}
    />
  );

describe("IntensityPanel chips render", () => {
  const levels = [lvl(3, true), lvl(4, true), lvl(6, true), lvl(8, false, 2), lvl(12, false, 3)];

  it.each(["mobile", "desktop"] as const)("3 feasible + 2 blocked (%s)", (variant) => {
    const html = render(levels, levels[1], variant);
    expect(html.match(/<button/g)).toHaveLength(5);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(2);
    expect(html).toContain("+2");
    expect(html).toContain("+3");
    expect(html).toContain("8 h");
    expect(html).toContain("NOTE");
    expect(html).toContain("QUESTION");
  });

  it("the roster's own level needs staff: shown selected AND blocked, with its +N and the count", () => {
    // the reported weekly case: every option needs 6 more people, the roster has 1 shift a day
    const weekly = [lvl(1, false, 6), lvl(2, false, 6), lvl(4, false, 6)];
    const html = renderToStaticMarkup(
      <IntensityPanel
        levels={weekly}
        selectedLevel={null}
        currentLevel={weekly[0]}
        postsCount={7}
        staffCount={8}
        onLevelChange={() => {}}
        variant="mobile"
      />
    );
    const chips = html.match(/<button[^>]*>.*?<\/button>/g)!;
    expect(chips).toHaveLength(3);
    // selected (pressed) and blocked (disabled) at once, with a dark outline, the gap instead of hours
    expect(chips[0]).toContain('aria-pressed="true"');
    expect(chips[0]).toContain('aria-disabled="true"');
    expect(chips[0]).toContain("border-2 border-foreground");
    expect(chips[0]).toContain("+6");
    expect(chips[0]).not.toContain("24 h");
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    // the count under the chips
    expect(html).toContain('data-testid="intensity-staff-gap"');
  });

  it("a blocked current level wins over a feasible selection (one selected chip, no stats for another level)", () => {
    const daily = [lvl(1, true), lvl(3, false, 1)];
    const html = renderToStaticMarkup(
      <IntensityPanel
        levels={daily}
        selectedLevel={daily[0]}
        currentLevel={daily[1]}
        postsCount={2}
        staffCount={3}
        onLevelChange={() => {}}
        variant="desktop"
      />
    );
    const chips = html.match(/<button[^>]*>.*?<\/button>/g)!;
    expect(chips[0]).not.toContain('aria-pressed="true"');
    expect(chips[1]).toContain('aria-pressed="true"');
    expect(html).not.toContain("howItWorks");
  });

  it("a feasible current level changes nothing", () => {
    const html = render(levels, levels[1]);
    const withCurrent = renderToStaticMarkup(
      <IntensityPanel
        levels={levels}
        selectedLevel={levels[1]}
        currentLevel={levels[1]}
        postsCount={2}
        staffCount={5}
        onLevelChange={() => {}}
        variant="mobile"
      />
    );
    expect(withCurrent).toBe(html);
    expect(html).not.toContain('data-testid="intensity-staff-gap"');
  });

  it("all feasible: no note, no blocked chips", () => {
    const all = [lvl(3, true), lvl(4, true)];
    const html = render(all, all[0]);
    expect(html).not.toContain("NOTE");
    expect(html).not.toContain("aria-disabled");
  });
});

describe("IntensityPanel with missing qualifications", () => {
  const GAP = { missing: 2, text: "חסרים בעלי הסמכה ״נהג״: 2" };
  const SHIELD = "tabler-icon-shield-check";
  const levels = [lvl(1, true), lvl(2, true), lvl(3, false, 4)];
  const gapFromTwo = (l: ShiftLevel) => (l.shifts > 1 ? GAP : null);
  const panel = (current: ShiftLevel, qualificationGap?: (l: ShiftLevel) => typeof GAP | null, list = levels) =>
    renderToStaticMarkup(
      <IntensityPanel
        levels={list}
        selectedLevel={current.feasible ? current : null}
        currentLevel={current}
        qualificationGap={qualificationGap}
        postsCount={2}
        staffCount={5}
        onLevelChange={() => {}}
        variant="desktop"
      />
    );
  const chipsOf = (html: string) => html.match(/<button[^>]*>.*?<\/button>/g)!;

  it("the roster's own shifts lack qualified people: a shield and +N, selected and blocked, and a red line", () => {
    const html = panel(levels[1], gapFromTwo);
    const chips = chipsOf(html);
    expect(chips[1]).toContain(SHIELD);
    expect(chips[1]).toContain("+2");
    expect(chips[1]).toContain('aria-pressed="true"');
    expect(chips[1]).toContain('aria-disabled="true"');
    expect(chips[1]).toContain(`— ${GAP.text}"`);
    expect(html).toContain(`<span data-testid="intensity-qualification-gap" class="text-xs text-red-500">${GAP.text}</span>`);
    expect(html).not.toContain("howItWorks");
    // the option that works stays open
    expect(chips[0]).not.toContain("aria-disabled");
  });

  it("an option that lacks people as well keeps today's chip", () => {
    const chips = chipsOf(panel(levels[1], gapFromTwo));
    expect(chips[2]).toContain("+4");
    expect(chips[2]).not.toContain(SHIELD);
    const own = panel(levels[2], gapFromTwo);
    expect(own).toContain('data-testid="intensity-staff-gap"');
    expect(own).not.toContain("intensity-qualification-gap");
  });

  it("only another option is blocked: no red line, a quiet note names the qualification", () => {
    const html = panel(levels[0], gapFromTwo, levels.slice(0, 2));
    expect(html).not.toContain("intensity-qualification-gap");
    expect(html).not.toContain("NOTE");
    expect(html).toContain(`<p class="text-xs text-muted-foreground text-center">${GAP.text}</p>`);
  });

  it("nothing missing: the same markup as without the prop", () => {
    for (const current of levels) expect(panel(current, () => null)).toBe(panel(current));
  });
});
