// Source-text check: the message box follows the app language instead of forcing left-to-right.
import { readFileSync } from "fs";
import { resolve } from "path";

const PANEL = readFileSync(resolve(__dirname, "../ChatPanel.tsx"), "utf8");

describe("chat composer direction", () => {
  const at = PANEL.indexOf('data-testid="chat-input"');
  const open = PANEL.lastIndexOf("<Input", at);
  const tag = PANEL.slice(open, PANEL.indexOf("/>", at));

  it("the chat-input Input no longer forces dir=ltr", () => {
    expect(at).toBeGreaterThan(-1);
    expect(tag).not.toContain('dir="ltr"');
  });

  it("its dir follows the language", () => {
    expect(PANEL).toContain('const textDir = language === "he" ? "rtl" : "ltr";');
    expect(tag).toContain("dir={textDir}");
  });
});
