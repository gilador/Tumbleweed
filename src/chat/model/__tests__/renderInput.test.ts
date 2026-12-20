/**
 * renderInput.ts gives byte-identical text to scripts/stage2/eval/render_input.py `render` for the
 * committed rows (__fixtures__/freeTextParity.json; the expected text was made by the Python
 * function, see scripts/make-free-text-fixtures.py).
 */
import { readFileSync } from "fs";
import { join } from "path";
import { renderInput } from "../renderInput";
import type { Fixture } from "../contractTypes";

const data = JSON.parse(readFileSync(join(__dirname, "__fixtures__", "freeTextParity.json"), "utf8")) as {
  fixtures: Record<string, Fixture>;
  rows: { id: string; fixture: string; sentence: string; waiting: unknown; render: string }[];
};

describe("renderInput parity with render_input.py", () => {
  it("covers English, Hebrew and waiting-card rows", () => {
    expect(data.rows.length).toBeGreaterThanOrEqual(40);
    expect(data.rows.some((r) => r.waiting !== null)).toBe(true);
    expect(data.rows.some((r) => /[\u0590-\u05FF]/.test(r.sentence))).toBe(true);
  });

  it.each(data.rows.map((r) => [r.id, r] as const))("%s", (_id, row) => {
    const fx = JSON.parse(JSON.stringify(data.fixtures[row.fixture])) as Fixture;
    if (row.waiting !== null) fx.waiting_card = row.waiting as Fixture["waiting_card"];
    const got = renderInput(fx, row.sentence);
    expect(got).toBe(row.render);
    expect(Buffer.from(got, "utf8").equals(Buffer.from(row.render, "utf8"))).toBe(true);
  });
});

describe("renderInput details (as render_input.py)", () => {
  const FX = {
    mode: "7d",
    start_date: "2026-12-06",
    today: "2026-12-07",
    weekend: ["friday", "saturday"],
    weekdays: ["sunday", "monday", "tuesday", "wednesday", "thursday"],
    shifts: [
      { label: "morning", start: "06:00" },
      { label: "afternoon", start: "14:00" },
      { label: "night", start: "22:00" },
    ],
    people: [
      { id: "noa", name: "Noa Levi" },
      { id: "dana_c", name: "Dana Cohen" },
      { id: "dana_c2", name: "Dana Cohen" },
    ],
    posts: [
      { id: "gate", name: "Gate" },
      { id: "kitchen", name: "Kitchen" },
    ],
    assignments: [{ post: "gate", day: "monday", shift: "06:00", person: "noa" }],
    unavailable: [],
  } as Fixture;

  it("matches the Python test's exact bytes", () => {
    expect(renderInput(FX, "put noa on the gate monday")).toBe(
      '{"v":1,"mode":"7d","start":"sunday 2026-12-06","today":"monday 2026-12-07",' +
        '"shifts":[{"label":"morning","start":"06:00"},{"label":"afternoon","start":"14:00"},' +
        '{"label":"night","start":"22:00"}],"posts":["Gate","Kitchen"],' +
        '"people":["Noa Levi","Dana Cohen","Dana Cohen"],"waiting":null,"command":"put noa on the gate monday"}',
    );
  });

  it("24h roster: start is null, a missing label is null", () => {
    const fx = {
      mode: "24h",
      today: "2026-12-07",
      shifts: [{ start: "00:00" }, { label: "morning", start: "06:00" }],
      people: [{ id: "a", name: "Omer Barak" }],
      posts: [{ id: "t", name: "Tower" }],
      assignments: [],
      unavailable: [],
    } as unknown as Fixture;
    expect(renderInput(fx, "x")).toBe(
      '{"v":1,"mode":"24h","start":null,"today":"monday 2026-12-07","shifts":[{"label":null,"start":"00:00"},' +
        '{"label":"morning","start":"06:00"}],"posts":["Tower"],"people":["Omer Barak"],"waiting":null,"command":"x"}',
    );
  });

  it("escapes control characters and quotes as json.dumps does, keeps Hebrew and emoji raw", () => {
    const got = renderInput(FX, 'a\tb\n"c"\\d\u0001 שלום 👍 \u2028');
    expect(got.endsWith('"command":"a\\tb\\n\\"c\\"\\\\d\\u0001 שלום 👍 \u2028"}')).toBe(true);
  });

  it("weekday names across years and leap days", () => {
    const at = (d: string) => JSON.parse(renderInput({ ...FX, today: d }, "x")).today;
    expect(at("2024-02-29")).toBe("thursday 2024-02-29");
    expect(at("2027-01-01")).toBe("friday 2027-01-01");
    expect(at("2026-12-13")).toBe("sunday 2026-12-13");
    expect(() => at("2026-02-29")).toThrow();
  });
});
