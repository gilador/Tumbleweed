import { readFileSync } from "fs";
import { resolve } from "path";

// Source-text guards for the Shift Configuration overlay (jest runs in the node env, no RTL).
const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const SHIFT_MANAGER_SRC = read("../ShiftManager.tsx");
const LAYOUT_SRC = read("../layout/VariantLayout.tsx");

describe("Shift settings overlay", () => {
  it("no longer resizes the roster region", () => {
    expect(SHIFT_MANAGER_SRC).not.toContain("rosterFill");
    expect(LAYOUT_SRC).not.toContain("rosterFill");
  });

  it("current layouts: a page-level modal, centred in the window, that scrolls if the window is too short", () => {
    // fixed to the window, so it fits whatever height the roster has (the user can drag it small)
    expect(SHIFT_MANAGER_SRC).toContain(
      "fixed inset-0 z-50 flex justify-center items-start overflow-y-auto p-4"
    );
    expect(SHIFT_MANAGER_SRC).toContain('${isCurrent ? "absolute inset-0 rounded-[inherit]" : "fixed inset-0 z-50"}');
    // nothing in the roster section is positioned for it any more
    expect(SHIFT_MANAGER_SRC).not.toContain('position: "relative"');
  });

  it("the panel is centred with my-auto only in the current layouts", () => {
    expect(SHIFT_MANAGER_SRC.match(/my-auto/g)).toHaveLength(1);
    expect(SHIFT_MANAGER_SRC).toContain('${isCurrent ? "" : "my-auto "}rounded-lg border-2');
  });

  it("legacy container keeps its markup", () => {
    expect(SHIFT_MANAGER_SRC).toContain("w-full h-full relative");
    expect(SHIFT_MANAGER_SRC).toContain('{ paddingTop: "0.5rem" }');
  });

  it("builds the panel once and places it in one of two spots", () => {
    expect(SHIFT_MANAGER_SRC.match(/<ShiftInfoSettingsView/g)).toHaveLength(1);
    expect(SHIFT_MANAGER_SRC).toContain("{isCurrent && shiftSettingsOverlay}");
    expect(SHIFT_MANAGER_SRC).toContain("{!isCurrent && shiftSettingsOverlay}");
  });
});
