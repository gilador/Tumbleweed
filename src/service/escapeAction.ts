// Esc key, current layouts: what one press does. Innermost thing only.

export type EscapeAction =
  | "none"
  | "close-shift-settings"
  | "clear-staff-selection"
  | "exit-posts-selection"
  | "restore-roster";

export interface EscapeContext {
  /** Any overlay other than the shift settings panel is open (dialog, menu, popover, chat). */
  overlayOpen: boolean;
  /** The event target / focused element is a text field. */
  inTextField: boolean;
  shiftSettingsOpen: boolean;
  /** Staff selection in either form (view selection or checkbox mode). */
  staffSelected: boolean;
  /** Posts multi-select is on. */
  postsSelected: boolean;
  /** Desktop: the roster is maximized (undone last, after everything above). */
  rosterMaximized?: boolean;
}

export function escapeAction(ctx: EscapeContext): EscapeAction {
  if (ctx.inTextField || ctx.overlayOpen) return "none";
  if (ctx.shiftSettingsOpen) return "close-shift-settings";
  if (ctx.staffSelected) return "clear-staff-selection";
  if (ctx.postsSelected) return "exit-posts-selection";
  if (ctx.rosterMaximized) return "restore-roster";
  return "none";
}
