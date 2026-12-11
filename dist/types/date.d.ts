/** @param {number} year */
export declare function isLeapYear(year: number): boolean;
/** @param {number} year @param {number} month */
export declare function daysInMonth(year: number, month: number): 28 | 29 | 30 | 31;
/**
 * Parse one canonical civil date.
 * @param {string} value
 * @returns {{year:number, month:number, day:number} | null}
 */
export declare function parseDate(value: string): {
    year: number;
    month: number;
    day: number;
} | null;
/** @param {string} value */
export declare function isDate(value: string): boolean;
/**
 * Normalize YYYY-MM or YYYY-MM-DD to YYYY-MM.
 * @param {string} value
 * @returns {string}
 */
export declare function monthKey(value: string): string;
/** @param {number} year @param {number} month @param {number} day */
export declare function toISODate(year: number, month: number, day: number): string;
/** @param {string} value */
export declare function toIntlDate(value: string): Date;
/** @param {string} a @param {string} b */
export declare function compareDates(a: string, b: string): -1 | 0 | 1;
/** @param {string} value @param {number} amount */
export declare function addDays(value: string, amount: number): string;
/** @param {string} value @param {number} amount */
export declare function addMonths(value: string, amount: number): string;
/** @param {string} value @param {number} amount */
export declare function addYears(value: string, amount: number): string;
/** @param {string} month @param {number} amount */
export declare function shiftMonth(month: string, amount: number): string;
/**
 * Step a `YYYY-MM` key by ±1, or `null` when the step leaves the canonical
 * 0001-01..9999-12 window. Pure arithmetic, so an out-of-range intermediate
 * date is never constructed and the calendar edges cannot throw.
 * @param {string} month
 * @param {number} amount
 * @returns {string | null}
 */
export declare function stepMonthKey(month: string, amount: number): string | null;
/** @param {string} value */
export declare function startOfMonth(value: string): string;
/** @param {string} value */
export declare function endOfMonth(value: string): string;
/** 0=Sunday ... 6=Saturday. @param {string} value */
export declare function dayOfWeek(value: string): number;
/**
 * Canonical first weekday. 7 is the ISO-style Sunday alias of 0; values 1..6
 * keep their current meaning. Any other value throws.
 * @param {number} firstDay
 */
export declare function normalizeFirstDay(firstDay: number): number;
/** @param {string} value @param {number} firstDay */
export declare function startOfWeek(value: string, firstDay?: number): string;
/** @param {string} value @param {number} firstDay */
export declare function endOfWeek(value: string, firstDay?: number): string;
/**
 * Civil weeks covering the anchor month: 4..6 full rows. Optional fixed weeks
 * pads to six rows when a full extra week fits inside the canonical window.
 * @param {string} value YYYY-MM or YYYY-MM-DD
 * @param {{firstDay?: number, fixedWeeks?: boolean}} [options]
 */
export declare function getMonthWeeks(value: string, options?: {
    firstDay?: number;
    fixedWeeks?: boolean;
}): string[][];
/**
 * Nearest month whose true civil weeks stay inside 0001-01-01..9999-12-31, so a
 * grid can always be built. A month's covering weeks can reach a few days
 * before or after it, so the earliest and latest displayable months depend on
 * `firstDay`.
 * @param {string} value YYYY-MM or YYYY-MM-DD
 * @param {number} [firstDay]
 * @returns {string} YYYY-MM
 */
export declare function clampDisplayMonth(value: string, firstDay?: number): string;
/** @param {string} value @param {string} [min] @param {string} [max] */
export declare function clampDate(value: string, min?: string, max?: string): string;
/** Local civil date; no timezone conversion of the selected date model. */
export declare function todayISO(): string;
/** ISO-8601 week number. @param {string} value */
export declare function isoWeekNumber(value: string): number;
//# sourceMappingURL=date.d.ts.map