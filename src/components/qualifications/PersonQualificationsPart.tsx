import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconPlus } from "@tabler/icons-react";
import { useQualifications } from "../../hooks/useQualifications";
import { BottomSheet } from "../mobile/BottomSheet";
import { QualificationPicker } from "./QualificationPicker";
import { QualificationTag } from "./QualificationTag";
import { PersonQualificationsPopover } from "./PersonQualificationsPopover";

/** The heading of a part of the person's pane. It is as wide as the grid's post column, so both parts start at one edge. */
export const PERSON_PART_HEADING = "min-w-[6.375rem] flex-none whitespace-nowrap text-[15px] font-semibold leading-[22px]";

/**
 * "Qualifications" in the pane of the selected people: their tags, each with an x, and "+ add".
 * With several people each tag shows how many of them hold it; a click on it gives it to all of
 * them, and its x takes it from all of them.
 *
 * - `touch`: the phone's part of the person's screen: bigger, the heading above the tags (beside
 *   "+ add" when there are none), and a bottom sheet instead of the popover
 */
export function PersonQualificationsPart({ userIds, touch = false }: { userIds: string[]; touch?: boolean }) {
  const { t } = useTranslation();
  const { heldBy, isKnown, setPeople } = useQualifications();
  const [open, setOpen] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const several = userIds.length > 1;
  const held = heldBy(userIds);
  const close = () => setOpen(false);
  const Heading = touch ? "h2" : "h4";
  const touchHeading = `text-[15px] font-semibold leading-[22px] ${held.length > 0 ? "-mb-1.5 w-full" : "me-2"}`;

  return (
    <div
      data-testid="person-qualifications"
      className={`flex flex-none flex-wrap items-center ${
        touch ? "gap-x-2 gap-y-3 border-b border-border px-4 py-3" : "min-h-7 gap-1.5"
      }`}
    >
      <Heading className={touch ? touchHeading : PERSON_PART_HEADING}>{t("qualifications")}</Heading>
      {held.map(({ id, count }) => (
        <QualificationTag
          key={id}
          id={id}
          touch={touch}
          held={several ? { count, total: userIds.length } : undefined}
          // one the team's list does not know can only be removed
          onApply={several && isKnown(id) ? () => setPeople(userIds, id, true) : undefined}
          onRemove={() => {
            setPeople(userIds, id, false);
            // the x is gone with its tag
            addRef.current?.focus();
          }}
        />
      ))}
      <button
        ref={addRef}
        type="button"
        data-testid="person-qualification-add"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`inline-flex flex-none items-center rounded-control border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          touch ? "h-11 gap-2 px-3.5 text-sm" : "h-[26px] gap-1 px-3 text-xs font-medium"
        }`}
      >
        <IconPlus size={touch ? 16 : 13} aria-hidden="true" />
        {t("qualificationAdd")}
      </button>
      {open && !touch && <PersonQualificationsPopover userIds={userIds} anchorRef={addRef} onClose={close} />}
      {open && touch && (
        <BottomSheet label={t("qualifications")} onClose={close}>
          <QualificationPicker userIds={userIds} onClose={close} touch />
        </BottomSheet>
      )}
    </div>
  );
}
