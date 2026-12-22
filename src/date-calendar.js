import { CalendarModel } from "./calendar-model.js";
import {
  getDefaultControlClasses,
  normalizeControlClasses,
  resolveControlClasses,
  sameControlClasses,
  setDefaultControlClasses,
  subscribeDefaultControlClasses,
  usesDefaultControlClasses,
} from "./control-classes.js";
import {
  addDays,
  clampDate,
  clampDisplayMonth,
  compareDates,
  endOfMonth,
  getMonthWeeks,
  isDate,
  monthKey,
  stepMonthKey,
  todayISO,
} from "./date.js";
import { normalizeRange } from "./date-range.js";
import { dayView, weekDetail, weekView } from "./day-view.js";
import { formatMonthYear, monthNames, monthYearOrder, resolveLocale, weekdayNames } from "./intl.js";
import { getDefaultMessages, setDefaultMessages, subscribeDefaultMessages } from "./messages.js";
import { createSession, guard } from "./session.js";
import { normalizeDateStates } from "./source.js";
import { upgradeProperties } from "./upgrade-properties.js";

let uid = 0;

/** @param {unknown} value */
function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/** @param {string} value */
function parseFirstDay(value) {
  const parsed = Number(value);
  if (parsed === 7) return 0;
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 6 ? parsed : 1;
}

/** @param {string} month */
function yearOf(month) {
  return Number(month.slice(0, 4));
}

/** @param {Element} header @param {ReturnType<typeof weekView>} view */
function renderWeekNumber(header, { start, number, name }) {
  let button = header.querySelector("button");
  if (!name) {
    if (button || header.textContent !== number) header.textContent = number;
    return;
  }
  if (!button) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "dp-week-action";
    button.tabIndex = -1;
    button.dataset.weekStart = start;
    button.textContent = number;
    header.replaceChildren(button);
  }
  if (button.getAttribute("aria-label") !== name) button.setAttribute("aria-label", name);
}

/**
 * Public inline calendar primitive.
 *
 * State contract:
 * - display: month being rendered (YYYY-MM)
 * - focusedDate: roving keyboard target (YYYY-MM-DD)
 * - value: selected date (YYYY-MM-DD or empty)
 * - highlightedRange: presentation-only range band (never touches the other state)
 * - dateactivate: user explicitly activated one date
 */
/** @typedef {{start:string,end:string}} DateRange */
/** @typedef {Record<string, unknown> & {disabled?:boolean, description?:string}} DateState */
/** @typedef {(range:DateRange, context:{signal:AbortSignal}) => unknown | Promise<unknown>} DateLoader */
/** @typedef {DateLoader | {load:DateLoader}} DateSource */
/** @typedef {(date:string, sourceState:DateState) => DateState | null | undefined} DateStateResolver */
/** @typedef {(date:string, state:DateState) => Node | string | null | undefined} DayRenderer */
/** @typedef {(date:string) => boolean} DateDisabledPredicate */

export class DateCalendarElement extends HTMLElement {
  static observedAttributes = [
    "value",
    "display",
    "min",
    "max",
    "first-day",
    "locale",
    "fixed-weeks",
    "show-week-numbers",
    "week-actions",
    "selection",
    "month-format",
  ];

  /** @public @param {Partial<import("./control-classes.js").ControlClasses>} classes */
  static setDefaultControlClasses(classes) {
    setDefaultControlClasses(classes);
  }

  /** @public */
  static getDefaultControlClasses() {
    return getDefaultControlClasses();
  }

  /** @public @param {Partial<typeof import("./messages.js").DEFAULT_MESSAGES>} messages */
  static setDefaultMessages(messages) {
    setDefaultMessages(messages);
  }

  /** @public */
  static getDefaultMessages() {
    return getDefaultMessages();
  }

  #id = `date-calendar-${++uid}`;
  #model = new CalendarModel();
  #connected = false;
  /** Connection lifetime token. Deferred work captures it, never reads it late. */
  /** @type {AbortController | null} */
  #session = null;
  #rendering = false;
  /**
   * Stable skeleton, built once by #build() and owned by the component for
   * its whole life (§11.3): it is projected, never checked or repaired.
   * @type {import("./day-view.js").CalendarDom | null}
   */
  #dom = null;
  /** Dates of the rendered grid rows (first date, week count, week numbers). */
  #gridKey = "";
  /** @type {DateSource | null} */
  #source = null;
  #sourceStates = new Map();
  #loadedRanges = new Set();
  /** @type {AbortController | null} */
  #loadController = null;
  #loadingKey = "";
  /** @type {Promise<"loaded" | "cancelled" | "failed"> | null} */
  #loadingPromise = null;
  /** @type {DateStateResolver | null} */
  #dateState = null;
  /** @type {DayRenderer | null} */
  #renderDay = null;
  /** @type {DateDisabledPredicate | null} */
  #isDateDisabled = null;
  /** @type {DateRange} */
  #highlightedRange = { start: "", end: "" };
  /** @type {Map<string, DateState>} States of the current rendered grid. */
  #renderedStates = new Map();
  /** @type {typeof import("./messages.js").DEFAULT_MESSAGES | null} */
  #messages = null;
  /** @type {Partial<import("./control-classes.js").ControlClasses> | null} */
  #controlClasses = null;
  /** @type {(() => void) | null} */
  #stopDefaultMessages = null;
  /** @type {(() => void) | null} */
  #stopDefaultControlClasses = null;

  constructor() {
    super();
    /** Host composition hook, called synchronously after an accepted
     * `dateactivate` has finished dispatching (internal contract with the
     * picker; not public API).
     * @type {((date: string, origin: "user" | "api") => void) | null} */
    this._activationHost = null;
  }

  connectedCallback() {
    if (this.#connected) return;
    this.#session = createSession();
    upgradeProperties(this, [
      "locale",
      "min",
      "max",
      "firstDay",
      "selection",
      "monthFormat",
      "fixedWeeks",
      "showWeekNumbers",
      "weekActions",
      "controlClasses",
      "messages",
      "source",
      "dateState",
      "renderDay",
      "isDateDisabled",
      "highlightedRange",
      "value",
      "display",
    ]);
    this.#normalizeAttributes();
    this.#syncModel();
    upgradeProperties(this, ["focusedDate"]);
    this.#stopDefaultControlClasses = subscribeDefaultControlClasses(() => {
      if (usesDefaultControlClasses(this.#controlClasses)) this.render();
    });
    this.#stopDefaultMessages = subscribeDefaultMessages(() => {
      if (this.#messages === null) this.render();
    });
    this.#connected = true;
    const { signal } = this.#session;
    this.addEventListener("click", this.#onClick, { signal });
    this.addEventListener("change", this.#onChange, { signal });
    this.addEventListener("keydown", this.#onKeyDown, { signal });
    this.addEventListener("focusin", this.#onFocusIn, { signal });
    this.render();
  }

  disconnectedCallback() {
    this.#stopDefaultControlClasses?.();
    this.#stopDefaultControlClasses = null;
    this.#stopDefaultMessages?.();
    this.#stopDefaultMessages = null;
    this.#connected = false;
    this.#loadController?.abort();
    this.#loadController = null;
    this.#loadingKey = "";
    this.#loadingPromise = null;
    this.removeAttribute("data-loading");
    this.#session?.abort();
    this.#session = null;
  }

  /** Establish canonical connect-time constraints. */
  #normalizeAttributes() {
    const value = this.getAttribute("value");
    if (value && !isDate(value)) this.removeAttribute("value");
    for (const name of ["min", "max"]) {
      const raw = this.getAttribute(name);
      if (raw && !isDate(raw)) this.removeAttribute(name);
    }
  }

  /** @param {string} name @param {string|null} _oldValue @param {string|null} newValue */
  attributeChangedCallback(name, _oldValue, newValue) {
    if (this.#rendering) return;
    // Attributes are prepared offline and normalized at connect: no reflection,
    // model sync or render runs on a detached element.
    if (!this.#connected) return;
    if (name === "value" && newValue && !isDate(newValue)) {
      this.#reflect("value", this.#model.value);
      return;
    }
    if ((name === "min" || name === "max") && newValue && !isDate(newValue)) {
      this.#reflect(name, "");
      if (this.#connected) {
        this.#syncModel();
        this.render();
      }
      return;
    }
    if (name === "display" && newValue) {
      try {
        if (monthKey(newValue) !== newValue) throw new TypeError("Non-canonical month");
      } catch {
        this.#reflect("display", this.#model.display);
        return;
      }
    }
    this.#syncModel();
    this.render();
  }

  /** Run a focus microtask only in the connection that scheduled it. @param {() => void} callback */
  #queueFocus(callback) {
    const session = this.#session;
    if (!session) return;
    queueMicrotask(guard(session.signal, callback));
  }

  /** @public */
  get locale() {
    return resolveLocale(this.getAttribute("locale") || "");
  }

  set locale(value) {
    if (value) this.setAttribute("locale", value);
    else this.removeAttribute("locale");
  }

  /** @public */
  get value() {
    return this.#model.value;
  }

  set value(value) {
    const next = value || "";
    if (next && !isDate(next)) throw new TypeError(`Invalid calendar value: ${next}`);
    if (next === this.#model.value) {
      this.#reflect("value", next);
      return;
    }
    this.#model.setValue(next);
    this.#reflect("value", next);
    // The month and the resolved day states do not depend on the value.
    if (this.#connected) this.#paint();
  }

  /** @public */
  get display() {
    return this.#model.display;
  }

  set display(value) {
    this.#setDisplay(value, { emit: false });
  }

  /** @public */
  get focusedDate() {
    return this.#model.focused;
  }

  set focusedDate(value) {
    const next = value || "";
    if (next === this.#model.focused) return;
    this.focusDate(next, { moveFocus: false });
  }

  /** @public */
  get min() {
    const value = this.getAttribute("min") || "";
    return isDate(value) ? value : "";
  }

  set min(value) {
    if (value) this.setAttribute("min", value);
    else this.removeAttribute("min");
  }

  /** @public */
  get max() {
    const value = this.getAttribute("max") || "";
    return isDate(value) ? value : "";
  }

  set max(value) {
    if (value) this.setAttribute("max", value);
    else this.removeAttribute("max");
  }

  /** @public */
  get firstDay() {
    return parseFirstDay(this.getAttribute("first-day") || "1");
  }

  set firstDay(value) {
    this.setAttribute("first-day", String(value));
  }

  /** @public */
  get selection() {
    return this.getAttribute("selection") === "none" ? "none" : "single";
  }

  set selection(value) {
    this.setAttribute("selection", value === "none" ? "none" : "single");
  }

  /** @public Visible month-name style in the month select (`long` | `short`); anything else falls back to `long`. The accessible grid heading always keeps the long month/year form. */
  get monthFormat() {
    return this.getAttribute("month-format") === "short" ? "short" : "long";
  }

  set monthFormat(value) {
    if (value === "short") this.setAttribute("month-format", "short");
    else this.removeAttribute("month-format");
  }

  /** @public */
  get highlightedRange() {
    return { ...this.#highlightedRange };
  }

  set highlightedRange(value) {
    this.#highlightedRange = normalizeRange(value);
    // Presentation over the same grid: a band never rebuilds it, so a live
    // preview keeps the renderDay() nodes and the roving focus.
    if (this.#connected) this.#paint();
  }

  /** @public */
  get fixedWeeks() {
    return this.hasAttribute("fixed-weeks");
  }

  set fixedWeeks(value) {
    this.toggleAttribute("fixed-weeks", Boolean(value));
  }

  /** @public */
  get showWeekNumbers() {
    return this.hasAttribute("show-week-numbers");
  }

  set showWeekNumbers(value) {
    this.toggleAttribute("show-week-numbers", Boolean(value));
  }

  /** @public */
  get weekActions() {
    return this.hasAttribute("week-actions");
  }

  set weekActions(value) {
    this.toggleAttribute("week-actions", Boolean(value));
  }

  /**
   * Author classes for header controls; omitted roles follow current global defaults.
   * @public
   * @returns {import("./control-classes.js").ControlClasses}
   */
  get controlClasses() {
    return resolveControlClasses(this.#controlClasses);
  }

  /** @param {Partial<import("./control-classes.js").ControlClasses> | null} value */
  set controlClasses(value) {
    const previous = this.controlClasses;
    this.#controlClasses = normalizeControlClasses(value);
    if (sameControlClasses(previous, this.controlClasses)) return;
    if (this.#connected) this.render();
  }

  /** @public @returns {typeof import("./messages.js").DEFAULT_MESSAGES} */
  get messages() {
    return this.#messages ?? getDefaultMessages();
  }

  /** @param {Partial<typeof import("./messages.js").DEFAULT_MESSAGES> | null} value */
  set messages(value) {
    this.#messages = value == null ? null : { ...getDefaultMessages(), ...value };
    if (this.#connected) this.render();
  }

  /** @public @returns {DateSource | null} */
  get source() {
    return this.#source;
  }

  set source(value) {
    const next = value || null;
    // Assigning the same loader is not a refresh: known availability must not
    // be forgotten because an unrelated option was reapplied. refreshSource()
    // remains the explicit invalidation path.
    if (next === this.#source) return;
    this.#source = next;
    this.refreshSource();
  }

  /** @public @returns {DateStateResolver | null} */
  get dateState() {
    return this.#dateState;
  }

  set dateState(value) {
    this.#dateState = typeof value === "function" ? value : null;
    if (this.#connected) this.render();
  }

  /** @public @returns {DayRenderer | null} */
  get renderDay() {
    return this.#renderDay;
  }

  set renderDay(value) {
    this.#renderDay = typeof value === "function" ? value : null;
    if (this.#connected) this.render();
  }

  /** @public @returns {DateDisabledPredicate | null} */
  get isDateDisabled() {
    return this.#isDateDisabled;
  }

  set isDateDisabled(value) {
    this.#isDateDisabled = typeof value === "function" ? value : null;
    if (this.#connected) this.render();
  }

  #syncModel() {
    const firstDay = this.firstDay;
    this.#model.firstDay = firstDay;
    const attrValue = this.getAttribute("value") || "";
    if (!attrValue || isDate(attrValue)) this.#model.value = attrValue;
    const attrDisplay = this.getAttribute("display") || "";
    if (attrDisplay) {
      try {
        this.#model.setDisplay(clampDisplayMonth(attrDisplay, firstDay));
      } catch {
        // Invalid author markup falls back to the current model display.
      }
    } else if (this.#model.value) {
      this.#model.focused = this.#model.value;
    }
    // Bounds and calendar edges can move the roving target to another month.
    // Keep an explicit display in sync with the month the model can show.
    this.#model.setFocused(this.#clamp(this.#model.focused));
    if (this.hasAttribute("display")) this.#reflect("display", this.#model.display);
  }

  /** @param {string} name @param {string} value */
  #reflect(name, value) {
    this.#rendering = true;
    if (value) {
      if (this.getAttribute(name) !== value) this.setAttribute(name, value);
    } else if (this.hasAttribute(name)) {
      this.removeAttribute(name);
    }
    this.#rendering = false;
  }

  /** @param {string} value */
  #clamp(value) {
    const bounded = clampDate(value, this.min, this.max);
    const month = monthKey(bounded);
    const safeMonth = clampDisplayMonth(month, this.firstDay);
    if (safeMonth === month) return bounded;
    // The renderable window excludes this month (a calendar edge): keep the
    // day-of-month where the target month has it, else fall back to its last
    // day, so the focused date always exists in the rendered grid.
    const day = Number(bounded.slice(8, 10)) || 1;
    const candidate = addDays(`${safeMonth}-01`, day - 1);
    const last = endOfMonth(safeMonth);
    return compareDates(candidate, last) > 0 ? last : candidate;
  }

  #weeks(display = this.display) {
    return getMonthWeeks(clampDisplayMonth(display, this.firstDay), {
      firstDay: this.firstDay,
      fixedWeeks: this.fixedWeeks,
    });
  }

  /** @param {string} [display] */
  #range(display = this.display) {
    const weeks = this.#weeks(display);
    const first = weeks[0];
    const last = weeks[weeks.length - 1];
    if (!first || !last) throw new Error("Calendar month produced no weeks");
    return { start: first[0], end: last[6] };
  }

  /** @public @param {string} date @returns {DateState & {disabled: boolean}} */
  getDateState(date) {
    return this.#resolveDateState(date, this.min, this.max);
  }

  /**
   * The one constraint resolution path, with bounds supplied by the caller so
   * a full-grid render parses `min`/`max` once instead of once per cell.
   * @param {string} date @param {string} min @param {string} max
   * @returns {DateState & {disabled: boolean}}
   */
  #resolveDateState(date, min, max) {
    const fromSource = this.#sourceStates.get(date) || {};
    const local = this.#dateState?.(date, { ...fromSource }) || {};
    const state = { ...fromSource, ...local };
    const outsideBounds = (min && compareDates(date, min) < 0) || (max && compareDates(date, max) > 0);
    const explicitlyEnabled = state.enabled === true;
    // min/max > resolved state.disabled > isDateDisabled(), unless resolved
    // state.enabled === true lifts only isDateDisabled().
    const disabledByRule = explicitlyEnabled ? false : Boolean(this.#isDateDisabled?.(date));
    const disabled = Boolean(outsideBounds) || Boolean(state.disabled) || disabledByRule;
    return { ...state, disabled };
  }

  /** @public */
  async refreshSource() {
    this.#loadController?.abort();
    this.#loadController = null;
    this.#loadingKey = "";
    this.#loadingPromise = null;
    this.#loadedRanges.clear();
    this.#sourceStates.clear();
    if (this.#connected) {
      this.render();
      await this.#loadDisplay(this.display);
    }
  }

  /** @public Ensure source state exists for the month containing a typed/selected date.
   * @param {string} date @returns {Promise<boolean>} */
  async ensureDate(date) {
    if (!isDate(date) || !this.#source) return true;
    // A load started while detached is tied to no session: fail closed.
    if (!this.#connected) return false;
    return (await this.#loadDisplay(monthKey(date))) === "loaded";
  }

  /** @param {string} display @returns {Promise<"loaded" | "cancelled" | "failed">} */
  async #loadDisplay(display) {
    if (!this.#source) return "loaded";
    const range = this.#range(display);
    const key = `${range.start}/${range.end}`;
    if (this.#loadedRanges.has(key)) return "loaded";
    if (key === this.#loadingKey && this.#loadingPromise) return this.#loadingPromise;
    this.#loadController?.abort();
    const controller = new AbortController();
    this.#loadController = controller;
    this.#loadingKey = key;
    const source = this.#source;
    const promise = (async () => {
      this.toggleAttribute("data-loading", true);
      this.dispatchEvent(new CustomEvent("dateloadstart", { detail: range, bubbles: true }));
      try {
        const loader = typeof source === "function" ? source : source?.load?.bind(source);
        if (!loader) throw new TypeError("Date source must be a function or expose load(range, { signal })");
        const payload = await loader(range, { signal: controller.signal });
        if (controller.signal.aborted) return "cancelled";
        // A resolved-but-malformed payload fails closed, like a failed load:
        // it must never silently authorize dates nobody confirmed.
        if (payload != null && typeof payload !== "object")
          throw new TypeError("Date source payload must be an object or an array");
        if (payload && typeof payload === "object" && "dates" in payload) {
          const dates = /** @type {{dates: unknown}} */ (payload).dates;
          if (dates != null && typeof dates !== "object")
            throw new TypeError("Date source payload must be an object or an array");
        }
        for (const [date, state] of normalizeDateStates(payload)) this.#sourceStates.set(date, state);
        this.#loadedRanges.add(key);
        this.dispatchEvent(new CustomEvent("dateloadend", { detail: range, bubbles: true }));
        // A prefetched month may now be visible. Only refresh the grid so
        // the year being typed in the header keeps its text.
        if (this.#dom && this.#connected && this.display === display) {
          this.#renderGrid(this.#dom);
          this.#paint();
        }
        return "loaded";
      } catch (error) {
        if (controller.signal.aborted) return "cancelled";
        this.dispatchEvent(new CustomEvent("dateloaderror", { detail: { ...range, error }, bubbles: true }));
        return "failed";
      } finally {
        // All cleanup belongs to the controller that started this load: a
        // stale operation must never clear the key or promise of a newer load
        // for the same month (a reconnect can start one immediately).
        if (this.#loadController === controller) {
          this.#loadController = null;
          this.#loadingKey = "";
          this.#loadingPromise = null;
          this.removeAttribute("data-loading");
        }
      }
    })();
    this.#loadingPromise = promise;
    return promise;
  }

  /** @param {string} display @param {{emit?:boolean}} [options] */
  #setDisplay(display, options = {}) {
    const previous = this.#model.display;
    this.#model.setDisplay(clampDisplayMonth(display, this.firstDay));
    this.#model.setFocused(this.#clamp(this.#model.focused));
    this.#reflect("display", this.#model.display);
    if (this.#connected) this.render();
    if (options.emit !== false && previous !== this.#model.display) this.#emitDisplayChange();
    return this.#model.display;
  }

  #emitDisplayChange() {
    const range = this.#range();
    this.dispatchEvent(
      new CustomEvent("displaychange", {
        detail: { display: this.display, ...range },
        bubbles: true,
      }),
    );
  }

  /** @public */
  previousMonth() {
    if (!this.#canStepMonth(-1)) return this.display;
    return this.#setDisplay(stepMonthKey(this.display, -1) ?? this.display);
  }

  /** @public */
  nextMonth() {
    if (!this.#canStepMonth(1)) return this.display;
    return this.#setDisplay(stepMonthKey(this.display, 1) ?? this.display);
  }

  /** Whether stepping `amount` months from `display` reaches a month inside
   * `min`/`max`. One rule for the action and for the button's
   * `aria-disabled`, so an inert button never moves the keyboard target.
   * @param {number} amount */
  #canStepMonth(amount) {
    const target = stepMonthKey(this.display, amount);
    // A month the display would clamp back (a Monday-first December 9999
    // cannot be rendered) is not a step either.
    if (target === null || clampDisplayMonth(target, this.firstDay) === this.display) return false;
    if (amount < 0) return !this.min || target >= monthKey(this.min);
    return !this.max || target <= monthKey(this.max);
  }

  /** @public @param {string} date @param {{moveFocus?:boolean}} [options] */
  focusDate(date, options = {}) {
    if (!isDate(date)) throw new TypeError(`Invalid date: ${date}`);
    const next = this.#clamp(date);
    const previousDisplay = this.display;
    const previousFocused = this.#model.focused;
    const moveFocus = options.moveFocus !== false;
    this.#model.setFocused(next);
    this.#reflect("display", this.#model.display);
    if (previousDisplay !== this.display) {
      if (this.#connected) this.render();
      this.#emitDisplayChange();
    } else if (this.#connected && previousFocused !== this.#model.focused) {
      // Same month: no full render, the roving tab stop moves with the paint.
      this.#paint();
      if (moveFocus) this.focusGrid();
    }
    if (moveFocus) this.#queueFocus(() => this.focusGrid());
  }

  /** @public */
  focusGrid() {
    const target = this.querySelector(`.dp-day[data-date="${CSS.escape(this.focusedDate)}"]`);
    if (target instanceof HTMLElement) target.focus();
  }

  /**
   * Project a host-owned value onto the calendar (internal contract with the
   * picker composition). This is a projection of the host's authority, not a
   * calendar selection: it emits nothing.
   * @internal
   * @param {string} value
   */
  _syncHostValue(value) {
    const next = value || "";
    if (next === this.#model.value) return;
    this.#model.setValue(next);
    this.#reflect("value", next);
    // The month and the resolved day states do not depend on the value.
    if (this.#connected) this.#paint();
  }

  /**
   * Whether `date` can be activated now, from the data already loaded
   * (§11.1). Known constraints decide first; a date they allow is `unknown`
   * while its month has not been loaded from the source.
   * @internal
   * @param {string} date @returns {"enabled" | "disabled" | "unknown"}
   */
  _availability(date) {
    if (this.getDateState(date).disabled) return "disabled";
    if (this.#source && !this.#isLoaded(date)) return "unknown";
    return "enabled";
  }

  /** Whether a completed load covered `date`. @param {string} date */
  #isLoaded(date) {
    for (const key of this.#loadedRanges) {
      const [start, end] = key.split("/");
      if (compareDates(date, start) >= 0 && compareDates(date, end) <= 0) return true;
    }
    return false;
  }

  /**
   * Run one explicit activation: availability check, then the cancelable
   * `dateactivate` request, then selection. Click, keyboard and any other
   * input device share this single path, so an application that cancels
   * `dateactivate` cannot be bypassed by a new interaction.
   *
   * Synchronous (§11.1): a date whose month is not loaded yet is not
   * activated and emits nothing; `await ensureDate(date)` first.
   * @public
   * @param {string} date @returns {boolean}
   */
  activateDate(date) {
    return this.#activate(date, "api");
  }

  /** @param {string} date @param {"user" | "api"} origin @returns {boolean} */
  #activate(date, origin) {
    if (!this.#connected || !isDate(date)) return false;
    const availability = this._availability(date);
    if (availability === "unknown") {
      // Nothing is activated or replayed. A user pick asks for the month
      // again, so a click after a failed load is how the user retries; an
      // in-flight load of the same month is reused, not restarted.
      if (origin === "user") void this.#loadDisplay(monthKey(date));
      return false;
    }
    const state = this.getDateState(date);
    if (availability === "disabled") {
      this.dispatchEvent(new CustomEvent("dateinvalid", { detail: { date, state }, bubbles: true }));
      return false;
    }
    const session = this.#session;
    const accepted = this.dispatchEvent(
      new CustomEvent("dateactivate", { detail: { date, state }, bubbles: true, cancelable: true }),
    );
    // A request listener may cancel; writing state from it is unsupported and
    // not detected (§11.2). A listener that disconnected the calendar, even
    // if it reconnected it, ended this session: the activation stops here.
    if (!accepted || !session || session.signal.aborted || this.#session !== session) return false;
    if (this.selection === "single") {
      this.#model.setValue(date);
      this.#reflect("value", date);
      // Projection before notification: paint first, then dispatch, so a
      // listener assigning a newer value renders last.
      if (monthKey(date) === this.display) this.#paint();
      else this.render();
      this.dispatchEvent(new CustomEvent("datechange", { detail: { value: date }, bubbles: true }));
      this.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (monthKey(date) !== this.display) {
      // selection="none": keep activation observable without touching value.
      this.render();
    }
    this._activationHost?.(date, origin);
    return true;
  }

  /** @param {MouseEvent} event */
  #onClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target instanceof HTMLButtonElement && target.dataset.weekStart) {
      const detail = weekDetail(target.dataset.weekStart);
      this.dispatchEvent(new CustomEvent("weekactivate", { detail, bubbles: true }));
      return;
    }
    const nav = target.closest("[data-calendar-action]");
    if (nav instanceof HTMLButtonElement) {
      const action = nav.dataset.calendarAction;
      if (action === "previous") this.previousMonth();
      if (action === "next") this.nextMonth();
      return;
    }
    const cell = target.closest(".dp-day[data-date]");
    if (!(cell instanceof HTMLTableCellElement)) return;
    const date = cell.dataset.date || "";
    if (!isDate(date)) return;
    // One focus transition, shared with keyboard navigation: focusDate()
    // renders on a month change, moves the roving tab stop in-month, and
    // emits displaychange. Cancelling the activation below does not cancel
    // this navigation — the render already reflects the model.
    this.focusDate(date, { moveFocus: false });
    this.#activate(date, "user");
  }

  /** @param {Event} event */
  #onChange(event) {
    const target = event.target;
    if (target instanceof HTMLSelectElement && target.matches(".dp-month-select")) {
      this.#setDisplay(`${this.display.slice(0, 4)}-${target.value}`);
      return;
    }
    if (target instanceof HTMLInputElement && target.matches(".dp-year-input")) {
      const year = Number(target.value);
      // 9999-12 overflows into 10000, but #setDisplay() clamps it to 9999-11.
      if (!Number.isInteger(year) || year < 1 || year > 9999) {
        if (this.#connected) this.render(false);
        return;
      }
      this.#setDisplay(`${String(year).padStart(4, "0")}-${this.display.slice(5, 7)}`);
    }
  }

  /**
   * Real DOM focus is the single source of truth for `datefocus`: the model is
   * synced here and the event is announced from here, so the temporary focus
   * arithmetic in `#onKeyDown` cannot emit phantom events, and setting
   * `focusedDate` without moving focus stays silent.
   * @param {FocusEvent} event
   */
  #onFocusIn(event) {
    const target = event.target;
    if (!(target instanceof HTMLTableCellElement) || !target.matches(".dp-day[data-date]")) return;
    const date = target.dataset.date || "";
    if (!isDate(date)) return;
    this.#model.focused = date;
    // A pointer focuses the cell directly; keep exactly one tab stop on it.
    this.#paint();
    this.dispatchEvent(
      new CustomEvent("datefocus", { detail: { date, state: this.getDateState(date) }, bubbles: true }),
    );
  }

  /** @param {KeyboardEvent} event */
  #onKeyDown(event) {
    const target = event.target;
    if (target instanceof HTMLButtonElement && target.dataset.weekStart) {
      if (event.key === "Escape" || event.key === "F2") {
        event.preventDefault();
        this.focusGrid();
      }
      return;
    }
    if (!(target instanceof HTMLTableCellElement) || !target.matches(".dp-day[data-date]")) return;
    if (event.key === "F2") {
      const button = target.parentElement?.querySelector(".dp-week-action");
      if (button instanceof HTMLButtonElement) {
        event.preventDefault();
        button.focus();
      }
      return;
    }
    const date = target.dataset.date || this.focusedDate;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      this.#activate(date, "user");
      return;
    }
    // Movement primitives live in CalendarModel; the DOM only syncs render/focus.
    const anchorFocused = this.#model.focused;
    const anchorDisplay = this.#model.display;
    this.#model.firstDay = this.firstDay;
    let recognized = true;
    let next = "";
    try {
      this.#model.setFocused(date, { follow: false });
      if (event.key === "ArrowLeft") this.#model.moveFocusDays(-1);
      else if (event.key === "ArrowRight") this.#model.moveFocusDays(1);
      else if (event.key === "ArrowUp") this.#model.moveFocusDays(-7);
      else if (event.key === "ArrowDown") this.#model.moveFocusDays(7);
      else if (event.key === "Home") this.#model.focusWeekStart();
      else if (event.key === "End") this.#model.focusWeekEnd();
      else if (event.key === "PageUp")
        event.shiftKey ? this.#model.moveFocusYears(-1) : this.#model.moveFocusMonths(-1);
      else if (event.key === "PageDown")
        event.shiftKey ? this.#model.moveFocusYears(1) : this.#model.moveFocusMonths(1);
      else recognized = false;
      next = this.#model.focused;
    } catch {
      // At a canonical edge (0001-01-01 / 9999-12-31) the move target does not
      // exist: stay put instead of throwing past preventDefault().
      next = date;
    }
    // Restore the pre-navigation state; focusDate() decides follow/render.
    this.#model.focused = anchorFocused;
    this.#model.display = anchorDisplay;
    if (!recognized) return;
    event.preventDefault();
    if (next) this.focusDate(this.#clamp(next));
  }

  /**
   * Full projection: re-resolve every visible day's state (`dateState`,
   * `isDateDisabled`, source), call `renderDay`, then paint. Lighter updates
   * (value, focus, band) only paint, reusing the resolved states.
   * @public @param {boolean} [load]
   */
  render(load = true) {
    if (!this.#connected) return;
    const dom = this.#dom || this.#build();
    this.#renderHeader(dom);
    this.#renderGrid(dom);
    this.#paint();
    dom.heading.textContent = formatMonthYear(`${this.display}-15`, this.locale);
    if (load) void this.#loadDisplay(this.display);
  }

  /** Build the stable skeleton, once. */
  #build() {
    const id = this.#id;
    const heading = document.createElement("h2");
    heading.id = `${id}-heading`;
    heading.className = "dp-calendar-heading dp-visually-hidden";
    heading.setAttribute("aria-live", "polite");
    const root = document.createElement("div");
    root.className = "dp-calendar-render";
    const options = Array.from(
      { length: 12 },
      (_, index) => `<option value="${String(index + 1).padStart(2, "0")}"></option>`,
    ).join("");
    root.innerHTML = `<div class="dp-calendar-shell"><div class="dp-calendar-header"><label class="dp-visually-hidden" for="${id}-month"></label><select id="${id}-month">${options}</select><label class="dp-visually-hidden" for="${id}-year"></label><input id="${id}-year" type="number" inputmode="numeric"><button type="button" data-calendar-action="previous"><svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m4 10 4-4 4 4"/></svg></button><button type="button" data-calendar-action="next"><svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg></button></div><table id="${id}-grid" class="dp-grid" role="grid" aria-labelledby="${id}-heading"><thead></thead><tbody></tbody></table></div>`;
    this.replaceChildren(heading, root);
    const [monthLabel, yearLabel] = root.querySelectorAll("label");
    const [prev, next] = root.querySelectorAll("button");
    this.#dom = {
      heading,
      header: /** @type {HTMLElement} */ (root.querySelector(".dp-calendar-header")),
      monthLabel,
      month: /** @type {HTMLSelectElement} */ (root.querySelector("select")),
      yearLabel,
      year: /** @type {HTMLInputElement} */ (root.querySelector("input")),
      prev,
      next,
      head: /** @type {HTMLElement} */ (root.querySelector("thead")),
      body: /** @type {HTMLElement} */ (root.querySelector("tbody")),
    };
    return this.#dom;
  }

  /** @param {import("./day-view.js").CalendarDom} dom */
  #renderHeader(dom) {
    const locale = this.locale;
    const messages = this.messages;
    const display = this.display;
    const year = yearOf(display);
    const minMonth = this.min ? monthKey(this.min) : "";
    const maxMonth = this.max ? monthKey(this.max) : "";
    // Visible month/year controls follow the locale order (Intl-derived, never
    // direction-derived); the flexible header track stays under the month
    // select via `data-year-first`.
    const yearFirst = monthYearOrder(locale)[0] === "year";
    this.toggleAttribute("data-year-first", yearFirst);
    if (dom.header.firstElementChild !== (yearFirst ? dom.yearLabel : dom.monthLabel)) {
      // Only the year controls move: moving a node drops its focus, so a
      // focused month select keeps it; a focused year input gets it back.
      const yearFocused = this.ownerDocument.activeElement === dom.year;
      if (yearFirst) dom.monthLabel.before(dom.yearLabel, dom.year);
      else dom.month.after(dom.yearLabel, dom.year);
      if (yearFocused) dom.year.focus();
    }
    const classes = this.controlClasses;
    dom.month.className = `dp-month-select ${classes.month || "dp-skin"}`;
    dom.year.className = `dp-year-input ${classes.year || "dp-skin"}`;
    dom.prev.className = `dp-nav dp-prev ${classes.nav || "dp-skin"}`;
    dom.next.className = `dp-nav dp-next ${classes.nav || "dp-skin"}`;
    dom.monthLabel.textContent = messages.month;
    dom.month.setAttribute("aria-label", messages.month);
    dom.yearLabel.textContent = messages.year;
    dom.year.setAttribute("aria-label", messages.year);
    dom.prev.setAttribute("aria-label", messages.previousMonth);
    dom.next.setAttribute("aria-label", messages.nextMonth);
    const names = monthNames(locale, this.monthFormat);
    const month = display.slice(5, 7);
    const yearText = String(year);
    // The native defaults follow too, so a form reset restores the displayed
    // month and year instead of the first option and an empty field.
    for (const [index, option] of [...dom.month.options].entries()) {
      const key = `${String(year).padStart(4, "0")}-${option.value}`;
      if (option.textContent !== names[index]) option.textContent = names[index];
      option.disabled = Boolean((minMonth && key < minMonth) || (maxMonth && key > maxMonth));
      if (option.defaultSelected !== (option.value === month))
        option.defaultSelected = option.value === month;
    }
    dom.month.value = month;
    dom.year.min = String(this.min ? yearOf(this.min) : 1);
    dom.year.max = String(this.max ? yearOf(this.max) : 9999);
    if (dom.year.defaultValue !== yearText) dom.year.defaultValue = yearText;
    if (dom.year.value !== yearText) dom.year.value = yearText;
    // aria-disabled, not native disabled: a button that reaches its bound
    // while focused keeps focus instead of dropping it on <body>.
    for (const [button, amount] of /** @type {const} */ ([
      [dom.prev, -1],
      [dom.next, 1],
    ])) {
      if (this.#canStepMonth(amount)) button.removeAttribute("aria-disabled");
      else button.setAttribute("aria-disabled", "true");
    }
  }

  /**
   * Weekday headings, then the day cells. Cells are rebuilt only when the grid
   * shows other dates (a month change): a cell keeps its date for life, so a
   * keyboard move to another month focuses a new cell and is announced. Then
   * every visible day's state is resolved once and `renderDay` decorates it.
   * @param {import("./day-view.js").CalendarDom} dom
   */
  #renderGrid(dom) {
    const locale = this.locale;
    const showWeeks = this.showWeekNumbers && this.firstDay === 1;
    const weekdayShort = weekdayNames(locale, this.firstDay, "short");
    const weekdayLong = weekdayNames(locale, this.firstDay, "long");
    const columns = weekdayShort.map((_, index) => {
      const day = (this.firstDay + index) % 7;
      return `data-weekday="${day}"${day === 0 || day === 6 ? ' data-weekend="true"' : ""}`;
    });
    const weekHeader = showWeeks
      ? `<th scope="col" class="dp-week-heading" abbr="${escapeHtml(this.messages.week)}">#</th>`
      : "";
    const dayHeaders = weekdayShort
      .map(
        (name, index) =>
          `<th scope="col" ${columns[index]} abbr="${escapeHtml(weekdayLong[index])}">${escapeHtml(name.replace(".", ""))}</th>`,
      )
      .join("");
    const head = `<tr>${weekHeader}${dayHeaders}</tr>`;
    if (dom.head.innerHTML !== head) dom.head.innerHTML = head;

    const weeks = this.#weeks();
    const gridKey = `${weeks[0]?.[0]}/${weeks.length}/${showWeeks}`;
    const active = this.ownerDocument.activeElement;
    const gridFocused = active && dom.body.contains(active);
    if (gridKey !== this.#gridKey) {
      this.#gridKey = gridKey;
      dom.body.innerHTML = weeks
        .map((week) => {
          const weekNumber = showWeeks ? '<th scope="row" class="dp-week-number"></th>' : "";
          const cells = week
            .map(
              (date, index) =>
                `<td class="dp-day" data-date="${date}" ${columns[index]}><span class="dp-day-number" aria-hidden="true">${Number(date.slice(8, 10))}</span><span class="dp-day-extra" aria-hidden="true"></span></td>`,
            )
            .join("");
          return `<tr>${weekNumber}${cells}</tr>`;
        })
        .join("");
    }

    const min = this.min;
    const max = this.max;
    if (showWeeks) {
      const headers = dom.body.querySelectorAll(".dp-week-number");
      const actions = this.weekActions;
      const label = this.messages.week;
      weeks.forEach((week, index) => {
        renderWeekNumber(headers[index], weekView(week, actions, min, max, label));
      });
    }
    // A row rebuild or a week button becoming passive can drop focus to body.
    // Yield to a notification listener that already moved it elsewhere.
    if (gridFocused && !dom.body.contains(active)) {
      this.#queueFocus(() => {
        if (this.ownerDocument.activeElement === this.ownerDocument.body) this.focusGrid();
      });
    }
    this.#renderedStates.clear();
    for (const cell of dom.body.querySelectorAll(".dp-day[data-date]")) {
      if (!(cell instanceof HTMLElement)) continue;
      const date = cell.dataset.date || "";
      const state = this.#resolveDateState(date, min, max);
      this.#renderedStates.set(date, state);
      const extra = cell.querySelector(".dp-day-extra");
      if (!(extra instanceof HTMLElement)) continue;
      extra.replaceChildren();
      const content = this.#renderDay?.(date, state);
      if (content instanceof Node) extra.append(content);
      else if (content !== undefined && content !== null) extra.textContent = String(content);
    }
  }

  /**
   * Apply `dayView` to every cell, writing only what changed. The one path for
   * value, focus, band and state updates; it reuses the states resolved by the
   * last render.
   */
  #paint() {
    const body = this.#dom?.body;
    if (!body) return;
    /** @type {import("./day-view.js").DayContext} */
    const context = {
      display: this.display,
      value: this.value,
      focused: this.focusedDate,
      today: todayISO(),
      range: this.#highlightedRange,
      preview: this.hasAttribute("data-range-preview"),
      locale: this.locale,
      messages: this.messages,
    };
    for (const cell of body.querySelectorAll(".dp-day[data-date]")) {
      const date = cell.getAttribute("data-date") || "";
      const view = dayView(date, this.#renderedStates.get(date) || {}, context);
      for (const [name, value] of Object.entries(view)) {
        if (value === null) cell.removeAttribute(name);
        else if (cell.getAttribute(name) !== value) cell.setAttribute(name, value);
      }
    }
  }
}
