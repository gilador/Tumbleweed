import { useEffect, useState } from "react";
import { useRecoilState } from "recoil";
import { revealStaffIdState } from "../stores/selectionStore";

const MARK_MS = 2000;

/**
 * Consumes `revealStaffIdState` once that person's row is on screen: `centreRow` scrolls to it and
 * says whether it could (no when the row is filtered out or the list is hidden), and the returned id
 * is the row to mark, for about two seconds. Until then the request waits.
 */
export function useStaffReveal(centreRow: (userId: string) => boolean): string | null {
  const [revealStaffId, setRevealStaffId] = useRecoilState(revealStaffIdState);
  const [markedId, setMarkedId] = useState<string | null>(null);

  // After every commit: a hidden list that is shown again changes nothing this could depend on.
  useEffect(() => {
    if (revealStaffId === null || !centreRow(revealStaffId)) return;
    setMarkedId(revealStaffId);
    setRevealStaffId(null);
  });

  useEffect(() => {
    if (markedId === null) return;
    const id = window.setTimeout(() => setMarkedId(null), MARK_MS);
    return () => window.clearTimeout(id);
  }, [markedId]);

  return markedId;
}
