/** Deleting a roster: at once without a live link, otherwise only after the link is stopped. */
jest.mock("react-i18next", () => require("../qualifications/__fixtures__/mount").i18nMock);
jest.mock("@/components/elements/dialog", () => ({
  ...require("../qualifications/__fixtures__/mount").dialogMock,
  DialogFooter: "div",
}));
jest.mock("../../lib/liveShareDrive", () => ({ stopLiveLink: jest.fn() }));
jest.mock("../../service/liveShare/liveLinkStore", () => ({ getLiveLink: jest.fn() }));

import { stopLiveLink } from "../../lib/liveShareDrive";
import { getLiveLink } from "../../service/liveShare/liveLinkStore";
import { DeleteRosterDialog } from "../DeleteRosterDialog";
import { locale, mount } from "../qualifications/__fixtures__/mount";
import { team } from "../qualifications/__fixtures__/team";

const he = locale("he");
const text = (key: string) => String(he[key]);
const roster = team().rosters[0];
const CONFIRM = "roster-delete-confirm";
const stop = jest.mocked(stopLiveLink);
const onDelete = jest.fn();
const onClose = jest.fn();

const open = (hasLiveLink: boolean) => {
  jest
    .mocked(getLiveLink)
    .mockReturnValue(
      hasLiveLink ? { fileId: "f1", lastPublishedAt: "", previousPublishedAt: null, publishedSignature: "" } : null
    );
  return mount(<DeleteRosterDialog roster={roster} onClose={onClose} onDelete={onDelete} />);
};
const settle = () => new Promise((done) => setTimeout(done, 0));

beforeEach(() => jest.resetAllMocks());

it("without a live link: one press deletes at once", () => {
  const ui = open(false);
  expect(ui.text()).not.toContain(text("deleteRosterLiveLinkNote"));
  ui.click(ui.get(CONFIRM));
  expect(onDelete).toHaveBeenCalledWith(roster.id);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(stop).not.toHaveBeenCalled();
});

it("with a live link: says so, and deletes only once the link is stopped", async () => {
  let stopped = () => {};
  stop.mockReturnValue(new Promise((done) => (stopped = done)));
  const ui = open(true);
  expect(ui.text()).toContain(text("deleteRosterLiveLinkNote"));
  ui.click(ui.get(CONFIRM));
  expect(stop).toHaveBeenCalledWith(roster.id);
  expect(ui.get(CONFIRM).props.disabled).toBe(true);
  expect(ui.button(text("cancel")).props.disabled).toBe(true);
  expect(onDelete).not.toHaveBeenCalled();
  stopped();
  await settle();
  expect(onDelete).toHaveBeenCalledWith(roster.id);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("when stopping fails: keeps the roster and says why; the second press deletes it anyway", async () => {
  stop.mockRejectedValue(new Error("FAILED"));
  const ui = open(true);
  ui.click(ui.get(CONFIRM));
  await settle();
  ui.render();
  expect(onDelete).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(ui.text()).toContain(text("deleteRosterLiveLinkFailed"));
  ui.click(ui.button(text("deleteRosterAnyway")));
  expect(onDelete).toHaveBeenCalledWith(roster.id);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(stop).toHaveBeenCalledTimes(1);
});
