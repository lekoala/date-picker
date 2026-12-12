import { isDate } from "./date.js";
import { createDateAdapter } from "./intl.js";

/**
 * Whether the user may edit this input right now. `:disabled` is the effective
 * state: the `disabled` property misses a disabled ancestor `<fieldset>`.
 * @param {HTMLInputElement} input
 */
export function isEditable(input) {
  return !input.matches(":disabled") && !input.readOnly;
}

/**
 * Single write path for a field's custom validity. The message is the
 * submission gate and stays active for the whole correction; `aria-invalid` is
 * an announcement, not a state: it is set by a failed commit (`announce`) and
 * removed as soon as the user edits the draft again, so mid-correction typing
 * is not announced as an error. Clearing the message also clears it.
 * @param {HTMLInputElement} input
 * @param {string} [message]
 * @param {{announce?: boolean}} [options]
 */
export function setInputValidity(input, message = "", options = {}) {
  const text = message || "";
  input.setCustomValidity(text);
  if (text && options.announce) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

/**
 * Why a field is invalid. A code is a `messages` key: it is translated only
 * when projected, so a messages change re-projects without revalidating.
 * @typedef {"invalidDate" | "checkingDate" | "unavailableDate" | "outOfRangeDate" | "rangeOrderStart" | "rangeOrderEnd"} ValidityCode
 */

/**
 * Owns the whole enhancement of one date field inside a picker: the visible
 * input, its hidden canonical ISO field, its calendar trigger, the attributes
 * the enhancement generates (combobox ARIA, placeholder, inputmode,
 * maxlength), the Intl adapter, the synchronous text commit (parsing,
 * availability, draft status) and the teardown back to a native field.
 *
 * It knows nothing about calendars or ranges: the popup is only an id to
 * control, the bound it drives (`endpoint`) only a label. Availability is
 * injected as a synchronous `availability(date)` callback and the committed
 * canonical value is applied by the coordinator, so all canonical reflection
 * and events stay at the picker level.
 */
export class DateFieldController {
  /** Connect-time `aria-describedby`, restored by teardown (null: not attached). @type {string | null} */
  #describedBy = null;
  /** Whether this controller wrote the current `placeholder` / `inputmode`. */
  #generatedPlaceholder = false;
  #generatedInputMode = false;
  /** Last text produced by the entry formatter, used to recognize a deleted separator. */
  #entryText = "";
  /** `maxlength` this controller generated, or null when the author owns it. @type {number | null} */
  #generatedMaxLength = null;
  /**
   * Draft status (ARCHITECTURE §11.1): `clean` shows the canonical value,
   * `editing` was changed since the last commit, `pending` parsed a date
   * whose availability is unknown, `invalid` failed its last commit.
   * @type {"clean" | "editing" | "pending" | "invalid"}
   */
  #status = "clean";
  /** Connect-time `name` attribute, restored by teardown (null: none). @type {string | null} */
  #originalName = null;
  /** @type {MutationObserver | null} */
  #attributeObserver = null;
  /** This field's own error (draft, pending, availability), or "". @type {ValidityCode | ""} */
  #error = "";
  /** Whether the own error is announced through `aria-invalid`. */
  #announce = false;
  /** Canonical value behind a `defaultValue` the enhancement generated, or null. @type {string | null} */
  #generatedDefault = null;

  /**
   * @param {HTMLInputElement} input
   * @param {{messages?: Record<string, string>, locale?: string, endpoint?: "" | "start" | "end"}} [options]
   */
  constructor(input, options = {}) {
    this.input = input;
    /** Range bound this field drives, `""` for a single picker. @type {"" | "start" | "end"} */
    this.endpoint = options.endpoint || "";
    /** Calendar trigger overlaid inside the field, once attached. @type {HTMLButtonElement | null} */
    this.button = null;
    this.messages = options.messages || {};
    this.adapter = createDateAdapter(options.locale || "");
    /** Locale entry mask, or null when the format has no maskable pattern. */
    this.mask = this.adapter.mask;
    /** Whether typed digits are re-rendered with locale separators. */
    this.formatOnType = true;
    /** @type {HTMLInputElement | null} */
    this.hidden = null;
    /** Current canonical value (YYYY-MM-DD or ""). */
    this.canonical = "";
    /** @type {(() => void) | null} */
    this.onAttributesChanged = null;
    /**
     * Synchronous availability of a parsed date, read from the data already
     * loaded. A `disabled` answer carries the validity code to report.
     * @type {((date: string) => {status: "enabled" | "disabled" | "unknown", code?: ValidityCode}) | null}
     */
    this.availability = null;
    /** Cross-field error the coordinator assigns to this field (range order),
     * or "". Only a clean field shows it. @type {(() => ValidityCode | "") | null} */
    this.orderError = null;
  }

  /**
   * Switch the locale and project it onto the input: generated placeholder,
   * numeric keyboard hint, length bound and the canonical value's text.
   * Authored `placeholder`, `inputmode` and `maxlength` always win.
   * @param {string} locale
   */
  setLocale(locale) {
    const input = this.input;
    const generated = this.#generatedDefault;
    const previous = generated ? this.adapter.format(generated) : null;
    this.adapter = createDateAdapter(locale || "");
    this.mask = this.adapter.mask;
    // A generated default is localized text: reformat it so a later form reset
    // never parses the old locale's text with the new adapter. An app-changed
    // default no longer matches and stays untouched.
    if (generated && input.defaultValue === previous) {
      input.defaultValue = this.adapter.format(generated);
    }
    // The numeric hint is a keyboard aid for masked formats, not a restriction:
    // a generated one goes with the mask.
    if (this.mask && !input.hasAttribute("inputmode")) {
      input.setAttribute("inputmode", "numeric");
      this.#generatedInputMode = true;
    } else if (!this.mask && this.#generatedInputMode) {
      input.removeAttribute("inputmode");
      this.#generatedInputMode = false;
    }
    this.#applyMaxLength(this.adapter.entryLength);
    if (!input.hasAttribute("placeholder") || this.#generatedPlaceholder) {
      input.placeholder = this.adapter.placeholder;
      this.#generatedPlaceholder = true;
    }
    if (this.canonical) input.value = this.adapter.format(this.canonical);
  }

  /**
   * Make the field a combobox controlling the popup `panelId`, described by
   * the format hint `hintId`, and insert its trigger: a real button overlaid
   * inside the field's own box (see the CSS), right after the input so DOM
   * order follows tab order (`date -> its trigger -> next control`).
   * @param {string} panelId @param {string} hintId
   */
  attachPopup(panelId, hintId) {
    const input = this.input;
    this.#describedBy = input.getAttribute("aria-describedby") || "";
    input.setAttribute("aria-describedby", [this.#describedBy, hintId].filter(Boolean).join(" "));
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-haspopup", "dialog");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-controls", panelId);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dp-picker-button";
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", panelId);
    if (this.endpoint) button.dataset.endpoint = this.endpoint;
    button.innerHTML =
      '<span aria-hidden="true"><svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><rect x="1.75" y="3" width="12.5" height="11" rx="1.75"/><path d="M1.75 6.75h12.5"/><path d="M5.25 1.75v2.5M10.75 1.75v2.5"/></svg></span>';
    input.insertAdjacentElement("afterend", button);
    this.button = button;
    this.syncInputState();
  }

  /** @param {boolean} expanded */
  setExpanded(expanded) {
    const value = expanded ? "true" : "false";
    this.input.setAttribute("aria-expanded", value);
    this.button?.setAttribute("aria-expanded", value);
  }

  /** @param {string} label */
  setTriggerLabel(label) {
    this.button?.setAttribute("aria-label", label);
  }

  /** @param {boolean} value */
  setFormatOnType(value) {
    this.formatOnType = value !== false;
  }

  /**
   * Bound the field to one complete locale value. Native `maxlength` stops the
   * draft from growing past a full date, which is what keeps an unparsable
   * draft bounded (`1212. 12. 12.1212…` in a plain locale). An authored
   * `maxlength` is never overridden.
   * @param {number} length
   */
  #applyMaxLength(length) {
    if (this.#generatedMaxLength === null && this.input.hasAttribute("maxlength")) return;
    this.#generatedMaxLength = length;
    this.input.maxLength = length;
  }

  /**
   * Make the current text the reset default when the author provided none.
   * Never redefine an author-provided `input.defaultValue`: the next reset must
   * use the native default (which the app may change).
   */
  adoptDefault() {
    const input = this.input;
    if (input.getAttribute("value") != null || input.defaultValue !== "") return;
    input.defaultValue = input.value;
    this.#generatedDefault = this.canonical && input.value ? this.canonical : null;
  }

  /** @param {Record<string, string>} messages */
  setMessages(messages) {
    this.messages = messages || {};
    this.project();
  }

  /** @param {string} value */
  format(value) {
    return this.adapter.format(value);
  }

  /** @param {string} text */
  parse(text) {
    return this.adapter.parse(text);
  }

  get placeholder() {
    return this.adapter.placeholder;
  }

  /**
   * Move the submission to a hidden canonical field. `name` and `form` are
   * read once, here (§11.3): the hidden field takes them and the visible input
   * loses its `name`. Only `disabled`/`readonly` are observed afterwards.
   */
  setupFormValue() {
    const input = this.input;
    const name = input.getAttribute("name");
    this.#originalName = name;
    if (name) {
      const hidden = document.createElement("input");
      hidden.type = "hidden";
      hidden.name = name;
      hidden.value = this.canonical;
      const form = input.getAttribute("form");
      if (form !== null) hidden.setAttribute("form", form);
      input.insertAdjacentElement("afterend", hidden);
      this.hidden = hidden;
    }
    if (name !== null) input.removeAttribute("name");
    this.#attributeObserver = new MutationObserver(() => this.onAttributesChanged?.());
    this.#attributeObserver.observe(input, { attributes: true, attributeFilter: ["disabled", "readonly"] });
    this.syncInputState();
  }

  /** Follow the input's own state on the hidden field and the trigger. Own
   * state only: a disabled ancestor fieldset already disables both natively,
   * and copying it would stick once the fieldset is re-enabled. */
  syncInputState() {
    const input = this.input;
    if (this.hidden) this.hidden.disabled = input.disabled;
    if (this.button) this.button.disabled = input.disabled || input.readOnly;
  }

  /** Draft status (§11.1); only this controller's own transitions write it. */
  get status() {
    return this.#status;
  }

  /** Whether the visible text needs a commit. The text belongs to the user
   * (§11.3): a direct write to `input.value` is unsupported, so the status
   * alone tells. */
  get isDirty() {
    return this.#status !== "clean";
  }

  /**
   * Keep a text that is not a value yet, such as an unparsable authored
   * `value` at connect: the same state as typing it, read at the next commit.
   * @param {string} text
   */
  setDraft(text) {
    this.input.value = text;
    this.#entryText = text;
    this.#status = "editing";
    if (this.hidden) this.hidden.value = "";
    this.#setError("invalidDate");
  }

  /** The date the current text parses to, or "". */
  draftDate() {
    const text = this.input.value.trim();
    const parsed = text ? this.adapter.parse(text) : "";
    return parsed && isDate(parsed) ? parsed : "";
  }

  /**
   * Re-render the visible draft. Only an append is completed: the mask projects
   * what the user types at the end of the draft, and a complete value is the
   * existing parser's business (it already accepts every supported shape:
   * `2/9/2026`, `29-10-2026`, compact or ISO). An edit inside an existing value
   * is kept exactly as typed and normalized by the commit, because reformatting
   * it would move the caret away from the edit and could complete the wrong
   * date.
   * @param {InputEvent} [event]
   */
  #formatEntry(event) {
    if (!this.formatOnType || event?.isComposing) return;
    const input = this.input;
    const text = input.value;
    if (!text.trim()) {
      this.#entryText = text;
      return;
    }
    const caret = input.selectionStart ?? text.length;
    const previous = this.#entryText;
    const inputType = event?.inputType || "";
    // The caret sitting at the end does not mean an append: replacing the last
    // group ends there too (`29` -> `1` in `2026-10-29`). Only a draft that
    // extends the previous one is completed, so a group being replaced can
    // always be finished before it is reformatted.
    const atEnd = caret >= text.length;
    const appended = text.length > previous.length && text.startsWith(previous);
    const parsed = this.adapter.parse(text);
    if (parsed && atEnd && appended) {
      const formatted = this.adapter.format(parsed);
      this.#writeEntry(formatted, formatted.length);
      return;
    }
    const mask = this.mask;
    if (!mask) return;
    const digits = mask.digits(text);
    // Erasing a separator must erase the digit it separates, otherwise the
    // separator is re-inserted immediately and Backspace appears stuck. Only a
    // deletion does that: a paste that keeps the digits but shortens the text is
    // a new draft, not a Backspace. This is the one edit inside the value the
    // mask rewrites, and it keeps the caret.
    if (
      inputType.startsWith("delete") &&
      previous &&
      mask.accepts(previous) &&
      digits === mask.digits(previous) &&
      text.length < previous.length
    ) {
      const before = mask.countDigits(text, caret);
      const drop = event?.inputType === "deleteContentForward" ? before : before - 1;
      if (drop >= 0 && drop < digits.length) {
        const next = digits.slice(0, drop) + digits.slice(drop + 1);
        this.#writeEntry(mask.render(next), mask.caretIndex(next, drop));
      }
      return;
    }
    // Any other draft (letters, explicit separators, an edit inside the value)
    // stays exactly as typed; the parser reads it at commit.
    if (!atEnd || !mask.accepts(text)) {
      this.#entryText = text;
      return;
    }
    this.#writeEntry(mask.render(digits), mask.caretIndex(digits, mask.countDigits(text, caret)));
  }

  /** @param {string} text @param {number} [caret] */
  #writeEntry(text, caret = text.length) {
    const input = this.input;
    this.#entryText = text;
    if (input.value === text) return;
    input.value = text;
    if (document.activeElement !== input) return;
    try {
      input.setSelectionRange(caret, caret);
    } catch {
      // Input types without a selection API keep the value, only the caret.
    }
  }

  /** Live text input: the raw text no longer matches the canonical value, so
   * the hidden ISO must not submit it. A text that formats back to the current
   * canonical value (e.g. re-applied by a calendar pick) keeps the ISO value
   * valid. Editing ends a pending or invalid status.
   * @param {InputEvent} [event] */
  handleInput(event) {
    const input = this.input;
    this.#formatEntry(event);
    const text = input.value.trim();
    const canonical = this.canonical ? this.adapter.format(this.canonical) : "";
    if (text === canonical) {
      this.#status = "clean";
      if (this.hidden) this.hidden.value = this.canonical;
      // Returning to the committed text also restores its availability error.
      this.recheck();
      return;
    }
    this.#status = "editing";
    if (this.hidden) this.hidden.value = "";
    // Mid-correction typing keeps the submission gate but is not announced.
    this.#setError(text ? "invalidDate" : "");
  }

  /**
   * Recheck the committed value against the current availability (§11.1).
   * The value and its hidden ISO are trusted and never change here: a refused
   * value only reports its validity.
   */
  recheck() {
    if (this.#status !== "clean") return;
    // Native validation decides whether a disabled control participates in
    // submission. The business validity of a clean canonical value stays
    // current meanwhile, so re-enabling an ancestor fieldset cannot briefly
    // submit a value the rules already refuse.
    const answer = this.canonical ? this.availability?.(this.canonical) : null;
    this.#setError(answer?.status === "disabled" ? answer.code || "unavailableDate" : "", true);
  }

  /** @param {ValidityCode | ""} code @param {boolean} [announce] */
  #setError(code, announce = false) {
    this.#error = code;
    this.#announce = announce;
    this.project();
  }

  /**
   * The single writer of this field's validity, which the picker owns from
   * connect (§11.4): the field's own error first, then the cross-field order
   * error, which only a clean field shows (a draft is judged on its own).
   */
  project() {
    const order = this.#status === "clean" ? (this.orderError?.() ?? "") : "";
    const code = this.#error || order;
    const announce = this.#error ? this.#announce : Boolean(order);
    setInputValidity(this.input, code ? this.messages[code] : "", { announce });
  }

  /**
   * Commit the visible text, synchronously (§11.1). The caller applies an
   * `ok`/`clear` value so reflection and events stay central; this method only
   * writes the field's own validity, hidden ISO and status for the other
   * outcomes.
   *
   * - `skip`: nothing was written, because the field is disabled (barred
   *   from validation natively) or, for a `user` commit, readonly;
   * - `pending`: the date parses but its availability is unknown. With
   *   `unknown: "unavailable"` (a load for it failed), it is `invalid` instead;
   * - `date` is the parsed date for `ok`, `pending` and a refused date.
   * @param {{user?: boolean, unknown?: "pending" | "unavailable"}} [options]
   * @returns {{status: "ok" | "clear" | "invalid" | "pending" | "skip", value?: string, date?: string}}
   */
  commit(options = {}) {
    const input = this.input;
    if (input.matches(":disabled") || (options.user && !isEditable(input))) return { status: "skip" };
    const text = input.value.trim();
    if (!text) return { status: "clear", value: "" };
    const parsed = this.adapter.parse(text);
    if (!parsed) return this.#fail("invalidDate");
    const answer = this.availability?.(parsed) ?? { status: "enabled" };
    if (answer.status === "unknown" && options.unknown !== "unavailable") {
      if (this.hidden) this.hidden.value = "";
      // Not an error yet: the submission gate holds, nothing is announced.
      this.#status = "pending";
      this.#setError("checkingDate");
      return { status: "pending", date: parsed };
    }
    if (answer.status !== "enabled") {
      return { ...this.#fail(answer.code || "unavailableDate"), date: parsed };
    }
    return { status: "ok", value: parsed, date: parsed };
  }

  /** @param {ValidityCode} code @returns {{status: "invalid"}} */
  #fail(code) {
    if (this.hidden) this.hidden.value = "";
    this.#status = "invalid";
    this.#setError(code, true);
    return { status: "invalid" };
  }

  /**
   * @param {string} value
   * @param {{format?: boolean}} [options]
   */
  setCanonical(value, options = {}) {
    const next = value || "";
    if (next && !isDate(next)) throw new TypeError(`Invalid date-picker value: ${next}`);
    // Applying a value replaces any draft, pending or invalid included.
    this.canonical = next;
    this.#status = "clean";
    if (this.hidden) this.hidden.value = next;
    if (options.format !== false) this.input.value = next ? this.adapter.format(next) : "";
    this.#entryText = this.input.value;
    this.#setError("");
  }

  /** Restore value from `input.defaultValue` (native form reset). */
  restoreDefault() {
    const text = String(this.input.defaultValue ?? "").trim();
    const parsed = isDate(text) ? text : this.adapter.parse(text);
    return parsed && isDate(parsed) ? parsed : "";
  }

  /** Teardown to a working native field (§11.4): the input gets back its
   * connect-time `name` and `aria-describedby`, loses the validity,
   * `aria-invalid` and every attribute the enhancement generated, and the
   * hidden field and trigger are removed. A disconnect is a teardown, not a
   * pause: a reconnected picker rebuilds a new controller from the live DOM. */
  teardown() {
    const input = this.input;
    this.#status = "clean";
    this.#attributeObserver?.disconnect();
    this.#attributeObserver = null;
    setInputValidity(input, "");
    if (this.#generatedMaxLength !== null) input.removeAttribute("maxlength");
    if (this.#generatedPlaceholder) input.removeAttribute("placeholder");
    if (this.#generatedInputMode) input.removeAttribute("inputmode");
    if (this.#originalName !== null) input.setAttribute("name", this.#originalName);
    if (this.#describedBy !== null) {
      if (this.#describedBy) input.setAttribute("aria-describedby", this.#describedBy);
      else input.removeAttribute("aria-describedby");
      for (const name of ["role", "aria-haspopup", "aria-expanded", "aria-controls"])
        input.removeAttribute(name);
    }
    this.hidden?.remove();
    this.button?.remove();
  }
}
