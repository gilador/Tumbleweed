// Desktop layout used with a finger: the right-click menus open on a touch long press, and the
// hover-only row controls are always shown (with a 40px tap area) where the device cannot hover.

import { readFileSync } from "fs";
import { resolve } from "path";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const workerList = read("../WorkerList.tsx");
const head = read("../schedule/PositionCardHead.tsx");
const timeRow = read("../schedule/TimeViewPostRow.tsx");
const postCard = read("../schedule/PostCard.tsx");
const menu = read("../schedule/ContextMenu.tsx");

describe("touch long press opens the context menu", () => {
  it.each([
    ["WorkerList", workerList],
    ["PositionCardHead", head],
    ["TimeViewPostRow", timeRow],
    ["PostCard", postCard],
  ])("%s spreads the hook's handlers and skips the browser's own long-press menu", (_name, src) => {
    expect(src).toMatch(/const touchMenu = useTouchLongPress\(/);
    expect(src).toContain("{...touchMenu.handlers}");
    expect(src).toMatch(/e\.preventDefault\(\);\s*\/\/[^\n]*\n\s*if \(touchMenu\.isTouchContextMenu\(\)\) return;/);
    expect(src).toMatch(/openContextMenu\(\{[\s\S]{0,120}x: point\.x,?\s*y: point\.y/);
    expect(src).toContain("no-touch-callout");
  });

  it("WorkerList and PostCard find the pressed row from data attributes", () => {
    expect(workerList).toContain("data-staff-id={user.id}");
    expect(workerList).toContain('closest<HTMLElement>("[data-staff-id]")');
    expect(postCard).toContain("data-shift-index={si}");
    expect(postCard).toContain('closest<HTMLElement>("[data-shift-index]")');
  });

  it("menu items get a taller touch target only where there is no hover", () => {
    expect(menu).toContain("px-3 py-1.5 [@media(hover:none)]:py-3");
  });
});

describe("hover-only controls on devices without hover", () => {
  it("position pencils are always shown and 40px on touch, without changing the row height", () => {
    for (const src of [head, timeRow]) {
      expect(src).toContain(
        "[@media(hover:none)]:opacity-100 [@media(hover:none)]:h-10 [@media(hover:none)]:w-10 [@media(hover:none)]:-my-2"
      );
    }
  });

  it("the position trash is always shown and 40px on touch", () => {
    expect(head).toMatch(
      /className="post-trash opacity-0 group-hover:opacity-100 focus-visible:opacity-100 \[@media\(hover:none\)\]:opacity-100 \[@media\(hover:none\)\]:w-10 \[@media\(hover:none\)\]:h-10 \[@media\(hover:none\)\]:-my-1\.5 /
    );
  });
});
