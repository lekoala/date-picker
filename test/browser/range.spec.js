import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  // The demo range picker has no explicit display, so it opens on the current
  // month. Freeze the clock so the September fixtures used below stay clickable.
  await page.clock.setFixedTime(new Date("2026-09-20T10:00:00"));
  await page.goto("/demo/index.html");
});

test("range mode exposes a strict range API and keeps value/input unavailable", async ({ page }) => {
  const state = await page.evaluate(() => {
    const picker = document.getElementById("stay-picker");
    const single = document.getElementById("simple-picker");
    const boom = (fn) => {
      try {
        fn();
        return false;
      } catch (error) {
        return error instanceof TypeError;
      }
    };
    return {
      range: picker.range,
      value: picker.value,
      input: picker.input,
      singleValue: single.value,
      valueThrows: boom(() => {
        picker.value = "2026-09-10";
      }),
      singleRangeThrows: boom(() => {
        single.range = { start: "2026-09-10", end: "2026-09-15" };
      }),
      invertedRangeThrows: boom(() => {
        picker.range = { start: "2026-09-20", end: "2026-09-15" };
      }),
    };
  });
  expect(state.range).toEqual({ start: "", end: "" });
  expect(state.value).toBeUndefined();
  expect(state.input).toBeUndefined();
  expect(state.singleValue).toBe("2026-09-06");
  expect(state.valueThrows).toBe(true);
  expect(state.singleRangeThrows).toBe(true);
  expect(state.invertedRangeThrows).toBe(true);
});

test("a locale change preserves each authored range placeholder", async ({ page }) => {
  const state = await page.evaluate(() => {
    const picker = document.createElement("date-picker");
    picker.setAttribute("range", "");
    picker.setAttribute("locale", "fr-BE");
    const start = document.createElement("input");
    start.dataset.rangeStart = "";
    start.placeholder = "AUTHORED START";
    const end = document.createElement("input");
    end.dataset.rangeEnd = "";
    picker.append(start, end);
    document.body.append(picker);
    const generatedEnd = end.placeholder;
    picker.locale = "de-DE";
    return { start: start.placeholder, generatedEnd, localizedEnd: end.placeholder };
  });
  expect(state.start).toBe("AUTHORED START");
  expect(state.generatedEnd).toBe("DD/MM/YYYY");
  expect(state.localizedEnd).toBe("DD.MM.YYYY");
});

test("opening from start picks start, stays open for end and closes on completion", async ({ page }) => {
  await page.locator("#stay-start").focus();
  await expect(page.locator("#stay-picker .dp-picker-panel")).toBeVisible();

  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await expect(page.locator("#stay-picker")).toHaveJSProperty("open", true);
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-10"]')).toHaveAttribute(
    "data-range-start",
    "true",
  );

  await page.click('#stay-picker .dp-day[data-date="2026-09-15"]');
  await expect(page.locator("#stay-picker")).toHaveJSProperty("open", false);
  await expect(page.locator("#stay-end")).toHaveValue("15/09/2026");
  await expect(page.locator("#stay-end")).toBeFocused();
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-12"]')).toHaveAttribute(
    "data-in-range",
    "true",
  );
  await expect(page.locator('#stay-picker input[type="hidden"][name="arrival"]')).toHaveValue("2026-09-10");
  await expect(page.locator('#stay-picker input[type="hidden"][name="departure"]')).toHaveValue("2026-09-15");
});

test("the start trigger fills start, then the flow moves to end", async ({ page }) => {
  await page.click("#stay-picker .dp-picker-button[data-endpoint=start]");
  await expect(page.locator("#stay-picker .dp-picker-panel")).toBeVisible();
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");
  await expect(page.locator("#stay-end")).toHaveValue("");
  // The incomplete range keeps the shared popup open on the end bound.
  await page.click('#stay-picker .dp-day[data-date="2026-09-20"]');
  await expect(page.locator("#stay-end")).toHaveValue("20/09/2026");
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");
});

test("a programmatic reopening resumes the range on its active bound", async ({ page }) => {
  await page.click("#stay-picker .dp-picker-button[data-endpoint=start]");
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  // Closed between the two picks, then reopened without an endpoint: the
  // workflow continues on end, where the first pick moved it.
  await page.evaluate(() => {
    const picker = document.getElementById("stay-picker");
    picker.hide();
    picker.show();
  });
  await page.click('#stay-picker .dp-day[data-date="2026-09-15"]');
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");
  await expect(page.locator("#stay-end")).toHaveValue("15/09/2026");
});

test("the end trigger targets the end bound", async ({ page }) => {
  await page.click("#stay-picker .dp-picker-button[data-endpoint=end]");
  await expect(page.locator("#stay-picker .dp-picker-panel")).toBeVisible();
  await page.click('#stay-picker .dp-day[data-date="2026-09-20"]');
  await expect(page.locator("#stay-end")).toHaveValue("20/09/2026");
  await expect(page.locator("#stay-start")).toHaveValue("");
});

test("the other bound's trigger switches the active endpoint without closing", async ({ page }) => {
  const start = page.locator("#stay-picker .dp-picker-button[data-endpoint=start]");
  const end = page.locator("#stay-picker .dp-picker-button[data-endpoint=end]");
  await start.click();
  const panel = page.locator("#stay-picker .dp-picker-panel");
  await expect(panel).toBeVisible();
  await expect(start).toHaveAttribute("aria-expanded", "true");
  await expect(end).toHaveAttribute("aria-expanded", "true");

  await end.click();
  // One shared popup that stays open, not a toggle and not a second panel.
  await expect(page.locator("#stay-picker")).toHaveJSProperty("open", true);
  await expect(panel).toBeVisible();
  await expect(page.locator("#stay-picker > .dp-picker-panel")).toHaveCount(1);
  await page.click('#stay-picker .dp-day[data-date="2026-09-20"]');
  await expect(page.locator("#stay-end")).toHaveValue("20/09/2026");
  await expect(page.locator("#stay-start")).toHaveValue("");
});

test("keyboard activation of the other bound's trigger also switches, not closes", async ({ page }) => {
  await page.click("#stay-picker .dp-picker-button[data-endpoint=start]");
  const end = page.locator("#stay-picker .dp-picker-button[data-endpoint=end]");
  await end.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#stay-picker")).toHaveJSProperty("open", true);
  await expect(page.locator('#stay-picker .dp-day[tabindex="0"]')).toBeFocused();
});

test("a completed range extends before or after regardless of the opening field", async ({ page }) => {
  await page.evaluate(() => {
    document.getElementById("stay-picker").range = { start: "2026-09-10", end: "2026-09-15" };
  });
  await page.locator("#stay-end").focus();
  await expect(page.locator("#stay-picker .dp-picker-panel")).toBeVisible();

  await page.click('#stay-picker .dp-day[data-date="2026-09-05"]');
  await expect(page.locator("#stay-picker")).toHaveJSProperty("open", false);
  await expect(page.locator("#stay-end")).toHaveValue("15/09/2026");
  await expect(page.locator("#stay-start")).toHaveValue("05/09/2026");

  await page.click("#stay-picker .dp-picker-button[data-endpoint=start]");
  await page.click('#stay-picker .dp-day[data-date="2026-09-20"]');
  await expect(page.locator("#stay-picker")).toHaveJSProperty("open", false);
  await expect(page.locator("#stay-end")).toHaveValue("20/09/2026");
  await expect(page.locator("#stay-start")).toHaveValue("05/09/2026");
  await expect(page.locator('#stay-picker input[type="hidden"][name="arrival"]')).toHaveValue("2026-09-05");
  await expect(page.locator('#stay-picker input[type="hidden"][name="departure"]')).toHaveValue("2026-09-20");
});

test("picker.range assigns atomically with a single rangechange", async ({ page }) => {
  await page.evaluate(() => {
    window.__events = [];
    window.__atomic = null;
    const picker = document.getElementById("stay-picker");
    picker.addEventListener("rangechange", () => {
      window.__events.push(window.__events.length);
      window.__atomic = {
        visibleStart: document.getElementById("stay-start").value,
        visibleEnd: document.getElementById("stay-end").value,
        hiddenStart: document.querySelector('#stay-picker input[type="hidden"][name="arrival"]').value,
        hiddenEnd: document.querySelector('#stay-picker input[type="hidden"][name="departure"]').value,
      };
    });
    picker.range = { start: "2026-09-10", end: "2026-09-15" };
  });
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");
  await expect(page.locator("#stay-end")).toHaveValue("15/09/2026");
  const state = await page.evaluate(() => ({ events: window.__events, atomic: window.__atomic }));
  expect(state.events).toEqual([0]);
  expect(state.atomic).toEqual({
    visibleStart: "10/09/2026",
    visibleEnd: "15/09/2026",
    hiddenStart: "2026-09-10",
    hiddenEnd: "2026-09-15",
  });
});

test("validate() keeps the order error on the bound modified last", async ({ page }) => {
  await page.evaluate(() => {
    document.getElementById("stay-picker").range = { start: "2026-09-10", end: "2026-09-15" };
  });
  await page.fill("#stay-start", "20/09/2026");
  await page.locator("#stay-start").blur();
  const read = () =>
    page.evaluate(() => [
      Boolean(document.getElementById("stay-start").validationMessage),
      Boolean(document.getElementById("stay-end").validationMessage),
    ]);
  expect(await read()).toEqual([true, false]);
  expect(await page.evaluate(() => document.getElementById("stay-picker").validate())).toBe(false);
  expect(await read()).toEqual([true, false]);
});

test("a messages change re-projects validity without committing a draft", async ({ page }) => {
  await page.evaluate(() => {
    document.getElementById("stay-picker").range = { start: "2026-09-10", end: "2026-09-15" };
  });
  await page.fill("#stay-start", "20/09/2026");
  await page.locator("#stay-start").blur();
  // The end bound holds a draft the user is still typing.
  await page.fill("#stay-end", "2");
  await page.evaluate(() => {
    document.getElementById("stay-picker").messages = { rangeOrderStart: "Order!", invalidDate: "Bad!" };
  });
  const state = await page.evaluate(() => {
    const start = document.getElementById("stay-start");
    const end = document.getElementById("stay-end");
    return {
      start: [start.validationMessage, start.getAttribute("aria-invalid")],
      end: [end.value, end.validationMessage, end.getAttribute("aria-invalid")],
    };
  });
  expect(state.start).toEqual(["Order!", "true"]);
  // Still a draft: translated, not committed, so not announced.
  expect(state.end).toEqual(["2", "Bad!", null]);
});

test("typing start past end keeps both values and flags the modified bound", async ({ page }) => {
  await page.evaluate(() => {
    document.getElementById("stay-picker").range = { start: "2026-09-10", end: "2026-09-15" };
  });
  await page.fill("#stay-start", "2026-09-20");
  await page.locator("#stay-start").blur();
  await expect(page.locator("#stay-start")).toHaveValue("20/09/2026");
  await expect(page.locator("#stay-end")).toHaveValue("15/09/2026");
  const before = await page.evaluate(() => ({
    start: document.getElementById("stay-start").validationMessage,
    end: document.getElementById("stay-end").validationMessage,
    expected: document.getElementById("stay-picker").messages.rangeOrderStart,
  }));
  // Compare against the effective dictionary: the demo ships English labels,
  // and `locale` never drives `messages`.
  expect(before.start).toBe(before.expected);
  expect(before.end).toBe("");
  // Inverted business range never reaches the band.
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-15"]')).not.toHaveAttribute(
    "data-range-end",
    /.+/,
  );
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-20"]')).toHaveAttribute(
    "data-range-start",
    "true",
  );

  // Moving the end past the start clears the stale order error on both bounds.
  await page.fill("#stay-end", "25/09/2026");
  await page.locator("#stay-end").blur();
  const after = await page.evaluate(() => ({
    start: document.getElementById("stay-start").validationMessage,
    end: document.getElementById("stay-end").validationMessage,
  }));
  expect(after.start).toBe("");
  expect(after.end).toBe("");
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-25"]')).toHaveAttribute(
    "data-range-end",
    "true",
  );
});

test("a calendar pick refuses to continue a typed inversion", async ({ page }) => {
  await page.evaluate(() => {
    window.__events = { invalid: [], range: 0 };
    const picker = document.getElementById("stay-picker");
    picker.addEventListener("dateinvalid", (event) => window.__events.invalid.push(event.detail.date));
    picker.addEventListener("rangechange", () => window.__events.range++);
  });
  await page.fill("#stay-start", "02/09/2026");
  await page.locator("#stay-start").blur();
  await page.fill("#stay-end", "01/09/2026");
  await page.locator("#stay-end").blur();
  expect(await page.evaluate(() => document.getElementById("stay-picker").range)).toEqual({
    start: "2026-09-02",
    end: "2026-09-01",
  });
  await page.evaluate(() => {
    window.__events = { invalid: [], range: 0 };
  });

  await page.locator("#stay-start").focus();
  await expect(page.locator("#stay-picker .dp-picker-panel")).toBeVisible();
  await page.click('#stay-picker .dp-day[data-date="2026-09-03"]');
  expect(await page.evaluate(() => document.getElementById("stay-picker").range)).toEqual({
    start: "2026-09-02",
    end: "2026-09-01",
  });
  await expect(page.locator("#stay-start")).toHaveValue("02/09/2026");
  await expect(page.locator("#stay-end")).toHaveValue("01/09/2026");
  await expect(page.locator("#stay-picker")).toHaveJSProperty("open", true);
  expect(await page.evaluate(() => window.__events)).toEqual({ invalid: ["2026-09-03"], range: 0 });

  await page.click('#stay-picker .dp-day[data-date="2026-09-01"]');
  expect(await page.evaluate(() => document.getElementById("stay-picker").range)).toEqual({
    start: "2026-09-01",
    end: "2026-09-01",
  });
  expect(await page.evaluate(() => window.__events.range)).toBe(1);
});

test("a refused no-op pick keeps the inversion error on its modified bound", async ({ page }) => {
  await page.evaluate(() => {
    document.getElementById("stay-picker").range = { start: "2026-09-10", end: "2026-09-15" };
  });
  await page.fill("#stay-end", "05/09/2026");
  await page.locator("#stay-end").blur();
  const endError = await page.locator("#stay-end").evaluate((input) => input.validationMessage);
  expect(endError).not.toBe("");

  await page.locator("#stay-start").focus();
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  expect(await page.evaluate(() => document.getElementById("stay-picker").range)).toEqual({
    start: "2026-09-10",
    end: "2026-09-05",
  });
  await expect(page.locator("#stay-start")).toHaveJSProperty("validationMessage", "");
  await expect(page.locator("#stay-end")).toHaveJSProperty("validationMessage", endError);
});

test("picking start with an uneditable end closes and never edits the end", async ({ page }) => {
  await page.evaluate(() => {
    document.getElementById("stay-end").readOnly = true;
  });
  await page.locator("#stay-start").focus();
  await expect(page.locator("#stay-picker .dp-picker-panel")).toBeVisible();
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await expect(page.locator("#stay-picker")).toHaveJSProperty("open", false);
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");
  await expect(page.locator("#stay-end")).toHaveValue("");
  await expect(page.locator("#stay-start")).toBeFocused();
  const range = await page.evaluate(() => document.getElementById("stay-picker").range);
  expect(range).toEqual({ start: "2026-09-10", end: "" });
});

test("Escape after the first selection restores focus to the active bound", async ({ page }) => {
  await page.locator("#stay-start").focus();
  await expect(page.locator("#stay-picker .dp-picker-panel")).toBeVisible();
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await expect(page.locator("#stay-picker")).toHaveJSProperty("open", true);
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");
  await page.keyboard.press("Escape");
  await expect(page.locator("#stay-picker")).toHaveJSProperty("open", false);
  await expect(page.locator("#stay-end")).toBeFocused();
});

test("typed range commits keep native input/change only", async ({ page }) => {
  await page.evaluate(() => {
    window.__counts = { input: 0, change: 0 };
    const start = document.getElementById("stay-start");
    start.addEventListener("input", () => window.__counts.input++);
    start.addEventListener("change", () => window.__counts.change++);
  });
  await page.fill("#stay-start", "10/09/2026");
  await page.locator("#stay-start").blur();
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");
  const counts = await page.evaluate(() => window.__counts);
  expect(counts).toEqual({ input: 1, change: 1 });
});

test("calendar range picks still synthesize input/change", async ({ page }) => {
  await page.evaluate(() => {
    window.__counts = { input: 0, change: 0 };
    const start = document.getElementById("stay-start");
    start.addEventListener("input", () => window.__counts.input++);
    start.addEventListener("change", () => window.__counts.change++);
  });
  await page.locator("#stay-start").focus();
  await expect(page.locator("#stay-picker .dp-picker-panel")).toBeVisible();
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");
  const counts = await page.evaluate(() => window.__counts);
  expect(counts).toEqual({ input: 1, change: 1 });
});

test("a second pick before the first is sorted, not refused", async ({ page }) => {
  await page.evaluate(() => {
    window.__events = [];
    const picker = document.getElementById("stay-picker");
    for (const name of ["rangechange", "dateinvalid"]) {
      picker.addEventListener(name, (event) =>
        window.__events.push(`${name}:${event.detail?.start ?? ""}:${event.detail?.end ?? ""}`),
      );
    }
  });
  await page.locator("#stay-start").focus();
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");

  await page.click('#stay-picker .dp-day[data-date="2026-09-05"]');
  await expect(page.locator("#stay-picker")).toHaveJSProperty("open", false);
  await expect(page.locator("#stay-start")).toHaveValue("05/09/2026");
  await expect(page.locator("#stay-end")).toHaveValue("10/09/2026");
  await expect(page.locator('#stay-picker input[type="hidden"][name="arrival"]')).toHaveValue("2026-09-05");
  await expect(page.locator('#stay-picker input[type="hidden"][name="departure"]')).toHaveValue("2026-09-10");
  // Both bounds move at once, announced once, with no refusal on the way.
  const events = await page.evaluate(() => window.__events);
  expect(events).toEqual(["rangechange:2026-09-10:", "rangechange:2026-09-05:2026-09-10"]);
});

test("the sorted second pick fires input/change on both moved bounds only", async ({ page }) => {
  await page.evaluate(() => {
    window.__counts = { start: [], end: [] };
    for (const [key, id] of [
      ["start", "stay-start"],
      ["end", "stay-end"],
    ]) {
      const input = document.getElementById(id);
      for (const name of ["input", "change"]) {
        input.addEventListener(name, () => window.__counts[key].push(name));
      }
    }
  });
  await page.locator("#stay-start").focus();
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await page.click('#stay-picker .dp-day[data-date="2026-09-05"]');
  await expect(page.locator("#stay-end")).toHaveValue("10/09/2026");
  const counts = await page.evaluate(() => window.__counts);
  expect(counts).toEqual({
    start: ["input", "change", "input", "change"],
    end: ["input", "change"],
  });
});

test("picking the same day twice makes a one-day range", async ({ page }) => {
  await page.locator("#stay-start").focus();
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");
  await expect(page.locator("#stay-end")).toHaveValue("10/09/2026");
  expect(await page.evaluate(() => document.getElementById("stay-picker").range)).toEqual({
    start: "2026-09-10",
    end: "2026-09-10",
  });
});

test("hovering after the first pick previews the range on both sides", async ({ page }) => {
  await page.evaluate(() => {
    window.__events = [];
    document
      .getElementById("stay-picker")
      .addEventListener("rangechange", () => window.__events.push("rangechange"));
  });
  await page.locator("#stay-start").focus();
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await page.evaluate(() => {
    window.__events = [];
  });

  await page.hover('#stay-picker .dp-day[data-date="2026-09-13"]');
  const calendar = page.locator("#stay-picker date-calendar");
  await expect(calendar).toHaveAttribute("data-range-preview", "");
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-12"]')).toHaveAttribute(
    "data-in-range",
    "true",
  );
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-13"]')).toHaveAttribute(
    "data-range-end",
    "true",
  );

  // Before the anchor the preview shows the sorted range the pick would commit.
  await page.hover('#stay-picker .dp-day[data-date="2026-09-07"]');
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-07"]')).toHaveAttribute(
    "data-range-start",
    "true",
  );
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-10"]')).toHaveAttribute(
    "data-range-end",
    "true",
  );

  // Preview is presentation only: no commit, no field write.
  expect(await page.evaluate(() => window.__events)).toEqual([]);
  await expect(page.locator("#stay-end")).toHaveValue("");
  expect(await page.evaluate(() => document.getElementById("stay-picker").range)).toEqual({
    start: "2026-09-10",
    end: "",
  });
});

test("leaving the grid restores the committed band", async ({ page }) => {
  await page.locator("#stay-start").focus();
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await page.hover('#stay-picker .dp-day[data-date="2026-09-13"]');
  await expect(page.locator("#stay-picker date-calendar")).toHaveAttribute("data-range-preview", "");

  await page.hover("#stay-picker .dp-picker-button[data-endpoint=start]");
  await expect(page.locator("#stay-picker date-calendar")).not.toHaveAttribute("data-range-preview", /.*/);
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-13"]')).not.toHaveAttribute(
    "data-range-end",
    /.*/,
  );
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-10"]')).toHaveAttribute(
    "data-range-start",
    "true",
  );
});

test("keyboard navigation previews exactly what Enter commits", async ({ page }) => {
  await page.locator("#stay-start").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('#stay-picker .dp-day[tabindex="0"]')).toBeFocused();
  await page.evaluate(() => {
    const calendar = document.querySelector("#stay-picker date-calendar");
    calendar.focusDate("2026-09-10");
  });
  await page.keyboard.press("Enter");
  await expect(page.locator("#stay-start")).toHaveValue("10/09/2026");

  // Arrowing backwards from the anchor previews the sorted range immediately.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#stay-picker date-calendar")).toHaveAttribute("data-range-preview", "");
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-08"]')).toHaveAttribute(
    "data-range-start",
    "true",
  );
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-10"]')).toHaveAttribute(
    "data-range-end",
    "true",
  );

  await page.keyboard.press("Enter");
  await expect(page.locator("#stay-start")).toHaveValue("08/09/2026");
  await expect(page.locator("#stay-end")).toHaveValue("10/09/2026");
});

test("an unavailable candidate promises no preview", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("stay-picker");
    picker.isDateDisabled = (date) => date === "2026-09-13";
  });
  await page.locator("#stay-start").focus();
  await page.click('#stay-picker .dp-day[data-date="2026-09-10"]');
  await page.hover('#stay-picker .dp-day[data-date="2026-09-13"]');
  await expect(page.locator("#stay-picker date-calendar")).not.toHaveAttribute("data-range-preview", /.*/);
  await expect(page.locator('#stay-picker .dp-day[data-date="2026-09-12"]')).not.toHaveAttribute(
    "data-in-range",
    /.*/,
  );
});

test("an order tag never clears a newer parse error on the same bound", async ({ page }) => {
  await page.evaluate(() => {
    document.getElementById("stay-picker").range = { start: "2026-09-10", end: "2026-09-15" };
  });
  await page.fill("#stay-end", "05/09/2026");
  await page.locator("#stay-end").blur();
  expect(await page.locator("#stay-end").evaluate((input) => input.validationMessage)).not.toBe("");

  // Replace the flagged bound with garbage, then fix the order from the other
  // bound before the garbage bound is ever blurred.
  await page.fill("#stay-end", "garbage");
  const endValid = await page.evaluate(() => {
    const start = document.getElementById("stay-start");
    start.value = "01/09/2026";
    start.dispatchEvent(new Event("input", { bubbles: true }));
    start.dispatchEvent(new Event("change", { bubbles: true }));
    return new Promise((resolve) =>
      setTimeout(() => resolve(document.getElementById("stay-end").checkValidity()), 50),
    );
  });
  expect(endValid).toBe(false);
  await expect(page.locator("#stay-end")).toHaveValue("garbage");
});

test("an unparsable initial range text is kept and flagged", async ({ page }) => {
  const state = await page.evaluate(() => {
    const picker = document.createElement("date-picker");
    picker.setAttribute("range", "");
    picker.setAttribute("locale", "fr-BE");
    picker.innerHTML = '<input data-range-start value="garbage"><input data-range-end value="2026-09-15">';
    document.body.append(picker);
    const [start, end] = picker.querySelectorAll("input");
    return {
      text: start.value,
      message: start.validationMessage,
      range: picker.range,
      endText: end.value,
    };
  });
  expect(state.text).toBe("garbage");
  expect(state.message).not.toBe("");
  expect(state.range).toEqual({ start: "", end: "2026-09-15" });
  expect(state.endText).toBe("15/09/2026");
});
