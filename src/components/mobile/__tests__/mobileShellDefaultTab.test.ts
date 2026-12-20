import { readFileSync } from "fs";
import { resolve } from "path";

const shell = readFileSync(resolve(__dirname, "../MobileShell.tsx"), "utf8");

describe("MobileShell default tab", () => {
  it("opens on the Assignments tab", () => {
    expect(shell).toContain('useState<MobileRoute>({ screen: "assignments" })');
    expect(shell).not.toContain('useState<MobileRoute>({ screen: "settings" })');
  });
});
