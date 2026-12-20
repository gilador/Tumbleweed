// Desktop layout: arrangement C for everyone; the legacy "current" layout only for the exact stored
// value the desktop browser tests set.
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { join, resolve } from "path";
import { LAYOUT_VARIANT_KEY, LEGACY_LAYOUT_VALUE, readLayoutVariant } from "../layout/layoutVariant";

describe("layout variant setting", () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
  });

  afterAll(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it("reads the ui.layoutVariant key", () => {
    expect(LAYOUT_VARIANT_KEY).toBe("ui.layoutVariant");
  });

  it("is C when nothing is stored", () => {
    expect(readLayoutVariant()).toBe("c");
  });

  it("only the exact value `legacy-e2e` selects the legacy layout", () => {
    store.set(LAYOUT_VARIANT_KEY, LEGACY_LAYOUT_VALUE);
    expect(readLayoutVariant()).toBe("current");
  });

  it.each(["current", "a", "b", "c", "Current", " current", "legacy-e2e ", "z", ""])("stored %p gives C", (value) => {
    store.set(LAYOUT_VARIANT_KEY, value);
    expect(readLayoutVariant()).toBe("c");
  });

  it("is C when storage throws", () => {
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readLayoutVariant()).toBe("c");
  });
});

describe("the prototype layout switch is gone", () => {
  const SRC = resolve(__dirname, "../..");
  const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sources(path);
      return /\.tsx?$/.test(name) ? [path] : [];
    });
  }

  it("LayoutVariantSwitch is deleted and imported nowhere", () => {
    expect(existsSync(resolve(__dirname, "../layout/LayoutVariantSwitch.tsx"))).toBe(false);
    for (const file of sources(SRC)) {
      expect({ file, imports: /LayoutVariantSwitch/.test(readFileSync(file, "utf8")) }).toEqual({ file, imports: false });
    }
  });

  it("layoutVariant offers no setter or variant list", () => {
    const src = read("../layout/layoutVariant.ts");
    expect(src).toMatch(/export type LayoutVariant = "c" \| "current"/);
    expect(src).not.toMatch(/setLayoutVariant|LAYOUT_VARIANTS/);
  });

  it("VariantLayout has only the compact shape and C (no A/B branches)", () => {
    const src = read("../layout/VariantLayout.tsx");
    expect(src).not.toMatch(/data-layout=\{variant\}/);
    expect(src).not.toMatch(/variant\s*===\s*"[ab]"/);
    expect(src).not.toMatch(/\bvariant\b\s*[:?]/);
    expect(src.match(/data-layout="[^"]*"/g)).toEqual(['data-layout="a"', 'data-layout="c"']);
  });

  it("the layout locale keys are removed", () => {
    for (const file of ["../../locales/en.json", "../../locales/he.json"]) {
      expect(JSON.parse(read(file)).layoutVariant).toBeUndefined();
    }
  });
});
