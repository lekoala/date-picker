import { expect, test } from "@playwright/test";

// WebKit on macOS follows the system "Keyboard navigation" setting: plain Tab
// skips buttons and selects, Alt+Tab walks every focusable control.
const tabKey = (browserName) => (browserName === "webkit" ? "Alt+Tab" : "Tab");

test.beforeEach(async ({ page }) => {
  await page.goto("/demo/index.html");
});

test("picker keeps localized editable display and canonical form value", async ({ page }) => {
  await expect(page.locator("#simple-date")).toHaveValue("06/09/2026");
  await expect(page.locator('#simple-picker input[type="hidden"][name="date"]')).toHaveValue("2026-09-06");
  await page.click("#simple-form button[type='submit']");
  await expect(page.locator("#form-state")).toContainText("date=2026-09-06");
});

test("picker opens a dialog popover and focuses one grid cell", async ({ page }) => {
  await page.click("#simple-picker .dp-picker-button");
  await expect(page.locator("#simple-picker .dp-picker-panel")).toBeVisible();
  await expect(page.locator('#simple-picker .dp-picker-panel[role="dialog"]')).toHaveCount(1);
  await expect(page.locator('#simple-picker .dp-picker-panel[aria-modal="true"]')).toHaveCount(0);
  await expect(page.locator('#simple-picker .dp-day[tabindex="0"]')).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#simple-picker .dp-picker-panel")).toBeHidden();
});

test("Tab reaches the trigger, month/year controls and the single grid tab stop", async ({
  page,
  browserName,
}) => {
  await page.locator("#simple-date").focus();
  await expect(page.locator("#simple-picker .dp-picker-panel")).toBeVisible();
  await expect(page.locator('#simple-picker .dp-day[tabindex="0"]')).toHaveCount(1);

  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#simple-picker .dp-picker-button")).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#simple-picker .dp-month-select")).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#simple-picker .dp-year-input")).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#simple-picker .dp-prev")).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#simple-picker .dp-next")).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator('#simple-picker .dp-day[tabindex="0"]')).toBeFocused();
});

// A consumer-supplied field is application-owned, focus ring included: assert
// a visible indicator, never the component tokens. The host contract (including
// the invalid-field color) lives in host-focus.spec.js.
const expectFocusIndicator = async (locator) => {
  const indicator = await locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return { line: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
  });
  expect(indicator.line).not.toBe("none");
  expect(indicator.width).toBeGreaterThan(0);
};

test("the trigger is painted inside the field box the application styles", async ({ page }) => {
  await page.locator("#simple-date").focus();
  const box = await page.evaluate(() => {
    const picker = document.getElementById("simple-picker");
    const input = document.getElementById("simple-date");
    const button = picker.querySelector(".dp-picker-button");
    const a = input.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    return {
      inputRight: Math.round(a.right),
      buttonRight: Math.round(b.right),
      buttonLeft: Math.round(b.left),
      height: Math.round(b.height),
      inputHeight: Math.round(a.height),
      padEnd: getComputedStyle(input).paddingInlineEnd,
    };
  });
  // The trigger sits flush at the field's inline-end, inside its box.
  expect(box.buttonRight).toBe(box.inputRight);
  expect(box.buttonLeft).toBeLessThan(box.inputRight);
  expect(box.height).toBe(box.inputHeight);
  expect(box.padEnd).toBe("48px");
  // The field is the real box: whatever ring the application draws on it wraps
  // the affordance too.
  await expectFocusIndicator(page.locator("#simple-date"));
  await expect(page.locator("#simple-picker")).toHaveCSS("box-shadow", "none");
  // No chrome of its own: transparent, borderless (the authored field shows).
  await expect(page.locator("#simple-picker .dp-picker-button")).toHaveCSS("border-top-width", "0px");
  await expect(page.locator("#simple-picker .dp-picker-button")).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
});

test("a focused trigger draws a small inner ring, like the native time indicator", async ({ page }) => {
  await page.locator("#simple-picker .dp-picker-button").focus();
  const button = page.locator("#simple-picker .dp-picker-button");
  await expect(button).toHaveCSS("outline-style", "solid");
  await expect(button).toHaveCSS("outline-width", "2px");
  await expect(button).toHaveCSS("outline-offset", "-5px");
  await expect(button).toHaveCSS("border-radius", "8px");
  // The field is not focused, so it shows no ring of its own.
  await expect(page.locator("#simple-date")).toHaveCSS("box-shadow", "none");
});

test("a focused time companion keeps its own indicator, outside the date field", async ({ page }) => {
  await page.locator("#time-start").focus();
  await expect(page.locator("#time-start")).toBeFocused();
  // The time companion is a separate control: focusing it never rings the
  // date field's own box.
  await expect(page.locator("#time-picker")).toHaveCSS("box-shadow", "none");
  // WebKit's native `input[type=time]` (enabled in recent builds) does not
  // expose `:focus-visible`, so no author indicator can apply there. Assert a
  // visible indicator wherever the engine reports focus-visible for the control.
  const ringApplies = await page.evaluate(() =>
    document.getElementById("time-start").matches(":focus-visible"),
  );
  if (ringApplies) await expectFocusIndicator(page.locator("#time-start"));
});

test("the date field sits beside time companions without merging their boxes", async ({ page }) => {
  await page.locator("#time-date").focus();
  const boxes = await page.evaluate(() => {
    const input = document.getElementById("time-date");
    const button = document.querySelector("#time-picker .dp-picker-button");
    const time = document.getElementById("time-start");
    const a = input.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    const t = time.getBoundingClientRect();
    return {
      inputRight: Math.round(a.right),
      buttonRight: Math.round(b.right),
      buttonLeft: Math.round(b.left),
      timeLeft: Math.round(t.left),
    };
  });
  // The trigger is inside the date field's box; the time starts after it.
  expect(boxes.buttonRight).toBe(boxes.inputRight);
  expect(boxes.buttonLeft).toBeLessThan(boxes.inputRight);
  expect(boxes.timeLeft).toBeGreaterThan(boxes.inputRight);
  await expect(page.locator("#time-picker")).toHaveCSS("box-shadow", "none");
  // The time companions are separate controls: no ring while unfocused.
  await expect(page.locator("#time-start")).toHaveCSS("box-shadow", "none");
});

test("range bounds keep per-bound focus on their own box", async ({ page }) => {
  await page.locator("#stay-start").focus();
  await expect(page.locator("#stay-start")).toBeFocused();
  await expect(page.locator("#stay-end")).not.toBeFocused();
  await expectFocusIndicator(page.locator("#stay-start"));
  await expect(page.locator("#stay-picker")).toHaveCSS("box-shadow", "none");
});

test("focus tokens style controls and days while filled days keep their contrast", async ({ page }) => {
  await page.addStyleTag({
    content: "date-picker, date-calendar { --dp-focus: #b42318; --dp-focus-width: 3px; }",
  });
  for (const selector of [
    "#simple-picker .dp-picker-button",
    "#inline .dp-month-select",
    "#inline .dp-year-input",
    "#inline .dp-prev",
    '#inline .dp-day[data-date="2026-09-14"]',
  ]) {
    const control = page.locator(selector);
    await control.focus();
    await expect(control).toHaveCSS("outline-color", "rgb(180, 35, 24)");
    await expect(control).toHaveCSS("outline-width", "3px");
    await expect(control).toHaveCSS(
      "outline-offset",
      selector.includes("dp-picker-button") ? "-5px" : "-3px",
    );
  }
  const selected = page.locator('#inline .dp-day[data-selected="true"]');
  await selected.focus();
  await expect(selected).toHaveCSS("outline-color", "rgb(255, 255, 255)");
  await expect(selected).toHaveCSS("outline-width", "3px");
});

for (const colorScheme of ["light", "dark"]) {
  test(`control focus survives forced colors (${colorScheme})`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "forced-colors assertions follow the Chromium capture pipeline");
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    for (const selector of [
      "#simple-picker .dp-picker-button",
      "#inline .dp-month-select",
      "#inline .dp-year-input",
      "#inline .dp-prev",
      "#inline .dp-next",
    ]) {
      const control = page.locator(selector);
      await control.focus();
      await expect(control).toHaveCSS("outline-style", "solid");
      await expect(control).toHaveCSS("outline-width", "2px");
      const colors = await control.evaluate((element) => {
        const style = getComputedStyle(element);
        return { outline: style.outlineColor, background: style.backgroundColor };
      });
      expect(colors.outline).not.toBe("rgba(0, 0, 0, 0)");
      expect(colors.outline).not.toBe(colors.background);
    }
  });
}

test("the month select uses an author-drawn caret that mirrors in RTL", async ({ page }) => {
  const select = page.locator("#inline .dp-month-select");
  await expect(select).toHaveCSS("appearance", "none");
  const normal = await select.evaluate((element) => getComputedStyle(element).backgroundImage);
  expect(normal).not.toBe("none");
  // Room for the caret on the trailing side (2rem), text keeps the small inset.
  await expect(select).toHaveCSS("padding-right", "32px");
  await expect(select).toHaveCSS("padding-left", "7.2px");

  // RTL: the logical padding flips, the physically-positioned caret mirrors.
  const rtl = await page.evaluate(() => {
    document.documentElement.dir = "rtl";
    const element = document.querySelector("#inline .dp-month-select");
    const style = getComputedStyle(element);
    return { left: style.paddingLeft, right: style.paddingRight, position: style.backgroundPosition };
  });
  expect(rtl.left).toBe("32px");
  expect(rtl.right).toBe("7.2px");
  expect(rtl.position).toContain("14.4px");
});

test("the month select hands its caret back to the system in forced colors", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "forced-colors assertions follow the Chromium capture pipeline");
  const select = page.locator("#inline .dp-month-select");
  await page.emulateMedia({ forcedColors: "active" });
  await expect(select).toHaveCSS("appearance", "auto");
  await expect(select).toHaveCSS("background-image", "none");
  await expect(select).toHaveCSS("padding-right", "7.2px");
});

test("typing a locale date commits the ISO value", async ({ page }) => {
  await page.fill("#simple-date", "10/09/2026");
  await page.locator("#simple-date").blur();
  await expect(page.locator('#simple-picker input[type="hidden"][name="date"]')).toHaveValue("2026-09-10");
  await expect(page.locator("#simple-picker")).toHaveAttribute("value", "2026-09-10");
});

test("an exotic locale retypes its own spaced format and keeps a canonical value", async ({ page }) => {
  // ko-KR formats as "2026. 09. 06." with literal spaces the user must be able
  // to retype; the submitted value stays YYYY-MM-DD.
  await expect(page.locator("#korean-date")).toHaveValue("2026. 09. 06.");
  await expect(page.locator('#korean-picker input[type="hidden"][name="date"]')).toHaveValue("2026-09-06");

  await page.fill("#korean-date", "2026. 09. 10.");
  await page.locator("#korean-date").blur();
  await expect(page.locator('#korean-picker input[type="hidden"][name="date"]')).toHaveValue("2026-09-10");
  await expect(page.locator("#korean-picker")).toHaveAttribute("value", "2026-09-10");

  await page.click("#korean-form button[type='submit']");
  await expect(page.locator("#korean-state")).toContainText("date=2026-09-10");
});

test("Escape returns focus to the trigger that opened the popover", async ({ page }) => {
  await expect(page.locator("#simple-picker")).toHaveJSProperty("open", false);
  await page.focus("#simple-picker .dp-picker-button");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#simple-picker")).toHaveJSProperty("open", true);
  await page.keyboard.press("Escape");
  await expect(page.locator("#simple-picker")).toHaveJSProperty("open", false);
  await expect(page.locator("#simple-picker .dp-picker-panel")).toBeHidden();
  await expect(page.locator("#simple-picker .dp-picker-button")).toBeFocused();
});

test("Escape returns focus to the field that opened the popover", async ({ page }) => {
  await page.locator("#simple-date").focus();
  await expect(page.locator("#simple-picker .dp-picker-panel")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('#simple-picker .dp-day[tabindex="0"]')).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#simple-picker")).toHaveJSProperty("open", false);
  await expect(page.locator("#simple-date")).toBeFocused();
});

test("selecting a date returns focus to the trigger that opened the popover", async ({ page }) => {
  await page.focus("#simple-picker .dp-picker-button");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('#simple-picker .dp-day[tabindex="0"]')).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#simple-picker")).toHaveJSProperty("open", false);
  await expect(page.locator("#simple-picker .dp-picker-button")).toBeFocused();
});

test("Enter on an open trigger moves into the grid; ArrowDown on it reopens", async ({
  page,
  browserName,
}) => {
  await page.locator("#simple-date").focus();
  await expect(page.locator("#simple-picker .dp-picker-panel")).toBeVisible();
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#simple-picker .dp-picker-button")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator('#simple-picker .dp-day[tabindex="0"]')).toBeFocused();
  await expect(page.locator("#simple-picker")).toHaveJSProperty("open", true);
  await page.keyboard.press("Escape");
  await expect(page.locator("#simple-picker")).toHaveJSProperty("open", false);
  // Opened by the field, so Escape returns there.
  await expect(page.locator("#simple-date")).toBeFocused();
  // ArrowDown on the trigger then opens and enters the grid.
  await page.focus("#simple-picker .dp-picker-button");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#simple-picker")).toHaveJSProperty("open", true);
  await expect(page.locator('#simple-picker .dp-day[tabindex="0"]')).toBeFocused();
});

test("mouse click on the open trigger still closes the popover", async ({ page }) => {
  await page.click("#simple-picker .dp-picker-button");
  await expect(page.locator("#simple-picker")).toHaveJSProperty("open", true);
  await page.click("#simple-picker .dp-picker-button");
  await expect(page.locator("#simple-picker")).toHaveJSProperty("open", false);
});

test("Tab reaches the field, then its own trigger, then the next control", async ({ page, browserName }) => {
  await page.locator("#time-date").focus();
  await expect(page.locator("#time-picker .dp-picker-panel")).toBeVisible();
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#time-picker .dp-picker-button")).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#time-start")).toBeFocused();
});

test("range linkage updates reciprocal effective bounds", async ({ page }) => {
  await expect(page.locator("#end-picker")).toHaveAttribute("min", "2026-09-10");
  await expect(page.locator("#start-picker")).toHaveAttribute("max", "2026-09-15");
  await page.evaluate(() => {
    document.getElementById("start-picker").value = "2026-09-12";
  });
  await expect(page.locator("#end-picker")).toHaveAttribute("min", "2026-09-12");
});

test("linkDateRange adopts author bounds changed after linking", async ({ page }) => {
  await page.evaluate(() => {
    document.getElementById("end-picker").min = "2026-10-01";
    document.getElementById("start-picker").value = "2026-09-12";
  });
  // The author base (2026-10-01) wins over the induced bound (2026-09-12).
  await expect(page.locator("#end-picker")).toHaveAttribute("min", "2026-10-01");
  await page.evaluate(() => {
    document.getElementById("start-picker").value = "2026-10-05";
  });
  await expect(page.locator("#end-picker")).toHaveAttribute("min", "2026-10-05");
});

test("explicit validate rechecks constraints on an already-selected value", async ({ page }) => {
  await expect(page.locator("#simple-picker")).toHaveAttribute("value", "2026-09-06");
  await page.evaluate(() => {
    document.getElementById("simple-picker").min = "2026-09-20";
  });
  const invalid = await page.evaluate(() => document.getElementById("simple-picker").validate());
  expect(invalid).toBe(false);
  const message = await page.evaluate(() => document.getElementById("simple-date").validationMessage);
  expect(message.trim()).not.toBe("");
  await page.evaluate(() => {
    document.getElementById("simple-picker").min = "";
  });
  const valid = await page.evaluate(() => document.getElementById("simple-picker").validate());
  expect(valid).toBe(true);
  await expect(page.locator("#simple-picker")).toHaveAttribute("value", "2026-09-06");
});

test("a dateactivate listener assigning calendar.value rejects the picker commit", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const picker = document.createElement("date-picker");
    picker.locale = "en-CA";
    const input = document.createElement("input");
    input.name = "rejected-date";
    input.value = "2026-09-06";
    picker.append(input);
    document.body.append(picker);
    const events = [];
    picker.addEventListener("valuechange", () => events.push("valuechange"));
    picker.addEventListener("input", () => events.push("input"));
    picker.addEventListener("change", () => events.push("change"));
    const hidden = () => picker.querySelector('input[type="hidden"]')?.value;
    picker.calendar.addEventListener(
      "dateactivate",
      () => {
        picker.calendar.value = "2026-09-20";
      },
      { once: true },
    );
    const rejected = await picker.calendar.activateDate("2026-09-12");
    await new Promise((resolve) => setTimeout(resolve, 30));
    const afterRejected = { accepted: rejected, value: picker.value, hidden: hidden(), events: [...events] };
    events.length = 0;
    const accepted = await picker.calendar.activateDate("2026-09-12");
    await new Promise((resolve) => setTimeout(resolve, 30));
    const afterAccepted = { accepted, value: picker.value, hidden: hidden(), events: [...events] };
    picker.remove();
    return { afterRejected, afterAccepted };
  });
  expect(result.afterRejected).toEqual({
    accepted: false,
    value: "2026-09-06",
    hidden: "2026-09-06",
    events: [],
  });
  expect(result.afterAccepted.accepted).toBe(true);
  expect(result.afterAccepted.value).toBe("2026-09-12");
  expect(result.afterAccepted.hidden).toBe("2026-09-12");
  expect(result.afterAccepted.events).toContain("valuechange");
});

test("month-format forwards short months to the popup calendar", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.createElement("date-picker");
    picker.id = "short-picker";
    picker.setAttribute("locale", "fr-BE");
    picker.setAttribute("month-format", "short");
    const input = document.createElement("input");
    input.name = "date";
    picker.append(input);
    document.body.append(picker);
  });
  await page.locator("#short-picker").evaluate((picker) => picker.show());
  const text = await page.locator('#short-picker .dp-month-select option[value="09"]').textContent();
  const expected = await page.evaluate(() =>
    new Intl.DateTimeFormat("fr-BE", { calendar: "gregory", month: "short", timeZone: "UTC" }).format(
      new Date(Date.UTC(2026, 8, 15)),
    ),
  );
  expect(text).toBe(expected);
});
