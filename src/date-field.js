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
 * Owns a single editable form field inside a picker: the visible input, its
 * hidden canonical ISO field, the Intl adapter and the synchronous text
 * commit (parsing, availability, draft status).
 *
 * It deliberately knows nothing about calendars, popups or ranges. Availability
 * is injected as a synchronous `availability(date)` callback and the committed
 * canonical value is applied by the coordinator, so all canonical reflection
 * and events stay at the picker level.
 */
export class DateFieldController {
  /**
   * @param {HTMLInputElement} input
   * @param {{messages?: Record<string, string>, locale?: string}} [options]
   */
  constructor(input, options = {}) {
    this.input = input;
    this.messages = options.messages || {};
    this.adapter = createDateAdapter(options.locale || "");
    /** Locale entry mask, or null when the format has no maskable pattern. */
    this.mask = this.adapter.mask;
    /** Whether typed digits are re-rendered with locale separators. */
    this.formatOnType = true;
    /** Last text produced by the entry formatter, used to recognize a deleted separator. */
    this._entryText = "";
    /** `maxlength` this controller generated, or null when the author owns it. @type {number | null} */
    this._generatedMaxLength = null;
    /** @type {HTMLInputElement | null} */
    this.hidden = null;
    /** Current canonical value (YYYY-MM-DD or ""). */
    this.canonical = "";
    /**
     * Draft status (ARCHITECTURE §11.1): `clean` shows the canonical value,
     * `editing` was changed since the last commit, `pending` parsed a date
     * whose availability is unknown, `invalid` failed its last commit.
     * @type {"clean" | "editing" | "pending" | "invalid"}
     */
    this.status = "clean";
    /** Validity message this controller itself last set (teardown clears only its own). */
    this._validityMessage = "";
    /** Whether this controller's last validity write also set `aria-invalid`. */
    this._ariaInvalidOwned = false;
    this._originalName = input.getAttribute("name") || "";
    /** @type {MutationObserver | null} */
    this._attributeObserver = null;
    /** @type {(() => void) | null} */
    this.onAttributesChanged = null;
    /**
     * Synchronous availability of a parsed date, read from the data already
     * loaded. A `disabled` answer carries the validity message to report.
     * @type {((date: string) => {status: "enabled" | "disabled" | "unknown", message?: string}) | null}
     */
    this.availability = null;
    /** Canonical value behind a `defaultValue` the enhancement generated, or null. @type {string | null} */
    this._generatedDefault = null;
  }

  /** @param {string} locale */
  setLocale(locale) {
    const generated = this._generatedDefault;
    const previous = generated ? this.adapter.format(generated) : null;
    this.adapter = createDateAdapter(locale || "");
    this.mask = this.adapter.mask;
    // A generated default is localized text: reformat it so a later form reset
    // never parses the old locale's text with the new adapter. An app-changed
    // default no longer matches and stays untouched.
    if (generated && this.input.defaultValue === previous) {
      this.input.defaultValue = this.adapter.format(generated);
    }
  }

  /** @param {boolean} value */
  setFormatOnType(value) {
    this.formatOnType = value !== false;
  }

  /** Character bound of one complete locale value, masked or not. */
  get entryLength() {
    return this.adapter.entryLength;
  }

  /**
   * Bound the field to one complete locale value. Native `maxlength` stops the
   * draft from growing past a full date, which is what keeps an unparsable
   * draft bounded (`1212. 12. 12.1212…` in a plain locale). An authored
   * `maxlength` is never overridden.
   * @param {number} length
   */
  applyMaxLength(length) {
    if (this._generatedMaxLength === null && this.input.hasAttribute("maxlength")) return;
    this._generatedMaxLength = length;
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
    this._generatedDefault = this.canonical && input.value ? this.canonical : null;
  }

  /** @param {Record<string, string>} messages */
  setMessages(messages) {
    this.messages = messages || {};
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

  /** Create the hidden canonical field for an authored `name` and observe the
   * input for dynamic name/form/disabled changes. */
  setupFormValue() {
    const input = this.input;
    this._originalName = input.getAttribute("name") || "";
    this._attributeObserver = new MutationObserver(() => this.onAttributesChanged?.());
    this._attributeObserver.observe(input, {
      attributes: true,
      attributeFilter: ["disabled", "readonly", "name", "form"],
    });
    this.syncInputState();
  }

  /**
   * Sync the hidden field with the current dynamic attributes.
   *
   * Submission-name authority: while enhanced, the visible input normally has
   * no `name` at all (the controller moved it to the hidden field), so mere
   * absence cannot be an application instruction. Only a present `name`
   * attribute on the visible input is an explicit write: a non-empty value
   * renames the submission field, and an empty value (`input.name = ""`)
   * removes the submission name while keeping the canonical value. Writes
   * the controller makes itself (removing the attribute after transfer)
   * read back as absent and are no-ops here.
   */
  syncInputState() {
    const input = this.input;
    const name = input.getAttribute("name");
    if (name !== null) {
      if (name) {
        if (!this.hidden) {
          const hidden = document.createElement("input");
          hidden.type = "hidden";
          hidden.value = this.canonical;
          input.insertAdjacentElement("afterend", hidden);
          this.hidden = hidden;
        }
        if (this.hidden) this.hidden.name = name;
      } else if (this.hidden) {
        this.hidden.removeAttribute("name");
      }
      input.removeAttribute("name");
    }
    if (this.hidden) {
      if (input.hasAttribute("form")) this.hidden.setAttribute("form", input.getAttribute("form") || "");
      else this.hidden.removeAttribute("form");
      this.hidden.disabled = input.disabled;
    }
  }

  /** Whether the visible text needs a commit: any status but `clean`, or a
   * text that no longer shows the canonical value. The second case is a
   * direct write to `input.value`, which fires no event the status could
   * follow; it is still read at the next commit. */
  get isDirty() {
    if (this.status !== "clean") return true;
    const canonical = this.canonical ? this.adapter.format(this.canonical) : "";
    return this.input.value.trim() !== canonical;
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
  _formatEntry(event) {
    if (!this.formatOnType || event?.isComposing) return;
    const input = this.input;
    const text = input.value;
    if (!text.trim()) {
      this._entryText = text;
      return;
    }
    const caret = input.selectionStart ?? text.length;
    const previous = this._entryText;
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
      this._writeEntry(formatted, formatted.length);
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
        this._writeEntry(mask.render(next), mask.caretIndex(next, drop));
      }
      return;
    }
    // Any other draft (letters, explicit separators, an edit inside the value)
    // stays exactly as typed; the parser reads it at commit.
    if (!atEnd || !mask.accepts(text)) {
      this._entryText = text;
      return;
    }
    this._writeEntry(mask.render(digits), mask.caretIndex(digits, mask.countDigits(text, caret)));
  }

  /** @param {string} text @param {number} [caret] */
  _writeEntry(text, caret = text.length) {
    const input = this.input;
    this._entryText = text;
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
    this._formatEntry(event);
    const text = input.value.trim();
    const canonical = this.canonical ? this.adapter.format(this.canonical) : "";
    if (text === canonical) {
      this.status = "clean";
      if (this.hidden) this.hidden.value = this.canonical;
      this.setValidity("");
      return;
    }
    this.status = "editing";
    if (this.hidden) this.hidden.value = "";
    if (!text) {
      this.setValidity("");
      return;
    }
    this.setValidity(this.messages.invalidDate);
  }

  /** @param {string} [message] @param {{announce?: boolean}} [options] */
  setValidity(message = "", options = {}) {
    this._validityMessage = message || "";
    this._ariaInvalidOwned = Boolean(message && options.announce);
    setInputValidity(this.input, message, options);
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
    if (!text) {
      this.setValidity("");
      return { status: "clear", value: "" };
    }
    const parsed = this.adapter.parse(text);
    if (!parsed) return this._fail(this.messages.invalidDate);
    const answer = this.availability?.(parsed) ?? { status: "enabled" };
    if (answer.status === "unknown" && options.unknown !== "unavailable") {
      if (this.hidden) this.hidden.value = "";
      // Not an error yet: the submission gate holds, nothing is announced.
      this.setValidity(this.messages.checkingDate);
      this.status = "pending";
      return { status: "pending", date: parsed };
    }
    if (answer.status !== "enabled") {
      return { ...this._fail(answer.message || this.messages.unavailableDate), date: parsed };
    }
    return { status: "ok", value: parsed, date: parsed };
  }

  /** @param {string} message @returns {{status: "invalid"}} */
  _fail(message) {
    if (this.hidden) this.hidden.value = "";
    this.setValidity(message, { announce: true });
    this.status = "invalid";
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
    this.status = "clean";
    if (this.hidden) this.hidden.value = next;
    if (options.format !== false) this.input.value = next ? this.adapter.format(next) : "";
    this._entryText = this.input.value;
    this.setValidity("");
  }

  /** Restore value from `input.defaultValue` (native form reset). */
  restoreDefault() {
    const text = String(this.input.defaultValue ?? "").trim();
    const parsed = isDate(text) ? text : this.adapter.parse(text);
    return parsed && isDate(parsed) ? parsed : "";
  }

  /** Remove the hidden field and attribute observer, restoring the original
   * authored `name` on the visible input. A disconnect is a teardown, not a
   * pause: a reconnected picker rebuilds from the live DOM. */
  teardown() {
    this.status = "clean";
    this._attributeObserver?.disconnect();
    this._attributeObserver = null;
    // Native fallback: clear only the validity gate this controller set; an
    // author-set custom validity (different message) survives teardown. The
    // aria-invalid marker is component-owned independently: remove it even
    // when the application already cleared the message itself.
    if (this._validityMessage && this.input.validationMessage === this._validityMessage) {
      this.setValidity("");
    } else if (this._ariaInvalidOwned) {
      this.input.removeAttribute("aria-invalid");
    }
    this._validityMessage = "";
    this._ariaInvalidOwned = false;
    if (this._generatedMaxLength !== null) this.input.removeAttribute("maxlength");
    this._generatedMaxLength = null;
    // Restore the current submission name. When a hidden field exists it is
    // the authority — including an intentionally cleared name, which must
    // not resurrect the originally authored one.
    if (this.hidden) {
      const hiddenName = this.hidden.getAttribute("name");
      if (hiddenName) this.input.setAttribute("name", hiddenName);
      else this.input.removeAttribute("name");
    } else if (this._originalName) {
      this.input.setAttribute("name", this._originalName);
    }
    this.hidden?.remove();
    this.hidden = null;
  }
}
