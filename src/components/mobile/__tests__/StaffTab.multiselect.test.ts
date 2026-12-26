// Regression guard for the mobile staff multi-select alignment task.
// Without jsdom / @testing-library, this test asserts the source-shape of
// StaffTab.tsx to lock in the desktop-parity contract:
//
//   1) Inline pencil + trash buttons have been removed from each row.
//   2) A long-press anywhere on a row opens inline rename (no name hot-zone).
//   3) The row container wires the useLongPress handlers (not the inner
//      <button>); multi-select is entered from the edit row's delete button
//      via enterMulti(['<id>'], 'staff') with the typed
//      `staff-multi-select-entered` analytics event.
//   4) The short-tap path on the inner <button> short-circuits when
//      justLongPressed() is true (swallow synthetic click after long-press)
//      and toggles selection while in multi-select.
//   5) The row container carries the iOS-safe `no-touch-callout select-none`
//      utilities so long-press never opens the native callout.
//   6) The MobileShell wires BulkSelectionBar (kind="staff", inline={false})
//      gated on a local showMultiSlot state that survives the bar's exit
//      animation via onExitComplete.

import { readFileSync } from "fs";
import { resolve } from "path";

const staffTab = readFileSync(
  resolve(__dirname, "../StaffTab.tsx"),
  "utf-8"
);

const mobileShell = readFileSync(
  resolve(__dirname, "../MobileShell.tsx"),
  "utf-8"
);

describe("StaffTab — desktop parity contract", () => {
  it("does not render inline pencil icons or per-row trash buttons", () => {
    expect(staffTab).not.toMatch(/IconPencil/);
    // The only row trash button lives in the edit row (edit-staff-delete); the other one is the header's clear-all.
    expect(staffTab.match(/<IconTrash/g)).toHaveLength(2);
    expect(staffTab.indexOf("<IconTrash")).toBeGreaterThan(staffTab.indexOf('data-testid="staff-clear"'));
    // The per-row `edit-staff-${id}` testid was attached to the pencil
    // button — it must be gone.
    expect(staffTab).not.toMatch(/data-testid=\{`edit-staff-/);
  });

  it("does not maintain a local delete-confirm state any more", () => {
    expect(staffTab).not.toMatch(/deleteConfirmUserId/);
    expect(staffTab).not.toMatch(/setDeleteConfirmUserId/);
  });

  it("wires useMultiSelect for staff selection state", () => {
    expect(staffTab).toMatch(/useMultiSelect\(\)/);
    expect(staffTab).toMatch(/inMulti\("staff"\)/);
    expect(staffTab).toMatch(/isMultiChecked\(userData\.user\.id, "staff"\)/);
    expect(staffTab).toMatch(/toggleInMulti\(userData\.user\.id\)/);
  });

  it("has no name-only long-press hot-zone any more", () => {
    expect(staffTab).not.toMatch(/data-longpress-zone/);
    expect(staffTab).not.toMatch(/zone === "name"/);
  });

  it("routes a long-press anywhere on the row into inline rename for that row", () => {
    expect(staffTab).toMatch(/setEditingUserId\(userId\)/);
    // The long-press handler no longer enters multi-select itself.
    expect(staffTab).not.toMatch(/source: "mobile-long-press"/);
  });

  it("enters staff multi-select from the edit row's delete button with the row pre-selected", () => {
    expect(staffTab).toMatch(/enterMulti\(\[userData\.user\.id\], "staff"\)/);
    expect(staffTab).toMatch(
      /trackEvent\("staff-multi-select-entered", \{\s*source: "mobile-edit-delete",?\s*\}\)/
    );
  });

  it("guards edit and multi-select against each other (mutual exclusion)", () => {
    // While in staff multi, long-press is a no-op.
    expect(staffTab).toMatch(/if \(inStaffMulti\) return/);
    // While another row is being edited, long-press is a no-op.
    expect(staffTab).toMatch(/if \(editingUserId !== null\) return/);
    // The delete button leaves edit mode before entering multi-select.
    expect(staffTab).toMatch(
      /setEditingUserId\(null\);\s*enterMulti\(\[userData\.user\.id\], "staff"\)/
    );
  });

  it("swallows the synthetic click that follows a long-press", () => {
    expect(staffTab).toMatch(/longPress\.justLongPressed\(\)/);
    expect(staffTab).toMatch(/e\.preventDefault\(\);\s*return;/);
  });

  it("attaches long-press pointer handlers to the row container, not the inner button", () => {
    // Handlers live on the outer `<div data-staff-row-id=...>` (row
    // container), so scroll + bubble work uniformly.
    expect(staffTab).toMatch(
      /data-staff-row-id=\{userData\.user\.id\}[\s\S]*?onPointerDown=\{[^}]*longPress\.onPointerDown/
    );
  });

  it("applies iOS-safe no-touch-callout + select-none on the row container", () => {
    expect(staffTab).toMatch(/no-touch-callout select-none/);
  });

  it("toggles selection on short tap while in staff multi-select", () => {
    expect(staffTab).toMatch(/if \(inStaffMulti\) \{\s*toggleInMulti/);
  });
});

describe("MobileShell — staff BulkSelectionBar wiring", () => {
  it("imports BulkSelectionBar and the multi-select hook", () => {
    expect(mobileShell).toMatch(/import \{ BulkSelectionBar \}/);
    expect(mobileShell).toMatch(/import \{[^}]*\buseMultiSelect\b[^}]*\} from "..\/..\/stores\/selectionStore"/);
  });

  it("mounts BulkSelectionBar above the tab bar in non-inline form", () => {
    expect(mobileShell).toMatch(/<BulkSelectionBar[\s\S]*?kind="staff"[\s\S]*?inline=\{false\}/);
  });

  it("wires bulk delete to removeUsers (array signature), then leaves multi-select", () => {
    expect(mobileShell).toMatch(/onBulkDelete=\{\(ids\) => \{\s*removeUsers\(ids\);\s*exitMulti\(\);\s*\}\}/);
  });

  it("hides the tab bar while the staff multi bar is showing", () => {
    expect(mobileShell).toMatch(/!isDrillDown && !showMultiSlot/);
  });

  it("keeps the multi slot mounted across the bar's exit animation via onExitComplete", () => {
    expect(mobileShell).toMatch(/showMultiSlot/);
    expect(mobileShell).toMatch(/onExitComplete=\{\(\) => setShowMultiSlot\(false\)\}/);
  });
});
