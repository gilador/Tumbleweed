import { useTranslation } from "react-i18next";
import appQr from "../../assets/app-qr.svg?url";

/**
 * A QR code that opens the live app, in the settings dialog. The code is a fixed picture of
 * https://tumbleweed.gor84.com/app/?utm_source=qr (the tag counts scans as visits, docs/telemetry.md):
 * when the address changes, draw assets/app-qr.svg again.
 */
export function ShareAppSection() {
  const { t } = useTranslation();
  return (
    <section className="space-y-3 text-start">
      <h3 className="text-sm font-semibold">{t("shareAppSection")}</h3>
      <div className="flex items-center gap-4">
        <img src={appQr} alt={t("shareAppQrAlt")} className="h-40 w-40 flex-none rounded-md border border-border" />
        <div className="min-w-0 space-y-1">
          <p className="text-sm">{t("shareAppHint")}</p>
          <p className="text-xs text-muted-foreground">
            <bdi dir="ltr" className="break-words">tumbleweed.gor84.com/app</bdi>
          </p>
        </div>
      </div>
    </section>
  );
}
