// How the app wires the Drive sync (source checks: these hooks need a browser and a Google account).
import { readFileSync } from "fs";
import { resolve } from "path";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf-8");
const hook = read("../useDrivePersistence.ts");
const sums = read("../useSyncChecksums.ts");
const init = read("../useShiftManagerInitialization.ts");
const icon = read("../../components/SyncStatusIcon.tsx");

describe("useDrivePersistence", () => {
  it("syncs only real local data: loaded or fresh, with its local store id", () => {
    expect(hook).toContain("if (!start.hasInitialized || !localDataSyncable(getLocalLoadState()) || !start.localDataId) return;");
    expect(hook).toContain("if (!localDataSyncable(loadState)) return; // never on a fallback shown after a failed load");
  });

  it("keeps records per folder and local store", () => {
    expect(hook).toContain("openRecords: (folderId) => openSyncRecords(folderId, localDataId),");
    expect(hook).not.toMatch(/openSyncRecords\([^,()]*\)/);
  });

  it("runs rounds that plan from the applied state, and never writes or applies during a find-schedule run", () => {
    expect(hook).toContain("const rounds = await runSyncRounds({");
    expect(hook).toContain("shouldPause: isPersistenceHeld,");
    expect(hook).toMatch(/apply: \(next\) => \{\s*const applied = applyNext\(base, next\);\s*if \(!applied\) return null;\s*base = applied\.state;\s*return applied\.saved;/);
    expect(hook).toContain("if (syncedPartChanged(prev, base) || isPersistenceHeld()) return prev;");
    expect(hook).not.toContain("runSyncPass(");
  });

  it("an applied result is a functional update over the state then (never a captured snapshot)", () => {
    expect(hook).toContain("const nextState: ShiftState = { ...kept, ...next, ...hydrated, hasInitialized: true };");
    expect(hook.indexOf("migrateSavedState(")).toBeLessThan(hook.indexOf("hydrateSavedShiftState("));
  });

  it("an applied result replaces the team's lists (qualifications, saved ranges), also with none (absent)", () => {
    // behaviour: service/driveSync/__tests__/{qualificationSync,savedRangesSync}.test.ts (their fake device applies the same way)
    expect(hook).toMatch(/const kept: ShiftState = \{ \.\.\.prev \};\s*delete kept\.qualifications;\s*delete kept\.savedRanges;\s*const nextState: ShiftState = \{ \.\.\.kept,/);
  });

  it("does not back up a Drive pull over the local pre-migration copy", () => {
    expect(hook).not.toContain("rememberSchemaBackup");
  });

  it("does not schedule another pass while team.json is a newer schema", () => {
    expect(hook).toContain('if (problems.some((p) => p.key === TEAM_KEY && (p.kind === "newer-version" || p.kind === "malformed"))) return;');
  });
});

describe("useSyncChecksums", () => {
  it("hashes nothing while a find-schedule run holds saving, and checks again later", () => {
    const effect = sums.slice(sums.indexOf("useEffect(() => {"));
    const held = effect.indexOf("if (isPersistenceHeld()) {");
    expect(held).toBeGreaterThan(0);
    expect(held).toBeLessThan(effect.indexOf("syncFileChecksums("));
    expect(sums).toContain("setHoldTick((n) => n + 1);");
    // no re-render while still held: the poll re-arms itself without setting state
    expect(sums).toMatch(/if \(isPersistenceHeld\(\)\) return poll\(\);\s*holdTimer\.current = null;\s*setHoldTick/);
  });
});

describe("useShiftManagerInitialization", () => {
  it("records how the state was loaded, and keeps (or creates) the local store id", () => {
    expect(init).toMatch(/localDataId: savedData!\.localDataId \?\? newLocalDataId\(\),[\s\S]*?setLocalLoadState\("loaded"\);/);
    expect(init).toMatch(/localDataId: newLocalDataId\(\),[\s\S]*?setLocalLoadState\("fresh"\);/);
    const catchBlock = init.slice(init.indexOf("} catch (error) {"));
    expect(catchBlock).toContain('setLocalLoadState("failed");');
    expect(catchBlock).toContain('setLocalLoadState("newer");');
    const newerBranch = catchBlock.slice(catchBlock.indexOf("instanceof NewerSavedDataError"), catchBlock.indexOf('setLocalLoadState("failed")'));
    expect(newerBranch).toContain('syncStatus: "idle"');
    expect(init.indexOf("migrateSavedState(")).toBeLessThan(init.indexOf("hydrateSavedShiftState("));
  });

  it("seeds the sync icon's saved marker only after a real load", () => {
    const loaded = init.slice(init.indexOf("Found saved data"), init.indexOf("No saved data"));
    expect(loaded).toContain("noteLocalSave(persistedPart(loaded))");
    expect(init.slice(init.indexOf("No saved data"), init.indexOf("} catch"))).not.toContain("noteLocalSave");
    const catchBlock = init.slice(init.indexOf("} catch (error) {"), init.indexOf("if (recoilState.hasInitialized)"));
    expect(catchBlock).not.toContain("noteLocalSave");
    // A hot reload clears the marker. Seed again only when this session already loaded saved data.
    expect(init).toContain('getLastLocalSave() === null && getLocalLoadState() === "loaded"');
  });
});

describe("SyncStatusIcon tooltip", () => {
  it("uses the icon's checksums, and the clock moves while the tooltip is open", () => {
    expect(icon.match(/useSyncChecksums\(\)/g)).toHaveLength(1);
    const tooltip = icon.slice(icon.indexOf("function SyncTimestamps"), icon.indexOf("const FILE_STATE_LABEL"));
    expect(tooltip).not.toContain("useSyncChecksums");
    expect(tooltip).toContain("formatRelative(now)");
    expect(tooltip).not.toContain("new Date()");
    expect(icon).toContain("onOpenChange={setOpen}");
    expect(icon).toContain("setInterval(() => setNow(new Date().toISOString()), 1000)");
  });
});
