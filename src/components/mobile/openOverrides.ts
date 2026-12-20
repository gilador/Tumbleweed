// Open/closed state of the roster cards, kept as explicit overrides on top of each card's
// default (so "which card is open on first render" stays the default, and collapse/expand all
// just writes an override for every card that is showing).

export type OpenOverrides = Record<string, boolean>;

export function isCardOpen(overrides: OpenOverrides, id: string, defaultOpen: boolean): boolean {
  return id in overrides ? overrides[id] : defaultOpen;
}

export function toggleCard(overrides: OpenOverrides, id: string, defaultOpen: boolean): OpenOverrides {
  return { ...overrides, [id]: !isCardOpen(overrides, id, defaultOpen) };
}

export function setAllCards(overrides: OpenOverrides, ids: string[], open: boolean): OpenOverrides {
  const next = { ...overrides };
  for (const id of ids) next[id] = open;
  return next;
}

export function anyCardOpen(
  overrides: OpenOverrides,
  cards: { id: string; defaultOpen: boolean }[]
): boolean {
  return cards.some((c) => isCardOpen(overrides, c.id, c.defaultOpen));
}
