// Source-text guard: the Posts tab adds via a floating "+" like the Staff tab.

import { readFileSync } from "fs";
import { resolve } from "path";

const settings = readFileSync(resolve(__dirname, "../SettingsTab.tsx"), "utf-8");
const staff = readFileSync(resolve(__dirname, "../StaffTab.tsx"), "utf-8");
const en = JSON.parse(readFileSync(resolve(__dirname, "../../../locales/en.json"), "utf-8"));
const he = JSON.parse(readFileSync(resolve(__dirname, "../../../locales/he.json"), "utf-8"));

const FAB_CLASS = /className="(fixed bottom-\[calc\(120px\+env\(safe-area-inset-bottom,0px\)\)\] end-4 [^"]*)"/;

describe("SettingsTab add-post FAB", () => {
  it("renders the FAB wired to onAddPost with an accessible name", () => {
    expect(settings).toContain('data-testid="posts-add-fab"');
    expect(settings).toContain("fixed bottom-[calc(120px+env(safe-area-inset-bottom,0px))] end-4 w-14 h-14");
    expect(settings).toContain("onClick={onAddPost}");
    expect(settings).toContain('aria-label={t("addPost")}');
  });

  it("uses the same class string as the Staff FAB", () => {
    const a = settings.match(FAB_CLASS);
    const b = staff.match(FAB_CLASS);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(a![1]).toBe(b![1]);
  });

  it("the old inline row is gone", () => {
    expect(settings).not.toContain("text-sm text-primary hover:bg-accent rounded-md px-3 py-2 w-full");
  });

  it("the empty branch uses the new empty-state keys", () => {
    expect(settings).toContain('t("noPostsYet")');
    expect(settings).toContain('t("tapToAddFirstPost")');
  });

  it("both locales have the new keys and identical key sets", () => {
    for (const l of [en, he]) {
      expect(typeof l.noPostsYet).toBe("string");
      expect(typeof l.tapToAddFirstPost).toBe("string");
    }
    expect(Object.keys(en).sort()).toEqual(Object.keys(he).sort());
  });
});
