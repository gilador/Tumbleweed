import { hasLittleMemory, isHandheld, isPhone, stopsWorkersLate, type DeviceNavigator } from "../device";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const devices: Record<string, { nav: DeviceNavigator; phone: boolean; handheld: boolean }> = {
  iPhone: { nav: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", maxTouchPoints: 5 }, phone: true, handheld: true },
  Pixel: { nav: { userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9)", userAgentData: { mobile: true } }, phone: true, handheld: true },
  "Android tablet": { nav: { userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel Tablet)", userAgentData: { mobile: false } }, phone: false, handheld: true },
  "iPad that says it is a Mac": { nav: { userAgent: MAC, maxTouchPoints: 5 }, phone: false, handheld: true },
  "Android tablet that asks for desktop sites": {
    nav: { userAgent: "Mozilla/5.0 (X11; Linux x86_64)", maxTouchPoints: 5, userAgentData: { mobile: false } },
    phone: false,
    handheld: true,
  },
  "Chromebook with a touch screen": { nav: { userAgent: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)", maxTouchPoints: 10 }, phone: false, handheld: false },
  Mac: { nav: { userAgent: MAC, maxTouchPoints: 0 }, phone: false, handheld: false },
  "Windows laptop with a touch screen": {
    nav: { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", maxTouchPoints: 10, userAgentData: { mobile: false } },
    phone: false,
    handheld: false,
  },
};

it.each(Object.entries(devices))("%s", (_name, { nav, phone, handheld }) => {
  expect({ phone: isPhone(nav), handheld: isHandheld(nav) }).toEqual({ phone, handheld });
});

it("Safari stops a worker late, Chrome does not", () => {
  expect(stopsWorkersLate({ vendor: "Apple Computer, Inc." })).toBe(true);
  expect(stopsWorkersLate({ vendor: "Google Inc." })).toBe(false);
});

it.each([
  ["a phone with 4 GB", { ...devices.Pixel.nav, deviceMemory: 4 }, true],
  ["a tablet with 2 GB", { ...devices["Android tablet"].nav, deviceMemory: 2 }, true],
  ["a phone with 8 GB", { ...devices.Pixel.nav, deviceMemory: 8 }, false],
  ["an iPhone, which does not say", devices.iPhone.nav, false],
  ["a laptop with 4 GB", { ...devices["Windows laptop with a touch screen"].nav, deviceMemory: 4 }, false],
] satisfies [string, DeviceNavigator, boolean][])("little memory: %s", (_name, nav, little) => {
  expect(hasLittleMemory(nav)).toBe(little);
});
