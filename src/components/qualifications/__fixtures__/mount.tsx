/**
 * Clicks and typing for the qualification components' tests. Jest runs without a DOM here, so this
 * runs the components itself: their own code, useState, refs and handlers, over a real Recoil snapshot,
 * with the Hebrew texts. Effects do not run and refs stay null (there is nothing to focus or measure).
 *
 * A test file declares the three mocks (jest hoists them, so they cannot live here):
 *   jest.mock("react-i18next", () => require("../__fixtures__/mount").i18nMock);
 *   jest.mock("recoil", () => require("../__fixtures__/mount").recoilMock());
 *   jest.mock("@/components/elements/dialog", () => require("../__fixtures__/mount").dialogMock);
 *   jest.mock("@/components/ui/tooltip", () => require("../__fixtures__/mount").tooltipMock);
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import * as React from "react";
import type { RecoilState, RecoilValue, Snapshot } from "recoil";

// --- Texts ---

export const locale = (language: "he" | "en"): Record<string, unknown> =>
  JSON.parse(readFileSync(resolve(__dirname, `../../../locales/${language}.json`), "utf8"));
const he = locale("he");

export function heText(key: string, options: Record<string, unknown> = {}): string {
  const text = he[key];
  if (typeof text !== "string") throw new Error(`no Hebrew text for "${key}"`);
  return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options[name]));
}
export const i18nMock = { useTranslation: () => ({ t: heText }) };

// --- State ---

const recoil = jest.requireActual<typeof import("recoil")>("recoil");
let snapshot: Snapshot;

export function setAtoms(init: (set: <T>(atom: RecoilState<T>, value: T) => void) => void) {
  snapshot = recoil.snapshot_UNSTABLE(({ set }) => init(set));
  snapshot.retain();
}
export const getAtom = <T,>(node: RecoilValue<T>): T => snapshot.getLoadable(node).valueOrThrow();

const setterOf =
  <T,>(node: RecoilState<T>) =>
  (value: T | ((prev: T) => T)) => {
    snapshot = snapshot.map(({ set }) => set(node, value));
    snapshot.retain();
  };

export const recoilMock = () => ({
  ...recoil,
  useRecoilValue: getAtom,
  useSetRecoilState: setterOf,
  useRecoilState: <T,>(node: RecoilState<T>) => [getAtom(node), setterOf(node)],
});

// --- Dialog: shown in place when open (the real one needs a DOM for its portal) ---

type Props = Record<string, unknown> & { children?: React.ReactNode };
export const dialogMock = {
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <>{children}</> : null),
  DialogContent: (props: Props) => React.createElement("dialog-content", props),
  DialogHeader: (props: Props) => React.createElement("div", props),
  DialogTitle: (props: Props) => React.createElement("h2", props),
  DialogDescription: (props: Props) => React.createElement("p", props),
};

// --- Tooltip: the content only while the tooltip is open (the real one needs React's context and a DOM) ---

type Part = React.ReactElement<Props>;
function TooltipContent(props: Props) {
  return React.createElement("tooltip-content", props);
}
export const tooltipMock = {
  TooltipProvider: ({ children }: Props) => <>{children}</>,
  Tooltip: ({ open, children }: Props) => (
    <>{React.Children.toArray(children).filter((c) => open || (c as Part).type !== TooltipContent)}</>
  ),
  TooltipTrigger: ({ children }: Props) => <>{children}</>,
  TooltipContent,
};

// --- Rendering ---

export interface Node {
  type: string;
  props: Record<string, any>;
  /** A host element's ref; nothing here attaches it, a test calls it with a stand-in. */
  ref?: unknown;
  children: (Node | string)[];
}

interface Internals {
  ReactCurrentDispatcher: { current: unknown };
}
const internals = (React as unknown as Record<string, Internals>).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;

export const textOf = (node: Node | string): string =>
  typeof node === "string" ? node : node.children.map(textOf).join("");

export function mount(element: React.ReactElement) {
  /** Each component's hook values, by its place in the tree; dropped when it is gone. */
  const slots = new Map<string, unknown[]>();
  let tree: (Node | string)[] = [];

  function call(path: string, component: () => React.ReactNode): React.ReactNode {
    const own = slots.get(path) ?? [];
    slots.set(path, own);
    let next = 0;
    const slot = <T,>(init: () => T): number => {
      if (next === own.length) own.push(init());
      return next++;
    };
    const ignore = () => {};
    const before = internals.ReactCurrentDispatcher.current;
    internals.ReactCurrentDispatcher.current = {
      useState: (init: unknown) => {
        const i = slot(() => (typeof init === "function" ? init() : init));
        return [own[i], (v: unknown) => void (own[i] = typeof v === "function" ? v(own[i]) : v)];
      },
      useRef: (value: unknown) => own[slot(() => ({ current: value }))],
      useId: () => own[slot(() => `id-${path}-${next}`)],
      useMemo: (make: () => unknown) => make(),
      useCallback: (fn: unknown) => fn,
      useEffect: ignore,
      useLayoutEffect: ignore,
    };
    try {
      return component();
    } finally {
      internals.ReactCurrentDispatcher.current = before;
    }
  }

  function walk(node: React.ReactNode, path: string, seen: Set<string>): (Node | string)[] {
    if (node === null || node === undefined || typeof node === "boolean") return [];
    if (Array.isArray(node)) return node.flatMap((n, i) => walk(n, `${path}/${n?.key ?? i}`, seen));
    if (!React.isValidElement(node)) return [String(node)];
    const outer = node.type as any;
    const type = outer.type ?? outer; // memo(): the component itself, called on every render
    const props = node.props as Props;
    if (type === React.Fragment) return walk(props.children, `${path}/f`, seen);
    if (typeof type === "string") {
      return [{ type, props, ref: (node as { ref?: unknown }).ref, children: walk(props.children, `${path}/${type}`, seen) }];
    }
    const own = `${path}/${type.displayName ?? type.name ?? "c"}#${node.key ?? ""}`;
    seen.add(own);
    const render = typeof type === "function" ? () => type(props) : () => type.render(props, null);
    return walk(call(own, render), own, seen);
  }

  const render = () => {
    const seen = new Set<string>();
    tree = walk(element, "", seen);
    for (const path of Array.from(slots.keys())) if (!seen.has(path)) slots.delete(path);
  };
  render();

  const all = (match: (n: Node) => boolean): Node[] => {
    const out: Node[] = [];
    const visit = (n: Node | string) => {
      if (typeof n === "string") return;
      if (match(n)) out.push(n);
      n.children.forEach(visit);
    };
    tree.forEach(visit);
    return out;
  };
  const one = (what: string, found: Node[]): Node => {
    if (found.length !== 1) throw new Error(`${found.length} elements for ${what}`);
    return found[0];
  };
  const fire = (node: Node, handler: string, event: Record<string, unknown> = {}) => {
    const run = node.props[handler];
    if (typeof run !== "function") throw new Error(`<${node.type}> has no ${handler}`);
    const sent = { preventDefault: jest.fn(), stopPropagation: jest.fn(), ...event };
    run(sent);
    render();
    return sent;
  };

  return {
    all,
    fire,
    /** Shows state set after an await (a click renders on its own). */
    render,
    text: () => tree.map(textOf).join(" "),
    has: (testId: string) => all((n) => n.props["data-testid"] === testId).length > 0,
    get: (testId: string) => one(testId, all((n) => n.props["data-testid"] === testId)),
    labelled: (label: string) => one(label, all((n) => n.props["aria-label"] === label)),
    button: (text: string) => one(text, all((n) => n.type === "button" && textOf(n) === text)),
    click: (node: Node) => fire(node, "onClick"),
    type: (node: Node, value: string) => fire(node, "onChange", { target: { value } }),
    key: (node: Node, key: string) => fire(node, "onKeyDown", { key }),
  };
}
