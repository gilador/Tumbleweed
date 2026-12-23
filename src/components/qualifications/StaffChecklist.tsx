import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { IconSearch } from "@tabler/icons-react";
import { Input } from "@/components/elements/input";
import { cn } from "@/service/utils";
import { StaffAvatar } from "../StaffAvatar";
import type { Qualification } from "../../models";
import { useQualifications } from "../../hooks/useQualifications";
import { filterStaffBySearch } from "../../service/staffSearch";
import { sortStaff } from "../../service/staffSort";
import { shiftState } from "../../stores/shiftStore";
import { CheckMark } from "./CheckMark";

/**
 * The team, ticked where they hold the qualification. A tick applies at once. `narrow`: in the pane on
 * the main screen, whose page scrolls as a whole, with the search staying at its top.
 */
export function StaffChecklist({
  qualification: { id, name },
  narrow = false,
}: {
  qualification: Qualification;
  narrow?: boolean;
}) {
  const { t } = useTranslation();
  const { setPeople } = useQualifications();
  const staff = useRecoilValue(shiftState).userShiftData ?? [];
  const [query, setQuery] = useState("");
  const holds = (u: (typeof staff)[number]) => u.user.qualificationIds?.includes(id) ?? false;
  // Who held it when the page opened comes first; rows do not jump while ticking.
  const [first] = useState(() => staff.filter(holds).map((u) => u.user.id));

  if (staff.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{t("noStaffYet")}</p>;
  }

  // By name, as a reader looks for a person (the stored order is newest first).
  const byName = sortStaff(
    staff.map((entry) => ({ id: entry.user.id, name: entry.user.name, entry })),
    () => 0,
    "name-asc"
  ).map((row) => row.entry);
  const ordered = [
    ...byName.filter((u) => first.includes(u.user.id)),
    ...byName.filter((u) => !first.includes(u.user.id)),
  ];
  const visible = filterStaffBySearch(ordered, query, (u) => u.user.name);

  return (
    <>
      <div className={cn("relative flex flex-none items-center", narrow && "sticky top-0 z-10 bg-card pb-1 pt-2")}>
        <IconSearch
          size={narrow ? 16 : 18}
          aria-hidden="true"
          className={cn("pointer-events-none absolute text-muted-foreground", narrow ? "start-2" : "start-3")}
        />
        <Input
          type="text"
          role="searchbox"
          data-testid="qualification-staff-search"
          aria-label={t("searchStaff")}
          placeholder={t("searchStaff")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          className={narrow ? "h-8 ps-8" : "ps-10 [@media(hover:none)]:h-11"}
        />
      </div>
      {visible.length === 0 ? (
        <p role="status" data-testid="qualification-staff-none" className="py-6 text-center text-sm text-muted-foreground">
          {t("searchStaffNone")}
        </p>
      ) : (
        <div role="group" aria-label={name} data-testid="qualification-staff" className={narrow ? undefined : "min-h-0 overflow-y-auto"}>
          {visible.map((u) => {
            const on = holds(u);
            return (
              <button
                key={u.user.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                data-testid={`qualification-staff-${u.user.id}`}
                onClick={() => setPeople([u.user.id], id, !on)}
                className={cn(
                  "flex min-h-[44px] w-full items-center gap-3 border-b border-border px-3 text-start text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  narrow && "min-h-[40px] gap-2 px-1"
                )}
              >
                <CheckMark state={on} />
                <StaffAvatar name={u.user.name} id={u.user.id} size="sm" />
                <bdi className="min-w-0 truncate" title={u.user.name}>
                  {u.user.name}
                </bdi>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
