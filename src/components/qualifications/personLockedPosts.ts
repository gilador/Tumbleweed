import type { Post, User, UserShiftData } from "../../models";
import { missingRequired } from "../../service/qualifications";
import type { AvailabilityEditingInput } from "../useAvailabilityEditing";

/**
 * Per post, the qualifications that keep these people from filling it; empty when the post is open.
 * With several people a post is locked only when none of them can fill it.
 */
export function lockedPostNeeds(posts: Post[], people: User[]): string[][] {
  return posts.map((post) => {
    const missing = people.map((person) => missingRequired(person, post));
    if (missing.some((ids) => ids.length === 0)) return [];
    return Array.from(new Set(missing.flat()));
  });
}

/**
 * The availability editor's input without the locked posts, so nothing it does (a column, a day, "all
 * available", copying a day) reads or writes their rows. The availability stored for a locked post is
 * kept as it is, and is back when the person gets the qualification.
 */
export function withoutLockedPosts(
  input: AvailabilityEditingInput,
  rosterId: string,
  isLocked: boolean[]
): AvailabilityEditingInput {
  if (!isLocked.includes(true)) return input;
  const open = input.posts.map((_, i) => i).filter((i) => !isLocked[i]);
  const gridOf = (u: UserShiftData | undefined) => u?.constraintsByRoster?.[rosterId] || u?.constraints || [];

  return {
    ...input,
    posts: open.map((i) => input.posts[i]),
    userShiftData: input.userShiftData.map((u) => {
      const grid = gridOf(u);
      const rows = open.filter((i) => i < grid.length).map((i) => grid[i]);
      return { ...u, constraints: rows, constraintsByRoster: { ...u.constraintsByRoster, [rosterId]: rows } };
    }),
    onConstraintsChange: (userId, rows) => {
      const grid = [...gridOf(input.userShiftData.find((u) => u.user.id === userId))];
      rows.forEach((row, i) => {
        grid[open[i]] = row;
      });
      input.onConstraintsChange(userId, grid);
    },
  };
}
