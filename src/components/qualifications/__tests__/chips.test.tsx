/** What a person's and a post's qualifications look like: tags, "+N", chips, the marker, the switch. */
jest.mock("react-i18next", () => require("../__fixtures__/mount").i18nMock);
jest.mock("recoil", () => require("../__fixtures__/mount").recoilMock());
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn() }));

import type { ReactElement } from "react";
import { mount, setAtoms, textOf } from "../__fixtures__/mount";
import { BARTENDER, DRIVER, FIRST_AID, LEAD, team } from "../__fixtures__/team";
import { shiftState } from "../../../stores/shiftStore";
import type { PostRequirement } from "../../../models";
import { QualificationTag, QualificationTags } from "../QualificationTag";
import { RequirementChip, RequirementChips, RequirementMarker } from "../RequirementChip";
import { LevelSwitch } from "../LevelSwitch";

beforeEach(() => setAtoms((set) => set(shiftState, team())));

const tagsOf = (element: ReactElement) => {
  const ui = mount(element);
  return {
    ui,
    shown: ui.all((n) => n.props["data-testid"] === "qualification-tag").map(textOf),
    more: ui.all((n) => n.props["data-testid"] === "qualification-tags-more")[0],
  };
};

describe("QualificationTags", () => {
  it("two fit: no +N, in the list's order (not the stored one)", () => {
    const { shown, more } = tagsOf(<QualificationTags ids={[LEAD, DRIVER]} />);
    expect(shown).toEqual(["נהג", "אחראי משמרת"]);
    expect(more).toBeUndefined();
  });

  it("the first two, then +N that lists the rest", () => {
    const { shown, more } = tagsOf(<QualificationTags ids={[FIRST_AID, LEAD, BARTENDER, DRIVER]} />);
    expect(shown).toEqual(["נהג", "ברמן"]);
    expect(textOf(more)).toBe("+2");
    expect(more.props.dir).toBe("ltr");
    expect(more.props.title).toBe("אחראי משמרת, עזרה ראשונה");
  });

  it("compact: only +N, for all of them", () => {
    const { shown, more } = tagsOf(<QualificationTags compact ids={[LEAD]} />);
    expect(shown).toEqual([]);
    expect(textOf(more)).toBe("+1");
    expect(more.props.title).toBe("אחראי משמרת");
  });

  it("nothing for a person without qualifications", () => {
    expect(mount(<QualificationTags ids={undefined} />).all(() => true)).toEqual([]);
    expect(mount(<QualificationTags compact ids={[]} />).all(() => true)).toEqual([]);
  });
});

describe("QualificationTag", () => {
  it("the x names what it removes", () => {
    const onRemove = jest.fn();
    const ui = mount(<QualificationTag id={DRIVER} onRemove={onRemove} />);
    ui.click(ui.labelled("הסרת הסמכה: נהג"));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("several people: n/N, and the name is a button", () => {
    const onApply = jest.fn();
    const ui = mount(<QualificationTag id={DRIVER} held={{ count: 2, total: 3 }} onApply={onApply} />);
    ui.click(ui.button("נהג2/3"));
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("an id the list does not know", () => {
    expect(mount(<QualificationTag id="q-gone" />).text()).toBe("הסמכה לא מזוהה");
  });
});

const must: PostRequirement = { qualificationId: DRIVER, level: "required" };
const prefer: PostRequirement = { qualificationId: FIRST_AID, level: "preferred" };

describe("RequirementChip", () => {
  const iconOf = (ui: ReturnType<typeof mount>) => ui.all((n) => n.type === "svg")[0].props;

  it("required and preferred differ by icon and outline, not only by colour", () => {
    const required = mount(<RequirementChip requirement={must} />);
    const preferred = mount(<RequirementChip requirement={prefer} />);
    expect(iconOf(required).className).toContain("shield-check");
    expect(iconOf(preferred).className).toContain("star");
    expect(required.get("requirement-chip").props.className).toContain("border-solid");
    expect(preferred.get("requirement-chip").props.className).toContain("border-dashed");
    // without the word, the icon says it to a screen reader
    expect([iconOf(required)["aria-label"], iconOf(preferred)["aria-label"]]).toEqual(["חובה", "עדיף"]);
    expect(required.text()).toBe("נהג");
  });

  it("with the word", () => {
    expect(mount(<RequirementChip showLevel requirement={must} />).text()).toBe("נהג· חובה");
    const preferred = mount(<RequirementChip showLevel requirement={prefer} />);
    expect(preferred.text()).toBe("עזרה ראשונה· עדיף");
    expect(iconOf(preferred)["aria-hidden"]).toBe(true);
  });

  it("a post's chips: required first; none without requirements", () => {
    const ui = mount(<RequirementChips requirements={[prefer, must]} />);
    expect(ui.all((n) => n.props["data-testid"] === "requirement-chip").map(textOf)).toEqual(["נהג", "עזרה ראשונה"]);
    expect(mount(<RequirementChips requirements={undefined} />).all(() => true)).toEqual([]);
  });
});

describe("RequirementMarker", () => {
  it("a shield with the count; the tooltip lists them by level", () => {
    const ui = mount(<RequirementMarker requirements={[prefer, must]} />);
    const marker = ui.get("requirement-marker");
    expect(textOf(marker)).toBe("2");
    expect(marker.props.title).toBe("חובה: נהג · עדיף: עזרה ראשונה");
    expect(marker.props["aria-label"]).toBe(marker.props.title);
  });

  it("several of one level; one level only; unknown; none", () => {
    const title = (requirements: PostRequirement[]) =>
      mount(<RequirementMarker requirements={requirements} />).get("requirement-marker").props.title;
    expect(title([{ qualificationId: BARTENDER, level: "required" }, must])).toBe("חובה: נהג, ברמן");
    expect(title([prefer])).toBe("עדיף: עזרה ראשונה");
    expect(title([{ qualificationId: "q-gone", level: "required" }])).toBe("חובה: הסמכה לא מזוהה");
    expect(mount(<RequirementMarker requirements={undefined} />).all(() => true)).toEqual([]);
  });
});

describe("LevelSwitch", () => {
  const radios = (ui: ReturnType<typeof mount>) => ui.all((n) => n.type === "input");

  it("a labelled radio group: לא, עדיף, חובה", () => {
    const onChange = jest.fn();
    const ui = mount(<LevelSwitch label="נהג" value="preferred" onChange={onChange} />);
    expect(ui.labelled("נהג").props.role).toBe("radiogroup");
    expect(ui.all((n) => n.type === "label").map(textOf)).toEqual(["לא", "עדיף", "חובה"]);
    expect(radios(ui).map((r) => r.props.checked)).toEqual([false, true, false]);
    expect(new Set(radios(ui).map((r) => r.props.name)).size).toBe(1);
    ui.fire(radios(ui)[2], "onChange");
    ui.fire(radios(ui)[0], "onChange");
    expect(onChange.mock.calls).toEqual([["required"], [null]]);
  });

  it("phone: a 44px track, so each option is 40px high inside its 2px padding", () => {
    const track = mount(<LevelSwitch touch label="נהג" value={null} onChange={() => {}} />).get("level-switch");
    expect(track.props.className).toMatch(/\bp-0\.5\b.*\bh-11\b/);
  });

  it("removeOnly: only the current level and לא stay enabled", () => {
    const ui = mount(<LevelSwitch removeOnly label="נהג" value="required" onChange={() => {}} />);
    expect(radios(ui).map((r) => r.props.disabled)).toEqual([false, true, false]);
  });
});
