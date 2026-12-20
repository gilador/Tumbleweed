export const ROW_BASE_HEIGHT = 40;
export const ROW_MIN_HEIGHT = 36;
export const ROW_MAX_HEIGHT = 48;

/**
 * The row height (px) for a card whose rows list has `listHeight` px available and holds `rowCount` rows.
 * When rows overflow, a whole number of rows is made to fill the list exactly: one more row by
 * squeezing a little, otherwise stretching a little.
 */
export function fitRowHeight(listHeight: number, rowCount: number): number {
  if (!Number.isFinite(listHeight) || listHeight < ROW_BASE_HEIGHT || rowCount <= 0) {
    return ROW_BASE_HEIGHT;
  }
  if (rowCount * ROW_BASE_HEIGHT <= listHeight) return ROW_BASE_HEIGHT;
  const up = Math.ceil(listHeight / ROW_BASE_HEIGHT);
  const squeezed = listHeight / up;
  if (squeezed >= ROW_MIN_HEIGHT) return squeezed;
  const down = Math.floor(listHeight / ROW_BASE_HEIGHT);
  return Math.min(listHeight / down, ROW_MAX_HEIGHT);
}

export interface RowsListMeasure {
  /** The cards' room: the scroller's own height. */
  roomHeight: number;
  /** The scroller's vertical borders and paddings, together. */
  scrollerChrome: number;
  /** A card's time header. */
  headHeight: number;
  /** A card's top and bottom borders, together. */
  cardBorders: number;
}

/** The height available to a card's rows list: the room, less the scroller's and the card's chrome. */
export function rowsListHeight(m: RowsListMeasure): number {
  return m.roomHeight - m.scrollerChrome - m.headHeight - m.cardBorders;
}

/** fitRowHeight rounded DOWN to 3 decimals, so the rows together are never taller than their room. */
export function flooredRowHeight(listHeight: number, rowCount: number): number {
  return Math.floor(fitRowHeight(listHeight, rowCount) * 1000) / 1000;
}
