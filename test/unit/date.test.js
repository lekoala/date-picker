import { expect, test } from "bun:test";
import * as fc from "fast-check";
import {
  addDays,
  addMonths,
  addYears,
  clampDisplayMonth,
  compareDates,
  daysInMonth,
  getMonthWeeks,
  isDate,
  isoWeekNumber,
  monthKey,
  parseDate,
  shiftMonth,
  startOfWeek,
} from "../../src/date.js";

/** @param {number} year @param {number} month @param {number} day */
function daysFromCivil(year, month, day) {
  const adjustedYear = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(adjustedYear / 400);
  const yearOfEra = adjustedYear - era * 400;
  const monthPrime = (month + 9) % 12;
  const dayOfYear = Math.floor((153 * monthPrime + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra;
}

/** @param {number} z */
function civilFromDays(z) {
  const era = Math.floor(z / 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) /
      365,
  );
  const year = yearOfEra + era * 400;
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthPrime = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * monthPrime + 2) / 5) + 1;
  const month = monthPrime + (monthPrime < 10 ? 3 : -9);
  return { year: year + (month <= 2 ? 1 : 0), month, day };
}

/** @param {{year:number, month:number, day:number}} parts */
function formatOracleDate(parts) {
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

/** @param {string} value */
function requiredParts(value) {
  const parts = parseDate(value);
  if (!parts) throw new TypeError(`Invalid oracle input: ${value}`);
  return parts;
}

/** @param {string} value @param {number} amount */
function oracleAddDays(value, amount) {
  const parts = requiredParts(value);
  const shifted = civilFromDays(daysFromCivil(parts.year, parts.month, parts.day) + amount);
  return shifted.year >= 1 && shifted.year <= 9999 ? formatOracleDate(shifted) : null;
}

/** @param {string} value @param {number} amount */
function oracleAddMonths(value, amount) {
  const parts = requiredParts(value);
  const absolute = parts.year * 12 + (parts.month - 1) + amount;
  const year = Math.floor(absolute / 12);
  const month = (((absolute % 12) + 12) % 12) + 1;
  if (year < 1 || year > 9999) return null;
  return formatOracleDate({ year, month, day: Math.min(parts.day, daysInMonth(year, month)) });
}

/** Sunday=0, using 0001-01-01 (a Monday) as the independent civil anchor. @param {string} value */
function oracleDayOfWeek(value) {
  const parts = requiredParts(value);
  return (daysFromCivil(parts.year, parts.month, parts.day) - daysFromCivil(1, 1, 1) + 1) % 7;
}

/** @param {string} value */
function oracleIsoWeek(value) {
  const parts = requiredParts(value);
  const ordinal = daysFromCivil(parts.year, parts.month, parts.day);
  const dayOfWeek = (ordinal - daysFromCivil(1, 1, 1) + 1) % 7;
  const thursday = ordinal - ((dayOfWeek + 6) % 7) + 3;
  const weekYear = civilFromDays(thursday).year;
  return Math.floor((thursday - daysFromCivil(weekYear, 1, 1)) / 7) + 1;
}

const oracleDate = fc
  .tuple(fc.integer({ min: 1, max: 9999 }), fc.integer({ min: 1, max: 12 }))
  .chain(([year, month]) =>
    fc
      .integer({ min: 1, max: daysInMonth(year, month) })
      .map((day) => formatOracleDate({ year, month, day })),
  );

/** @param {() => string} fn */
function outcome(fn) {
  try {
    return { value: fn(), error: false };
  } catch {
    return { value: "", error: true };
  }
}

test("civil date validation rejects impossible dates", () => {
  expect(isDate("2024-02-29")).toBe(true);
  expect(isDate("2023-02-29")).toBe(false);
  expect(isDate("2026-13-01")).toBe(false);
});

test("daysInMonth rejects out-of-range components instead of answering silently", () => {
  expect(daysInMonth(2024, 2)).toBe(29);
  expect(() => daysInMonth(2026, 13)).toThrow(RangeError);
  expect(() => daysInMonth(2026, 0)).toThrow(RangeError);
  expect(() => daysInMonth(2026, 2.5)).toThrow(RangeError);
  expect(() => daysInMonth(0, 2)).toThrow(RangeError);
  expect(() => daysInMonth(10000, 2)).toThrow(RangeError);
  expect(() => daysInMonth(Number.NaN, 2)).toThrow(RangeError);
  expect(getMonthWeeks("2026-09", null).length).toBe(5);
});

test("canonical months reject year zero and out-of-range months", () => {
  expect(monthKey("0001-01")).toBe("0001-01");
  expect(() => monthKey("0000-01")).toThrow(TypeError);
  expect(() => monthKey("2026-13")).toThrow(TypeError);
});

test("date arithmetic clamps month/year transitions", () => {
  expect(addDays("2026-09-30", 1)).toBe("2026-10-01");
  expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
  expect(addYears("2024-02-29", 1)).toBe("2025-02-28");
  expect(shiftMonth("2026-12", 1)).toBe("2027-01");
});

test("civil arithmetic matches an independent ordinal oracle", async () => {
  await fc.assert(
    fc.property(
      oracleDate,
      fc.integer({ min: -1500, max: 1500 }),
      fc.integer({ min: -240, max: 240 }),
      fc.integer({ min: -30, max: 30 }),
      (date, dayAmount, monthAmount, yearAmount) => {
        for (const [actual, expected, label] of [
          [
            outcome(() => addDays(date, dayAmount)),
            oracleAddDays(date, dayAmount),
            `addDays(${date}, ${dayAmount})`,
          ],
          [
            outcome(() => addMonths(date, monthAmount)),
            oracleAddMonths(date, monthAmount),
            `addMonths(${date}, ${monthAmount})`,
          ],
          [
            outcome(() => addYears(date, yearAmount)),
            oracleAddMonths(date, yearAmount * 12),
            `addYears(${date}, ${yearAmount})`,
          ],
        ]) {
          if (expected === null) {
            expect(actual.error, `${label} should reject a result outside 0001..9999`).toBe(true);
          } else {
            expect(actual, label).toEqual({ value: expected, error: false });
          }
        }
      },
    ),
    { numRuns: 500 },
  );
});

test("ISO week numbers match an independent civil oracle", async () => {
  await fc.assert(
    fc.property(oracleDate, (date) => {
      expect(isoWeekNumber(date)).toBe(oracleIsoWeek(date));
    }),
    {
      numRuns: 500,
      examples: [
        ["0001-01-01"],
        ["9999-12-31"],
        ["2020-12-31"],
        ["2021-01-01"],
        ["2015-12-31"],
        ["2016-01-01"],
      ],
    },
  );
});

test("month grids are contiguous, complete and anchored on the requested weekday", async () => {
  await fc.assert(
    fc.property(oracleDate, fc.integer({ min: 0, max: 7 }), fc.boolean(), (anyDate, firstDay, fixedWeeks) => {
      const month = clampDisplayMonth(anyDate.slice(0, 7), firstDay);
      const weeks = getMonthWeeks(month, { firstDay, fixedWeeks });
      expect(weeks.length).toBeGreaterThanOrEqual(4);
      expect(weeks.length).toBeLessThanOrEqual(6);
      const flat = weeks.flat();
      expect(flat.every(isDate)).toBe(true);
      for (let index = 1; index < flat.length; index++) {
        expect(oracleAddDays(flat[index - 1], 1)).toBe(flat[index]);
      }
      expect(oracleDayOfWeek(flat[0])).toBe(firstDay === 7 ? 0 : firstDay);
      const [year, monthNumber] = month.split("-").map(Number);
      for (let day = 1; day <= daysInMonth(year, monthNumber); day++) {
        expect(flat).toContain(formatOracleDate({ year, month: monthNumber, day }));
      }
      if (!fixedWeeks) {
        const lastDay = formatOracleDate({ year, month: monthNumber, day: daysInMonth(year, monthNumber) });
        expect(compareDates(weeks.at(-1)[6], lastDay)).toBeGreaterThanOrEqual(0);
      }
    }),
    { numRuns: 300 },
  );
});

test("getMonthWeeks returns true weeks and never pads", () => {
  expect(getMonthWeeks("2026-09").length).toBe(5);
  expect(getMonthWeeks("2021-02").length).toBe(4);
  expect(getMonthWeeks("2026-08").every((week) => week.length === 7)).toBe(true);
});

test("fixed weeks pad ordinary months but never leave the canonical window", () => {
  expect(getMonthWeeks("2021-02", { fixedWeeks: true })).toHaveLength(6);
  const last = getMonthWeeks("9999-12", { firstDay: 6, fixedWeeks: true });
  expect(last).toHaveLength(5);
  expect(last.at(-1).at(-1)).toBe("9999-12-31");
  for (let firstDay = 0; firstDay < 7; firstDay++) {
    for (const month of ["0001-01", "0001-02", "9999-11", "9999-12"]) {
      const weeks = getMonthWeeks(clampDisplayMonth(month, firstDay), { firstDay, fixedWeeks: true });
      expect(weeks.length).toBeLessThanOrEqual(6);
      expect(weeks.every((week) => week.length === 7 && week.every(isDate))).toBe(true);
    }
  }
});

test("week helpers honor firstDay", () => {
  expect(startOfWeek("2026-09-03", 1)).toBe("2026-08-31");
  expect(startOfWeek("2026-09-03", 0)).toBe("2026-08-30");
});

test("firstDay 7 is a pure Sunday alias; 2+ keep their meaning", () => {
  expect(startOfWeek("2026-09-03", 7)).toBe("2026-08-30");
  expect(startOfWeek("2026-09-03", 7)).toBe(startOfWeek("2026-09-03", 0));
  expect(startOfWeek("2026-09-03", 7)).not.toBe("2026-08-31");
  expect(getMonthWeeks("2026-09", { firstDay: 7 })).toEqual(getMonthWeeks("2026-09", { firstDay: 0 }));
  expect(startOfWeek("2026-09-03", 2)).toBe("2026-09-01");
  expect(startOfWeek("2026-09-03", 3)).toBe("2026-09-02");
  expect(startOfWeek("2026-09-03", 1)).toBe("2026-08-31");
});

test("firstDay rejects values outside the Sunday/Monday..Saturday range", () => {
  expect(() => startOfWeek("2026-09-03", 8)).toThrow("firstDay must be 0..6");
  expect(() => getMonthWeeks("2026-09", { firstDay: 8 })).toThrow("firstDay must be 0..6");
});

test("ISO week number matches the mini-calendar fixture", () => {
  expect(isoWeekNumber("2026-08-31")).toBe(36);
});

test("canonical dates compare lexically through the public helper", () => {
  expect(compareDates("2026-09-01", "2026-09-02")).toBe(-1);
  expect(compareDates("2026-09-02", "2026-09-02")).toBe(0);
  expect(compareDates("2027-01-01", "2026-12-31")).toBe(1);
});

test("clampDisplayMonth keeps the grid inside the canonical window", () => {
  // December 9999 overflows into 10000; November 9999 is the last safe month.
  expect(clampDisplayMonth("9999-12", 1)).toBe("9999-11");
  expect(clampDisplayMonth("9999-12", 0)).toBe("9999-11");
  // January 0001 is only safe when the week starts on Monday.
  expect(clampDisplayMonth("0001-01", 1)).toBe("0001-01");
  expect(clampDisplayMonth("0001-01", 0)).toBe("0001-02");
  // In-range months pass through unchanged.
  expect(clampDisplayMonth("2026-09", 1)).toBe("2026-09");
});

test("a clamped display month always yields a buildable grid", () => {
  for (const firstDay of [0, 1, 6]) {
    for (const month of ["0001-01", "0001-02", "9999-11", "9999-12"]) {
      const weeks = getMonthWeeks(clampDisplayMonth(month, firstDay), { firstDay });
      expect(weeks.length).toBeGreaterThan(0);
      expect(weeks.every((week) => week.every((date) => isDate(date)))).toBe(true);
    }
  }
});
