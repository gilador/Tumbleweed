import { cpuThreads } from "../cpuThreads";

describe("cpuThreads", () => {
  it("leaves one core for the page and caps at 4", () => {
    expect(cpuThreads(8)).toBe(4); // e.g. a Pixel (1+3+4 or 2+2+4 cores)
    expect(cpuThreads(9)).toBe(4);
    expect(cpuThreads(16)).toBe(4);
    expect(cpuThreads(4)).toBe(3);
    expect(cpuThreads(3)).toBe(2);
  });
  it("is at least 1", () => {
    expect(cpuThreads(2)).toBe(1);
    expect(cpuThreads(1)).toBe(1);
    expect(cpuThreads(0)).toBe(1);
    expect(cpuThreads(undefined)).toBe(1);
    expect(cpuThreads(NaN)).toBe(1);
  });
});
