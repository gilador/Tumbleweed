import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconArrowLeft, IconPencil, IconTrash } from "@tabler/icons-react";
import { Button } from "@/components/elements/button";
import { DialogDescription, DialogTitle } from "@/components/elements/dialog";
import { Input } from "@/components/elements/input";
import { cn } from "@/service/utils";
import type { Qualification } from "../../models";
import { useQualifications } from "../../hooks/useQualifications";
import { QualificationNameErrorText } from "./NewQualificationForm";
import { StaffChecklist } from "./StaffChecklist";

/** What is going on in the page's header: the name is being changed, or deleting is being asked about. */
export type PageAction = "rename" | "delete";

const ICON_BUTTON =
  "inline-flex h-8 w-8 flex-none items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [@media(hover:none)]:h-11 [@media(hover:none)]:w-11";

/**
 * One qualification, in place of the list: rename, delete, and who holds it. Shown by the "manage
 * qualifications" dialog, by the pane on the main screen and by the phone's tab. They keep `action`,
 * because Esc (which they handle) leaves the action first.
 *
 * - `left`: the action just left with the keyboard; its button takes the focus back
 * - `onFinish(action, focusBack)`: the action is over
 * - `onBack`: to the list
 * - `narrow`: in the pane: no dialog around it, and everything under the name scrolls as one
 * - `tab`: in the phone's tab: no dialog around it, so the name is the screen's title and no "done" button
 */
export function QualificationPage({
  qualification,
  action,
  left,
  onStart,
  onFinish,
  onBack,
  narrow = false,
  tab = false,
}: {
  qualification: Qualification;
  action: PageAction | null;
  left: PageAction | null;
  onStart: (action: PageAction) => void;
  onFinish: (action: PageAction, focusBack: boolean) => void;
  onBack: () => void;
  narrow?: boolean;
  tab?: boolean;
}) {
  const { t } = useTranslation();
  const { usageOf, remove } = useQualifications();
  const { id, name } = qualification;
  const { people, requiredBy, preferredBy } = usageOf(id);
  const posts = requiredBy + preferredBy;
  const questionId = useId();
  const Title = narrow ? PaneTitle : tab ? TabTitle : DialogTitle;
  const iconButton = cn(ICON_BUTTON, tab && "h-11 w-11");

  // The trash stays in place while it asks, so autoFocus (which the pencil uses) would not run again.
  const trashRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (left === "delete") trashRef.current?.focus();
  }, [left]);

  const usage = {
    title: `${t("levelRequired")}: ${requiredBy} · ${t("levelPreferred")}: ${preferredBy}`,
    children: t("qualificationPosts", { posts }),
  };
  const question = action === "delete" && (
    <div
      role="group"
      aria-labelledby={questionId}
      data-testid={`qualification-delete-${id}`}
      className={cn("flex-none rounded-md bg-destructive/10 px-3 py-2.5", narrow ? "mt-2" : "-mx-3")}
    >
      <p id={questionId} className="text-[13px] leading-5">
        {t("qualificationDeleteConfirm", { name, people, posts })}
      </p>
      <div className="mt-2 flex gap-2">
        <Button autoFocus variant="outline" size="sm" onClick={() => onFinish("delete", true)}>
          {t("cancel")}
        </Button>
        <Button
          variant="destructive"
          size="sm"
          data-testid="qualification-delete-confirm"
          onClick={() => {
            remove(id);
            onBack();
          }}
        >
          {t("delete")}
        </Button>
      </div>
    </div>
  );

  const header = (
    // the dialog's is pulled up so that the row's middle is the middle of its X, which stays where it is
    <div
      className={cn(
        "flex min-h-[32px] items-start gap-1",
        narrow && "flex-none gap-0",
        tab && "min-h-[44px]",
        !narrow && !tab && "-mt-4 [@media(hover:none)]:-mt-[22px] [@media(hover:none)]:min-h-[44px]"
      )}
    >
      <button
        type="button"
        autoFocus
        data-testid="qualification-back"
        aria-label={t("qualificationsBackToList")}
        title={t("qualificationsBackToList")}
        onClick={onBack}
        className={cn(iconButton, "-ms-1.5 text-foreground [@media(hover:none)]:-ms-3", tab && "-ms-3")}
      >
        <IconArrowLeft size={narrow ? 18 : 20} aria-hidden="true" className="icon-flip" />
      </button>
      {action === "rename" ? (
        <>
          <Title className="sr-only">{name}</Title>
          <RenameField qualification={qualification} onDone={(focusBack) => onFinish("rename", focusBack)} />
        </>
      ) : (
        <>
          <Title className="flex min-w-0 self-center leading-7" title={name}>
            <bdi className="min-w-0 truncate">{name}</bdi>
          </Title>
          <button
            type="button"
            autoFocus={left === "rename"}
            aria-label={t("qualificationRename", { name })}
            title={t("qualificationRename", { name })}
            onClick={() => onStart("rename")}
            className={iconButton}
          >
            <IconPencil size={16} aria-hidden="true" />
          </button>
        </>
      )}
      <button
        ref={trashRef}
        type="button"
        aria-label={t("qualificationDelete", { name })}
        title={t("qualificationDelete", { name })}
        onClick={() => onStart("delete")}
        // the margin keeps it clear of the dialog's X
        className={cn(
          iconButton,
          "ms-auto",
          narrow && "-me-1.5",
          tab && "-me-3",
          !narrow && !tab && "me-7 [@media(hover:none)]:me-6"
        )}
      >
        <IconTrash size={16} aria-hidden="true" />
      </button>
    </div>
  );

  if (narrow) {
    return (
      <div
        data-testid={`qualification-page-${id}`}
        className="flex min-h-0 flex-1 flex-col animate-fade-in motion-reduce:animate-none"
      >
        {header}
        <div className="-mx-3 min-h-0 flex-1 overflow-y-auto px-3">
          <p className="pt-1 text-xs text-muted-foreground" {...usage} />
          {question}
          <StaffChecklist qualification={qualification} narrow />
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid={`qualification-page-${id}`}
      className={cn(
        "flex min-h-0 flex-col gap-4 animate-fade-in motion-reduce:animate-none",
        // a phone on its side: the tab scrolls before the checklist gets too short to use
        tab && "min-h-[18rem] flex-1"
      )}
    >
      <div className="flex-none">
        {header}
        {tab ? (
          <p className="text-sm text-muted-foreground" {...usage} />
        ) : (
          <DialogDescription className="mt-1.5" {...usage} />
        )}
      </div>
      {question}
      <StaffChecklist qualification={qualification} />
      {!tab && (
        <div className="flex flex-none justify-start">
          <Button variant="outline" size="sm" onClick={onBack}>
            {t("qualificationDone")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The name as a heading where there is no dialog to be the title of. */
function PaneTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("text-sm font-semibold", className)} {...props} />;
}

/** The same on the phone's tab, where the page is the screen: the size of the other tabs' titles. */
function TabTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h1 className={cn("text-lg font-bold", className)} {...props} />;
}

/** Enter saves (or says what is wrong); leaving the field saves a good name and drops a bad one. Esc: the host. */
function RenameField({
  qualification,
  onDone,
}: {
  qualification: Qualification;
  onDone: (focusBack: boolean) => void;
}) {
  const { t } = useTranslation();
  const { nameError, rename } = useQualifications();
  const [value, setValue] = useState(qualification.name);
  const [tried, setTried] = useState(false);
  const errorId = useId();
  const current = nameError(value, qualification.id);
  const error = tried || current === "tooLong" ? current : null;

  const save = () => {
    if (rename(qualification.id, value) !== null) setTried(true);
    else onDone(true);
  };

  return (
    <form
      className="min-w-0 flex-1 [@media(hover:none)]:pt-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Input
        autoFocus
        value={value}
        aria-label={t("qualificationRename", { name: qualification.name })}
        aria-invalid={error !== null}
        aria-describedby={error ? errorId : undefined}
        className="h-8"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setValue(e.target.value);
          setTried(false);
        }}
        onBlur={() => {
          rename(qualification.id, value);
          onDone(false);
        }}
      />
      {error && <QualificationNameErrorText id={errorId} error={error} className="pt-1" />}
    </form>
  );
}
