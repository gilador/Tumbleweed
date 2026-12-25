import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { isDemo } from "../lib/demoMode";

/**
 * Wraps the brand icon. In dev-site builds (VITE_DEV_SITE=1; vite.config.ts defines __DEV_SITE_BUILD__)
 * it adds a tilted "Dev" sticker on the icon's top right corner, and in the demo a "Demo" one (instead of
 * "Dev", when both apply); otherwise it is the icon alone.
 */
export function DevChip({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  // typeof: Jest has no Vite define
  const isDevSite = typeof __DEV_SITE_BUILD__ !== "undefined" && __DEV_SITE_BUILD__ === true;
  if (!isDemo && !isDevSite) return <>{children}</>;
  return (
    <span className="relative flex flex-none">
      {children}
      <span
        data-testid={isDemo ? "demo-chip" : "dev-chip"}
        className="absolute -top-1.5 -right-2 rotate-12 rounded px-1 py-0.5 text-[9px] font-bold leading-none bg-yellow-300 text-black shadow-sm"
      >
        {t(isDemo ? "demo.chip" : "devChip")}
      </span>
    </span>
  );
}
