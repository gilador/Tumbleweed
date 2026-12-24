/** The mode on the first render, before the config (and so the model's address) is read. */
import { renderToStaticMarkup } from "react-dom/server";
import { useFreeTextMode, type ReadingMode } from "../useFreeTextMode";

function Mode({ force }: { force?: ReadingMode }) {
  const { mode, available, status } = useFreeTextMode(force);
  return <>{`${mode} ${available} ${status.phase}`}</>;
}

it("a chosen model is not replaced by the rules while its address is unknown", () => {
  expect(renderToStaticMarkup(<Mode force="model" />)).toBe("model false idle");
});

it("the rules stay the rules", () => {
  expect(renderToStaticMarkup(<Mode />)).toBe("rules false idle");
});
