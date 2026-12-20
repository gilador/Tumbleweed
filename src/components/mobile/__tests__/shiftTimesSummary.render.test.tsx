import { renderToStaticMarkup } from "react-dom/server";
import type { ShiftLevel } from "../../../service/shiftLevels";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => {
      if (k === "intensityHours") return `${o?.hours} שע׳`;
      if (k === "singleDay") return "יומי";
      if (k === "weeklyRoster") return "שבועי";
      return k;
    },
  }),
}));

// analytics reads import.meta.env, which Jest cannot parse; the summary does not track anything.
jest.mock("../../../lib/analytics", () => ({ trackEvent: () => {} }));

import { ShiftTimesSummary } from "../ShiftTimesCard";

const level = (shifts: number, duration: number) => ({ shifts, duration }) as unknown as ShiftLevel;

const text = (html: string) => html.replace(/<[^>]+>/g, "");

describe("ShiftTimesSummary", () => {
  it("reads mode · hours · shifts × length", () => {
    const html = renderToStaticMarkup(
      <ShiftTimesSummary scheduleMode="24h" startTime="08:00" endTime="18:00" level={level(2, 5)} />
    );
    expect(text(html)).toBe("יומי · 08:00–18:00 · 2 × 5 שע׳");
  });

  it("puts the numeric parts in ltr spans and truncates the line", () => {
    const html = renderToStaticMarkup(
      <ShiftTimesSummary scheduleMode="24h" startTime="08:00" endTime="18:00" level={level(3, 10 / 3)} />
    );
    expect(html).toContain('<span dir="ltr">08:00–18:00</span>');
    expect(html).toContain('<span dir="ltr">3 × 3.3 שע׳</span>');
    expect(html).toMatch(/data-testid="shift-times-summary" class="[^"]*\btruncate\b/);
    expect(html).toMatch(/data-testid="shift-times-summary" class="[^"]*\bmin-w-0\b/);
  });

  it("the mode goes first on narrow phones (hidden below 420px)", () => {
    const html = renderToStaticMarkup(
      <ShiftTimesSummary scheduleMode="7d" startTime="06:00" endTime="22:00" level={null} />
    );
    expect(html).toMatch(/data-testid="shift-times-summary-mode" class="hidden min-\[420px\]:inline">שבועי · </);
  });

  it("omits the shifts part when no level is selected", () => {
    const html = renderToStaticMarkup(
      <ShiftTimesSummary scheduleMode="7d" startTime="06:00" endTime="22:00" level={null} />
    );
    expect(text(html)).toBe("שבועי · 06:00–22:00");
  });
});
