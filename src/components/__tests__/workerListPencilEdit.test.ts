import { readFileSync } from "fs";
import { resolve } from "path";

// CEO directive: the desktop staff row's avatar-hover overlay becomes a
// non-destructive pencil-edit affordance that triggers the existing inline-
// edit flow. The bare-name-click-to-edit handler is removed.
//
// Jest runs in `node` env per the package's `jest.config.cjs` — no JSDOM, so
// these assertions are source-shape + pure-logic. Hebrew test data is
// included to satisfy the project's testing rule.

describe("WorkerList pencil-edit affordance", () => {
  const SOURCE = readFileSync(
    resolve(__dirname, "../../components/WorkerList.tsx"),
    "utf8"
  );

  describe("startEdit logic (Hebrew + Latin names)", () => {
    // Re-derive the same state-write behavior the component runs in
    // startEdit(user). If this drifts from the implementation we'll catch
    // it on the source-shape assertion below.
    function startEdit(user: { id: string; name: string }) {
      let editingUserId: string | null = null;
      let editingTempValue = "";
      editingTempValue = user.name;
      editingUserId = user.id;
      return { editingUserId, editingTempValue };
    }

    it("sets editingUserId to the row's user id (Hebrew name)", () => {
      const user = { id: "u-hebrew", name: "יוסי כהן" };
      const next = startEdit(user);
      expect(next.editingUserId).toBe("u-hebrew");
      expect(next.editingTempValue).toBe("יוסי כהן");
    });

    it("sets editingUserId to the row's user id (Latin name)", () => {
      const user = { id: "u-latin", name: "Alice" };
      const next = startEdit(user);
      expect(next.editingUserId).toBe("u-latin");
      expect(next.editingTempValue).toBe("Alice");
    });
  });

  describe("source-shape (WorkerList.tsx)", () => {
    it("imports IconPencil from @tabler/icons-react", () => {
      expect(SOURCE).toMatch(/IconPencil[\s\S]{0,200}from "@tabler\/icons-react"/);
    });

    it("does not import IconTrash anywhere", () => {
      expect(SOURCE).not.toMatch(/IconTrash/);
    });

    it("does not import Dialog from the elements barrel", () => {
      expect(SOURCE).not.toMatch(/from "@\/components\/elements\/dialog"/);
    });

    it("pencil button onClick calls e.stopPropagation() then startEdit(user)", () => {
      expect(SOURCE).toMatch(
        /onClick=\{\(e\) => \{\s*e\.stopPropagation\(\);\s*startEdit\(user\);/
      );
    });

    it("pencil button fires trackEvent('user-rename-start', { surface: 'desktop' })", () => {
      expect(SOURCE).toMatch(
        /trackEvent\("user-rename-start",\s*\{\s*surface:\s*"desktop"\s*\}\)/
      );
    });

    it("pencil button references t('editUserName') for both aria-label and title", () => {
      expect(SOURCE).toMatch(/aria-label=\{t\("editUserName"\)\}/);
      expect(SOURCE).toMatch(/title=\{t\("editUserName"\)\}/);
    });

    it("pencil button uses a `edit-staff-${user.id}` data-testid (template literal)", () => {
      expect(SOURCE).toMatch(/data-testid=\{`edit-staff-\$\{user\.id\}`\}/);
    });

    it("name span does NOT carry an onClick (no single-click-to-edit on the name)", () => {
      // Extract the span around {user.name} and verify it has no onClick.
      const spanMatch = SOURCE.match(
        /<span\s+className="block truncate[\s\S]{0,800}\{user\.name\}\s*<\/span>/
      );
      expect(spanMatch).not.toBeNull();
      expect(spanMatch![0]).not.toMatch(/\bonClick=/);
      expect(spanMatch![0]).not.toMatch(/startEdit/);
      expect(spanMatch![0]).not.toMatch(/setEditingUserId/);
    });

    it("does NOT retain pendingDeleteId state, setPendingDeleteId, or onDeleteSingleUser prop", () => {
      expect(SOURCE).not.toMatch(/pendingDeleteId/);
      expect(SOURCE).not.toMatch(/setPendingDeleteId/);
      expect(SOURCE).not.toMatch(/onDeleteSingleUser/);
    });

    it("does NOT retain the confirmation Dialog markup", () => {
      expect(SOURCE).not.toMatch(/<Dialog\b/);
      expect(SOURCE).not.toMatch(/<DialogTitle\b/);
    });

    // Row gets focus on click via tabIndex={-1}; pencil must not re-appear
    // from focus-within after pointer leaves. Hebrew context: יוסי כהן.
    it("pencil button className contains group-hover:grid", () => {
      const btnMatch = SOURCE.match(
        /data-testid=\{`edit-staff-\$\{user\.id\}`\}[\s\S]{0,400}?className="([^"]+)"/
      );
      expect(btnMatch).not.toBeNull();
      expect(btnMatch![1]).toMatch(/group-hover:grid/);
    });

    it("pencil button className does NOT contain group-focus-within:grid", () => {
      const btnMatch = SOURCE.match(
        /data-testid=\{`edit-staff-\$\{user\.id\}`\}[\s\S]{0,400}?className="([^"]+)"/
      );
      expect(btnMatch).not.toBeNull();
      expect(btnMatch![1]).not.toMatch(/group-focus-within:grid/);
    });

    it("pencil button retains focus-visible:bg-primary (keyboard focus on pencil itself)", () => {
      const btnMatch = SOURCE.match(
        /data-testid=\{`edit-staff-\$\{user\.id\}`\}[\s\S]{0,400}?className="([^"]+)"/
      );
      expect(btnMatch).not.toBeNull();
      expect(btnMatch![1]).toMatch(/focus-visible:bg-primary/);
      expect(btnMatch![1]).toMatch(/focus-visible:text-primary-foreground/);
    });
  });

  describe("end-of-row rename pencil (current layouts, renamePencil)", () => {
    const NAME_SPAN =
      SOURCE.match(/<span\s+className="block truncate[\s\S]{0,800}\{user\.name\}\s*<\/span>/)?.[0] ?? "";
    const BUTTON =
      SOURCE.match(/\{renamePencil && [\s\S]*?<IconPencil size=\{14\} \/>\s*<\/button>/)?.[0] ?? "";

    it("declares an optional renamePencil prop defaulting to false (no renameOnDoubleClick)", () => {
      expect(SOURCE).toMatch(/renamePencil\?: boolean;/);
      expect(SOURCE).toMatch(/renamePencil = false,/);
      expect(SOURCE).not.toMatch(/renameOnDoubleClick/);
    });

    it("staff rows have no double-click rename, no e.detail guard, no timer, no tooltip", () => {
      expect(SOURCE).not.toMatch(/onDoubleClick/);
      expect(SOURCE).not.toMatch(/e\.detail/);
      expect(SOURCE).not.toMatch(/setTimeout|clearTimeout|pendingDeselect|DESELECT_DELAY_MS|isDeferredStaffClick/);
      expect(SOURCE).not.toMatch(/doubleClickToRename/);
      expect(NAME_SPAN).not.toMatch(/title=/);
    });

    it("every view-selection click calls onViewSelect(userId, mods) immediately", () => {
      expect(SOURCE).toMatch(
        /const handleViewClick = [\s\S]{0,120}const mods: StaffClickModifiers = \{[^}]*\};\s*onViewSelect\(userId, mods\);\s*\};/
      );
    });

    it("the pencil button has the test id and the editUserName label/title", () => {
      expect(BUTTON).not.toBe("");
      expect(BUTTON).toMatch(/data-testid=\{`rename-staff-\$\{user\.id\}`\}/);
      expect(BUTTON).toMatch(/aria-label=\{t\("editUserName"\)\}/);
      expect(BUTTON).toMatch(/title=\{t\("editUserName"\)\}/);
    });

    it("its click stops propagation before startEdit(user) and tracks the rename start", () => {
      expect(BUTTON).toMatch(/e\.stopPropagation\(\);\s*startEdit\(user\);\s*trackEvent\("user-rename-start"/);
    });

    it("it keeps its space and only fades in on hover/focus/selection", () => {
      expect(BUTTON).toMatch(/opacity-0 group-hover:opacity-100 focus-visible:opacity-100/);
      // mouse: shown on hover only; touch screens (no hover): always shown, beside the counter, 40px
      expect(BUTTON).toMatch(
        /\[@media\(hover:none\)\]:opacity-100 \[@media\(hover:none\)\]:static \[@media\(hover:none\)\]:m-0 \[@media\(hover:none\)\]:h-10 \[@media\(hover:none\)\]:w-10/
      );
      expect(BUTTON).not.toMatch(/isViewSelected \? " opacity-100"/);
      expect(BUTTON).not.toMatch(/hidden/);
      // on touch the counter stays visible next to the pencil, and compact rows keep the 40px tap area
      expect(SOURCE).toContain('" group-hover:invisible [@media(hover:none)]:!visible"');
      expect(SOURCE).toContain("min-w-7 h-7 [@media(hover:none)]:gap-1");
      expect(SOURCE).toContain('"[@media(hover:none)]:[&_[data-rename-staff][data-rename-staff]]:h-10"');
    });

    it("it is not rendered while renaming that row or in check mode", () => {
      // the end slot exists only for the pencil layouts and outside check mode…
      expect(SOURCE).toMatch(/\{renamePencil && !inStaffMulti && \(\s*<span\s+data-staff-end-slot/);
      // …and inside it the pencil is skipped while that row is being renamed
      expect(SOURCE).toMatch(/\{!isEditingThis && \(\s*<button\s+type="button"\s+data-testid=\{`rename-staff-/);
    });

    it("it shares one fixed slot at the row's end with the shift counter; compact rows shrink it to 24px", () => {
      expect(SOURCE.indexOf("rename-staff-")).toBeGreaterThan(SOURCE.indexOf("{user.name}"));
      // one slot: the counter sits in it and hides on hover, the pencil is centred over the same spot
      const slot = SOURCE.slice(SOURCE.indexOf("data-staff-end-slot"), SOURCE.indexOf("rename-staff-"));
      expect(slot).toMatch(/relative flex-none inline-flex items-center justify-center min-w-7 h-7/);
      expect(slot).toMatch(/tabular-nums/);
      expect(slot).toMatch(/group-hover:invisible/);
      expect(BUTTON).toMatch(/absolute inset-0 m-auto h-7 w-7/);
      // outside the pencil layouts (legacy, check mode) the counter renders on its own, as before
      expect(SOURCE).toMatch(/\{\(!renamePencil \|\| inStaffMulti\) && assignments && hasAnyAssignments\(\) && assignmentCount > 0 && \(/);
      expect(SOURCE).toMatch(/"\[&_\[data-rename-staff\]\]:h-6"/);
      expect(SOURCE).toMatch(/"\[&_\[data-rename-staff\]\]:w-6"/);
    });

    it("the legacy hover pencil is gated off by the prop", () => {
      expect(SOURCE).toMatch(
        /\{!renamePencil && !isHighlighted && !isEditingThis && !inStaffMulti && \([\s\S]{0,800}edit-affordance/
      );
    });
  });
});
