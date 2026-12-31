import { expect, test } from "@playwright/test";

test.use({ trace: { mode: "retain-on-failure", screenshots: false, snapshots: true } });

async function openRecipe(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto("/demo/combobox-links.html");
  await expect(page.locator(".rt-editor")).toBeVisible();
  return errors;
}

async function openLinkPanel(page) {
  await page.locator(".rt-editor").click();
  await page.keyboard.press("End");
  await page.locator('[data-command="link"]').click();
  await expect(page.locator(".rt-link-panel")).toBeVisible();
  await expect(page.locator("combo-box .cb-input")).toBeVisible();
}

function urlInput(page) {
  return page.locator(".rt-link-panel input.rt-panel-input").nth(0);
}

function textInput(page) {
  return page.locator(".rt-link-panel input.rt-panel-input").nth(1);
}

test("choosing a CMS result fills the standard panel without closing it", async ({ page }) => {
  const errors = await openRecipe(page);
  await openLinkPanel(page);

  await page.locator("combo-box .cb-input").fill("doc");
  const result = page.locator('.cb-popover [role="option"]', { hasText: "Documentation" });
  await expect(result).toBeVisible();
  await result.click();

  await expect(page.locator(".rt-link-panel")).toBeVisible();
  await expect(urlInput(page)).toHaveValue("/docs");
  await expect(textInput(page)).toHaveValue("Documentation");

  await page.locator(".rt-link-panel").getByRole("button", { name: "Apply" }).click();
  await expect(page.locator("#note")).toHaveValue(
    '<p>Read the documentation before contacting support.<a href="/docs">Documentation</a></p>',
  );
  await expect(page.locator("combo-box")).toHaveCount(0);
  await expect(page.locator(".cb-popover")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a CMS title does not replace text already selected in the editor", async ({ page }) => {
  const errors = await openRecipe(page);
  await page.locator(".rt-editor").click();
  await page.evaluate(() => {
    const richText = document.querySelector("#note-editor").richText;
    const node = richText.surface.querySelector("p").firstChild;
    const start = node.data.indexOf("documentation");
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + "documentation".length);
    richText.squire.setSelection(range);
  });
  await page.locator('[data-command="link"]').click();
  await expect(page.locator("combo-box .cb-input")).toBeVisible();

  await page.locator("combo-box .cb-input").fill("doc");
  const result = page.locator('.cb-popover [role="option"]', { hasText: "Documentation" });
  await expect(result).toBeVisible();
  await result.click();

  await expect(urlInput(page)).toHaveValue("/docs");
  await expect(textInput(page)).toHaveValue("documentation");
  await page.locator(".rt-link-panel").getByRole("button", { name: "Apply" }).click();
  await expect(page.locator("#note")).toHaveValue(
    '<p>Read the <a href="/docs">documentation</a> before contacting support.</p>',
  );
  expect(errors).toEqual([]);
});

test("Enter selects a combobox result before applying the panel", async ({ page }) => {
  const errors = await openRecipe(page);
  await openLinkPanel(page);

  await page.locator("combo-box .cb-input").click();
  await page.keyboard.type("doc");
  await expect(page.locator('.cb-popover [role="option"]', { hasText: "Documentation" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");

  await expect(page.locator(".rt-link-panel")).toBeVisible();
  await expect(urlInput(page)).toHaveValue("/docs");
  await expect(textInput(page)).toHaveValue("Documentation");
  await expect(page.locator("#note")).toHaveValue("<p>Read the documentation before contacting support.</p>");
  expect(errors).toEqual([]);
});

test("Enter in the page search never submits the surrounding form", async ({ page }) => {
  const errors = await openRecipe(page);
  await openLinkPanel(page);

  await page.locator("combo-box .cb-input").click();
  await page.keyboard.press("Enter");

  await expect(page.locator(".rt-link-panel")).toBeVisible();
  await expect(page.locator("#form-entries")).toHaveText("Submit the form to inspect entries.");
  expect(errors).toEqual([]);
});

test("reset refreshes the textarea inspector after the native reset", async ({ page }) => {
  const errors = await openRecipe(page);
  const initial = await page.locator("#note").inputValue();

  await page.locator(".rt-editor").click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("Changed");
  await expect(page.locator("#note")).toHaveValue("<p>Changed</p>");

  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.locator("#note")).toHaveValue(initial);
  await expect(page.locator("#note-value")).toHaveText(initial);
  expect(errors).toEqual([]);
});

test("Escape closes suggestions before the panel, then closes the panel", async ({ page }) => {
  const errors = await openRecipe(page);
  await openLinkPanel(page);

  await page.locator("combo-box .cb-input").click();
  await page.keyboard.type("doc");
  await expect(page.locator('.cb-popover [role="option"]').first()).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.locator(".cb-popover")).toBeHidden();
  await expect(page.locator(".rt-link-panel")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.locator(".rt-link-panel")).toBeHidden();
  await expect(page.locator("combo-box")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("direct URL entry remains available and adds no parasite form field", async ({ page }) => {
  const errors = await openRecipe(page);
  await openLinkPanel(page);

  expect(await page.locator("combo-box select").getAttribute("name")).toBeNull();
  expect(await page.locator("combo-box .cb-input").getAttribute("name")).toBeNull();
  await urlInput(page).fill("https://example.com/arbitrary");
  await urlInput(page).press("Enter");

  await expect(page.locator("#note")).toHaveValue(
    '<p>Read the documentation before contacting support.<a href="https://example.com/arbitrary">https://example.com/arbitrary</a></p>',
  );
  const keys = await page.locator("#note-form").evaluate((form) => [...new FormData(form).keys()]);
  expect(keys).toEqual(["note"]);
  expect(errors).toEqual([]);
});

test("cancelling disposes the picker without late results", async ({ page }) => {
  const errors = await openRecipe(page);
  await openLinkPanel(page);

  await page.locator("combo-box .cb-input").fill("doc");
  await page.waitForTimeout(100);
  await page.locator(".rt-link-panel").getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("combo-box")).toHaveCount(0);
  await page.waitForTimeout(250);
  await expect(page.locator(".cb-popover")).toHaveCount(0);
  await expect(page.locator(".rt-link-panel")).toBeHidden();
  expect(errors).toEqual([]);
});
