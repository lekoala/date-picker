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

  #reflecting = false;
  /** Enhanced date fields: one, or the start and end bounds in range mode. @type {DateFieldController[]} */
  #fields = [];
  /** Range bound the next pick targets: the fields hold the pair, the
   * picker only which bound the workflow is on. @type {"" | "start" | "end"} */
  #activeEndpoint = "";
  /** Range bound an inverted pair is blamed on: the one modified last. @type {"" | "start" | "end"} */
  #orderOwner = "";
  /** Native time companions, [start, end]. @type {[HTMLInputElement | null, HTMLInputElement | null]} */
  #timeFields = [null, null];
  /** Time inputs currently holding our order error. @type {Set<HTMLInputElement>} */
  #timeOrderOwned = new Set();
  /** Candidate date currently projected onto the calendar band, if any. */
  #previewDate = "";
  /** Control that opened the popover, so single mode can restore focus to it.
   * @type {HTMLElement | null} */
  #returnFocus = null;
  /** @type {HTMLDivElement | null} */
  #panel = null;
  /** @type {DateCalendarElement | null} */
  #calendar = null;
  /** @type {HTMLSpanElement | null} */
  #formatHint = null;
  /** Connection lifetime token, and the readiness gate: it exists only while
   * the element is enhanced. Captured by every async operation. @type {AbortController | null} */
  #session = null;
  /** @type {(() => void) | null} */
  #stopTracking = null;
  #open = false;
  #suppressFocusOpen = false;
  /** Notifications of the running operation, dispatched once it is final (§11.2). @type {[EventTarget, Event][] | null} */
  #notifications = null;
  /** Current deferred focus request; a newer request or an opening replaces it. @type {object | null} */
  #focusRequest = null;
  /** @type {typeof import("./messages.js").DEFAULT_MESSAGES | null} */
  #messages = null;
  /** @type {Partial<import("./control-classes.js").ControlClasses> | null} */
  #controlClasses = null;
  /** @type {(() => void) | null} */
  #stopDefaultMessages = null;
  /** @type {import("./date-calendar.js").DateSource | null} */
  #source = null;
  /** @type {import("./date-calendar.js").DateStateResolver | null} */
  #dateState = null;
  /** @type {import("./date-calendar.js").DayRenderer | null} */
  #renderDay = null;
  /** @type {import("./date-calendar.js").DateDisabledPredicate | null} */
  #isDateDisabled = null;
  /** Public picker coordinate-space request. @type {"viewport" | "document"} */
  #coordinateSpace = "viewport";
  /** Revision of value writes, used to tell whether one happened after a reset started. */
  #valueRevision = 0;
  /** Deferred reset restoration period shared by every reset before it finalizes.
   * Cancellation belongs to each attempt, while interruption and load failures belong to the period.
   * @type {{requests: {event: Event, revision: number}[], interrupted: boolean, failed: {start: string, end: string}[]} | null} */
  #resetPeriod = null;

  /** Whether this picker is enhanced as a range: its fields drive bounds. */
  #rangeMode() {
    return Boolean(this.#fields[0]?.endpoint);
  }

  /** The field of a single picker, or null (range mode, or not enhanced). */
  #singleField() {
    const field = this.#fields[0];
    return field && !field.endpoint ? field : null;
  }

  /**
   * Single-mode value. Once enhanced the field is the only authority; before
   * connection and while detached, the reflected `value` attribute holds the
   * assignment (and is read back at connect).
   */
  #currentValue() {
    const field = this.#singleField();
    if (field) return field.canonical;
    const attribute = this.getAttribute("value") || "";
    return isDate(attribute) ? attribute : "";
  }

  /** The range pair, read from the bound fields. @returns {{start: string, end: string}} */
  #rangeValue() {
    return { start: this.#fields[0]?.canonical || "", end: this.#fields[1]?.canonical || "" };
  }

  /** Input of the range machine. @returns {import("./date-range.js").RangeState} */
  #rangeState() {
    return { ...this.#rangeValue(), activeEndpoint: this.#activeEndpoint };
  }

  connectedCallback() {
    if (this.#session) return;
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
    this.#normalizeAttributes();
    // A refused structure (missing input) leaves the authored fields native and
    // creates no session.
    const inputs = this.hasAttribute("range") ? this.#rangeInputs() : this.#singleInput();
    if (!inputs) return;
    this.#session = createSession();
    const range = inputs.length === 2;
    if (!range) this.#discoverTimeFields();
    this.#fields = inputs.map((input, index) => {
      const endpoint = range ? (index === 1 ? "end" : "start") : "";
      const field = new DateFieldController(input, {
        messages: this.messages,
        locale: this.locale,
        endpoint,
      });
      this.#configureField(field);
      field.onAttributesChanged = () => {
        this.#syncFields();
        // A field re-enabled while pending re-reads the availability loaded meanwhile.
        this.#revalidateCurrent();
      };
      field.availability = (date) => this.#availabilityOf(date);
      field.orderError = () => this.#orderError(field);
      field.setupFormValue();
      return field;
    });
    this.#build();
    this.#syncFields();
    this.#bind();
    this.#initializeCalendarOptions();
    if (range) this.#adoptInitialRange();
    else this.#adoptInitialValue();
    // The range setter requires the controller created above.
    upgradeProperties(this, ["value", "range"]);
    this.#stopDefaultMessages = subscribeDefaultMessages(() => {
      if (this.#messages === null) this.#refreshMessages();
    });
    // Applying the initial value clears custom validity; check it against
    // min/max/isDateDisabled/source like any later constraint change.
    void this.validate();
  }

  /** Establish the canonical connect-time state: invalid constraints are
   * dropped here, not rewritten while the element is detached. */
  #normalizeAttributes() {
    const value = this.getAttribute("value");
    if (value && !isDate(value)) this.removeAttribute("value");
    for (const name of ["min", "max"]) {
      const raw = this.getAttribute(name);
      if (raw && !isDate(raw)) this.removeAttribute(name);
    }
  }

  /** @returns {HTMLInputElement[] | null} */
  #singleInput() {
    const input = this.querySelector(SINGLE_DATE_INPUT_SELECTOR);
    if (input instanceof HTMLInputElement) return [input];
    console.warn("<date-picker> expects a direct child text input");
    return null;
  }

  /** @returns {HTMLInputElement[] | null} */
  #rangeInputs() {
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
  #adoptInitialValue() {
    const field = this.#fields[0];
    const text = field.input.value;
    const attribute = this.getAttribute("value");
    const parsed = isDate(text) ? text : field.parse(text);
    if (attribute !== null) this.#setValue(attribute, { format: true, notify: false });
    else if (!text) this.#setValue("", { format: false, notify: false });
    else if (parsed) this.#setValue(parsed, { format: true, notify: false });
    else field.setDraft(text);

    // Native form reset restores control defaultValues, then #restoreDefault()
    // recommits the canonical value from them. Only when enhancement itself
    // supplies the initial text (picker value attr, no input value attr) does
    // that text become the default to restore.
    if (field.hidden) field.hidden.defaultValue = field.canonical;
    field.adoptDefault();
  }

  /** Range mode: each bound adopts its own input text. */
  #adoptInitialRange() {
    // Read the authored text before #setRange() reformats an unparsable one away.
    const texts = this.#fields.map((field) => field.input.value);
    const initials = texts.map((text, index) => (isDate(text) ? text : this.#fields[index].parse(text)));
    this.#setRange(initials[0] || "", initials[1] || "", { emit: false });
    for (const [index, field] of this.#fields.entries()) {
      if (texts[index].trim() && !isDate(initials[index])) field.setDraft(texts[index]);
    }
    for (const field of this.#fields) {
      if (field.hidden) field.hidden.defaultValue = field.canonical;
      field.adoptDefault();
    }
  }

  /**
   * Find optional native time companions. They stay fully native (no hidden
   * input, no field controller); the picker only coordinates from/to order.
   * A bad composition never breaks the date picker: warn and leave times alone.
   */
  #discoverTimeFields() {
    this.#timeFields = [null, null];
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
      this.#timeFields[index] = candidate;
    }
    if (this.querySelector(":scope > input[type=time]:not([data-time-start]):not([data-time-end])")) {
      console.warn("<date-picker> time inputs need [data-time-start] or [data-time-end]; ignoring it");
    }
  }

  disconnectedCallback() {
    this.#stopDefaultMessages?.();
    this.#stopDefaultMessages = null;
    // Not enhanced from here on: nothing gated on the session runs.
    const session = this.#session;
    this.#session = null;
    this.#suppressFocusOpen = false;
    this.#resetPeriod = null;
    this.hide(false);
    session?.abort();
    this.#clearTimeOrderValidity();
    this.#timeFields = [null, null];
    for (const field of this.#fields) field.teardown();
    this.#fields = [];
    this.#activeEndpoint = "";
    this.#returnFocus = null;
    this.#panel?.remove();
    this.#formatHint?.remove();
    if (this.#calendar) this.#calendar._activationHost = null;
    this.#panel = null;
    this.#calendar = null;
    this.#formatHint = null;
  }

  /** @param {string} name @param {string|null} oldValue @param {string|null} newValue */
  attributeChangedCallback(name, oldValue, newValue) {
    if (this.#reflecting || oldValue === newValue) return;
    // Attributes are prepared offline and normalized at connect: no reflection,
    // constrained sync or validation runs on a detached element.
    if (!this.#session) return;
    if (name === "value" && newValue && !isDate(newValue)) {
      this.#reflectValue(this.#currentValue());
      return;
    }
    if ((name === "min" || name === "max") && newValue && !isDate(newValue)) {
      this.removeAttribute(name);
      return;
    }
    if (name === "value") {
      if (this.#rangeMode()) return;
      if (!newValue || isDate(newValue)) {
        this.#setValue(newValue || "", { emit: false, format: true, reflect: false });
      }
      return;
    }
    if (name === "locale") {
      if (this.#calendar) this.#calendar.locale = this.locale;
      this.#refreshLocale();
      return;
    }
    if (name === "open-on-focus" || name === "placement") return;
    if (name === "month-format") {
      if (this.#calendar) this.#calendar.monthFormat = this.monthFormat;
      return;
    }
    if (name === "format-on-type") {
      this.#applyFormatOnType();
      return;
    }
    if (name === "min" || name === "max") {
      if (this.#calendar) {
        if (name === "min") this.#calendar.min = this.min;
        else this.#calendar.max = this.max;
      }
      this.#constraintsChanged();
    }
  }

  /** @public */
  get input() {
    return this.#rangeMode() ? undefined : (this.#singleField()?.input ?? null);
  }

  /** @public */
  get calendar() {
    return this.#calendar;
  }

  /** @public */
  get value() {
    return this.#rangeMode() ? undefined : this.#currentValue();
  }

  set value(value) {
    if (this.#rangeMode()) {
      throw new TypeError("value is not available in range mode; use range");
    }
    if (value && !isDate(value)) throw new TypeError(`Invalid date-picker value: ${value}`);
    this.#setValue(value || "", { emit: false, format: true });
  }

  /** @public */
  get range() {
    return this.#rangeMode() ? this.#rangeValue() : undefined;
  }

  set range(value) {
    if (!this.#rangeMode()) throw new TypeError("range is only available on <date-picker range>");
    const { start, end } = normalizeRange(value);
    this.#setRange(start, end);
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
    return this.#open;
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
    this.#controlClasses = normalizeControlClasses(value);
    if (this.#calendar) this.#calendar.controlClasses = this.#controlClasses;
  }

  /** @public @returns {typeof import("./messages.js").DEFAULT_MESSAGES} */
  get messages() {
    return this.#messages ?? getDefaultMessages();
  }

  /** @param {Partial<typeof import("./messages.js").DEFAULT_MESSAGES> | null} value */
  set messages(value) {
    this.#messages = value == null ? null : { ...getDefaultMessages(), ...value };
    if (this.#calendar) this.#calendar.messages = this.#messages;
    this.#refreshMessages();
  }

  #refreshMessages() {
    const messages = this.messages;
    // Validity follows without a revalidation: each field re-projects its
    // codes, and a time order error is rewritten in the new messages.
    for (const field of this.#fields) field.setMessages(messages);
    const timeOwner = this.#timeFields.findIndex((input) => input != null && this.#timeOrderOwned.has(input));
    if (timeOwner !== -1) this.#revalidateTimeOrder(timeOwner === 1 ? "end" : "start");
    this.#panel?.setAttribute("aria-label", messages.calendar);
    const field = this.#fields[0];
    if (this.#formatHint && field)
      this.#formatHint.textContent = `${messages.formatHint}: ${field.placeholder}`;
    this.#refreshButtonLabel();
  }

  /** @public @returns {import("./date-calendar.js").DateSource | null} */
  get source() {
    return this.#source;
  }

  set source(value) {
    const next = value || null;
    if (next === this.#source) return;
    this.#source = next;
    if (this.#calendar) this.#calendar.source = this.#source;
    if (this.#session) {
      this.#constraintsChanged();
      // The new source has not answered for the committed dates yet, and they
      // may sit outside the displayed month.
      void this.#loadUnknownDates();
    }
  }

  /** @public @returns {import("./date-calendar.js").DateStateResolver | null} */
  get dateState() {
    return this.#dateState;
  }

  set dateState(value) {
    this.#dateState = typeof value === "function" ? value : null;
    if (this.#calendar) this.#calendar.dateState = this.#dateState;
    if (this.#session) this.#constraintsChanged();
  }

  /** @public @returns {import("./date-calendar.js").DayRenderer | null} */
  get renderDay() {
    return this.#renderDay;
  }

  set renderDay(value) {
    this.#renderDay = typeof value === "function" ? value : null;
    if (this.#calendar) this.#calendar.renderDay = this.#renderDay;
  }

  /** @public @returns {import("./date-calendar.js").DateDisabledPredicate | null} */
  get isDateDisabled() {
    return this.#isDateDisabled;
  }

  set isDateDisabled(value) {
    this.#isDateDisabled = typeof value === "function" ? value : null;
    if (this.#calendar) this.#calendar.isDateDisabled = this.#isDateDisabled;
    if (this.#session) this.#constraintsChanged();
  }

  /** @public JS-only coordinate-space policy: "viewport" by default, "document" as an explicit opt-in; a change made while open applies to the next opening only. @returns {"viewport" | "document"} */
  get coordinateSpace() {
    return this.#coordinateSpace;
  }

  set coordinateSpace(value) {
    this.#coordinateSpace = value === "document" ? "document" : "viewport";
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
  #configureField(field) {
    field.setFormatOnType(this.formatOnType);
  }

  #applyFormatOnType() {
    for (const field of this.#fields) this.#configureField(field);
  }

  /** Follow the fields' native state (hidden field, trigger); an open popup
   * whose active field can no longer be edited closes. */
  #syncFields() {
    for (const field of this.#fields) field.syncInputState();
    const active = this.#fields[this.#activeEndpoint === "end" ? 1 : 0];
    if (this.#open && active && !isEditable(active.input)) this.hide(false);
  }

  /** Build the popup once and attach every field to it: each becomes a
   * combobox with its own trigger, inserted right after it. */
  #build() {
    const id = `date-picker-${++uid}`;
    const panelId = `${id}-panel`;
    const hintId = `${id}-format`;
    for (const field of this.#fields) field.attachPopup(panelId, hintId);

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

    this.#panel = panel;
    this.#calendar = calendar;
    this.#formatHint = hint;
    this.#refreshLocale();
    this.#refreshButtonLabel();
  }

  /**
   * A reset of the picker's form restores the whole picker (both bounds in
   * range mode), once the browser has restored the native defaults. The form
   * is the one read at connect (§11.3). A cancelled reset restores nothing.
   * @param {AbortSignal} signal
   * @param {HTMLFormElement | null} form
   */
  #bindPopup(signal, form) {
    this.ownerDocument.addEventListener(
      "pointerdown",
      (event) => {
        if (!this.#open || event.composedPath().includes(this)) return;
        this.hide(false);
      },
      { capture: true, signal },
    );
    const root = form?.getRootNode();
    // Reset is not composed: inside a shadow root it never reaches the window.
    // In a document, the window listener is still the earliest capture point,
    // so even a write made by the first form listener is recognized as newer.
    const resetTarget = root instanceof ShadowRoot ? root : form?.ownerDocument.defaultView;
    resetTarget?.addEventListener(
      "reset",
      (event) => {
        if (event.target !== form) return;
        // Native default restoration runs after the event, so the restore must
        // wait for a later task: a real activation can run microtasks between
        // listeners. Every reset before that finalization belongs to one
        // restoration period. While it is pending, a load end must not commit
        // a draft the reset is about to replace.
        const request = { event, revision: this.#valueRevision };
        const existing = this.#resetPeriod;
        const period = existing || { requests: [], interrupted: false, failed: [] };
        if (!existing) {
          this.#resetPeriod = period;
          this.#defer(() => this.#finishResetPeriod(period));
        }
        period.requests.push(request);
      },
      { capture: true, signal },
    );
    this.addEventListener("keydown", (event) => this.#onEscape(event), { signal });
  }

  /** Finish the one deferred restoration period after native reset processing.
   * The newest accepted reset is authoritative for the native default; cancelled
   * attempts neither replace it nor discard availability information received
   * while the period was pending. A value write newer than that accepted reset
   * is reapplied rather than overwritten by the deferred restore.
   * @param {{requests: {event: Event, revision: number}[], interrupted: boolean, failed: {start: string, end: string}[]}} period
   */
  #finishResetPeriod(period) {
    this.#resetPeriod = null;
    /** @type {number | null} */
    let acceptedRevision = null;
    for (const { event, revision } of period.requests) {
      if (!event.defaultPrevented) acceptedRevision = revision;
    }
    if (acceptedRevision !== null) {
      const newerWrite = acceptedRevision !== this.#valueRevision;
      this.#operate(() => {
        this.hide(false);
        if (newerWrite) this.#reapplyValue();
        else this.#restoreDefault();
      });
    }
    // Cancellation itself neither restores nor commits anything. Finish only
    // revalidation the pending period actually interrupted, with every load
    // failure observed meanwhile still available to its availability decision.
    if (period.interrupted) this.#revalidateCurrent(period.failed);
  }

  #bind() {
    const calendar = this.#calendar;
    const session = this.#session;
    if (!calendar || !session) return;
    const { signal } = session;

    for (const field of this.#fields) {
      const { input, button, endpoint } = field;
      input.addEventListener(
        "input",
        (event) => this.#onFieldInput(field, /** @type {InputEvent} */ (event)),
        {
          signal,
        },
      );
      input.addEventListener("change", () => this.#commitTyped(field), { signal });
      input.addEventListener("blur", () => this.#commitTyped(field), { signal });
      input.addEventListener(
        "focus",
        (event) => this.#onFieldFocus(endpoint, /** @type {FocusEvent} */ (event)),
        {
          signal,
        },
      );
      input.addEventListener("keydown", (event) => this.#onFieldKeyDown(endpoint, event), { signal });
      button?.addEventListener("click", (event) => this.#onTriggerClick(field, event), { signal });
      button?.addEventListener("keydown", (event) => this.#onTriggerKeyDown(field, event), { signal });
    }
    for (const [index, timeInput] of this.#timeFields.entries()) {
      if (!timeInput) continue;
      const endpoint = index === 1 ? "end" : "start";
      timeInput.addEventListener("input", () => this.#revalidateTimeOrder(endpoint), { signal });
      timeInput.addEventListener("change", () => this.#revalidateTimeOrder(endpoint), { signal });
    }
    // Called by the calendar once an accepted dateactivate has finished
    // dispatching, so a preventDefault() from any listener, ancestors
    // included, is already known (§11.2).
    calendar._activationHost = (date, origin) => {
      if (this.#rangeMode()) this.#activateRange(date, origin);
      else this.#activateValue(date);
    };
    if (this.#rangeMode()) {
      // Preview seams. Hover and keyboard only supply a candidate date; the
      // range machine decides what that candidate would produce.
      calendar.addEventListener("datefocus", (event) => this.#onGridDateFocus(event), { signal });
      calendar.addEventListener("pointerover", (event) => this.#onGridPointerOver(event), { signal });
      calendar.addEventListener("pointerleave", () => this.#onGridPointerLeave(), { signal });
    }
    this.#bindRevalidation(calendar, signal);
    this.#bindPopup(signal, this.#fields[0].input.form);
  }

  /** @param {DateFieldController} field @param {InputEvent} event */
  #onFieldInput(field, event) {
    // Raw text is no longer the validated canonical value: the old ISO must
    // never submit (requestSubmit/FormData can bypass blur/change).
    field.handleInput(event);
  }

  /** Single mode: an accepted activation commits the value. A programmatic
   * activateDate() commits too: it is the same activation path.
   * @param {string} date */
  #activateValue(date) {
    const field = this.#singleField();
    if (!field || !isEditable(field.input)) return;
    // Close first: `close` is queued before `valuechange`, so a listener
    // that reopens the popup is never followed by a stale `close`.
    this.#operate(() => {
      this.hide(false);
      this.#setValue(date, { emit: true, format: true });
      this.#restoreFocus();
    });
  }

  /**
   * Range mode: only a grid interaction drives the shared surface. A
   * programmatic activateDate() checks availability and the veto, and the
   * application then writes `range` itself (DECISIONS D9).
   * @param {string} date @param {"user" | "api"} origin
   */
  #activateRange(date, origin) {
    const calendar = this.#calendar;
    if (origin !== "user" || !this.#rangeMode() || !calendar) return;
    const editable = (/** @type {"start" | "end"} */ bound) => this.#boundEditable(bound);
    // Click and keyboard share this one machine.
    const result = projectRange(this.#rangeState(), date, editable);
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
    this.#operate(() => {
      if (close) this.hide(false);
      this.#applyRangeTransition(result);
      if (close) this.#focusField(result.endpoint);
    });
  }

  /**
   * Point the shared calendar at one range bound.
   * @param {"start" | "end"} endpoint
   */
  #activateRangeEndpoint(endpoint) {
    const calendar = this.#calendar;
    if (!this.#rangeMode() || !calendar) return;
    this.#activeEndpoint = endpoint;
    const target = this.#fields[endpoint === "end" ? 1 : 0]?.canonical || todayISO();
    calendar.display = monthKey(target);
    // Roving-focus target only: `focusedDate` without a DOM focus move emits no
    // `datefocus`, so pointing the calendar at a bound never previews anything.
    calendar.focusedDate = target;
    this.#clearPreview();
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
  #onTriggerClick(field, event) {
    const { endpoint } = field;
    if (!this.#open) {
      this.#showFrom(field);
      return;
    }
    if (event.detail === 0) {
      if (endpoint) this.#activateRangeEndpoint(endpoint);
      // Chromium drops script-initiated focus changes during keydown dispatch.
      this.#defer(() => this.#calendar?.focusGrid());
      return;
    }
    if (endpoint && endpoint !== this.#activeEndpoint) {
      this.#activateRangeEndpoint(endpoint);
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
  #onTriggerKeyDown(field, event) {
    if (event.key !== "ArrowDown") return;
    event.preventDefault();
    if (!this.#open) {
      this.#showFrom(field);
      return;
    }
    if (field.endpoint) this.#activateRangeEndpoint(field.endpoint);
    // Chromium drops script-initiated focus changes during keydown dispatch.
    this.#defer(() => this.#calendar?.focusGrid());
  }

  /** Open from a trigger: a range opens on its bound, a single picker
   * returns focus to the trigger on close (popover convention).
   * @param {DateFieldController} field */
  #showFrom(field) {
    if (field.endpoint) this.show({ endpoint: field.endpoint });
    else this.show({ returnFocus: field.button ?? undefined });
  }

  /** @param {"" | "start" | "end"} endpoint @param {KeyboardEvent} event */
  #onFieldKeyDown(endpoint, event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (endpoint) this.#activeEndpoint = endpoint;
      if (this.#open) {
        // Chromium drops script-initiated focus changes made during keydown
        // dispatch; defer to a macrotask so the grid can take keyboard focus.
        this.#defer(() => this.#calendar?.focusGrid());
      } else {
        this.show();
      }
    } else if (event.key === "Escape" && this.#open) {
      event.preventDefault();
      this.hide(false);
    }
  }

  /** @param {"" | "start" | "end"} endpoint @param {FocusEvent} event */
  #onFieldFocus(endpoint, event) {
    if (endpoint) this.#activeEndpoint = endpoint;
    // Opening on focus never steals focus: the user can start typing
    // immediately (DECISIONS D4). Programmatic focus restores are guarded
    // through #suppressFocusOpen and the relatedTarget containment check.
    if (!this.openOnFocus || this.#suppressFocusOpen) return;
    const related = event.relatedTarget;
    if (related instanceof Node && this.contains(related)) return;
    if (!this.#open) this.show({ moveFocus: false });
  }

  /** Whether one bound can receive a user pick right now.
   * @param {"start" | "end"} bound */
  #boundEditable(bound) {
    const field = this.#fields[bound === "end" ? 1 : 0];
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
  #applyRangeTransition(transition) {
    const fields = this.#fields;
    if (!this.#rangeMode() || transition.status === "refused") return;
    this.#valueRevision += 1;
    this.#activeEndpoint = transition.activeEndpoint;
    /** @type {import("./date-field.js").DateFieldController[]} */
    const moved = [];
    // The picked endpoint is included even when its canonical value does not
    // move, so the interaction still accepts that endpoint over a dirty draft.
    const affected = transition.changedEndpoints.includes(transition.endpoint)
      ? transition.changedEndpoints
      : [...transition.changedEndpoints, transition.endpoint];
    for (const which of affected) {
      const field = fields[which === "end" ? 1 : 0];
      const next = which === "end" ? transition.range.end : transition.range.start;
      if (!field) continue;
      // Reselecting a bound accepts the pick over any draft. Only a
      // canonical change contributes to the range and native notifications.
      const changed = field.canonical !== next;
      if (changed || field.isDirty) field.setCanonical(next, { format: true });
      if (changed) moved.push(field);
    }
    this.#syncHighlight();
    this.#refreshButtonLabel();
    if (!moved.length) return;
    this.#blameOrder(transition.endpoint);
    this.#emitRangeChange();
    for (const field of moved) {
      this.#notify(field.input, new Event("input", { bubbles: true }));
      this.#notify(field.input, new Event("change", { bubbles: true }));
    }
  }

  /**
   * Project a candidate date onto the calendar band. Purely visual: no
   * `rangechange`, no field write, no validation and no source request — the
   * projection reads the month state already loaded, and the real availability
   * check still runs on commit.
   * @param {string} date
   */
  #setPreview(date) {
    const calendar = this.#calendar;
    if (!calendar || !this.#rangeMode() || !this.#open) return;
    // Same decision as the activation (§11.1): a day that is disabled, or whose
    // month is not loaded yet, must not promise a band the pick would not commit.
    const candidate = isDate(date) && calendar._availability(date) === "enabled" ? date : "";
    // pointerover bubbles from cell children; a repeated candidate repaints
    // nothing, because the calendar only writes what changed.
    const preview = candidate
      ? previewRange(this.#rangeState(), candidate, (bound) => this.#boundEditable(bound))
      : null;
    if (!preview) {
      this.#clearPreview();
      return;
    }
    this.#previewDate = candidate;
    calendar.toggleAttribute("data-range-preview", true);
    calendar.highlightedRange = preview;
  }

  /** Drop the projection and put the committed range back on the band. */
  #clearPreview() {
    if (!this.#previewDate) return;
    this.#syncHighlight();
  }

  /** @param {Event} event */
  #onGridDateFocus(event) {
    // The keyboard candidate is the cell that actually took focus, so Enter
    // commits exactly what the roving focus was previewing.
    const date = /** @type {CustomEvent} */ (event).detail?.date;
    if (isDate(date)) this.#setPreview(date);
  }

  /**
   * Hover candidate. `focusedDate` stays the keyboard target only: pointer
   * hover never moves it, it just feeds the same projection.
   * @param {Event} event
   */
  #onGridPointerOver(event) {
    const pointer = /** @type {PointerEvent} */ (event);
    if (pointer.pointerType === "touch") return;
    this.#setPreview(this.#cellDate(pointer.target));
  }

  #onGridPointerLeave() {
    this.#clearPreview();
  }

  /** @param {EventTarget | null} target @returns {string} */
  #cellDate(target) {
    const cell = target instanceof Element ? target.closest(".dp-day[data-date]") : null;
    const date = cell?.getAttribute("data-date") || "";
    return isDate(date) ? date : "";
  }

  /** @param {KeyboardEvent} event */
  #onEscape(event) {
    if (event.key === "Escape" && this.#open) {
      event.preventDefault();
      event.stopPropagation();
      this.hide(true);
    }
  }

  #initializeCalendarOptions() {
    const calendar = this.#calendar;
    const panel = this.#panel;
    if (!calendar) return;
    calendar.locale = this.locale;
    calendar.min = this.min;
    calendar.max = this.max;
    calendar.monthFormat = this.monthFormat;
    calendar.controlClasses = this.#controlClasses;
    calendar.messages = this.#messages;
    calendar.source = this.#source;
    calendar.dateState = this.#dateState;
    calendar.renderDay = this.#renderDay;
    calendar.isDateDisabled = this.#isDateDisabled;
    const value = this.#singleField()?.canonical;
    if (value) calendar._syncHostValue(value);
    if (panel) panel.setAttribute("aria-label", this.messages.calendar);
  }

  #refreshLocale() {
    const hint = this.#formatHint;
    if (!hint) return;
    for (const field of this.#fields) field.setLocale(this.locale);
    hint.textContent = `${this.messages.formatHint}: ${this.#fields[0].placeholder}`;
    this.#refreshButtonLabel();
  }

  /** Each trigger names its action and its field's date; in range mode the
   * bound label is what tells two otherwise identical triggers apart. */
  #refreshButtonLabel() {
    const messages = this.messages;
    for (const field of this.#fields) {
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
  #reflectValue(value) {
    this.#reflecting = true;
    if (value || !this.#session) this.setAttribute("value", value);
    else this.removeAttribute("value");
    this.#reflecting = false;
  }

  /** `emit` adds the synthetic `input`/`change`; `notify: false` (adoption at
   * connect) dispatches nothing at all.
   * @param {string} value @param {{emit?:boolean,format?:boolean,reflect?:boolean,moveDisplay?:boolean,notify?:boolean}} [options] */
  #setValue(value, options = {}) {
    if (value && !isDate(value)) throw new TypeError(`Invalid date-picker value: ${value}`);
    this.#valueRevision += 1;
    const next = value || "";
    const previous = this.#currentValue();
    if (options.reflect !== false) this.#reflectValue(next);
    const field = this.#singleField();
    field?.setCanonical(next, { format: options.format !== false });
    if (this.#calendar) {
      this.#calendar._syncHostValue(next);
      // A background revalidation keeps the user's visible month and keyboard
      // target; only an explicit commit re-homes them onto the value.
      if (next && options.moveDisplay !== false) this.#calendar.focusedDate = next;
    }
    this.#refreshButtonLabel();
    if (previous !== next && options.notify !== false) {
      this.#notify(this, new CustomEvent("valuechange", { detail: { value: next }, bubbles: true }));
      if (options.emit && field) {
        this.#notify(field.input, new Event("input", { bubbles: true }));
        this.#notify(field.input, new Event("change", { bubbles: true }));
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
  #availabilityOf(date) {
    const calendar = this.#calendar;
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
  #commitEntry(field, options = {}) {
    const which = field.endpoint;
    const result = field.commit(options);
    const calendar = this.#calendar;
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
    if (which) this.#setBound(which, value, { format });
    else this.#setValue(value, { format, moveDisplay: options.user === true });
  }

  /** Commit a field's text on blur/change, if it needs one.
   * @param {DateFieldController} field */
  #commitTyped(field) {
    if (field.isDirty) this.#commitEntry(field, { user: true });
  }

  /**
   * Revalidate the current state after a load (§11.1): a pending field
   * re-commits its current text, a committed value is rechecked, a draft the
   * user is still editing is left alone. Nothing here requests a load, so a
   * failing source cannot cause a retry loop.
   * @param {{start: string, end: string}[]} [failed] ranges of loads that failed
   */
  #revalidateCurrent(failed) {
    const resetPeriod = this.#resetPeriod;
    let interrupted = false;
    for (const field of this.#fields) {
      if (field.status === "pending") {
        if (resetPeriod) {
          interrupted = true;
          continue;
        }
        const date = field.draftDate();
        const lost = Boolean(
          date &&
            failed?.some(
              (range) => compareDates(date, range.start) >= 0 && compareDates(date, range.end) <= 0,
            ),
        );
        this.#commitEntry(field, { unknown: lost ? "unavailable" : "pending" });
      } else {
        field.recheck();
      }
    }
    if (interrupted && resetPeriod) {
      resetPeriod.interrupted = true;
      if (failed) resetPeriod.failed.push(...failed);
    }
  }

  /** Re-evaluate the current state after a constraint or availability-rule
   * change. Unlike validate(), this never commits a draft the user is still
   * editing and never waits for or resumes an operation across an await. */
  #constraintsChanged() {
    this.#revalidateCurrent();
    if (!this.#rangeMode()) {
      this.#revalidateTimeOrder("start");
      this.#revalidateTimeOrder("end");
    }
  }

  /** @param {DateCalendarElement} calendar @param {AbortSignal} signal */
  #bindRevalidation(calendar, signal) {
    calendar.addEventListener("dateloadend", () => this.#revalidateCurrent(), { signal });
    calendar.addEventListener(
      "dateloaderror",
      (event) => this.#revalidateCurrent([/** @type {CustomEvent} */ (event).detail]),
      { signal },
    );
  }

  /** @param {"start" | "end"} which @param {string} value
   * @param {{emit?:boolean, format?:boolean, user?:boolean}} [options] @returns {boolean} */
  #setBound(which, value, options = {}) {
    const field = this.#fields[which === "end" ? 1 : 0];
    if (!this.#rangeMode() || !field) return false;
    // User initiated picks must respect disabled/readonly bounds; reset,
    // explicit validation and programmatic assignments keep their own path.
    if (options.user === true && !isEditable(field.input)) return false;
    this.#valueRevision += 1;
    const next = value || "";
    const previous = field.canonical;
    field.setCanonical(next, { format: options.format !== false });
    const changed = previous !== next;
    if (changed) {
      this.#syncHighlight();
      this.#refreshButtonLabel();
    }
    // Validity is part of the result: settle it before notifying.
    this.#blameOrder(which);
    if (changed) {
      this.#emitRangeChange();
      if (options.emit) {
        this.#notify(field.input, new Event("input", { bubbles: true }));
        this.#notify(field.input, new Event("change", { bubbles: true }));
      }
    }
    return changed;
  }

  /** Atomic pair update: canonical + visible + hidden before one event.
   * @param {string} start @param {string} end @param {{emit?:boolean, format?:boolean}} [options] */
  #setRange(start, end, options = {}) {
    if (!this.#rangeMode()) return;
    this.#valueRevision += 1;
    this.#fields[0].setCanonical(start || "", { format: options.format !== false });
    this.#fields[1].setCanonical(end || "", { format: options.format !== false });
    this.#syncHighlight();
    this.#refreshButtonLabel();
    this.#blameOrder("end");
    if (options.emit !== false) this.#emitRangeChange();
  }

  #emitRangeChange() {
    this.#notify(this, new CustomEvent("rangechange", { detail: this.#rangeValue(), bubbles: true }));
  }

  /** Put the committed range back on the calendar band, dropping any
   * projection currently shown over it. */
  #syncHighlight() {
    if (!this.#calendar || !this.#rangeMode()) return;
    this.#previewDate = "";
    this.#calendar.removeAttribute("data-range-preview");
    // An inverted or start-less pair shows no misleading band.
    this.#calendar.highlightedRange = displayableRange(this.#rangeValue());
  }

  /**
   * Cross-bound validity: an inverted pair is blamed on the bound modified
   * last, and both fields re-project, so the other bound loses a stale order
   * error but never its own parse or availability error.
   * @param {"start" | "end"} which
   */
  #blameOrder(which) {
    this.#orderOwner = which;
    for (const field of this.#fields) field.project();
  }

  /** The order error of one field: only the blamed bound of an inverted pair.
   * @param {DateFieldController} field
   * @returns {import("./date-field.js").ValidityCode | ""} */
  #orderError(field) {
    if (!field.endpoint || field.endpoint !== this.#orderOwner) return "";
    const [start, end] = this.#fields;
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
  #revalidateTimeOrder(which) {
    const [startInput, endInput] = this.#timeFields;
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
        this.#timeOrderOwned.add(input);
      } else if (this.#timeOrderOwned.has(input)) {
        setInputValidity(input, "");
        this.#timeOrderOwned.delete(input);
      }
    }
  }

  #clearTimeOrderValidity() {
    for (const input of this.#timeOrderOwned) setInputValidity(input, "");
    this.#timeOrderOwned.clear();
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
  #operate(work) {
    if (this.#notifications) {
      work();
      return;
    }
    /** @type {[EventTarget, Event][]} */
    const queue = [];
    this.#notifications = queue;
    try {
      work();
    } finally {
      this.#notifications = null;
    }
    for (const [target, event] of queue) if (this.#isCurrent(event)) target.dispatchEvent(event);
  }

  /** Whether a queued notification still describes the current state. Only
   * `valuechange`/`rangechange` carry a value; `input`/`change` listeners read
   * the field itself. @param {Event} event */
  #isCurrent(event) {
    if (!(event instanceof CustomEvent)) return true;
    if (event.type === "valuechange") return event.detail.value === this.#currentValue();
    if (event.type === "rangechange") {
      const range = this.#rangeValue();
      return range.start === event.detail.start && range.end === event.detail.end;
    }
    return true;
  }

  /** Dispatch a notification now, or after the running operation.
   * @param {EventTarget} target @param {Event} event */
  #notify(target, event) {
    if (this.#notifications) this.#notifications.push([target, event]);
    else target.dispatchEvent(event);
  }

  /** Run a timer only while the connection that scheduled it remains active.
   * @param {() => void} callback */
  #defer(callback) {
    const session = this.#session;
    if (!session) return;
    setTimeout(guard(session.signal, callback), 0);
  }

  /** Reapply the value written while a form reset was pending. This is not a
   * new assignment: no change event is emitted for the same canonical value,
   * and synchronous business validity is projected again afterwards. */
  #reapplyValue() {
    if (this.#rangeMode()) {
      const orderOwner = this.#orderOwner;
      const { start, end } = this.#rangeValue();
      this.#setRange(start, end, { emit: false });
      // Reapplication is not a new pair assignment: it must not move the
      // order blame onto the end bound.
      this.#orderOwner = orderOwner;
      for (const field of this.#fields) field.project();
    } else {
      this.#setValue(this.#currentValue(), { emit: false, format: true, moveDisplay: false });
    }
    this.#constraintsChanged();
  }

  /** Recommit the whole picker from the native defaults a form reset restored. */
  #restoreDefault() {
    const [first, second] = this.#fields.map((field) => field.restoreDefault());
    if (this.#rangeMode()) this.#setRange(first, second || "");
    else this.#setValue(first, { emit: false, format: true });
    // The value, or the range start.
    const target = this.#fields[0]?.canonical || todayISO();
    if (this.#calendar) {
      this.#calendar.display = monthKey(target);
      this.#calendar.focusedDate = target;
    }
    void this.validate();
  }

  /** @param {"start" | "end"} which */
  #focusField(which) {
    const index = which === "end" ? 1 : 0;
    const input = this.#fields[index]?.input;
    if (input) this.#deferFocus(input);
  }

  /** Restore focus to the control that opened the popover (single mode). */
  #restoreFocus() {
    const target = this.#returnFocus;
    this.#returnFocus = null;
    if (!(target instanceof HTMLElement) || !target.isConnected || target.matches(":disabled")) return;
    this.#deferFocus(target);
  }

  /**
   * Move focus once the operation is over. focus() must not run synchronously
   * from a keydown handler (Chromium drops focus changes there) and must not
   * re-open the popover under the default open-on-focus, so it is deferred
   * with #suppressFocusOpen active. Being deferred, it runs after the
   * operation's notifications, so it yields to them (§11.2): a newer request
   * or an opening replaces it, and a focus the application moved outside the
   * popup (a listener advancing to the next field) is kept. Only a focus
   * still in the closed popup, or lost to `<body>`, is restored.
   * @param {HTMLElement} target
   */
  #deferFocus(target) {
    const request = {};
    this.#focusRequest = request;
    this.#suppressFocusOpen = true;
    this.#defer(() => {
      const current = this.#focusRequest === request;
      if (current) this.#focusRequest = null;
      const active = this.ownerDocument.activeElement;
      const lost = !active || active === this.ownerDocument.body || Boolean(this.#panel?.contains(active));
      if (current && lost) target.focus();
      if (!this.#focusRequest) this.#suppressFocusOpen = false;
    });
  }

  /** The bound to open on or return to: the active one (it moves after a
   * first pick), else the other one, if editable.
   * @returns {"" | "start" | "end"} */
  #resolveRangeEndpoint() {
    if (!this.#rangeMode()) return "";
    const preferred = this.#activeEndpoint || "start";
    if (this.#boundEditable(preferred)) return preferred;
    const alternative = preferred === "end" ? "start" : "end";
    return this.#boundEditable(alternative) ? alternative : "";
  }

  /** @public */
  async validate() {
    const fields = this.#fields;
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
    const inputs = [...fields.map((field) => field.input), ...this.#timeFields];
    const nativeValidity = () => inputs.every((input) => input?.checkValidity() ?? true);
    const session = this.#session;
    // Commit what the user edited; an untouched application value is only
    // rechecked and keeps its hidden ISO (§11.1).
    for (const field of fields) {
      if (field.isDirty) this.#commitEntry(field);
      else field.recheck();
    }
    await this.#loadUnknownDates();
    // Disconnected meanwhile: read, never write into a rebuilt instance.
    if (!session || session.signal.aborted) return nativeValidity();
    // Nothing decided before the wait is applied: re-read the current state.
    this.#revalidateCurrent();
    // A programmatic time change resyncs here. The date order needs nothing:
    // its projection is always current, and blamed on the bound modified last.
    if (!this.#rangeMode()) {
      this.#revalidateTimeOrder("start");
      this.#revalidateTimeOrder("end");
    }
    return nativeValidity();
  }

  /** Load every date still unknown, one month at a time: the calendar runs one
   * load at a time and a newer load cancels the older one. Writes availability
   * only; each load end revalidates the current state.
   * @returns {Promise<void>} */
  async #loadUnknownDates() {
    const session = this.#session;
    const calendar = this.#calendar;
    const source = this.#source;
    if (!session || !calendar) return;
    let displaced = false;
    for (const [index, date] of this.#unknownDates().entries()) {
      // The second bound may have changed while the first loaded. A different
      // day in the same month still needs the same request.
      if (index > 0 && !this.#unknownDates().some((current) => monthKey(current) === monthKey(date))) break;
      if (monthKey(date) !== calendar.display) displaced = true;
      await calendar.ensureDate(date);
      if (session.signal.aborted) return;
      // The source was replaced meanwhile: start over from the current state,
      // which joins its running load instead of cancelling it.
      if (this.#source !== source) return this.#loadUnknownDates();
    }
    // Loading another month may have cancelled the displayed month's own load.
    // A displayed month that failed by itself is not retried.
    if (displaced && !this.#unknownDates().length) void calendar.ensureDate(`${calendar.display}-01`);
  }

  /** Dates whose availability is still unknown, one per month: a pending
   * draft, or a trusted value whose month is not loaded. @returns {string[]} */
  #unknownDates() {
    const calendar = this.#calendar;
    if (!calendar) return [];
    /** @type {string[]} */
    const dates = [];
    for (const field of this.#fields) {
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
    const panel = this.#panel;
    const calendar = this.#calendar;
    if (!panel || !calendar || !this.#fields.length || this.#open) return;
    const single = this.#singleField();
    if (!single) {
      const endpoint = options.endpoint || this.#resolveRangeEndpoint();
      if (!endpoint) return;
      this.#activateRangeEndpoint(endpoint);
    } else {
      const input = single.input;
      if (!isEditable(input)) return;
      const target = single.canonical || single.parse(input.value) || todayISO();
      calendar.display = monthKey(target);
      calendar.focusedDate = target;
      // Popover convention: closing returns focus to the control that opened.
      this.#returnFocus = options.returnFocus instanceof HTMLElement ? options.returnFocus : input;
    }
    panel.showPopover();
    this.#open = true;
    // An opening supersedes a focus restore still pending from a close.
    this.#focusRequest = null;
    this.#setExpanded(true);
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
    panel.style.removeProperty("--available-height");
    position();
    this.#stopTracking = autoUpdate(reference, panel, position);
    if (options.moveFocus !== false) {
      const session = this.#session;
      if (session) queueMicrotask(guard(session.signal, () => calendar.focusGrid()));
    }
    this.#notify(this, new Event("open", { bubbles: true }));
  }

  /** @param {boolean} expanded */
  #setExpanded(expanded) {
    for (const field of this.#fields) field.setExpanded(expanded);
  }

  /** @public @param {boolean} [restoreFocus] */
  hide(restoreFocus = false) {
    if (!this.#panel || !this.#open) return;
    this.#stopTracking?.();
    this.#stopTracking = null;
    try {
      this.#panel.hidePopover();
    } catch {
      // Already hidden by the UA.
    }
    this.#open = false;
    this.#setExpanded(false);
    this.#syncHighlight();
    if (restoreFocus) {
      if (this.#rangeMode()) {
        // Range owns a workflow: after a first pick the active bound moved, so
        // focus follows the bound rather than the original trigger.
        const endpoint = this.#resolveRangeEndpoint();
        if (endpoint) this.#focusField(endpoint);
      } else {
        this.#restoreFocus();
      }
    }
    this.#notify(this, new Event("close", { bubbles: true }));
  }
}
