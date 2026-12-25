import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { shiftState } from "../../stores/shiftStore";
import { RosterSwitcher } from "../RosterSwitcher";
import { DevChip } from "../DevChip";
import { isDemo } from "../../lib/demoMode";
import { SyncStatusIcon } from "../SyncStatusIcon";
import { IconUser, IconLogin, IconLogout, IconBrandGithub, IconSettings } from "@tabler/icons-react";
import { useAuth } from "../../lib/auth";
import { LanguageSwitcher } from "../LanguageSwitcher";
import { getSetting, setSetting } from "../../lib/settings";
import { enableDebugMode, disableDebugMode } from "../../lib/analytics";
import { ThemeSwitcher } from "../ThemeSwitcher";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../elements/dialog";
import { Button } from "../elements/button";
import tumbleweedIcon from "../../../assets/tumbleweed.svg";
import { useBackToClose } from "../../hooks/useBackToClose";

/** Persistent one-row top bar for the phone UI: brand, roster, sync status, user menu. */
export function MobileTopBar() {
  const { t } = useTranslation();
  const { isAuthenticated, user, signInWithGoogle, signOut } = useAuth();
  const recoilState = useRecoilValue(shiftState);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [shareDebugInfo, setShareDebugInfo] = useState(() => getSetting("shareDebugInfo"));
  const [showDebugDialog, setShowDebugDialog] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // The phone's back button closes the menu and the dialogs instead of leaving the app.
  useBackToClose(showUserMenu, () => setShowUserMenu(false));
  useBackToClose(isSettingsOpen, () => setIsSettingsOpen(false));
  useBackToClose(showDebugDialog, () => setShowDebugDialog(false));

  return (
    <div className="flex flex-none items-center gap-2 h-14 px-4 bg-background relative z-20">
      <DevChip>
        <img src={tumbleweedIcon} alt="Tumbleweed" className="w-7 h-7 dark-invert flex-none" />
      </DevChip>
      <p className="text-base font-bold hidden min-[360px]:block">{t("tumbleweed")}</p>

      <div className="min-w-0 flex-1">
        <RosterSwitcher showCount={false} />
      </div>

      {!isDemo && <SyncStatusIcon status={recoilState.syncStatus} size={16} />}

      {!isDemo && (
      <div className="relative flex-none">
        <button
          onClick={() => setShowUserMenu((v) => !v)}
          aria-label={t("userMenu")}
          className="rounded-full hover:opacity-80 transition-opacity block"
        >
          {isAuthenticated && user?.picture ? (
            <img
              src={user.picture}
              alt={user.name}
              className="w-8 h-8 rounded-full border border-gray-700 dark:border-gray-300"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center">
              <IconUser size={18} className="text-muted-foreground" />
            </div>
          )}
        </button>
        {shareDebugInfo && (
          <span className="absolute top-0 right-0 w-3.5 h-3.5 bg-red-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center pointer-events-none z-10">!</span>
        )}
        {showUserMenu && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setShowUserMenu(false)} />
            <div className="absolute ltr:right-0 rtl:left-0 mt-2 w-48 bg-popover text-popover-foreground rounded-lg shadow-lg border p-3 z-50">
              {isAuthenticated && (
                <>
                  <div className="text-sm font-medium">{user?.name}</div>
                  <div className="text-xs text-muted-foreground truncate">{user?.email}</div>
                  <hr className="my-2" />
                </>
              )}
              <div className="flex items-center gap-2 mb-1">
                <LanguageSwitcher />
                <ThemeSwitcher />
              </div>
              <button
                onClick={() => { setShowUserMenu(false); setIsSettingsOpen(true); }}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground w-full text-start"
              >
                <IconSettings size={16} />
                {t("Settings")}
                {shareDebugInfo && (
                  <span className="w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">!</span>
                )}
              </button>
              <a
                href="https://github.com/gilador/Tumbleweed"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground w-full text-start mt-1"
              >
                <IconBrandGithub size={16} />
                {t("sourceCode")}
              </a>
              <hr className="my-2" />
              {isAuthenticated ? (
                <button
                  onClick={() => { signOut(); setShowUserMenu(false); }}
                  className="flex items-center gap-2 text-sm text-red-500 hover:text-red-700 w-full text-start"
                >
                  <IconLogout size={16} />
                  {t("signOut")}
                </button>
              ) : (
                <button
                  onClick={() => { signInWithGoogle(); setShowUserMenu(false); }}
                  className="flex items-center gap-2 text-sm text-blue-600 hover:text-blue-800 w-full text-start"
                >
                  <IconLogin size={16} />
                  {t("signInWithGoogle")}
                </button>
              )}
              <div className="text-[10px] text-muted-foreground/50 text-center mt-2 select-none">v{__APP_VERSION__} · {__BUILD_ID__}</div>
            </div>
          </>
        )}
      </div>
      )}

      {/* Settings Dialog */}
      <Dialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings")}</DialogTitle>
            <DialogDescription>
              {t("settingsDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={shareDebugInfo}
                onChange={() => {
                  if (!shareDebugInfo) {
                    setShowDebugDialog(true);
                  } else {
                    setSetting("shareDebugInfo", false);
                    setShareDebugInfo(false);
                    disableDebugMode();
                  }
                }}
                className="rounded border-border"
              />
              <span className="text-sm">{t("shareDebugInfo")}</span>
              {shareDebugInfo && (
                <span className="w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">!</span>
              )}
            </label>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsSettingsOpen(false)}
              size="sm"
            >
              {t("close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Debug Info Confirmation Dialog */}
      <Dialog open={showDebugDialog} onOpenChange={setShowDebugDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("shareDebugInfoDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("shareDebugInfoDialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <ul className="list-disc list-inside space-y-1 text-sm text-muted-foreground px-2">
            <li>{t("shareDebugInfoRisk1")}</li>
            <li>{t("shareDebugInfoRisk2")}</li>
            <li>{t("shareDebugInfoRisk3")}</li>
            <li>{t("shareDebugInfoRisk4")}</li>
          </ul>
          <p className="text-xs text-muted-foreground px-2">
            {t("shareDebugInfoNote")}
          </p>
          <DialogFooter className="sm:space-x-0 gap-6 mt-4">
            <Button variant="outline" className="px-8" onClick={() => setShowDebugDialog(false)}>
              {t("shareDebugInfoCancel")}
            </Button>
            <Button
              className="px-8"
              variant="destructive"
              onClick={() => {
                setSetting("shareDebugInfo", true);
                setShareDebugInfo(true);
                if (user?.email) {
                  enableDebugMode(user.email, user.email);
                }
                setShowDebugDialog(false);
              }}
            >
              {t("shareDebugInfoEnable")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
