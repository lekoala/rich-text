import { expect, test } from "@playwright/test";

test("classic dist self-registers and enhances the textarea", async ({ page }) => {
  await page.goto("/test/fixtures/dist.html");
  await expect(page.locator("#dist-note")).toBeHidden();
  await expect(page.locator("#dist-box .rt-editor")).toContainText("Dist works");

  await page.evaluate(() => {
    window.LanguageModel = {
      availability: async () => "available",
      create: async () => ({ prompt: async () => "<p>Dist corrected</p>", destroy() {} }),
    };
    document.querySelector("#dist-box").options = { toolbar: "bold || ai", writingAssistant: "auto" };
  });
  await page.getByRole("button", { name: "Writing assistant" }).click();
  await page.getByRole("menuitem", { name: "Proofread" }).click();
  await expect(page.locator(".rt-assistant-preview")).toContainText("Dist corrected");
});
