import { expect, test } from "@playwright/test";

test.use({ trace: { mode: "retain-on-failure", screenshots: false, snapshots: true } });

async function openRecipe(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto("/demo/composer-attachments.html");
  await expect(page.locator(".rt-editor")).toBeVisible();
  return errors;
}

function uploadAttachment(page, name = "report.pdf") {
  return page.locator(".dz-hidden-input").setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(`attachment ${name}`),
  });
}

function attachmentValue(page) {
  return page.locator('input[name="attachments[]"]');
}

test("a browsed attachment uploads into composer-owned form fields", async ({ page }) => {
  const errors = await openRecipe(page);
  expect(await page.locator(".dz-hidden-input").getAttribute("name")).toBeNull();

  await uploadAttachment(page);
  await expect(attachmentValue(page)).toHaveValue(/^\/demo-upload\/[0-9a-f-]{36}\/report\.pdf$/);
  await expect(page.locator(".dz-preview")).toContainText("report.pdf");

  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator("#form-entries")).toContainText('"note"');
  await expect(page.locator("#form-entries")).toContainText('"attachments[]"');
  await expect(page.locator("#form-entries")).toContainText("/demo-upload/");
  const keys = await page.locator("#composer-form").evaluate((form) => [...new FormData(form).keys()]);
  expect(keys).toEqual(["note", "attachments[]"]);
  expect(errors).toEqual([]);
});

test("a file dropped in the editor is handed to Dropzone without changing the message", async ({ page }) => {
  const errors = await openRecipe(page);
  await page.locator(".rt-editor").click();

  await page.evaluate(() => {
    const richText = document.querySelector("#note-editor").richText;
    const data = new DataTransfer();
    data.items.add(new File(["dropped contract"], "contract.pdf", { type: "application/pdf" }));
    const box = richText.surface.getBoundingClientRect();
    richText.surface.dispatchEvent(
      new DragEvent("drop", {
        dataTransfer: data,
        bubbles: true,
        cancelable: true,
        clientX: box.x + 8,
        clientY: box.y + 8,
      }),
    );
  });

  await expect(page.locator(".dz-preview")).toContainText("contract.pdf");
  await expect(attachmentValue(page)).toHaveValue(/^\/demo-upload\/[0-9a-f-]{36}\/contract\.pdf$/);
  await expect(page.locator("#note")).toHaveValue("<p>Hello, here are the requested documents.</p>");
  expect(errors).toEqual([]);
});

test("removing an uploaded attachment removes its submitted value", async ({ page }) => {
  const errors = await openRecipe(page);
  await uploadAttachment(page);
  await expect(attachmentValue(page)).toHaveCount(1);

  await page.locator(".dz-remove").click();
  await expect(attachmentValue(page)).toHaveCount(0);
  await expect(page.locator(".dz-preview")).toHaveCount(0);
  const keys = await page.locator("#composer-form").evaluate((form) => [...new FormData(form).keys()]);
  expect(keys).toEqual(["note"]);
  expect(errors).toEqual([]);
});

test("reset removes composer attachments and restores the message", async ({ page }) => {
  const errors = await openRecipe(page);
  await uploadAttachment(page);
  await expect(attachmentValue(page)).toHaveCount(1);
  await page.locator(".rt-editor").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Edited.");

  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.locator("#note")).toHaveValue("<p>Hello, here are the requested documents.</p>");
  await expect(attachmentValue(page)).toHaveCount(0);
  await expect(page.locator(".dz-preview")).toHaveCount(0);
  await expect(page.locator("#form-entries")).toHaveText("Send the form to inspect entries.");
  expect(errors).toEqual([]);
});
