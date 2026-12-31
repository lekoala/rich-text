import { expect, test } from "@playwright/test";

test.use({ trace: { mode: "retain-on-failure", screenshots: false, snapshots: true } });

async function openRecipe(page, query = "") {
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`/demo/upload-links.html${query}`);
  await expect(page.locator(".rt-editor")).toBeVisible();
  return errors;
}

async function openLinkPanel(page) {
  await page.locator(".rt-editor").click();
  await page.keyboard.press("End");
  await page.locator('[data-command="link"]').click();
  await expect(page.locator(".rt-link-panel")).toBeVisible();
  await expect(page.locator(".upload-dropzone")).toBeVisible();
}

function urlInput(page) {
  return page.locator(".rt-link-panel input.rt-panel-input").nth(0);
}

function textInput(page) {
  return page.locator(".rt-link-panel input.rt-panel-input").nth(1);
}

function uploadFile(page, name = "report.pdf") {
  return page.locator(".dz-hidden-input").setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(`demo ${name}`),
  });
}

test("an uploaded document fills the standard panel and its URL remains available", async ({ page }) => {
  const errors = await openRecipe(page);
  await openLinkPanel(page);

  await uploadFile(page, "résumé.pdf");
  await expect(urlInput(page)).toHaveValue(/^\/demo-upload\/[0-9a-f-]{36}\/r%C3%A9sum%C3%A9\.pdf$/);
  await expect(textInput(page)).toHaveValue("résumé.pdf");

  await page.locator(".rt-link-panel").getByRole("button", { name: "Apply" }).click();
  const link = page.locator('.rt-editor a[href*="/demo-upload/"]');
  await expect(link).toHaveText("résumé.pdf");
  expect(
    await link.evaluate((anchor) => anchor.textContent && fetch(anchor.href).then((r) => r.text())),
  ).toBe("demo résumé.pdf");
  await expect(page.locator(".upload-dropzone")).toHaveCount(0);
  await expect(page.locator(".dz-hidden-input")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("an uploaded filename does not replace text already selected in the editor", async ({ page }) => {
  const errors = await openRecipe(page);
  await page.locator(".rt-editor").click();
  await page.evaluate(() => {
    const richText = document.querySelector("#note-editor").richText;
    const node = richText.surface.querySelector("p").firstChild;
    const start = node.data.indexOf("documents");
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + "documents".length);
    richText.squire.setSelection(range);
  });
  await page.locator('[data-command="link"]').click();

  await uploadFile(page);
  await expect(urlInput(page)).toHaveValue(/^\/demo-upload\/[0-9a-f-]{36}\/report\.pdf$/);
  await expect(textInput(page)).toHaveValue("documents");
  await page.locator(".rt-link-panel").getByRole("button", { name: "Apply" }).click();
  await expect(page.locator('.rt-editor a[href*="/demo-upload/"]')).toHaveText("documents");
  expect(errors).toEqual([]);
});

test("cancelling the panel aborts the upload without a late selection", async ({ page }) => {
  const errors = await openRecipe(page, "?uploadDelay=500");
  await openLinkPanel(page);

  const uploadStarted = page.waitForRequest(
    (request) => request.url().includes("/demo-upload") && request.method() === "POST",
  );
  const uploadFailed = page.waitForEvent(
    "requestfailed",
    (request) => request.url().includes("/demo-upload") && request.method() === "POST",
  );
  await uploadFile(page);
  await uploadStarted;
  await expect(page.locator(".dz-preview")).toBeVisible();
  await page.locator(".rt-link-panel").getByRole("button", { name: "Cancel" }).click();
  await uploadFailed;

  await expect(page.locator(".rt-link-panel")).toBeHidden();
  await expect(page.locator(".upload-dropzone")).toHaveCount(0);
  await expect(page.locator(".dz-hidden-input")).toHaveCount(0);
  await expect(page.locator("#note")).toHaveValue("<p>Hello, here are the requested documents.</p>");
  expect(errors).toEqual([]);
});

test("text typed while an upload runs is not replaced by the filename", async ({ page }) => {
  const errors = await openRecipe(page, "?uploadDelay=250");
  await openLinkPanel(page);

  await uploadFile(page);
  await textInput(page).fill("Custom document label");
  await expect(urlInput(page)).toHaveValue(/^\/demo-upload\//);
  await expect(textInput(page)).toHaveValue("Custom document label");
  expect(errors).toEqual([]);
});

test("direct URL entry remains available and adds no parasite form field", async ({ page }) => {
  const errors = await openRecipe(page);
  await openLinkPanel(page);

  expect(await page.locator(".dz-hidden-input").getAttribute("name")).toBeNull();
  await urlInput(page).fill("https://example.com/manual.pdf");
  await urlInput(page).press("Enter");

  await expect(page.locator('.rt-editor a[href="https://example.com/manual.pdf"]')).toHaveText(
    "https://example.com/manual.pdf",
  );
  const keys = await page.locator("#note-form").evaluate((form) => [...new FormData(form).keys()]);
  expect(keys).toEqual(["note"]);
  expect(errors).toEqual([]);
});
