import { expect, test } from "bun:test";
import * as fc from "fast-check";
import { compareDates, isDate } from "../../src/date.js";
import {
  displayableRange,
  linkDateRange,
  normalizeRange,
  previewRange,
  projectRange,
  rangePosition,
} from "../../src/date-range.js";

/**
 * Drive the pure machine the way the picker does: the fields hold the pair,
 * the picker the active bound, and an accepted transition writes both.
 * @param {string} [start] @param {string} [end] @param {"" | "start" | "end"} [activeEndpoint]
 */
function machine(start = "", end = "", activeEndpoint = "") {
  const state = { start, end, activeEndpoint };
  return {
    state,
    /** @param {string} date @param {(bound: "start" | "end") => boolean} [editable] */
    activate(date, editable) {
      const transition = projectRange(state, date, editable);
      if (transition.status !== "refused") {
        Object.assign(state, transition.range, { activeEndpoint: transition.activeEndpoint });
      }
      return transition;
    },
    get range() {
      return { start: state.start, end: state.end };
    },
  };
}

// A small, colliding date space exercises endpoint equality and repeated picks;
// the state machine only depends on ordering, not on calendar distance.
const propertyDay = fc.integer({ min: 1, max: 28 }).map((day) => `2026-09-${String(day).padStart(2, "0")}`);
const propertyMaybeDate = fc.oneof(fc.constant(""), propertyDay, propertyDay, propertyDay);
const propertyState = fc.record({
  start: propertyMaybeDate,
  end: propertyMaybeDate,
  activeEndpoint: fc.constantFrom("", "start", "end"),
});
const propertyEditability = fc.record({ start: fc.boolean(), end: fc.boolean() });

test("projectRange keeps random calendar transitions ordered and truthful", async () => {
  await fc.assert(
    fc.property(
      propertyState,
      propertyEditability,
      fc.array(propertyDay, { minLength: 1, maxLength: 8 }),
      (initial, editability, picks) => {
        const state = structuredClone(initial);
        const editable = (/** @type {"start" | "end"} */ bound) => editability[bound];
        for (const pick of picks) {
          const before = structuredClone(state);
          const transition = projectRange(state, pick, editable);
          expect(state).toEqual(before);
          expect(["pending", "complete", "refused"]).toContain(transition.status);
          expect(["start", "end"]).toContain(transition.endpoint);
          if (transition.status !== "refused" && editability.start && editability.end)
            expect(["start", "end"]).toContain(transition.activeEndpoint);
          expect(transition.range.start === "" || isDate(transition.range.start)).toBe(true);
          expect(transition.range.end === "" || isDate(transition.range.end)).toBe(true);

          const inverted = Boolean(
            transition.range.start &&
              transition.range.end &&
              compareDates(transition.range.end, transition.range.start) < 0,
          );
          if (transition.status !== "refused") expect(inverted).toBe(false);

          const actualChanges = [];
          if (transition.range.start !== before.start) actualChanges.push("start");
          if (transition.range.end !== before.end) actualChanges.push("end");
          expect(transition.changedEndpoints).toEqual(actualChanges);

          for (const bound of ["start", "end"]) {
            if (!editable(bound)) expect(transition.range[bound]).toBe(before[bound]);
          }
          if (transition.status === "refused") {
            expect(transition.range).toEqual({ start: before.start, end: before.end });
            expect(transition.activeEndpoint).toBe(before.activeEndpoint);
            expect(transition.changedEndpoints).toEqual([]);
            continue;
          }
          if (transition.status === "complete") {
            expect(transition.range.start).not.toBe("");
            expect(transition.range.end).not.toBe("");
            expect(compareDates(transition.range.end, transition.range.start)).toBeGreaterThanOrEqual(0);
          }
          Object.assign(state, transition.range, { activeEndpoint: transition.activeEndpoint });
        }
      },
    ),
    { numRuns: 500 },
  );
});

test("previewRange always projects the same range as the pick it previews", async () => {
  await fc.assert(
    fc.property(propertyState, propertyEditability, propertyDay, (state, editability, date) => {
      const editable = (/** @type {"start" | "end"} */ bound) => editability[bound];
      const preview = previewRange(state, date, editable);
      if (!preview) return;
      expect(preview.start).not.toBe("");
      if (preview.end) expect(compareDates(preview.end, preview.start)).toBeGreaterThanOrEqual(0);
      const transition = projectRange(state, date, editable);
      expect(transition.status).not.toBe("refused");
      expect(preview).toEqual(transition.range);
    }),
    { numRuns: 500 },
  );
});

test("complete ranges extend the corresponding editable bound", () => {
  const model = machine("2026-09-10", "2026-09-15", "end");
  expect(model.activate("2026-09-05", (bound) => bound !== "start").status).toBe("refused");
  expect(model.state.start).toBe("2026-09-10");
  expect(model.activate("2026-09-05").endpoint).toBe("start");
  expect(model.activate("2026-09-20", (bound) => bound !== "end").status).toBe("refused");
  expect(model.state.end).toBe("2026-09-15");
  expect(model.activate("2026-09-20").endpoint).toBe("end");
  expect(model.range).toEqual({ start: "2026-09-05", end: "2026-09-20" });
});

test("a second pick after the anchor extends the range forward", () => {
  const model = machine("", "", "start");
  expect(model.activate("2026-09-10", (bound) => bound === "start" || bound === "end").status).toBe(
    "pending",
  );
  expect(model.state.activeEndpoint).toBe("end");
  const result = model.activate("2026-09-15", (bound) => bound === "start" || bound === "end");
  expect(result.status).toBe("complete");
  expect(result.changedEndpoints).toEqual(["end"]);
  expect(model.range).toEqual({ start: "2026-09-10", end: "2026-09-15" });
});

test("a second pick before the anchor is sorted instead of refused", () => {
  const model = machine("", "", "start");
  model.activate("2026-09-10", (bound) => bound === "start" || bound === "end");
  const result = model.activate("2026-09-05", (bound) => bound === "start" || bound === "end");
  expect(result.status).toBe("complete");
  // Both bounds move at once, so the transition has to describe the pair.
  expect(result.changedEndpoints).toEqual(["start", "end"]);
  expect(result.range).toEqual({ start: "2026-09-05", end: "2026-09-10" });
  expect(model.range).toEqual({ start: "2026-09-05", end: "2026-09-10" });
});

test("picking the anchor twice makes a one-day range", () => {
  const model = machine("", "", "start");
  model.activate("2026-09-10");
  expect(model.activate("2026-09-10").status).toBe("complete");
  expect(model.range).toEqual({ start: "2026-09-10", end: "2026-09-10" });
});

test("a range anchored by its end is sorted from the other side too", () => {
  const model = machine("", "2026-09-15", "start");
  const result = model.activate("2026-09-20", (bound) => bound === "start" || bound === "end");
  expect(result.changedEndpoints).toEqual(["start", "end"]);
  expect(model.range).toEqual({ start: "2026-09-15", end: "2026-09-20" });
});

test("a calendar pick cannot preserve a typed inversion", () => {
  const inverted = { start: "2026-09-02", end: "2026-09-01", activeEndpoint: /** @type {const} */ ("start") };
  const refused = projectRange(inverted, "2026-09-03");
  expect(refused.status).toBe("refused");
  expect(refused.range).toEqual({ start: "2026-09-02", end: "2026-09-01" });

  const repaired = projectRange(inverted, "2026-09-01");
  expect(repaired.status).not.toBe("refused");
  expect(repaired.changedEndpoints).toEqual(["start"]);
  expect(repaired.range).toEqual({ start: "2026-09-01", end: "2026-09-01" });
});

test("a pick exactly on a complete range bound still follows the active endpoint", () => {
  const startPick = projectRange(
    { start: "2026-09-10", end: "2026-09-15", activeEndpoint: "start" },
    "2026-09-15",
  );
  expect(startPick.endpoint).toBe("start");
  expect(startPick.range).toEqual({ start: "2026-09-15", end: "2026-09-15" });

  const endPick = projectRange(
    { start: "2026-09-10", end: "2026-09-15", activeEndpoint: "end" },
    "2026-09-10",
  );
  expect(endPick.endpoint).toBe("end");
  expect(endPick.range).toEqual({ start: "2026-09-10", end: "2026-09-10" });
});

test("a start pick equal to an end anchor follows the start workflow", () => {
  const transition = projectRange({ start: "", end: "2026-09-10", activeEndpoint: "start" }, "2026-09-10");
  expect(transition.endpoint).toBe("start");
  expect(transition.activeEndpoint).toBe("end");
  expect(transition.range).toEqual({ start: "2026-09-10", end: "2026-09-10" });
});

test("a one-day complete range still extends as a complete range", () => {
  const before = projectRange(
    { start: "2026-09-10", end: "2026-09-10", activeEndpoint: "start" },
    "2026-09-05",
  );
  expect(before).toMatchObject({ status: "complete", endpoint: "start", activeEndpoint: "start" });
  expect(before.range).toEqual({ start: "2026-09-05", end: "2026-09-10" });

  const after = projectRange({ start: "2026-09-10", end: "2026-09-10", activeEndpoint: "end" }, "2026-09-15");
  expect(after).toMatchObject({ status: "complete", endpoint: "end", activeEndpoint: "end" });
  expect(after.range).toEqual({ start: "2026-09-10", end: "2026-09-15" });
});

test("changedEndpoints only names bounds whose canonical value moved", () => {
  const startPick = projectRange(
    { start: "2026-09-10", end: "2026-09-15", activeEndpoint: "start" },
    "2026-09-10",
  );
  expect(startPick.status).not.toBe("refused");
  expect(startPick.changedEndpoints).toEqual([]);

  const endPick = projectRange(
    { start: "2026-09-10", end: "2026-09-15", activeEndpoint: "end" },
    "2026-09-15",
  );
  expect(endPick.status).not.toBe("refused");
  expect(endPick.changedEndpoints).toEqual([]);
});

test("an existing pair keeps each bound's identity", () => {
  const model = machine("2026-09-10", "2026-09-15", "end");
  // Inside the pair `end` moves; it is never allowed to pass `start` by
  // silently rewriting the other field.
  expect(model.activate("2026-09-12").range).toEqual({ start: "2026-09-10", end: "2026-09-12" });
  expect(model.activate("2026-09-05").status).toBe("complete");
  expect(model.range).toEqual({ start: "2026-09-05", end: "2026-09-12" });
});

test("the sorted second pick needs both bounds editable", () => {
  const model = machine("2026-09-10", "", "end");
  expect(model.activate("2026-09-05", (bound) => bound !== "start").status).toBe("refused");
  expect(model.range).toEqual({ start: "2026-09-10", end: "" });
});

test("an uneditable next bound closes the workflow instead of targeting it", () => {
  const result = projectRange(
    { start: "", end: "", activeEndpoint: "start" },
    "2026-09-10",
    (b) => b !== "end",
  );
  expect(result).toMatchObject({ status: "pending", close: true, activeEndpoint: "start" });
});

test("projectRange describes a transition and never mutates its state", () => {
  const state = { start: "2026-09-10", end: "", activeEndpoint: /** @type {const} */ ("end") };
  const projected = projectRange(state, "2026-09-05");
  expect(projected.range).toEqual({ start: "2026-09-05", end: "2026-09-10" });
  expect(state).toEqual({ start: "2026-09-10", end: "", activeEndpoint: "end" });
  expect(() => projectRange(state, "nope")).toThrow();
  expect(() => projectRange({ start: "", end: "", activeEndpoint: "start" }, "nope")).toThrow();
});

test("previewRange projects the same rules as a pick", () => {
  const state = { start: "2026-09-10", end: "", activeEndpoint: /** @type {const} */ ("end") };
  expect(previewRange(state, "2026-09-15")).toEqual({ start: "2026-09-10", end: "2026-09-15" });
  expect(previewRange(state, "2026-09-05")).toEqual({ start: "2026-09-05", end: "2026-09-10" });
  expect(previewRange(state, "2026-09-10")).toEqual({ start: "2026-09-10", end: "2026-09-10" });
  expect(previewRange(state, "nope")).toBeNull();
});

test("previewRange stays silent without a selection in progress", () => {
  expect(previewRange({ start: "", end: "", activeEndpoint: "start" }, "2026-09-10")).toBeNull();
  expect(
    previewRange({ start: "2026-09-10", end: "2026-09-15", activeEndpoint: "end" }, "2026-09-20"),
  ).toBeNull();
});

test("displayableRange hides inverted and start-less pairs", () => {
  expect(displayableRange({ start: "", end: "" })).toEqual({ start: "", end: "" });
  expect(displayableRange({ start: "2026-09-20", end: "2026-09-15" })).toEqual({
    start: "2026-09-20",
    end: "",
  });
  expect(displayableRange({ start: "", end: "2026-09-15" })).toEqual({ start: "", end: "" });
  expect(displayableRange({ start: "2026-09-10", end: "2026-09-15" })).toEqual({
    start: "2026-09-10",
    end: "2026-09-15",
  });
});

test("linkDateRange owns the induced bounds and cleanup restores the captured bases", () => {
  class Stub extends EventTarget {
    constructor() {
      super();
      this.value = "";
      this.min = "";
      this.max = "";
    }
    async validate() {}
    setValue(next) {
      this.value = next;
      this.dispatchEvent(new Event("valuechange"));
    }
  }
  const start = new Stub();
  const end = new Stub();
  start.max = "2026-12-31";
  end.min = "2026-09-01";
  const unlink = linkDateRange(start, end);
  end.setValue("2026-10-15");
  expect(start.max).toBe("2026-10-15");
  // The base wins when it is the tighter bound.
  start.setValue("2026-08-20");
  expect(end.min).toBe("2026-09-01");
  start.setValue("2026-09-12");
  expect(end.min).toBe("2026-09-12");
  unlink();
  expect(start.max).toBe("2026-12-31");
  expect(end.min).toBe("2026-09-01");
  // Detached: values no longer drive the bounds.
  start.setValue("2026-10-01");
  expect(end.min).toBe("2026-09-01");
});

test("normalizeRange resets on null and empty values", () => {
  expect(normalizeRange(null)).toEqual({ start: "", end: "" });
  expect(normalizeRange(undefined)).toEqual({ start: "", end: "" });
  expect(normalizeRange({ start: "", end: "" })).toEqual({ start: "", end: "" });
});

test("normalizeRange keeps a valid ordered range unchanged", () => {
  expect(normalizeRange({ start: "2026-09-10", end: "2026-09-15" })).toEqual({
    start: "2026-09-10",
    end: "2026-09-15",
  });
  expect(normalizeRange({ start: "2026-09-10" })).toEqual({ start: "2026-09-10", end: "" });
});

test("normalizeRange rejects an inversion without reordering", () => {
  expect(() => normalizeRange({ start: "2026-09-20", end: "2026-09-15" })).toThrow("must be ordered");
});

test("normalizeRange rejects an end without a start", () => {
  expect(() => normalizeRange({ start: "", end: "2026-09-15" })).toThrow("without a start");
});

test("normalizeRange rejects malformed dates and shapes", () => {
  expect(() => normalizeRange({ start: "not-a-date", end: "" })).toThrow();
  expect(() => normalizeRange("2026-09-10")).toThrow();
  expect(() => normalizeRange(42)).toThrow();
});

test("rangePosition ignores an empty or absent range", () => {
  expect(rangePosition("2026-09-10", null)).toBe("");
  expect(rangePosition("2026-09-10", { start: "", end: "" })).toBe("");
  expect(rangePosition("2026-09-10", undefined)).toBe("");
});

test("rangePosition marks a start-only range as start", () => {
  const range = normalizeRange({ start: "2026-09-10" });
  expect(rangePosition("2026-09-10", range)).toBe("start");
  expect(rangePosition("2026-09-11", range)).toBe("");
});

test("rangePosition reports start, in and end inside a full range", () => {
  const range = normalizeRange({ start: "2026-09-10", end: "2026-09-15" });
  expect(rangePosition("2026-09-10", range)).toBe("start");
  expect(rangePosition("2026-09-11", range)).toBe("in");
  expect(rangePosition("2026-09-15", range)).toBe("end");
  expect(rangePosition("2026-09-09", range)).toBe("");
  expect(rangePosition("2026-09-16", range)).toBe("");
});

test("rangePosition reports a single-day range as single", () => {
  const range = normalizeRange({ start: "2026-09-10", end: "2026-09-10" });
  expect(rangePosition("2026-09-10", range)).toBe("single");
  expect(rangePosition("2026-09-11", range)).toBe("");
});
