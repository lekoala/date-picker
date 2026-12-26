import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/test/fixtures/source.html");
});

test("a failed source load never activates a day or selects it", async ({ page }) => {
  await page.waitForFunction(() =>
    window.__events.some((entry) => entry.startsWith("source-cal:dateloaderror")),
  );
  await page.click('#source-cal .dp-day[data-date="2026-09-11"]');
  // The unknown day is not activated: the click only asks for the month
  // again, and that retry fails too.
  await page.waitForFunction(
    () => window.__events.filter((entry) => entry.startsWith("source-cal:dateloaderror")).length === 2,
  );
  await expect(page.locator("#source-cal")).toHaveAttribute("value", "2026-09-10");
  const events = await page.evaluate(() => window.__events);
  expect(events.some((entry) => /^source-cal:(dateactivate|datechange|dateinvalid)/.test(entry))).toBe(false);
});

test("a click after a failed load retries it, and the day activates once loaded", async ({ page }) => {
  await page.waitForFunction(() =>
    window.__events.some((entry) => entry.startsWith("source-cal:dateloaderror")),
  );
  await page.evaluate(() => {
    window.__fail = false;
    window.__loaded = false;
    document.getElementById("source-cal").addEventListener("dateloadend", () => {
      window.__loaded = true;
    });
  });
  const day = page.locator('#source-cal .dp-day[data-date="2026-09-11"]');
  await day.click();
  await page.waitForFunction(() => window.__loaded);
  // The retry confirmed the month but never replays the earlier click.
  await expect(page.locator("#source-cal")).toHaveAttribute("value", "2026-09-10");
  await day.click();
  await expect(page.locator("#source-cal")).toHaveAttribute("value", "2026-09-11");
});

test("a click while the month is loading is ignored and never replayed", async ({ page }) => {
  await page.waitForFunction(() =>
    window.__events.some((entry) => entry.startsWith("source-cal:dateloaderror")),
  );
  await page.evaluate(() => {
    window.__fail = false;
    window.__hang = true;
    window.__loaded = false;
    document.getElementById("source-cal").addEventListener("dateloadend", () => {
      window.__loaded = true;
    });
  });
  await page.click('#source-cal .dp-day[data-date="2026-09-11"]');
  await page.click('#source-cal .dp-day[data-date="2026-09-11"]');
  await page.evaluate(() => {
    window.__hang = false;
  });
  await page.waitForFunction(() => window.__loaded);
  const events = await page.evaluate(() => window.__events);
  expect(events.some((entry) => /^source-cal:(dateactivate|datechange)/.test(entry))).toBe(false);
  await expect(page.locator("#source-cal")).toHaveAttribute("value", "2026-09-10");
});

test("a day of a loaded month stays selectable while another month loads", async ({ page }) => {
  await page.evaluate(async () => {
    window.__fail = false;
    const calendar = document.getElementById("source-cal");
    await calendar.refreshSource();
    // September is loaded; October now hangs. Its grid starts with late
    // September days, which the September load already covered.
    window.__hang = true;
    calendar.display = "2026-10";
  });
  await page.click('#source-cal .dp-day[data-date="2026-09-28"]');
  await expect(page.locator("#source-cal")).toHaveAttribute("value", "2026-09-28");
});

test("a load ending while the year is being typed keeps the typed text", async ({ page }) => {
  await page.evaluate(async () => {
    window.__fail = false;
    window.__hang = true;
    window.__loaded = false;
    const calendar = document.getElementById("source-cal");
    calendar.addEventListener("dateloadend", () => {
      window.__loaded = true;
    });
    calendar.display = "2026-10";
  });
  const year = page.locator("#source-cal .dp-year-input");
  await year.fill("202");
  await page.evaluate(() => {
    window.__hang = false;
  });
  await page.waitForFunction(() => window.__loaded);
  // A load only changes availability: the header is not reprojected.
  await expect(year).toHaveValue("202");
  await expect(year).toBeFocused();
});

test("a failed source load blocks typed validation and the ISO submit value", async ({ page }) => {
  const hidden = page.locator('#source-picker input[type="hidden"][name="source-field"]');
  await page.fill("#source-date", "10/09/2026");
  await page.locator("#source-date").blur();
  // Initial render load (1) plus the blur commit attempt (2) both fail.
  await page.waitForFunction(
    () => window.__events.filter((entry) => entry.startsWith("source-picker:dateloaderror")).length >= 2,
  );
  await expect(hidden).toHaveValue("");
  expect(await page.evaluate(() => document.getElementById("source-date").checkValidity())).toBe(false);
});

test("a recovering source lets the same text commit on the next validation", async ({ page }) => {
  const hidden = page.locator('#source-picker input[type="hidden"][name="source-field"]');
  await page.fill("#source-date", "10/09/2026");
  await page.locator("#source-date").blur();
  await page.waitForFunction(
    () => window.__events.filter((entry) => entry.startsWith("source-picker:dateloaderror")).length >= 2,
  );
  await expect(hidden).toHaveValue("");

  await page.evaluate(() => {
    window.__fail = false;
  });
  const valid = await page.evaluate(() => document.getElementById("source-picker").validate());
  expect(valid).toBe(true);
  await expect(hidden).toHaveValue("2026-09-10");
  await expect(page.locator("#source-picker")).toHaveAttribute("value", "2026-09-10");
});

test("a validation aborted by reconnect cannot write validity into the new instance", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("source-picker");
    const input = /** @type {HTMLInputElement} */ (document.getElementById("source-date"));
    window.__hang = true;
    input.value = "10/09/2026";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("blur"));
    // Rebuild the picker while the source confirmation is pending. The old
    // controller is torn down; its aborted load must not report the date as
    // unavailable on the instance that now holds 2026-09-20.
    const parent = picker.parentNode;
    const next = picker.nextSibling;
    picker.remove();
    parent.insertBefore(picker, next);
    picker.value = "2026-09-20";
    // Flush the aborted confirmation without releasing the new instance's load.
    await new Promise((resolve) => setTimeout(resolve, 0));
    return {
      value: picker.value,
      text: input.value,
      hidden: picker.querySelector('input[type="hidden"]')?.value,
      message: input.validationMessage,
    };
  });
  expect(state).toEqual({
    value: "2026-09-20",
    text: "20/09/2026",
    hidden: "2026-09-20",
    message: "",
  });
});

test("a source reload revalidates without resetting the visible month", async ({ page }) => {
  await page.evaluate(() => {
    window.__fail = false;
  });
  await page.locator("#source-date").focus();
  await expect(page.locator("#source-picker .dp-picker-panel")).toBeVisible();
  await expect(page.locator("#source-picker date-calendar")).toHaveAttribute("display", "2026-09");

  await page.click("#source-picker .dp-next");
  await expect(page.locator("#source-picker date-calendar")).toHaveAttribute("display", "2026-10");
  // The 2026-10 load finishes and its dateloadend-driven validate() re-runs; the
  // displayed month must stay where the user navigated (display != value).
  await page.waitForTimeout(400);
  await expect(page.locator("#source-picker date-calendar")).toHaveAttribute("display", "2026-10");
  await expect(page.locator("#source-picker")).toHaveAttribute("value", "2026-09-06");
  await expect(page.locator('#source-picker input[type="hidden"][name="source-field"]')).toHaveValue(
    "2026-09-06",
  );
});

test("validate() on an emptied field clears the canonical value and hidden ISO", async ({ page }) => {
  await page.evaluate(() => {
    window.__fail = false;
  });
  const valid = await page.evaluate(() => {
    const picker = document.getElementById("source-picker");
    picker.input.value = "";
    picker.input.dispatchEvent(new Event("input", { bubbles: true }));
    return picker.validate();
  });
  expect(valid).toBe(true);
  await expect(page.locator("#source-picker")).toHaveJSProperty("value", "");
  await expect(page.locator('#source-picker input[type="hidden"][name="source-field"]')).toHaveValue("");
});

test("connection validation cannot clear a newer programmatic value", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.createElement("date-picker");
    const input = document.createElement("input");
    input.name = "created-date";
    picker.append(input);
    document.body.append(picker);
    picker.value = "2026-06-10";
    await Promise.resolve();
    return {
      value: picker.value,
      text: input.value,
      submitted: picker.querySelector('input[type="hidden"]')?.value,
    };
  });
  expect(state).toEqual({ value: "2026-06-10", text: "06/10/2026", submitted: "2026-06-10" });
});

test("invalid picker attributes are normalized without changing its value", async ({ page }) => {
  const state = await page.evaluate(() => {
    const picker = document.getElementById("source-picker");
    const value = picker.value;
    picker.setAttribute("value", "bogus");
    picker.setAttribute("min", "not-a-date");
    picker.setAttribute("max", "9999-99-99");
    return {
      value,
      property: picker.value,
      valueAttribute: picker.getAttribute("value"),
      minAttribute: picker.getAttribute("min"),
      maxAttribute: picker.getAttribute("max"),
    };
  });
  expect(state.property).toBe(state.value);
  expect(state.valueAttribute).toBe(state.value);
  expect(state.minAttribute).toBeNull();
  expect(state.maxAttribute).toBeNull();
});

test("invalid picker attributes are normalized at connect", async ({ page }) => {
  const state = await page.evaluate(() => {
    const picker = document.createElement("date-picker");
    picker.setAttribute("value", "bogus");
    picker.setAttribute("min", "not-a-date");
    picker.setAttribute("max", "9999-99-99");
    const input = document.createElement("input");
    picker.append(input);
    document.body.append(picker);
    return {
      value: picker.value,
      valueAttribute: picker.getAttribute("value"),
      minAttribute: picker.getAttribute("min"),
      maxAttribute: picker.getAttribute("max"),
    };
  });
  expect(state).toEqual({ value: "", valueAttribute: null, minAttribute: null, maxAttribute: null });
});

test("a detached element keeps author attributes and normalizes only on read", async ({ page }) => {
  const detached = await page.evaluate(() => {
    const picker = document.createElement("date-picker");
    picker.setAttribute("value", "bogus");
    picker.setAttribute("min", "not-a-date");
    return {
      valueAttribute: picker.getAttribute("value"),
      minAttribute: picker.getAttribute("min"),
      min: picker.min,
    };
  });
  // No reflection and no constraint sync on a detached element.
  expect(detached).toEqual({ valueAttribute: "bogus", minAttribute: "not-a-date", min: "" });
});

test("value assignments before connection and while detached are what connect adopts", async ({ page }) => {
  const state = await page.evaluate(() => {
    const picker = document.createElement("date-picker");
    picker.innerHTML = '<input name="when">';
    picker.value = "2026-03-04";
    const assigned = picker.value;
    // The reflected attribute holds a detached value: writing it is assigning.
    picker.setAttribute("value", "2026-05-06");
    const fromAttribute = picker.value;
    document.body.append(picker);
    const hidden = picker.querySelector('input[type="hidden"]');
    const connected = [picker.value, hidden?.value];
    picker.value = "2026-07-08";
    picker.remove();
    const detached = [picker.value, picker.getAttribute("value")];
    return { assigned, fromAttribute, connected, detached };
  });
  expect(state).toEqual({
    assigned: "2026-03-04",
    fromAttribute: "2026-05-06",
    connected: ["2026-05-06", "2026-05-06"],
    // Disconnected: the field is gone, the attribute still holds the value.
    detached: ["2026-07-08", "2026-07-08"],
  });
});

test("a reconnect adopts a detached clear and notifies nothing", async ({ page }) => {
  const state = await page.evaluate(() => {
    const picker = document.createElement("date-picker");
    picker.innerHTML = '<input name="when">';
    picker.value = "2026-05-06";
    document.body.append(picker);
    let changes = 0;
    picker.addEventListener("valuechange", () => {
      changes += 1;
    });
    // Remove and reinsert: the same value is adopted, which is not a change.
    picker.remove();
    document.body.append(picker);
    const sameValue = changes;
    const read = () => [picker.value, picker.querySelector('input[type="hidden"]')?.value];
    // A clear made while detached (property or attribute) survives the
    // input text the native field still shows.
    picker.remove();
    picker.value = "";
    document.body.append(picker);
    const clearedByProperty = read();
    picker.value = "2026-05-06";
    picker.remove();
    picker.setAttribute("value", "");
    document.body.append(picker);
    return { sameValue, clearedByProperty, clearedByAttribute: read() };
  });
  expect(state).toEqual({
    sameValue: 0,
    clearedByProperty: ["", ""],
    clearedByAttribute: ["", ""],
  });
});

test("validate() falls back to native input validity while disconnected", async ({ page }) => {
  const valid = await page.evaluate(() => {
    const picker = document.getElementById("source-picker");
    const input = picker.input;
    picker.remove();
    // Teardown hands the native field back: its validity is the app's again.
    input.setCustomValidity("Unavailable");
    return picker.validate();
  });
  expect(valid).toBe(false);
});

test("an unrelated constraint change preserves known source availability", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.createElement("date-picker");
    picker.setAttribute("locale", "en-CA");
    picker.innerHTML = '<input name="cached-date">';
    document.body.append(picker);
    let calls = 0;
    const source = async () => {
      calls += 1;
      return { dates: { "2026-09-10": { disabled: true } } };
    };
    picker.source = source;
    picker.value = "2026-09-10";
    await picker.validate();
    const before = { calls, valid: picker.input.checkValidity() };
    picker.source = source;
    picker.max = "2026-12-31";
    const immediate = { calls, valid: picker.input.checkValidity() };
    await new Promise((resolve) => setTimeout(resolve, 30));
    const later = { calls, valid: picker.input.checkValidity() };
    picker.remove();
    return { before, immediate, later };
  });
  expect(state.before.valid).toBe(false);
  expect(state.immediate).toEqual({ calls: state.before.calls, valid: false });
  expect(state.later).toEqual({ calls: state.before.calls, valid: false });
});

for (const mode of ["range", "single"]) {
  test(`assigning a source checks committed dates outside the displayed month (${mode})`, async ({
    page,
  }) => {
    const sent = await page.evaluate(async (kind) => {
      const form = document.createElement("form");
      form.innerHTML =
        kind === "range"
          ? '<date-picker range><input data-range-start name="a" value="2026-03-10"><input data-range-end name="b" value="2026-05-15"></date-picker>'
          : '<date-picker value="2026-05-15"><input name="a"></date-picker>';
      document.body.append(form);
      const picker = form.querySelector("date-picker");
      picker.calendar.display = "2026-08";
      let submitted = false;
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        submitted = true;
      });
      picker.source = async ({ start, end }) => ({
        dates: start <= "2026-05-15" && "2026-05-15" <= end ? { "2026-05-15": { disabled: true } } : {},
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      form.requestSubmit();
      form.remove();
      return submitted;
    }, mode);
    expect(sent).toBe(false);
  });
}

test("replacing a source mid-load still checks both committed bounds", async ({ page }) => {
  const sent = await page.evaluate(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const form = document.createElement("form");
    form.innerHTML =
      '<date-picker range><input data-range-start name="a" value="2026-03-10"><input data-range-end name="b" value="2026-05-15"></date-picker>';
    document.body.append(form);
    const picker = form.querySelector("date-picker");
    picker.calendar.display = "2026-03";
    let submitted = false;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      submitted = true;
    });
    picker.source = (_range, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      });
    await wait(0);
    picker.source = async ({ start, end }) => {
      await wait(20);
      return {
        dates: start <= "2026-03-10" && "2026-03-10" <= end ? { "2026-03-10": { disabled: true } } : {},
      };
    };
    await wait(150);
    form.requestSubmit();
    form.remove();
    return submitted;
  });
  expect(sent).toBe(false);
});

test("checking committed dates keeps the displayed month loaded", async ({ page }) => {
  const disabled = await page.evaluate(async () => {
    const picker = document.createElement("date-picker");
    picker.setAttribute("value", "2026-05-15");
    picker.innerHTML = '<input name="displayed">';
    document.body.append(picker);
    picker.calendar.display = "2026-08";
    picker.source = async ({ start, end }) => ({
      dates: start <= "2026-08-12" && "2026-08-12" <= end ? { "2026-08-12": { disabled: true } } : {},
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const state = picker.calendar.querySelector('[data-date="2026-08-12"]').getAttribute("data-disabled");
    picker.remove();
    return state;
  });
  expect(disabled).toBe("true");
});
