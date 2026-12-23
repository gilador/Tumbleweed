import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { IconPlus } from "@tabler/icons-react";
import { shiftState } from "../../stores/shiftStore";
import { useQualifications } from "../../hooks/useQualifications";
import { useManageQualificationsDialog } from "../../hooks/useManageQualificationsDialog";
import { LevelSwitch } from "./LevelSwitch";
import { NewQualificationForm } from "./NewQualificationForm";

interface RequirementsEditorProps {
  rosterId: string;
  postId: string;
  /** Closes the popover or sheet around it; called when "manage qualifications" opens its dialog. */
  onClose?: () => void;
  /** The phone size: 56px rows, 40px switch options. */
  touch?: boolean;
}

/**
 * What a post requires: its title ("דרישות: משלוחים"), one row per qualification with the three-way
 * switch, what the levels mean, "+ new qualification" and "manage qualifications".
 * Content only, title included. The container gives it a frame and a width, for example the desktop
 * popover: `w-72 rounded-md border border-border bg-popover text-popover-foreground shadow-md`, or a
 * phone sheet. The container also handles Esc, clicks outside and its own role ("dialog").
 *
 * Changes apply at once. A new qualification starts at "no". Nothing is shown for a post that is gone.
 */
export function RequirementsEditor(props: RequirementsEditorProps) {
  return <EditorContent key={`${props.rosterId}|${props.postId}`} {...props} />;
}

function EditorContent({ rosterId, postId, onClose, touch = false }: RequirementsEditorProps) {
  const { t } = useTranslation();
  const { list, nameOf, isKnown, orderRequirements, setRequirement } = useQualifications();
  const manage = useManageQualificationsDialog();
  const post = useRecoilValue(shiftState)
    .rosters.find((r) => r.id === rosterId)
    ?.posts.find((p) => p.id === postId);
  const requirements = post?.requirements ?? [];

  const [adding, setAdding] = useState(false);
  // What the post required when it opened comes first; rows do not jump while switching.
  const [first] = useState(() => orderRequirements(requirements).map((r) => r.qualificationId));
  if (!post) return null;

  const levelOf = (id: string) => requirements.find((r) => r.qualificationId === id)?.level ?? null;
  // an unknown one that arrived while open (sync) is still a rule of the post: show it too
  const candidates = [...first, ...list.map((q) => q.id), ...requirements.map((r) => r.qualificationId)];
  const ids = Array.from(new Set(candidates)).filter((id) => isKnown(id) || levelOf(id) !== null);

  const inline = touch ? "px-4" : "px-3";
  const link = `inline-flex items-center gap-1 rounded-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
    touch ? "min-h-[44px] text-sm" : "text-xs"
  }`;

  return (
    <div data-testid="requirements-editor" className="text-sm">
      <h3 className={`truncate font-semibold ${inline} ${touch ? "border-b border-border pb-3 pt-1 text-base" : "pb-1 pt-2.5"}`}>
        {t("requirementsFor", { name: post.value })}
      </h3>
      <div className={touch ? "max-h-[45vh] divide-y divide-border overflow-y-auto" : "max-h-72 overflow-y-auto"}>
        {ids.map((id) => (
          <div
            key={id}
            data-testid={`requirement-row-${id}`}
            className={`flex items-center justify-between gap-3 ${inline} ${touch ? "min-h-[56px] text-[15px]" : "h-9"}`}
          >
            {/* the phone has no tooltip and little room beside the switch: a long name takes two lines */}
            <span className={`min-w-0 ${touch ? "line-clamp-2 break-words" : "truncate"} ${isKnown(id) ? "" : "text-muted-foreground"}`}>
              {nameOf(id)}
            </span>
            <LevelSwitch
              label={nameOf(id)}
              value={levelOf(id)}
              touch={touch}
              removeOnly={!isKnown(id)}
              onChange={(level) => setRequirement(rosterId, postId, id, level)}
            />
          </div>
        ))}
        {ids.length === 0 && <p className={`${inline} py-1.5 text-muted-foreground`}>{t("qualificationsNone")}</p>}
      </div>
      <div
        className={`text-xs text-muted-foreground ${inline} ${
          touch ? "border-t border-border py-3 leading-5" : "pb-2 pt-1.5 leading-[18px]"
        }`}
      >
        <p>{t("requirementRequiredHint")}</p>
        <p>{t("requirementPreferredHint")}</p>
      </div>
      <div className={`border-t border-border ${inline} ${touch ? "py-1" : "py-2"}`}>
        {adding ? (
          <NewQualificationForm autoFocus touch={touch} onAdded={() => setAdding(false)} onCancel={() => setAdding(false)} />
        ) : (
          <div className="flex items-center justify-between gap-3">
            <button type="button" data-testid="requirement-new" onClick={() => setAdding(true)} className={link}>
              <IconPlus size={touch ? 16 : 12} aria-hidden="true" />
              {t("qualificationNew")}
            </button>
            <button
              type="button"
              data-testid="requirement-manage"
              onClick={() => {
                onClose?.();
                manage.open("requirements");
              }}
              className={link}
            >
              {t("manageQualifications")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
