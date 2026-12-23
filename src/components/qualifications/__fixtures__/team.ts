/** A restaurant team with qualifications, as in the mockups (synthetic names). */
import { createEmptyRoster, type PostRequirement } from "../../../models";
import { initialLoadState, type ShiftState } from "../../../stores/shiftStore";

export const DRIVER = "q-z-driver";
export const BARTENDER = "q-y-bartender";
export const LEAD = "q-x-lead";
export const FIRST_AID = "q-a-firstaid";
export const ROSTER = "r1";
export const OTHER_ROSTER = "r2";

const person = (id: string, name: string, qualificationIds?: string[]) => ({
  user: { id, name, ...(qualificationIds ? { qualificationIds } : {}) },
  constraints: [],
  totalAssignments: 0,
});

const roster = (id: string, posts: { id: string; value: string; requirements?: PostRequirement[] }[]) => ({
  ...createEmptyRoster(id, id),
  posts,
});

/** The list's order (נהג, ברמן, אחראי משמרת, עזרה ראשונה) is the reverse of the ids' order. */
export function team(): ShiftState {
  return {
    ...initialLoadState,
    hasInitialized: true,
    activeRosterId: ROSTER,
    qualifications: [
      { id: DRIVER, name: "נהג" },
      { id: BARTENDER, name: "ברמן" },
      { id: LEAD, name: "אחראי משמרת" },
      { id: FIRST_AID, name: "עזרה ראשונה" },
    ],
    userShiftData: [
      person("u1", "דנה", [LEAD, DRIVER]),
      person("u2", "בן", [BARTENDER]),
      person("u3", "אדם", [FIRST_AID, BARTENDER, DRIVER]),
      person("u4", "מאיה"),
    ],
    rosters: [
      roster(ROSTER, [
        {
          id: "p1",
          value: "משלוחים",
          requirements: [
            { qualificationId: FIRST_AID, level: "preferred" },
            { qualificationId: DRIVER, level: "required" },
          ],
        },
        { id: "p2", value: "בר", requirements: [{ qualificationId: BARTENDER, level: "required" }] },
        { id: "p3", value: "קופה" },
      ]),
      roster(OTHER_ROSTER, [{ id: "p9", value: "הסעות", requirements: [{ qualificationId: DRIVER, level: "preferred" }] }]),
    ],
  };
}
