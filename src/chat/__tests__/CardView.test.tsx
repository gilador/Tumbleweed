import { renderToStaticMarkup } from "react-dom/server";
import { CardView } from "../CardView";
import type { Card, CardRow } from "../types";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => ({ "chat.yes": "Yes", "chat.no": "No", "chat.inactive": "No longer active" })[k] ?? k, i18n: { language: "en" } }),
}));

const row = (over: Partial<CardRow>): CardRow => ({ id: "r1", text: "Shifts: 3 a day of 4 h → 4 a day of 3 h", tone: "normal", changes: [], ...over });
const card = (...rows: CardRow[]): Card => ({ id: "c1", fingerprint: "f", sourceText: "x", ops: [], rows });
const render = (c: Card, props: Partial<Parameters<typeof CardView>[0]> = {}) =>
  renderToStaticMarkup(<CardView card={c} settled={false} disabled={false} onDecide={() => {}} {...props} />);

describe("CardView", () => {
  it("a destructive row's title keeps the normal colour", () => {
    const html = render(card(row({ tone: "destructive", warning: "The 12 current assignments are cleared." })));
    expect(html).not.toContain("text-destructive");
    expect(html).toContain('class="font-medium text-foreground">Shifts: 3 a day');
  });

  it("renders the warning as an amber line with an icon, and details as a list", () => {
    const html = render(card(row({ tone: "warning", warning: "The 12 current assignments are cleared.", details: ["About 2 shifts per person a day.", "Break: 4 h → 2 h."] })));
    expect(html).toMatch(/data-testid="chat-card-warning"[^>]*class="[^"]*amber|class="[^"]*amber[^"]*" data-testid="chat-card-warning"/);
    expect(html).toContain("<svg");
    expect(html).toContain("The 12 current assignments are cleared.");
    expect(html).toContain("<li>About 2 shifts per person a day.</li><li>Break: 4 h → 2 h.</li>");
  });

  it("a blocked row is still red, and Yes is disabled", () => {
    const html = render(card(row({ blocked: "Noa is unavailable then." })));
    expect(html).toMatch(/class="text-xs text-destructive"[^>]*>Noa is unavailable then\./);
    expect(html).toMatch(/data-testid="chat-yes"[^>]*disabled|disabled=""[^>]*data-testid="chat-yes"/);
  });

  it("Yes is primary, No is ghost, both at least 40px high", () => {
    const html = render(card(row({})));
    expect(html).toMatch(/bg-primary[^"]*min-h-10[^"]*"[^>]*data-testid="chat-yes"|min-h-10[^"]*"[^>]*data-testid="chat-yes"/);
    expect(html).toMatch(/hover:bg-accent[^"]*min-h-10[^"]*"[^>]*data-testid="chat-no"/);
    expect(html).not.toContain("border-input");
  });

  it("after an answer it collapses to the muted titles and an Applied / Cancelled marker, with no buttons", () => {
    const applied = render(card(row({ tone: "destructive" }), row({ id: "r2", text: "Remove person: Daniel" })), { settled: true, outcome: "applied" });
    expect(applied).toContain('data-state="applied"');
    expect(applied).toContain("text-muted-foreground");
    expect(applied).toContain("Remove person: Daniel");
    expect(applied).toMatch(/data-testid="chat-card-outcome">Applied</);
    expect(applied).not.toContain("chat-yes");
    expect(applied).not.toContain("chat-no");
    expect(render(card(row({})), { settled: true, outcome: "cancelled" })).toMatch(/>Cancelled</);
    expect(render(card(row({})), { settled: true })).toContain("No longer active");
  });
});
