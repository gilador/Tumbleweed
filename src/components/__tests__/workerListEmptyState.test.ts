import { readFileSync } from "fs";
import { resolve } from "path";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");
const list = read("../WorkerList.tsx");
const shiftManager = read("../ShiftManager.tsx");
const en = JSON.parse(read("../../locales/en.json"));
const he = JSON.parse(read("../../locales/he.json"));

describe("WorkerList empty state (ghost row)", () => {
  it("renders staff-empty with an add button wired to onAdd", () => {
    expect(list).toContain('data-testid="staff-empty"');
    expect(list).toContain('data-testid="staff-empty-add"');
    expect(list).toContain("onClick={onAdd}");
    expect(list).toContain('t("addStaffMember")');
    expect(list).toContain('t("staffEmptyHint")');
  });

  it("no longer contains the old markup or keys", () => {
    expect(list).not.toContain("noWorkersAddedYet");
    expect(list).not.toContain("clickToAddWorker");
    expect(list).not.toContain("IconUser");
    expect(list).not.toContain("justify-center text-center p-4 h-full");
  });

  it("locales have the new keys, not the old ones, and identical key sets", () => {
    for (const l of [en, he]) {
      expect(l.addStaffMember).toBeTruthy();
      expect(l.staffEmptyHint).toBeTruthy();
      expect(l).not.toHaveProperty("noWorkersAddedYet");
      expect(l).not.toHaveProperty("clickToAddWorker");
    }
    expect(Object.keys(en).sort()).toEqual(Object.keys(he).sort());
  });

  it("ShiftManager passes onAdd={handleAddUser} to WorkerList", () => {
    const start = shiftManager.indexOf("<WorkerList");
    const end = shiftManager.indexOf("/>", shiftManager.indexOf("compactRows={isShort}", start));
    expect(shiftManager.slice(start, end)).toContain("onAdd={handleAddUser}");
  });
});
