// Shared eval-fixture for the Phase 1 planner / roster tests (own data; not from any blind set).
import type { EvalFixture } from "../plan";

export function fx(over: Partial<EvalFixture> = {}): EvalFixture {
  return {
    schema: "tw-fixture/0.1", id: "t", rosterVersion: 1, today: "2026-10-11", weekStart: "2026-10-11", horizonDays: 7, weekend: [5, 6],
    people: [{ id: "p_ada", name: "Ada" }, { id: "p_ben", name: "Ben" }, { id: "p_cal", name: "Cal" }, { id: "p_dov", name: "Dov" }],
    posts: [{ id: "q_gate", name: "gate" }, { id: "q_dock", name: "dock" }, { id: "q_tower", name: "tower" }],
    slots: [{ id: "s_am", name: "morning", start: "06:00", end: "14:00" }, { id: "s_pm", name: "evening", start: "14:00", end: "22:00" }, { id: "s_nt", name: "night", start: "22:00", end: "06:00" }],
    assignments: [
      { personId: "p_ada", postId: "q_gate", date: "2026-10-12", slotId: "s_am" },
      { personId: "p_ada", postId: "q_dock", date: "2026-10-14", slotId: "s_pm" },
      { personId: "p_ben", postId: "q_gate", date: "2026-10-12", slotId: "s_pm" },
      { personId: "p_cal", postId: "q_tower", date: "2026-10-16", slotId: "s_nt" },
      { personId: "p_dov", postId: "q_gate", date: "2026-10-16", slotId: "s_am" },
    ],
    constraints: [{ id: "c_ben_deny", personId: "p_ben", kind: "post_deny", postIds: ["q_tower", "q_dock"] }],
    staffing: [], pending: null, history: [],
    ...over,
  };
}
