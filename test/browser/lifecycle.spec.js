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

test("#1 editing a pending draft leaves the new draft uncommitted when the load ends", async ({ page }) => {
  const pending = await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    const input = document.getElementById("life-single-input");
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    // The typed commit, not the source assignment, decides that 2026-09-06
    // is a pending draft. Its month load is already gated.
    picker.source = window.__source;
    input.dispatchEvent(new Event("blur", { bubbles: true }));
    const message = input.validationMessage;
    input.value = "2026-09-07";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return message;
  });
  expect(pending).toBe("Checking date availability…");
  await settle(page);
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 20)));
  // The load only updates availability: the draft the user is still editing
  // was never committed, so nothing is applied and nothing is announced.
  const state = await snapshotSingle(page);
  expect(state).toMatchObject({ value: "", text: "2026-09-07", hidden: "", valid: false });
  expect(state.events).toEqual([]);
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
    input.dispatchEvent(new Event("blur", { bubbles: true }));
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
    input.dispatchEvent(new Event("blur", { bubbles: true }));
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
    input.dispatchEvent(new Event("blur", { bubbles: true }));
    document.getElementById("life-reset").click();
    // The load settles in the microtask window between the reset activation
    // and the deferred restore. It must update availability only, never
    // resurrect the pending draft the reset is replacing.
    window.__settle();
  });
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
    input.dispatchEvent(new Event("blur", { bubbles: true }));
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

test("#12 teardown hands back a working native field", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    picker.value = "";
    input.value = "not-a-date";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    const during = {
      valid: input.checkValidity(),
      ariaInvalid: input.getAttribute("aria-invalid"),
      placeholder: input.getAttribute("placeholder"),
      name: input.getAttribute("name"),
    };
    picker.remove();
    return {
      during,
      after: {
        valid: input.checkValidity(),
        message: input.validationMessage,
        ariaInvalid: input.getAttribute("aria-invalid"),
        placeholder: input.getAttribute("placeholder"),
        inputmode: input.getAttribute("inputmode"),
        role: input.getAttribute("role"),
        name: input.getAttribute("name"),
        hidden: picker.querySelector('input[type="hidden"]'),
        text: input.value,
      },
    };
  });
  expect(state.during.valid).toBe(false);
  expect(state.during.ariaInvalid).toBe("true");
  expect(state.during.placeholder).not.toBeNull();
  expect(state.during.name).toBeNull();
  // Connect-time name back, component validity and generated attributes gone,
  // the user's text kept.
  expect(state.after).toEqual({
    valid: true,
    message: "",
    ariaInvalid: null,
    placeholder: null,
    inputmode: null,
    role: null,
    name: "single",
    hidden: null,
    text: "not-a-date",
  });
});

test("#13 range bounds in two forms stay native with a warning", async ({ page }) => {
  const state = await page.evaluate(() => {
    const warnings = [];
    const warn = console.warn;
    console.warn = (...args) => warnings.push(args.join(" "));
    const picker = document.createElement("date-picker");
    picker.setAttribute("range", "");
    picker.innerHTML = `
      <input data-range-start name="from" value="2026-09-10" form="single-form">
      <input data-range-end name="to" value="2026-09-15" form="range-form">`;
    document.body.append(picker);
    console.warn = warn;
    const [start, end] = picker.querySelectorAll("input");
    return {
      warnings,
      names: [start.getAttribute("name"), end.getAttribute("name")],
      texts: [start.value, end.value],
      hidden: picker.querySelectorAll('input[type="hidden"]').length,
      triggers: picker.querySelectorAll("button").length,
      role: start.getAttribute("role"),
    };
  });
  expect(state.warnings).toEqual([
    "<date-picker range> bounds must belong to the same form; leaving them native",
  ]);
  expect(state).toMatchObject({
    names: ["from", "to"],
    texts: ["2026-09-10", "2026-09-15"],
    hidden: 0,
    triggers: 0,
    role: null,
  });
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

test("#15 a field disabled while pending is skipped, then re-reads the current state", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    picker.value = "2026-09-01";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    // Typed draft: validation makes it pending.
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    picker.source = window.__source;
    const pending = picker.validate();
    input.disabled = true;
    picker.min = "2026-09-10";
    window.__settle(10);
    await pending;
    await new Promise((resolve) => setTimeout(resolve, 30));
    // A disabled field is barred from validation: the load wrote nothing.
    const during = {
      hidden: picker.querySelector('input[type="hidden"]')?.value,
      ariaInvalid: input.getAttribute("aria-invalid"),
    };
    input.disabled = false;
    await new Promise((resolve) => setTimeout(resolve, 0));
    return {
      during,
      after: { valid: input.checkValidity(), message: input.validationMessage },
      value: picker.value,
      events: window.__events.slice(),
    };
  });
  expect(state.during).toEqual({ hidden: "", ariaInvalid: null });
  // Re-enabled, the draft is judged on what is known now: outside `min`.
  expect(state.after).toEqual({ valid: false, message: "Date outside the allowed range" });
  expect(state.value).toBe("2026-09-01");
  expect(state.events).toEqual([]);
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

test("#19 an application value keeps its ISO while loading and when the source refuses it", async ({
  page,
}) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    const hidden = () => picker.querySelector('input[type="hidden"]')?.value;
    picker.calendar.display = "2026-09";
    picker.source = () =>
      new Promise((resolve) => {
        window.__refuse = () => resolve({ dates: { "2026-09-15": { disabled: true } } });
      });
    window.__events.length = 0;
    picker.value = "2026-09-15";
    const loading = { hidden: hidden(), valid: input.checkValidity() };
    window.__refuse();
    await new Promise((resolve) => setTimeout(resolve, 20));
    return {
      loading,
      refused: {
        value: picker.value,
        hidden: hidden(),
        message: input.validationMessage,
        ariaInvalid: input.getAttribute("aria-invalid"),
      },
      events: window.__events.slice(1),
    };
  });
  // Trusted: the value is submitted as provided while its month loads.
  expect(state.loading).toEqual({ hidden: "2026-09-15", valid: true });
  // A load never changes what is submitted; it only reports the refusal.
  expect(state.refused).toEqual({
    value: "2026-09-15",
    hidden: "2026-09-15",
    message: "This date is unavailable",
    ariaInvalid: "true",
  });
  expect(state.events).toEqual([]);
});

test("#20 a failed load turns a pending draft invalid and is not retried", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    picker.calendar.display = "2026-09";
    let calls = 0;
    /** @type {Array<(error: Error) => void>} */
    const failures = [];
    picker.source = () =>
      new Promise((_resolve, reject) => {
        calls += 1;
        failures.push(reject);
      });
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("blur"));
    const pending = { message: input.validationMessage, ariaInvalid: input.getAttribute("aria-invalid") };
    const callsBefore = calls;
    for (const fail of failures.splice(0)) fail(new Error("backend unavailable"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    return {
      pending,
      failed: { message: input.validationMessage, ariaInvalid: input.getAttribute("aria-invalid") },
      retried: calls - callsBefore,
      value: picker.value,
    };
  });
  expect(state.pending).toEqual({ message: "Checking date availability…", ariaInvalid: null });
  expect(state.failed).toEqual({ message: "This date is unavailable", ariaInvalid: "true" });
  expect(state.retried).toBe(0);
  expect(state.value).toBe("2026-09-01");
});

test("#21 a date outside min is refused at once, without a load", async ({ page }) => {
  const state = await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    picker.calendar.display = "2026-09";
    picker.min = "2026-09-10";
    let calls = 0;
    picker.source = () => {
      calls += 1;
      return new Promise(() => {});
    };
    const callsBefore = calls;
    input.value = "2026-09-03";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("blur"));
    return { message: input.validationMessage, calls: calls - callsBefore };
  });
  expect(state).toEqual({ message: "Date outside the allowed range", calls: 0 });
});

test("#22 range validate() waits for two unknown months, one at a time", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("life-range");
    const start = document.getElementById("life-start");
    const end = document.getElementById("life-end");
    picker.calendar.display = "2026-09";
    picker.source = window.__source;
    window.__events.length = 0;
    start.value = "2026-09-12";
    start.dispatchEvent(new Event("input", { bubbles: true }));
    end.value = "2026-11-20";
    end.dispatchEvent(new Event("input", { bubbles: true }));
    const result = picker.validate();
    const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
    await tick();
    const inFlight = window.__pending.length;
    window.__settle(1);
    await tick();
    const afterFirst = { range: picker.range, inFlight: window.__pending.length };
    window.__settle(1);
    return { inFlight, afterFirst, valid: await result, range: picker.range, calls: window.__calls };
  });
  // The calendar runs one load at a time: November is requested only once
  // September has settled, so neither load cancels the other.
  expect(state.inFlight).toBe(1);
  expect(state.afterFirst).toEqual({ range: { start: "2026-09-12", end: "2026-09-15" }, inFlight: 1 });
  expect(state.valid).toBe(true);
  expect(state.range).toEqual({ start: "2026-09-12", end: "2026-11-20" });
});

test("#23 an unparsable authored value is kept as a draft and judged by the connection validation", async ({
  page,
}) => {
  const state = await page.evaluate(async () => {
    const picker = document.createElement("date-picker");
    picker.setAttribute("locale", "en-CA");
    picker.innerHTML = '<input name="draft" value="garbage">';
    const events = [];
    picker.addEventListener("valuechange", (event) => events.push(event.detail.value));
    document.getElementById("single-form").append(picker);
    const input = picker.querySelector("input:not([type=hidden])");
    const hidden = picker.querySelector('input[type="hidden"][name="draft"]');
    const snapshot = () => ({
      text: input.value,
      value: picker.value,
      hidden: hidden.value,
      message: input.validationMessage,
      ariaInvalid: input.getAttribute("aria-invalid"),
    });
    const connected = snapshot();
    const valid = await picker.validate();
    const validated = snapshot();
    // Editing ends the failure announcement; the gate holds until a commit.
    input.value = "2026-09";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const editing = snapshot();
    input.value = "2026-09-12";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return {
      invalidDate: picker.messages.invalidDate,
      connected,
      valid,
      validated,
      editing,
      fixed: snapshot(),
      events,
    };
  });
  // Kept like typed text, then committed by the connection validation: no
  // ISO, the gate holds and the failure is announced.
  expect(state.connected).toEqual({
    text: "garbage",
    value: "",
    hidden: "",
    message: state.invalidDate,
    ariaInvalid: "true",
  });
  expect(state.valid).toBe(false);
  expect(state.validated).toEqual(state.connected);
  expect(state.editing).toMatchObject({
    value: "",
    hidden: "",
    message: state.invalidDate,
    ariaInvalid: null,
  });
  expect(state.fixed).toEqual({
    text: "2026-09-12",
    value: "2026-09-12",
    hidden: "2026-09-12",
    message: "",
    ariaInvalid: null,
  });
  expect(state.events).toEqual(["2026-09-12"]);
});

test("#24 a value assigned by a valuechange listener is the last word after a grid pick", async ({
  page,
}) => {
  const state = await page.evaluate(async () => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    const log = [];
    picker.addEventListener("valuechange", (event) => {
      log.push(["valuechange", event.detail.value]);
      if (event.detail.value === "2026-09-20") picker.value = "2026-09-25";
    });
    input.addEventListener("change", () => log.push(["change", picker.value]));
    // The popup calendar is internal: it emits no selection notification.
    picker.calendar.addEventListener("datechange", () => log.push(["datechange"]));
    picker.calendar.display = "2026-09";
    picker.show();
    await new Promise((resolve) => setTimeout(resolve, 30));
    picker.querySelector('.dp-day[data-date="2026-09-20"]').click();
    await new Promise((resolve) => setTimeout(resolve, 30));
    return {
      log,
      value: picker.value,
      text: input.value,
      hidden: picker.querySelector('input[type="hidden"]').value,
      calendar: picker.calendar.value,
      selected: [...picker.querySelectorAll('.dp-day[aria-selected="true"]')].map(
        (cell) => cell.dataset.date,
      ),
    };
  });
  expect(state.log).toEqual([
    ["valuechange", "2026-09-20"],
    ["valuechange", "2026-09-25"],
    ["change", "2026-09-25"],
  ]);
  expect(state).toMatchObject({
    value: "2026-09-25",
    text: "2026-09-25",
    hidden: "2026-09-25",
    calendar: "2026-09-25",
    selected: ["2026-09-25"],
  });
});

test("#25 the picker owns aria-invalid from connect", async ({ page }) => {
  const state = await page.evaluate(async () => {
    const picker = document.createElement("date-picker");
    picker.setAttribute("locale", "en-CA");
    picker.innerHTML = '<input name="owned" value="2026-09-12" aria-invalid="true">';
    document.getElementById("single-form").append(picker);
    await picker.validate();
    const input = picker.querySelector("input:not([type=hidden])");
    return { ariaInvalid: input.getAttribute("aria-invalid"), valid: input.checkValidity() };
  });
  // A valid value: the authored marker is replaced by the picker's own state.
  expect(state).toEqual({ ariaInvalid: null, valid: true });
});

/** Install an input outside every picker, a target for listener focus moves. */
const addOutside = (page) =>
  page.evaluate(() => {
    const outside = document.createElement("input");
    outside.id = "outside";
    document.body.append(outside);
  });

const activeId = (page) =>
  page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    return document.activeElement?.id || document.activeElement?.localName;
  });

test("#26 a single pick notifies once the popup is closed; a listener's focus move is kept", async ({
  page,
}) => {
  await addOutside(page);
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.calendar.display = "2026-09";
    window.__log = [];
    picker.addEventListener("valuechange", () => {
      window.__log.push(["valuechange", picker.open]);
      document.getElementById("outside").focus();
    });
    picker.addEventListener("close", () => window.__log.push(["close", picker.value]));
    picker.show();
  });
  await page.click('#life-single .dp-day[data-date="2026-09-20"]');
  expect(await activeId(page)).toBe("outside");
  // The operation is final before anyone hears about it: closed, valued.
  // The popup's change is announced first, then the value's.
  expect(await page.evaluate(() => window.__log)).toEqual([
    ["close", "2026-09-20"],
    ["valuechange", false],
  ]);
});

test("#27 a single pick listener can reopen the popup", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.calendar.display = "2026-09";
    picker.show();
    window.__log = [];
    for (const type of ["open", "close"]) picker.addEventListener(type, () => window.__log.push(type));
    picker.addEventListener("valuechange", () => picker.show(), { once: true });
  });
  await page.click('#life-single .dp-day[data-date="2026-09-20"]');
  const state = await page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const picker = document.getElementById("life-single");
    return {
      open: picker.open,
      value: picker.value,
      focusInPanel: Boolean(document.activeElement?.closest(".dp-picker-panel")),
      log: window.__log,
    };
  });
  // The pick's `close` comes before the listener's `open`: the sequence ends
  // in the state the picker is in.
  expect(state).toEqual({ open: true, value: "2026-09-20", focusInPanel: true, log: ["close", "open"] });
});

test("#28 a range pick notifies with the popup in its final state", async ({ page }) => {
  await addOutside(page);
  await page.evaluate(() => {
    const picker = document.getElementById("life-range");
    picker.range = { start: "", end: "" };
    window.__log = [];
    picker.addEventListener("rangechange", (event) => {
      window.__log.push([event.detail.start, event.detail.end, picker.open]);
      if (event.detail.end) document.getElementById("outside").focus();
    });
    picker.addEventListener("close", () => window.__log.push("close"));
    picker.show({ endpoint: "start" });
    // An empty range opens on today's month.
    picker.calendar.display = "2026-09";
  });
  // The first pick keeps the popup open for the end; the second completes it.
  await page.click('#life-range .dp-day[data-date="2026-09-12"]');
  await page.click('#life-range .dp-day[data-date="2026-09-18"]');
  expect(await activeId(page)).toBe("outside");
  expect(await page.evaluate(() => window.__log)).toEqual([
    ["2026-09-12", "", true],
    "close",
    ["2026-09-12", "2026-09-18", false],
  ]);
});

test("#29 a typed range commit reports its order error before notifying", async ({ page }) => {
  const state = await page.evaluate(() => {
    const picker = document.getElementById("life-range");
    const end = document.getElementById("life-end");
    picker.range = { start: "2026-09-10", end: "2026-09-15" };
    let seen = null;
    picker.addEventListener("rangechange", () => {
      seen = { valid: end.checkValidity(), message: end.validationMessage };
    });
    end.value = "2026-09-05";
    end.dispatchEvent(new Event("input", { bubbles: true }));
    end.dispatchEvent(new Event("change", { bubbles: true }));
    return { seen, expected: picker.messages.rangeOrderEnd };
  });
  expect(state.seen).toEqual({ valid: false, message: state.expected });
});

test("#30 a close listener's value write is the last valuechange", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.calendar.display = "2026-09";
    window.__values = [];
    picker.addEventListener("valuechange", (event) => window.__values.push(event.detail.value));
    picker.addEventListener(
      "close",
      () => {
        picker.value = "2026-09-21";
      },
      { once: true },
    );
    picker.show();
  });
  await page.click('#life-single .dp-day[data-date="2026-09-20"]');
  const state = await page.evaluate(() => ({
    values: window.__values,
    value: document.getElementById("life-single").value,
  }));
  // The pick's notification is superseded by the listener's write: never
  // dispatched after it.
  expect(state.value).toBe("2026-09-21");
  expect(state.values).toEqual(["2026-09-21"]);
});

test("#31 a close listener's range write is the last rangechange", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-range");
    picker.range = { start: "", end: "" };
    window.__ranges = [];
    picker.addEventListener("rangechange", (event) =>
      window.__ranges.push([event.detail.start, event.detail.end]),
    );
    picker.show({ endpoint: "start" });
    picker.calendar.display = "2026-09";
  });
  await page.click('#life-range .dp-day[data-date="2026-09-12"]');
  await page.evaluate(() => {
    const picker = document.getElementById("life-range");
    picker.addEventListener(
      "close",
      () => {
        picker.range = { start: "2026-09-01", end: "2026-09-02" };
      },
      { once: true },
    );
  });
  await page.click('#life-range .dp-day[data-date="2026-09-18"]');
  const state = await page.evaluate(() => ({
    ranges: window.__ranges,
    range: document.getElementById("life-range").range,
  }));
  expect(state.range).toEqual({ start: "2026-09-01", end: "2026-09-02" });
  expect(state.ranges.at(-1)).toEqual(["2026-09-01", "2026-09-02"]);
  expect(state.ranges).toEqual([
    ["2026-09-12", ""],
    ["2026-09-01", "2026-09-02"],
  ]);
});

test("#32 a superseded range validation cannot cancel the newly opened month", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const picker = document.getElementById("life-range");
    picker.calendar.display = "2026-09";
    picker.source = window.__source;
    window.__settle();
    await picker.validate();
    picker.range = { start: "2027-01-15", end: "2027-03-15" };
    const validation = picker.validate();
    picker.range = { start: "2027-06-15", end: "2027-06-16" };
    picker.show({ endpoint: "start", moveFocus: false });
    // Let January's abort propagate while June is still loading.
    await new Promise((resolve) => setTimeout(resolve, 0));
    window.__settle(10);
    await validation;
    return {
      calls: window.__calls,
      display: picker.calendar.display,
      accepted: picker.calendar.activateDate("2027-06-15"),
    };
  });
  // September, January, June. The obsolete March load must never start.
  expect(result).toEqual({ calls: 3, display: "2027-06", accepted: true });
  expect((await snapshotRange(page)).hidden).toEqual(["2027-06-15", "2027-06-16"]);
});

test("#33 retyping a refused application date cannot bypass native validation", async ({ page }) => {
  await page.evaluate(async () => {
    const picker = document.getElementById("life-single");
    picker.source = async () => ({ dates: { "2026-09-01": { disabled: true } } });
    await picker.validate();
  });
  const input = page.locator("#life-single-input");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await input.fill("");
  await input.pressSequentially("20260901");
  await input.press("Tab");
  const submitted = await input.evaluate((field) => {
    let sent = false;
    field.form.addEventListener("submit", (event) => {
      event.preventDefault();
      sent = true;
    });
    field.form.requestSubmit();
    return sent;
  });
  expect(submitted).toBe(false);
  expect(await snapshotSingle(page)).toEqual({
    value: "2026-09-01",
    text: "2026-09-01",
    hidden: "2026-09-01",
    valid: false,
    events: [],
  });
  await expect(input).toHaveAttribute("aria-invalid", "true");
});

test("#34 reset listeners see final validity and keep their chosen month", async ({ page }) => {
  const results = await page.evaluate(async () => {
    const results = [];
    for (const id of ["life-single", "life-range"]) {
      const picker = document.getElementById(id);
      const range = picker.hasAttribute("range");
      const form = picker.closest("form");
      if (range) picker.range = { start: "2026-10-10", end: "2026-10-15" };
      else picker.value = "2026-10-10";
      picker.isDateDisabled = (date) => date.startsWith("2026-09");
      const validity = [];
      picker.addEventListener(range ? "rangechange" : "valuechange", () => {
        validity.push(form.checkValidity());
        picker.calendar.display = "2027-01";
      });
      form.reset();
      await new Promise((resolve) => setTimeout(resolve, 10));
      results.push({ validity, display: picker.calendar.display });
    }
    return results;
  });
  expect(results).toEqual([
    { validity: [false], display: "2027-01" },
    { validity: [false], display: "2027-01" },
  ]);
});

test("#35 navigating to a month being prefetched paints its availability", async ({ page }) => {
  await page.evaluate(async () => {
    const calendar = document.getElementById("life-cal");
    calendar.source = window.__source;
    window.__settle();
    await calendar.ensureDate("2026-09-15");
    const load = calendar.ensureDate("2026-12-15");
    calendar.display = "2026-12";
    window.__pending.shift()({ dates: { "2026-12-15": { disabled: true, description: "Closed" } } });
    await load;
  });
  const day = page.locator('#life-cal [data-date="2026-12-15"]');
  await expect(day).toHaveAttribute("aria-disabled", "true");
  await expect(day).toHaveAccessibleName(/Closed/);
});

test("#36 changing the month label style leaves the draft uncommitted", async ({ page }) => {
  const input = page.locator("#life-single-input");
  await input.fill("2026-09-17");
  await page.evaluate(() => {
    document.getElementById("life-single").monthFormat = "short";
  });
  await expect(input).toBeFocused();
  expect(await snapshotSingle(page)).toEqual({
    value: "2026-09-01",
    text: "2026-09-17",
    hidden: "",
    valid: false,
    events: [],
  });
  await input.blur();
  expect((await snapshotSingle(page)).hidden).toBe("2026-09-17");
});

test("#37 reselecting the same bound replaces an invalid draft without a range change", async ({ page }) => {
  const end = page.locator("#life-end");
  await end.fill("2026-09-66");
  await end.press("Tab");
  await expect(end).toHaveAttribute("aria-invalid", "true");
  await page.click('#life-range [data-date="2026-09-15"]');
  expect(await snapshotRange(page)).toEqual({
    range: { start: "2026-09-10", end: "2026-09-15" },
    texts: ["2026-09-10", "2026-09-15"],
    hidden: ["2026-09-10", "2026-09-15"],
    valid: [true, true],
    events: [],
  });
});

test("#38 an outside-month click keeps focus moved by a datechange listener", async ({ page }) => {
  await page.evaluate(() => {
    document.getElementById("life-cal").addEventListener("datechange", () => {
      document.getElementById("life-reset").focus();
    });
  });
  await page.click('#life-cal [data-date="2026-08-31"]');
  await expect(page.locator("#life-reset")).toBeFocused();
});

test("#39 validation still loads the end month when only the day changes", async ({ page }) => {
  const valid = await page.evaluate(async () => {
    const picker = document.getElementById("life-range");
    picker.calendar.display = "2026-09";
    picker.source = (range, context) => {
      const { start, end } = range;
      if (start <= "2027-01-15" && end >= "2027-01-15") return window.__source(range, context);
      if (start <= "2027-03-16" && end >= "2027-03-16")
        return { dates: { "2027-03-16": { disabled: true } } };
      return {};
    };
    await picker.validate();
    picker.range = { start: "2027-01-15", end: "2027-03-15" };
    const validation = picker.validate();
    picker.range = { start: "2027-01-15", end: "2027-03-16" };
    window.__settle();
    return validation;
  });
  expect(valid).toBe(false);
  expect(await snapshotRange(page)).toMatchObject({
    range: { start: "2027-01-15", end: "2027-03-16" },
    hidden: ["2027-01-15", "2027-03-16"],
    valid: [true, false],
  });
});

test("#40 a constraint change leaves an editing draft uncommitted", async ({ page }) => {
  const input = page.locator("#life-single-input");
  await page.evaluate(() => {
    document.getElementById("life-single").value = "2026-09-10";
    window.__events.length = 0;
  });
  await input.fill("2026-09-12");
  await page.evaluate(() => {
    document.getElementById("life-single").min = "2026-09-01";
  });
  expect(await snapshotSingle(page)).toEqual({
    value: "2026-09-10",
    text: "2026-09-12",
    hidden: "",
    valid: false,
    events: [],
  });
  await expect(input).toBeFocused();
  await input.blur();
  expect((await snapshotSingle(page)).value).toBe("2026-09-12");
});

test("#41 assigning a source leaves an editing draft uncommitted", async ({ page }) => {
  const input = page.locator("#life-single-input");
  await input.fill("2026-09-12");
  await page.evaluate(() => {
    document.getElementById("life-single").source = window.__source;
  });
  expect(await snapshotSingle(page)).toMatchObject({
    value: "2026-09-01",
    text: "2026-09-12",
    hidden: "",
    events: [],
  });
  await settle(page);
  expect(await snapshotSingle(page)).toMatchObject({
    value: "2026-09-01",
    text: "2026-09-12",
    hidden: "",
    events: [],
  });
});

test("#42 a browser-initiated cancelled reset restores nothing", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "2026-09-12";
    window.__events.length = 0;
    document
      .getElementById("single-form")
      .addEventListener("reset", (event) => event.preventDefault(), { once: true });
  });
  await page.click("#life-reset");
  await page.waitForTimeout(50);
  expect(await snapshotSingle(page)).toMatchObject({
    value: "2026-09-12",
    text: "2026-09-12",
    hidden: "2026-09-12",
    events: [],
  });
});

test("#43 a value assigned after form.reset() wins over the deferred restore", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "2026-09-20";
    document.getElementById("single-form").reset();
    picker.value = "2026-09-12";
  });
  await page.waitForTimeout(30);
  expect(await snapshotSingle(page)).toMatchObject({
    value: "2026-09-12",
    text: "2026-09-12",
    hidden: "2026-09-12",
  });
});

test("#44 a value assigned in a reset listener is reapplied after native restoration", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    picker.value = "2026-09-20";
    window.__events.length = 0;
    document.getElementById("single-form").addEventListener(
      "reset",
      () => {
        picker.value = "2026-09-12";
      },
      { once: true },
    );
    document.getElementById("single-form").reset();
  });
  await page.waitForTimeout(30);
  expect(await snapshotSingle(page)).toMatchObject({
    value: "2026-09-12",
    text: "2026-09-12",
    hidden: "2026-09-12",
    events: [["valuechange", "2026-09-12"]],
  });
});

test("#45 a range assigned after form.reset() is reapplied atomically", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-range");
    picker.range = { start: "2026-09-20", end: "2026-09-25" };
    window.__events.length = 0;
    document.getElementById("range-form").reset();
    picker.range = { start: "2026-09-12", end: "2026-09-18" };
  });
  await page.waitForTimeout(30);
  expect(await snapshotRange(page)).toMatchObject({
    range: { start: "2026-09-12", end: "2026-09-18" },
    texts: ["2026-09-12", "2026-09-18"],
    hidden: ["2026-09-12", "2026-09-18"],
    events: [["rangechange", "2026-09-12", "2026-09-18"]],
  });
});

test("#46 a second cancelled reset preserves the revalidation interrupted by the first", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    const form = document.getElementById("single-form");
    picker.value = "";
    picker.calendar.display = "2026-09";
    window.__events.length = 0;
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    picker.source = window.__source;
    input.dispatchEvent(new Event("blur", { bubbles: true }));
    form.addEventListener("reset", (event) => event.preventDefault());
    picker.calendar.addEventListener("dateloadend", () => form.reset(), { once: true });
    form.reset();
    window.__settle();
  });
  await page.waitForTimeout(30);
  expect(await snapshotSingle(page)).toMatchObject({
    value: "2026-09-06",
    text: "2026-09-06",
    hidden: "2026-09-06",
    valid: true,
    events: [["valuechange", "2026-09-06"]],
  });
});

test("#47 a failed load during a cancelled reset still marks the draft unavailable", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    const input = document.getElementById("life-single-input");
    const form = document.getElementById("single-form");
    picker.value = "";
    picker.calendar.display = "2026-09";
    input.value = "2026-09-06";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    let rejectLoad;
    picker.source = () =>
      new Promise((_resolve, reject) => {
        rejectLoad = reject;
      });
    input.dispatchEvent(new Event("blur", { bubbles: true }));
    form.addEventListener("reset", (event) => event.preventDefault(), { once: true });
    form.reset();
    rejectLoad(new Error("offline"));
  });
  await page.waitForTimeout(30);
  const state = await page.evaluate(() => {
    const input = document.getElementById("life-single-input");
    return {
      valid: input.checkValidity(),
      message: input.validationMessage,
      hidden: document.querySelector('#life-single input[type="hidden"][name="single"]')?.value,
    };
  });
  expect(state).toEqual({ valid: false, message: "This date is unavailable", hidden: "" });
});

test("#48 an accepted reset followed by a cancelled reset still restores the default", async ({ page }) => {
  await page.evaluate(() => {
    const picker = document.getElementById("life-single");
    const form = document.getElementById("single-form");
    picker.value = "2026-09-20";
    let count = 0;
    form.addEventListener("reset", (event) => {
      count += 1;
      if (count === 2) event.preventDefault();
    });
    form.reset();
    form.reset();
  });
  await page.waitForTimeout(30);
  expect(await snapshotSingle(page)).toMatchObject({
    value: "2026-09-01",
    text: "2026-09-01",
    hidden: "2026-09-01",
    valid: true,
  });
});

test("#49 a failed committed draft stays terminal until validate()", async ({ page }) => {
  const input = page.locator("#life-single-input");
  await page.evaluate(() => {
    document.getElementById("life-single").max = "2026-09-10";
    window.__events.length = 0;
  });
  await input.fill("2026-09-12");
  await input.blur();

  await page.evaluate(() => {
    document.getElementById("life-single").max = "2026-09-30";
  });
  expect(await snapshotSingle(page)).toMatchObject({
    value: "2026-09-01",
    text: "2026-09-12",
    hidden: "",
    valid: false,
    events: [],
  });

  await page.evaluate(() => document.getElementById("life-single").validate());
  expect(await snapshotSingle(page)).toMatchObject({
    value: "2026-09-12",
    text: "2026-09-12",
    hidden: "2026-09-12",
    valid: true,
    events: [["valuechange", "2026-09-12"]],
  });
});
