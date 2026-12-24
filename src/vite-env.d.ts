/// <reference types="vite/client" />

declare module "virtual:pwa-register" {
  export function registerSW(options?: {
    onNeedRefresh?: () => void;
    onRegisteredSW?: (swScriptUrl: string, registration: ServiceWorkerRegistration | undefined) => void;
  }): (reloadPage?: boolean) => Promise<void>;
}

declare const APP_VERSION: string;
/** package.json version, defined in vite.config.ts. */
declare const __APP_VERSION__: string;
/** Short git commit of this build, or "unknown" when git could not be read. */
declare const __BUILD_ID__: string;
/** true in builds made with VITE_COI=1 (cross-origin isolation through the service worker) */
declare const __COI_BUILD__: boolean;
/** true when built or served with VITE_DEV_SITE=1 (the dev-preview site; the E2E suite's dev-site server) */
declare const __DEV_SITE_BUILD__: boolean;

declare module "*.png" {
  const value: string;
  export default value;
}

declare module "*.svg" {
  const value: string; // If you use vite-plugin-svgr or similar, you might change this to React.FunctionComponent<React.SVGAttributes<SVGElement>>
  export default value;
}

declare module "*.jpg" {
  const value: string;
  export default value;
}

declare module "*.jpeg" {
  const value: string;
  export default value;
}

declare module "*.gif" {
  const value: string;
  export default value;
}
