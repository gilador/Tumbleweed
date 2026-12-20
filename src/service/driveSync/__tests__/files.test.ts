import {
  canonicalizeState,
  mergeFiles,
  rosterFileName,
  rosterIdOfFileName,
  rosterKey,
  splitState,
  teamRosterList,
  TEAM_FORMAT,
  ROSTER_FORMAT,
  type RosterFile,
} from "../files";
import { canonicalJson } from "../canonicalJson";
import { syncFileTexts, syncFileChecksums, sameFields } from "../fileTexts";
import { persisted, solveOpen, teamState, grid, POSTS_A, HOURS_A, POSTS_B, HOURS_B, rosterA } from "../__fixtures__/state";
import { switchRosterState, ownShiftCount } from "../../rosterTransitions";
import { hydrateSavedShiftState } from "../../hydrateShiftState";
import { migrateSavedState } from "../../stateMigrations";
import { getDefaultConstraints } from "../../shiftManagerUtils";
import { createHash } from "crypto";

const sha = async (t: string) => createHash("sha256").update(t).digest("hex");

/** A solved two-roster team with B open (A's signature parked) and a few extra fields. */
function richState() {
  let s = solveOpen(teamState());
  s = switchRosterState(s, "rb");
  s = solveOpen(s);
  return {
    ...s,
    futureField: { kept: [1, 2] },
    userShiftData: s.userShiftData.map((u, i) => (i === 0 ? { ...u, assignments: [[true]], extra: "x" } : u)),
  };
}

describe("splitState", () => {
  it("team.json: staff without availability, rosters in tab order, globals; never the open roster or transient fields", () => {
    const s = { ...richState(), optimizationFailed: true };
    const { team } = splitState(s as any);
    expect(team.format).toBe(TEAM_FORMAT);
    expect(team.rosters).toEqual([
      { id: "ra", name: "Kitchen" },
      { id: "rb", name: "Front desk" },
    ]);
    expect(team.userShiftData.map((u) => u.user.id)).toEqual(["u1", "u2", "u3"]);
    for (const u of team.userShiftData) {
      expect("constraints" in u).toBe(false);
      expect("constraintsByRoster" in u).toBe(false);
    }
    expect(team.userShiftData[0]).toMatchObject({ assignments: [[true]], extra: "x", totalAssignments: 0 });
    expect(team.hasInitialized).toBe(true);
    expect(team.futureField).toEqual({ kept: [1, 2] });
    // the shift count is each roster's own (in its file); localDataId names this device's store
    for (const k of ["activeRosterId", "syncStatus", "optimizationFailed", "optimizationSignature", "selectedShiftCount", "localDataId"]) {
      expect(k in team).toBe(false);
    }
  });

  it("roster files: the roster with its own signature and each person's availability for it", () => {
    const s = richState();
    const { rosters } = splitState(persisted(s));
    expect(rosters.ra.format).toBe(ROSTER_FORMAT);
    expect(rosters.ra.roster.optimizationSignature).toBe(s.rosters.find((r) => r.id === "ra")!.optimizationSignature);
    expect(rosters.rb.roster.optimizationSignature).toBe(s.optimizationSignature); // the open roster: the global one
    expect(rosters.rb.availability.u2).toBe(s.userShiftData[1].constraintsByRoster!.rb);
    expect(rosters.ra.availability.u3).toBe(s.userShiftData[2].constraintsByRoster!.ra);
  });

  it("a tab switch changes no file", () => {
    const s = richState();
    const before = syncFileTexts(persisted(s));
    const after = syncFileTexts(persisted(switchRosterState(s, "ra")));
    expect(after).toEqual(before);
  });

  it("the open roster's availability falls back to `constraints` when it has no saved grid", () => {
    const s = teamState();
    const u = { ...s.userShiftData[0], constraintsByRoster: { rb: s.userShiftData[0].constraintsByRoster!.rb } };
    const { rosters } = splitState(persisted({ ...s, userShiftData: [u] }));
    expect(rosters.ra.availability.u1).toBe(u.constraints);
  });
});

describe("mergeFiles", () => {
  it("round trip: merge(split(s)) is s for everything synced, the local open roster kept", () => {
    const s = persisted(richState());
    const files = splitState(s);
    const merged = mergeFiles(JSON.parse(JSON.stringify(files.team)), JSON.parse(JSON.stringify(files.rosters)), "rb");
    expect(merged).toEqual(JSON.parse(JSON.stringify(s)));
    // and again through the files: byte-identical
    expect(syncFileTexts(merged)).toEqual(syncFileTexts(s));
  });

  it("the open roster: the local one when it still exists, else the first; its signature becomes the global one", () => {
    const s = persisted(richState());
    const { team, rosters } = splitState(s);
    const onA = mergeFiles(team, rosters, "ra");
    expect(onA.activeRosterId).toBe("ra");
    expect(onA.optimizationSignature).toBe(rosters.ra.roster.optimizationSignature);
    expect("optimizationSignature" in onA.rosters[0]).toBe(false);
    expect(onA.rosters[1].optimizationSignature).toBe(rosters.rb.roster.optimizationSignature);
    expect(mergeFiles(team, rosters, "gone").activeRosterId).toBe("ra");
  });

  it("staff in the team but missing in a roster file: available everywhere there (a default grid, saved for every roster)", () => {
    const s = persisted(teamState());
    const { team, rosters } = splitState(s);
    delete rosters.ra.availability.u2;
    delete rosters.rb.availability.u2;
    const m = mergeFiles(team, rosters, "ra");
    const bob = m.userShiftData.find((u) => u.user.id === "u2")!;
    expect(bob.constraintsByRoster).toEqual({ ra: getDefaultConstraints(POSTS_A, HOURS_A), rb: getDefaultConstraints(POSTS_B, HOURS_B) });
    expect(bob.constraints).toEqual(getDefaultConstraints(POSTS_A, HOURS_A));
  });

  it("an all-available grid is left out of the roster file (adding a person changes no roster file)", () => {
    const s = persisted(teamState());
    const { rosters } = splitState(s);
    // Bob is available everywhere in Kitchen, Alice everywhere in Front desk
    expect("u2" in rosters.ra.availability).toBe(false);
    expect("u1" in rosters.rb.availability).toBe(false);
    const added = persisted({
      ...teamState(),
      userShiftData: [
        ...teamState().userShiftData,
        { user: { id: "u4", name: "Dan" }, constraints: grid(POSTS_A, HOURS_A), constraintsByRoster: { ra: grid(POSTS_A, HOURS_A), rb: grid(POSTS_B, HOURS_B) }, totalAssignments: 0 },
      ],
    });
    const before = syncFileTexts(s);
    const after = syncFileTexts(added);
    expect(after["roster:ra"]).toBe(before["roster:ra"]);
    expect(after["roster:rb"]).toBe(before["roster:rb"]);
    expect(after.team).not.toBe(before.team);
  });

  it("roster files carry the roster's own shift count and no name; the team file carries the names", () => {
    const s = switchRosterState(teamState(), "rb");
    const { team, rosters } = splitState(persisted(s));
    expect("name" in rosters.ra.roster).toBe(false);
    expect("name" in rosters.rb.roster).toBe(false);
    expect(rosters.ra.roster.selectedShiftCount).toBe(3); // parked when B was opened
    expect(rosters.rb.roster.selectedShiftCount).toBe(s.selectedShiftCount); // the open roster: the global one
    expect(team.rosters.map((r) => r.name)).toEqual(["Kitchen", "Front desk"]);
    // a rename changes only the team file
    const renamed = persisted({ ...s, rosters: s.rosters.map((r) => (r.id === "ra" ? { ...r, name: "Kitchen 2" } : r)) });
    const t1 = syncFileTexts(persisted(s));
    const t2 = syncFileTexts(renamed);
    expect(t2["roster:ra"]).toBe(t1["roster:ra"]);
    expect(t2.team).not.toBe(t1.team);
  });

  it("staff in a roster file but not in the team is ignored", () => {
    const s = persisted(teamState());
    const { team, rosters } = splitState(s);
    rosters.ra.availability.ghost = grid(POSTS_A, HOURS_A);
    const m = mergeFiles(team, rosters, "ra");
    expect(m.userShiftData.map((u) => u.user.id)).toEqual(["u1", "u2", "u3"]);
    expect(JSON.stringify(m)).not.toContain("ghost");
  });

  it("a roster listed in the team without a file is left out; a file the team does not list is ignored", () => {
    const s = persisted(teamState());
    const { team, rosters } = splitState(s);
    const missing = mergeFiles(team, { ra: rosters.ra }, "rb");
    expect(missing.rosters.map((r) => r.id)).toEqual(["ra"]);
    expect(missing.activeRosterId).toBe("ra");
    const extra = mergeFiles({ ...team, rosters: [team.rosters[0]] }, rosters, "ra");
    expect(extra.rosters.map((r) => r.id)).toEqual(["ra"]);
    expect(extra.userShiftData[0].constraintsByRoster).toEqual({ ra: rosters.ra.availability.u1 });
  });

  it("names come from the team file; unknown fields are kept (state, person, roster)", () => {
    const s = persisted(teamState());
    const { team, rosters } = splitState(s);
    const m = mergeFiles(
      { ...team, rosters: [{ id: "ra", name: "Renamed" }, team.rosters[1]], newTop: 7, userShiftData: team.userShiftData.map((u) => ({ ...u, badge: "gold" })) },
      { ...rosters, ra: { ...rosters.ra, roster: { ...rosters.ra.roster, newRosterField: true } as any } },
      "ra"
    );
    expect(m.rosters[0].name).toBe("Renamed");
    expect((m as any).newTop).toBe(7);
    expect((m.userShiftData[0] as any).badge).toBe("gold");
    expect((m.rosters[0] as any).newRosterField).toBe(true);
  });

  it("unknown fields survive the file text, migrate, hydrate, and a second save", () => {
    const s = persisted(richState());
    s.rosters = s.rosters.map((r, i) => (i === 0 ? { ...r, futureRoster: "keep" } : r));
    const texts = syncFileTexts(s);
    const team = JSON.parse(texts.team);
    const rosterFiles: Record<string, RosterFile> = {};
    for (const r of s.rosters) rosterFiles[r.id] = JSON.parse(texts[rosterKey(r.id)]);
    const merged = migrateSavedState(mergeFiles(team, rosterFiles, s.activeRosterId));
    expect(merged).not.toBeNull();
    const hydrated = hydrateSavedShiftState(merged!, []);
    const reloaded = { ...merged!, ...hydrated };
    expect((reloaded as { futureField?: unknown }).futureField).toEqual({ kept: [1, 2] });
    expect((reloaded.userShiftData[0] as { extra?: string }).extra).toBe("x");
    expect((reloaded.rosters.find((r) => r.id === "ra") as { futureRoster?: string }).futureRoster).toBe("keep");
    const again = splitState(reloaded);
    expect((again.team as { futureField?: unknown }).futureField).toEqual({ kept: [1, 2] });
    expect((again.team.userShiftData[0] as { extra?: string }).extra).toBe("x");
    expect((again.rosters.ra.roster as { futureRoster?: string }).futureRoster).toBe("keep");
    expect(again.team.format).toBe(TEAM_FORMAT);
    expect(again.rosters.ra.format).toBe(ROSTER_FORMAT);
  });

  it("canonicalizeState is idempotent and keeps a canonical state as it is", () => {
    const s = persisted(richState());
    const c = canonicalizeState(s);
    expect(canonicalizeState(c)).toEqual(c);
    expect(c).toEqual(JSON.parse(JSON.stringify(s)));
  });
});

describe("split -> merge is lossless on the file format (variants)", () => {
  const base = () => persisted(teamState()) as any;
  const variants: Record<string, () => any> = {
    base,
    solvedBothSecondActive: () => persisted(richState()),
    parkedOnActive: () => {
      const s = base();
      s.rosters[0] = { ...s.rosters[0], optimizationSignature: "X" };
      s.optimizationSignature = "G";
      return s;
    },
    parkedInactive: () => {
      const s = base();
      s.rosters[1] = { ...s.rosters[1], optimizationSignature: "Y", selectedShiftCount: 4 };
      return s;
    },
    countMismatchInactive: () => {
      const s = base();
      s.rosters[1] = { ...s.rosters[1], selectedShiftCount: 2 };
      return s;
    },
    noConstraintsByRoster: () => {
      const s = base();
      s.userShiftData = s.userShiftData.map((u: any) => ({ ...u, constraintsByRoster: undefined }));
      return s;
    },
    cbrMissingForInactive: () => {
      const s = base();
      s.userShiftData = s.userShiftData.map((u: any) => ({ ...u, constraintsByRoster: { ra: u.constraints } }));
      return s;
    },
    staleCbrActive: () => {
      const s = base();
      s.userShiftData = s.userShiftData.map((u: any) => ({ ...u, constraints: grid(POSTS_A, HOURS_A, [[1, 1]]) }));
      return s;
    },
    extraFields: () => {
      const s = base();
      s.restTime = 5;
      s.zeroRest = true;
      s.userShiftData = s.userShiftData.map((u: any) => ({ ...u, extra: { a: 1 } }));
      s.rosters[0] = { ...s.rosters[0], futureField: [1] };
      return s;
    },
    countNull: () => ({ ...base(), selectedShiftCount: null }),
    secondActive: () => {
      const s = base();
      s.activeRosterId = "rb";
      s.userShiftData = s.userShiftData.map((u: any) => ({ ...u, constraints: u.constraintsByRoster.rb }));
      return s;
    },
    withLocalId: () => ({ ...base(), localDataId: "local-x" }),
  };
  const avail = (g: any[][] | undefined) => (g ?? []).map((row) => row.map((c) => c?.availability !== false));
  /** A person's grid for a roster as the app shows it (the open roster: `constraints`). */
  const effective = (s: any, u: any, r: any) => {
    const g = r.id === s.activeRosterId ? u.constraints ?? u.constraintsByRoster?.[r.id] : u.constraintsByRoster?.[r.id];
    return avail(g ?? getDefaultConstraints(r.posts, r.hours));
  };

  it.each(Object.keys(variants))("%s", (name) => {
    const s = variants[name]();
    const split = splitState(s);
    const texts = syncFileTexts(s);
    expect(texts.team).toBe(JSON.stringify(split.team));
    for (const id of Object.keys(split.rosters)) expect(texts[`roster:${id}`]).toBe(JSON.stringify(split.rosters[id]));
    const c1 = canonicalizeState(s);
    expect(canonicalizeState(c1)).toEqual(c1);
    // Through Drive (JSON) and back: the canonical state, and byte-identical files.
    const viaDrive = mergeFiles(JSON.parse(JSON.stringify(split.team)), JSON.parse(JSON.stringify(split.rosters)), s.activeRosterId);
    expect(viaDrive).toEqual(c1);
    expect(syncFileTexts(viaDrive)).toEqual(texts);
    // Nothing lost: every roster field, person field, availability, unknown field; each roster's own signature and count.
    for (const r of s.rosters) {
      const m: any = c1.rosters.find((x) => x.id === r.id)!;
      for (const k of Object.keys(r)) if (k !== "optimizationSignature" && k !== "selectedShiftCount") expect([k, m[k]]).toEqual([k, r[k]]);
      const ownSig = r.id === s.activeRosterId ? s.optimizationSignature ?? null : r.optimizationSignature ?? null;
      const mSig = r.id === c1.activeRosterId ? c1.optimizationSignature ?? null : m.optimizationSignature ?? null;
      expect(mSig).toBe(ownSig);
      const ownCount = r.id === s.activeRosterId ? s.selectedShiftCount ?? null : ownShiftCount(r, r.selectedShiftCount);
      expect(r.id === c1.activeRosterId ? c1.selectedShiftCount : m.selectedShiftCount).toBe(ownCount);
      for (const u of s.userShiftData) {
        const mu = c1.userShiftData.find((x) => x.user.id === u.user.id)!;
        expect(effective(c1, mu, m)).toEqual(effective(s, u, r));
      }
    }
    for (const u of s.userShiftData) {
      const mu: any = c1.userShiftData.find((x) => x.user.id === u.user.id)!;
      for (const k of Object.keys(u)) if (k !== "constraints" && k !== "constraintsByRoster") expect(mu[k]).toEqual(u[k]);
    }
    for (const k of Object.keys(s)) {
      if (["rosters", "userShiftData", "optimizationSignature", "selectedShiftCount", "localDataId"].includes(k)) continue;
      expect([k, (c1 as any)[k]]).toEqual([k, s[k]]);
    }
    expect("localDataId" in split.team).toBe(false);
  });

  it("the open roster's live availability (`constraints`) wins over a stale saved grid for it", () => {
    const s = variants.staleCbrActive();
    const { rosters } = splitState(s);
    expect(rosters.ra.availability.u2).toBe(s.userShiftData[1].constraints);
    expect(rosters.ra.availability.u2[1][1].availability).toBe(false);
  });

  it("a team file carrying per-device fields (another writer) does not replace this device's", () => {
    const { team, rosters } = splitState(persisted(teamState()));
    const m = mergeFiles({ ...team, activeRosterId: "rb", localDataId: "theirs", syncStatus: "x" } as any, rosters, "ra");
    expect(m.activeRosterId).toBe("ra");
    expect("localDataId" in m).toBe(false);
    expect("syncStatus" in m).toBe(false);
  });
});

describe("teamRosterList", () => {
  const r = (id: string) => ({ id, name: id.toUpperCase() });
  it("remote order, then local rosters it lacks; a roster deleted here (synced before) is left out", () => {
    expect(teamRosterList([r("a"), r("b"), r("c")], [r("a"), r("x"), r("c")], new Set(["a", "b", "c"]))).toEqual([r("a"), r("c"), r("x")]);
  });
  it("a roster new on Drive is kept; a synced roster Drive dropped stays until the roster plan decides", () => {
    expect(teamRosterList([r("a"), r("n")], [r("a"), r("d")], new Set(["a", "d"]))).toEqual([r("a"), r("n"), r("d")]);
  });
});

describe("file names", () => {
  it("roster file names round trip; other files are not rosters", () => {
    expect(rosterIdOfFileName(rosterFileName("roster-123-ab"))).toBe("roster-123-ab");
    expect(rosterIdOfFileName("roster-data.json")).toBeNull();
    expect(rosterIdOfFileName("team.json")).toBeNull();
    expect(rosterIdOfFileName("preferences.json")).toBeNull();
  });
});

describe("syncFileTexts (identity-cached)", () => {
  it("is exactly JSON.stringify of splitState's objects", () => {
    const s = persisted(richState());
    const texts = syncFileTexts(s);
    const split = splitState(s);
    expect(texts.team).toBe(JSON.stringify(split.team));
    expect(texts["roster:ra"]).toBe(JSON.stringify(split.rosters.ra));
    expect(texts["roster:rb"]).toBe(JSON.stringify(split.rosters.rb));
  });

  it("only a changed file is rebuilt; unchanged files keep the same text and hash", async () => {
    const s = persisted(teamState());
    const t1 = syncFileTexts(s);
    const h1 = await syncFileChecksums(t1, sha);
    const stringify = jest.spyOn(JSON, "stringify");
    // a cell of roster B changes (a new roster object; staff untouched)
    const s2 = { ...s, rosters: s.rosters.map((r) => (r.id === "rb" ? { ...r, assignments: [["u1", "u1", "u2", null]] } : r)) };
    const t2 = syncFileTexts(s2);
    const strings = stringify.mock.calls.map((c) => c[0]);
    stringify.mockRestore();
    expect(t2.team).toBe(t1.team);
    expect(t2["roster:ra"]).toBe(t1["roster:ra"]);
    expect(t2["roster:rb"]).not.toBe(t1["roster:rb"]);
    // no grid was serialised again
    for (const v of strings) expect(Array.isArray(v) && Array.isArray((v as unknown[])[0])).toBe(false);
    const h2 = await syncFileChecksums(t2, sha);
    expect(h2.team).toBe(h1.team);
    expect(h2["roster:ra"]).toBe(h1["roster:ra"]);
    expect(h2["roster:rb"]).not.toBe(h1["roster:rb"]);
  });

  it("hashes a text once", async () => {
    const s = persisted({ ...teamState(), rosters: [rosterA()] });
    const calls: string[] = [];
    const counting = async (t: string) => {
      calls.push(t);
      return sha(t);
    };
    const texts = syncFileTexts(s);
    await syncFileChecksums(texts, counting);
    await syncFileChecksums(syncFileTexts({ ...s, syncStatus: "synced" } as any), counting);
    expect(calls.length).toBeLessThanOrEqual(2);
  });

  it("sameFields: a sync-status-only change is no change", () => {
    const s = teamState();
    expect(sameFields(persisted(s), persisted({ ...s, syncStatus: "syncing" }))).toBe(true);
    expect(sameFields(persisted(s), persisted({ ...s, optimizationFailed: true }))).toBe(true);
    expect(sameFields(persisted(s), persisted({ ...s, selectedShiftCount: 4 }))).toBe(false);
  });
});

describe("canonicalJson", () => {
  it("does not depend on key order", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { y: 2, x: undefined }], c: null } })).toBe(canonicalJson({ a: { c: null, d: [1, { y: 2 }] }, b: 1 }));
  });
});
