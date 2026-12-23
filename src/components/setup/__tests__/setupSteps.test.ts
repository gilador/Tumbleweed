import { computeSetupSteps, setupStepState } from "../setupSteps";

const base = { postCount: 2, staffCount: 2, staffCovers: true, hasQualifications: false, qualificationsSkipped: false };
const states = (over: Partial<typeof base> = {}) => {
  const progress = computeSetupSteps({ ...base, ...over });
  return [progress.steps.map((_, i) => setupStepState(progress, i)).join(" "), progress.passedCount, progress.currentId];
};

it.each<[string, Partial<typeof base>, [string, number, string]]>([
  ["nothing yet", { postCount: 0, staffCount: 0, staffCovers: false }, ["current todo todo todo", 0, "posts"]],
  ["staff before posts counts whatever it covers", { postCount: 0, staffCovers: false }, ["current done todo todo", 1, "posts"]],
  ["no staff", { staffCount: 0, staffCovers: false }, ["done current todo todo", 1, "staff"]],
  ["too few staff for the posts", { staffCovers: false }, ["done current todo todo", 1, "staff"]],
  ["posts and staff", {}, ["done done current todo", 2, "qualifications"]],
  ["skipped", { qualificationsSkipped: true }, ["done done skipped current", 3, "assign"]],
  ["a qualification", { hasQualifications: true }, ["done done done current", 3, "assign"]],
  ["a qualification after a skip", { hasQualifications: true, qualificationsSkipped: true }, ["done done done current", 3, "assign"]],
  ["skipped, then the posts are removed", { postCount: 0, qualificationsSkipped: true }, ["current done skipped todo", 2, "posts"]],
])("%s", (_, input, expected) => {
  expect(states(input)).toEqual(expected);
});

it("only qualifications is optional", () => {
  expect(computeSetupSteps(base).steps.filter((s) => s.optional).map((s) => s.id)).toEqual(["qualifications"]);
});
