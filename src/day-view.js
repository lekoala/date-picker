import { addDays, isoWeekNumber, monthKey } from "./date.js";
import { rangePosition } from "./date-range.js";
import { formatLongDate } from "./intl.js";

/** An ISO week belongs to the year of its Thursday. @param {string} start Monday */
export function weekDetail(start) {
  const weekYear = Number(addDays(start, 3).slice(0, 4));
  return { start, end: addDays(start, 6), week: isoWeekNumber(start), weekYear };
}

/**
 * A week navigates even when individual dates cannot be selected.
 * @param {string[]} days Monday through Sunday
 * @param {boolean} actions
 * @param {string} min
 * @param {string} max
 * @param {string} label
 */
export function weekView(days, actions, min, max, label) {
  const start = days[0];
  if (!actions || (min && days[6] < min) || (max && start > max)) {
    return { start, number: String(isoWeekNumber(start)), name: "" };
  }
  const { week, weekYear } = weekDetail(start);
  return { start, number: String(week), name: `${label} ${week}, ${weekYear}` };
}

/**
 * Generated skeleton of a calendar, owned by `<date-calendar>` (§11.3).
 * @typedef {{heading: HTMLHeadingElement, header: HTMLElement, monthLabel: HTMLLabelElement,
 *   month: HTMLSelectElement, yearLabel: HTMLLabelElement, year: HTMLInputElement,
 *   prev: HTMLButtonElement, next: HTMLButtonElement, head: HTMLElement, body: HTMLElement}} CalendarDom
 */

/**
 * @typedef {object} DayContext
 * @property {string} display month being shown (YYYY-MM)
 * @property {string} value selected date, or ""
 * @property {string} focused roving keyboard target
 * @property {string} today
 * @property {{start: string, end: string}} range displayable `highlightedRange`
 * @property {boolean} preview the band is a proposal, not a committed range
 * @property {string} locale
 * @property {Record<string, string>} messages
 */

/** @type {Record<string, string>} */
const RANGE_LABELS = { start: "rangeStart", end: "rangeEnd", in: "rangeInRange", single: "rangeSingle" };

/** @param {boolean} on */
const flag = (on) => (on ? "true" : null);

/**
 * Everything a day cell shows, derived from its date, its resolved state and
 * the calendar state. The calendar has one projection path: every update, from
 * a full render to a focus move or a range preview, applies this view to the
 * cells. `null` removes an attribute.
 *
 * While the band is a preview, the accessible name omits range roles: a
 * proposal must not be announced as a committed range start or end.
 * @param {string} date
 * @param {{disabled?: boolean, description?: unknown}} state resolved date state
 * @param {DayContext} context
 * @returns {Record<string, string | null>}
 */
export function dayView(date, state, context) {
  const position = rangePosition(date, context.range);
  const disabled = Boolean(state.disabled);
  const today = date === context.today;
  const selected = date === context.value;
  const rangeLabel = context.preview ? "" : RANGE_LABELS[position] || "";
  const label = [
    formatLongDate(date, context.locale),
    typeof state.description === "string" ? state.description : "",
    rangeLabel ? context.messages[rangeLabel] : "",
    disabled ? context.messages.unavailable : "",
  ]
    .filter(Boolean)
    .join(". ");
  return {
    "data-outside-month": flag(monthKey(date) !== context.display),
    "data-today": flag(today),
    "aria-current": today ? "date" : null,
    "data-selected": flag(selected),
    "aria-selected": flag(selected),
    "data-range-start": flag(position === "start" || position === "single"),
    "data-range-end": flag(position === "end" || position === "single"),
    "data-in-range": flag(position === "in"),
    "data-disabled": flag(disabled),
    "aria-disabled": flag(disabled),
    tabindex: date === context.focused ? "0" : "-1",
    "aria-label": label,
  };
}
