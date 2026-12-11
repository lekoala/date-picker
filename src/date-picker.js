import { autoUpdate, reposition } from "@lekoala/floating";
import {
  getDefaultControlClasses,
  normalizeControlClasses,
  resolveControlClasses,
  setDefaultControlClasses,
} from "./control-classes.js";
import { compareDates, isDate, monthKey, todayISO } from "./date.js";
import { DateCalendarElement } from "./date-calendar.js";
import { DateFieldController, isEditable, setInputValidity } from "./date-field.js";
import { displayableRange, normalizeRange, previewRange, projectRange } from "./date-range.js";
import { formatLongDate, resolveLocale } from "./intl.js";
import { getDefaultMessages, setDefaultMessages, subscribeDefaultMessages } from "./messages.js";
import { createSession, guard } from "./session.js";
import { compareTimes, isTime } from "./time.js";
import { upgradeProperties } from "./upgrade-properties.js";

const SINGLE_DATE_INPUT_SELECTOR =
  ":scope > input:not([type=hidden]):not([type=time]):not([data-time-start]):not([data-time-end])";

let uid = 0;

export class DatePickerElement extends HTMLElement {
  static observedAttributes = [
    "value",
    "locale",
    "min",
    "max",
    "open-on-focus",
    "placement",
    "format-on-type",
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
    this._reflecting = false;
    /** Enhanced date fields: one, or the start and end bounds in range mode. @type {DateFieldController[]} */
    this._fields = [];
    /** Range bound the next pick targets: the fields hold the pair, the
     * picker only which bound the workflow is on. @type {"" | "start" | "end"} */
    this._activeEndpoint = "";
    /** Range bound an inverted pair is blamed on: the one modified last. @type {"" | "start" | "end"} */
    this._orderOwner = "";
    /** Native time companions, [start, end]. @type {[HTMLInputElement | null, HTMLInputElement | null]} */
    this._timeFields = [null, null];
    /** Time inputs currently holding our order error. @type {Set<HTMLInputElement>} */
    this._timeOrderOwned = new Set();
    /** Candidate date currently projected onto the calendar band, if any. */
    this._previewDate = "";
    /** Control that opened the popover, so single mode can restore focus to it.
     * @type {HTMLElement | null} */
    this._returnFocus = null;
    this._panel = null;
    this._calendar = null;
    this._formatHint = null;
    /** Connection lifetime token, and the readiness gate: it exists only while
     * the element is enhanced. Captured by every async operation. @type {AbortController | null} */
    this._session = null;
    this._stopTracking = null;
    this._open = false;
    this._suppressFocusOpen = false;
    /** Notifications of the running operation, dispatched once it is final (§11.2). @type {[EventTarget, Event][] | null} */
    this._notifications = null;
    /** Current deferred focus request; a newer request or an opening replaces it. @type {object | null} */
    this._focusRequest = null;
    /** @type {typeof import("./messages.js").DEFAULT_MESSAGES | null} */
    this._messages = null;
    /** @type {Partial<import("./control-classes.js").ControlClasses> | null} */
    this._controlClasses = null;
    /** @type {(() => void) | null} */
    this._stopDefaultMessages = null;
    /** @type {import("./date-calendar.js").DateSource | null} */
    this._source = null;
    /** @type {import("./date-calendar.js").DateStateResolver | null} */
    this._dateState = null;
    /** @type {import("./date-calendar.js").DayRenderer | null} */
    this._renderDay = null;
    /** @type {import("./date-calendar.js").DateDisabledPredicate | null} */
    this._isDateDisabled = null;
    /** Public picker coordinate-space request. @type {"viewport" | "document"} */
    this._coordinateSpace = "viewport";
  }

  /** Whether this picker is enhanced as a range: its fields drive bounds. */
  _rangeMode() {
    return Boolean(this._fields[0]?.endpoint);
  }

  /** The field of a single picker, or null (range mode, or not enhanced). */
  _singleField() {
    const field = this._fields[0];
    return field && !field.endpoint ? field : null;
  }

  /**
   * Single-mode value. Once enhanced the field is the only authority; before
   * connection and while detached, the reflected `value` attribute holds the
   * assignment (and is read back at connect).
   */
  _currentValue() {
    const field = this._singleField();
    if (field) return field.canonical;
    const attribute = this.getAttribute("value") || "";
    return isDate(attribute) ? attribute : "";
  }

  /** The range pair, read from the bound fields. @returns {{start: string, end: string}} */
  _rangeValue() {
    return { start: this._fields[0]?.canonical || "", end: this._fields[1]?.canonical || "" };
  }

  /** Input of the range machine. @returns {import("./date-range.js").RangeState} */
  _rangeState() {
    return { ...this._rangeValue(), activeEndpoint: this._activeEndpoint };
  }

  connectedCallback() {
    if (this._session) return;
    // Leave the authored fields in charge when the popup cannot be shown.
    if (
      typeof HTMLElement.prototype.showPopover !== "function" ||
      typeof HTMLElement.prototype.hidePopover !== "function"
    ) {
      return;
    }
    upgradeProperties(this, [
      "locale",
      "min",
      "max",
      "monthFormat",
      "openOnFocus",
      "formatOnType",
      "coordinateSpace",
      "placement",
      "controlClasses",
      "messages",
      "source",
      "dateState",
      "renderDay",
      "isDateDisabled",
    ]);
    this._normalizeAttributes();
    // A refused structure (missing input) leaves the authored fields native and
    // creates no session.
    const inputs = this.hasAttribute("range") ? this._rangeInputs() : this._singleInput();
    if (!inputs) return;
    this._session = createSession();
    const range = inputs.length === 2;
    if (!range) this._discoverTimeFields();
    this._fields = inputs.map((input, index) => {
      const endpoint = range ? (index === 1 ? "end" : "start") : "";
      const field = new DateFieldController(input, {
        messages: this.messages,
        locale: this.locale,
        endpoint,
      });
      this._configureField(field);
      field.onAttributesChanged = () => {
        this._syncFields();
        // A field re-enabled while pending re-reads the availability loaded meanwhile.
        this._revalidateCurrent();
      };
      field.availability = (date) => this._availabilityOf(date);
      field.orderError = () => this._orderError(field);
      field.setupFormValue();
      return field;
    });
    this._build();
    this._syncFields();
    this._bind();
    this._syncCalendarOptions();
    if (range) this._adoptInitialRange();
    else this._adoptInitialValue();
    // The range setter requires the controller created above.
    upgradeProperties(this, ["value", "range"]);
    this._stopDefaultMessages = subscribeDefaultMessages(() => {
      if (this._messages === null) this._refreshMessages();
    });
    // Applying the initial value clears custom validity; check it against
    // min/max/isDateDisabled/source like any later constraint change.
    void this.validate();
  }

  /** Establish the canonical connect-time state: invalid constraints are
   * dropped here, not rewritten while the element is detached. */
  _normalizeAttributes() {
    const value = this.getAttribute("value");
    if (value && !isDate(value)) this.removeAttribute("value");
    for (const name of ["min", "max"]) {
      const raw = this.getAttribute(name);
      if (raw && !isDate(raw)) this.removeAttribute(name);
    }
  }

  /** @returns {HTMLInputElement[] | null} */
  _singleInput() {
    const input = this.querySelector(SINGLE_DATE_INPUT_SELECTOR);
    if (input instanceof HTMLInputElement) return [input];
    console.warn("<date-picker> expects a direct child text input");
    return null;
  }

  /** @returns {HTMLInputElement[] | null} */
  _rangeInputs() {
    if (this.querySelector(":scope > input[data-time-start], :scope > input[data-time-end]")) {
      console.warn("<date-picker range> time companions are not supported yet; leaving them native");
    }
    const startInput = this.querySelector(":scope > input[data-range-start]");
    const endInput = this.querySelector(":scope > input[data-range-end]");
    if (!(startInput instanceof HTMLInputElement) || !(endInput instanceof HTMLInputElement)) {
      console.warn(
        "<date-picker range> expects direct child inputs marked [data-range-start] and [data-range-end]",
      );
      return null;
    }
    // One picker submits to one form: a reset restores the whole pair, so the
    // bounds cannot be split across forms (§11.3).
    if (startInput.form !== endInput.form) {
      console.warn("<date-picker range> bounds must belong to the same form; leaving them native");
      return null;
    }
    return [startInput, endInput];
  }

  /**
   * Single mode: the picker `value` attribute first, even empty (a value
   * assigned before connection or while detached), then the input text.
   * Adopting is not a change: it notifies nothing.
   */
  _adoptInitialValue() {
    const field = this._fields[0];
    const text = field.input.value;
    const attribute = this.getAttribute("value");
    const parsed = isDate(text) ? text : field.parse(text);
    if (attribute !== null) this._setValue(attribute, { format: true, notify: false });
    else if (!text) this._setValue("", { format: false, notify: false });
    else if (parsed) this._setValue(parsed, { format: true, notify: false });
    else field.setDraft(text);

    // Native form reset restores control defaultValues, then _restoreDefault()
    // recommits the canonical value from them. Only when enhancement itself
    // supplies the initial text (picker value attr, no input value attr) does
    // that text become the default to restore.
    if (field.hidden) field.hidden.defaultValue = field.canonical;
    field.adoptDefault();
  }

  /** Range mode: each bound adopts its own input text. */
  _adoptInitialRange() {
    // Read the authored text before _setRange() reformats an unparsable one away.
    const texts = this._fields.map((field) => field.input.value);
    const initials = texts.map((text, index) => (isDate(text) ? text : this._fields[index].parse(text)));
    this._setRange(initials[0] || "", initials[1] || "", { emit: false });
    for (const [index, field] of this._fields.entries()) {
      if (texts[index].trim() && !isDate(initials[index])) field.setDraft(texts[index]);
    }
    for (const field of this._fields) {
      if (field.hidden) field.hidden.defaultValue = field.canonical;
      field.adoptDefault();
    }
  }

  /**
   * Find optional native time companions. They stay fully native (no hidden
   * input, no field controller); the picker only coordinates from/to order.
   * A bad composition never breaks the date picker: warn and leave times alone.
   */
  _discoverTimeFields() {
    this._timeFields = [null, null];
    /** @type {["data-time-start", "data-time-end"]} */
    const markers = ["data-time-start", "data-time-end"];
    for (const [index, marker] of markers.entries()) {
      const matches = this.querySelectorAll(`:scope > input[${marker}]`);
      if (matches.length > 1) {
        console.warn(`<date-picker> expects at most one direct child input[${marker}]; ignoring extras`);
      }
      const candidate = matches[0];
      if (candidate == null) continue;
      if (!(candidate instanceof HTMLInputElement) || candidate.type !== "time") {
        console.warn(`<date-picker> input[${marker}] must be an <input type="time">; ignoring it`);
        continue;
      }
      this._timeFields[index] = candidate;
    }
    if (this.querySelector(":scope > input[type=time]:not([data-time-start]):not([data-time-end])")) {
      console.warn("<date-picker> time inputs need [data-time-start] or [data-time-end]; ignoring it");
    }
  }

  disconnectedCallback() {
    this._stopDefaultMessages?.();
    this._stopDefaultMessages = null;
    // Not enhanced from here on: nothing gated on the session runs.
    const session = this._session;
    this._session = null;
    this._suppressFocusOpen = false;
    this.hide(false);
    session?.abort();
    this._clearTimeOrderValidity();
    this._timeFields = [null, null];
    for (const field of this._fields) field.teardown();
    this._fields = [];
    this._activeEndpoint = "";
    this._returnFocus = null;
    this._panel?.remove();
    this._formatHint?.remove();
    if (this._calendar) this._calendar._activationHost = null;
    this._panel = null;
    this._calendar = null;
    this._formatHint = null;
  }

  /** @param {string} name @param {string|null} oldValue @param {string|null} newValue */
  attributeChangedCallback(name, oldValue, newValue) {
    if (this._reflecting || oldValue === newValue) return;
    // Attributes are prepared offline and normalized at connect: no reflection,
    // constrained sync or validation runs on a detached element.
    if (!this._session) return;
    if (name === "value" && newValue && !isDate(newValue)) {
      this._reflectValue(this._currentValue());
      return;
    }
    if ((name === "min" || name === "max") && newValue && !isDate(newValue)) {
      this.removeAttribute(name);
      this._syncCalendarOptions();
      void this.validate();
      return;
    }
    if (name === "value") {
      if (this._rangeMode()) return;
      if (!newValue || isDate(newValue)) {
        this._setValue(newValue || "", { emit: false, format: true, reflect: false });
      }
      return;
    }
    if (name === "locale") this._refreshLocale();
    if (name === "open-on-focus" || name === "placement") return;
    if (name === "format-on-type") {
      this._applyFormatOnType();
      return;
    }
    this._syncCalendarOptions();
    void this.validate();
  }

  /** @public */
  get input() {
    return this._rangeMode() ? undefined : (this._singleField()?.input ?? null);
  }

  /** @public */
  get calendar() {
    return this._calendar;
  }

  /** @public */
  get value() {
    return this._rangeMode() ? undefined : this._currentValue();
  }

  set value(value) {
    if (this._rangeMode()) {
      throw new TypeError("value is not available in range mode; use range");
    }
    if (value && !isDate(value)) throw new TypeError(`Invalid date-picker value: ${value}`);
    this._setValue(value || "", { emit: false, format: true });
  }

  /** @public */
  get range() {
    return this._rangeMode() ? this._rangeValue() : undefined;
  }

  set range(value) {
    if (!this._rangeMode()) throw new TypeError("range is only available on <date-picker range>");
    const { start, end } = normalizeRange(value);
    this._setRange(start, end);
  }

  /** @public */
  get locale() {
    return resolveLocale(this.getAttribute("locale") || "");
  }

  set locale(value) {
    if (value) this.setAttribute("locale", value);
    else this.removeAttribute("locale");
  }

  /** @public Visible month-name style forwarded to the popup calendar (`long` | `short`); anything else falls back to `long`. */
  get monthFormat() {
    return this.getAttribute("month-format") === "short" ? "short" : "long";
  }

  set monthFormat(value) {
    if (value === "short") this.setAttribute("month-format", "short");
    else this.removeAttribute("month-format");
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
  get openOnFocus() {
    return this.getAttribute("open-on-focus") !== "false";
  }

  set openOnFocus(value) {
    if (value === false) this.setAttribute("open-on-focus", "false");
    else this.removeAttribute("open-on-focus");
  }

  /** @public Whether typed digits are rendered with locale separators (default true). Validation and parsing are never disabled. */
  get formatOnType() {
    return this.getAttribute("format-on-type") !== "false";
  }

  set formatOnType(value) {
    if (value === false) this.setAttribute("format-on-type", "false");
    else this.removeAttribute("format-on-type");
  }

  /** @public */
  get open() {
    return this._open;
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
    this._controlClasses = normalizeControlClasses(value);
    if (this._calendar) this._calendar.controlClasses = this._controlClasses;
  }

  /** @public @returns {typeof import("./messages.js").DEFAULT_MESSAGES} */
  get messages() {
    return this._messages ?? getDefaultMessages();
  }

  /** @param {Partial<typeof import("./messages.js").DEFAULT_MESSAGES> | null} value */
  set messages(value) {
    this._messages = value == null ? null : { ...getDefaultMessages(), ...value };
    if (this._calendar) this._calendar.messages = this._messages;
    this._refreshMessages();
  }

  _refreshMessages() {
    const messages = this.messages;
    // Validity follows without a revalidation: each field re-projects its
    // codes, and a time order error is rewritten in the new messages.
    for (const field of this._fields) field.setMessages(messages);
    const timeOwner = this._timeFields.findIndex((input) => input != null && this._timeOrderOwned.has(input));
    if (timeOwner !== -1) this._revalidateTimeOrder(timeOwner === 1 ? "end" : "start");
    this._panel?.setAttribute("aria-label", messages.calendar);
    const field = this._fields[0];
    if (this._formatHint && field)
      this._formatHint.textContent = `${messages.formatHint}: ${field.placeholder}`;
    this._refreshButtonLabel();
  }

  /** @public @returns {import("./date-calendar.js").DateSource | null} */
  get source() {
    return this._source;
  }

  set source(value) {
    this._source = value || null;
    if (this._calendar) this._calendar.source = this._source;
    if (this._session) void this.validate();
  }

  /** @public @returns {import("./date-calendar.js").DateStateResolver | null} */
  get dateState() {
    return this._dateState;
  }

  set dateState(value) {
    this._dateState = typeof value === "function" ? value : null;
    if (this._calendar) this._calendar.dateState = this._dateState;
    if (this._session) void this.validate();
  }

  /** @public @returns {import("./date-calendar.js").DayRenderer | null} */
  get renderDay() {
    return this._renderDay;
  }

  set renderDay(value) {
    this._renderDay = typeof value === "function" ? value : null;
    if (this._calendar) this._calendar.renderDay = this._renderDay;
  }

  /** @public @returns {import("./date-calendar.js").DateDisabledPredicate | null} */
  get isDateDisabled() {
    return this._isDateDisabled;
  }

  set isDateDisabled(value) {
    this._isDateDisabled = typeof value === "function" ? value : null;
    if (this._calendar) this._calendar.isDateDisabled = this._isDateDisabled;
    if (this._session) void this.validate();
  }

  /** @public JS-only coordinate-space policy: "viewport" by default, "document" as an explicit opt-in; a change made while open applies to the next opening only. @returns {"viewport" | "document"} */
  get coordinateSpace() {
    return this._coordinateSpace;
  }

  set coordinateSpace(value) {
    this._coordinateSpace = value === "document" ? "document" : "viewport";
  }

  /** @public Preferred popup placement, defaulting to "bottom-end". Changes while open apply on the next opening without invalidating pending work. @returns {import("@lekoala/floating").Placement} */
  get placement() {
    const value = this.getAttribute("placement") || "";
    return /^(top|right|bottom|left)(-(start|end))?$/.test(value)
      ? /** @type {import("@lekoala/floating").Placement} */ (value)
      : "bottom-end";
  }

  set placement(value) {
    this.setAttribute("placement", value);
  }

  /**
   * `format-on-type="false"` keeps validation and localized parsing, only the
   * automatic separators are off. An external `data-mask` must not be combined
   * with the picker: see the "Manual entry" section of `docs/API.md`.
   * @param {DateFieldController} field
   */
  _configureField(field) {
    field.setFormatOnType(this.formatOnType);
  }

  _applyFormatOnType() {
    for (const field of this._fields) this._configureField(field);
  }

  /** Follow the fields' native state (hidden field, trigger); an open popup
   * whose active field can no longer be edited closes. */
  _syncFields() {
    for (const field of this._fields) field.syncInputState();
    const active = this._fields[this._activeEndpoint === "end" ? 1 : 0];
    if (this._open && active && !isEditable(active.input)) this.hide(false);
  }

  /** Build the popup once and attach every field to it: each becomes a
   * combobox with its own trigger, inserted right after it. */
  _build() {
    const id = `date-picker-${++uid}`;
    const panelId = `${id}-panel`;
    const hintId = `${id}-format`;
    for (const field of this._fields) field.attachPopup(panelId, hintId);

    const panel = document.createElement("div");
    panel.id = panelId;
    panel.className = "dp-picker-panel";
    panel.setAttribute("popover", "manual");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", this.messages.calendar);

    const calendar = new DateCalendarElement();
    calendar.selection = "none";
    calendar.fixedWeeks = true;
    panel.append(calendar);

    const hint = document.createElement("span");
    hint.id = hintId;
    hint.className = "dp-visually-hidden";

    // Out of flow (popover / visually hidden): placement is irrelevant.
    this.append(panel, hint);

    this._panel = panel;
    this._calendar = calendar;
    this._formatHint = hint;
    this._refreshLocale();
    this._refreshButtonLabel();
  }

  /**
   * A reset of the picker's form restores the whole picker (both bounds in
   * range mode), once the browser has restored the native defaults. The form
   * is the one read at connect (§11.3). A cancelled reset restores nothing.
   * @param {AbortSignal} signal
   * @param {HTMLFormElement | null} form
   * @param {() => void} restore
   */
  _bindPopup(signal, form, restore) {
    this.ownerDocument.addEventListener(
      "pointerdown",
      (event) => {
        if (!this._open || event.composedPath().includes(this)) return;
        this.hide(false);
      },
      { capture: true, signal },
    );
    form?.addEventListener(
      "reset",
      (event) => {
        // Reset is cancelable and runs before native values have been restored.
        this.hide(false);
        queueMicrotask(
          guard(signal, () => {
            if (!event.defaultPrevented) restore();
          }),
        );
      },
      { signal },
    );
    this.addEventListener("keydown", (event) => this._onEscape(event), { signal });
  }

  _bind() {
    const calendar = this._calendar;
    const session = this._session;
    if (!calendar || !session) return;
    const { signal } = session;

    for (const field of this._fields) {
      const { input, button, endpoint } = field;
      input.addEventListener(
        "input",
        (event) => this._onFieldInput(field, /** @type {InputEvent} */ (event)),
        {
          signal,
        },
      );
      input.addEventListener("change", () => this._commitTyped(field), { signal });
      input.addEventListener("blur", () => this._commitTyped(field), { signal });
      input.addEventListener(
        "focus",
        (event) => this._onFieldFocus(endpoint, /** @type {FocusEvent} */ (event)),
        {
          signal,
        },
      );
      input.addEventListener("keydown", (event) => this._onFieldKeyDown(endpoint, event), { signal });
      button?.addEventListener("click", (event) => this._onTriggerClick(field, event), { signal });
      button?.addEventListener("keydown", (event) => this._onTriggerKeyDown(field, event), { signal });
    }
    for (const [index, timeInput] of this._timeFields.entries()) {
      if (!timeInput) continue;
      const endpoint = index === 1 ? "end" : "start";
      timeInput.addEventListener("input", () => this._revalidateTimeOrder(endpoint), { signal });
      timeInput.addEventListener("change", () => this._revalidateTimeOrder(endpoint), { signal });
    }
    // Called by the calendar once an accepted dateactivate has finished
    // dispatching, so a preventDefault() from any listener, ancestors
    // included, is already known (§11.2).
    calendar._activationHost = (date, origin) => {
      if (this._rangeMode()) this._activateRange(date, origin);
      else this._activateValue(date);
    };
    if (this._rangeMode()) {
      // Preview seams. Hover and keyboard only supply a candidate date; the
      // range machine decides what that candidate would produce.
      calendar.addEventListener("datefocus", (event) => this._onGridDateFocus(event), { signal });
      calendar.addEventListener("pointerover", (event) => this._onGridPointerOver(event), { signal });
      calendar.addEventListener("pointerleave", () => this._onGridPointerLeave(), { signal });
    }
    this._bindRevalidation(calendar, signal);
    this._bindPopup(signal, this._fields[0].input.form, () => this._restoreDefault());
  }

  /** @param {DateFieldController} field @param {InputEvent} event */
  _onFieldInput(field, event) {
    // Raw text is no longer the validated canonical value: the old ISO must
    // never submit (requestSubmit/FormData can bypass blur/change).
    field.handleInput(event);
  }

  /** Single mode: an accepted activation commits the value. A programmatic
   * activateDate() commits too: it is the same activation path.
   * @param {string} date */
  _activateValue(date) {
    const field = this._singleField();
    if (!field || !isEditable(field.input)) return;
    // Close first: `close` is queued before `valuechange`, so a listener
    // that reopens the popup is never followed by a stale `close`.
    this._operate(() => {
      this.hide(false);
      this._setValue(date, { emit: true, format: true });
      this._restoreFocus();
    });
  }

  /**
   * Range mode: only a grid interaction drives the shared surface. A
   * programmatic activateDate() checks availability and the veto, and the
   * application then writes `range` itself (DECISIONS D9).
   * @param {string} date @param {"user" | "api"} origin
   */
  _activateRange(date, origin) {
    const calendar = this._calendar;
    if (origin !== "user" || !this._rangeMode() || !calendar) return;
    const editable = (/** @type {"start" | "end"} */ bound) => this._boundEditable(bound);
    // Click and keyboard share this one machine.
    const result = projectRange(this._rangeState(), date, editable);
    if (result.status === "refused") {
      calendar.dispatchEvent(
        new CustomEvent("dateinvalid", {
          detail: { date, state: calendar.getDateState(date) },
          bubbles: true,
        }),
      );
      return;
    }
    // Close first, as in single mode: `close` precedes `rangechange`.
    const close = result.close || result.status === "complete";
    this._operate(() => {
      if (close) this.hide(false);
      this._applyRangeTransition(result);
      if (close) this._focusField(result.endpoint);
    });
  }

  /**
   * Point the shared calendar at one range bound.
   * @param {"start" | "end"} endpoint
   */
  _activateRangeEndpoint(endpoint) {
    const calendar = this._calendar;
    if (!this._rangeMode() || !calendar) return;
    this._activeEndpoint = endpoint;
    const target = this._fields[endpoint === "end" ? 1 : 0]?.canonical || todayISO();
    calendar.display = monthKey(target);
    // Roving-focus target only: `focusedDate` without a DOM focus move emits no
    // `datefocus`, so pointing the calendar at a bound never previews anything.
    calendar.focusedDate = target;
    this._clearPreview();
  }

  /**
   * A trigger press opens the popup. On an open popup, keyboard activation
   * (detail 0) moves into the grid instead of toggling it shut: under the
   * default open-on-focus the popup is already open when Tab reaches the
   * trigger, and Escape keeps closing it. In range mode a press on the other
   * bound's trigger is a local switch that repoints the popup; only a press on
   * the active bound toggles it shut.
   * @param {DateFieldController} field
   * @param {MouseEvent} event
   */
  _onTriggerClick(field, event) {
    const { endpoint } = field;
    if (!this._open) {
      this._showFrom(field);
      return;
    }
    if (event.detail === 0) {
      if (endpoint) this._activateRangeEndpoint(endpoint);
      // Chromium drops script-initiated focus changes during keydown dispatch.
      this._defer(() => this._calendar?.focusGrid());
      return;
    }
    if (endpoint && endpoint !== this._activeEndpoint) {
      this._activateRangeEndpoint(endpoint);
      return;
    }
    this.hide(false);
  }

  /**
   * ArrowDown on a trigger opens the popup and drops into the grid, like the
   * field itself (Enter/Space go through the click path). Needed because focus
   * returns to the trigger that opened the popover.
   * @param {DateFieldController} field
   * @param {KeyboardEvent} event
   */
  _onTriggerKeyDown(field, event) {
    if (event.key !== "ArrowDown") return;
    event.preventDefault();
    if (!this._open) {
      this._showFrom(field);
      return;
    }
    if (field.endpoint) this._activateRangeEndpoint(field.endpoint);
    // Chromium drops script-initiated focus changes during keydown dispatch.
    this._defer(() => this._calendar?.focusGrid());
  }

  /** Open from a trigger: a range opens on its bound, a single picker
   * returns focus to the trigger on close (popover convention).
   * @param {DateFieldController} field */
  _showFrom(field) {
    if (field.endpoint) this.show({ endpoint: field.endpoint });
    else this.show({ returnFocus: field.button ?? undefined });
  }

  /** @param {"" | "start" | "end"} endpoint @param {KeyboardEvent} event */
  _onFieldKeyDown(endpoint, event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (endpoint) this._activeEndpoint = endpoint;
      if (this._open) {
        // Chromium drops script-initiated focus changes made during keydown
        // dispatch; defer to a macrotask so the grid can take keyboard focus.
        this._defer(() => this._calendar?.focusGrid());
      } else {
        this.show();
      }
    } else if (event.key === "Escape" && this._open) {
      event.preventDefault();
      this.hide(false);
    }
  }

  /** @param {"" | "start" | "end"} endpoint @param {FocusEvent} event */
  _onFieldFocus(endpoint, event) {
    if (endpoint) this._activeEndpoint = endpoint;
    // Opening on focus never steals focus: the user can start typing
    // immediately (DECISIONS D4). Programmatic focus restores are guarded
    // through _suppressFocusOpen and the relatedTarget containment check.
    if (!this.openOnFocus || this._suppressFocusOpen) return;
    const related = event.relatedTarget;
    if (related instanceof Node && this.contains(related)) return;
    if (!this._open) this.show({ moveFocus: false });
  }

  /** Whether one bound can receive a user pick right now.
   * @param {"start" | "end"} bound */
  _boundEditable(bound) {
    const field = this._fields[bound === "end" ? 1 : 0];
    return field != null && isEditable(field.input);
  }

  /**
   * Single write path for a calendar-driven range change. Both fields are
   * synchronized before anything is announced, because one transition can move
   * both bounds at once (`10` then `5` commits `start 10 -> 5` together with
   * `end "" -> 10`); writing bound by bound would expose an intermediate
   * inverted pair. Synthetic `input`/`change` stay on the bounds that moved.
   * The fields hold the pair, the picker the bound the workflow moved to.
   * @param {import("./date-range.js").RangeTransition} transition
   */
  _applyRangeTransition(transition) {
    const fields = this._fields;
    if (!this._rangeMode() || transition.status === "refused") return;
    this._activeEndpoint = transition.activeEndpoint;
    /** @type {import("./date-field.js").DateFieldController[]} */
    const moved = [];
    for (const which of transition.changedEndpoints) {
      const field = fields[which === "end" ? 1 : 0];
      const next = which === "end" ? transition.range.end : transition.range.start;
      if (!field || field.canonical === next) continue;
      field.setCanonical(next, { format: true });
      moved.push(field);
    }
    this._syncHighlight();
    this._refreshButtonLabel();
    this._blameOrder(transition.endpoint);
    if (!moved.length) return;
    this._emitRangeChange();
    for (const field of moved) {
      this._notify(field.input, new Event("input", { bubbles: true }));
      this._notify(field.input, new Event("change", { bubbles: true }));
    }
  }

  /**
   * Project a candidate date onto the calendar band. Purely visual: no
   * `rangechange`, no field write, no validation and no source request — the
   * projection reads the month state already loaded, and the real availability
   * check still runs on commit.
   * @param {string} date
   */
  _setPreview(date) {
    const calendar = this._calendar;
    if (!calendar || !this._rangeMode() || !this._open) return;
    // Same decision as the activation (§11.1): a day that is disabled, or whose
    // month is not loaded yet, must not promise a band the pick would not commit.
    const candidate = isDate(date) && calendar._availability(date) === "enabled" ? date : "";
    // pointerover bubbles from cell children; a repeated candidate repaints
    // nothing, because the calendar only writes what changed.
    const preview = candidate
      ? previewRange(this._rangeState(), candidate, (bound) => this._boundEditable(bound))
      : null;
    if (!preview) {
      this._clearPreview();
      return;
    }
    this._previewDate = candidate;
    calendar.toggleAttribute("data-range-preview", true);
    calendar.highlightedRange = preview;
  }

  /** Drop the projection and put the committed range back on the band. */
  _clearPreview() {
    if (!this._previewDate) return;
    this._syncHighlight();
  }

  /** @param {Event} event */
  _onGridDateFocus(event) {
    // The keyboard candidate is the cell that actually took focus, so Enter
    // commits exactly what the roving focus was previewing.
    const date = /** @type {CustomEvent} */ (event).detail?.date;
    if (isDate(date)) this._setPreview(date);
  }

  /**
   * Hover candidate. `focusedDate` stays the keyboard target only: pointer
   * hover never moves it, it just feeds the same projection.
   * @param {Event} event
   */
  _onGridPointerOver(event) {
    const pointer = /** @type {PointerEvent} */ (event);
    if (pointer.pointerType === "touch") return;
    this._setPreview(this._cellDate(pointer.target));
  }

  _onGridPointerLeave() {
    this._clearPreview();
  }

  /** @param {EventTarget | null} target @returns {string} */
  _cellDate(target) {
    const cell = target instanceof Element ? target.closest(".dp-day[data-date]") : null;
    const date = cell?.getAttribute("data-date") || "";
    return isDate(date) ? date : "";
  }

  /** @param {KeyboardEvent} event */
  _onEscape(event) {
    if (event.key === "Escape" && this._open) {
      event.preventDefault();
      event.stopPropagation();
      this.hide(true);
    }
  }

  _syncCalendarOptions() {
    const calendar = this._calendar;
    const panel = this._panel;
    if (!calendar) return;
    calendar.locale = this.locale;
    calendar.min = this.min;
    calendar.max = this.max;
    calendar.monthFormat = this.monthFormat;
    calendar.controlClasses = this._controlClasses;
    calendar.messages = this._messages;
    calendar.source = this._source;
    calendar.dateState = this._dateState;
    calendar.renderDay = this._renderDay;
    calendar.isDateDisabled = this._isDateDisabled;
    const value = this._singleField()?.canonical;
    if (value) calendar._syncHostValue(value);
    if (panel) panel.setAttribute("aria-label", this.messages.calendar);
  }

  _refreshLocale() {
    const hint = this._formatHint;
    if (!hint) return;
    for (const field of this._fields) field.setLocale(this.locale);
    hint.textContent = `${this.messages.formatHint}: ${this._fields[0].placeholder}`;
    this._refreshButtonLabel();
  }

  /** Each trigger names its action and its field's date; in range mode the
   * bound label is what tells two otherwise identical triggers apart. */
  _refreshButtonLabel() {
    const messages = this.messages;
    for (const field of this._fields) {
      const value = field.canonical;
      const prefix = value ? messages.changeDate : messages.chooseDate;
      const suffix = value ? `, ${formatLongDate(value, this.locale)}` : "";
      const bound = field.endpoint
        ? `, ${field.endpoint === "end" ? messages.rangeEnd : messages.rangeStart}`
        : "";
      field.setTriggerLabel(`${prefix}${suffix}${bound}`);
    }
  }

  /** While detached the attribute is the only holder of the value, so a
   * clear is written as `value=""`, which the next connection adopts; an
   * enhanced picker removes the attribute instead. @param {string} value */
  _reflectValue(value) {
    this._reflecting = true;
    if (value || !this._session) this.setAttribute("value", value);
    else this.removeAttribute("value");
    this._reflecting = false;
  }

  /** `emit` adds the synthetic `input`/`change`; `notify: false` (adoption at
   * connect) dispatches nothing at all.
   * @param {string} value @param {{emit?:boolean,format?:boolean,reflect?:boolean,moveDisplay?:boolean,notify?:boolean}} [options] */
  _setValue(value, options = {}) {
    if (value && !isDate(value)) throw new TypeError(`Invalid date-picker value: ${value}`);
    const next = value || "";
    const previous = this._currentValue();
    if (options.reflect !== false) this._reflectValue(next);
    const field = this._singleField();
    field?.setCanonical(next, { format: options.format !== false });
    if (this._calendar) {
      this._calendar._syncHostValue(next);
      // A background revalidation keeps the user's visible month and keyboard
      // target; only an explicit commit re-homes them onto the value.
      if (next && options.moveDisplay !== false) this._calendar.focusedDate = next;
    }
    this._refreshButtonLabel();
    if (previous !== next && options.notify !== false) {
      this._notify(this, new CustomEvent("valuechange", { detail: { value: next }, bubbles: true }));
      if (options.emit && field) {
        this._notify(field.input, new Event("input", { bubbles: true }));
        this._notify(field.input, new Event("change", { bubbles: true }));
      }
    }
  }

  /**
   * Calendar-backed availability injected into the field controllers, read
   * synchronously from the data already loaded (§11.1). Bounds and business
   * rules are different answers: the user can fix a bound, not a rule.
   * @param {string} date
   * @returns {{status: "enabled" | "disabled" | "unknown", code?: import("./date-field.js").ValidityCode}}
   */
  _availabilityOf(date) {
    const calendar = this._calendar;
    if (!calendar) return { status: "enabled" };
    const status = calendar._availability(date);
    if (status !== "disabled") return { status };
    const outsideBounds =
      Boolean(calendar.min && compareDates(date, calendar.min) < 0) ||
      Boolean(calendar.max && compareDates(date, calendar.max) > 0);
    return { status, code: outsideBounds ? "outOfRangeDate" : "unavailableDate" };
  }

  /**
   * Commit one field and apply the outcome in the same synchronous step.
   * A user commit re-homes the calendar on the typed month and requests the
   * load of a pending date; a revalidation does neither.
   * @param {DateFieldController} field
   * @param {{user?: boolean, unknown?: "pending" | "unavailable"}} [options]
   */
  _commitEntry(field, options = {}) {
    const which = field.endpoint;
    const result = field.commit(options);
    const calendar = this._calendar;
    if (options.user && result.date && calendar) {
      const display = monthKey(result.date);
      if (calendar.display !== display) calendar.display = display;
      if (result.status === "pending") void calendar.ensureDate(result.date);
    }
    if (result.status !== "ok" && result.status !== "clear") return;
    const value = result.value || "";
    const format = result.status === "ok";
    // Typed commits keep native input/change only; synthetic events are
    // reserved for calendar-driven changes (no native input event occurred).
    if (which) this._setBound(which, value, { format });
    else this._setValue(value, { format, moveDisplay: options.user === true });
  }

  /** Commit a field's text on blur/change, if it needs one.
   * @param {DateFieldController} field */
  _commitTyped(field) {
    if (field.isDirty) this._commitEntry(field, { user: true });
  }

  /**
   * Revalidate the current state after a load (§11.1): a pending field
   * re-commits its current text, a committed value is rechecked, a draft the
   * user is still editing is left alone. Nothing here requests a load, so a
   * failing source cannot cause a retry loop.
   * @param {{start: string, end: string}} [failed] range of a load that failed
   */
  _revalidateCurrent(failed) {
    for (const field of this._fields) {
      if (field.status === "pending") {
        const date = field.draftDate();
        const lost = Boolean(
          failed && date && compareDates(date, failed.start) >= 0 && compareDates(date, failed.end) <= 0,
        );
        this._commitEntry(field, { unknown: lost ? "unavailable" : "pending" });
      } else {
        field.recheck();
      }
    }
  }

  /** @param {DateCalendarElement} calendar @param {AbortSignal} signal */
  _bindRevalidation(calendar, signal) {
    calendar.addEventListener("dateloadend", () => this._revalidateCurrent(), { signal });
    calendar.addEventListener(
      "dateloaderror",
      (event) => this._revalidateCurrent(/** @type {CustomEvent} */ (event).detail),
      { signal },
    );
  }

  /** @param {"start" | "end"} which @param {string} value
   * @param {{emit?:boolean, format?:boolean, user?:boolean}} [options] @returns {boolean} */
  _setBound(which, value, options = {}) {
    const field = this._fields[which === "end" ? 1 : 0];
    if (!this._rangeMode() || !field) return false;
    // User initiated picks must respect disabled/readonly bounds; reset,
    // explicit validation and programmatic assignments keep their own path.
    if (options.user === true && !isEditable(field.input)) return false;
    const next = value || "";
    const previous = field.canonical;
    field.setCanonical(next, { format: options.format !== false });
    const changed = previous !== next;
    if (changed) {
      this._syncHighlight();
      this._refreshButtonLabel();
    }
    // Validity is part of the result: settle it before notifying.
    this._blameOrder(which);
    if (changed) {
      this._emitRangeChange();
      if (options.emit) {
        this._notify(field.input, new Event("input", { bubbles: true }));
        this._notify(field.input, new Event("change", { bubbles: true }));
      }
    }
    return changed;
  }

  /** Atomic pair update: canonical + visible + hidden before one event.
   * @param {string} start @param {string} end @param {{emit?:boolean, format?:boolean}} [options] */
  _setRange(start, end, options = {}) {
    if (!this._rangeMode()) return;
    this._fields[0].setCanonical(start || "", { format: options.format !== false });
    this._fields[1].setCanonical(end || "", { format: options.format !== false });
    this._syncHighlight();
    this._refreshButtonLabel();
    this._blameOrder("end");
    if (options.emit !== false) this._emitRangeChange();
  }

  _emitRangeChange() {
    this._notify(this, new CustomEvent("rangechange", { detail: this._rangeValue(), bubbles: true }));
  }

  /** Put the committed range back on the calendar band, dropping any
   * projection currently shown over it. */
  _syncHighlight() {
    if (!this._calendar || !this._rangeMode()) return;
    this._previewDate = "";
    this._calendar.removeAttribute("data-range-preview");
    // An inverted or start-less pair shows no misleading band.
    this._calendar.highlightedRange = displayableRange(this._rangeValue());
  }

  /**
   * Cross-bound validity: an inverted pair is blamed on the bound modified
   * last, and both fields re-project, so the other bound loses a stale order
   * error but never its own parse or availability error.
   * @param {"start" | "end"} which
   */
  _blameOrder(which) {
    this._orderOwner = which;
    for (const field of this._fields) field.project();
  }

  /** The order error of one field: only the blamed bound of an inverted pair.
   * @param {DateFieldController} field
   * @returns {import("./date-field.js").ValidityCode | ""} */
  _orderError(field) {
    if (!field.endpoint || field.endpoint !== this._orderOwner) return "";
    const [start, end] = this._fields;
    if (!start?.canonical || !end?.canonical || compareDates(end.canonical, start.canonical) >= 0) return "";
    return field.endpoint === "end" ? "rangeOrderEnd" : "rangeOrderStart";
  }

  /**
   * Single-mode from/to order on the shared date: `start <= end`.
   * The order error is attributed to the bound that was just modified; the
   * other bound only loses a stale order error, never its native validity.
   * Missing, empty or disabled times fall back to no order constraint: times
   * are never implicitly required. Equality stays valid (duration rules are
   * application-owned).
   * @param {"start" | "end"} which
   */
  _revalidateTimeOrder(which) {
    const [startInput, endInput] = this._timeFields;
    /** @type {["start", "end"]} */
    const bounds = ["start", "end"];
    const inputs = [startInput, endInput];
    const startValue = startInput && !startInput.matches(":disabled") ? startInput.value.trim() : "";
    const endValue = endInput && !endInput.matches(":disabled") ? endInput.value.trim() : "";
    const inverted =
      Boolean(startInput && endInput && startValue && endValue) &&
      isTime(startValue) &&
      isTime(endValue) &&
      compareTimes(endValue, startValue) < 0;
    for (const [index, bound] of bounds.entries()) {
      const input = inputs[index];
      if (!input) continue;
      const message = bound === "end" ? this.messages.rangeOrderEnd : this.messages.rangeOrderStart;
      const shouldHaveOrder = inverted && bound === which;
      if (shouldHaveOrder) {
        setInputValidity(input, message, { announce: true });
        this._timeOrderOwned.add(input);
      } else if (this._timeOrderOwned.has(input)) {
        setInputValidity(input, "");
        this._timeOrderOwned.delete(input);
      }
    }
  }

  _clearTimeOrderValidity() {
    for (const input of this._timeOrderOwned) setInputValidity(input, "");
    this._timeOrderOwned.clear();
  }

  /**
   * Run one operation (§11.2): every state change and projection inside
   * `work` happens first, then its notifications are dispatched in order.
   * Nothing from the operation runs after them, so a listener's write is the
   * last word: a queued notification that carries a value no longer current
   * (a listener assigned another one, and notified it) is dropped. A nested
   * call joins the running operation.
   * @param {() => void} work
   */
  _operate(work) {
    if (this._notifications) {
      work();
      return;
    }
    /** @type {[EventTarget, Event][]} */
    const queue = [];
    this._notifications = queue;
    try {
      work();
    } finally {
      this._notifications = null;
    }
    for (const [target, event] of queue) if (this._isCurrent(event)) target.dispatchEvent(event);
  }

  /** Whether a queued notification still describes the current state. Only
   * `valuechange`/`rangechange` carry a value; `input`/`change` listeners read
   * the field itself. @param {Event} event */
  _isCurrent(event) {
    if (!(event instanceof CustomEvent)) return true;
    if (event.type === "valuechange") return event.detail.value === this._currentValue();
    if (event.type === "rangechange") {
      const range = this._rangeValue();
      return range.start === event.detail.start && range.end === event.detail.end;
    }
    return true;
  }

  /** Dispatch a notification now, or after the running operation.
   * @param {EventTarget} target @param {Event} event */
  _notify(target, event) {
    if (this._notifications) this._notifications.push([target, event]);
    else target.dispatchEvent(event);
  }

  /** Run a timer only while the connection that scheduled it remains active.
   * @param {() => void} callback */
  _defer(callback) {
    const session = this._session;
    if (!session) return;
    setTimeout(guard(session.signal, callback), 0);
  }

  /** Recommit the whole picker from the native defaults a form reset restored. */
  _restoreDefault() {
    const [first, second] = this._fields.map((field) => field.restoreDefault());
    if (this._rangeMode()) this._setRange(first, second || "");
    else this._setValue(first, { emit: false, format: true });
    // The value, or the range start.
    const target = this._fields[0]?.canonical || todayISO();
    if (this._calendar) {
      this._calendar.display = monthKey(target);
      this._calendar.focusedDate = target;
    }
    void this.validate();
  }

  /** @param {"start" | "end"} which */
  _focusField(which) {
    const index = which === "end" ? 1 : 0;
    const input = this._fields[index]?.input;
    if (input) this._deferFocus(input);
  }

  /** Restore focus to the control that opened the popover (single mode). */
  _restoreFocus() {
    const target = this._returnFocus;
    this._returnFocus = null;
    if (!(target instanceof HTMLElement) || !target.isConnected || target.matches(":disabled")) return;
    this._deferFocus(target);
  }

  /**
   * Move focus once the operation is over. focus() must not run synchronously
   * from a keydown handler (Chromium drops focus changes there) and must not
   * re-open the popover under the default open-on-focus, so it is deferred
   * with _suppressFocusOpen active. Being deferred, it runs after the
   * operation's notifications, so it yields to them (§11.2): a newer request
   * or an opening replaces it, and a focus the application moved outside the
   * popup (a listener advancing to the next field) is kept. Only a focus
   * still in the closed popup, or lost to `<body>`, is restored.
   * @param {HTMLElement} target
   */
  _deferFocus(target) {
    const request = {};
    this._focusRequest = request;
    this._suppressFocusOpen = true;
    this._defer(() => {
      const current = this._focusRequest === request;
      if (current) this._focusRequest = null;
      const active = this.ownerDocument.activeElement;
      const lost = !active || active === this.ownerDocument.body || Boolean(this._panel?.contains(active));
      if (current && lost) target.focus();
      if (!this._focusRequest) this._suppressFocusOpen = false;
    });
  }

  /** The bound to open on or return to: the active one (it moves after a
   * first pick), else the other one, if editable.
   * @returns {"" | "start" | "end"} */
  _resolveRangeEndpoint() {
    if (!this._rangeMode()) return "";
    const preferred = this._activeEndpoint || "start";
    if (this._boundEditable(preferred)) return preferred;
    const alternative = preferred === "end" ? "start" : "end";
    return this._boundEditable(alternative) ? alternative : "";
  }

  /** @public */
  async validate() {
    const fields = this._fields;
    if (!fields.length) {
      const dateInputs = this.hasAttribute("range")
        ? this.querySelectorAll(":scope > input[data-range-start], :scope > input[data-range-end]")
        : [this.querySelector(SINGLE_DATE_INPUT_SELECTOR)].filter(Boolean);
      const timeInputs = this.querySelectorAll(
        ":scope > input[type=time][data-time-start], :scope > input[type=time][data-time-end]",
      );
      return [...dateInputs, ...timeInputs].every(
        (candidate) => candidate instanceof HTMLInputElement && candidate.checkValidity(),
      );
    }
    const inputs = [...fields.map((field) => field.input), ...this._timeFields];
    const nativeValidity = () => inputs.every((input) => input?.checkValidity() ?? true);
    const session = this._session;
    // Commit what the user edited; an untouched application value is only
    // rechecked and keeps its hidden ISO (§11.1).
    for (const field of fields) {
      if (field.isDirty) this._commitEntry(field);
      else field.recheck();
    }
    // Wait for every date still unknown, one month at a time: the calendar
    // runs one load at a time and a newer load cancels the older one.
    const calendar = this._calendar;
    for (const date of this._unknownDates()) {
      await calendar?.ensureDate(date);
      // Disconnected meanwhile: read, never write into a rebuilt instance.
      if (!session || session.signal.aborted) return nativeValidity();
    }
    // Nothing decided before the wait is applied: re-read the current state.
    this._revalidateCurrent();
    // A programmatic time change resyncs here. The date order needs nothing:
    // its projection is always current, and blamed on the bound modified last.
    if (!this._rangeMode()) {
      this._revalidateTimeOrder("start");
      this._revalidateTimeOrder("end");
    }
    return nativeValidity();
  }

  /** Dates whose availability is still unknown, one per month: a pending
   * draft, or a trusted value whose month is not loaded. @returns {string[]} */
  _unknownDates() {
    const calendar = this._calendar;
    if (!calendar) return [];
    /** @type {string[]} */
    const dates = [];
    for (const field of this._fields) {
      if (field.input.matches(":disabled")) continue;
      const date =
        field.status === "pending" ? field.draftDate() : field.status === "clean" ? field.canonical : "";
      if (!date || calendar._availability(date) !== "unknown") continue;
      if (!dates.some((other) => monthKey(other) === monthKey(date))) dates.push(date);
    }
    return dates;
  }

  /** @public @param {{moveFocus?:boolean, endpoint?:"start"|"end", returnFocus?:HTMLElement}} [options] */
  show(options = {}) {
    const panel = this._panel;
    const calendar = this._calendar;
    if (!panel || !calendar || !this._fields.length || this._open) return;
    const single = this._singleField();
    if (!single) {
      const endpoint = options.endpoint || this._resolveRangeEndpoint();
      if (!endpoint) return;
      this._activateRangeEndpoint(endpoint);
    } else {
      const input = single.input;
      if (!isEditable(input)) return;
      const target = single.canonical || single.parse(input.value) || todayISO();
      calendar.display = monthKey(target);
      calendar.focusedDate = target;
      // Popover convention: closing returns focus to the control that opened.
      this._returnFocus = options.returnFocus instanceof HTMLElement ? options.returnFocus : input;
    }
    panel.showPopover();
    this._open = true;
    // An opening supersedes a focus restore still pending from a close.
    this._focusRequest = null;
    this._setExpanded(true);
    // Freeze the explicitly configured coordinate space once per opening: a
    // change made while open takes effect on the next opening, never the
    // current one.
    const coordinateSpace = this.coordinateSpace;
    const placement = this.placement;
    // The date field includes its overlaid trigger, but excludes time companions.
    // Range mode keeps the shared surface anchored to the pair of date fields.
    /** @type {Element} */
    const reference = single?.input ?? this;
    panel.style.position = coordinateSpace === "document" ? "absolute" : "fixed";
    const position = () =>
      reposition(reference, panel, {
        placement,
        distance: 4,
        shiftPadding: 8,
        coordinateSpace,
      });
    position();
    this._stopTracking = autoUpdate(reference, panel, position);
    if (options.moveFocus !== false) {
      const session = this._session;
      if (session) queueMicrotask(guard(session.signal, () => calendar.focusGrid()));
    }
    this._notify(this, new Event("open", { bubbles: true }));
  }

  /** @param {boolean} expanded */
  _setExpanded(expanded) {
    for (const field of this._fields) field.setExpanded(expanded);
  }

  /** @public @param {boolean} [restoreFocus] */
  hide(restoreFocus = false) {
    if (!this._panel || !this._open) return;
    this._stopTracking?.();
    this._stopTracking = null;
    try {
      this._panel.hidePopover();
    } catch {
      // Already hidden by the UA.
    }
    this._open = false;
    this._setExpanded(false);
    this._syncHighlight();
    if (restoreFocus) {
      if (this._rangeMode()) {
        // Range owns a workflow: after a first pick the active bound moved, so
        // focus follows the bound rather than the original trigger.
        const endpoint = this._resolveRangeEndpoint();
        if (endpoint) this._focusField(endpoint);
      } else {
        this._restoreFocus();
      }
    }
    this._notify(this, new Event("close", { bubbles: true }));
  }
}
