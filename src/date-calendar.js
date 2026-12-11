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
  isoWeekNumber,
  monthKey,
  stepMonthKey,
  todayISO,
} from "./date.js";
import { normalizeRange } from "./date-range.js";
import { dayView } from "./day-view.js";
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

  constructor() {
    super();
    this._id = `date-calendar-${++uid}`;
    this._model = new CalendarModel();
    this._connected = false;
    /** Connection lifetime token. Deferred work captures it, never reads it late. */
    /** @type {AbortController | null} */
    this._session = null;
    this._rendering = false;
    /**
     * Stable skeleton, built once by _build() and owned by the component for
     * its whole life (§11.3): it is projected, never checked or repaired.
     * @type {{heading: HTMLHeadingElement, header: HTMLElement, monthLabel: HTMLLabelElement,
     *   month: HTMLSelectElement, yearLabel: HTMLLabelElement, year: HTMLInputElement,
     *   prev: HTMLButtonElement, next: HTMLButtonElement, head: HTMLElement, body: HTMLElement} | null}
     */
    this._dom = null;
    /** Dates of the rendered grid rows (first date, week count, week numbers). */
    this._gridKey = "";
    /** @type {DateSource | null} */
    this._source = null;
    /** Host composition hook, called synchronously after an accepted
     * `dateactivate` has finished dispatching (internal contract with the
     * picker; not public API).
     * @type {((date: string, origin: "user" | "api") => void) | null} */
    this._activationHost = null;
    this._sourceStates = new Map();
    this._loadedRanges = new Set();
    this._loadController = null;
    this._loadingKey = "";
    /** @type {Promise<"loaded" | "cancelled" | "failed"> | null} */
    this._loadingPromise = null;
    /** @type {DateStateResolver | null} */
    this._dateState = null;
    /** @type {DayRenderer | null} */
    this._renderDay = null;
    /** @type {DateDisabledPredicate | null} */
    this._isDateDisabled = null;
    /** @type {DateRange} */
    this._highlightedRange = { start: "", end: "" };
    /** @type {Map<string, DateState>} States of the current rendered grid. */
    this._renderedStates = new Map();
    /** @type {typeof import("./messages.js").DEFAULT_MESSAGES | null} */
    this._messages = null;
    /** @type {Partial<import("./control-classes.js").ControlClasses> | null} */
    this._controlClasses = null;
    /** @type {(() => void) | null} */
    this._stopDefaultMessages = null;
    /** @type {(() => void) | null} */
    this._stopDefaultControlClasses = null;
    this._onClick = this._onClick.bind(this);
    this._onChange = this._onChange.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onFocusIn = this._onFocusIn.bind(this);
  }

  connectedCallback() {
    if (this._connected) return;
    this._session = createSession();
    upgradeProperties(this, [
      "locale",
      "min",
      "max",
      "firstDay",
      "selection",
      "monthFormat",
      "fixedWeeks",
      "showWeekNumbers",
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
    this._normalizeAttributes();
    this._syncModel();
    // An authored display may be non-canonical or outside the renderable
    // window: reflect the clamped model month rather than keeping author text
    // that the model never accepted.
    if (this.hasAttribute("display")) this._reflect("display", this._model.display);
    upgradeProperties(this, ["focusedDate"]);
    this._stopDefaultControlClasses = subscribeDefaultControlClasses(() => {
      if (usesDefaultControlClasses(this._controlClasses)) this.render();
    });
    this._stopDefaultMessages = subscribeDefaultMessages(() => {
      if (this._messages === null) this.render();
    });
    this._connected = true;
    const { signal } = this._session;
    this.addEventListener("click", this._onClick, { signal });
    this.addEventListener("change", this._onChange, { signal });
    this.addEventListener("keydown", this._onKeyDown, { signal });
    this.addEventListener("focusin", this._onFocusIn, { signal });
    this.render();
  }

  disconnectedCallback() {
    this._stopDefaultControlClasses?.();
    this._stopDefaultControlClasses = null;
    this._stopDefaultMessages?.();
    this._stopDefaultMessages = null;
    this._connected = false;
    this._loadController?.abort();
    this._loadController = null;
    this._loadingKey = "";
    this._loadingPromise = null;
    this.removeAttribute("data-loading");
    this._session?.abort();
    this._session = null;
  }

  /** Establish canonical connect-time constraints. */
  _normalizeAttributes() {
    const value = this.getAttribute("value");
    if (value && !isDate(value)) this.removeAttribute("value");
    for (const name of ["min", "max"]) {
      const raw = this.getAttribute(name);
      if (raw && !isDate(raw)) this.removeAttribute(name);
    }
  }

  /** @param {string} name @param {string|null} _oldValue @param {string|null} newValue */
  attributeChangedCallback(name, _oldValue, newValue) {
    if (this._rendering) return;
    // Attributes are prepared offline and normalized at connect: no reflection,
    // model sync or render runs on a detached element.
    if (!this._connected) return;
    if (name === "value" && newValue && !isDate(newValue)) {
      this._reflect("value", this._model.value);
      return;
    }
    if ((name === "min" || name === "max") && newValue && !isDate(newValue)) {
      this._reflect(name, "");
      if (this._connected) {
        this._syncModel();
        this.render();
      }
      return;
    }
    if (name === "display" && newValue) {
      try {
        if (monthKey(newValue) !== newValue) throw new TypeError("Non-canonical month");
      } catch {
        this._reflect("display", this._model.display);
        return;
      }
    }
    this._syncModel();
    // _syncModel may clamp the display (canonical edges): reflect the model
    // back so property, attribute and rendered grid never disagree.
    if (name === "display" && this.hasAttribute("display")) this._reflect("display", this._model.display);
    this.render();
  }

  /** Run a focus microtask only in the connection that scheduled it. @param {() => void} callback */
  _queueFocus(callback) {
    const session = this._session;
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
    return this._model.value;
  }

  set value(value) {
    const next = value || "";
    if (next && !isDate(next)) throw new TypeError(`Invalid calendar value: ${next}`);
    if (next === this._model.value) {
      this._reflect("value", next);
      return;
    }
    this._model.setValue(next);
    this._reflect("value", next);
    // The month and the resolved day states do not depend on the value.
    if (this._connected) this._paint();
  }

  /** @public */
  get display() {
    return this._model.display;
  }

  set display(value) {
    this._setDisplay(value, { emit: false });
  }

  /** @public */
  get focusedDate() {
    return this._model.focused;
  }

  set focusedDate(value) {
    const next = value || "";
    if (next === this._model.focused) return;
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
    return { ...this._highlightedRange };
  }

  set highlightedRange(value) {
    this._highlightedRange = normalizeRange(value);
    // Presentation over the same grid: a band never rebuilds it, so a live
    // preview keeps the renderDay() nodes and the roving focus.
    if (this._connected) this._paint();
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

  /**
   * Author classes for header controls; omitted roles follow current global defaults.
   * @public
   * @returns {import("./control-classes.js").ControlClasses}
   */
  get controlClasses() {
    return resolveControlClasses(this._controlClasses);
  }

  /** @param {Partial<import("./control-classes.js").ControlClasses> | null} value */
  set controlClasses(value) {
    const previous = this.controlClasses;
    this._controlClasses = normalizeControlClasses(value);
    if (sameControlClasses(previous, this.controlClasses)) return;
    if (this._connected) this.render();
  }

  /** @public @returns {typeof import("./messages.js").DEFAULT_MESSAGES} */
  get messages() {
    return this._messages ?? getDefaultMessages();
  }

  /** @param {Partial<typeof import("./messages.js").DEFAULT_MESSAGES> | null} value */
  set messages(value) {
    this._messages = value == null ? null : { ...getDefaultMessages(), ...value };
    if (this._connected) this.render();
  }

  /** @public @returns {DateSource | null} */
  get source() {
    return this._source;
  }

  set source(value) {
    this._source = value || null;
    this.refreshSource();
  }

  /** @public @returns {DateStateResolver | null} */
  get dateState() {
    return this._dateState;
  }

  set dateState(value) {
    this._dateState = typeof value === "function" ? value : null;
    if (this._connected) this.render();
  }

  /** @public @returns {DayRenderer | null} */
  get renderDay() {
    return this._renderDay;
  }

  set renderDay(value) {
    this._renderDay = typeof value === "function" ? value : null;
    if (this._connected) this.render();
  }

  /** @public @returns {DateDisabledPredicate | null} */
  get isDateDisabled() {
    return this._isDateDisabled;
  }

  set isDateDisabled(value) {
    this._isDateDisabled = typeof value === "function" ? value : null;
    if (this._connected) this.render();
  }

  _syncModel() {
    const firstDay = this.firstDay;
    this._model.firstDay = firstDay;
    const attrValue = this.getAttribute("value") || "";
    if (!attrValue || isDate(attrValue)) this._model.value = attrValue;
    const attrDisplay = this.getAttribute("display") || "";
    if (attrDisplay) {
      try {
        this._model.setDisplay(clampDisplayMonth(attrDisplay, firstDay));
      } catch {
        // Invalid author markup falls back to the current model display.
      }
    } else if (this._model.value) {
      this._model.display = monthKey(this._model.value);
      this._model.focused = this._model.value;
    }
    this._model.focused = this._clamp(this._model.focused);
    if (!this.getAttribute("display")) this._model.display = monthKey(this._model.focused);
  }

  /** @param {string} name @param {string} value */
  _reflect(name, value) {
    this._rendering = true;
    if (value) {
      if (this.getAttribute(name) !== value) this.setAttribute(name, value);
    } else if (this.hasAttribute(name)) {
      this.removeAttribute(name);
    }
    this._rendering = false;
  }

  /** @param {string} value */
  _clamp(value) {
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

  _weeks(display = this.display) {
    return getMonthWeeks(clampDisplayMonth(display, this.firstDay), {
      firstDay: this.firstDay,
      fixedWeeks: this.fixedWeeks,
    });
  }

  /** @param {string} [display] */
  _range(display = this.display) {
    const weeks = this._weeks(display);
    const first = weeks[0];
    const last = weeks[weeks.length - 1];
    if (!first || !last) throw new Error("Calendar month produced no weeks");
    return { start: first[0], end: last[6] };
  }

  /** @public @param {string} date @returns {DateState & {disabled: boolean}} */
  getDateState(date) {
    return this._resolveDateState(date, this.min, this.max);
  }

  /**
   * The one constraint resolution path, with bounds supplied by the caller so
   * a full-grid render parses `min`/`max` once instead of once per cell.
   * @param {string} date @param {string} min @param {string} max
   * @returns {DateState & {disabled: boolean}}
   */
  _resolveDateState(date, min, max) {
    const fromSource = this._sourceStates.get(date) || {};
    const local = this._dateState?.(date, { ...fromSource }) || {};
    const state = { ...fromSource, ...local };
    const outsideBounds = (min && compareDates(date, min) < 0) || (max && compareDates(date, max) > 0);
    const explicitlyEnabled = state.enabled === true;
    // min/max > resolved state.disabled > isDateDisabled(), unless resolved
    // state.enabled === true lifts only isDateDisabled().
    const disabledByRule = explicitlyEnabled ? false : Boolean(this._isDateDisabled?.(date));
    const disabled = Boolean(outsideBounds) || Boolean(state.disabled) || disabledByRule;
    return { ...state, disabled };
  }

  /** @public */
  async refreshSource() {
    this._loadController?.abort();
    this._loadController = null;
    this._loadingKey = "";
    this._loadingPromise = null;
    this._loadedRanges.clear();
    this._sourceStates.clear();
    if (this._connected) {
      this.render();
      await this._loadDisplay(this.display);
    }
  }

  /** @public Ensure source state exists for the month containing a typed/selected date.
   * @param {string} date @returns {Promise<boolean>} */
  async ensureDate(date) {
    if (!isDate(date) || !this._source) return true;
    // A load started while detached is tied to no session: fail closed.
    if (!this._connected) return false;
    return (await this._loadDisplay(monthKey(date), false)) === "loaded";
  }

  /** @param {string} display @param {boolean} [rerender] @returns {Promise<"loaded" | "cancelled" | "failed">} */
  async _loadDisplay(display, rerender = true) {
    if (!this._source) return "loaded";
    const range = this._range(display);
    const key = `${range.start}/${range.end}`;
    if (this._loadedRanges.has(key)) return "loaded";
    if (key === this._loadingKey && this._loadingPromise) return this._loadingPromise;
    this._loadController?.abort();
    const controller = new AbortController();
    this._loadController = controller;
    this._loadingKey = key;
    const source = this._source;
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
        for (const [date, state] of normalizeDateStates(payload)) this._sourceStates.set(date, state);
        this._loadedRanges.add(key);
        this.dispatchEvent(new CustomEvent("dateloadend", { detail: range, bubbles: true }));
        // A load only changes availability: the grid is reprojected, never
        // the header, so a year being typed keeps its text.
        if (rerender && this._dom && this._connected && monthKey(this.display) === monthKey(display)) {
          this._renderGrid(this._dom);
          this._paint();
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
        if (this._loadController === controller) {
          this._loadController = null;
          this._loadingKey = "";
          this._loadingPromise = null;
          this.removeAttribute("data-loading");
        }
      }
    })();
    this._loadingPromise = promise;
    return promise;
  }

  /** @param {string} display @param {{emit?:boolean}} [options] */
  _setDisplay(display, options = {}) {
    const previous = this._model.display;
    this._model.setDisplay(clampDisplayMonth(display, this.firstDay));
    this._model.focused = this._clamp(this._model.focused);
    this._model.display = monthKey(this._model.focused);
    this._reflect("display", this._model.display);
    if (this._connected) this.render();
    if (options.emit !== false && previous !== this._model.display) this._emitDisplayChange();
    return this._model.display;
  }

  _emitDisplayChange() {
    const range = this._range();
    this.dispatchEvent(
      new CustomEvent("displaychange", {
        detail: { display: this.display, ...range },
        bubbles: true,
      }),
    );
  }

  /** @public */
  previousMonth() {
    if (!this._canStepMonth(-1)) return this.display;
    return this._setDisplay(stepMonthKey(this.display, -1) ?? this.display);
  }

  /** @public */
  nextMonth() {
    if (!this._canStepMonth(1)) return this.display;
    return this._setDisplay(stepMonthKey(this.display, 1) ?? this.display);
  }

  /** Whether stepping `amount` months from `display` reaches a month inside
   * `min`/`max`. One rule for the action and for the button's
   * `aria-disabled`, so an inert button never moves the keyboard target.
   * @param {number} amount */
  _canStepMonth(amount) {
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
    const next = this._clamp(date);
    const previousDisplay = this.display;
    const previousFocused = this._model.focused;
    const moveFocus = options.moveFocus !== false;
    this._model.setFocused(next);
    this._reflect("display", this._model.display);
    if (previousDisplay !== this.display) {
      if (this._connected) this.render();
      this._emitDisplayChange();
    } else if (this._connected && previousFocused !== this._model.focused) {
      // Same month: no full render, the roving tab stop moves with the paint.
      this._paint();
      if (moveFocus) this.focusGrid();
    }
    if (moveFocus) this._queueFocus(() => this.focusGrid());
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
    if (next === this._model.value) return;
    this._model.setValue(next);
    this._reflect("value", next);
    // The month and the resolved day states do not depend on the value.
    if (this._connected) this._paint();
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
    if (this._source && !this._isLoaded(date)) return "unknown";
    return "enabled";
  }

  /** Whether a completed load covered `date`. @param {string} date */
  _isLoaded(date) {
    for (const key of this._loadedRanges) {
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
    return this._activate(date, "api");
  }

  /** @param {string} date @param {"user" | "api"} origin @returns {boolean} */
  _activate(date, origin) {
    if (!this._connected || !isDate(date)) return false;
    const availability = this._availability(date);
    if (availability === "unknown") {
      // Nothing is activated or replayed. A user pick asks for the month
      // again, so a click after a failed load is how the user retries; an
      // in-flight load of the same month is reused, not restarted.
      if (origin === "user") void this._loadDisplay(monthKey(date));
      return false;
    }
    const state = this.getDateState(date);
    if (availability === "disabled") {
      this.dispatchEvent(new CustomEvent("dateinvalid", { detail: { date, state }, bubbles: true }));
      return false;
    }
    const session = this._session;
    const accepted = this.dispatchEvent(
      new CustomEvent("dateactivate", { detail: { date, state }, bubbles: true, cancelable: true }),
    );
    // A request listener may cancel; writing state from it is unsupported and
    // not detected (§11.2). A listener that disconnected the calendar, even
    // if it reconnected it, ended this session: the activation stops here.
    if (!accepted || !session || session.signal.aborted || this._session !== session) return false;
    if (this.selection === "single") {
      this._model.setValue(date);
      this._reflect("value", date);
      // Projection before notification: paint first, then dispatch, so a
      // listener assigning a newer value renders last.
      if (monthKey(date) === this.display) this._paint();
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
  _onClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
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
    this._activate(date, "user");
  }

  /** @param {Event} event */
  _onChange(event) {
    const target = event.target;
    if (target instanceof HTMLSelectElement && target.matches(".dp-month-select")) {
      this._setDisplay(`${this.display.slice(0, 4)}-${target.value}`);
      return;
    }
    if (target instanceof HTMLInputElement && target.matches(".dp-year-input")) {
      const year = Number(target.value);
      // 9999-12 overflows into 10000, but _setDisplay() clamps it to 9999-11.
      if (!Number.isInteger(year) || year < 1 || year > 9999) {
        if (this._connected) this.render(false);
        return;
      }
      this._setDisplay(`${String(year).padStart(4, "0")}-${this.display.slice(5, 7)}`);
    }
  }

  /**
   * Real DOM focus is the single source of truth for `datefocus`: the model is
   * synced here and the event is announced from here, so the temporary focus
   * arithmetic in `_onKeyDown` cannot emit phantom events, and setting
   * `focusedDate` without moving focus stays silent.
   * @param {FocusEvent} event
   */
  _onFocusIn(event) {
    const target = event.target;
    if (!(target instanceof HTMLTableCellElement) || !target.matches(".dp-day[data-date]")) return;
    const date = target.dataset.date || "";
    if (!isDate(date)) return;
    this._model.focused = date;
    // A pointer focuses the cell directly; keep exactly one tab stop on it.
    this._paint();
    this.dispatchEvent(
      new CustomEvent("datefocus", { detail: { date, state: this.getDateState(date) }, bubbles: true }),
    );
  }

  /** @param {KeyboardEvent} event */
  _onKeyDown(event) {
    const target = event.target;
    if (!(target instanceof HTMLTableCellElement) || !target.matches(".dp-day[data-date]")) return;
    const date = target.dataset.date || this.focusedDate;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      this._activate(date, "user");
      return;
    }
    // Movement primitives live in CalendarModel; the DOM only syncs render/focus.
    const anchorFocused = this._model.focused;
    const anchorDisplay = this._model.display;
    this._model.firstDay = this.firstDay;
    let recognized = true;
    let next = "";
    try {
      this._model.setFocused(date, { follow: false });
      if (event.key === "ArrowLeft") this._model.moveFocusDays(-1);
      else if (event.key === "ArrowRight") this._model.moveFocusDays(1);
      else if (event.key === "ArrowUp") this._model.moveFocusDays(-7);
      else if (event.key === "ArrowDown") this._model.moveFocusDays(7);
      else if (event.key === "Home") this._model.focusWeekStart();
      else if (event.key === "End") this._model.focusWeekEnd();
      else if (event.key === "PageUp")
        event.shiftKey ? this._model.moveFocusYears(-1) : this._model.moveFocusMonths(-1);
      else if (event.key === "PageDown")
        event.shiftKey ? this._model.moveFocusYears(1) : this._model.moveFocusMonths(1);
      else recognized = false;
      next = this._model.focused;
    } catch {
      // At a canonical edge (0001-01-01 / 9999-12-31) the move target does not
      // exist: stay put instead of throwing past preventDefault().
      next = date;
    }
    // Restore the pre-navigation state; focusDate() decides follow/render.
    this._model.focused = anchorFocused;
    this._model.display = anchorDisplay;
    if (!recognized) return;
    event.preventDefault();
    if (next) this.focusDate(this._clamp(next));
  }

  /**
   * Full projection: re-resolve every visible day's state (`dateState`,
   * `isDateDisabled`, source), call `renderDay`, then paint. Lighter updates
   * (value, focus, band) only paint, reusing the resolved states.
   * @public @param {boolean} [load]
   */
  render(load = true) {
    if (!this._connected) return;
    const dom = this._dom || this._build();
    this._renderHeader(dom);
    this._renderGrid(dom);
    this._paint();
    dom.heading.textContent = formatMonthYear(`${this.display}-15`, this.locale);
    if (load) void this._loadDisplay(this.display);
  }

  /** Build the stable skeleton, once. */
  _build() {
    const id = this._id;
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
    this._dom = {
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
    return this._dom;
  }

  /** @param {NonNullable<DateCalendarElement["_dom"]>} dom */
  _renderHeader(dom) {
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
      if (this._canStepMonth(amount)) button.removeAttribute("aria-disabled");
      else button.setAttribute("aria-disabled", "true");
    }
  }

  /**
   * Weekday headings, then the day cells. Cells are rebuilt only when the grid
   * shows other dates (a month change): a cell keeps its date for life, so a
   * keyboard move to another month focuses a new cell and is announced. Then
   * every visible day's state is resolved once and `renderDay` decorates it.
   * @param {NonNullable<DateCalendarElement["_dom"]>} dom
   */
  _renderGrid(dom) {
    const locale = this.locale;
    const showWeeks = this.showWeekNumbers && this.firstDay === 1;
    const weekdayShort = weekdayNames(locale, this.firstDay, "short");
    const weekdayLong = weekdayNames(locale, this.firstDay, "long");
    const weekHeader = showWeeks
      ? `<th scope="col" class="dp-week-heading" abbr="${escapeHtml(this.messages.week)}">#</th>`
      : "";
    const dayHeaders = weekdayShort
      .map(
        (name, index) =>
          `<th scope="col" abbr="${escapeHtml(weekdayLong[index])}">${escapeHtml(name.replace(".", ""))}</th>`,
      )
      .join("");
    const head = `<tr>${weekHeader}${dayHeaders}</tr>`;
    if (dom.head.innerHTML !== head) dom.head.innerHTML = head;

    const weeks = this._weeks();
    const gridKey = `${weeks[0]?.[0]}/${weeks.length}/${showWeeks}`;
    if (gridKey !== this._gridKey) {
      const active = this.ownerDocument.activeElement;
      const dayFocused = active instanceof HTMLElement && dom.body.contains(active);
      this._gridKey = gridKey;
      dom.body.innerHTML = weeks
        .map((week) => {
          const weekNumber = showWeeks
            ? `<th scope="row" class="dp-week-number">${isoWeekNumber(week[0])}</th>`
            : "";
          const cells = week
            .map(
              (date) =>
                `<td class="dp-day" data-date="${date}"><span class="dp-day-number" aria-hidden="true">${Number(date.slice(8, 10))}</span><span class="dp-day-extra" aria-hidden="true"></span></td>`,
            )
            .join("");
          return `<tr>${weekNumber}${cells}</tr>`;
        })
        .join("");
      // The focused cell was replaced: move focus to the keyboard target.
      if (dayFocused) this._queueFocus(() => this.focusGrid());
    }

    const min = this.min;
    const max = this.max;
    this._renderedStates.clear();
    for (const cell of dom.body.querySelectorAll(".dp-day[data-date]")) {
      if (!(cell instanceof HTMLElement)) continue;
      const date = cell.dataset.date || "";
      const state = this._resolveDateState(date, min, max);
      this._renderedStates.set(date, state);
      const extra = cell.querySelector(".dp-day-extra");
      if (!(extra instanceof HTMLElement)) continue;
      extra.replaceChildren();
      const content = this._renderDay?.(date, state);
      if (content instanceof Node) extra.append(content);
      else if (content !== undefined && content !== null) extra.textContent = String(content);
    }
  }

  /**
   * Apply `dayView` to every cell, writing only what changed. The one path for
   * value, focus, band and state updates; it reuses the states resolved by the
   * last render.
   */
  _paint() {
    const body = this._dom?.body;
    if (!body) return;
    /** @type {import("./day-view.js").DayContext} */
    const context = {
      display: this.display,
      value: this.value,
      focused: this.focusedDate,
      today: todayISO(),
      range: this._highlightedRange,
      preview: this.hasAttribute("data-range-preview"),
      locale: this.locale,
      messages: this.messages,
    };
    for (const cell of body.querySelectorAll(".dp-day[data-date]")) {
      const date = cell.getAttribute("data-date") || "";
      const view = dayView(date, this._renderedStates.get(date) || {}, context);
      for (const [name, value] of Object.entries(view)) {
        if (value === null) cell.removeAttribute(name);
        else if (cell.getAttribute(name) !== value) cell.setAttribute(name, value);
      }
    }
  }
}
