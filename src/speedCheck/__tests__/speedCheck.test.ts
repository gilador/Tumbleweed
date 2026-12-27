import { requirementShortfall } from "../../service/qualifications";
import { staffShortfall } from "../../service/shiftLevels";
import { smoothness } from "../frames";
import { reportText, type SpeedReport } from "../report";
import { speedCheckWeek } from "../week";

describe("smoothness", () => {
  it("counts the pauses between frames", () => {
    // gaps: 10, 10, 60, 10, 110
    expect(smoothness([0, 10, 20, 80, 90, 200], false)).toEqual({
      seconds: 0.2,
      frames: 5,
      typicalGapMs: 10,
      longestGapMs: 110,
      gapsOver50Ms: 2,
      gapsOver100Ms: 1,
      stalledPercent: 85,
      hidden: false,
    });
  });

  it("has nothing to say without two moments", () => {
    expect(smoothness([5], false)).toBeNull();
  });
});

describe("the week", () => {
  it("is the 30-person, 8-post, 168-shift one of docs/measurements.md, and can be filled", () => {
    const week = speedCheckWeek();
    const [roster] = week.rosters;
    expect([week.userShiftData.length, roster.posts.length, roster.posts.length * roster.hours.length]).toEqual([30, 8, 168]);
    expect(staffShortfall(8, 30, roster.hours.length)).toBe(0);
    expect(requirementShortfall(roster.posts, week.userShiftData, roster.hours.length)).toBeNull();
  });
});

describe("reportText", () => {
  const empty: SpeedReport = {
    device: "המחשב של נועה",
    date: "2026-12-26T00:00:00.000Z",
    app: "3.8.2",
    build: "abc",
    userAgent: "UA",
    screen: "1x1 at 1",
    cores: null,
    memoryGb: null,
    webgpuInBrowser: false,
    schedulerOnly: false,
    modelRunsOn: null,
    loads: [],
    idle: null,
    solves: [],
    solveFrames: [],
    replies: [],
    replyFrames: [],
    together: [],
    problems: ["Loading: no memory"],
  };

  it("says not measured instead of a number, names the problem, and ends with the report itself", () => {
    const text = reportText(empty);
    expect(text).toContain("המחשב של נועה");
    for (const what of ["Model load", "Idle", "Full week, click to filled", "Reply, send to answer", "Both together"]) {
      expect(text).toContain(`${what}: not measured`);
    }
    expect(text).toContain("Problem: Loading: no memory");
    expect(JSON.parse(text.split("\n").pop()!)).toEqual(empty);
  });

  it("does not present frames of a page in the background as a result", () => {
    const text = reportText({ ...empty, idle: smoothness([0, 1000], true) });
    expect(text).toContain("Idle: not valid, the page was in the background");
  });
});
