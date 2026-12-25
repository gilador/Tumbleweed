import { useEffect } from "react";
import { useRecoilState } from "recoil";
import { shiftState, type PersistedShiftData, type ShiftState } from "../stores/shiftStore";
import { migrateSavedState, NewerSavedDataError } from "../service/stateMigrations";
import {
  loadStateFromLocalStorage,
  backupUnreadableRoster,
  LOCAL_STORAGE_KEY,
} from "../lib/localStorageUtils";
import {
  defaultPosts,
  OPERATION_START_TIME,
  OPERATION_END_TIME,
  MINIMUM_REST_TIME,
} from "../constants/shiftManagerConstants";
import { generateDynamicHours } from "../service/shiftManagerUtils";
import { hydrateSavedShiftState } from "../service/hydrateShiftState";
import { buildDefaultShiftData, fallbackAfterFailedLoad } from "../service/defaultShiftState";
import { getLocalLoadState, newLocalDataId, noteUnreadableBackup, setLocalLoadState } from "../lib/localLoadState";
import { getLastLocalSave, noteLocalSave } from "../lib/localSaveEvents";
import { markNonUserWrite } from "../lib/persistentStorage";
import { persistedPart } from "../stores/persistenceHold";
import { trackEvent } from "../lib/analytics";
import { demoLanguage, isDemo, isFramed } from "../lib/demoMode";
import { buildDemoState } from "../service/demoSeed";

export function useShiftManagerInitialization() {
  const [recoilState, setRecoilState] = useRecoilState(shiftState);

  // Effect for initial loading from localStorage AND setting default workers if needed
  useEffect(() => {
    const isMounted = { current: true };
    console.log(
      "[ShiftManager useEffect] Initial data setup. Current recoilState:",
      recoilState
    );

    const setupInitialData = async () => {
      console.log("[ShiftManager useEffect] setupInitialData: Starting.");
      // 1. Set to syncing
      if (isMounted.current) {
        setRecoilState((prev) => ({
          ...prev,
          syncStatus: "syncing",
        }));
      }

      try {
        // 2. Try loading from localStorage
        const rawSavedData = await loadStateFromLocalStorage<any>(
          LOCAL_STORAGE_KEY
        );

        if (!isMounted.current) return;

        // Generate dynamic hours based on operation parameters
        const dynamicHours = generateDynamicHours(
          OPERATION_START_TIME,
          OPERATION_END_TIME,
          defaultPosts.length,
          2, // default bootstrap creates 2 workers
          MINIMUM_REST_TIME
        );

        // Legacy shapes become version 1 here; a newer schemaVersion throws (service/stateMigrations).
        let savedData: PersistedShiftData | null = null;
        if (rawSavedData) savedData = migrateSavedState(rawSavedData);

        if (savedData && savedData.hasInitialized) {
          console.log(
            `[ShiftManager useEffect] setupInitialData: Found saved data.`,
            savedData
          );

          const hydrated = hydrateSavedShiftState(savedData, dynamicHours);

          let loaded: ShiftState | null = null;
          setRecoilState((prev) => {
            const next: ShiftState = {
              ...prev,
              ...savedData,
              ...hydrated,
              // names this device's local store for Drive sync (lib/localLoadState); kept once saved
              localDataId: savedData!.localDataId ?? newLocalDataId(),
              hasInitialized: true,
              syncStatus: "syncing",
            };
            loaded = next;
            // Writing the loaded roster back is not the user's edit (lib/persistentStorage).
            return markNonUserWrite(next);
          });
          // The sync icon's "saved locally" half reads this in-memory marker. A load is already
          // saved: seed it from the persisted part just put in place. Not on a fresh, failed, or
          // newer/unreadable load (those branches do not call this).
          if (loaded) noteLocalSave(persistedPart(loaded));
          setLocalLoadState("loaded");
        } else {
          // 3. No saved data, so set default workers and initial assignments (service/defaultShiftState)
          const fresh: ShiftState = {
            ...buildDefaultShiftData(dynamicHours),
            localDataId: newLocalDataId(),
            hasInitialized: true,
            syncStatus: "syncing",
            selectedShiftCount: null,
            optimizationSignature: null,
          };
          setRecoilState(markNonUserWrite(fresh));
          setLocalLoadState("fresh");
        }
      } catch (error) {
        if (error instanceof NewerSavedDataError) {
          if (error.reason === "malformed") setLocalLoadState("malformed");
          else setLocalLoadState("newer");
          // The setup above set "syncing". This screen is not a sync: leave the idle status.
          if (isMounted.current) {
            setRecoilState((prev) => ({ ...prev, syncStatus: "idle" }));
          }
          return;
        }
        console.error(
          "[ShiftManager useEffect] setupInitialData: Error during initial data setup:",
          error
        );
        // The fallback below is not the user's data: Drive sync stays off, and nothing is saved over
        // the unreadable record until a copy of it is kept (lib/localLoadState, stores/shiftStore).
        setLocalLoadState("failed");
        void backupUnreadableRoster()
          .catch(() => "failed" as const)
          .then((result) => noteUnreadableBackup(result));
        if (isMounted.current) {
          // Generate fallback hours for error case
          const fallbackHours = generateDynamicHours(
            OPERATION_START_TIME,
            OPERATION_END_TIME,
            defaultPosts.length,
            2, // default bootstrap creates 2 workers
            MINIMUM_REST_TIME
          );
          // The same default roster and people as a fresh install (service/defaultShiftState).
          setRecoilState((prev) => fallbackAfterFailedLoad(prev, fallbackHours));
        }
      }
    };

    if (recoilState.hasInitialized) {
      // Hot reload clears the marker while the loaded state stays. Seed again only for a real load.
      if (getLastLocalSave() === null && getLocalLoadState() === "loaded") {
        noteLocalSave(persistedPart(recoilState));
      }
    } else if (isDemo) {
      // Once per load: StrictMode runs this effect twice in development.
      if (getLocalLoadState() !== "demo") {
        setLocalLoadState("demo");
        // "idle": nothing is saved or synced here, so nothing would ever end a "syncing".
        setRecoilState(markNonUserWrite<ShiftState>({ ...buildDemoState(demoLanguage), syncStatus: "idle" }));
        trackEvent("demo-opened", { placement: isFramed ? "inline" : "full", language: demoLanguage });
      }
    } else {
      setupInitialData();
    }

    return () => {
      isMounted.current = false;
    };
  }, [
    recoilState.hasInitialized,
    setRecoilState,
  ]);

}
