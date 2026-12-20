import { AppUpdateNotice } from "../components/AppUpdateNotice";
import { withChunkLoadNotice } from "../lib/appUpdate";

/** Shown in place of the panel when its chunk cannot be loaded (the old build's file is gone). */
function ChatPanelUnavailable() {
  return (
    <div className="flex h-full min-h-[8rem] items-center justify-center p-4" data-testid="chat-panel-update">
      <AppUpdateNotice testId="chat-panel-update-notice" />
    </div>
  );
}

export function loadChatPanel() {
  return withChunkLoadNotice(() => import("./ChatPanel"), ChatPanelUnavailable);
}
