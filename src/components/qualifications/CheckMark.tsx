import { IconCheck, IconMinus } from "@tabler/icons-react";

/** The box of a check row. Looks only: the row around it is the control (role="checkbox"). */
export function CheckMark({ state }: { state: boolean | "mixed" }) {
  return (
    <span
      aria-hidden="true"
      className={`grid h-4 w-4 flex-none place-items-center rounded border-[1.5px] ${
        state === false
          ? "border-border-strong bg-background"
          : "border-primary bg-primary text-primary-foreground"
      }`}
    >
      {state === true && <IconCheck size={10} stroke={3} />}
      {state === "mixed" && <IconMinus size={10} stroke={3} />}
    </span>
  );
}
