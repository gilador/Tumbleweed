import { readFileSync } from "fs";
import { resolve } from "path";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");
const view = read("../AvailabilityTableView.tsx");
const en = JSON.parse(read("../../locales/en.json"));
const he = JSON.parse(read("../../locales/he.json"));

describe("AvailabilityTableView empty state (no positions)", () => {
  it("renders posts-empty in the posts.length === 0 branch with an add button wired to onAddPost", () => {
    const branch = view.indexOf("posts.length === 0 ?");
    expect(branch).toBeGreaterThan(-1);
    const empty = view.indexOf('data-testid="posts-empty"');
    expect(empty).toBeGreaterThan(branch);
    expect(view.indexOf('data-testid="posts-empty-add"')).toBeGreaterThan(empty);
    // posts-empty comes before the hour-chip strip and the card scroller.
    expect(empty).toBeLessThan(view.indexOf("<ScheduleNav"));
    const block = view.slice(empty, view.indexOf("<ScheduleNav"));
    expect(block).toContain("onClick={onAddPost}");
    expect(block).toContain("{onAddPost && (");
    expect(block).toContain('t("addPositionRow")');
    expect(block).toContain('t("positionsEmptyHint")');
    expect(block).toContain("w-[17rem]");
  });

  it("has both new keys in both locales with identical key sets", () => {
    for (const l of [en, he]) {
      expect(typeof l.addPositionRow).toBe("string");
      expect(typeof l.positionsEmptyHint).toBe("string");
    }
    expect(Object.keys(en).sort()).toEqual(Object.keys(he).sort());
  });
});
