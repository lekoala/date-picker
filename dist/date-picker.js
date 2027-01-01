/*** @lekoala/date-picker v0.8.1 - https://github.com/lekoala/date-picker ***/
(() => {
  // src/date.js
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var MONTH_RE = /^(\d{4})-(\d{2})$/;
  function isLeapYear(year) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  }
  function daysInMonth(year, month) {
    if (!Number.isInteger(year) || year < 1 || year > 9999)
      throw new RangeError("year must be an integer in 1..9999");
    if (!Number.isInteger(month) || month < 1 || month > 12)
      throw new RangeError("month must be an integer in 1..12");
    if (month === 2)
      return isLeapYear(year) ? 29 : 28;
    return [4, 6, 9, 11].includes(month) ? 30 : 31;
  }
  function parseDate(value) {
    const match = DATE_RE.exec(String(value || ""));
    if (!match)
      return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1 || year > 9999 || month < 1 || month > 12)
      return null;
    if (day < 1 || day > daysInMonth(year, month))
      return null;
    return { year, month, day };
  }
  function isDate(value) {
    return parseDate(value) !== null;
  }
  function monthKey(value) {
    const text = String(value || "");
    const monthMatch = MONTH_RE.exec(text);
    if (monthMatch) {
      const year = Number(monthMatch[1]);
      const month = Number(monthMatch[2]);
      if (year >= 1 && year <= 9999 && month >= 1 && month <= 12) {
        return `${monthMatch[1]}-${String(month).padStart(2, "0")}`;
      }
    }
    const parsed = parseDate(text);
    if (!parsed)
      throw new TypeError(`Invalid civil date/month: ${value}`);
    return `${String(parsed.year).padStart(4, "0")}-${String(parsed.month).padStart(2, "0")}`;
  }
  function toISODate(year, month, day) {
    const value = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!isDate(value))
      throw new TypeError(`Invalid civil date: ${value}`);
    return value;
  }
  function toUTCDate(parts) {
    const date = new Date(0);
    date.setUTCHours(12, 0, 0, 0);
    date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
    return date;
  }
  function fromUTCDate(date) {
    return toISODate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  function toIntlDate(value) {
    const parsed = parseDate(value);
    if (!parsed)
      throw new TypeError(`Invalid civil date: ${value}`);
    return toUTCDate(parsed);
  }
  function compareDates(a, b) {
    if (!isDate(a) || !isDate(b))
      throw new TypeError("compareDates() expects YYYY-MM-DD values");
    return a === b ? 0 : a < b ? -1 : 1;
  }
  function addDays(value, amount) {
    const parsed = parseDate(value);
    if (!parsed || !Number.isInteger(amount))
      throw new TypeError("addDays() expects a date and integer amount");
    const date = toUTCDate(parsed);
    date.setUTCDate(date.getUTCDate() + amount);
    return fromUTCDate(date);
  }
  function addMonths(value, amount) {
    const parsed = parseDate(value);
    if (!parsed || !Number.isInteger(amount))
      throw new TypeError("addMonths() expects a date and integer amount");
    const absoluteMonth = parsed.year * 12 + (parsed.month - 1) + amount;
    const year = Math.floor(absoluteMonth / 12);
    const monthIndex = (absoluteMonth % 12 + 12) % 12;
    const month = monthIndex + 1;
    const day = Math.min(parsed.day, daysInMonth(year, month));
    return toISODate(year, month, day);
  }
  function addYears(value, amount) {
    const parsed = parseDate(value);
    if (!parsed || !Number.isInteger(amount))
      throw new TypeError("addYears() expects a date and integer amount");
    const year = parsed.year + amount;
    const day = Math.min(parsed.day, daysInMonth(year, parsed.month));
    return toISODate(year, parsed.month, day);
  }
  function shiftMonth(month, amount) {
    const start = `${monthKey(month)}-01`;
    return monthKey(addMonths(start, amount));
  }
  function stepMonthKey(month, amount) {
    const [year, index] = month.split("-").map(Number);
    const absolute = year * 12 + (index - 1) + amount;
    const stepYear = Math.floor(absolute / 12);
    const stepMonth = (absolute % 12 + 12) % 12 + 1;
    if (stepYear < 1 || stepYear > 9999)
      return null;
    return `${String(stepYear).padStart(4, "0")}-${String(stepMonth).padStart(2, "0")}`;
  }
  function startOfMonth(value) {
    return `${monthKey(value)}-01`;
  }
  function endOfMonth(value) {
    const parsed = parseDate(`${monthKey(value)}-01`);
    if (!parsed)
      throw new TypeError(`Invalid month: ${value}`);
    return toISODate(parsed.year, parsed.month, daysInMonth(parsed.year, parsed.month));
  }
  function dayOfWeek(value) {
    const parsed = parseDate(value);
    if (!parsed)
      throw new TypeError(`Invalid civil date: ${value}`);
    return toUTCDate(parsed).getUTCDay();
  }
  function normalizeFirstDay(firstDay) {
    if (firstDay === 7)
      return 0;
    if (!Number.isInteger(firstDay) || firstDay < 0 || firstDay > 6)
      throw new RangeError("firstDay must be 0..6 (Sunday=0, 7 accepted as Sunday alias)");
    return firstDay;
  }
  function startOfWeek(value, firstDay = 1) {
    const offset = (dayOfWeek(value) - normalizeFirstDay(firstDay) + 7) % 7;
    return addDays(value, -offset);
  }
  function endOfWeek(value, firstDay = 1) {
    return addDays(startOfWeek(value, firstDay), 6);
  }
  function getMonthWeeks(value, options = {}) {
    options = options ?? {};
    const firstDay = options.firstDay ?? 1;
    const start = startOfWeek(startOfMonth(value), firstDay);
    const end = endOfWeek(endOfMonth(value), firstDay);
    const weeks = [];
    let cursor = start;
    for (;; ) {
      const week = [];
      for (let i = 0;i < 7; i++)
        week.push(addDays(cursor, i));
      weeks.push(week);
      if (compareDates(week[6], end) >= 0) {
        if (!options.fixedWeeks || weeks.length >= 6 || compareDates(week[6], addDays("9999-12-31", -7)) > 0)
          break;
      }
      cursor = addDays(cursor, 7);
    }
    return weeks;
  }
  function dayOrdinal(year, month, day) {
    const base = toUTCDate({ year: 1, month: 1, day: 1 });
    return Math.round((toUTCDate({ year, month, day }).getTime() - base.getTime()) / 86400000);
  }
  function clampDisplayMonth(value, firstDay = 1) {
    const normalized = normalizeFirstDay(firstDay);
    const maxOrdinal = dayOrdinal(9999, 12, 31);
    let key = monthKey(value);
    for (;; ) {
      const parsed = parseDate(`${key}-01`);
      if (!parsed)
        throw new TypeError(`Invalid civil date/month: ${value}`);
      const startOrdinal = dayOrdinal(parsed.year, parsed.month, 1);
      const startOffset = (toUTCDate(parsed).getUTCDay() - normalized + 7) % 7;
      if (startOrdinal - startOffset < 0) {
        key = shiftMonth(key, 1);
        continue;
      }
      const lastDay = daysInMonth(parsed.year, parsed.month);
      const endParts = { year: parsed.year, month: parsed.month, day: lastDay };
      const endOrdinal = startOrdinal + lastDay - 1;
      const endOffset = (toUTCDate(endParts).getUTCDay() - normalized + 7) % 7;
      if (endOrdinal - endOffset + 6 > maxOrdinal) {
        key = shiftMonth(key, -1);
        continue;
      }
      return key;
    }
  }
  function clampDate(value, min = "", max = "") {
    if (!isDate(value))
      throw new TypeError(`Invalid civil date: ${value}`);
    if (min && compareDates(value, min) < 0)
      return min;
    if (max && compareDates(value, max) > 0)
      return max;
    return value;
  }
  function todayISO() {
    const now = new Date;
    return toISODate(now.getFullYear(), now.getMonth() + 1, now.getDate());
  }
  function isoWeekNumber(value) {
    const parsed = parseDate(value);
    if (!parsed)
      throw new TypeError(`Invalid civil date: ${value}`);
    const date = toUTCDate(parsed);
    const day = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - day);
    const yearStart = new Date(0);
    yearStart.setUTCHours(12, 0, 0, 0);
    yearStart.setUTCFullYear(date.getUTCFullYear(), 0, 1);
    return Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  }

  // src/calendar-model.js
  class CalendarModel {
    constructor(options = {}) {
      const today = todayISO();
      this.firstDay = normalizeFirstDay(options.firstDay ?? 1);
      this.value = options.value && isDate(options.value) ? options.value : "";
      this.focused = options.focused && isDate(options.focused) ? options.focused : this.value || today;
      this.display = options.display ? monthKey(options.display) : monthKey(this.focused);
    }
    setValue(value) {
      if (value && !isDate(value))
        throw new TypeError(`Invalid value: ${value}`);
      this.value = value || "";
      return this.value;
    }
    setDisplay(value) {
      const target = monthKey(value);
      const day = Number(this.focused.slice(8, 10)) || 1;
      const next = addMonths(`${target}-01`, 0);
      const candidate = addDays(next, Math.max(0, day - 1));
      this.focused = monthKey(candidate) === target ? candidate : addDays(`${shiftMonth(target, 1)}-01`, -1);
      this.display = target;
      return this.display;
    }
    setFocused(value, options = {}) {
      if (!isDate(value))
        throw new TypeError(`Invalid focused date: ${value}`);
      this.focused = value;
      if (options.follow !== false)
        this.display = monthKey(value);
      return this.focused;
    }
    moveFocusDays(amount) {
      return this.setFocused(addDays(this.focused, amount));
    }
    moveFocusMonths(amount) {
      return this.setFocused(addMonths(this.focused, amount));
    }
    moveFocusYears(amount) {
      return this.setFocused(addYears(this.focused, amount));
    }
    focusWeekStart() {
      return this.setFocused(startOfWeek(this.focused, this.firstDay));
    }
    focusWeekEnd() {
      return this.setFocused(endOfWeek(this.focused, this.firstDay));
    }
    navigateMonth(amount) {
      const target = shiftMonth(this.display, amount);
      this.setDisplay(target);
      return this.display;
    }
  }

  // src/control-classes.js
  function normalizeControlClass(value) {
    if (typeof value !== "string")
      return "";
    return [
      ...new Set(value.split(/\s+/).filter((token) => token && !token.startsWith("dp-") && ![...token].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)))
    ].join(" ");
  }
  function sameControlClasses(a, b) {
    return a.month === b.month && a.year === b.year && a.nav === b.nav;
  }
  var defaults = { month: "", year: "", nav: "" };
  function getDefaultControlClasses() {
    return { ...defaults };
  }
  function normalizeControlClasses(classes) {
    if (classes == null)
      return null;
    const result = {};
    for (const role of ["month", "year", "nav"]) {
      if (Object.hasOwn(classes, role))
        result[role] = normalizeControlClass(classes[role]);
    }
    return result;
  }
  function usesDefaultControlClasses(classes) {
    return classes == null || ["month", "year", "nav"].some((role) => !Object.hasOwn(classes, role));
  }
  function resolveControlClasses(classes) {
    return { ...getDefaultControlClasses(), ...normalizeControlClasses(classes) };
  }
  function setDefaultControlClasses(classes) {
    const next = resolveControlClasses(classes);
    if (sameControlClasses(defaults, next))
      return;
    defaults = next;
    for (const listener of listeners)
      listener();
  }
  var listeners = new Set;
  function subscribeDefaultControlClasses(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  // src/date-range.js
  function normalizeRange(range) {
    if (range == null)
      return { start: "", end: "" };
    if (typeof range !== "object")
      throw new TypeError("highlightedRange expects { start, end }");
    const { start = "", end = "" } = range;
    if (start && !isDate(start))
      throw new TypeError(`Invalid range start: ${start}`);
    if (end && !isDate(end))
      throw new TypeError(`Invalid range end: ${end}`);
    if (!start && end)
      throw new TypeError("highlightedRange cannot define an end without a start");
    if (start && end && compareDates(end, start) < 0)
      throw new TypeError("highlightedRange must be ordered; start must be on or before end");
    return { start, end };
  }
  function rangePosition(date, range) {
    if (!range || !isDate(date))
      return "";
    const { start, end } = range;
    if (!start || !isDate(start))
      return "";
    if (start === date)
      return end ? end === date ? "single" : "start" : "start";
    if (end && end === date)
      return "end";
    if (end && compareDates(date, start) >= 0 && compareDates(date, end) <= 0)
      return "in";
    return "";
  }
  function projectRange(state, date, editable = () => true) {
    if (!isDate(date))
      throw new TypeError(`Invalid range activation: ${date}`);
    const { start, end, activeEndpoint } = state;
    const refuse = (endpoint) => ({
      status: "refused",
      endpoint,
      changedEndpoints: [],
      range: { start, end },
      activeEndpoint
    });
    const changesFor = (range) => {
      const changed = [];
      if (range.start !== start)
        changed.push("start");
      if (range.end !== end)
        changed.push("end");
      return changed;
    };
    const complete = Boolean(start && end && compareDates(end, start) >= 0);
    if (complete && (compareDates(date, start) < 0 || compareDates(date, end) > 0)) {
      const endpoint = compareDates(date, start) < 0 ? "start" : "end";
      if (!editable(endpoint))
        return refuse(endpoint);
      const range = endpoint === "start" ? { start: date, end } : { start, end: date };
      return {
        status: "complete",
        endpoint,
        changedEndpoints: changesFor(range),
        range,
        activeEndpoint: endpoint
      };
    }
    if (activeEndpoint === "end") {
      if (start && !end && compareDates(date, start) < 0) {
        if (!editable("start"))
          return refuse("start");
        if (!editable("end"))
          return refuse("end");
        const range = { start: date, end: start };
        return {
          status: "complete",
          endpoint: "end",
          changedEndpoints: changesFor(range),
          range,
          activeEndpoint: "end"
        };
      }
      if (start && compareDates(date, start) < 0)
        return refuse("end");
      if (!editable("end"))
        return refuse("end");
      const range = { start, end: date };
      return {
        status: start ? "complete" : "pending",
        endpoint: "end",
        changedEndpoints: changesFor(range),
        range,
        activeEndpoint: "end"
      };
    }
    if (end && !start && compareDates(date, end) > 0) {
      if (!editable("start"))
        return refuse("start");
      if (!editable("end"))
        return refuse("end");
      const range = { start: end, end: date };
      return {
        status: "complete",
        endpoint: "start",
        changedEndpoints: changesFor(range),
        range,
        activeEndpoint: "start"
      };
    }
    if (start && end && compareDates(date, end) > 0)
      return refuse("start");
    if (!editable("start"))
      return refuse("start");
    const canContinue = editable("end");
    const range = { start: date, end };
    return {
      status: "pending",
      endpoint: "start",
      changedEndpoints: changesFor(range),
      range,
      activeEndpoint: canContinue ? "end" : activeEndpoint,
      ...canContinue ? {} : { close: true }
    };
  }
  function previewRange(state, date, editable = () => true) {
    if (!isDate(date))
      return null;
    if (Boolean(state.start) === Boolean(state.end))
      return null;
    const transition = projectRange(state, date, editable);
    if (transition.status === "refused")
      return null;
    const { start, end } = transition.range;
    if (!start || end && compareDates(end, start) < 0)
      return null;
    return { start, end };
  }
  function displayableRange({ start, end }) {
    if (!start)
      return { start: "", end: "" };
    if (end && compareDates(end, start) < 0)
      return { start, end: "" };
    return { start, end };
  }

  // src/date-mask.js
  var ASCII_DIGIT = /^[0-9]$/;
  var DATE_SEPARATORS = new Set(["/", "-", ".", " "]);
  var BIDI = /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/u;

  class DateMask {
    #toLocalDigit;
    #toAsciiText;
    constructor(options) {
      this.#toLocalDigit = options.toLocalDigit;
      this.#toAsciiText = options.toAsciiText;
      this.widths = options.order.map((part) => part === "year" ? 4 : 2);
      this.separator = options.separator;
      this.total = this.widths.reduce((sum, width) => sum + width, 0);
    }
    #asciiDigit(char) {
      if (ASCII_DIGIT.test(char))
        return char;
      const mapped = this.#toAsciiText(char);
      return ASCII_DIGIT.test(mapped) ? mapped : "";
    }
    isDigit(char) {
      return this.#asciiDigit(char) !== "";
    }
    digits(text) {
      let out = "";
      for (const char of String(text || "")) {
        const digit = this.#asciiDigit(char);
        if (digit)
          out += digit;
      }
      return out;
    }
    countDigits(text, index) {
      return this.digits(String(text || "").slice(0, Math.max(0, index))).length;
    }
    #localize(chunk) {
      let out = "";
      for (const digit of chunk)
        out += this.#toLocalDigit(digit);
      return out;
    }
    render(digits) {
      const list = Array.from(String(digits || "").slice(0, this.total));
      let out = "";
      let index = 0;
      for (let group = 0;group < this.widths.length; group++) {
        const width = this.widths[group];
        const chunk = list.slice(index, index + width).join("");
        out += this.#localize(chunk);
        index += width;
        if (group < this.widths.length - 1 && chunk.length === width && index < list.length) {
          out += this.separator;
        }
      }
      return out;
    }
    caretIndex(digits, digitCount) {
      const count = Math.max(0, Math.min(digitCount, this.total));
      return this.render(String(digits || "").slice(0, count)).length;
    }
    #groupEnd(count) {
      let total = 0;
      for (const width of this.widths) {
        total += width;
        if (count === total)
          return true;
      }
      return false;
    }
    accepts(text) {
      const chars = [];
      for (const char of String(text || "")) {
        if (this.isDigit(char))
          chars.push("d");
        else if (BIDI.test(char))
          continue;
        else if (DATE_SEPARATORS.has(char) || /\s/u.test(char) || this.separator.includes(char)) {
          chars.push("s");
        } else
          return false;
      }
      let count = 0;
      for (let index = 0;index < chars.length; index++) {
        if (chars[index] === "s") {
          if (count === 0 || !this.#groupEnd(count))
            return false;
          if (chars[index + 1] === "s")
            return false;
          continue;
        }
        count++;
        if (count > this.total)
          return false;
      }
      return true;
    }
  }
  function createDateMask(options) {
    return new DateMask(options);
  }

  // src/intl.js
  var BIDI2 = /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g;
  var dateFormatters = new Map;
  var digitMaps = new Map;
  var monthNameCache = new Map;
  var weekdayNameCache = new Map;
  function cached(cache, key, create) {
    const existing = cache.get(key);
    if (existing !== undefined)
      return existing;
    const value = create();
    const oldest = cache.keys().next().value;
    if (cache.size >= 64 && oldest !== undefined)
      cache.delete(oldest);
    cache.set(key, value);
    return value;
  }
  function dateFormatter(locale, options) {
    const key = JSON.stringify([locale, options]);
    return cached(dateFormatters, key, () => new Intl.DateTimeFormat(locale, options));
  }
  function resolveLocale(locale = "") {
    if (locale)
      return locale;
    if (typeof document !== "undefined" && document.documentElement.lang)
      return document.documentElement.lang;
    if (typeof navigator !== "undefined" && navigator.language)
      return navigator.language;
    return "en-US";
  }
  function digitMap(locale) {
    return cached(digitMaps, locale, () => {
      const formatter = new Intl.NumberFormat(locale, { useGrouping: false });
      const map = new Map;
      for (let i = 0;i <= 9; i++)
        map.set(formatter.format(i), String(i));
      return map;
    });
  }
  function normalizeDigits(text, locale, options = {}) {
    let result = String(text || "").replace(BIDI2, "");
    if (options.trim !== false)
      result = result.trim();
    for (const [local, ascii] of digitMap(locale))
      result = result.split(local).join(ascii);
    return result;
  }
  function formatLongDate(value, locale = "") {
    const resolved = resolveLocale(locale);
    return dateFormatter(resolved, {
      calendar: "gregory",
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC"
    }).format(toIntlDate(value));
  }
  function formatMonthYear(value, locale = "") {
    const resolved = resolveLocale(locale);
    return dateFormatter(resolved, {
      calendar: "gregory",
      year: "numeric",
      month: "long",
      timeZone: "UTC"
    }).format(toIntlDate(`${value.slice(0, 7)}-15`));
  }
  function monthYearOrder(locale = "") {
    const resolved = resolveLocale(locale);
    try {
      const parts = dateFormatter(resolved, {
        calendar: "gregory",
        year: "numeric",
        month: "long",
        timeZone: "UTC"
      }).formatToParts(toIntlDate("2026-09-15"));
      let monthIndex = -1;
      let yearIndex = -1;
      parts.forEach((part, index) => {
        const type = part.type;
        if (type === "month") {
          if (monthIndex < 0)
            monthIndex = index;
        } else if (type === "year" || type === "relatedYear" || type === "yearName") {
          if (yearIndex < 0)
            yearIndex = index;
        }
      });
      if (monthIndex >= 0 && yearIndex >= 0)
        return yearIndex < monthIndex ? ["year", "month"] : ["month", "year"];
    } catch {}
    return ["month", "year"];
  }
  function monthNames(locale = "", style = "long") {
    const resolved = resolveLocale(locale);
    return [
      ...cached(monthNameCache, `${resolved}|${style}`, () => {
        const formatter = dateFormatter(resolved, { calendar: "gregory", month: style, timeZone: "UTC" });
        return Array.from({ length: 12 }, (_, index) => formatter.format(toIntlDate(`2026-${String(index + 1).padStart(2, "0")}-15`)));
      })
    ];
  }
  function weekdayNames(locale = "", firstDay = 1, style = "short") {
    const resolved = resolveLocale(locale);
    const normalized = normalizeFirstDay(firstDay);
    return [
      ...cached(weekdayNameCache, `${resolved}|${normalized}|${style}`, () => {
        const formatter = dateFormatter(resolved, {
          calendar: "gregory",
          weekday: style,
          timeZone: "UTC"
        });
        const sunday = toIntlDate("2026-01-04");
        return Array.from({ length: 7 }, (_, index) => {
          const date = new Date(sunday);
          date.setUTCDate(sunday.getUTCDate() + (normalized + index) % 7);
          return formatter.format(date);
        });
      })
    ];
  }
  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function createDateAdapter(locale = "") {
    const resolved = resolveLocale(locale);
    const formatter = dateFormatter(resolved, {
      calendar: "gregory",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "UTC"
    });
    const sample = toIntlDate("2006-11-22");
    const parts = formatter.formatToParts(sample).filter((part) => part.type !== "literal" || part.value);
    const order = parts.filter((part) => ["day", "month", "year"].includes(part.type)).map((part) => part.type);
    const placeholder = parts.map((part) => {
      if (part.type === "day")
        return "DD";
      if (part.type === "month")
        return "MM";
      if (part.type === "year")
        return "YYYY";
      return part.value.replace(BIDI2, "");
    }).join("");
    const pattern = parts.map((part) => {
      if (part.type === "day" || part.type === "month")
        return "(\\d{1,2})";
      if (part.type === "year")
        return "(\\d{4})";
      const literal = normalizeDigits(part.value, resolved, { trim: false });
      return escapeRegExp(literal).replace(/\s+/g, "\\s*");
    }).join("");
    const rawLiterals = parts.filter((part) => part.type === "literal").map((part) => part.value);
    const literals = rawLiterals.map((literal) => normalizeDigits(literal, resolved, { trim: false }));
    const separator = order.length === 3 && literals.length === 2 && literals[0] === literals[1] && literals[0].length > 0 && !/[\s\d]/u.test(literals[0]) ? literals[0] : "";
    const localDigits = [...digitMap(resolved)].reduce((map, [local, ascii]) => map.set(ascii, local), new Map);
    const maskLiteral = separator ? rawLiterals[0] : "";
    const mask = separator && [...localDigits.values()].every((digit) => Array.from(digit).length === 1) ? createDateMask({
      order,
      separator: maskLiteral,
      toLocalDigit: (digit) => localDigits.get(digit) ?? digit,
      toAsciiText: (text) => normalizeDigits(text, resolved, { trim: false })
    }) : null;
    const formattedSample = formatter.format(sample);
    const usableMask = mask && mask.render(mask.digits(formattedSample)) === formattedSample ? mask : null;
    const numericGroups = order.map((type) => type === "year" ? "(\\d{4})" : "(\\d{1,2})");
    const regex = separator ? new RegExp(`^\\s*${numericGroups.join(`[\\s/.\\-${escapeRegExp(separator)}]+`)}\\s*$`) : new RegExp(`^\\s*${pattern}\\s*$`);
    const compactRegex = new RegExp(`^\\s*${order.map((type) => type === "year" ? "(\\d{4})" : "(\\d{2})").join("")}\\s*$`);
    return {
      locale: resolved,
      placeholder,
      entryLength: formattedSample.length,
      mask: usableMask,
      format(value) {
        if (!isDate(value))
          return "";
        if (value >= "1000-01-01")
          return formatter.format(toIntlDate(value));
        return formatter.formatToParts(toIntlDate(value)).map((part) => {
          if (part.type !== "year")
            return part.value;
          const year = Number(normalizeDigits(part.value, resolved, { trim: false }));
          if (!Number.isInteger(year) || year < 1 || year > 9999)
            return part.value;
          return String(year).padStart(4, "0").split("").map((digit) => localDigits.get(digit) ?? digit).join("");
        }).join("");
      },
      parse(text) {
        const normalized = normalizeDigits(text, resolved);
        if (isDate(normalized))
          return normalized;
        const match = compactRegex.exec(normalized) || regex.exec(normalized);
        if (!match)
          return "";
        const values = {};
        order.forEach((type, index) => {
          values[type] = Number(match[index + 1]);
        });
        if (!values.year || !values.month || !values.day)
          return "";
        try {
          return toISODate(values.year, values.month, values.day);
        } catch {
          return "";
        }
      }
    };
  }

  // src/day-view.js
  function weekDetail(start) {
    const weekYear = Number(addDays(start, 3).slice(0, 4));
    return { start, end: addDays(start, 6), week: isoWeekNumber(start), weekYear };
  }
  function weekView(days, actions, min, max, label) {
    const start = days[0];
    if (!actions || min && days[6] < min || max && start > max) {
      return { start, number: String(isoWeekNumber(start)), name: "" };
    }
    const { week, weekYear } = weekDetail(start);
    return { start, number: String(week), name: `${label} ${week}, ${weekYear}` };
  }
  var RANGE_LABELS = { start: "rangeStart", end: "rangeEnd", in: "rangeInRange", single: "rangeSingle" };
  var flag = (on) => on ? "true" : null;
  function dayView(date, state, context) {
    const position = rangePosition(date, context.range);
    const disabled = Boolean(state.disabled);
    const today = date === context.today;
    const selected = date === context.value;
    const rangeLabel = context.preview ? "" : RANGE_LABELS[position] || "";
    const label = [
      formatLongDate(date, context.locale),
      typeof state.description === "string" ? state.description : "",
      rangeLabel ? context.messages[rangeLabel] : "",
      disabled ? context.messages.unavailable : ""
    ].filter(Boolean).join(". ");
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
      "aria-label": label
    };
  }

  // src/messages.js
  var DEFAULT_MESSAGES = {
    chooseDate: "Choose date",
    changeDate: "Change date",
    previousMonth: "Previous month",
    nextMonth: "Next month",
    month: "Month",
    year: "Year",
    calendar: "Choose a date",
    unavailable: "Unavailable",
    invalidDate: "Enter a valid date",
    outOfRangeDate: "Date outside the allowed range",
    unavailableDate: "This date is unavailable",
    checkingDate: "Checking date availability…",
    formatHint: "Format",
    week: "Week",
    rangeStart: "Range start",
    rangeInRange: "Inside range",
    rangeEnd: "Range end",
    rangeSingle: "Range of one day",
    rangeOrderStart: "Start must be on or before end",
    rangeOrderEnd: "End must be on or after start"
  };
  var defaults2 = { ...DEFAULT_MESSAGES };
  function getDefaultMessages() {
    return { ...defaults2 };
  }
  function setDefaultMessages(messages) {
    defaults2 = { ...defaults2, ...messages };
    for (const listener of listeners2)
      listener();
  }
  var listeners2 = new Set;
  function subscribeDefaultMessages(listener) {
    listeners2.add(listener);
    return () => {
      listeners2.delete(listener);
    };
  }

  // src/session.js
  function createSession() {
    return new AbortController;
  }
  function guard(signal, callback) {
    return () => {
      if (!signal.aborted)
        callback();
    };
  }

  // src/source.js
  function normalizeDateStates(payload) {
    const raw = payload && typeof payload === "object" && !Array.isArray(payload) && "dates" in payload ? payload.dates : payload;
    const map = new Map;
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (!item || typeof item !== "object" || !("date" in item))
          continue;
        const { date, ...state } = item;
        if (!isDate(String(date)))
          continue;
        map.set(String(date), state);
      }
      return map;
    }
    if (raw && typeof raw === "object") {
      for (const [date, state] of Object.entries(raw)) {
        if (!isDate(date))
          continue;
        map.set(date, state && typeof state === "object" ? state : {});
      }
    }
    return map;
  }

  // src/upgrade-properties.js
  function upgradeProperties(element, properties) {
    for (const property of properties) {
      if (!Object.hasOwn(element, property))
        continue;
      const value = Reflect.get(element, property);
      Reflect.deleteProperty(element, property);
      Reflect.set(element, property, value);
    }
  }

  // src/date-calendar.js
  var uid = 0;
  function escapeHtml(value) {
    return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  }
  function parseFirstDay(value) {
    const parsed = Number(value);
    if (parsed === 7)
      return 0;
    return Number.isInteger(parsed) && parsed >= 0 && parsed <= 6 ? parsed : 1;
  }
  function yearOf(month) {
    return Number(month.slice(0, 4));
  }
  function renderWeekNumber(header, { start, number, name }) {
    let button = header.querySelector("button");
    if (!name) {
      if (button || header.textContent !== number)
        header.textContent = number;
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
    if (button.getAttribute("aria-label") !== name)
      button.setAttribute("aria-label", name);
  }

  class DateCalendarElement extends HTMLElement {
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
      "month-format"
    ];
    static setDefaultControlClasses(classes) {
      setDefaultControlClasses(classes);
    }
    static getDefaultControlClasses() {
      return getDefaultControlClasses();
    }
    static setDefaultMessages(messages) {
      setDefaultMessages(messages);
    }
    static getDefaultMessages() {
      return getDefaultMessages();
    }
    #id = `date-calendar-${++uid}`;
    #model = new CalendarModel;
    #connected = false;
    #session = null;
    #rendering = false;
    #dom = null;
    #gridKey = "";
    #source = null;
    #sourceStates = new Map;
    #loadedRanges = new Set;
    #loadController = null;
    #loadingKey = "";
    #loadingPromise = null;
    #dateState = null;
    #renderDay = null;
    #isDateDisabled = null;
    #highlightedRange = { start: "", end: "" };
    #renderedStates = new Map;
    #messages = null;
    #controlClasses = null;
    #stopDefaultMessages = null;
    #stopDefaultControlClasses = null;
    constructor() {
      super();
      this._activationHost = null;
    }
    connectedCallback() {
      if (this.#connected)
        return;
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
        "display"
      ]);
      this.#normalizeAttributes();
      this.#syncModel();
      upgradeProperties(this, ["focusedDate"]);
      this.#stopDefaultControlClasses = subscribeDefaultControlClasses(() => {
        if (usesDefaultControlClasses(this.#controlClasses))
          this.render();
      });
      this.#stopDefaultMessages = subscribeDefaultMessages(() => {
        if (this.#messages === null)
          this.render();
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
    #normalizeAttributes() {
      const value = this.getAttribute("value");
      if (value && !isDate(value))
        this.removeAttribute("value");
      for (const name of ["min", "max"]) {
        const raw = this.getAttribute(name);
        if (raw && !isDate(raw))
          this.removeAttribute(name);
      }
    }
    attributeChangedCallback(name, _oldValue, newValue) {
      if (this.#rendering)
        return;
      if (!this.#connected)
        return;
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
          if (monthKey(newValue) !== newValue)
            throw new TypeError("Non-canonical month");
        } catch {
          this.#reflect("display", this.#model.display);
          return;
        }
      }
      this.#syncModel();
      this.render();
    }
    #queueFocus(callback) {
      const session = this.#session;
      if (!session)
        return;
      queueMicrotask(guard(session.signal, callback));
    }
    get locale() {
      return resolveLocale(this.getAttribute("locale") || "");
    }
    set locale(value) {
      if (value)
        this.setAttribute("locale", value);
      else
        this.removeAttribute("locale");
    }
    get value() {
      return this.#model.value;
    }
    set value(value) {
      const next = value || "";
      if (next && !isDate(next))
        throw new TypeError(`Invalid calendar value: ${next}`);
      if (next === this.#model.value) {
        this.#reflect("value", next);
        return;
      }
      this.#model.setValue(next);
      this.#reflect("value", next);
      if (this.#connected)
        this.#paint();
    }
    get display() {
      return this.#model.display;
    }
    set display(value) {
      this.#setDisplay(value, { emit: false });
    }
    get focusedDate() {
      return this.#model.focused;
    }
    set focusedDate(value) {
      const next = value || "";
      if (next === this.#model.focused)
        return;
      this.focusDate(next, { moveFocus: false });
    }
    get min() {
      const value = this.getAttribute("min") || "";
      return isDate(value) ? value : "";
    }
    set min(value) {
      if (value)
        this.setAttribute("min", value);
      else
        this.removeAttribute("min");
    }
    get max() {
      const value = this.getAttribute("max") || "";
      return isDate(value) ? value : "";
    }
    set max(value) {
      if (value)
        this.setAttribute("max", value);
      else
        this.removeAttribute("max");
    }
    get firstDay() {
      return parseFirstDay(this.getAttribute("first-day") || "1");
    }
    set firstDay(value) {
      this.setAttribute("first-day", String(value));
    }
    get selection() {
      return this.getAttribute("selection") === "none" ? "none" : "single";
    }
    set selection(value) {
      this.setAttribute("selection", value === "none" ? "none" : "single");
    }
    get monthFormat() {
      return this.getAttribute("month-format") === "short" ? "short" : "long";
    }
    set monthFormat(value) {
      if (value === "short")
        this.setAttribute("month-format", "short");
      else
        this.removeAttribute("month-format");
    }
    get highlightedRange() {
      return { ...this.#highlightedRange };
    }
    set highlightedRange(value) {
      this.#highlightedRange = normalizeRange(value);
      if (this.#connected)
        this.#paint();
    }
    get fixedWeeks() {
      return this.hasAttribute("fixed-weeks");
    }
    set fixedWeeks(value) {
      this.toggleAttribute("fixed-weeks", Boolean(value));
    }
    get showWeekNumbers() {
      return this.hasAttribute("show-week-numbers");
    }
    set showWeekNumbers(value) {
      this.toggleAttribute("show-week-numbers", Boolean(value));
    }
    get weekActions() {
      return this.hasAttribute("week-actions");
    }
    set weekActions(value) {
      this.toggleAttribute("week-actions", Boolean(value));
    }
    get controlClasses() {
      return resolveControlClasses(this.#controlClasses);
    }
    set controlClasses(value) {
      const previous = this.controlClasses;
      this.#controlClasses = normalizeControlClasses(value);
      if (sameControlClasses(previous, this.controlClasses))
        return;
      if (this.#connected)
        this.render();
    }
    get messages() {
      return this.#messages ?? getDefaultMessages();
    }
    set messages(value) {
      this.#messages = value == null ? null : { ...getDefaultMessages(), ...value };
      if (this.#connected)
        this.render();
    }
    get source() {
      return this.#source;
    }
    set source(value) {
      const next = value || null;
      if (next === this.#source)
        return;
      this.#source = next;
      this.refreshSource();
    }
    get dateState() {
      return this.#dateState;
    }
    set dateState(value) {
      this.#dateState = typeof value === "function" ? value : null;
      if (this.#connected)
        this.render();
    }
    get renderDay() {
      return this.#renderDay;
    }
    set renderDay(value) {
      this.#renderDay = typeof value === "function" ? value : null;
      if (this.#connected)
        this.render();
    }
    get isDateDisabled() {
      return this.#isDateDisabled;
    }
    set isDateDisabled(value) {
      this.#isDateDisabled = typeof value === "function" ? value : null;
      if (this.#connected)
        this.render();
    }
    #syncModel() {
      const firstDay = this.firstDay;
      this.#model.firstDay = firstDay;
      const attrValue = this.getAttribute("value") || "";
      if (!attrValue || isDate(attrValue))
        this.#model.value = attrValue;
      const attrDisplay = this.getAttribute("display") || "";
      if (attrDisplay) {
        try {
          this.#model.setDisplay(clampDisplayMonth(attrDisplay, firstDay));
        } catch {}
      } else if (this.#model.value) {
        this.#model.focused = this.#model.value;
      }
      this.#model.setFocused(this.#clamp(this.#model.focused));
      if (this.hasAttribute("display"))
        this.#reflect("display", this.#model.display);
    }
    #reflect(name, value) {
      this.#rendering = true;
      if (value) {
        if (this.getAttribute(name) !== value)
          this.setAttribute(name, value);
      } else if (this.hasAttribute(name)) {
        this.removeAttribute(name);
      }
      this.#rendering = false;
    }
    #clamp(value) {
      const bounded = clampDate(value, this.min, this.max);
      const month = monthKey(bounded);
      const safeMonth = clampDisplayMonth(month, this.firstDay);
      if (safeMonth === month)
        return bounded;
      const day = Number(bounded.slice(8, 10)) || 1;
      const candidate = addDays(`${safeMonth}-01`, day - 1);
      const last = endOfMonth(safeMonth);
      return compareDates(candidate, last) > 0 ? last : candidate;
    }
    #weeks(display = this.display) {
      return getMonthWeeks(clampDisplayMonth(display, this.firstDay), {
        firstDay: this.firstDay,
        fixedWeeks: this.fixedWeeks
      });
    }
    #range(display = this.display) {
      const weeks = this.#weeks(display);
      const first = weeks[0];
      const last = weeks[weeks.length - 1];
      if (!first || !last)
        throw new Error("Calendar month produced no weeks");
      return { start: first[0], end: last[6] };
    }
    getDateState(date) {
      return this.#resolveDateState(date, this.min, this.max);
    }
    #resolveDateState(date, min, max) {
      const fromSource = this.#sourceStates.get(date) || {};
      const local = this.#dateState?.(date, { ...fromSource }) || {};
      const state = { ...fromSource, ...local };
      const outsideBounds = min && compareDates(date, min) < 0 || max && compareDates(date, max) > 0;
      const explicitlyEnabled = state.enabled === true;
      const disabledByRule = explicitlyEnabled ? false : Boolean(this.#isDateDisabled?.(date));
      const disabled = Boolean(outsideBounds) || Boolean(state.disabled) || disabledByRule;
      return { ...state, disabled };
    }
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
    async ensureDate(date) {
      if (!isDate(date) || !this.#source)
        return true;
      if (!this.#connected)
        return false;
      return await this.#loadDisplay(monthKey(date)) === "loaded";
    }
    async #loadDisplay(display) {
      if (!this.#source)
        return "loaded";
      const range = this.#range(display);
      const key = `${range.start}/${range.end}`;
      if (this.#loadedRanges.has(key))
        return "loaded";
      if (key === this.#loadingKey && this.#loadingPromise)
        return this.#loadingPromise;
      this.#loadController?.abort();
      const controller = new AbortController;
      this.#loadController = controller;
      this.#loadingKey = key;
      const source = this.#source;
      const promise = (async () => {
        this.toggleAttribute("data-loading", true);
        this.dispatchEvent(new CustomEvent("dateloadstart", { detail: range, bubbles: true }));
        try {
          const loader = typeof source === "function" ? source : source?.load?.bind(source);
          if (!loader)
            throw new TypeError("Date source must be a function or expose load(range, { signal })");
          const payload = await loader(range, { signal: controller.signal });
          if (controller.signal.aborted)
            return "cancelled";
          if (payload != null && typeof payload !== "object")
            throw new TypeError("Date source payload must be an object or an array");
          if (payload && typeof payload === "object" && "dates" in payload) {
            const dates = payload.dates;
            if (dates != null && typeof dates !== "object")
              throw new TypeError("Date source payload must be an object or an array");
          }
          for (const [date, state] of normalizeDateStates(payload))
            this.#sourceStates.set(date, state);
          this.#loadedRanges.add(key);
          this.dispatchEvent(new CustomEvent("dateloadend", { detail: range, bubbles: true }));
          if (this.#dom && this.#connected && this.display === display) {
            this.#renderGrid(this.#dom);
            this.#paint();
          }
          return "loaded";
        } catch (error) {
          if (controller.signal.aborted)
            return "cancelled";
          this.dispatchEvent(new CustomEvent("dateloaderror", { detail: { ...range, error }, bubbles: true }));
          return "failed";
        } finally {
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
    #setDisplay(display, options = {}) {
      const previous = this.#model.display;
      this.#model.setDisplay(clampDisplayMonth(display, this.firstDay));
      this.#model.setFocused(this.#clamp(this.#model.focused));
      this.#reflect("display", this.#model.display);
      if (this.#connected)
        this.render();
      if (options.emit !== false && previous !== this.#model.display)
        this.#emitDisplayChange();
      return this.#model.display;
    }
    #emitDisplayChange() {
      const range = this.#range();
      this.dispatchEvent(new CustomEvent("displaychange", {
        detail: { display: this.display, ...range },
        bubbles: true
      }));
    }
    previousMonth() {
      if (!this.#canStepMonth(-1))
        return this.display;
      return this.#setDisplay(stepMonthKey(this.display, -1) ?? this.display);
    }
    nextMonth() {
      if (!this.#canStepMonth(1))
        return this.display;
      return this.#setDisplay(stepMonthKey(this.display, 1) ?? this.display);
    }
    #canStepMonth(amount) {
      const target = stepMonthKey(this.display, amount);
      if (target === null || clampDisplayMonth(target, this.firstDay) === this.display)
        return false;
      if (amount < 0)
        return !this.min || target >= monthKey(this.min);
      return !this.max || target <= monthKey(this.max);
    }
    focusDate(date, options = {}) {
      if (!isDate(date))
        throw new TypeError(`Invalid date: ${date}`);
      const next = this.#clamp(date);
      const previousDisplay = this.display;
      const previousFocused = this.#model.focused;
      const moveFocus = options.moveFocus !== false;
      this.#model.setFocused(next);
      this.#reflect("display", this.#model.display);
      if (previousDisplay !== this.display) {
        if (this.#connected)
          this.render();
        this.#emitDisplayChange();
      } else if (this.#connected && previousFocused !== this.#model.focused) {
        this.#paint();
        if (moveFocus)
          this.focusGrid();
      }
      if (moveFocus)
        this.#queueFocus(() => this.focusGrid());
    }
    focusGrid() {
      const target = this.querySelector(`.dp-day[data-date="${CSS.escape(this.focusedDate)}"]`);
      if (target instanceof HTMLElement)
        target.focus();
    }
    _syncHostValue(value) {
      const next = value || "";
      if (next === this.#model.value)
        return;
      this.#model.setValue(next);
      this.#reflect("value", next);
      if (this.#connected)
        this.#paint();
    }
    _availability(date) {
      if (this.getDateState(date).disabled)
        return "disabled";
      if (this.#source && !this.#isLoaded(date))
        return "unknown";
      return "enabled";
    }
    #isLoaded(date) {
      for (const key of this.#loadedRanges) {
        const [start, end] = key.split("/");
        if (compareDates(date, start) >= 0 && compareDates(date, end) <= 0)
          return true;
      }
      return false;
    }
    activateDate(date) {
      return this.#activate(date, "api");
    }
    #activate(date, origin) {
      if (!this.#connected || !isDate(date))
        return false;
      const availability = this._availability(date);
      if (availability === "unknown") {
        if (origin === "user")
          this.#loadDisplay(monthKey(date));
        return false;
      }
      const state = this.getDateState(date);
      if (availability === "disabled") {
        this.dispatchEvent(new CustomEvent("dateinvalid", { detail: { date, state }, bubbles: true }));
        return false;
      }
      const session = this.#session;
      const accepted = this.dispatchEvent(new CustomEvent("dateactivate", { detail: { date, state }, bubbles: true, cancelable: true }));
      if (!accepted || !session || session.signal.aborted || this.#session !== session)
        return false;
      if (this.selection === "single") {
        this.#model.setValue(date);
        this.#reflect("value", date);
        if (monthKey(date) === this.display)
          this.#paint();
        else
          this.render();
        this.dispatchEvent(new CustomEvent("datechange", { detail: { value: date }, bubbles: true }));
        this.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (monthKey(date) !== this.display) {
        this.render();
      }
      this._activationHost?.(date, origin);
      return true;
    }
    #onClick(event) {
      const target = event.target;
      if (!(target instanceof Element))
        return;
      if (target instanceof HTMLButtonElement && target.dataset.weekStart) {
        const detail = weekDetail(target.dataset.weekStart);
        this.dispatchEvent(new CustomEvent("weekactivate", { detail, bubbles: true }));
        return;
      }
      const nav = target.closest("[data-calendar-action]");
      if (nav instanceof HTMLButtonElement) {
        const action = nav.dataset.calendarAction;
        if (action === "previous")
          this.previousMonth();
        if (action === "next")
          this.nextMonth();
        return;
      }
      const cell = target.closest(".dp-day[data-date]");
      if (!(cell instanceof HTMLTableCellElement))
        return;
      const date = cell.dataset.date || "";
      if (!isDate(date))
        return;
      this.focusDate(date, { moveFocus: false });
      this.#activate(date, "user");
    }
    #onChange(event) {
      const target = event.target;
      if (target instanceof HTMLSelectElement && target.matches(".dp-month-select")) {
        this.#setDisplay(`${this.display.slice(0, 4)}-${target.value}`);
        return;
      }
      if (target instanceof HTMLInputElement && target.matches(".dp-year-input")) {
        const year = Number(target.value);
        if (!Number.isInteger(year) || year < 1 || year > 9999) {
          if (this.#connected)
            this.render(false);
          return;
        }
        this.#setDisplay(`${String(year).padStart(4, "0")}-${this.display.slice(5, 7)}`);
      }
    }
    #onFocusIn(event) {
      const target = event.target;
      if (!(target instanceof HTMLTableCellElement) || !target.matches(".dp-day[data-date]"))
        return;
      const date = target.dataset.date || "";
      if (!isDate(date))
        return;
      this.#model.focused = date;
      this.#paint();
      this.dispatchEvent(new CustomEvent("datefocus", { detail: { date, state: this.getDateState(date) }, bubbles: true }));
    }
    #onKeyDown(event) {
      const target = event.target;
      if (target instanceof HTMLButtonElement && target.dataset.weekStart) {
        if (event.key === "Escape" || event.key === "F2") {
          event.preventDefault();
          this.focusGrid();
        }
        return;
      }
      if (!(target instanceof HTMLTableCellElement) || !target.matches(".dp-day[data-date]"))
        return;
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
      const anchorFocused = this.#model.focused;
      const anchorDisplay = this.#model.display;
      this.#model.firstDay = this.firstDay;
      let recognized = true;
      let next = "";
      try {
        this.#model.setFocused(date, { follow: false });
        if (event.key === "ArrowLeft")
          this.#model.moveFocusDays(-1);
        else if (event.key === "ArrowRight")
          this.#model.moveFocusDays(1);
        else if (event.key === "ArrowUp")
          this.#model.moveFocusDays(-7);
        else if (event.key === "ArrowDown")
          this.#model.moveFocusDays(7);
        else if (event.key === "Home")
          this.#model.focusWeekStart();
        else if (event.key === "End")
          this.#model.focusWeekEnd();
        else if (event.key === "PageUp")
          event.shiftKey ? this.#model.moveFocusYears(-1) : this.#model.moveFocusMonths(-1);
        else if (event.key === "PageDown")
          event.shiftKey ? this.#model.moveFocusYears(1) : this.#model.moveFocusMonths(1);
        else
          recognized = false;
        next = this.#model.focused;
      } catch {
        next = date;
      }
      this.#model.focused = anchorFocused;
      this.#model.display = anchorDisplay;
      if (!recognized)
        return;
      event.preventDefault();
      if (next)
        this.focusDate(this.#clamp(next));
    }
    render(load = true) {
      if (!this.#connected)
        return;
      const dom = this.#dom || this.#build();
      this.#renderHeader(dom);
      this.#renderGrid(dom);
      this.#paint();
      dom.heading.textContent = formatMonthYear(`${this.display}-15`, this.locale);
      if (load)
        this.#loadDisplay(this.display);
    }
    #build() {
      const id = this.#id;
      const heading = document.createElement("h2");
      heading.id = `${id}-heading`;
      heading.className = "dp-calendar-heading dp-visually-hidden";
      heading.setAttribute("aria-live", "polite");
      const root = document.createElement("div");
      root.className = "dp-calendar-render";
      const options = Array.from({ length: 12 }, (_, index) => `<option value="${String(index + 1).padStart(2, "0")}"></option>`).join("");
      root.innerHTML = `<div class="dp-calendar-shell"><div class="dp-calendar-header"><label class="dp-visually-hidden" for="${id}-month"></label><select id="${id}-month">${options}</select><label class="dp-visually-hidden" for="${id}-year"></label><input id="${id}-year" type="number" inputmode="numeric"><button type="button" data-calendar-action="previous"><svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m4 10 4-4 4 4"/></svg></button><button type="button" data-calendar-action="next"><svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg></button></div><table id="${id}-grid" class="dp-grid" role="grid" aria-labelledby="${id}-heading"><thead></thead><tbody></tbody></table></div>`;
      this.replaceChildren(heading, root);
      const [monthLabel, yearLabel] = root.querySelectorAll("label");
      const [prev, next] = root.querySelectorAll("button");
      this.#dom = {
        heading,
        header: root.querySelector(".dp-calendar-header"),
        monthLabel,
        month: root.querySelector("select"),
        yearLabel,
        year: root.querySelector("input"),
        prev,
        next,
        head: root.querySelector("thead"),
        body: root.querySelector("tbody")
      };
      return this.#dom;
    }
    #renderHeader(dom) {
      const locale = this.locale;
      const messages = this.messages;
      const display = this.display;
      const year = yearOf(display);
      const minMonth = this.min ? monthKey(this.min) : "";
      const maxMonth = this.max ? monthKey(this.max) : "";
      const yearFirst = monthYearOrder(locale)[0] === "year";
      this.toggleAttribute("data-year-first", yearFirst);
      if (dom.header.firstElementChild !== (yearFirst ? dom.yearLabel : dom.monthLabel)) {
        const yearFocused = this.ownerDocument.activeElement === dom.year;
        if (yearFirst)
          dom.monthLabel.before(dom.yearLabel, dom.year);
        else
          dom.month.after(dom.yearLabel, dom.year);
        if (yearFocused)
          dom.year.focus();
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
      for (const [index, option] of [...dom.month.options].entries()) {
        const key = `${String(year).padStart(4, "0")}-${option.value}`;
        if (option.textContent !== names[index])
          option.textContent = names[index];
        option.disabled = Boolean(minMonth && key < minMonth || maxMonth && key > maxMonth);
        if (option.defaultSelected !== (option.value === month))
          option.defaultSelected = option.value === month;
      }
      dom.month.value = month;
      dom.year.min = String(this.min ? yearOf(this.min) : 1);
      dom.year.max = String(this.max ? yearOf(this.max) : 9999);
      if (dom.year.defaultValue !== yearText)
        dom.year.defaultValue = yearText;
      if (dom.year.value !== yearText)
        dom.year.value = yearText;
      for (const [button, amount] of [
        [dom.prev, -1],
        [dom.next, 1]
      ]) {
        if (this.#canStepMonth(amount))
          button.removeAttribute("aria-disabled");
        else
          button.setAttribute("aria-disabled", "true");
      }
    }
    #renderGrid(dom) {
      const locale = this.locale;
      const showWeeks = this.showWeekNumbers && this.firstDay === 1;
      const weekdayShort = weekdayNames(locale, this.firstDay, "short");
      const weekdayLong = weekdayNames(locale, this.firstDay, "long");
      const columns = weekdayShort.map((_, index) => {
        const day = (this.firstDay + index) % 7;
        return `data-weekday="${day}"${day === 0 || day === 6 ? ' data-weekend="true"' : ""}`;
      });
      const weekHeader = showWeeks ? `<th scope="col" class="dp-week-heading" abbr="${escapeHtml(this.messages.week)}">#</th>` : "";
      const dayHeaders = weekdayShort.map((name, index) => `<th scope="col" ${columns[index]} abbr="${escapeHtml(weekdayLong[index])}">${escapeHtml(name.replace(".", ""))}</th>`).join("");
      const head = `<tr>${weekHeader}${dayHeaders}</tr>`;
      if (dom.head.innerHTML !== head)
        dom.head.innerHTML = head;
      const weeks = this.#weeks();
      const gridKey = `${weeks[0]?.[0]}/${weeks.length}/${showWeeks}`;
      const active = this.ownerDocument.activeElement;
      const gridFocused = active && dom.body.contains(active);
      if (gridKey !== this.#gridKey) {
        this.#gridKey = gridKey;
        dom.body.innerHTML = weeks.map((week) => {
          const weekNumber = showWeeks ? '<th scope="row" class="dp-week-number"></th>' : "";
          const cells = week.map((date, index) => `<td class="dp-day" data-date="${date}" ${columns[index]}><span class="dp-day-number" aria-hidden="true">${Number(date.slice(8, 10))}</span><span class="dp-day-extra" aria-hidden="true"></span></td>`).join("");
          return `<tr>${weekNumber}${cells}</tr>`;
        }).join("");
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
      if (gridFocused && !dom.body.contains(active)) {
        this.#queueFocus(() => {
          if (this.ownerDocument.activeElement === this.ownerDocument.body)
            this.focusGrid();
        });
      }
      this.#renderedStates.clear();
      for (const cell of dom.body.querySelectorAll(".dp-day[data-date]")) {
        if (!(cell instanceof HTMLElement))
          continue;
        const date = cell.dataset.date || "";
        const state = this.#resolveDateState(date, min, max);
        this.#renderedStates.set(date, state);
        const extra = cell.querySelector(".dp-day-extra");
        if (!(extra instanceof HTMLElement))
          continue;
        extra.replaceChildren();
        const content = this.#renderDay?.(date, state);
        if (content instanceof Node)
          extra.append(content);
        else if (content !== undefined && content !== null)
          extra.textContent = String(content);
      }
    }
    #paint() {
      const body = this.#dom?.body;
      if (!body)
        return;
      const context = {
        display: this.display,
        value: this.value,
        focused: this.focusedDate,
        today: todayISO(),
        range: this.#highlightedRange,
        preview: this.hasAttribute("data-range-preview"),
        locale: this.locale,
        messages: this.messages
      };
      for (const cell of body.querySelectorAll(".dp-day[data-date]")) {
        const date = cell.getAttribute("data-date") || "";
        const view = dayView(date, this.#renderedStates.get(date) || {}, context);
        for (const [name, value] of Object.entries(view)) {
          if (value === null)
            cell.removeAttribute(name);
          else if (cell.getAttribute(name) !== value)
            cell.setAttribute(name, value);
        }
      }
    }
  }

  // node_modules/@lekoala/floating/src/floating.js
  function crossAxisFor(side) {
    return side === "top" || side === "bottom" ? "x" : "y";
  }
  var OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };
  var PLACEMENTS = new Set(Object.keys(OPPOSITE).flatMap((side) => [side, `${side}-start`, `${side}-end`]));
  var COORDINATE_SPACES = new Set(["viewport", "document"]);
  function parsePlacement(placement) {
    if (!PLACEMENTS.has(placement))
      throw new TypeError(`Unknown placement: ${placement}`);
    const [side, align = null] = placement.split("-");
    return { side, align, crossAxis: crossAxisFor(side) };
  }
  function computeCoords(reference, floating, side, align, rtl, distance) {
    const crossAxis = crossAxisFor(side);
    const commonX = reference.x + reference.width / 2 - floating.width / 2;
    const commonY = reference.y + reference.height / 2 - floating.height / 2;
    const commonAlign = reference[crossAxis === "x" ? "width" : "height"] / 2 - floating[crossAxis === "x" ? "width" : "height"] / 2;
    let coords;
    switch (side) {
      case "top":
        coords = { x: commonX, y: reference.y - floating.height - distance };
        break;
      case "bottom":
        coords = { x: commonX, y: reference.y + reference.height + distance };
        break;
      case "right":
        coords = { x: reference.x + reference.width + distance, y: commonY };
        break;
      case "left":
        coords = { x: reference.x - floating.width - distance, y: commonY };
        break;
      default:
        coords = { x: reference.x, y: reference.y };
    }
    if (align === "start" || align === "end") {
      const direction = (rtl && crossAxis === "x" ? -1 : 1) * (align === "end" ? 1 : -1);
      coords[crossAxis] += commonAlign * direction;
    }
    return coords;
  }
  var OVERFLOW_EPSILON = 0.001;
  function overflowOn(position, size, start, end) {
    const overflow = Math.max(start - position, 0) + Math.max(position + size - end, 0);
    return overflow < OVERFLOW_EPSILON ? 0 : overflow;
  }
  function isRTL(reference) {
    const win = reference.ownerDocument?.defaultView;
    if (win && reference instanceof win.Element) {
      return win.getComputedStyle(reference).direction === "rtl";
    }
    return "dir" in reference && reference.dir === "rtl";
  }
  var STABLE_SCROLLBAR_MAX_WIDTH = 25;
  function getViewportBoundary(doc) {
    const win = doc.defaultView;
    if (!win)
      return null;
    const docEl = doc.documentElement;
    const visualViewport = win.visualViewport;
    const x = visualViewport?.offsetLeft || 0;
    const y = visualViewport?.offsetTop || 0;
    let width = visualViewport?.width || docEl.clientWidth || win.innerWidth;
    const height = visualViewport?.height || docEl.clientHeight || win.innerHeight;
    const reserved = doc.compatMode === "BackCompat" ? width - docEl.clientWidth : docEl.clientWidth - docEl.offsetWidth;
    if (reserved > 0 && reserved <= STABLE_SCROLLBAR_MAX_WIDTH) {
      const gutter = win.getComputedStyle?.(docEl).scrollbarGutter;
      if (gutter && gutter !== "auto")
        width -= reserved;
    }
    return { x, y, width, height, right: x + width, bottom: y + height };
  }
  function getBoundary(reference, options) {
    return options.scope ? options.scope.getBoundingClientRect() : getViewportBoundary(reference.ownerDocument);
  }
  function clampToBoundary(position, size, start, end, padding) {
    const paddedMin = start + padding;
    const paddedMax = end - size - padding;
    const fitsPadded = paddedMax >= paddedMin;
    const min = fitsPadded ? paddedMin : start;
    const max = fitsPadded ? paddedMax : end - size;
    return Math.max(min, Math.min(position, max));
  }
  function arrowPercent(referenceCenter, boxStart, size) {
    if (!size)
      return 50;
    const percent = (referenceCenter - boxStart) / size * 100;
    return Math.round(Math.min(100, Math.max(0, percent)) * 1000) / 1000;
  }
  function isOutsideBoundary(rects, boundary) {
    for (let i = 0;i < rects.length; i++) {
      const rect = rects[i];
      if (rect.right >= boundary.x && rect.left <= boundary.right && rect.bottom >= boundary.y && rect.top <= boundary.bottom) {
        return false;
      }
    }
    return true;
  }
  function getAvailableHeight(referenceRect, side, boundary, distance, padding) {
    if (side === "top") {
      return Math.max(0, referenceRect.top - boundary.y - distance - padding);
    }
    if (side === "bottom") {
      return Math.max(0, boundary.bottom - referenceRect.bottom - distance - padding);
    }
    return Math.max(0, boundary.height - padding * 2);
  }
  function isVisible(element) {
    if (element.hidden)
      return false;
    if (typeof element.checkVisibility === "function")
      return element.checkVisibility();
    return element.getClientRects().length > 0;
  }
  function getLayoutSize(element) {
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    if (width && height)
      return { width, height };
    const rect = element.getBoundingClientRect();
    return { width: width || rect.width, height: height || rect.height };
  }
  function sameSize(a, b) {
    return a.width === b.width && a.height === b.height;
  }
  var trackers = new WeakMap;
  var TYPE_PRIORITY = { scroll: 0, resize: 1, "element-resize": 2 };
  function createTracker(doc) {
    const win = doc.defaultView;
    if (!win)
      throw new TypeError("floating must belong to a document with a browsing context");
    const subscriptions = new Set;
    const pending = new Map;
    const ResizeObserverCtor = win.ResizeObserver;
    let tick = false;
    let listening = false;
    const visualViewport = win.visualViewport;
    function queue(subscription, type) {
      const current = pending.get(subscription);
      if (current === undefined || TYPE_PRIORITY[type] > TYPE_PRIORITY[current]) {
        pending.set(subscription, type);
      }
    }
    function scheduleFlush() {
      if (tick)
        return;
      tick = true;
      win.requestAnimationFrame(() => {
        const notifications = [...pending];
        pending.clear();
        tick = false;
        for (const [subscription, type] of notifications) {
          if (!subscriptions.has(subscription) || !subscription.floating.isConnected)
            continue;
          try {
            subscription.callback({ type });
          } catch (error) {
            reportError(error);
          }
        }
      });
    }
    function reportError(error) {
      if (typeof win.reportError === "function")
        win.reportError(error);
      else
        win.setTimeout(() => {
          throw error;
        });
    }
    function notifyAll(type) {
      for (const subscription of subscriptions)
        queue(subscription, type);
      scheduleFlush();
    }
    function observeSizes(subscription) {
      if (!ResizeObserverCtor)
        return null;
      const { reference, floating } = subscription;
      const measure = (element) => element === reference ? element.getBoundingClientRect() : getLayoutSize(element);
      const initialSizes = new Map;
      const observer = new ResizeObserverCtor((entries) => {
        let changed = false;
        for (const { target } of entries) {
          const initial = initialSizes.get(target);
          initialSizes.delete(target);
          if (!initial || !sameSize(initial, measure(target)))
            changed = true;
        }
        if (!changed)
          return;
        queue(subscription, "element-resize");
        scheduleFlush();
      });
      for (const element of new Set([reference, floating])) {
        if (!element)
          continue;
        initialSizes.set(element, measure(element));
        observer.observe(element, { box: "border-box" });
      }
      return observer;
    }
    const onScroll = () => notifyAll("scroll");
    const onResize = () => notifyAll("resize");
    function startListening() {
      if (listening)
        return;
      doc.addEventListener("scroll", onScroll, { passive: true, capture: true });
      win.addEventListener("resize", onResize, { passive: true });
      visualViewport?.addEventListener("scroll", onScroll, { passive: true });
      visualViewport?.addEventListener("resize", onResize, { passive: true });
      listening = true;
    }
    function stopListening() {
      if (!listening)
        return;
      doc.removeEventListener("scroll", onScroll, { capture: true });
      win.removeEventListener("resize", onResize);
      visualViewport?.removeEventListener("scroll", onScroll);
      visualViewport?.removeEventListener("resize", onResize);
      listening = false;
    }
    return {
      add(reference, floating, callback) {
        const subscription = { reference, floating, callback };
        subscriptions.add(subscription);
        startListening();
        const observer = observeSizes(subscription);
        let stopped = false;
        return () => {
          if (stopped)
            return;
          stopped = true;
          subscriptions.delete(subscription);
          pending.delete(subscription);
          observer?.disconnect();
          if (subscriptions.size === 0)
            stopListening();
        };
      }
    };
  }
  function trackerFor(element) {
    const doc = element.ownerDocument;
    let tracker = trackers.get(doc);
    if (!tracker) {
      tracker = createTracker(doc);
      trackers.set(doc, tracker);
    }
    return tracker;
  }
  function autoUpdate(reference, floating, callback) {
    if (!floating?.ownerDocument) {
      throw new TypeError("autoUpdate() expects a floating HTMLElement");
    }
    if (reference && reference.ownerDocument !== floating.ownerDocument) {
      throw new TypeError("reference and floating must belong to the same document");
    }
    if (typeof callback !== "function")
      throw new TypeError("callback must be a function");
    return trackerFor(floating).add(reference, floating, callback);
  }
  function positionOnce(reference, floating, options) {
    const placement = options.placement === undefined ? "bottom-start" : options.placement;
    let { side, align, crossAxis } = parsePlacement(placement);
    const coordinateSpace = options.coordinateSpace === undefined ? "viewport" : options.coordinateSpace;
    if (!COORDINATE_SPACES.has(coordinateSpace)) {
      throw new TypeError(`Unknown coordinateSpace: ${coordinateSpace}`);
    }
    if (!isVisible(floating))
      return null;
    const distance = options.distance || 0;
    const flip = options.flip !== false;
    const shift = options.shift !== false;
    const shiftPadding = options.shiftPadding ?? 4;
    const rtl = align ? isRTL(reference) : false;
    const rects = reference.getClientRects();
    if (!rects.length)
      return null;
    const rectFor = (s) => s === "bottom" ? rects[rects.length - 1] : rects[0];
    const boundary = getBoundary(reference, options);
    if (!boundary || isOutsideBoundary(rects, boundary))
      return null;
    const floatingRect = getLayoutSize(floating);
    const limits = {
      x: { size: floatingRect.width, start: boundary.x, end: boundary.right },
      y: { size: floatingRect.height, start: boundary.y, end: boundary.bottom }
    };
    const place = (nextSide, nextAlign) => computeCoords(rectFor(nextSide), floatingRect, nextSide, nextAlign, rtl, distance);
    const overflowAt = (position, axis) => {
      const { size, start, end } = limits[axis];
      return overflowOn(position, size, start + shiftPadding, end - shiftPadding);
    };
    const shiftedOverflowAt = (position, axis) => {
      const { size, start, end } = limits[axis];
      return overflowAt(shift ? clampToBoundary(position, size, start, end, shiftPadding) : position, axis);
    };
    let coords = place(side, align);
    const overflowFor = (nextSide, at) => {
      const cross = crossAxisFor(nextSide);
      const main = cross === "x" ? "y" : "x";
      const mainOverflow = overflowAt(at[main], main);
      return { main: mainOverflow, total: mainOverflow + shiftedOverflowAt(at[cross], cross) };
    };
    if (flip) {
      let best = overflowFor(side, coords);
      const consider = (nextSide) => {
        const next = place(nextSide, align);
        const overflow = overflowFor(nextSide, next);
        if (overflow.total < best.total - OVERFLOW_EPSILON) {
          side = nextSide;
          coords = next;
          best = overflow;
        }
      };
      if (best.main > 0)
        consider(OPPOSITE[side]);
      if (crossAxis === "y" && best.main > 0) {
        consider("top");
        consider("bottom");
      }
      crossAxis = crossAxisFor(side);
    }
    if (crossAxis === "x" && shift && align) {
      const overflow = overflowAt(coords.x, "x");
      if (overflow > 0) {
        const nextAlign = align === "end" ? "start" : "end";
        const candidate = place(side, nextAlign);
        if (overflowAt(candidate.x, "x") < overflow - OVERFLOW_EPSILON) {
          align = nextAlign;
          coords = candidate;
        }
      }
    }
    if (shift) {
      const { size, start, end } = limits[crossAxis];
      coords[crossAxis] = clampToBoundary(coords[crossAxis], size, start, end, shiftPadding);
    }
    const resolvedRect = rectFor(side);
    const arrowX = arrowPercent(resolvedRect.x + resolvedRect.width / 2, coords.x, floatingRect.width);
    const arrowY = arrowPercent(resolvedRect.y + resolvedRect.height / 2, coords.y, floatingRect.height);
    const availableHeight = `${getAvailableHeight(resolvedRect, side, boundary, distance, shiftPadding)}px`;
    const { style } = floating;
    const roomChanged = style.getPropertyValue("--available-height") !== availableHeight;
    const win = coordinateSpace === "document" ? reference.ownerDocument.defaultView : null;
    const originX = win ? win.scrollX : 0;
    const originY = win ? win.scrollY : 0;
    style.left = `${coords.x + originX}px`;
    style.top = `${coords.y + originY}px`;
    style.setProperty("--arrow-x", `${arrowX}%`);
    style.setProperty("--arrow-y", `${arrowY}%`);
    style.setProperty("--available-height", availableHeight);
    const resolved = align ? `${side}-${align}` : side;
    floating.dataset.placement = resolved;
    return {
      width: floatingRect.width,
      height: floatingRect.height,
      roomChanged,
      placement: resolved
    };
  }
  function reposition(reference, floating, options = {}) {
    const measured = positionOnce(reference, floating, options);
    if (!measured)
      return false;
    if (measured.roomChanged) {
      if (!sameSize(getLayoutSize(floating), measured)) {
        positionOnce(reference, floating, {
          ...options,
          placement: measured.placement,
          flip: false
        });
      }
    }
    return true;
  }

  // src/date-field.js
  function isEditable(input) {
    return !input.matches(":disabled") && !input.readOnly;
  }
  function setInputValidity(input, message = "", options = {}) {
    const text = message || "";
    input.setCustomValidity(text);
    if (text && options.announce)
      input.setAttribute("aria-invalid", "true");
    else
      input.removeAttribute("aria-invalid");
  }

  class DateFieldController {
    #describedBy = null;
    #generatedPlaceholder = false;
    #generatedInputMode = false;
    #entryText = "";
    #generatedMaxLength = null;
    #status = "clean";
    #originalName = null;
    #attributeObserver = null;
    #error = "";
    #announce = false;
    #generatedDefault = null;
    constructor(input, options = {}) {
      this.input = input;
      this.endpoint = options.endpoint || "";
      this.button = null;
      this.messages = options.messages || {};
      this.adapter = createDateAdapter(options.locale || "");
      this.mask = this.adapter.mask;
      this.formatOnType = true;
      this.hidden = null;
      this.canonical = "";
      this.onAttributesChanged = null;
      this.availability = null;
      this.orderError = null;
    }
    setLocale(locale) {
      const input = this.input;
      const generated = this.#generatedDefault;
      const previous = generated ? this.adapter.format(generated) : null;
      this.adapter = createDateAdapter(locale || "");
      this.mask = this.adapter.mask;
      if (generated && input.defaultValue === previous) {
        input.defaultValue = this.adapter.format(generated);
      }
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
      if (this.canonical)
        input.value = this.adapter.format(this.canonical);
    }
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
      if (this.endpoint)
        button.dataset.endpoint = this.endpoint;
      button.innerHTML = '<span aria-hidden="true"><svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><rect x="1.75" y="3" width="12.5" height="11" rx="1.75"/><path d="M1.75 6.75h12.5"/><path d="M5.25 1.75v2.5M10.75 1.75v2.5"/></svg></span>';
      input.insertAdjacentElement("afterend", button);
      this.button = button;
      this.syncInputState();
    }
    setExpanded(expanded) {
      const value = expanded ? "true" : "false";
      this.input.setAttribute("aria-expanded", value);
      this.button?.setAttribute("aria-expanded", value);
    }
    setTriggerLabel(label) {
      this.button?.setAttribute("aria-label", label);
    }
    setFormatOnType(value) {
      this.formatOnType = value !== false;
    }
    #applyMaxLength(length) {
      if (this.#generatedMaxLength === null && this.input.hasAttribute("maxlength"))
        return;
      this.#generatedMaxLength = length;
      this.input.maxLength = length;
    }
    adoptDefault() {
      const input = this.input;
      if (input.getAttribute("value") != null || input.defaultValue !== "")
        return;
      input.defaultValue = input.value;
      this.#generatedDefault = this.canonical && input.value ? this.canonical : null;
    }
    setMessages(messages) {
      this.messages = messages || {};
      this.project();
    }
    format(value) {
      return this.adapter.format(value);
    }
    parse(text) {
      return this.adapter.parse(text);
    }
    get placeholder() {
      return this.adapter.placeholder;
    }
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
        if (form !== null)
          hidden.setAttribute("form", form);
        input.insertAdjacentElement("afterend", hidden);
        this.hidden = hidden;
      }
      if (name !== null)
        input.removeAttribute("name");
      this.#attributeObserver = new MutationObserver(() => this.onAttributesChanged?.());
      this.#attributeObserver.observe(input, { attributes: true, attributeFilter: ["disabled", "readonly"] });
      this.syncInputState();
    }
    syncInputState() {
      const input = this.input;
      if (this.hidden)
        this.hidden.disabled = input.disabled;
      if (this.button)
        this.button.disabled = input.disabled || input.readOnly;
    }
    get status() {
      return this.#status;
    }
    get isDirty() {
      return this.#status !== "clean";
    }
    setDraft(text) {
      this.input.value = text;
      this.#entryText = text;
      this.#status = "editing";
      if (this.hidden)
        this.hidden.value = "";
      this.#setError("invalidDate");
    }
    draftDate() {
      const text = this.input.value.trim();
      const parsed = text ? this.adapter.parse(text) : "";
      return parsed && isDate(parsed) ? parsed : "";
    }
    #formatEntry(event) {
      if (!this.formatOnType || event?.isComposing)
        return;
      const input = this.input;
      const text = input.value;
      if (!text.trim()) {
        this.#entryText = text;
        return;
      }
      const caret = input.selectionStart ?? text.length;
      const previous = this.#entryText;
      const inputType = event?.inputType || "";
      const atEnd = caret >= text.length;
      const appended = text.length > previous.length && text.startsWith(previous);
      const parsed = this.adapter.parse(text);
      if (parsed && atEnd && appended) {
        const formatted = this.adapter.format(parsed);
        this.#writeEntry(formatted, formatted.length);
        return;
      }
      const mask = this.mask;
      if (!mask)
        return;
      const digits = mask.digits(text);
      if (inputType.startsWith("delete") && previous && mask.accepts(previous) && digits === mask.digits(previous) && text.length < previous.length) {
        const before = mask.countDigits(text, caret);
        const drop = event?.inputType === "deleteContentForward" ? before : before - 1;
        if (drop >= 0 && drop < digits.length) {
          const next = digits.slice(0, drop) + digits.slice(drop + 1);
          this.#writeEntry(mask.render(next), mask.caretIndex(next, drop));
        }
        return;
      }
      if (!atEnd || !mask.accepts(text)) {
        this.#entryText = text;
        return;
      }
      this.#writeEntry(mask.render(digits), mask.caretIndex(digits, mask.countDigits(text, caret)));
    }
    #writeEntry(text, caret = text.length) {
      const input = this.input;
      this.#entryText = text;
      if (input.value === text)
        return;
      input.value = text;
      if (document.activeElement !== input)
        return;
      try {
        input.setSelectionRange(caret, caret);
      } catch {}
    }
    handleInput(event) {
      const input = this.input;
      this.#formatEntry(event);
      const text = input.value.trim();
      const canonical = this.canonical ? this.adapter.format(this.canonical) : "";
      if (text === canonical) {
        this.#status = "clean";
        if (this.hidden)
          this.hidden.value = this.canonical;
        this.recheck();
        return;
      }
      this.#status = "editing";
      if (this.hidden)
        this.hidden.value = "";
      this.#setError(text ? "invalidDate" : "");
    }
    recheck() {
      if (this.#status !== "clean")
        return;
      const answer = this.canonical ? this.availability?.(this.canonical) : null;
      this.#setError(answer?.status === "disabled" ? answer.code || "unavailableDate" : "", true);
    }
    #setError(code, announce = false) {
      this.#error = code;
      this.#announce = announce;
      this.project();
    }
    project() {
      const order = this.#status === "clean" ? this.orderError?.() ?? "" : "";
      const code = this.#error || order;
      const announce = this.#error ? this.#announce : Boolean(order);
      setInputValidity(this.input, code ? this.messages[code] : "", { announce });
    }
    commit(options = {}) {
      const input = this.input;
      if (input.matches(":disabled") || options.user && !isEditable(input))
        return { status: "skip" };
      const text = input.value.trim();
      if (!text)
        return { status: "clear", value: "" };
      const parsed = this.adapter.parse(text);
      if (!parsed)
        return this.#fail("invalidDate");
      const answer = this.availability?.(parsed) ?? { status: "enabled" };
      if (answer.status === "unknown" && options.unknown !== "unavailable") {
        if (this.hidden)
          this.hidden.value = "";
        this.#status = "pending";
        this.#setError("checkingDate");
        return { status: "pending", date: parsed };
      }
      if (answer.status !== "enabled") {
        return { ...this.#fail(answer.code || "unavailableDate"), date: parsed };
      }
      return { status: "ok", value: parsed, date: parsed };
    }
    #fail(code) {
      if (this.hidden)
        this.hidden.value = "";
      this.#status = "invalid";
      this.#setError(code, true);
      return { status: "invalid" };
    }
    setCanonical(value, options = {}) {
      const next = value || "";
      if (next && !isDate(next))
        throw new TypeError(`Invalid date-picker value: ${next}`);
      this.canonical = next;
      this.#status = "clean";
      if (this.hidden)
        this.hidden.value = next;
      if (options.format !== false)
        this.input.value = next ? this.adapter.format(next) : "";
      this.#entryText = this.input.value;
      this.#setError("");
    }
    restoreDefault() {
      const text = String(this.input.defaultValue ?? "").trim();
      const parsed = isDate(text) ? text : this.adapter.parse(text);
      return parsed && isDate(parsed) ? parsed : "";
    }
    teardown() {
      const input = this.input;
      this.#status = "clean";
      this.#attributeObserver?.disconnect();
      this.#attributeObserver = null;
      setInputValidity(input, "");
      if (this.#generatedMaxLength !== null)
        input.removeAttribute("maxlength");
      if (this.#generatedPlaceholder)
        input.removeAttribute("placeholder");
      if (this.#generatedInputMode)
        input.removeAttribute("inputmode");
      if (this.#originalName !== null)
        input.setAttribute("name", this.#originalName);
      if (this.#describedBy !== null) {
        if (this.#describedBy)
          input.setAttribute("aria-describedby", this.#describedBy);
        else
          input.removeAttribute("aria-describedby");
        for (const name of ["role", "aria-haspopup", "aria-expanded", "aria-controls"])
          input.removeAttribute(name);
      }
      this.hidden?.remove();
      this.button?.remove();
    }
  }

  // src/time.js
  var TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
  function parseTimeParts(value) {
    const match = TIME_RE.exec(String(value || ""));
    if (!match)
      return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    const second = match[3] === undefined ? 0 : Number(match[3]);
    const millisecond = match[4] === undefined ? 0 : Number(match[4].padEnd(3, "0"));
    if (hour > 23 || minute > 59 || second > 59)
      return null;
    return { hour, minute, second, millisecond };
  }
  function isTime(value) {
    return parseTimeParts(value) !== null;
  }
  function toMillis(parts) {
    return ((parts.hour * 60 + parts.minute) * 60 + parts.second) * 1000 + parts.millisecond;
  }
  function compareTimes(a, b) {
    const left = parseTimeParts(a);
    const right = parseTimeParts(b);
    if (!left || !right)
      throw new TypeError("compareTimes() expects HH:MM values");
    const diff = toMillis(left) - toMillis(right);
    return diff === 0 ? 0 : diff < 0 ? -1 : 1;
  }

  // src/date-picker.js
  var SINGLE_DATE_INPUT_SELECTOR = ":scope > input:not([type=hidden]):not([type=time]):not([data-time-start]):not([data-time-end])";
  var uid2 = 0;

  class DatePickerElement extends HTMLElement {
    static observedAttributes = [
      "value",
      "locale",
      "min",
      "max",
      "open-on-focus",
      "placement",
      "format-on-type",
      "month-format"
    ];
    static setDefaultControlClasses(classes) {
      setDefaultControlClasses(classes);
    }
    static getDefaultControlClasses() {
      return getDefaultControlClasses();
    }
    static setDefaultMessages(messages) {
      setDefaultMessages(messages);
    }
    static getDefaultMessages() {
      return getDefaultMessages();
    }
    #reflecting = false;
    #fields = [];
    #activeEndpoint = "";
    #orderOwner = "";
    #timeFields = [null, null];
    #timeOrderOwned = new Set;
    #previewDate = "";
    #returnFocus = null;
    #panel = null;
    #calendar = null;
    #formatHint = null;
    #session = null;
    #stopTracking = null;
    #open = false;
    #suppressFocusOpen = false;
    #notifications = null;
    #focusRequest = null;
    #messages = null;
    #controlClasses = null;
    #stopDefaultMessages = null;
    #source = null;
    #dateState = null;
    #renderDay = null;
    #isDateDisabled = null;
    #coordinateSpace = "viewport";
    #valueRevision = 0;
    #resetPeriod = null;
    #rangeMode() {
      return Boolean(this.#fields[0]?.endpoint);
    }
    #singleField() {
      const field = this.#fields[0];
      return field && !field.endpoint ? field : null;
    }
    #currentValue() {
      const field = this.#singleField();
      if (field)
        return field.canonical;
      const attribute = this.getAttribute("value") || "";
      return isDate(attribute) ? attribute : "";
    }
    #rangeValue() {
      return { start: this.#fields[0]?.canonical || "", end: this.#fields[1]?.canonical || "" };
    }
    #rangeState() {
      return { ...this.#rangeValue(), activeEndpoint: this.#activeEndpoint };
    }
    connectedCallback() {
      if (this.#session)
        return;
      if (typeof HTMLElement.prototype.showPopover !== "function" || typeof HTMLElement.prototype.hidePopover !== "function") {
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
        "isDateDisabled"
      ]);
      this.#normalizeAttributes();
      const inputs = this.hasAttribute("range") ? this.#rangeInputs() : this.#singleInput();
      if (!inputs)
        return;
      this.#session = createSession();
      const range = inputs.length === 2;
      if (!range)
        this.#discoverTimeFields();
      this.#fields = inputs.map((input, index) => {
        const endpoint = range ? index === 1 ? "end" : "start" : "";
        const field = new DateFieldController(input, {
          messages: this.messages,
          locale: this.locale,
          endpoint
        });
        this.#configureField(field);
        field.onAttributesChanged = () => {
          this.#syncFields();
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
      if (range)
        this.#adoptInitialRange();
      else
        this.#adoptInitialValue();
      upgradeProperties(this, ["value", "range"]);
      this.#stopDefaultMessages = subscribeDefaultMessages(() => {
        if (this.#messages === null)
          this.#refreshMessages();
      });
      this.validate();
    }
    #normalizeAttributes() {
      const value = this.getAttribute("value");
      if (value && !isDate(value))
        this.removeAttribute("value");
      for (const name of ["min", "max"]) {
        const raw = this.getAttribute(name);
        if (raw && !isDate(raw))
          this.removeAttribute(name);
      }
    }
    #singleInput() {
      const input = this.querySelector(SINGLE_DATE_INPUT_SELECTOR);
      if (input instanceof HTMLInputElement)
        return [input];
      console.warn("<date-picker> expects a direct child text input");
      return null;
    }
    #rangeInputs() {
      if (this.querySelector(":scope > input[data-time-start], :scope > input[data-time-end]")) {
        console.warn("<date-picker range> time companions are not supported yet; leaving them native");
      }
      const startInput = this.querySelector(":scope > input[data-range-start]");
      const endInput = this.querySelector(":scope > input[data-range-end]");
      if (!(startInput instanceof HTMLInputElement) || !(endInput instanceof HTMLInputElement)) {
        console.warn("<date-picker range> expects direct child inputs marked [data-range-start] and [data-range-end]");
        return null;
      }
      if (startInput.form !== endInput.form) {
        console.warn("<date-picker range> bounds must belong to the same form; leaving them native");
        return null;
      }
      return [startInput, endInput];
    }
    #adoptInitialValue() {
      const field = this.#fields[0];
      const text = field.input.value;
      const attribute = this.getAttribute("value");
      const parsed = isDate(text) ? text : field.parse(text);
      if (attribute !== null)
        this.#setValue(attribute, { format: true, notify: false });
      else if (!text)
        this.#setValue("", { format: false, notify: false });
      else if (parsed)
        this.#setValue(parsed, { format: true, notify: false });
      else
        field.setDraft(text);
      if (field.hidden)
        field.hidden.defaultValue = field.canonical;
      field.adoptDefault();
    }
    #adoptInitialRange() {
      const texts = this.#fields.map((field) => field.input.value);
      const initials = texts.map((text, index) => isDate(text) ? text : this.#fields[index].parse(text));
      this.#setRange(initials[0] || "", initials[1] || "", { emit: false });
      for (const [index, field] of this.#fields.entries()) {
        if (texts[index].trim() && !isDate(initials[index]))
          field.setDraft(texts[index]);
      }
      for (const field of this.#fields) {
        if (field.hidden)
          field.hidden.defaultValue = field.canonical;
        field.adoptDefault();
      }
    }
    #discoverTimeFields() {
      this.#timeFields = [null, null];
      const markers = ["data-time-start", "data-time-end"];
      for (const [index, marker] of markers.entries()) {
        const matches = this.querySelectorAll(`:scope > input[${marker}]`);
        if (matches.length > 1) {
          console.warn(`<date-picker> expects at most one direct child input[${marker}]; ignoring extras`);
        }
        const candidate = matches[0];
        if (candidate == null)
          continue;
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
      const session = this.#session;
      this.#session = null;
      this.#suppressFocusOpen = false;
      this.#resetPeriod = null;
      this.hide(false);
      session?.abort();
      this.#clearTimeOrderValidity();
      this.#timeFields = [null, null];
      for (const field of this.#fields)
        field.teardown();
      this.#fields = [];
      this.#activeEndpoint = "";
      this.#returnFocus = null;
      this.#panel?.remove();
      this.#formatHint?.remove();
      if (this.#calendar)
        this.#calendar._activationHost = null;
      this.#panel = null;
      this.#calendar = null;
      this.#formatHint = null;
    }
    attributeChangedCallback(name, oldValue, newValue) {
      if (this.#reflecting || oldValue === newValue)
        return;
      if (!this.#session)
        return;
      if (name === "value" && newValue && !isDate(newValue)) {
        this.#reflectValue(this.#currentValue());
        return;
      }
      if ((name === "min" || name === "max") && newValue && !isDate(newValue)) {
        this.removeAttribute(name);
        return;
      }
      if (name === "value") {
        if (this.#rangeMode())
          return;
        if (!newValue || isDate(newValue)) {
          this.#setValue(newValue || "", { emit: false, format: true, reflect: false });
        }
        return;
      }
      if (name === "locale") {
        if (this.#calendar)
          this.#calendar.locale = this.locale;
        this.#refreshLocale();
        return;
      }
      if (name === "open-on-focus" || name === "placement")
        return;
      if (name === "month-format") {
        if (this.#calendar)
          this.#calendar.monthFormat = this.monthFormat;
        return;
      }
      if (name === "format-on-type") {
        this.#applyFormatOnType();
        return;
      }
      if (name === "min" || name === "max") {
        if (this.#calendar) {
          if (name === "min")
            this.#calendar.min = this.min;
          else
            this.#calendar.max = this.max;
        }
        this.#constraintsChanged();
      }
    }
    get input() {
      return this.#rangeMode() ? undefined : this.#singleField()?.input ?? null;
    }
    get calendar() {
      return this.#calendar;
    }
    get value() {
      return this.#rangeMode() ? undefined : this.#currentValue();
    }
    set value(value) {
      if (this.#rangeMode()) {
        throw new TypeError("value is not available in range mode; use range");
      }
      if (value && !isDate(value))
        throw new TypeError(`Invalid date-picker value: ${value}`);
      this.#setValue(value || "", { emit: false, format: true });
    }
    get range() {
      return this.#rangeMode() ? this.#rangeValue() : undefined;
    }
    set range(value) {
      if (!this.#rangeMode())
        throw new TypeError("range is only available on <date-picker range>");
      const { start, end } = normalizeRange(value);
      this.#setRange(start, end);
    }
    get locale() {
      return resolveLocale(this.getAttribute("locale") || "");
    }
    set locale(value) {
      if (value)
        this.setAttribute("locale", value);
      else
        this.removeAttribute("locale");
    }
    get monthFormat() {
      return this.getAttribute("month-format") === "short" ? "short" : "long";
    }
    set monthFormat(value) {
      if (value === "short")
        this.setAttribute("month-format", "short");
      else
        this.removeAttribute("month-format");
    }
    get min() {
      const value = this.getAttribute("min") || "";
      return isDate(value) ? value : "";
    }
    set min(value) {
      if (value)
        this.setAttribute("min", value);
      else
        this.removeAttribute("min");
    }
    get max() {
      const value = this.getAttribute("max") || "";
      return isDate(value) ? value : "";
    }
    set max(value) {
      if (value)
        this.setAttribute("max", value);
      else
        this.removeAttribute("max");
    }
    get openOnFocus() {
      return this.getAttribute("open-on-focus") !== "false";
    }
    set openOnFocus(value) {
      if (value === false)
        this.setAttribute("open-on-focus", "false");
      else
        this.removeAttribute("open-on-focus");
    }
    get formatOnType() {
      return this.getAttribute("format-on-type") !== "false";
    }
    set formatOnType(value) {
      if (value === false)
        this.setAttribute("format-on-type", "false");
      else
        this.removeAttribute("format-on-type");
    }
    get open() {
      return this.#open;
    }
    get controlClasses() {
      return resolveControlClasses(this.#controlClasses);
    }
    set controlClasses(value) {
      this.#controlClasses = normalizeControlClasses(value);
      if (this.#calendar)
        this.#calendar.controlClasses = this.#controlClasses;
    }
    get messages() {
      return this.#messages ?? getDefaultMessages();
    }
    set messages(value) {
      this.#messages = value == null ? null : { ...getDefaultMessages(), ...value };
      if (this.#calendar)
        this.#calendar.messages = this.#messages;
      this.#refreshMessages();
    }
    #refreshMessages() {
      const messages = this.messages;
      for (const field of this.#fields)
        field.setMessages(messages);
      const timeOwner = this.#timeFields.findIndex((input) => input != null && this.#timeOrderOwned.has(input));
      if (timeOwner !== -1)
        this.#revalidateTimeOrder(timeOwner === 1 ? "end" : "start");
      this.#panel?.setAttribute("aria-label", messages.calendar);
      const field = this.#fields[0];
      if (this.#formatHint && field)
        this.#formatHint.textContent = `${messages.formatHint}: ${field.placeholder}`;
      this.#refreshButtonLabel();
    }
    get source() {
      return this.#source;
    }
    set source(value) {
      const next = value || null;
      if (next === this.#source)
        return;
      this.#source = next;
      if (this.#calendar)
        this.#calendar.source = this.#source;
      if (this.#session) {
        this.#constraintsChanged();
        this.#loadUnknownDates();
      }
    }
    get dateState() {
      return this.#dateState;
    }
    set dateState(value) {
      this.#dateState = typeof value === "function" ? value : null;
      if (this.#calendar)
        this.#calendar.dateState = this.#dateState;
      if (this.#session)
        this.#constraintsChanged();
    }
    get renderDay() {
      return this.#renderDay;
    }
    set renderDay(value) {
      this.#renderDay = typeof value === "function" ? value : null;
      if (this.#calendar)
        this.#calendar.renderDay = this.#renderDay;
    }
    get isDateDisabled() {
      return this.#isDateDisabled;
    }
    set isDateDisabled(value) {
      this.#isDateDisabled = typeof value === "function" ? value : null;
      if (this.#calendar)
        this.#calendar.isDateDisabled = this.#isDateDisabled;
      if (this.#session)
        this.#constraintsChanged();
    }
    get coordinateSpace() {
      return this.#coordinateSpace;
    }
    set coordinateSpace(value) {
      this.#coordinateSpace = value === "document" ? "document" : "viewport";
    }
    get placement() {
      const value = this.getAttribute("placement") || "";
      return /^(top|right|bottom|left)(-(start|end))?$/.test(value) ? value : "bottom-end";
    }
    set placement(value) {
      this.setAttribute("placement", value);
    }
    #configureField(field) {
      field.setFormatOnType(this.formatOnType);
    }
    #applyFormatOnType() {
      for (const field of this.#fields)
        this.#configureField(field);
    }
    #syncFields() {
      for (const field of this.#fields)
        field.syncInputState();
      const active = this.#fields[this.#activeEndpoint === "end" ? 1 : 0];
      if (this.#open && active && !isEditable(active.input))
        this.hide(false);
    }
    #build() {
      const id = `date-picker-${++uid2}`;
      const panelId = `${id}-panel`;
      const hintId = `${id}-format`;
      for (const field of this.#fields)
        field.attachPopup(panelId, hintId);
      const panel = document.createElement("div");
      panel.id = panelId;
      panel.className = "dp-picker-panel";
      panel.setAttribute("popover", "manual");
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", this.messages.calendar);
      const calendar = new DateCalendarElement;
      calendar.selection = "none";
      calendar.fixedWeeks = true;
      panel.append(calendar);
      const hint = document.createElement("span");
      hint.id = hintId;
      hint.className = "dp-visually-hidden";
      this.append(panel, hint);
      this.#panel = panel;
      this.#calendar = calendar;
      this.#formatHint = hint;
      this.#refreshLocale();
      this.#refreshButtonLabel();
    }
    #bindPopup(signal, form) {
      this.ownerDocument.addEventListener("pointerdown", (event) => {
        if (!this.#open || event.composedPath().includes(this))
          return;
        this.hide(false);
      }, { capture: true, signal });
      const root = form?.getRootNode();
      const resetTarget = root instanceof ShadowRoot ? root : form?.ownerDocument.defaultView;
      resetTarget?.addEventListener("reset", (event) => {
        if (event.target !== form)
          return;
        const request = { event, revision: this.#valueRevision };
        const existing = this.#resetPeriod;
        const period = existing || { requests: [], interrupted: false, failed: [] };
        if (!existing) {
          this.#resetPeriod = period;
          this.#defer(() => this.#finishResetPeriod(period));
        }
        period.requests.push(request);
      }, { capture: true, signal });
      this.addEventListener("keydown", (event) => this.#onEscape(event), { signal });
    }
    #finishResetPeriod(period) {
      this.#resetPeriod = null;
      let acceptedRevision = null;
      for (const { event, revision } of period.requests) {
        if (!event.defaultPrevented)
          acceptedRevision = revision;
      }
      if (acceptedRevision !== null) {
        const newerWrite = acceptedRevision !== this.#valueRevision;
        this.#operate(() => {
          this.hide(false);
          if (newerWrite)
            this.#reapplyValue();
          else
            this.#restoreDefault();
        });
      }
      if (period.interrupted)
        this.#revalidateCurrent(period.failed);
    }
    #bind() {
      const calendar = this.#calendar;
      const session = this.#session;
      if (!calendar || !session)
        return;
      const { signal } = session;
      for (const field of this.#fields) {
        const { input, button, endpoint } = field;
        input.addEventListener("input", (event) => this.#onFieldInput(field, event), {
          signal
        });
        input.addEventListener("change", () => this.#commitTyped(field), { signal });
        input.addEventListener("blur", () => this.#commitTyped(field), { signal });
        input.addEventListener("focus", (event) => this.#onFieldFocus(endpoint, event), {
          signal
        });
        input.addEventListener("keydown", (event) => this.#onFieldKeyDown(endpoint, event), { signal });
        button?.addEventListener("click", (event) => this.#onTriggerClick(field, event), { signal });
        button?.addEventListener("keydown", (event) => this.#onTriggerKeyDown(field, event), { signal });
      }
      for (const [index, timeInput] of this.#timeFields.entries()) {
        if (!timeInput)
          continue;
        const endpoint = index === 1 ? "end" : "start";
        timeInput.addEventListener("input", () => this.#revalidateTimeOrder(endpoint), { signal });
        timeInput.addEventListener("change", () => this.#revalidateTimeOrder(endpoint), { signal });
      }
      calendar._activationHost = (date, origin) => {
        if (this.#rangeMode())
          this.#activateRange(date, origin);
        else
          this.#activateValue(date);
      };
      if (this.#rangeMode()) {
        calendar.addEventListener("datefocus", (event) => this.#onGridDateFocus(event), { signal });
        calendar.addEventListener("pointerover", (event) => this.#onGridPointerOver(event), { signal });
        calendar.addEventListener("pointerleave", () => this.#onGridPointerLeave(), { signal });
      }
      this.#bindRevalidation(calendar, signal);
      this.#bindPopup(signal, this.#fields[0].input.form);
    }
    #onFieldInput(field, event) {
      field.handleInput(event);
    }
    #activateValue(date) {
      const field = this.#singleField();
      if (!field || !isEditable(field.input))
        return;
      this.#operate(() => {
        this.hide(false);
        this.#setValue(date, { emit: true, format: true });
        this.#restoreFocus();
      });
    }
    #activateRange(date, origin) {
      const calendar = this.#calendar;
      if (origin !== "user" || !this.#rangeMode() || !calendar)
        return;
      const editable = (bound) => this.#boundEditable(bound);
      const result = projectRange(this.#rangeState(), date, editable);
      if (result.status === "refused") {
        calendar.dispatchEvent(new CustomEvent("dateinvalid", {
          detail: { date, state: calendar.getDateState(date) },
          bubbles: true
        }));
        return;
      }
      const close = result.close || result.status === "complete";
      this.#operate(() => {
        if (close)
          this.hide(false);
        this.#applyRangeTransition(result);
        if (close)
          this.#focusField(result.endpoint);
      });
    }
    #activateRangeEndpoint(endpoint) {
      const calendar = this.#calendar;
      if (!this.#rangeMode() || !calendar)
        return;
      this.#activeEndpoint = endpoint;
      const target = this.#fields[endpoint === "end" ? 1 : 0]?.canonical || todayISO();
      calendar.display = monthKey(target);
      calendar.focusedDate = target;
      this.#clearPreview();
    }
    #onTriggerClick(field, event) {
      const { endpoint } = field;
      if (!this.#open) {
        this.#showFrom(field);
        return;
      }
      if (event.detail === 0) {
        if (endpoint)
          this.#activateRangeEndpoint(endpoint);
        this.#defer(() => this.#calendar?.focusGrid());
        return;
      }
      if (endpoint && endpoint !== this.#activeEndpoint) {
        this.#activateRangeEndpoint(endpoint);
        return;
      }
      this.hide(false);
    }
    #onTriggerKeyDown(field, event) {
      if (event.key !== "ArrowDown")
        return;
      event.preventDefault();
      if (!this.#open) {
        this.#showFrom(field);
        return;
      }
      if (field.endpoint)
        this.#activateRangeEndpoint(field.endpoint);
      this.#defer(() => this.#calendar?.focusGrid());
    }
    #showFrom(field) {
      if (field.endpoint)
        this.show({ endpoint: field.endpoint });
      else
        this.show({ returnFocus: field.button ?? undefined });
    }
    #onFieldKeyDown(endpoint, event) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (endpoint)
          this.#activeEndpoint = endpoint;
        if (this.#open) {
          this.#defer(() => this.#calendar?.focusGrid());
        } else {
          this.show();
        }
      } else if (event.key === "Escape" && this.#open) {
        event.preventDefault();
        this.hide(false);
      }
    }
    #onFieldFocus(endpoint, event) {
      if (endpoint)
        this.#activeEndpoint = endpoint;
      if (!this.openOnFocus || this.#suppressFocusOpen)
        return;
      const related = event.relatedTarget;
      if (related instanceof Node && this.contains(related))
        return;
      if (!this.#open)
        this.show({ moveFocus: false });
    }
    #boundEditable(bound) {
      const field = this.#fields[bound === "end" ? 1 : 0];
      return field != null && isEditable(field.input);
    }
    #applyRangeTransition(transition) {
      const fields = this.#fields;
      if (!this.#rangeMode() || transition.status === "refused")
        return;
      this.#valueRevision += 1;
      this.#activeEndpoint = transition.activeEndpoint;
      const moved = [];
      const affected = transition.changedEndpoints.includes(transition.endpoint) ? transition.changedEndpoints : [...transition.changedEndpoints, transition.endpoint];
      for (const which of affected) {
        const field = fields[which === "end" ? 1 : 0];
        const next = which === "end" ? transition.range.end : transition.range.start;
        if (!field)
          continue;
        const changed = field.canonical !== next;
        if (changed || field.isDirty)
          field.setCanonical(next, { format: true });
        if (changed)
          moved.push(field);
      }
      this.#syncHighlight();
      this.#refreshButtonLabel();
      if (!moved.length)
        return;
      this.#blameOrder(transition.endpoint);
      this.#emitRangeChange();
      for (const field of moved) {
        this.#notify(field.input, new Event("input", { bubbles: true }));
        this.#notify(field.input, new Event("change", { bubbles: true }));
      }
    }
    #setPreview(date) {
      const calendar = this.#calendar;
      if (!calendar || !this.#rangeMode() || !this.#open)
        return;
      const candidate = isDate(date) && calendar._availability(date) === "enabled" ? date : "";
      const preview = candidate ? previewRange(this.#rangeState(), candidate, (bound) => this.#boundEditable(bound)) : null;
      if (!preview) {
        this.#clearPreview();
        return;
      }
      this.#previewDate = candidate;
      calendar.toggleAttribute("data-range-preview", true);
      calendar.highlightedRange = preview;
    }
    #clearPreview() {
      if (!this.#previewDate)
        return;
      this.#syncHighlight();
    }
    #onGridDateFocus(event) {
      const date = event.detail?.date;
      if (isDate(date))
        this.#setPreview(date);
    }
    #onGridPointerOver(event) {
      const pointer = event;
      if (pointer.pointerType === "touch")
        return;
      this.#setPreview(this.#cellDate(pointer.target));
    }
    #onGridPointerLeave() {
      this.#clearPreview();
    }
    #cellDate(target) {
      const cell = target instanceof Element ? target.closest(".dp-day[data-date]") : null;
      const date = cell?.getAttribute("data-date") || "";
      return isDate(date) ? date : "";
    }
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
      if (!calendar)
        return;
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
      if (value)
        calendar._syncHostValue(value);
      if (panel)
        panel.setAttribute("aria-label", this.messages.calendar);
    }
    #refreshLocale() {
      const hint = this.#formatHint;
      if (!hint)
        return;
      for (const field of this.#fields)
        field.setLocale(this.locale);
      hint.textContent = `${this.messages.formatHint}: ${this.#fields[0].placeholder}`;
      this.#refreshButtonLabel();
    }
    #refreshButtonLabel() {
      const messages = this.messages;
      for (const field of this.#fields) {
        const value = field.canonical;
        const prefix = value ? messages.changeDate : messages.chooseDate;
        const suffix = value ? `, ${formatLongDate(value, this.locale)}` : "";
        const bound = field.endpoint ? `, ${field.endpoint === "end" ? messages.rangeEnd : messages.rangeStart}` : "";
        field.setTriggerLabel(`${prefix}${suffix}${bound}`);
      }
    }
    #reflectValue(value) {
      this.#reflecting = true;
      if (value || !this.#session)
        this.setAttribute("value", value);
      else
        this.removeAttribute("value");
      this.#reflecting = false;
    }
    #setValue(value, options = {}) {
      if (value && !isDate(value))
        throw new TypeError(`Invalid date-picker value: ${value}`);
      this.#valueRevision += 1;
      const next = value || "";
      const previous = this.#currentValue();
      if (options.reflect !== false)
        this.#reflectValue(next);
      const field = this.#singleField();
      field?.setCanonical(next, { format: options.format !== false });
      if (this.#calendar) {
        this.#calendar._syncHostValue(next);
        if (next && options.moveDisplay !== false)
          this.#calendar.focusedDate = next;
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
    #availabilityOf(date) {
      const calendar = this.#calendar;
      if (!calendar)
        return { status: "enabled" };
      const status = calendar._availability(date);
      if (status !== "disabled")
        return { status };
      const outsideBounds = Boolean(calendar.min && compareDates(date, calendar.min) < 0) || Boolean(calendar.max && compareDates(date, calendar.max) > 0);
      return { status, code: outsideBounds ? "outOfRangeDate" : "unavailableDate" };
    }
    #commitEntry(field, options = {}) {
      const which = field.endpoint;
      const result = field.commit(options);
      const calendar = this.#calendar;
      if (options.user && result.date && calendar) {
        const display = monthKey(result.date);
        if (calendar.display !== display)
          calendar.display = display;
        if (result.status === "pending")
          calendar.ensureDate(result.date);
      }
      if (result.status !== "ok" && result.status !== "clear")
        return;
      const value = result.value || "";
      const format = result.status === "ok";
      if (which)
        this.#setBound(which, value, { format });
      else
        this.#setValue(value, { format, moveDisplay: options.user === true });
    }
    #commitTyped(field) {
      if (field.isDirty)
        this.#commitEntry(field, { user: true });
    }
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
          const lost = Boolean(date && failed?.some((range) => compareDates(date, range.start) >= 0 && compareDates(date, range.end) <= 0));
          this.#commitEntry(field, { unknown: lost ? "unavailable" : "pending" });
        } else {
          field.recheck();
        }
      }
      if (interrupted && resetPeriod) {
        resetPeriod.interrupted = true;
        if (failed)
          resetPeriod.failed.push(...failed);
      }
    }
    #constraintsChanged() {
      this.#revalidateCurrent();
      if (!this.#rangeMode()) {
        this.#revalidateTimeOrder("start");
        this.#revalidateTimeOrder("end");
      }
    }
    #bindRevalidation(calendar, signal) {
      calendar.addEventListener("dateloadend", () => this.#revalidateCurrent(), { signal });
      calendar.addEventListener("dateloaderror", (event) => this.#revalidateCurrent([event.detail]), { signal });
    }
    #setBound(which, value, options = {}) {
      const field = this.#fields[which === "end" ? 1 : 0];
      if (!this.#rangeMode() || !field)
        return false;
      if (options.user === true && !isEditable(field.input))
        return false;
      this.#valueRevision += 1;
      const next = value || "";
      const previous = field.canonical;
      field.setCanonical(next, { format: options.format !== false });
      const changed = previous !== next;
      if (changed) {
        this.#syncHighlight();
        this.#refreshButtonLabel();
      }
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
    #setRange(start, end, options = {}) {
      if (!this.#rangeMode())
        return;
      this.#valueRevision += 1;
      this.#fields[0].setCanonical(start || "", { format: options.format !== false });
      this.#fields[1].setCanonical(end || "", { format: options.format !== false });
      this.#syncHighlight();
      this.#refreshButtonLabel();
      this.#blameOrder("end");
      if (options.emit !== false)
        this.#emitRangeChange();
    }
    #emitRangeChange() {
      this.#notify(this, new CustomEvent("rangechange", { detail: this.#rangeValue(), bubbles: true }));
    }
    #syncHighlight() {
      if (!this.#calendar || !this.#rangeMode())
        return;
      this.#previewDate = "";
      this.#calendar.removeAttribute("data-range-preview");
      this.#calendar.highlightedRange = displayableRange(this.#rangeValue());
    }
    #blameOrder(which) {
      this.#orderOwner = which;
      for (const field of this.#fields)
        field.project();
    }
    #orderError(field) {
      if (!field.endpoint || field.endpoint !== this.#orderOwner)
        return "";
      const [start, end] = this.#fields;
      if (!start?.canonical || !end?.canonical || compareDates(end.canonical, start.canonical) >= 0)
        return "";
      return field.endpoint === "end" ? "rangeOrderEnd" : "rangeOrderStart";
    }
    #revalidateTimeOrder(which) {
      const [startInput, endInput] = this.#timeFields;
      const bounds = ["start", "end"];
      const inputs = [startInput, endInput];
      const startValue = startInput && !startInput.matches(":disabled") ? startInput.value.trim() : "";
      const endValue = endInput && !endInput.matches(":disabled") ? endInput.value.trim() : "";
      const inverted = Boolean(startInput && endInput && startValue && endValue) && isTime(startValue) && isTime(endValue) && compareTimes(endValue, startValue) < 0;
      for (const [index, bound] of bounds.entries()) {
        const input = inputs[index];
        if (!input)
          continue;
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
      for (const input of this.#timeOrderOwned)
        setInputValidity(input, "");
      this.#timeOrderOwned.clear();
    }
    #operate(work) {
      if (this.#notifications) {
        work();
        return;
      }
      const queue = [];
      this.#notifications = queue;
      try {
        work();
      } finally {
        this.#notifications = null;
      }
      for (const [target, event] of queue)
        if (this.#isCurrent(event))
          target.dispatchEvent(event);
    }
    #isCurrent(event) {
      if (!(event instanceof CustomEvent))
        return true;
      if (event.type === "valuechange")
        return event.detail.value === this.#currentValue();
      if (event.type === "rangechange") {
        const range = this.#rangeValue();
        return range.start === event.detail.start && range.end === event.detail.end;
      }
      return true;
    }
    #notify(target, event) {
      if (this.#notifications)
        this.#notifications.push([target, event]);
      else
        target.dispatchEvent(event);
    }
    #defer(callback) {
      const session = this.#session;
      if (!session)
        return;
      setTimeout(guard(session.signal, callback), 0);
    }
    #reapplyValue() {
      if (this.#rangeMode()) {
        const orderOwner = this.#orderOwner;
        const { start, end } = this.#rangeValue();
        this.#setRange(start, end, { emit: false });
        this.#orderOwner = orderOwner;
        for (const field of this.#fields)
          field.project();
      } else {
        this.#setValue(this.#currentValue(), { emit: false, format: true, moveDisplay: false });
      }
      this.#constraintsChanged();
    }
    #restoreDefault() {
      const [first, second] = this.#fields.map((field) => field.restoreDefault());
      if (this.#rangeMode())
        this.#setRange(first, second || "");
      else
        this.#setValue(first, { emit: false, format: true });
      const target = this.#fields[0]?.canonical || todayISO();
      if (this.#calendar) {
        this.#calendar.display = monthKey(target);
        this.#calendar.focusedDate = target;
      }
      this.validate();
    }
    #focusField(which) {
      const index = which === "end" ? 1 : 0;
      const input = this.#fields[index]?.input;
      if (input)
        this.#deferFocus(input);
    }
    #restoreFocus() {
      const target = this.#returnFocus;
      this.#returnFocus = null;
      if (!(target instanceof HTMLElement) || !target.isConnected || target.matches(":disabled"))
        return;
      this.#deferFocus(target);
    }
    #deferFocus(target) {
      const request = {};
      this.#focusRequest = request;
      this.#suppressFocusOpen = true;
      this.#defer(() => {
        const current = this.#focusRequest === request;
        if (current)
          this.#focusRequest = null;
        const active = this.ownerDocument.activeElement;
        const lost = !active || active === this.ownerDocument.body || Boolean(this.#panel?.contains(active));
        if (current && lost)
          target.focus();
        if (!this.#focusRequest)
          this.#suppressFocusOpen = false;
      });
    }
    #resolveRangeEndpoint() {
      if (!this.#rangeMode())
        return "";
      const preferred = this.#activeEndpoint || "start";
      if (this.#boundEditable(preferred))
        return preferred;
      const alternative = preferred === "end" ? "start" : "end";
      return this.#boundEditable(alternative) ? alternative : "";
    }
    async validate() {
      const fields = this.#fields;
      if (!fields.length) {
        const dateInputs = this.hasAttribute("range") ? this.querySelectorAll(":scope > input[data-range-start], :scope > input[data-range-end]") : [this.querySelector(SINGLE_DATE_INPUT_SELECTOR)].filter(Boolean);
        const timeInputs = this.querySelectorAll(":scope > input[type=time][data-time-start], :scope > input[type=time][data-time-end]");
        return [...dateInputs, ...timeInputs].every((candidate) => candidate instanceof HTMLInputElement && candidate.checkValidity());
      }
      const inputs = [...fields.map((field) => field.input), ...this.#timeFields];
      const nativeValidity = () => inputs.every((input) => input?.checkValidity() ?? true);
      const session = this.#session;
      for (const field of fields) {
        if (field.isDirty)
          this.#commitEntry(field);
        else
          field.recheck();
      }
      await this.#loadUnknownDates();
      if (!session || session.signal.aborted)
        return nativeValidity();
      this.#revalidateCurrent();
      if (!this.#rangeMode()) {
        this.#revalidateTimeOrder("start");
        this.#revalidateTimeOrder("end");
      }
      return nativeValidity();
    }
    async #loadUnknownDates() {
      const session = this.#session;
      const calendar = this.#calendar;
      const source = this.#source;
      if (!session || !calendar)
        return;
      let displaced = false;
      for (const [index, date] of this.#unknownDates().entries()) {
        if (index > 0 && !this.#unknownDates().some((current) => monthKey(current) === monthKey(date)))
          break;
        if (monthKey(date) !== calendar.display)
          displaced = true;
        await calendar.ensureDate(date);
        if (session.signal.aborted)
          return;
        if (this.#source !== source)
          return this.#loadUnknownDates();
      }
      if (displaced && !this.#unknownDates().length)
        calendar.ensureDate(`${calendar.display}-01`);
    }
    #unknownDates() {
      const calendar = this.#calendar;
      if (!calendar)
        return [];
      const dates = [];
      for (const field of this.#fields) {
        if (field.input.matches(":disabled"))
          continue;
        const date = field.status === "pending" ? field.draftDate() : field.status === "clean" ? field.canonical : "";
        if (!date || calendar._availability(date) !== "unknown")
          continue;
        if (!dates.some((other) => monthKey(other) === monthKey(date)))
          dates.push(date);
      }
      return dates;
    }
    show(options = {}) {
      const panel = this.#panel;
      const calendar = this.#calendar;
      if (!panel || !calendar || !this.#fields.length || this.#open)
        return;
      const single = this.#singleField();
      if (!single) {
        const endpoint = options.endpoint || this.#resolveRangeEndpoint();
        if (!endpoint)
          return;
        this.#activateRangeEndpoint(endpoint);
      } else {
        const input = single.input;
        if (!isEditable(input))
          return;
        const target = single.canonical || single.parse(input.value) || todayISO();
        calendar.display = monthKey(target);
        calendar.focusedDate = target;
        this.#returnFocus = options.returnFocus instanceof HTMLElement ? options.returnFocus : input;
      }
      panel.showPopover();
      this.#open = true;
      this.#focusRequest = null;
      this.#setExpanded(true);
      const coordinateSpace = this.coordinateSpace;
      const placement = this.placement;
      const reference = single?.input ?? this;
      panel.style.position = coordinateSpace === "document" ? "absolute" : "fixed";
      const position = () => reposition(reference, panel, {
        placement,
        distance: 4,
        shiftPadding: 8,
        coordinateSpace
      });
      panel.style.removeProperty("--available-height");
      position();
      this.#stopTracking = autoUpdate(reference, panel, position);
      if (options.moveFocus !== false) {
        const session = this.#session;
        if (session)
          queueMicrotask(guard(session.signal, () => calendar.focusGrid()));
      }
      this.#notify(this, new Event("open", { bubbles: true }));
    }
    #setExpanded(expanded) {
      for (const field of this.#fields)
        field.setExpanded(expanded);
    }
    hide(restoreFocus = false) {
      if (!this.#panel || !this.#open)
        return;
      this.#stopTracking?.();
      this.#stopTracking = null;
      try {
        this.#panel.hidePopover();
      } catch {}
      this.#open = false;
      this.#setExpanded(false);
      this.#syncHighlight();
      if (restoreFocus) {
        if (this.#rangeMode()) {
          const endpoint = this.#resolveRangeEndpoint();
          if (endpoint)
            this.#focusField(endpoint);
        } else {
          this.#restoreFocus();
        }
      }
      this.#notify(this, new Event("close", { bubbles: true }));
    }
  }

  // src/define.js
  function defineDatePicker() {
    if (!customElements.get("date-calendar"))
      customElements.define("date-calendar", DateCalendarElement);
    if (!customElements.get("date-picker"))
      customElements.define("date-picker", DatePickerElement);
  }
  defineDatePicker();
})();
