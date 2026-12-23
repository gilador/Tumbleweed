const FIELD = '[data-testid="qualification-new-form"] input';
/** Frames to wait for the pane or the dialog to show its field (about half a second). */
const MAX_FRAMES = 30;
/** The pane and the dialog place the focus themselves on opening; the field must keep it after that. */
const STEADY_FRAMES = 3;

/**
 * Puts the focus in the qualifications name field once it is on screen. Opening the qualifications
 * alone focuses the first row when there are any; the setup card is about adding one.
 */
export function focusQualificationName(): void {
  let frames = 0;
  let steady = 0;
  const tick = () => {
    const field =
      document.querySelector<HTMLElement>(`[data-testid="manage-qualifications"] ${FIELD}`) ??
      document.querySelector<HTMLElement>(FIELD);
    if (field && document.activeElement === field) steady += 1;
    else {
      steady = 0;
      field?.focus({ preventScroll: true });
    }
    frames += 1;
    if (steady < STEADY_FRAMES && frames < MAX_FRAMES) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
