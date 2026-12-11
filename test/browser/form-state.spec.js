import { expect, test } from "@playwright/test";

test.describe("form lifecycle and ownership", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/test/fixtures/form-state.html");
  });

  test("form reset restores the canonical default", async ({ page }) => {
    await page.evaluate(() => {
      document.getElementById("reset-picker").value = "2026-09-20";
    });
    await expect(page.locator("#reset-picker")).toHaveAttribute("value", "2026-09-20");
    await page.click("#reset-btn");
    await expect(page.locator("#reset-picker")).toHaveAttribute("value", "2026-09-06");
    await expect(page.locator("#reset-date")).toHaveValue("06/09/2026");
    await expect(page.locator('#reset-picker input[type="hidden"][name="date"]')).toHaveValue("2026-09-06");
  });

  test("form reset after a locale change keeps the default date", async ({ page }) => {
    await page.evaluate(() => {
      document.getElementById("reset-picker").locale = "en-US";
    });
    await expect(page.locator("#reset-date")).toHaveValue("09/06/2026");
    await page.click("#reset-btn");
    await expect(page.locator("#reset-picker")).toHaveAttribute("value", "2026-09-06");
    await expect(page.locator("#reset-date")).toHaveValue("09/06/2026");
  });

  test("an initial value outside min is reported on connection", async ({ page }) => {
    const result = await page.evaluate(async () => {
      const picker = document.createElement("date-picker");
      picker.setAttribute("value", "2026-09-06");
      picker.setAttribute("min", "2026-09-20");
      picker.innerHTML = '<input name="early">';
      document.body.append(picker);
      await new Promise((resolve) => setTimeout(resolve, 50));
      const input = /** @type {HTMLInputElement} */ (picker.querySelector("input:not([type=hidden])"));
      return { valid: input.checkValidity(), message: input.validationMessage };
    });
    expect(result.valid).toBe(false);
    expect(result.message.trim()).not.toBe("");
  });

  test("a commit pending at disconnect cannot write into the reconnected picker", async ({ page }) => {
    const state = await page.evaluate(async () => {
      const picker = document.getElementById("reset-picker");
      const input = /** @type {HTMLInputElement} */ (document.getElementById("reset-date"));
      const events = [];
      picker.addEventListener("valuechange", (event) => events.push(event.detail.value));
      // Emptying the text commits through a microtask; no source is involved.
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("blur"));
      // Moving the element tears the controllers down and rebuilds them.
      const parent = picker.parentNode;
      const next = picker.nextSibling;
      picker.remove();
      parent.insertBefore(picker, next);
      picker.value = "2026-09-20";
      await Promise.resolve();
      await Promise.resolve();
      return {
        value: picker.value,
        text: input.value,
        hidden: picker.querySelector('input[type="hidden"]')?.value,
        events,
      };
    });
    expect(state).toEqual({
      value: "2026-09-20",
      text: "20/09/2026",
      hidden: "2026-09-20",
      events: ["2026-09-20"],
    });
  });

  test("form reset clears a field that had no default", async ({ page }) => {
    await page.fill("#min-date", "12/09/2026");
    await page.locator("#min-date").blur();
    await expect(page.locator("#min-picker")).toHaveAttribute("value", "2026-09-12");
    await page.click("#min-reset");
    await expect(page.locator("#min-picker")).not.toHaveAttribute("value", /.+/);
    await expect(page.locator("#min-date")).toHaveValue("");
  });

  test("form reset after a calendar selection restores the default", async ({ page }) => {
    await page.click("#reset-picker .dp-picker-button");
    await page.click('#reset-picker .dp-day[data-date="2026-09-18"]');
    await expect(page.locator("#reset-picker")).toHaveAttribute("value", "2026-09-18");
    await page.click("#reset-btn");
    await expect(page.locator("#reset-picker")).toHaveAttribute("value", "2026-09-06");
    await expect(page.locator("#reset-date")).toHaveValue("06/09/2026");
  });

  test("form reset after an invalid manual input restores the default", async ({ page }) => {
    await page.fill("#reset-date", "99/99/2026");
    await page.locator("#reset-date").blur();
    await expect(page.locator("#reset-date")).toHaveValue("99/99/2026");
    await page.evaluate(() => document.getElementById("reset-picker").hide());
    await page.click("#reset-btn");
    await expect(page.locator("#reset-picker")).toHaveAttribute("value", "2026-09-06");
    await expect(page.locator("#reset-date")).toHaveValue("06/09/2026");
  });

  test("impossible then valid manual input updates native validity without a stale error", async ({
    page,
  }) => {
    await page.fill("#reset-date", "99/99/2026");
    await page.locator("#reset-date").blur();

    const invalid = await page.evaluate(() => {
      const input = /** @type {HTMLInputElement} */ (document.getElementById("reset-date"));
      return { valid: input.checkValidity(), message: input.validationMessage };
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.message.length).toBeGreaterThan(0);

    await page.fill("#reset-date", "12/09/2026");
    await page.locator("#reset-date").blur();
    await expect(page.locator("#reset-picker")).toHaveAttribute("value", "2026-09-12");

    const valid = await page.evaluate(() => {
      const input = /** @type {HTMLInputElement} */ (document.getElementById("reset-date"));
      return { valid: input.checkValidity(), message: input.validationMessage };
    });
    expect(valid.valid).toBe(true);
    expect(valid.message).toBe("");
  });

  test("changing input.defaultValue drives the next reset", async ({ page }) => {
    await page.evaluate(() => {
      document.getElementById("reset-date").defaultValue = "20/09/2026";
      document.getElementById("reset-picker").value = "2026-09-10";
    });
    await page.click("#reset-btn");
    await expect(page.locator("#reset-picker")).toHaveAttribute("value", "2026-09-20");
    await expect(page.locator("#reset-date")).toHaveValue("20/09/2026");
    await expect(page.locator('#reset-picker input[type="hidden"][name="date"]')).toHaveValue("2026-09-20");
  });

  test("disabling the input blocks opening and unsubmits the field", async ({ page }) => {
    await expect(page.locator("#toggle-date")).toBeEnabled();
    await page.click("#disable-toggle");
    await expect(page.locator("#toggle-date")).toBeDisabled();
    await expect(page.locator("#toggle-picker input[type='hidden']")).toBeDisabled();
    await expect(page.locator("#toggle-picker .dp-picker-button")).toBeDisabled();
    const opened = await page.evaluate(() => {
      const picker = document.getElementById("toggle-picker");
      picker.show();
      return picker.open;
    });
    expect(opened).toBe(false);
    await page.click("#disable-toggle");
    await expect(page.locator("#toggle-date")).toBeEnabled();
    await expect(page.locator("#toggle-picker .dp-picker-button")).toBeEnabled();
    await page.click("#toggle-picker .dp-picker-button");
    await expect(page.locator("#toggle-picker .dp-picker-panel")).toBeVisible();
  });

  test("a disabled ancestor fieldset blocks opening and grid commits", async ({ page }) => {
    await page.click("#fieldset-picker .dp-picker-button");
    await expect(page.locator("#fieldset-picker .dp-picker-panel")).toBeVisible();
    // The fieldset changes no attribute on the input: the popup stays open,
    // but a pick on the (non form control) grid must not commit.
    await page.evaluate(() => {
      document.getElementById("fieldset-group").disabled = true;
    });
    await expect(page.locator("#fieldset-date")).toBeDisabled();
    // Playwright refuses to click inside a disabled fieldset; a page script can.
    await page.locator('#fieldset-picker .dp-day[data-date="2026-09-12"]').dispatchEvent("click");
    await page.waitForTimeout(100);
    await expect(page.locator("#fieldset-picker")).toHaveJSProperty("value", "2026-09-10");

    const reopened = await page.evaluate(() => {
      const picker = document.getElementById("fieldset-picker");
      picker.hide();
      picker.show();
      return picker.open;
    });
    expect(reopened).toBe(false);

    await page.evaluate(() => {
      document.getElementById("fieldset-group").disabled = false;
    });
    await expect(page.locator("#fieldset-picker .dp-picker-button")).toBeEnabled();
    await page.click("#fieldset-picker .dp-picker-button");
    await page.click('#fieldset-picker .dp-day[data-date="2026-09-12"]');
    await expect(page.locator("#fieldset-picker")).toHaveJSProperty("value", "2026-09-12");
  });

  test("readonly keeps the value submitted while the picker cannot open it", async ({ page }) => {
    const hidden = page.locator('#ro-picker input[type="hidden"][name="readonly-date"]');
    await page.click("#readonly-toggle");
    await expect(page.locator("#ro-date")).toHaveAttribute("readonly", "");
    await expect(page.locator("#ro-picker .dp-picker-button")).toBeDisabled();
    await expect(hidden).not.toBeDisabled();
    await expect(hidden).toHaveValue("2026-09-08");
    const opened = await page.evaluate(() => {
      const picker = document.getElementById("ro-picker");
      picker.show();
      return picker.open;
    });
    expect(opened).toBe(false);
    await page.click("#readonly-toggle");
    await expect(page.locator("#ro-picker .dp-picker-button")).toBeEnabled();
    await page.click("#ro-picker .dp-picker-button");
    await expect(page.locator("#ro-picker .dp-picker-panel")).toBeVisible();
  });

  test("readonly while open closes the popover and stays closed", async ({ page }) => {
    await page.click("#ro-picker .dp-picker-button");
    await expect(page.locator("#ro-picker .dp-picker-panel")).toBeVisible();
    await page.click("#readonly-toggle");
    await expect(page.locator("#ro-picker .dp-picker-panel")).toBeHidden();
    await expect(page.locator("#ro-picker")).toHaveJSProperty("open", false);
    expect(await page.locator("#ro-picker .dp-picker-button").isDisabled()).toBe(true);
  });

  test("disabling the input while open closes the popover", async ({ page }) => {
    await page.click("#toggle-picker .dp-picker-button");
    await expect(page.locator("#toggle-picker .dp-picker-panel")).toBeVisible();
    await page.click("#disable-toggle");
    await expect(page.locator("#toggle-picker .dp-picker-panel")).toBeHidden();
    await expect(page.locator("#toggle-picker")).toHaveJSProperty("open", false);
  });

  test("clearing an optional field clears the canonical value and emits valuechange", async ({ page }) => {
    await page.evaluate(() => {
      window.__valueChanges = 0;
      document.getElementById("min-picker").addEventListener("valuechange", () => window.__valueChanges++);
    });
    await page.fill("#min-date", "12/09/2026");
    await page.locator("#min-date").blur();
    await expect(page.locator("#min-picker")).toHaveAttribute("value", "2026-09-12");
    await page.fill("#min-date", "");
    await page.locator("#min-date").blur();
    await expect(page.locator("#min-picker")).not.toHaveAttribute("value", /.+/);
    await expect(page.locator('#min-picker input[type="hidden"]')).toHaveValue("");
    expect(await page.evaluate(() => window.__valueChanges)).toBeGreaterThan(0);
  });

  test("clearing a required field leaves a canonical blank that fails native validation", async ({
    page,
  }) => {
    await page.fill("#reset-date", "");
    await page.locator("#reset-date").blur();
    await expect(page.locator("#reset-picker")).not.toHaveAttribute("value", /.+/);
    await expect(page.locator('#reset-picker input[type="hidden"][name="date"]')).toHaveValue("");
    const validity = await page.evaluate(() => document.getElementById("reset-date").checkValidity());
    expect(validity).toBe(false);
    await page.evaluate(() => document.getElementById("reset-picker").hide());
    await page.click("#submit-btn");
    await expect(page.locator("#demo-out")).toHaveText("");
  });

  test("a form= attribute is forwarded to the hidden canonical field", async ({ page }) => {
    const hidden = page.locator('#alt-picker input[type="hidden"][name="extern"]');
    await expect(hidden).toHaveAttribute("form", "alt-form");
    expect(await hidden.evaluate((element) => element.form?.id)).toBe("alt-form");
  });

  test("later visible-input name changes never touch the canonical hidden field", async ({ page }) => {
    await page.evaluate(() => {
      document.getElementById("reset-date").name = "renamed";
    });
    await page.click("#submit-btn");
    // The hidden canonical field takes the new name; the visible input is
    // stripped of name so the payload holds a single ISO value.
    await expect(page.locator("#demo-out")).toHaveText("renamed=2026-09-06");
  });

  test('clearing the visible name with name="" removes the submission name', async ({ page }) => {
    await page.evaluate(async () => {
      document.getElementById("reset-date").name = "";
      // The attribute observer delivers asynchronously.
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    const state = await page.evaluate(() => {
      const input = document.getElementById("reset-date");
      const hidden = document.querySelector('#reset-picker input[type="hidden"]');
      return {
        visibleName: input.getAttribute("name"),
        hiddenName: hidden?.getAttribute("name"),
        hiddenValue: hidden?.value,
        submitted: new FormData(document.getElementById("demo-form")).get("date"),
      };
    });
    // The canonical value is kept; only its submission name is gone.
    expect(state.visibleName).toBeNull();
    expect(state.hiddenName).toBeNull();
    expect(state.hiddenValue).toBe("2026-09-06");
    expect(state.submitted).toBeNull();
    await page.click("#submit-btn");
    await expect(page.locator("#demo-out")).toHaveText("");
    // Renaming again reattaches the same canonical value under the new name.
    await page.evaluate(async () => {
      document.getElementById("reset-date").name = "restored";
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    await page.click("#submit-btn");
    await expect(page.locator("#demo-out")).toHaveText("restored=2026-09-06");
  });

  test("teardown restores the current submission name, never a cleared one", async ({ page }) => {
    const state = await page.evaluate(async () => {
      const picker = document.getElementById("reset-picker");
      const input = document.getElementById("reset-date");
      input.name = "";
      await new Promise((resolve) => setTimeout(resolve, 50));
      picker.remove();
      return { name: input.getAttribute("name"), value: input.value };
    });
    expect(state.name).toBeNull();
  });

  test("generated placeholder/inputmode markers do not outlive a disconnect", async ({ page }) => {
    const state = await page.evaluate(() => {
      const picker = document.createElement("date-picker");
      picker.locale = "en-CA";
      const input = document.createElement("input");
      picker.append(input);
      document.body.append(picker);
      const generated = {
        placeholder: input.getAttribute("placeholder"),
        inputmode: input.getAttribute("inputmode"),
      };
      picker.remove();
      const afterFirst = {
        placeholder: input.getAttribute("placeholder"),
        inputmode: input.getAttribute("inputmode"),
      };
      input.placeholder = "Authored hint";
      input.setAttribute("inputmode", "text");
      document.body.append(picker);
      const afterReconnect = {
        placeholder: input.getAttribute("placeholder"),
        inputmode: input.getAttribute("inputmode"),
      };
      picker.remove();
      return {
        generated,
        afterFirst,
        afterReconnect,
        afterSecond: {
          placeholder: input.getAttribute("placeholder"),
          inputmode: input.getAttribute("inputmode"),
        },
      };
    });
    expect(state.generated.placeholder).not.toBeNull();
    expect(state.afterFirst).toEqual({ placeholder: null, inputmode: null });
    expect(state.afterReconnect).toEqual({ placeholder: "Authored hint", inputmode: "text" });
    expect(state.afterSecond).toEqual({ placeholder: "Authored hint", inputmode: "text" });
  });

  test("calendar selection keeps the submitted value visible during input/change", async ({ page }) => {
    const seen = await page.evaluate(async () => {
      const input = /** @type {HTMLInputElement} */ (document.getElementById("reset-date"));
      const form = /** @type {HTMLFormElement} */ (document.getElementById("demo-form"));
      const values = {};
      input.addEventListener("input", () => {
        values.input = new FormData(form).get("date");
      });
      input.addEventListener("change", () => {
        values.change = new FormData(form).get("date");
      });
      document.getElementById("reset-picker").show();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      document.querySelector('#reset-picker .dp-day[data-date="2026-09-12"]').click();
      await new Promise((r) => setTimeout(r, 50));
      values.after = new FormData(form).get("date");
      return values;
    });
    expect(seen).toEqual({ input: "2026-09-12", change: "2026-09-12", after: "2026-09-12" });
  });
});
