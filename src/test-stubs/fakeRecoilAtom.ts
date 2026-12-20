/**
 * Tests only: one Recoil 0.7.7 atom with one atom effect, without React, written from
 * node_modules/recoil/cjs/index.js:
 *  - a set (setRecoilState or the effect's setSelf) is applied at once to the pending tree
 *    (`nextTree ?? currentTree`); a functional update runs then, against that pending value
 *    (applyActionsToStore -> store.replaceState runs the replacer synchronously);
 *  - setting the value it already has is no change (setAtom bails out on `===`);
 *  - the commit (endBatch, after React renders) moves the pending tree to the current one and calls
 *    the onSet handlers with (new, previous) when the atom changed, except when the committed value
 *    is the one the effect's own last setSelf produced (`pendingSetSelf`), which clears it.
 * Left out: React's scheduling of the commit (the test commits, or `autoCommit` commits on the next
 * macrotask, after the code that set it has run on), other atoms, and freezing values in development.
 */
import type { AtomEffect } from "recoil";

type Updater<T> = T | ((cur: T) => T);

export class FakeRecoilAtom<T> {
  current: T;
  private next: T | null = null;
  private dirty = false;
  private pendingSetSelf: { value: T } | null = null;
  private handlers: Array<(n: T, o: T) => void> = [];
  private commitScheduled = false;

  /** `autoCommit`: each set is committed on the next macrotask (as React renders after the current task). */
  constructor(initial: T, effect?: AtomEffect<T>, private readonly autoCommit = false) {
    this.current = initial;
    effect?.({
      setSelf: (v: unknown) => this.setSelf(v as Updater<T>),
      onSet: (h: unknown) => this.handlers.push(h as (n: T, o: T) => void),
    } as unknown as Parameters<AtomEffect<T>>[0]);
  }

  /** The value the app reads now (the pending tree when there is one). */
  get latest(): T {
    return this.next ?? this.current;
  }

  /** setRecoilState. */
  set = (v: Updater<T>): void => {
    const base = this.latest;
    const value = typeof v === "function" ? (v as (cur: T) => T)(base) : v;
    if (value === base) return;
    this.next = value;
    this.dirty = true;
    if (this.autoCommit && !this.commitScheduled) {
      this.commitScheduled = true;
      setTimeout(() => {
        this.commitScheduled = false;
        this.commit();
      }, 0);
    }
  };

  private setSelf(v: Updater<T>): void {
    if (typeof v !== "function") {
      this.pendingSetSelf = { value: v };
      this.set(v);
      return;
    }
    this.set((cur) => {
      const value = (v as (cur: T) => T)(cur);
      this.pendingSetSelf = { value };
      return value;
    });
  }

  /** React rendered: the batch ends. */
  commit(): void {
    if (this.next === null) return;
    const old = this.current;
    this.current = this.next;
    this.next = null;
    if (!this.dirty) return;
    this.dirty = false;
    for (const h of this.handlers) {
      if (this.pendingSetSelf?.value !== this.current) h(this.current, old);
      else this.pendingSetSelf = null;
    }
  }
}
