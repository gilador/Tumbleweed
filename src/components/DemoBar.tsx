import { useTranslation } from "react-i18next";
import { IconArrowLeft, IconExternalLink, IconRotate } from "@tabler/icons-react";
import { Button, type ButtonProps } from "@/components/elements/button";
import { trackEvent, type CoreEventMap } from "../lib/analytics";
import { demoLanguage, isDemo, isFramed } from "../lib/demoMode";

/** The real app in the demo's language. From inside a frame always a new tab: the frame itself stays the demo. */
export function OpenFullAppLink({
  from,
  ...button
}: { from: CoreEventMap["demo-open-full-app"]["from"] } & Pick<ButtonProps, "size" | "className">) {
  const { t } = useTranslation();
  return (
    <Button asChild {...button}>
      <a
        href={`${import.meta.env.BASE_URL}?lang=${demoLanguage}`}
        {...(isFramed && { target: "_blank", rel: "noopener noreferrer" })}
        onClick={() => trackEvent("demo-open-full-app", { from })}
      >
        {t("demo.openFullApp")}
        {isFramed && <IconExternalLink aria-hidden="true" className="rtl:-scale-x-100" />}
      </a>
    </Button>
  );
}

/** Always on screen in the demo, on top of the page; nothing in the real app. */
export function DemoBar() {
  const { t } = useTranslation();
  if (!isDemo) return null;

  const startOver = () => {
    trackEvent("demo-reset", {});
    window.location.reload();
  };
  // the landing page is the parent of the app's address (on the dev site, a folder in it) and takes its language from the hash
  const appUrl = new URL(import.meta.env.BASE_URL, window.location.origin);
  const siteUrl = `${new URL(__DEV_SITE_BUILD__ ? "site/" : "..", appUrl).pathname}#${demoLanguage}`;

  return (
    <div
      role="region"
      aria-label={t("demo.chip")}
      data-testid="demo-bar"
      className="flex flex-none items-center gap-1 border-b border-border bg-muted px-3 py-1 text-foreground lg:gap-2 lg:px-6"
    >
      {!isFramed && (
        <Button asChild variant="ghost" size="sm" className="px-2 min-[400px]:text-sm lg:text-base">
          <a href={siteUrl} aria-label={t("demo.backToSite")} title={t("demo.backToSite")}>
            <IconArrowLeft aria-hidden="true" className="icon-flip" />
            <span className="hidden sm:inline">{t("demo.backToSite")}</span>
          </a>
        </Button>
      )}
      <span className="rounded bg-yellow-300 px-2 py-0.5 text-sm font-bold text-black lg:text-base">{t("demo.chip")}</span>
      <Button variant="ghost" size="sm" className="ms-auto px-2 min-[400px]:text-sm lg:text-base" onClick={startOver}>
        <IconRotate aria-hidden="true" className="hidden min-[400px]:block" />
        {t("demo.startOver")}
      </Button>
      <OpenFullAppLink from="bar" size="sm" className="min-[400px]:text-sm lg:text-base" />
    </div>
  );
}
