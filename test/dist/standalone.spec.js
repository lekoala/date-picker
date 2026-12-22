import { expect, test } from "@playwright/test";

test("the standalone bundle leaves authored inputs usable without Popover", async ({ page }) => {
  await page.addInitScript(() => {
    delete HTMLElement.prototype.showPopover;
  });
  await page.goto("/test/fixtures/dist.html");
  await expect(page.locator("#cal .dp-day")).toHaveCount(42);
  await expect(page.locator("#picker button, #picker [popover], #picker input[type=hidden]")).toHaveCount(0);
  const picker = page.locator("#picker");
  const input = page.locator('#date-input[name="date"]');
  await input.evaluate((element) => {
    element.required = true;
  });
  await input.fill("");
  expect(await picker.evaluate((element) => element.validate())).toBe(false);
  await input.fill("2026-09-11");
  expect(await picker.evaluate((element) => element.validate())).toBe(true);
  await input.blur();
  await expect(input).toHaveValue("2026-09-11");
});

test.describe("packaged standalone bundle", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/test/fixtures/dist.html");
  });

  test("defines both elements through the bundle and imports its own styles", async ({ page }) => {
    const defined = await page.evaluate(async () => {
      await customElements.whenDefined("date-calendar");
      await customElements.whenDefined("date-picker");
      return (
        customElements.get("date-calendar") !== undefined && customElements.get("date-picker") !== undefined
      );
    });
    expect(defined).toBe(true);
    await expect(page.locator("#cal .dp-day")).toHaveCount(42);
    await expect(page.locator("#cal .dp-day[tabindex='0']")).toHaveCount(1);
    const styled = await page.evaluate(() => {
      const sheet = document.getElementById("lekoala-date-picker-styles");
      return sheet ? sheet.textContent.includes("--dp-accent") : false;
    });
    expect(styled).toBe(true);
  });

  test("mini calendar navigates without acquiring a value", async ({ page }) => {
    await page.click('#mini .dp-day[data-date="2026-09-10"]');
    await expect(page.locator("#anchor")).toHaveText("2026-09-10");
    await expect(page.locator("#mini")).not.toHaveAttribute("value", /.+/);
  });

  test("uses the classic script nonce for its stylesheet under CSP", async ({ page }) => {
    await page.goto("/test/fixtures/dist-csp.html");
    await expect(page.locator("#cal .dp-day")).toHaveCount(42);
    const stylesheet = await page.evaluate(() => {
      const style = document.getElementById("lekoala-date-picker-styles");
      return {
        nonce: style.nonce,
        rules: style.sheet?.cssRules.length ?? 0,
        cursor: getComputedStyle(document.querySelector("#cal .dp-day")).cursor,
      };
    });
    expect(stylesheet.nonce).toBe("date-picker-test");
    expect(stylesheet.rules).toBeGreaterThan(0);
    expect(stylesheet.cursor).toBe("pointer");
  });

  test("the popup inherits the optional weekend color from the picker", async ({ page }) => {
    await page.addStyleTag({ content: "#picker { --dp-weekend-color: #08736b; }" });
    await page.click("#picker .dp-picker-button");
    await expect(page.locator('#picker [data-date="2026-09-12"][data-weekend]')).toHaveCSS(
      "color",
      "rgb(8, 115, 107)",
    );
  });

  test("picker opens and commits through the bundle", async ({ page }) => {
    await page.click("#picker .dp-picker-button");
    await expect(page.locator("#picker .dp-picker-panel")).toBeVisible();
    await page.click('#picker .dp-day[data-date="2026-09-11"]');
    await expect(page.locator("#picker")).toHaveAttribute("value", "2026-09-11");
    await expect(page.locator('#picker input[type="hidden"][name="date"]')).toHaveValue("2026-09-11");
  });

  test("manual entry is formatted by the bundle", async ({ page }) => {
    await page.fill("#date-input", "");
    await page.focus("#date-input");
    await page.keyboard.type("12102026");
    await expect(page.locator("#date-input")).toHaveValue("12/10/2026");
    await page.locator("#date-input").blur();
    await expect(page.locator("#picker")).toHaveAttribute("value", "2026-10-12");
    await expect(page.locator('#picker input[type="hidden"][name="date"]')).toHaveValue("2026-10-12");
  });
});
