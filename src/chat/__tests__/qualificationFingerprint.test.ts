/**
 * A card made before a qualification edit is stale (docs/superpowers/specs/staff-qualifications design F, G3).
 */
import { fingerprint } from "../storeView";
import type { ShiftState } from "../../stores/shiftStore";
import type { PostRequirement } from "../../models";
import { teamState } from "../../service/driveSync/__fixtures__/state";

const hold = (s: ShiftState, index: number, qualificationIds: string[]): ShiftState => ({
  ...s,
  userShiftData: s.userShiftData.map((u, i) => (i === index ? { ...u, user: { ...u.user, qualificationIds } } : u)),
});
const need = (s: ShiftState, rosterIndex: number, requirements: PostRequirement[]): ShiftState => ({
  ...s,
  rosters: s.rosters.map((r, i) => (i === rosterIndex ? { ...r, posts: r.posts.map((p, j) => (j === 0 ? { ...p, requirements } : p)) } : r)),
});

describe("fingerprint and qualifications", () => {
  // Pinned from the code before qualifications were added.
  const PINNED =
    '["ra",3,null,[["ra","24h",null,"08:00","20:00",[["pa0","Grill"],["pa1","Bar"]],[["ha0","08:00"],["ha1","12:00"],["ha2","16:00"]],[["u1","u2","u3"],["u2","u3","u1"]]],["rb","24h",null,"07:00","23:00",[["pb0","Desk"]],[["hb0","07:00"],["hb1","11:00"],["hb2","15:00"],["hb3","19:00"]],[["u3","u1","u2",null]]]],[["u1","Alice","101/111",[["ra","101/111"],["rb","1111"]]],["u2","Bob","111/111",[["ra","111/111"],["rb","1110"]]],["u3","Carol","111/110",[["ra","111/110"],["rb","0111"]]]]]';

  it("is unchanged for a state without qualifications", () => {
    expect(fingerprint(teamState())).toBe(PINNED);
  });

  it("changes when a person's qualifications change", () => {
    const s = teamState();
    const driver = hold(s, 0, ["q-driver"]);
    expect(fingerprint(driver)).not.toBe(fingerprint(s));
    expect(fingerprint(hold(s, 0, ["q-bar"]))).not.toBe(fingerprint(driver));
    expect(fingerprint(hold(s, 1, ["q-driver"]))).not.toBe(fingerprint(driver));
  });

  it("changes when a post's requirements change, in any roster", () => {
    const s = teamState();
    const required = need(s, 0, [{ qualificationId: "q-driver", level: "required" }]);
    expect(fingerprint(required)).not.toBe(fingerprint(s));
    expect(fingerprint(need(s, 0, [{ qualificationId: "q-driver", level: "preferred" }]))).not.toBe(fingerprint(required));
    expect(fingerprint(need(s, 1, [{ qualificationId: "q-driver", level: "required" }]))).not.toBe(fingerprint(s));
  });

  it("ignores a fresh copy of the same data", () => {
    const s = need(hold(teamState(), 0, ["q-driver"]), 0, [{ qualificationId: "q-driver", level: "required" }]);
    expect(fingerprint(JSON.parse(JSON.stringify(s)))).toBe(fingerprint(s));
  });
});
