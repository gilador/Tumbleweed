import { readFileSync } from "fs";
import { resolve } from "path";

// Current layouts (short + desktop): post names are renamed with a hover pencil. ShiftManager passes
// `renamePencil={!isCurrent}` so the legacy layout (edit mode, browser tests) is unchanged.
// Jest runs in `node` env, so these are source-text assertions.

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");

const SHIFT_MANAGER = read("../ShiftManager.tsx");
const TABLE_VIEW = read("../AvailabilityTableView.tsx");
const SHIFT_CARD = read("../schedule/ShiftCard.tsx");
const POST_CARD = read("../schedule/PostCard.tsx");
const TIME_ROW = read("../schedule/TimeViewPostRow.tsx");
const HEAD = read("../schedule/PositionCardHead.tsx");
const EN = JSON.parse(read("../../locales/en.json"));
const HE = JSON.parse(read("../../locales/he.json"));

describe("renamePencil wiring", () => {
  it("ShiftManager passes renamePencil={!isCurrent} to the roster and to the staff list", () => {
    expect(SHIFT_MANAGER).toMatch(/<AvailabilityTableView[\s\S]{0,2500}renamePencil=\{!isCurrent\}/);
    expect(SHIFT_MANAGER).toMatch(/<WorkerList[\s\S]{0,3000}renamePencil=\{!isCurrent\}/);
    expect(SHIFT_MANAGER).not.toMatch(/renameOnDoubleClick/);
  });

  it.each([
    ["AvailabilityTableView", TABLE_VIEW],
    ["ShiftCard", SHIFT_CARD],
    ["PostCard", POST_CARD],
    ["TimeViewPostRow", TIME_ROW],
    ["PositionCardHead", HEAD],
  ])("%s declares the optional prop defaulting to false", (_name, src) => {
    expect(src).toMatch(/renamePencil\?: boolean;/);
    expect(src).toMatch(/renamePencil = false,/);
    expect(src).not.toMatch(/renameOnDoubleClick/);
  });

  it("AvailabilityTableView forwards it to ShiftCard and PostCard", () => {
    expect(TABLE_VIEW).toMatch(/<ShiftCard[\s\S]{0,1200}renamePencil=\{renamePencil\}/);
    expect(TABLE_VIEW).toMatch(/<PostCard[\s\S]{0,1200}renamePencil=\{renamePencil\}/);
  });

  it("ShiftCard forwards it to TimeViewPostRow; PostCard to PositionCardHead", () => {
    expect(SHIFT_CARD).toMatch(/<TimeViewPostRow[\s\S]{0,800}renamePencil=\{renamePencil\}/);
    expect(POST_CARD).toMatch(/<PositionCardHead[\s\S]{0,400}renamePencil=\{renamePencil\}/);
  });

  it("the inline rename input's data-inline-rename follows the prop", () => {
    expect(TIME_ROW).toMatch(/data-inline-rename=\{renamePencil \? "" : undefined\}/);
    expect(HEAD).toMatch(/data-inline-rename=\{renamePencil \? "" : undefined\}/);
  });

  it("the editPostName label exists in both locales and doubleClickToRename is gone", () => {
    expect(EN.editPostName).toBe("Rename position");
    expect(HE.editPostName).toBe("שינוי שם העמדה");
    expect(EN).not.toHaveProperty("doubleClickToRename");
    expect(HE).not.toHaveProperty("doubleClickToRename");
    expect(Object.keys(EN).sort()).toEqual(Object.keys(HE).sort());
  });
});
