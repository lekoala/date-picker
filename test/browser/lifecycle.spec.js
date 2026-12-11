import { expect, test } from "@playwright/test";

/**
 * Transition harness: an operation suspends on a controlled source promise,
 * a newer state change lands, then the old operation settles. Every case
 * checks the same four outputs: canonical value, visible text, hidden ISO and
 * emitted events (plus validity when the case is about constraints).
 */

const snapshotSingle = (page) =>
  page.evaluate(() => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    return {
      value: picker.value,
      text: input.value,
      hidden: picker.querySelector('input[type="hidden"][name="single"]')?.value ?? null,
      valid: input.checkValidity(),
      events: window.__events.slice(),
    };
  });

const snapshotRange = (page) =>
  page.evaluate(() => {
    const picker = document.getElementById("life-range");
    const start = document.getElementById("life-start");
    const end = document.getElementById("life-end");
    return {
      range: picker.range,
      texts: [start.value, end.value],
      hidden: [
        picker.querySelector('input[type="hidden"][name="start"]')?.value ?? null,
        picker.querySelector('input[type="hidden"][name="end"]')?.value ?? null,
      ],
      valid: [start.checkValidity(), end.checkValidity()],
      events: window.__events.slice(),
    };
  });

const settle = (page) => page.evaluate(() => window.__settle(10));

test.beforeEach(async ({ page }) => {
  await page.goto("/test/fixtures/lifecycle.html");
});

test("#1 a newer typed date supersedes a pending commit", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    const input = document.getElementById("life-single-input");
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    // Setting the source clears the month cache, starts a gated load and
    // revalidates: the commit of 2026-09-06 is now suspended on it.
    picker.source = window.__source;
    input.value = "2026-09-07";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle(page);
  await expect
    .poll(() => page.evaluate(() => document.getElementById("life-single").value))
    .toBe("2026-09-07");
  const state = await snapshotSingle(page);
  expect(state).toMatchObject({ text: "2026-09-07", hidden: "2026-09-07", valid: true });
  expect(state.events).toEqual([["valuechange", "2026-09-07"]]);
});

test("#2 a programmatic value supersedes a pending commit", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    const input = document.getElementById("life-single-input");
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    picker.source = window.__source;
    picker.value = "2026-09-20";
  });
  await settle(page);
  await expect
    .poll(() => page.evaluate(() => document.getElementById("life-single").value))
    .toBe("2026-09-20");
  const state = await snapshotSingle(page);
  expect(state).toMatchObject({ text: "2026-09-20", hidden: "2026-09-20", valid: true });
  expect(state.events).toEqual([["valuechange", "2026-09-20"]]);
});

test("#3 a grid pick on a month still loading is ignored and never replayed", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "2026-09-06";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    picker.source = window.__source;
    picker.show({ moveFocus: false });
    document.querySelector('#life-single .dp-day[data-date="2026-09-12"]').click();
    picker.hide();
  });
  await settle(page);
  const state = await snapshotSingle(page);
  expect(state).toMatchObject({ value: "2026-09-06", text: "2026-09-06", hidden: "2026-09-06" });
  expect(state.events).toEqual([]);
});

test("#4 a range pick ignored on a loading month never lands on the other bound", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-range");
    picker.range = { start: "2026-09-10", end: "" };
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    picker.source = window.__source;
    picker.show({ endpoint: "start", moveFocus: false });
    document.querySelector('#life-range .dp-day[data-date="2026-09-12"]').click();
    document.getElementById("life-end").focus();
  });
  await settle(page);
  const state = await snapshotRange(page);
  expect(state.range).toEqual({ start: "2026-09-10", end: "" });
  expect(state.texts).toEqual(["2026-09-10", ""]);
  expect(state.events).toEqual([]);
});

test("#5 a constraint change wins over a pending commit", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    const input = document.getElementById("life-single-input");
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    picker.source = window.__source;
    picker.min = "2026-09-10";
  });
  await settle(page);
  const state = await snapshotSingle(page);
  expect(state).toMatchObject({ value: "", text: "2026-09-06", hidden: "", valid: false });
  expect(state.events).toEqual([]);
});

test("#6 a form reset wins over a pending commit", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    const input = document.getElementById("life-single-input");
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    picker.source = window.__source;
    document.getElementById("life-reset").click();
  });
  await settle(page);
  await expect
    .poll(() => page.evaluate(() => document.getElementById("life-single").value))
    .toBe("2026-09-01");
  const state = await snapshotSingle(page);
  expect(state).toMatchObject({ text: "2026-09-01", hidden: "2026-09-01" });
  expect(state.events).toEqual([["valuechange", "2026-09-01"]]);
});

test("#7 a reconnected picker never resumes the old session", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    const input = document.getElementById("life-single-input");
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    picker.source = window.__source;
    // Reconnect rebuilds controllers and aborts the pending session.
    const parent = picker.parentNode;
    const next = picker.nextSibling;
    picker.remove();
    parent.insertBefore(picker, next);
    // The rebuilt instance reads the live text as its initial value; from here
    // on, only the programmatic value may be announced.
    window.__events.length = 0;
    picker.value = "2026-09-20";
  });
  await settle(page);
  await expect
    .poll(() => page.evaluate(() => document.getElementById("life-single").value))
    .toBe("2026-09-20");
  const state = await snapshotSingle(page);
  expect(state).toMatchObject({ text: "2026-09-20", hidden: "2026-09-20" });
  expect(state.events).toEqual([["valuechange", "2026-09-20"]]);
});

test("#8 a range pick ignored on a loading month is not replayed after close", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-range");
    picker.range = { start: "2026-09-10", end: "" };
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    picker.source = window.__source;
    picker.show({ endpoint: "start", moveFocus: false });
    document.querySelector('#life-range .dp-day[data-date="2026-09-12"]').click();
    picker.hide();
  });
  await settle(page);
  const state = await snapshotRange(page);
  expect(state.range).toEqual({ start: "2026-09-10", end: "" });
  expect(state.events).toEqual([]);
});

test("#9 a stale load cleanup cannot clear a newer same-month load", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const calendar = document.getElementById("life-cal");
    window.__calls = 0;
    window.__pending.length = 0;
    const source = (range, context) => window.__source(range, context);
    calendar.source = source; // call 1, pending
    // Reconnect: render() starts call 2 for the same month.
    const parent = calendar.parentNode;
    const next = calendar.nextSibling;
    calendar.remove();
    parent.insertBefore(calendar, next);
    // Let the aborted call's finally run.
    await Promise.resolve();
    await Promise.resolve();
    const pending = calendar.ensureDate("2026-09-10");
    const callsBeforeSettle = window.__calls;
    window.__settle(10);
    return { callsBeforeSettle, ok: await pending };
  });
  // The in-flight load must be reused, not aborted and restarted.
  expect(state).toEqual({ callsBeforeSettle: 2, ok: true });
});

test("#10 disabling the field during a pending user commit drops the commit", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    const input = document.getElementById("life-single-input");
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    picker.source = window.__source;
    // User commit (blur) suspends on the gated source.
    input.dispatchEvent(new Event("blur", { bubbles: true }));
    input.disabled = true;
  });
  await settle(page);
  const state = await snapshotSingle(page);
  expect(state).toMatchObject({ value: "", hidden: "" });
  expect(state.events).toEqual([]);
});

test("#11 explicit validate() still applies on a readonly field", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    const input = document.getElementById("life-single-input");
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    picker.source = window.__source;
    input.readOnly = true;
    void picker.validate();
  });
  await settle(page);
  await expect
    .poll(() => page.evaluate(() => document.getElementById("life-single").value))
    .toBe("2026-09-06");
  const state = await snapshotSingle(page);
  expect(state).toMatchObject({ hidden: "2026-09-06", valid: true });
  expect(state.events).toEqual([["valuechange", "2026-09-06"]]);
});

test("#12 teardown restores native fallback: validity, placeholder and inputmode", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    picker.value = "";
    input.value = "not-a-date";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    const during = { valid: input.checkValidity(), placeholder: input.getAttribute("placeholder") };
    picker.remove();
    return {
      during,
      after: {
        valid: input.checkValidity(),
        message: input.validationMessage,
        placeholder: input.getAttribute("placeholder"),
        inputmode: input.getAttribute("inputmode"),
        name: input.getAttribute("name"),
      },
    };
  });
  expect(state.during.valid).toBe(false);
  expect(state.after.valid).toBe(true);
  expect(state.after.message).toBe("");
  expect(state.after.placeholder).toBeNull();
  expect(state.after.inputmode).toBeNull();
  expect(state.after.name).toBe("single");
});

test("#13 resetting only the end bound's form restores only that bound", async ({ page }) => {
  await page.evaluate(async () => {
    const picker = document.getElementById("life-range");
    window.__events.length = 0;
    picker.range = { start: "2026-09-10", end: "2026-09-25" };
    // Move the end field into the other form, then reset that form.
    document.getElementById("life-end").setAttribute("form", "single-form");
    await new Promise((resolve) => setTimeout(resolve, 50));
    document.getElementById("life-reset").click();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  const state = await snapshotRange(page);
  expect(state.range).toEqual({ start: "2026-09-10", end: "2026-09-15" });
  expect(state.texts[1]).toBe("2026-09-15");
  expect(state.hidden).toEqual(["2026-09-10", "2026-09-15"]);
});

test("#14 a cancelled reset restores no range bound", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("life-range");
    picker.range = { start: "2026-09-10", end: "2026-09-25" };
    document.getElementById("life-end").value = "25/09/2026";
    const form = document.getElementById("range-form");
    form.addEventListener("reset", (event) => event.preventDefault(), { once: true });
    document.getElementById("life-range-reset").click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { range: picker.range, endText: document.getElementById("life-end").value };
  });
  expect(state.range).toEqual({ start: "2026-09-10", end: "2026-09-25" });
  expect(state.endText).toBe("25/09/2026");
});

test("#15 disabling during a pending non-user validation writes no hidden or validity", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    picker.value = "2026-09-01";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    // Direct text write: the hidden ISO still holds the canonical value.
    input.value = "2026-09-06";
    picker.source = window.__source;
    const pending = picker.validate();
    input.disabled = true;
    picker.min = "2026-09-10";
    window.__settle(10);
    await pending;
    await new Promise((resolve) => setTimeout(resolve, 30));
    const during = {
      hidden: picker.querySelector('input[type="hidden"]')?.value,
      ariaInvalid: input.getAttribute("aria-invalid"),
      message: input.validationMessage,
    };
    input.disabled = false;
    return { during, validAfterEnable: input.checkValidity(), value: picker.value };
  });
  expect(state.during.hidden).toBe("2026-09-01");
  expect(state.during.ariaInvalid).toBeNull();
  expect(state.validAfterEnable).toBe(true);
  expect(state.value).toBe("2026-09-01");
});

test("#16 a stale range validate writes no validity after reconnect", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("life-range");
    const start = document.getElementById("life-start");
    const end = document.getElementById("life-end");
    window.__pending.length = 0;
    picker.range = { start: "2026-09-10", end: "2026-09-15" };
    picker.calendar.display = "2026-09";
    picker.source = window.__source;
    start.value = "2026-09-20";
    start.dispatchEvent(new Event("input", { bubbles: true }));
    const pending = picker.validate(); // suspends on the pending source
    const parent = picker.parentNode;
    const next = picker.nextSibling;
    picker.remove();
    parent.insertBefore(picker, next);
    // Count only writes made after the rebuild.
    const writes = [];
    for (const [name, input] of [
      ["start", start],
      ["end", end],
    ]) {
      const original = input.setCustomValidity.bind(input);
      input.setCustomValidity = (message) => {
        writes.push([name, message]);
        original(message);
      };
    }
    const result = await pending;
    return { writes, result };
  });
  expect(state.writes).toEqual([]);
  expect(state.result).toBe(false);
});

test("#17 teardown removes aria-invalid even when the validity message was cleared externally", async ({
  page,
}) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    picker.value = "";
    input.value = "not-a-date";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    const during = { ariaInvalid: input.getAttribute("aria-invalid"), valid: input.checkValidity() };
    // The application clears the custom validity itself before disconnect.
    input.setCustomValidity("");
    picker.remove();
    return {
      during,
      after: { ariaInvalid: input.getAttribute("aria-invalid"), valid: input.checkValidity() },
    };
  });
  expect(state.during).toEqual({ ariaInvalid: "true", valid: false });
  expect(state.after).toEqual({ ariaInvalid: null, valid: true });
});

test("#18 resetting one bound's form does not commit the other bound's draft", async ({ page }) => {
  await page.evaluate(async () => {
    const picker = document.getElementById("life-range");
    window.__events.length = 0;
    picker.range = { start: "2026-09-10", end: "2026-09-25" };
    const start = document.getElementById("life-start");
    start.value = "2026-09-20";
    start.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("life-end").setAttribute("form", "single-form");
    await new Promise((resolve) => setTimeout(resolve, 50));
    document.getElementById("life-reset").click();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  const state = await snapshotRange(page);
  expect(state.range).toEqual({ start: "2026-09-10", end: "2026-09-15" });
  expect(state.texts).toEqual(["2026-09-20", "2026-09-15"]);
  expect(state.hidden).toEqual(["", "2026-09-15"]);
});
