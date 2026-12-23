import { useTranslation } from "react-i18next";
import { RoundAddButton } from "../RoundAddButton";

interface AddPositionButtonProps {
  onClick: () => void;
  className?: string;
}

/**
 * The round "+" at the start of the positions list (desktop: beside the roster cards, and in the
 * week grid's corner).
 */
export function AddPositionButton({ onClick, className }: AddPositionButtonProps) {
  const { t } = useTranslation();
  return (
    <RoundAddButton
      data-testid="add-position-button"
      label={t("addPosition")}
      onClick={onClick}
      className={className}
    />
  );
}
