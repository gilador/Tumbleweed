/** Whether this build adds the cross-origin isolation shim (VITE_COI=1; vite.config.ts defines __COI_BUILD__). */
export function coiBuild(): boolean {
  // typeof: Jest has no Vite define
  return typeof __COI_BUILD__ !== "undefined" && __COI_BUILD__ === true;
}
