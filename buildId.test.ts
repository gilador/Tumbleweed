import { readFileSync } from "fs";
import { resolve } from "path";
import { readBuildId } from "./buildId";

const core = resolve(__dirname);
const read = (path: string) => readFileSync(resolve(core, path), "utf8");

describe("readBuildId", () => {
  it("uses the short commit, and unknown when git fails or returns nothing", () => {
    expect(readBuildId(() => "abc1234\n")).toBe("abc1234");
    expect(readBuildId(() => "   ")).toBe("unknown");
    expect(readBuildId(() => { throw new Error("no git"); })).toBe("unknown");
  });
});

describe("version in the user menu", () => {
  it("vite defines the package version and the build id", () => {
    const vite = read("vite.config.ts");
    expect(vite).toContain('__APP_VERSION__: JSON.stringify(pkg.version)');
    expect(vite).toContain("__BUILD_ID__: JSON.stringify(buildId)");
    expect(vite).toContain("const buildId = readBuildId()");
    const env = read("src/vite-env.d.ts");
    expect(env).toContain("declare const __APP_VERSION__: string;");
    expect(env).toContain("declare const __BUILD_ID__: string;");
  });

  it("shows both at the bottom of the desktop and phone menus", () => {
    const line = "v{__APP_VERSION__} · {__BUILD_ID__}";
    expect(read("src/components/ShiftManager.tsx")).toContain(line);
    expect(read("src/components/mobile/MobileTopBar.tsx")).toContain(line);
  });
});
