import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/demo/index.html");
});

test("fixed weeks is presentation while the inline calendar keeps one roving tab stop", async ({ page }) => {
  await page.fill("#inline .dp-year-input", "2021");
  await page.locator("#inline .dp-year-input").blur();
  await page.selectOption("#inline .dp-month-select", "02");
  await expect(page.locator("#inline .dp-day")).toHaveCount(42);
  await expect(page.locator('#inline .dp-day[tabindex="0"]')).toHaveCount(1);
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-10");
});

test("live bounds keep the roving target in the displayed month", async ({ page }) => {
  const calendar = page.locator("#inline");
  await calendar.evaluate((element) => {
    element.display = "2026-09";
    element.min = "2026-12-01";
  });
  const target = calendar.locator('.dp-day[tabindex="0"]');
  await expect(target).toHaveAttribute("data-date", "2026-12-01");
  await expect(calendar).toHaveAttribute("display", "2026-12");
  await calendar.evaluate((element) => {
    element.min = "";
    element.max = "2026-08-31";
  });
  await expect(target).toHaveAttribute("data-date", "2026-08-31");
  await expect(calendar).toHaveAttribute("display", "2026-08");
  await expect(calendar).toHaveJSProperty("value", "2026-09-10");
});

test("a form reset keeps a standalone calendar's header on the displayed month", async ({ page }) => {
  const header = await page.evaluate(() => {
    const form = document.createElement("form");
    const calendar = document.createElement("date-calendar");
    calendar.setAttribute("display", "2026-09");
    form.append(calendar);
    document.body.append(form);
    calendar.display = "2026-11";
    form.reset();
    return {
      month: calendar.querySelector(".dp-month-select").value,
      year: calendar.querySelector(".dp-year-input").value,
      display: calendar.display,
    };
  });
  // Reset restores the controls' native defaults, which follow the display.
  expect(header).toEqual({ month: "11", year: "2026", display: "2026-11" });
});

test("a same-month value change repaints without calling renderDay again", async ({ page }) => {
  const calls = await page.evaluate(() => {
    const picker = document.getElementById("simple-picker");
    let count = 0;
    picker.renderDay = () => {
      count += 1;
      return null;
    };
    const rendered = count;
    picker.value = "2026-09-20";
    return { rendered: rendered > 0, afterValue: count - rendered };
  });
  // The resolved day states do not depend on the value.
  expect(calls).toEqual({ rendered: true, afterValue: 0 });
});

test("first-day=7 aligns the grid exactly like first-day=0", async ({ page }) => {
  const layout = await page.evaluate(() => {
    const make = (attr) => {
      const element = document.createElement("date-calendar");
      element.setAttribute("display", "2026-09");
      element.setAttribute("fixed-weeks", "");
      element.setAttribute("first-day", attr);
      document.body.append(element);
      const headers = [...element.querySelectorAll(".dp-grid thead th")].map((th) => th.textContent?.trim());
      return {
        headers,
        firstCell: element.querySelector(".dp-day[data-date]")?.getAttribute("data-date"),
      };
    };
    return { monday: make("1"), sunday: make("0"), iso: make("7") };
  });
  expect(layout.iso.headers).toEqual(layout.sunday.headers);
  expect(layout.iso.firstCell).toBe(layout.sunday.firstCell);
  expect(layout.iso.firstCell).toBe("2026-08-30");
  expect(layout.iso.headers).not.toEqual(layout.monday.headers);
});

test("weekend styling follows weekdays and respects day states", async ({ page }) => {
  const calendar = page.locator("#inline");
  const day = (date) => calendar.locator(`[data-date="${date}"]`);
  const teal = "rgb(8, 115, 107)";
  for (const firstDay of [1, 7, 3]) {
    await calendar.evaluate((element, first) => {
      element.showWeekNumbers = true;
      element.firstDay = first;
    }, firstDay);
    await expect(calendar.locator("thead [data-weekend]")).toHaveCount(2);
    await expect(calendar.locator("tbody [data-weekend]")).toHaveCount(12);
    await expect(calendar.locator('th[data-weekday="6"]')).toHaveCSS("color", teal);
    await expect(day("2026-09-05")).toHaveCSS("color", teal);
    await expect(day("2026-09-06")).toHaveAttribute("data-weekday", "0");
    await expect(day("2026-09-06")).toHaveCSS("color", teal);
    await expect(day("2026-09-07")).not.toHaveAttribute("data-weekend");
  }
  await calendar.evaluate((element) => {
    element.value = "2026-09-05";
    element.isDateDisabled = (date) => date === "2026-09-06";
    element.highlightedRange = { start: "2026-09-12", end: "2026-09-14" };
  });
  for (const date of ["2026-09-05", "2026-09-06", "2026-09-12", "2026-09-13", "2026-10-03"]) {
    await expect(day(date)).not.toHaveCSS("color", teal);
  }
});

test("show-week-numbers renders only in a Monday-first grid", async ({ page }) => {
  const counts = await page.evaluate(() => {
    const make = (attr) => {
      const element = document.createElement("date-calendar");
      element.setAttribute("display", "2026-09");
      element.setAttribute("fixed-weeks", "");
      element.setAttribute("show-week-numbers", "");
      element.setAttribute("first-day", attr);
      document.body.append(element);
      return {
        weekNumber: element.querySelectorAll(".dp-week-number").length,
        header: element.querySelectorAll(".dp-week-heading").length,
      };
    };
    return { monday: make("1"), sunday: make("0"), iso: make("7") };
  });
  expect(counts.monday.weekNumber).toBeGreaterThan(0);
  expect(counts.monday.header).toBe(1);
  expect(counts.sunday).toEqual({ weekNumber: 0, header: 0 });
  expect(counts.iso).toEqual({ weekNumber: 0, header: 0 });
});

test("week numbers have the same width as days even on narrow screens", async ({ page }) => {
  for (const width of [1200, 375]) {
    await page.setViewportSize({ width, height: 800 });
    for (const id of ["#weeks", "#mini"]) {
      const { columns, overflow } = await page.locator(id).evaluate((calendar) => {
        const grid = calendar.querySelector(".dp-grid");
        return {
          columns: Array.from(grid.rows[1].cells, (cell) => cell.getBoundingClientRect().width),
          overflow: grid.offsetWidth - calendar.clientWidth,
        };
      });
      expect(columns).toHaveLength(8);
      expect(Math.max(...columns) - Math.min(...columns)).toBeLessThan(1);
      expect(overflow).toBeLessThanOrEqual(0);
    }
  }
});

test("week actions highlight a full ISO week in the demo by pointer or keyboard", async ({ page }) => {
  const calendar = page.locator("#weeks");
  const output = page.locator("#weeks-state");
  await calendar.getByRole("button", { name: "Week 53, 2026" }).click();
  await expect(output).toHaveText("Week 53, 2026 · 2026-12-28 → 2027-01-03");
  await expect(calendar.locator("[data-range-end]")).toHaveAttribute("data-date", "2027-01-03");
  await expect(calendar.locator("[data-in-range]")).toHaveCount(5);
  const day = calendar.locator('[data-date="2026-12-09"]');
  await day.press("F2");
  const button = calendar.getByRole("button", { name: "Week 50, 2026" });
  await expect(button).toBeFocused();
  await expect(calendar.locator('tbody [tabindex="0"]')).toHaveCount(1);
  await expect(day).toHaveAttribute("tabindex", "0");
  await page.keyboard.press("Space");
  await expect(output).toHaveText("Week 50, 2026 · 2026-12-07 → 2026-12-13");
  await expect(button).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(day).toBeFocused();
  await expect(calendar.locator("[aria-selected=true]")).toHaveCount(0);
});

test("week actions respect bounds and leave selection and navigation to the listener", async ({ page }) => {
  const calendar = page.locator("#inline");
  await calendar.evaluate((el) => {
    el.display = "2025-12";
    el.showWeekNumbers = true;
    el.messages = { week: "Semaine" };
    el.min = "2025-12-31";
    el.max = "2026-01-01";
    el.isDateDisabled = () => true;
  });
  await expect(calendar.locator("tbody button")).toHaveCount(0);
  await calendar.evaluate((el) => {
    el.weekActions = true;
    window.events = [];
    for (const type of ["dateactivate", "datechange", "dateinvalid", "weekactivate"]) {
      document.addEventListener(type, (event) => {
        window.events.push([type, event.cancelable, event.detail, el.focusedDate, el.display]);
        el.display = "2026-01";
      });
    }
  });
  await expect(calendar.locator("tbody button")).toHaveCount(1);
  const day = await calendar.evaluate((el) => el.focusedDate);
  await calendar.getByRole("button", { name: "Semaine 1, 2026" }).press("Enter");
  await expect(calendar).toHaveJSProperty("display", "2026-01");
  expect(await page.evaluate(() => window.events)).toEqual([
    [
      "weekactivate",
      false,
      { start: "2025-12-29", end: "2026-01-04", week: 1, weekYear: 2026 },
      day,
      "2025-12",
    ],
  ]);
  await expect(calendar).toHaveJSProperty("value", "2026-09-10");
  await expect(calendar.locator("[data-range-start]")).toHaveCount(0);
  await calendar.evaluate((el) => {
    el.firstDay = 0;
  });
  await expect(calendar.locator(".dp-week-number")).toHaveCount(0);
});

test("the grid heading is visually hidden but keeps naming and the live region", async ({ page }) => {
  const heading = page.locator("#inline .dp-calendar-heading");
  const grid = page.locator("#inline .dp-grid");
  await expect(heading).toHaveCount(1);
  await expect(heading).toHaveClass(/dp-visually-hidden/);
  await expect(heading).toHaveCSS("position", "absolute");
  await expect(heading).toHaveAttribute("aria-live", "polite");
  const labelledBy = await grid.getAttribute("aria-labelledby");
  expect(labelledBy).toBeTruthy();
  await expect(page.locator(`#inline #${labelledBy}`)).toHaveClass(/dp-calendar-heading/);
});

test("the live heading persists while its month announcement changes", async ({ page }) => {
  const state = await page.evaluate(() => {
    const calendar = document.getElementById("inline");
    const before = calendar.querySelector(".dp-calendar-heading");
    const beforeText = before?.textContent;
    calendar.nextMonth();
    const after = calendar.querySelector(".dp-calendar-heading");
    return { sameNode: before === after, beforeText, afterText: after?.textContent };
  });
  expect(state.sameNode).toBe(true);
  expect(state.afterText).not.toBe(state.beforeText);
});

test("invalid reflected date attributes are normalized", async ({ page }) => {
  const state = await page.evaluate(() => {
    const calendar = document.getElementById("inline");
    const value = calendar.value;
    calendar.setAttribute("value", "bogus");
    calendar.setAttribute("min", "not-a-date");
    calendar.setAttribute("max", "9999-99-99");
    return {
      value,
      property: calendar.value,
      valueAttribute: calendar.getAttribute("value"),
      minAttribute: calendar.getAttribute("min"),
      maxAttribute: calendar.getAttribute("max"),
    };
  });
  expect(state.property).toBe(state.value);
  expect(state.valueAttribute).toBe(state.value);
  expect(state.minAttribute).toBeNull();
  expect(state.maxAttribute).toBeNull();
});

test("invalid date and month attributes are normalized before connection", async ({ page }) => {
  const state = await page.evaluate(() => {
    const calendar = document.createElement("date-calendar");
    calendar.setAttribute("value", "bogus");
    calendar.setAttribute("min", "not-a-date");
    calendar.setAttribute("max", "9999-99-99");
    calendar.setAttribute("display", "0000-01");
    document.body.append(calendar);
    return {
      value: calendar.value,
      valueAttribute: calendar.getAttribute("value"),
      minAttribute: calendar.getAttribute("min"),
      maxAttribute: calendar.getAttribute("max"),
      display: calendar.display,
      displayAttribute: calendar.getAttribute("display"),
    };
  });
  expect(state.value).toBe("");
  expect(state.valueAttribute).toBeNull();
  expect(state.minAttribute).toBeNull();
  expect(state.maxAttribute).toBeNull();
  expect(state.displayAttribute).toBe(state.display);
  expect(state.display).not.toBe("0000-01");
});

test("disconnecting during dateactivate prevents selection and commit events", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const calendar = document.createElement("date-calendar");
    calendar.selection = "single";
    calendar.value = "2026-09-09";
    calendar.display = "2026-09";
    document.body.append(calendar);
    const events = [];
    calendar.addEventListener("dateactivate", () => calendar.remove());
    for (const type of ["datechange", "change"]) {
      calendar.addEventListener(type, () => events.push(type));
    }
    const accepted = await calendar.activateDate("2026-09-10");
    return {
      accepted,
      connected: calendar.isConnected,
      value: calendar.value,
      valueAttribute: calendar.getAttribute("value"),
      events,
    };
  });
  expect(state).toEqual({
    accepted: false,
    connected: false,
    value: "2026-09-09",
    valueAttribute: "2026-09-09",
    events: [],
  });
});

test("a dateactivate listener that reconnects the calendar still ends the activation", async ({ page }) => {
  const state = await page.evaluate(() => {
    const calendar = document.createElement("date-calendar");
    calendar.selection = "single";
    calendar.value = "2026-09-09";
    calendar.display = "2026-09";
    document.body.append(calendar);
    const events = [];
    // Disconnect is teardown even when the element comes straight back: the
    // activation belonged to the old session.
    calendar.addEventListener("dateactivate", () => document.body.append(calendar), { once: true });
    for (const type of ["datechange", "change"]) {
      calendar.addEventListener(type, () => events.push(type));
    }
    const accepted = calendar.activateDate("2026-09-10");
    return { accepted, connected: calendar.isConnected, value: calendar.value, events };
  });
  expect(state).toEqual({ accepted: false, connected: true, value: "2026-09-09", events: [] });
});

test("a focus microtask cannot steal focus after reconnect", async ({ page }) => {
  const active = await page.evaluate(async () => {
    const calendar = document.createElement("date-calendar");
    calendar.display = "2026-09";
    const sentinel = document.createElement("button");
    sentinel.id = "calendar-focus-sentinel";
    document.body.append(calendar, sentinel);
    calendar.focusDate("2026-09-10");
    calendar.remove();
    document.body.append(calendar);
    sentinel.focus();
    await Promise.resolve();
    return document.activeElement?.id;
  });
  expect(active).toBe("calendar-focus-sentinel");
});

test("the agenda anchor renders a visual marker and moves on activation", async ({ page }) => {
  const anchorCell = page.locator('#mini .dp-day[data-date="2026-09-03"] .availability i.anchor');
  await expect(anchorCell).toHaveCount(1);
  await page.click('#mini .dp-day[data-date="2026-09-10"]');
  await expect(page.locator('#mini .dp-day[data-date="2026-09-10"] .availability i.anchor')).toHaveCount(1);
  await expect(anchorCell).toHaveCount(0);
});

test("month/year navigation changes display but not selection", async ({ page }) => {
  await page.selectOption("#inline .dp-month-select", "10");
  await expect(page.locator("#inline")).toHaveAttribute("display", "2026-10");
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-10");
});

test("Enter on prev/next keeps focus on the button across the re-render", async ({ page }) => {
  const prev = page.locator("#inline .dp-prev");
  await prev.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#inline")).toHaveAttribute("display", "2026-08");
  await expect(prev).toBeFocused();
  const next = page.locator("#inline .dp-next");
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#inline")).toHaveAttribute("display", "2026-09");
  await expect(next).toBeFocused();
});

test("arrow keys move focus; Enter activates and selects", async ({ page }) => {
  const selected = page.locator('#inline .dp-day[data-date="2026-09-10"]');
  await selected.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('#inline .dp-day[data-date="2026-09-11"]')).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-10");
  await page.keyboard.press("Enter");
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-11");
});

test("Home and End move focus to week boundaries without selecting", async ({ page }) => {
  const selected = page.locator('#inline .dp-day[data-date="2026-09-10"]');
  await selected.focus();

  await page.keyboard.press("Home");
  await expect(page.locator('#inline .dp-day[data-date="2026-09-07"]')).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-10");

  await page.keyboard.press("End");
  await expect(page.locator('#inline .dp-day[data-date="2026-09-13"]')).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-10");
});

test("PageUp/PageDown move focus across months and years without selecting", async ({ page }) => {
  const selected = page.locator('#inline .dp-day[data-date="2026-09-10"]');
  await selected.focus();

  await page.keyboard.press("PageUp");
  await expect(page.locator("#inline")).toHaveAttribute("display", "2026-08");
  await expect(page.locator('#inline .dp-day[data-date="2026-08-10"]')).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-10");

  await page.keyboard.press("PageDown");
  await expect(page.locator("#inline")).toHaveAttribute("display", "2026-09");
  await expect(page.locator('#inline .dp-day[data-date="2026-09-10"]')).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-10");

  await page.keyboard.press("Shift+PageUp");
  await expect(page.locator("#inline")).toHaveAttribute("display", "2025-09");
  await expect(page.locator('#inline .dp-day[data-date="2025-09-10"]')).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-10");

  await page.keyboard.press("Shift+PageDown");
  await expect(page.locator("#inline")).toHaveAttribute("display", "2026-09");
  await expect(page.locator('#inline .dp-day[data-date="2026-09-10"]')).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-10");
});

test("ArrowLeft across a month boundary keeps DOM focus on the new date with fixed-weeks", async ({
  page,
}) => {
  await page.evaluate(() => {
    const element = document.createElement("date-calendar");
    element.id = "edge";
    element.setAttribute("display", "2026-10");
    element.setAttribute("fixed-weeks", "");
    document.body.append(element);
  });
  await page.locator('#edge .dp-day[data-date="2026-10-01"]').focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#edge")).toHaveJSProperty("focusedDate", "2026-09-30");
  await expect(page.locator("#edge")).toHaveAttribute("display", "2026-09");
  await expect(page.locator('#edge .dp-day[data-date="2026-09-30"]')).toBeFocused();
});

test("month/year controls render at equal heights in a compact header", async ({ page }) => {
  await page.evaluate(() => {
    const element = document.createElement("date-calendar");
    element.id = "compact-header";
    element.setAttribute("display", "2026-09");
    element.style.setProperty("--dp-header-control-size", "1.875rem");
    document.body.append(element);
  });
  const heights = await page.evaluate(() => {
    const element = document.getElementById("compact-header");
    const height = (selector) => Math.round(element.querySelector(selector).getBoundingClientRect().height);
    return { month: height(".dp-month-select"), year: height(".dp-year-input"), prev: height(".dp-prev") };
  });
  expect(Math.abs(heights.month - heights.year)).toBeLessThanOrEqual(1);
  expect(Math.abs(heights.month - heights.prev)).toBeLessThanOrEqual(1);
});

test("adjacent days keep full hit targets around inset fills", async ({ page }) => {
  const selected = page.locator('#inline [data-date="2026-09-10"]');
  const next = page.locator('#inline [data-date="2026-09-17"]');
  await next.hover();
  for (const cell of [selected, next]) {
    await expect(cell).toHaveCSS("background-clip", "padding-box");
    await expect(cell).toHaveCSS("border-top-width", "2px");
  }
  const box = await selected.boundingBox();
  expect(box.height).toBe(44);
  expect((await next.boundingBox()).y).toBe(box.y + 44);
  await page.mouse.click(box.x + 22, box.y + 45);
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-17");
});

// border-spacing also separates the outer rows from the table edge: the last
// week sat one --dp-row-gap above the panel padding, so the bottom air read
// larger than the top, and the header gap was larger than its token.
test("the week rows add no row gap at the grid's outer edges", async ({ page }) => {
  await page.addStyleTag({ content: "#simple-picker date-calendar { --dp-row-gap: 6px; }" });
  await page.click("#simple-picker .dp-picker-button");
  await expect(page.locator("#simple-picker .dp-picker-panel")).toBeVisible();
  const air = await page.evaluate(() => {
    const panel = document.querySelector("#simple-picker .dp-picker-panel");
    const grid = panel.querySelector(".dp-grid");
    const header = grid.previousElementSibling;
    const rows = grid.querySelectorAll("tr");
    const style = getComputedStyle(panel);
    const panelBottom =
      panel.getBoundingClientRect().bottom -
      parseFloat(style.paddingBottom) -
      parseFloat(style.borderBottomWidth);
    return {
      top: Math.round(rows[0].getBoundingClientRect().top - header.getBoundingClientRect().bottom),
      headerGap: Math.round(parseFloat(getComputedStyle(header).marginBlockEnd)),
      bottom: Math.round(panelBottom - rows[rows.length - 1].getBoundingClientRect().bottom),
    };
  });
  expect(air.top).toBe(air.headerGap);
  expect(air.bottom).toBe(0);
});

test("month select truncates long names with an ellipsis instead of painting under the caret", async ({
  page,
}) => {
  await page.evaluate(() => {
    const element = document.createElement("date-calendar");
    element.id = "narrow-month";
    element.setAttribute("display", "2026-09");
    element.setAttribute("locale", "fr-BE");
    element.style.setProperty("--dp-year-inline-size", "4.25rem");
    element.style.setProperty("max-inline-size", "228px");
    document.body.append(element);
  });
  const select = page.locator("#narrow-month .dp-month-select");
  // WebKit forces overflow: visible on menulists, so the ellipsis cannot
  // engage there; the declaration is still locked everywhere.
  if (test.info().project.name !== "webkit") {
    await expect(select).toHaveCSS("overflow", /^(hidden|clip)$/);
  }
  await expect(select).toHaveCSS("text-overflow", "ellipsis");
});

test('month-format="short" abbreviates the month select but keeps the long heading', async ({ page }) => {
  const names = await page.evaluate(() => {
    const make = (format) => {
      const element = document.createElement("date-calendar");
      element.setAttribute("display", "2026-09");
      element.setAttribute("locale", "fr-BE");
      if (format) element.setAttribute("month-format", format);
      document.body.append(element);
      const result = {
        options: [...element.querySelectorAll(".dp-month-select option")].map((o) => o.textContent),
        heading: element.querySelector(".dp-calendar-heading").textContent,
        api: element.monthFormat,
      };
      element.remove();
      return result;
    };
    const september = (style) =>
      new Intl.DateTimeFormat("fr-BE", { calendar: "gregory", month: style, timeZone: "UTC" }).format(
        new Date(Date.UTC(2026, 8, 15)),
      );
    const dynamic = (() => {
      const element = document.createElement("date-calendar");
      element.setAttribute("display", "2026-09");
      element.setAttribute("locale", "fr-BE");
      document.body.append(element);
      const before = element.querySelector('.dp-month-select option[value="09"]').textContent;
      element.setAttribute("month-format", "short");
      const after = element.querySelector('.dp-month-select option[value="09"]').textContent;
      element.remove();
      return { before, after };
    })();
    return {
      long: make(),
      short: make("short"),
      bogus: make("banana"),
      dynamic,
      septemberLong: september("long"),
      septemberShort: september("short"),
    };
  });
  expect(names.long.api).toBe("long");
  expect(names.long.options[8]).toBe(names.septemberLong);
  expect(names.short.api).toBe("short");
  expect(names.short.options[8]).toBe(names.septemberShort);
  expect(names.short.options[8]).not.toBe(names.septemberLong);
  expect(names.short.heading).toContain(names.septemberLong);
  expect(names.bogus.api).toBe("long");
  expect(names.bogus.options[8]).toBe(names.septemberLong);
  expect(names.dynamic.before).toBe(names.septemberLong);
  expect(names.dynamic.after).toBe(names.septemberShort);
});

test("Space activates the focused day", async ({ page }) => {
  const selected = page.locator('#inline .dp-day[data-date="2026-09-10"]');
  await selected.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('#inline .dp-day[data-date="2026-09-11"]')).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-10");
  await page.keyboard.press("Space");
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-11");
});

test("a focused day draws an inner accent ring, inverted on accent-filled cells", async ({ page }) => {
  const accent = "rgb(37, 99, 235)";
  const foreground = "rgb(255, 255, 255)";
  const ring = (scope, date) =>
    page.evaluate(
      ({ scope, date }) => {
        const cell = [...document.querySelectorAll(`${scope} .dp-day`)].find((x) => x.dataset.date === date);
        cell.focus();
        const style = getComputedStyle(cell);
        return {
          color: style.outlineColor,
          width: style.outlineWidth,
          line: style.outlineStyle,
          offset: style.outlineOffset,
          shadow: style.boxShadow,
        };
      },
      { scope, date },
    );

  // Plain day: accent ring drawn inside the cell, nothing painted outside.
  const plain = await ring("#inline", "2026-09-14");
  expect(plain.line).toBe("solid");
  expect(plain.width).toBe("2px");
  expect(plain.offset).toBe("-2px");
  expect(plain.color).toBe(accent);
  expect(plain.shadow).toBe("none");

  // Selected day: the ring inverts so it stays readable on the accent fill.
  const selected = await ring("#inline", "2026-09-10");
  expect(selected.offset).toBe("-5px");
  expect(selected.color).toBe(foreground);

  await page.evaluate(() => {
    document.querySelector("#stay-calendar").highlightedRange = { start: "2026-09-10", end: "2026-09-15" };
  });
  // Interior of a band: accent ring, the band silhouette stays untouched.
  const inRange = await ring("#stay-calendar", "2026-09-12");
  expect(inRange.color).toBe(accent);
  expect(inRange.offset).toBe("-2px");
  const endpoint = await ring("#stay-calendar", "2026-09-10");
  expect(endpoint.color).toBe(foreground);
});

test("a focused day keeps a visible ring in forced colors", async ({ page, browserName }) => {
  test.skip(
    browserName !== "chromium",
    "forced-colors visual assertions follow the Chromium capture pipeline",
  );
  await page.emulateMedia({ forcedColors: "active", colorScheme: "light" });
  const ring = await page.evaluate(() => {
    const cell = [...document.querySelectorAll("#constrained .dp-day")].find(
      (x) => x.dataset.date === "2026-09-05",
    );
    cell.focus();
    const style = getComputedStyle(cell);
    return {
      width: style.outlineWidth,
      line: style.outlineStyle,
      color: style.outlineColor,
      offset: style.outlineOffset,
    };
  });
  // A disabled day is still keyboard-discoverable, so the ring must survive.
  // The browser is free to remap the accent to whatever system color it wants.
  expect(ring.line).toBe("solid");
  expect(ring.width).toBe("2px");
  expect(ring.offset).toBe("-2px");
  expect(ring.color).not.toBe("rgba(0, 0, 0, 0)");
});

test("collapsing the mini calendar follows the keyboard target without moving the agenda", async ({
  page,
}) => {
  const mini = page.locator("#mini");
  const toggle = page.locator("#mini-toggle");
  await expect(toggle).toHaveAccessibleName("Show only the focused week");
  const rows = mini.locator("tbody tr:visible");
  await mini.evaluate((calendar) => calendar.focusDate("2026-09-30"));
  await expect(rows).toHaveCount(6);
  await toggle.press("Space");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toHaveAccessibleName("Show the full month");
  await expect(rows).toHaveCount(1);
  await expect(mini.locator('[data-date="2026-09-30"]')).toBeInViewport({ ratio: 0.99 });
  await mini.locator('[data-date="2026-09-30"]').press("ArrowRight");
  await expect(mini.locator('[data-date="2026-10-01"]')).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const next = mini.locator('[data-date="2026-10-08"]');
  await expect(next).toBeFocused();
  await expect(rows).toHaveCount(1);
  await expect(next).toBeInViewport({ ratio: 0.99 });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(rows).toHaveCount(6);
  await expect(next).toHaveAttribute("tabindex", "0");
  await expect(mini).toHaveJSProperty("display", "2026-10");
  await expect(mini).toHaveJSProperty("value", "");
  await expect(page.locator("#agenda")).toHaveAttribute("date", "2026-09-03");
  await next.click();
  await expect(page.locator("#agenda")).toHaveAttribute("date", "2026-10-08");
});

test("the collapsed mini follows external agenda navigation without taking focus", async ({ page }) => {
  const mini = page.locator("#mini");
  const toggle = page.locator("#mini-toggle");
  await toggle.press("Space");
  await expect(mini.locator("tbody tr:visible")).toHaveCount(1);
  for (const date of ["2026-09-24", "2026-10-21"]) {
    await page.locator("#agenda").evaluate((agenda, date) => agenda.gotoDate(date), date);
    await expect(mini).toHaveJSProperty("focusedDate", date);
    await expect(mini.locator(`[data-date="${date}"] .anchor`)).toBeInViewport();
    await expect(toggle).toBeFocused();
    await expect(mini).toHaveJSProperty("value", "");
  }
  const day = mini.locator('[data-date="2026-10-21"]');
  await day.focus();
  await page.locator("#agenda").evaluate((agenda) => agenda.gotoDate("2026-10-07"));
  await expect(page.locator("#agenda")).toHaveAttribute("date", "2026-10-07");
  await expect(mini).toHaveJSProperty("focusedDate", "2026-10-21");
  await expect(day).toBeFocused();
});

test("reduced motion collapses the mini calendar immediately", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const mini = page.locator("#mini");
  await mini.evaluate((calendar) => calendar.focusDate("2026-10-04", { moveFocus: false }));
  await page.locator("#mini-toggle").click();
  await expect(mini.locator("tbody tr:visible")).toHaveCount(1);
  expect(await mini.evaluate((calendar) => calendar.getAnimations({ subtree: true }).length)).toBe(0);
});

test("selection=none navigates a real calendar-view without acquiring a value", async ({ page }) => {
  await page.click('#mini .dp-day[data-date="2026-09-10"]');
  await expect(page.locator("#agenda")).toHaveAttribute("date", "2026-09-10");
  await expect(page.locator("#mini")).not.toHaveAttribute("value", /.+/);
});

test("outside-month days remain activatable in the mini calendar", async ({ page }) => {
  const outside = page.locator('#mini .dp-day[data-date="2026-08-31"]');
  await expect(outside).toHaveAttribute("data-outside-month", "true");
  await outside.click();
  await expect(page.locator("#agenda")).toHaveAttribute("date", "2026-08-31");
});

test("highlightedRange paints start, in-range and end cells without touching state", async ({ page }) => {
  await page.evaluate(() => {
    const calendar = document.getElementById("stay-calendar");
    calendar.highlightedRange = { start: "2026-09-10", end: "2026-09-15" };
  });
  await expect(page.locator('#stay-calendar .dp-day[data-date="2026-09-10"]')).toHaveAttribute(
    "data-range-start",
    "true",
  );
  await expect(page.locator('#stay-calendar .dp-day[data-date="2026-09-12"]')).toHaveAttribute(
    "data-in-range",
    "true",
  );
  await expect(page.locator('#stay-calendar .dp-day[data-date="2026-09-15"]')).toHaveAttribute(
    "data-range-end",
    "true",
  );
  await expect(page.locator('#stay-calendar .dp-day[data-date="2026-09-16"]')).not.toHaveAttribute(
    "data-range-end",
    /.+/,
  );
  // Label text comes from the element dictionary, not from the demo language:
  // `locale` drives Intl formatting, `messages` owns the control labels.
  const rangeInRange = await page.evaluate(
    () => document.getElementById("stay-calendar").messages.rangeInRange,
  );
  await expect
    .poll(() => page.locator('#stay-calendar .dp-day[data-date="2026-09-13"]').getAttribute("aria-label"))
    .toContain(rangeInRange);
  await expect(page.locator("#stay-calendar")).not.toHaveAttribute("value", /.+/);
  await expect(page.locator("#stay-calendar")).not.toHaveAttribute("selection", "single");
});

test("highlightedRange accepts a start-only range and rejects inversions", async ({ page }) => {
  await page.evaluate(() => {
    const calendar = document.getElementById("stay-calendar");
    calendar.highlightedRange = { start: "2026-09-10", end: "" };
  });
  await expect(page.locator('#stay-calendar .dp-day[data-date="2026-09-10"]')).toHaveAttribute(
    "data-range-start",
    "true",
  );
  await expect(page.locator('#stay-calendar .dp-day[data-date="2026-09-11"]')).not.toHaveAttribute(
    "data-in-range",
    /.+/,
  );
  const rejected = await page.evaluate(() => {
    const calendar = document.getElementById("stay-calendar");
    try {
      calendar.highlightedRange = { start: "2026-09-20", end: "2026-09-15" };
      return false;
    } catch (error) {
      return error instanceof TypeError;
    }
  });
  expect(rejected).toBe(true);
});

test("a single-day highlightedRange renders both endpoints with a dedicated label", async ({ page }) => {
  await page.evaluate(() => {
    const calendar = document.getElementById("stay-calendar");
    calendar.highlightedRange = { start: "2026-09-10", end: "2026-09-10" };
  });
  await expect(page.locator('#stay-calendar .dp-day[data-date="2026-09-10"]')).toHaveAttribute(
    "data-range-start",
    "true",
  );
  await expect(page.locator('#stay-calendar .dp-day[data-date="2026-09-10"]')).toHaveAttribute(
    "data-range-end",
    "true",
  );
  const rangeSingle = await page.evaluate(
    () => document.getElementById("stay-calendar").messages.rangeSingle,
  );
  await expect
    .poll(() => page.locator('#stay-calendar .dp-day[data-date="2026-09-10"]').getAttribute("aria-label"))
    .toContain(rangeSingle);
});

test("forced colors keep a highlighted range band visually distinct", async ({ page, browserName }) => {
  test.skip(
    browserName !== "chromium",
    "forced-colors visual assertions follow the Chromium capture pipeline",
  );
  await page.emulateMedia({ forcedColors: "active", colorScheme: "light" });
  await page.evaluate(() => {
    const calendar = document.getElementById("stay-calendar");
    calendar.highlightedRange = { start: "2026-09-10", end: "2026-09-15" };
  });

  const styles = await page.evaluate(() => {
    const read = (selector) => {
      const element = document.querySelector(selector);
      if (!(element instanceof HTMLElement)) return null;
      const style = getComputedStyle(element);
      return {
        borderColor: style.borderTopColor,
        borderWidth: style.borderTopWidth,
        borderStyle: style.borderTopStyle,
      };
    };
    const readAfter = (selector) => {
      const element = document.querySelector(selector);
      if (!(element instanceof HTMLElement)) return null;
      const after = getComputedStyle(element, "::after");
      return {
        content: after.content,
        backgroundColor: after.backgroundColor,
        height: after.blockSize || after.height,
      };
    };
    return {
      start: read('#stay-calendar .dp-day[data-date="2026-09-10"]'),
      end: read('#stay-calendar .dp-day[data-date="2026-09-15"]'),
      middle: readAfter('#stay-calendar .dp-day[data-date="2026-09-12"]'),
    };
  });

  expect(styles.start).not.toBeNull();
  expect(styles.end).not.toBeNull();
  expect(styles.middle).not.toBeNull();
  expect(styles.start.borderWidth).toBe("2px");
  expect(styles.end.borderWidth).toBe("2px");
  expect(styles.start.borderColor).toBe(styles.end.borderColor);
  expect(styles.start.borderColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(styles.start.borderStyle).toBe("solid");
  expect(styles.middle.content).toBe('""');
  expect(styles.middle.height).toBe("1px");
  expect(styles.middle.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
});

test("constrained forced-colors endpoints inside a range keep readable contrast", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "forced-colors visual assertions follow the Chromium capture pipeline",
  );
  await page.emulateMedia({ forcedColors: "active", colorScheme: "light" });
  await page.evaluate(() => {
    const calendar = document.getElementById("stay-calendar");
    calendar.highlightedRange = { start: "2026-09-10", end: "2026-09-10" };
  });
  const endpoint = await page.evaluate(() => {
    const element = document.querySelector('#stay-calendar .dp-day[data-date="2026-09-10"]');
    if (!(element instanceof HTMLElement)) return null;
    const style = getComputedStyle(element);
    return { borderWidth: style.borderTopWidth, borderStyle: style.borderTopStyle };
  });
  expect(endpoint).not.toBeNull();
  expect(endpoint.borderWidth).toBe("2px");
  expect(endpoint.borderStyle).toBe("solid");
});

test("inline range demo paints the band across two activations", async ({ page }) => {
  await page.click('#stay-calendar .dp-day[data-date="2026-09-10"]');
  await expect(page.locator('#stay-calendar .dp-day[data-date="2026-09-10"]')).toHaveAttribute(
    "data-range-start",
    "true",
  );
  await page.click('#stay-calendar .dp-day[data-date="2026-09-15"]');
  await expect(page.locator('#stay-calendar .dp-day[data-date="2026-09-12"]')).toHaveAttribute(
    "data-in-range",
    "true",
  );
  await expect(page.locator("#stay-state")).toContainText("2026-09-10 → 2026-09-15");
});

test("range endpoints keep their contrasting background on hover", async ({ page }) => {
  await page.evaluate(() => {
    document.querySelector("#stay-calendar").highlightedRange = {
      start: "2026-09-10",
      end: "2026-09-15",
    };
  });
  for (const date of ["2026-09-10", "2026-09-15"]) {
    await page.mouse.move(0, 0);
    const cell = page.locator(`#stay-calendar .dp-day[data-date="${date}"]`);
    const background = await cell.evaluate((element) => getComputedStyle(element).backgroundColor);
    const foreground = await cell.evaluate((element) => getComputedStyle(element).color);
    await cell.hover();
    await expect(cell).toHaveCSS("background-color", background);
    await expect(cell).toHaveCSS("color", foreground);
  }
});

test("constraints disable prev/next and dim them visually", async ({ page }) => {
  const prev = page.locator("#constrained .dp-prev");
  const next = page.locator("#constrained .dp-next");
  await expect(prev).toBeDisabled();
  await expect(next).toBeDisabled();
  await expect(prev).toHaveCSS("opacity", "0.45");
  await expect(next).toHaveCSS("opacity", "0.45");
  await expect(page.locator("#inline .dp-prev")).toHaveCSS("opacity", "1");
});

test("a month button reaching its bound keeps focus and becomes inert", async ({ page }) => {
  const calendar = page.locator("#constrained");
  const next = page.locator("#constrained .dp-next");
  await calendar.evaluate((element) => {
    element.max = "2026-10-31";
    element.focusedDate = "2026-09-10";
  });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(calendar).toHaveAttribute("display", "2026-10");
  // The button that reached the bound keeps keyboard focus: it is announced
  // as unavailable instead of being removed from the focus order.
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute("aria-disabled", "true");
  expect(await next.evaluate((button) => /** @type {HTMLButtonElement} */ (button).disabled)).toBe(false);
  const focusedDate = await calendar.evaluate((element) => element.focusedDate);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await expect(next).toBeFocused();
  // Playwright treats aria-disabled as not actionable; a real pointer click
  // on the inert button is exactly what is under test. Focus is not asserted
  // after it: WebKit never focuses a clicked button, enabled or not.
  await next.click({ force: true });
  await expect(calendar).toHaveAttribute("display", "2026-10");
  // An inert bound moves nothing, not even the keyboard target.
  expect(await calendar.evaluate((element) => element.focusedDate)).toBe(focusedDate);
  await expect(next).toHaveCSS("opacity", "0.45");
  await expect(next).toHaveCSS("cursor", "not-allowed");
});

test("forced colors grey out an unavailable default-skin month button", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "forced-colors assertions follow the Chromium capture pipeline");
  await page.emulateMedia({ forcedColors: "active" });
  const calendar = page.locator("#constrained");
  await calendar.evaluate((element) => {
    element.min = "2026-08-01";
    element.max = "2026-09-30";
    element.display = "2026-09";
  });
  const prev = page.locator("#constrained .dp-prev");
  const next = page.locator("#constrained .dp-next");
  await expect(next).toHaveAttribute("aria-disabled", "true");
  await expect(prev).not.toHaveAttribute("aria-disabled", /.*/);
  const enabled = await prev.evaluate((element) => getComputedStyle(element).color);
  const grey = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "GrayText";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  expect(enabled).not.toBe(grey);
  await expect(next).toHaveCSS("color", grey);
});

test("weekends can be disabled without disappearing from keyboard navigation", async ({ page }) => {
  const saturday = page.locator('#constrained .dp-day[data-date="2026-09-05"]');
  await expect(saturday).toHaveAttribute("aria-disabled", "true");
  await saturday.focus();
  await expect(saturday).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#constrained")).not.toHaveAttribute("value", "2026-09-05");
  await expect(page.locator('#constrained .dp-day[data-date="2026-09-12"]')).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

test("enabled:true lifts only isDateDisabled, never min/max or resolved disabled", async ({ page }) => {
  const result = await page.evaluate(() => {
    const make = () => {
      const element = document.createElement("date-calendar");
      element.setAttribute("display", "2026-09");
      document.body.append(element);
      return element;
    };
    const check = (setup) => {
      const element = make();
      setup(element);
      const disabled = element.getDateState("2026-09-12").disabled;
      element.remove();
      return disabled;
    };
    return {
      minWins: check((el) => {
        el.setAttribute("min", "2026-09-13");
        el.dateState = () => ({ enabled: true });
      }),
      resolvedDisabledWins: check((el) => {
        el.dateState = () => ({ disabled: true, enabled: true });
      }),
      liftsPredicate: check((el) => {
        el.isDateDisabled = () => true;
        el.dateState = () => ({ enabled: true });
      }),
      sourceReplaced: check((el) => {
        el.dateState = (_date, source) => ({ ...source, disabled: false });
        // Simulate a merged source state carrying disabled:true.
        const original = el.dateState;
        el.dateState = (date, source) => original(date, { ...source, disabled: true });
      }),
    };
  });
  expect(result.minWins).toBe(true);
  expect(result.resolvedDisabledWins).toBe(true);
  expect(result.liftsPredicate).toBe(false);
  expect(result.sourceReplaced).toBe(false);
});

test("forced colors keep selected, today and disabled days visually distinct", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "forced-colors visual assertions follow the Chromium capture pipeline",
  );
  await page.emulateMedia({ forcedColors: "active", colorScheme: "light" });
  // A calendar pinned to the real current month keeps the today assertions
  // independent of the wall clock and of the demo's fixed month.
  await page.evaluate(() => {
    const pad = (value) => String(value).padStart(2, "0");
    const now = new Date();
    const iso = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    const element = document.createElement("date-calendar");
    element.id = "hc-calendar";
    element.setAttribute("display", iso(now).slice(0, 7));
    element.setAttribute("value", iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)));
    document.body.append(element);
  });

  const styles = await page.evaluate(() => {
    const read = (element) => {
      if (!(element instanceof HTMLElement)) return null;
      const style = getComputedStyle(element);
      return {
        backgroundColor: style.backgroundColor,
        color: style.color,
        borderColor: style.borderTopColor,
        borderWidth: style.borderTopWidth,
        opacity: style.opacity,
      };
    };
    const calendar = document.getElementById("hc-calendar");
    return {
      selected: read(calendar.querySelector('[data-selected="true"]')),
      today: read(calendar.querySelector('[data-today="true"]')),
      disabled: read(document.querySelector('#constrained .dp-day[data-date="2026-09-05"]')),
    };
  });

  expect(styles.selected).not.toBeNull();
  expect(styles.today).not.toBeNull();
  expect(styles.disabled).not.toBeNull();
  expect(styles.selected.borderWidth).toBe("2px");
  expect(styles.selected.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(styles.selected.borderColor).not.toBe(styles.today.borderColor);
  expect(styles.selected.borderWidth).not.toBe(styles.today.borderWidth);
  expect(styles.today.borderWidth).toBe("1px");
  expect(styles.today.borderColor).not.toBe("rgba(0, 0, 0, 0)");
  // No GrayText override: disabled keeps the day color and is carried by the
  // native dimming instead of a color swap.
  expect(Number(styles.disabled.opacity)).toBeLessThan(Number(styles.today.opacity));
  expect(styles.disabled.color).toBe(styles.today.color);
});

test("datefocus observes the roving focus without activating anything", async ({ page }) => {
  await page.evaluate(() => {
    window.__focus = [];
    window.__other = [];
    const calendar = document.getElementById("inline");
    calendar.addEventListener("datefocus", (event) => window.__focus.push(event.detail.date));
    for (const name of ["dateactivate", "datechange"]) {
      calendar.addEventListener(name, () => window.__other.push(name));
    }
  });
  const roving = page.locator('#inline .dp-day[tabindex="0"]');
  const origin = await roving.getAttribute("data-date");
  await roving.focus();
  await page.evaluate(() => {
    window.__focus = [];
  });

  await page.keyboard.press("ArrowRight");
  // One round-trip per step: the focused date and the events it reported are
  // two halves of the same assertion.
  const right = await page.evaluate(() => ({
    focusedDate: document.getElementById("inline").focusedDate,
    focus: window.__focus,
    other: window.__other,
  }));
  expect(right.focusedDate).not.toBe(origin);
  await expect(page.locator(`#inline .dp-day[data-date="${right.focusedDate}"]`)).toBeFocused();
  // One cell moved, one datefocus: the temporary navigation arithmetic in the
  // key handler never announces an intermediate date.
  expect(right.focus).toEqual([right.focusedDate]);
  expect(right.other).toEqual([]);

  await page.keyboard.press("ArrowDown");
  const down = await page.evaluate(() => ({
    focusedDate: document.getElementById("inline").focusedDate,
    focus: window.__focus,
    other: window.__other,
  }));
  expect(down.focus).toEqual([right.focusedDate, down.focusedDate]);
  // Navigation observes; it never selects.
  expect(down.other).toEqual([]);
  await expect(page.locator("#inline")).toHaveAttribute("value", "2026-09-10");

  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => window.__other)).toEqual(["dateactivate", "datechange"]);
  await expect(page.locator("#inline")).toHaveAttribute("value", down.focusedDate);
});

test("datefocus follows real focus only, not the focusedDate setter", async ({ page }) => {
  const events = await page.evaluate(async () => {
    /** @type {string[]} */
    const seen = [];
    const calendar = document.getElementById("inline");
    calendar.addEventListener("datefocus", (event) => seen.push(event.detail.date));
    calendar.focusedDate = "2026-09-20";
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { seen, focusedDate: calendar.focusedDate };
  });
  expect(events.seen).toEqual([]);
  expect(events.focusedDate).toBe("2026-09-20");
});

test("a disabled day still reports datefocus so navigation stays discoverable", async ({ page }) => {
  await page.evaluate(() => {
    window.__focus = [];
    const calendar = document.getElementById("constrained");
    calendar.addEventListener("datefocus", (event) =>
      window.__focus.push(`${event.detail.date}:${event.detail.state.disabled}`),
    );
  });
  await page.locator('#constrained .dp-day[data-date="2026-09-05"]').focus();
  expect(await page.evaluate(() => window.__focus)).toEqual(["2026-09-05:true"]);
});

test("a live preview rewrites day labels even when the band is unchanged", async ({ page }) => {
  // A proposal must not be announced as a committed range start/end; entering
  // and leaving the preview mode must repaint labels even when the bounds are
  // identical, otherwise the previous suffix sticks.
  const labels = await page.evaluate(() => {
    const calendar = document.createElement("date-calendar");
    calendar.setAttribute("display", "2026-09");
    document.body.append(calendar);
    const cell = calendar.querySelector('[data-date="2026-09-10"]');
    const read = () => cell.getAttribute("aria-label");
    calendar.highlightedRange = { start: "2026-09-10", end: "" };
    const committed = read();
    calendar.setAttribute("data-range-preview", "true");
    calendar.highlightedRange = { start: "2026-09-10", end: "" };
    const preview = read();
    calendar.removeAttribute("data-range-preview");
    calendar.highlightedRange = { start: "2026-09-10", end: "" };
    const cleared = read();
    calendar.remove();
    return { committed, preview, cleared };
  });
  expect(labels.committed).toContain("Range start");
  expect(labels.preview).not.toContain("Range start");
  expect(labels.cleared).toContain("Range start");
});

test("cells live as long as their month; the header lives as long as the calendar", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const calendar = document.createElement("date-calendar");
    calendar.display = "2026-09";
    document.body.append(calendar);
    const cell = () => calendar.querySelector('[data-date="2026-09-10"]');
    const first = cell();
    const header = [...calendar.querySelectorAll(".dp-calendar-header > *")];
    calendar.value = "2026-09-10";
    calendar.focusedDate = "2026-09-12";
    calendar.highlightedRange = { start: "2026-09-10", end: "2026-09-12" };
    calendar.render(false);
    const sameMonth = cell() === first;
    const roving = [...calendar.querySelectorAll('.dp-day[tabindex="0"]')].map((day) => day.dataset.date);
    calendar.nextMonth();
    calendar.previousMonth();
    return {
      sameMonth,
      roving,
      selected: first.getAttribute("aria-selected"),
      newMonth: cell() !== first,
      header: [...calendar.querySelectorAll(".dp-calendar-header > *")].every(
        (node, i) => node === header[i],
      ),
    };
  });
  // Value, focus, band and re-render patch the same cells; another month
  // gets new cells, so a keyboard move there focuses a new node.
  expect(result).toEqual({
    sameMonth: true,
    roving: ["2026-09-12"],
    selected: "true",
    newMonth: true,
    header: true,
  });
});

test("range previews reuse rendered state while explicit renders and activation read fresh state", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const calendar = document.createElement("date-calendar");
    calendar.display = "2026-09";
    calendar.fixedWeeks = true;
    document.body.append(calendar);
    let calls = 0;
    let unavailable = false;
    calendar.dateState = () => {
      calls++;
      return { disabled: unavailable, description: unavailable ? "Updated" : "Original" };
    };
    calendar.renderDay = (_date, state) => state.description;
    const cell = calendar.querySelector('[data-date="2026-09-10"]');
    calls = 0;
    calendar.highlightedRange = { start: "2026-09-10", end: "2026-09-15" };
    calendar.setAttribute("data-range-preview", "");
    calendar.highlightedRange = { start: "2026-09-10", end: "2026-09-15" };
    const observer = new MutationObserver(() => {});
    observer.observe(calendar, { subtree: true, attributes: true, attributeFilter: ["aria-label"] });
    unavailable = true;
    calendar.highlightedRange = { start: "2026-09-10", end: "2026-09-16" };
    const preview = {
      calls,
      labelWrites: observer.takeRecords().length,
      sameCell: cell === calendar.querySelector('[data-date="2026-09-10"]'),
      label: cell.getAttribute("aria-label"),
    };
    observer.disconnect();
    let activated = false;
    calendar.addEventListener("dateactivate", () => {
      activated = true;
    });
    await calendar.activateDate("2026-09-10");
    calls = 0;
    calendar.render(false);
    const refreshed = calendar.querySelector('[data-date="2026-09-10"]');
    const renderCalls = calls;
    calendar.removeAttribute("data-range-preview");
    calendar.highlightedRange = { start: "2026-09-10", end: "2026-09-16" };
    return {
      preview,
      activated,
      renderCalls,
      refreshedLabel: refreshed.getAttribute("aria-label"),
      extra: refreshed.querySelector(".dp-day-extra").textContent,
      disabled: refreshed.getAttribute("aria-disabled"),
    };
  });
  expect(result.preview.calls).toBe(0);
  expect(result.preview.labelWrites).toBe(0);
  expect(result.preview.sameCell).toBe(true);
  expect(result.preview.label).toContain("Original");
  expect(result.preview.label).not.toContain("Range start");
  expect(result.activated).toBe(false);
  expect(result.renderCalls).toBe(42);
  expect(result.refreshedLabel).toContain("Updated");
  expect(result.refreshedLabel).toContain("Range start");
  expect(result.extra).toBe("Updated");
  expect(result.disabled).toBe("true");
});

test("source reloads replace the state snapshot used by range labels", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const calendar = document.createElement("date-calendar");
    calendar.display = "2026-09";
    let description = "First source";
    calendar.source = async () => ({ dates: { "2026-09-10": { description } } });
    document.body.append(calendar);
    await calendar.refreshSource();
    const read = () => calendar.querySelector('[data-date="2026-09-10"]').getAttribute("aria-label");
    const first = read();
    description = "Second source";
    await calendar.refreshSource();
    calendar.highlightedRange = { start: "2026-09-10", end: "2026-09-15" };
    return { first, second: read() };
  });
  expect(result.first).toContain("First source");
  expect(result.second).toContain("Second source");
  expect(result.second).not.toContain("First source");
  expect(result.second).toContain("Range start");
});

test("fixed weeks at December 9999 keep full valid rows without padding past the boundary", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const result = await page.evaluate(() => {
    const calendar = document.createElement("date-calendar");
    calendar.firstDay = 6;
    calendar.fixedWeeks = true;
    calendar.display = "9999-12";
    calendar.value = "9999-12-10";
    document.body.append(calendar);
    const dates = [...calendar.querySelectorAll(".dp-day")].map((cell) => cell.dataset.date);
    calendar.nextMonth();
    return {
      dates,
      rows: calendar.querySelectorAll("tbody tr").length,
      roving: calendar.querySelectorAll('.dp-day[tabindex="0"]').length,
      value: calendar.value,
      display: calendar.display,
    };
  });
  expect(errors).toEqual([]);
  expect(result.rows).toBe(5);
  expect(result.dates).toHaveLength(35);
  expect(result.dates.at(-1)).toBe("9999-12-31");
  expect(result.roving).toBe(1);
  expect(result.value).toBe("9999-12-10");
  expect(result.display).toBe("9999-12");
});

test("Next is unavailable when the next month cannot be rendered", async ({ page }) => {
  const result = await page.evaluate(() => {
    const calendar = document.createElement("date-calendar");
    calendar.firstDay = 1;
    calendar.display = "9999-10";
    document.body.append(calendar);
    const next = calendar.querySelector(".dp-next");
    const october = next.getAttribute("aria-disabled");
    calendar.nextMonth();
    const display = calendar.display;
    // A Monday-first December 9999 would need days past 9999-12-31: the
    // display clamps it back to November, so Next cannot move from there.
    const november = calendar.querySelector(".dp-next").getAttribute("aria-disabled");
    calendar.nextMonth();
    return { october, display, november, after: calendar.display };
  });
  expect(result).toEqual({ october: null, display: "9999-11", november: "true", after: "9999-11" });
});

test("the year input accepts 9999 and clamps an unrenderable December", async ({ page }) => {
  const year = page.locator("#inline .dp-year-input");
  await expect(year).toHaveAttribute("min", "1");
  await expect(year).toHaveAttribute("max", "9999");
  await page.selectOption("#inline .dp-month-select", "03");
  await page.fill("#inline .dp-year-input", "9999");
  await year.blur();
  await expect(page.locator("#inline")).toHaveAttribute("display", "9999-03");
  const display = await page.evaluate(() => {
    const calendar = document.createElement("date-calendar");
    calendar.display = "9999-12";
    document.body.append(calendar);
    const input = /** @type {HTMLInputElement} */ (calendar.querySelector(".dp-year-input"));
    input.value = "9999";
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return calendar.display;
  });
  expect(display).toBe("9999-11");
});

test("focusing a date at the calendar edge keeps it inside the rendered grid", async ({ page }) => {
  const result = await page.evaluate(() => {
    const calendar = document.createElement("date-calendar");
    calendar.setAttribute("display", "2026-09");
    document.body.append(calendar);
    // Sunday-first, January 0001: the month itself is outside the renderable
    // window, so both the display and the focused cell must be pulled in.
    calendar.firstDay = 0;
    calendar.display = "0001-01";
    const clampedDisplay = calendar.display;
    calendar.focusedDate = "0001-01-01";
    const focused = calendar.focusedDate;
    const roving = calendar.querySelectorAll('.dp-day[tabindex="0"]').length;
    const focusedInGrid = Boolean(calendar.querySelector(`.dp-day[data-date="${focused}"]`));

    // previousMonth() past the first canonical month must not throw.
    calendar.firstDay = 1;
    calendar.display = "0001-01";
    let previous = "threw";
    try {
      previous = calendar.previousMonth();
    } catch (error) {
      previous = `threw: ${error.message}`;
    }
    calendar.remove();
    return { clampedDisplay, focused, roving, focusedInGrid, previous };
  });
  expect(result.focused).toBe("0001-02-01");
  expect(result.roving).toBe(1);
  expect(result.focusedInGrid).toBe(true);
  expect(result.previous).toBe("0001-01");
});

test("clicking a day moves the single roving tab stop before arrow navigation", async ({ page }) => {
  await page.click('#inline .dp-day[data-date="2026-09-17"]');
  await expect(page.locator('#inline .dp-day[tabindex="0"]')).toHaveCount(1);
  await expect(page.locator('#inline .dp-day[data-date="2026-09-17"]')).toHaveAttribute("tabindex", "0");
  await page.locator('#inline .dp-day[data-date="2026-09-17"]').focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('#inline .dp-day[data-date="2026-09-18"]')).toBeFocused();
  await expect(page.locator('#inline .dp-day[tabindex="0"]')).toHaveCount(1);
});

test("clicking an outside-month day keeps display, heading, selection and roving tab coherent", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const calendar = document.createElement("date-calendar");
    calendar.locale = "en-US";
    calendar.display = "2026-09";
    document.body.append(calendar);
    const cell = calendar.querySelector('.dp-day[data-date="2026-08-31"]');
    cell?.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const state = {
      display: calendar.display,
      displayAttr: calendar.getAttribute("display"),
      heading: calendar.querySelector(".dp-calendar-heading")?.textContent?.trim(),
      value: calendar.value,
      focused: calendar.focusedDate,
      roving: calendar.querySelector('.dp-day[tabindex="0"]')?.getAttribute("data-date"),
      selected: calendar.querySelector(".dp-day[data-selected]")?.getAttribute("data-date"),
      firstCell: calendar.querySelector(".dp-day")?.getAttribute("data-date"),
    };
    calendar.remove();
    return state;
  });
  expect(result.display).toBe("2026-08");
  expect(result.displayAttr).toBe("2026-08");
  expect(result.heading).toContain("August 2026");
  expect(result.firstCell).not.toBe("2026-08-31");
  expect(result.value).toBe("2026-08-31");
  expect(result.focused).toBe("2026-08-31");
  expect(result.roving).toBe("2026-08-31");
  expect(result.selected).toBe("2026-08-31");
});

test("cancelling dateactivate after an outside-month click still renders the navigation", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const calendar = document.createElement("date-calendar");
    calendar.locale = "en-US";
    calendar.display = "2026-09";
    calendar.value = "2026-09-10";
    calendar.addEventListener("dateactivate", (event) => event.preventDefault());
    document.body.append(calendar);
    calendar.querySelector('.dp-day[data-date="2026-08-31"]')?.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const state = {
      display: calendar.display,
      heading: calendar.querySelector(".dp-calendar-heading")?.textContent?.trim(),
      value: calendar.value,
      roving: calendar.querySelector('.dp-day[tabindex="0"]')?.getAttribute("data-date"),
    };
    calendar.remove();
    return state;
  });
  expect(result.display).toBe("2026-08");
  expect(result.heading).toContain("August 2026");
  expect(result.value).toBe("2026-09-10");
  expect(result.roving).toBe("2026-08-31");
});

test("arrow keys at the canonical edges are consumed without throwing", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const result = await page.evaluate(() => {
    const probe = (display, focused, key, firstDay) => {
      const calendar = document.createElement("date-calendar");
      calendar.firstDay = firstDay;
      calendar.display = display;
      document.body.append(calendar);
      calendar.focusedDate = focused;
      const cell = calendar.querySelector(`.dp-day[data-date="${calendar.focusedDate}"]`);
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      cell?.dispatchEvent(event);
      const state = { prevented: event.defaultPrevented, focused: calendar.focusedDate };
      calendar.remove();
      return state;
    };
    return {
      left: probe("0001-01", "0001-01-01", "ArrowLeft", 1),
      right: probe("9999-12", "9999-12-31", "ArrowRight", 6),
      pageDown: probe("9999-12", "9999-12-31", "PageDown", 6),
    };
  });
  expect(errors).toEqual([]);
  expect(result.left.prevented).toBe(true);
  expect(result.left.focused).toBe("0001-01-01");
  expect(result.right.prevented).toBe(true);
  expect(result.right.focused).toBe("9999-12-31");
  expect(result.pageDown.prevented).toBe(true);
});

test("a clamped display set by attribute is reflected back to the attribute", async ({ page }) => {
  const result = await page.evaluate(() => {
    const calendar = document.createElement("date-calendar");
    calendar.firstDay = 0;
    document.body.append(calendar);
    calendar.setAttribute("display", "0001-01");
    const state = { property: calendar.display, attribute: calendar.getAttribute("display") };
    calendar.remove();
    return state;
  });
  expect(result.property).toBe("0001-02");
  expect(result.attribute).toBe("0001-02");
});

test("a resolved garbage source payload fails closed like a failed load", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const calendar = document.createElement("date-calendar");
    calendar.display = "2026-09";
    let errors = 0;
    calendar.addEventListener("dateloaderror", () => errors++);
    calendar.source = async () => "backend error page";
    document.body.append(calendar);
    const confirmed = await calendar.ensureDate("2026-09-12");
    const state = { confirmed, errors };
    calendar.remove();
    return state;
  });
  expect(result.confirmed).toBe(false);
  expect(result.errors).toBeGreaterThan(0);
});

test("a value assigned by a datechange listener is the final painted selection", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const calendar = document.createElement("date-calendar");
    calendar.display = "2026-09";
    calendar.value = "2026-09-10";
    document.body.append(calendar);
    let paintedDuringEvent = null;
    calendar.addEventListener(
      "datechange",
      () => {
        // Projection-before-notification: the activated day is already painted.
        paintedDuringEvent = calendar.querySelector(".dp-day[data-selected]")?.getAttribute("data-date");
        calendar.value = "2026-09-20";
      },
      { once: true },
    );
    const accepted = await calendar.activateDate("2026-09-12");
    const state = {
      accepted,
      paintedDuringEvent,
      value: calendar.value,
      selected: calendar.querySelector(".dp-day[data-selected]")?.getAttribute("data-date"),
      ariaSelected: calendar.querySelector('.dp-day[aria-selected="true"]')?.getAttribute("data-date"),
    };
    calendar.remove();
    return state;
  });
  expect(result.accepted).toBe(true);
  expect(result.paintedDuringEvent).toBe("2026-09-12");
  expect(result.value).toBe("2026-09-20");
  expect(result.selected).toBe("2026-09-20");
  expect(result.ariaSelected).toBe("2026-09-20");
});

test("ensureDate on a disconnected calendar fails closed instead of loading untied", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const calendar = document.createElement("date-calendar");
    calendar.source = async () => ({ dates: {} });
    return await calendar.ensureDate("2026-09-12");
  });
  expect(result).toBe(false);
});
