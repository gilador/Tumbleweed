import { memo } from "react";
import { createPortal } from "react-dom";
import { useRecoilValue } from "recoil";
import { useTranslation } from "react-i18next";
import { shiftState, getActiveRosterFromState } from "../stores/shiftStore";
import tumbleweedIcon from "../../assets/tumbleweed.svg";
import { getDaySlice, getDisplayTime } from "../service/weeklyScheduleUtils";
import { getDayLabel, getTodayISO } from "../service/dayLabelUtils";

/** What one day's printed table shows. */
export interface PrintDayData {
  dayIdx: number;
  /** Weekly roster: the day's heading; null for a single-day roster. */
  label: string | null;
  postHeader: string;
  timeRanges: string[];
  rows: { id: string; name: string; cells: string[] }[];
}

/** Everything a day's table shows, as one string: equal strings, equal tables. */
export function printDaySig(day: PrintDayData): string {
  const sep = "\u0001";
  return [
    day.dayIdx,
    day.label ?? "",
    day.postHeader,
    day.timeRanges.join(sep),
    ...day.rows.map((r) => [r.id, r.name, ...r.cells].join(sep)),
  ].join("\u0002");
}

/**
 * One day's printed table. The print view is always mounted (hidden) and the whole roster changes
 * often (a weekly roster is solved day by day), so a day whose table shows the same (same `sig`) is
 * not rendered again.
 */
const PrintDay = memo(
  function PrintDay({ day }: { day: PrintDayData; sig: string }) {
    return (
      <div style={day.dayIdx > 0 ? { pageBreakBefore: "always" } : undefined}>
        {/* Day header for weekly mode */}
        {day.label !== null && (
          <h2 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "1rem 0 0.5rem" }}>
            {day.label}
          </h2>
        )}

        {/* Table */}
        <table style={{
          width: "100%",
          borderCollapse: "collapse",
          fontSize: "0.875rem",
        }}>
          <thead>
            <tr>
              <th style={{
                border: "1px solid #000",
                padding: "0.5rem",
                textAlign: "right",
                backgroundColor: "#f5f5f5",
              }}>
                {day.postHeader}
              </th>
              {day.timeRanges.map((range, i) => (
                <th
                  key={i}
                  style={{
                    border: "1px solid #000",
                    padding: "0.5rem",
                    textAlign: "center",
                    backgroundColor: "#f5f5f5",
                    whiteSpace: "nowrap",
                  }}
                >
                  <span dir="ltr">{range}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {day.rows.map((row) => (
              <tr key={row.id}>
                <td style={{
                  border: "1px solid #000",
                  padding: "0.5rem",
                  fontWeight: 600,
                  textAlign: "right",
                }}>
                  {row.name}
                </td>
                {row.cells.map((name, i) => (
                  <td
                    key={i}
                    style={{
                      border: "1px solid #000",
                      padding: "0.5rem",
                      textAlign: "center",
                    }}
                  >
                    {name}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  },
  (a, b) => a.sig === b.sig
);

function PrintViewContent() {
  const { t, i18n } = useTranslation();
  const state = useRecoilValue(shiftState);
  const activeRoster = getActiveRosterFromState(state);
  const { posts, hours, assignments, endTime, customCellDisplayNames, scheduleMode, startDate } = activeRoster;
  const { userShiftData } = state;
  const locale = i18n.language === "he" ? "he-IL" : "en-US";
  const isWeekly = scheduleMode === "7d";
  const numDays = isWeekly ? 7 : 1;

  // the first staff member with each id (as a find over the list would)
  const nameById = new Map<string, string>();
  for (const u of userShiftData || []) if (!nameById.has(u.user.id)) nameById.set(u.user.id, u.user.name);
  const resolveUserName = (postIndex: number, hourIndex: number): string => {
    const slotKey = `${postIndex}-${hourIndex}`;
    if (customCellDisplayNames?.[slotKey]) return customCellDisplayNames[slotKey];
    const userId = assignments?.[postIndex]?.[hourIndex];
    if (!userId) return "\u2014";
    return nameById.get(userId) || "\u2014";
  };

  const getTimeRange = (hourIndex: number): string => {
    const rawStart = hours?.[hourIndex]?.value || "";
    const start = isWeekly ? getDisplayTime(rawStart) : rawStart;
    const rawEnd = hourIndex + 1 < (hours?.length || 0)
      ? hours[hourIndex + 1].value
      : endTime || "";
    const end = isWeekly ? getDisplayTime(rawEnd) : rawEnd;
    return `${start}-${end}`;
  };

  if (!posts?.length || !hours?.length) return null;

  return createPortal(
    <div id="print-view" className="print-only" dir="rtl">
      <div style={{
        fontFamily: "system-ui, -apple-system, sans-serif",
        color: "#000",
        maxWidth: "100%",
        padding: "2rem",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        minHeight: "100vh",
      }}>
        {Array.from({ length: numDays }, (_, dayIdx) => {
          const slice = isWeekly
            ? getDaySlice(hours.length, dayIdx)
            : { start: 0, end: hours.length };
          const dayHourIndices = Array.from(
            { length: slice.end - slice.start },
            (__, i) => slice.start + i
          );
          const day: PrintDayData = {
            dayIdx,
            label: isWeekly ? getDayLabel(startDate || getTodayISO(), dayIdx, locale) : null,
            postHeader: t("post"),
            timeRanges: dayHourIndices.map((hIdx) => getTimeRange(hIdx)),
            rows: posts.map((post, pIdx) => ({
              id: post.id,
              name: post.value,
              cells: dayHourIndices.map((hIdx) => resolveUserName(pIdx, hIdx)),
            })),
          };
          return <PrintDay key={dayIdx} day={day} sig={printDaySig(day)} />;
        })}

        {/* Footer */}
        <div dir="ltr" style={{
          marginTop: "2rem",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "0.5rem",
          fontSize: "0.75rem",
          color: "#666",
        }}>
          <span>{t("poweredBy")}</span>
          <img
            src={tumbleweedIcon}
            alt="Tumbleweed"
            style={{ width: "20px", height: "20px" }}
          />
          <span>Tumbleweed</span>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function PrintView() {
  return <PrintViewContent />;
}
