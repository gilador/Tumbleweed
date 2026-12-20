import { generateBadges } from "../badgeUtils";

describe("generateBadges", () => {
  it("generates badge from first+last name initials", () => {
    const badges = generateBadges([
      { id: "1", name: "נתן חתוקה" },
    ]);
    expect(badges.get("1")).toBe("נח");
  });

  it("generates badge from first two chars for single name", () => {
    const badges = generateBadges([
      { id: "1", name: "דנה" },
    ]);
    expect(badges.get("1")).toBe("דנ");
  });

  it("handles two-character name", () => {
    const badges = generateBadges([
      { id: "1", name: "דן" },
    ]);
    expect(badges.get("1")).toBe("דן");
  });

  it("resolves collision with extended first-name portion", () => {
    const badges = generateBadges([
      { id: "1", name: "יוסי כהן" },
      { id: "2", name: "יעל כהן" },
    ]);
    expect(badges.get("1")).toBe("יוכ");
    expect(badges.get("2")).toBe("יעכ");
  });

  // Changed on purpose: a collision used to end in an unrelated counter ("יוכ1" / "יוכ2"), which
  // read like other people. It now takes more letters of the word that tells the names apart.
  it("extends the distinguishing word instead of adding a counter when the extended badge still collides", () => {
    const badges = generateBadges([
      { id: "1", name: "יואב כהן" },
      { id: "2", name: "יואל כהן" },
    ]);
    expect(badges.get("1")).toBe("יואבכ");
    expect(badges.get("2")).toBe("יואלכ");
  });

  it("keeps the number of a name that ends in one (default names)", () => {
    const badges = generateBadges([
      { id: "1", name: "עובד 1" },
      { id: "10", name: "עובד 10" },
      { id: "11", name: "עובד 11" },
      { id: "12", name: "עובד 12" },
    ]);
    expect(badges.get("1")).toBe("ע1");
    expect(badges.get("10")).toBe("ע10");
    expect(badges.get("11")).toBe("ע11");
    expect(badges.get("12")).toBe("ע12");
  });

  it("tells Dan Cohen and Dana Cohen apart by their first names", () => {
    const badges = generateBadges([
      { id: "dan", name: "Dan Cohen" },
      { id: "dana", name: "Dana Cohen" },
    ]);
    expect(badges.get("dan")).toBe("DanC");
    expect(badges.get("dana")).toBe("DanaC");
  });

  it("tells same-number names apart by more of their words, keeping the number", () => {
    const badges = generateBadges([
      { id: "a", name: "עובד 1" },
      { id: "b", name: "עמית 1" },
    ]);
    expect(badges.get("a")).toBe("עו1");
    expect(badges.get("b")).toBe("עמ1");
  });

  it("tells same-first-name people apart by their last names", () => {
    const badges = generateBadges([
      { id: "a", name: "Dan Cohen" },
      { id: "b", name: "Dan Carmi" },
    ]);
    expect(badges.get("a")).toBe("DCo");
    expect(badges.get("b")).toBe("DCa");
  });

  it("numbers only names that are identical", () => {
    const badges = generateBadges([
      { id: "a", name: "דן כהן" },
      { id: "b", name: "דן כהן" },
    ]);
    expect(badges.get("a")).toBe("דכ1");
    expect(badges.get("b")).toBe("דכ2");
  });

  it("gives a 30-person default roster unique badges, each traceable to its name", () => {
    const users = Array.from({ length: 30 }, (_, i) => ({ id: `u${i + 1}`, name: `עובד ${i + 1}` }));
    const badges = generateBadges(users);
    const values = users.map((u) => badges.get(u.id)!);
    expect(new Set(values).size).toBe(30);
    users.forEach((u, i) => expect(badges.get(u.id)).toBe(`ע${i + 1}`));
  });

  it("is deterministic — same input produces same output", () => {
    const users = [
      { id: "1", name: "נתן חתוקה" },
      { id: "2", name: "יוסי כהן" },
      { id: "3", name: "דנה לוי" },
    ];
    const badges1 = generateBadges(users);
    const badges2 = generateBadges(users);
    expect(Array.from(badges1.entries())).toEqual(Array.from(badges2.entries()));
  });

  it("returns a badge for every user in the roster", () => {
    const users = [
      { id: "1", name: "נתן חתוקה" },
      { id: "2", name: "יוסי כהן" },
      { id: "3", name: "דנה לוי" },
      { id: "4", name: "שירה מזרחי" },
      { id: "5", name: "אמית" },
    ];
    const badges = generateBadges(users);
    expect(badges.size).toBe(5);
    for (const user of users) {
      expect(badges.has(user.id)).toBe(true);
      expect(badges.get(user.id)!.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("returns empty map for empty roster", () => {
    const badges = generateBadges([]);
    expect(badges.size).toBe(0);
  });

  it("handles names with extra whitespace", () => {
    const badges = generateBadges([
      { id: "1", name: "  נתן   חתוקה  " },
    ]);
    expect(badges.get("1")).toBe("נח");
  });

  it("handles mix of single and two-part names without collision", () => {
    const badges = generateBadges([
      { id: "1", name: "נתן חתוקה" },
      { id: "2", name: "דנה" },
    ]);
    expect(badges.get("1")).toBe("נח");
    expect(badges.get("2")).toBe("דנ");
  });
});
