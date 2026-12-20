import { jsPDF } from "jspdf";
import { processRtl, shapeHebrew, toVisualOrder } from "@/service/pdf/rtlText";

describe("toVisualOrder (Hebrew document)", () => {
  const cases: [string, string][] = [
    ["עובד 12", "12 דבוע"],
    ["עובד 10", "10 דבוע"],
    ["עמדה 7", "7 הדמע"],
    ["שבת 19.12", "19.12 תבש"],
    ["יום א 20.12", "20.12 א םוי"],
    ["יום א׳ 20.12", "20.12 ׳א םוי"],
    ["Dana", "Dana"],
    ["דנה (ערב) 2", "2 (ברע) הנד"],
    ["08:00–13:00", "08:00–13:00"],
    ["08:00-13:00", "08:00-13:00"],
    ["צוות A1", "A1 תווצ"],
    ["סידור 19.12–25.12", "25.12–19.12 רודיס"],
    ["יוסף בן דוד", "דוד ןב ףסוי"],
    ["12 עובד", "דבוע 12"],
    ["Bar מנהל", "להנמ Bar"],
    ["", ""],
  ];
  it.each(cases)("%s", (input, visual) => {
    expect(toVisualOrder(input, true)).toBe(visual);
    expect(processRtl(input)).toBe(visual);
  });

  it("keeps the space between a name and its number (the reported 'עובד21' bug)", () => {
    const out = processRtl("עובד 12");
    expect(out).toContain("12 ");
    expect(out).not.toContain("21");
  });

  it("drops invisible direction marks that the font cannot draw", () => {
    expect(toVisualOrder("‏שבת 19.12", true)).toBe("19.12 תבש");
  });
});

describe("toVisualOrder (English document)", () => {
  const cases: [string, string][] = [
    ["Hello 123", "Hello 123"],
    ["עובד 1", "1 דבוע"],
    ["Bar מנהל", "Bar להנמ"],
    ["יוסף בן דוד", "דוד ןב ףסוי"],
    ["Post 3: דנה", "Post 3: הנד"],
  ];
  it.each(cases)("%s", (input, visual) => {
    expect(toVisualOrder(input, false)).toBe(visual);
    expect(shapeHebrew(input)).toBe(visual);
  });
});

describe("toVisualOrder agrees with jsPDF's own Unicode BiDi engine", () => {
  type Engine = { doBidiReorder: (text: string) => string };
  const Bidi = (jsPDF as unknown as { __bidiEngine__: new (o: object) => Engine }).__bidiEngine__;
  const engine = (rtl: boolean) =>
    new Bidi({
      isInputVisual: false,
      isOutputVisual: true,
      isInputRtl: rtl,
      isOutputRtl: false,
      isSymmetricSwapping: true,
    });
  const samples = [
    "עובד 12",
    "עמדה 7",
    "שבת 19.12",
    "יום א 20.12",
    "דנה (ערב) 2",
    "צוות A1",
    "סידור 19.12–25.12",
    "יוסף בן דוד",
    "Bar מנהל",
  ];
  // Not compared: "משמרת 08:00-13:00". UAX #9 applies W2 (numbers after Hebrew become AN) before
  // W4, so the hyphen is not absorbed and browsers draw "13:00-08:00 משמרת"; jsPDF's engine joins
  // the range anyway. toVisualOrder follows the standard (what the app shows on screen).
  it.each(samples)("%s", (s) => {
    expect(toVisualOrder(s, true)).toBe(engine(true).doBidiReorder(s));
    expect(toVisualOrder(s, false)).toBe(engine(false).doBidiReorder(s));
  });
});
