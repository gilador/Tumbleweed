import * as fs from "fs";
import * as path from "path";

const dir = path.resolve(__dirname, "..");
const loaderSource = fs.readFileSync(path.join(dir, "highsLoader.ts"), "utf8");

describe("highsLoader", () => {
  it("keeps no remote solver script in src/service", () => {
    for (const file of fs.readdirSync(dir).filter((f) => /\.tsx?$/.test(f))) {
      const source = fs.readFileSync(path.join(dir, file), "utf8");
      expect(source).not.toContain("lovasoa.github.io");
      expect(source).not.toMatch(/createElement\(["']script["']\)/);
      expect(source).not.toContain("window.Module");
    }
  });

  it("loads the wasm from the bundle through locateFile", () => {
    expect(loaderSource).toContain("locateFile");
    expect(loaderSource).toMatch(/from "highs\/runtime\?url"/);
  });

  describe("cache", () => {
    afterEach(() => jest.resetModules());

    function loadWith(loader: jest.Mock) {
      jest.resetModules();
      jest.doMock("highs", () => ({ __esModule: true, default: loader }));
      jest.doMock("highs/runtime?url", () => ({ __esModule: true, default: "/tumbleweed/assets/highs-abc.wasm" }), { virtual: true });
      (global as any).self = { location: { href: "http://localhost/tumbleweed/" } };
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      return require("../highsLoader") as typeof import("../highsLoader");
    }

    it("clears the cache when loading rejects, so the next call retries", async () => {
      const instance = { solve: jest.fn() };
      const loader = jest.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(instance);
      const { getHighs } = loadWith(loader);
      await expect(getHighs()).rejects.toThrow("offline");
      await expect(getHighs()).resolves.toBe(instance);
      expect(loader).toHaveBeenCalledTimes(2);
      await getHighs();
      expect(loader).toHaveBeenCalledTimes(2);
      const options = loader.mock.calls[0][0];
      expect(options.locateFile("highs.wasm")).toBe("http://localhost/tumbleweed/assets/highs-abc.wasm");
    });

    it("resetHighs forces a fresh instance", async () => {
      const loader = jest.fn().mockResolvedValue({});
      const { getHighs, resetHighs } = loadWith(loader);
      await getHighs();
      resetHighs();
      await getHighs();
      expect(loader).toHaveBeenCalledTimes(2);
    });
  });
});
