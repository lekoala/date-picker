import { expect, test } from "bun:test";
import { dayView } from "../../src/day-view.js";
import { DEFAULT_MESSAGES } from "../../src/messages.js";

/** @param {Partial<import("../../src/day-view.js").DayContext>} [overrides] */
const context = (overrides = {}) => ({
  display: "2026-09",
  value: "",
  focused: "2026-09-01",
  today: "2026-12-11",
  range: { start: "", end: "" },
  preview: false,
  locale: "en-US",
  messages: DEFAULT_MESSAGES,
  ...overrides,
});

test("a plain day only carries its roving tab index and its name", () => {
  const view = dayView("2026-09-10", {}, context());
  expect(Object.entries(view).filter(([, value]) => value !== null)).toEqual([
    ["tabindex", "-1"],
    ["aria-label", "Thursday, September 10, 2026"],
  ]);
});

test("selection, today and focus are independent flags", () => {
  const view = dayView(
    "2026-09-10",
    {},
    context({ value: "2026-09-10", today: "2026-09-10", focused: "2026-09-10" }),
  );
  expect(view["aria-selected"]).toBe("true");
  expect(view["data-selected"]).toBe("true");
  expect(view["aria-current"]).toBe("date");
  expect(view["data-today"]).toBe("true");
  expect(view.tabindex).toBe("0");
  // Focus never selects.
  expect(dayView("2026-09-11", {}, context({ focused: "2026-09-11" }))["aria-selected"]).toBeNull();
});

test("outside-month and disabled days stay discoverable and say why", () => {
  const view = dayView("2026-10-01", { disabled: true, description: "Fully booked" }, context());
  expect(view["data-outside-month"]).toBe("true");
  expect(view["aria-disabled"]).toBe("true");
  expect(view["data-disabled"]).toBe("true");
  expect(view["aria-label"]).toBe("Thursday, October 1, 2026. Fully booked. Unavailable");
});

test("band positions and their accessible roles", () => {
  const range = { start: "2026-09-10", end: "2026-09-12" };
  const at = (date) => dayView(date, {}, context({ range }));
  expect(at("2026-09-10")["data-range-start"]).toBe("true");
  expect(at("2026-09-10")["aria-label"]).toContain(DEFAULT_MESSAGES.rangeStart);
  expect(at("2026-09-11")["data-in-range"]).toBe("true");
  expect(at("2026-09-12")["data-range-end"]).toBe("true");
  expect(at("2026-09-13")["data-in-range"]).toBeNull();
  const single = dayView("2026-09-10", {}, context({ range: { start: "2026-09-10", end: "2026-09-10" } }));
  expect([single["data-range-start"], single["data-range-end"]]).toEqual(["true", "true"]);
  expect(single["aria-label"]).toContain(DEFAULT_MESSAGES.rangeSingle);
});

test("a preview paints the band but never announces range roles", () => {
  const range = { start: "2026-09-10", end: "2026-09-12" };
  const view = dayView("2026-09-10", {}, context({ range, preview: true }));
  expect(view["data-range-start"]).toBe("true");
  expect(view["aria-label"]).toBe("Thursday, September 10, 2026");
});
