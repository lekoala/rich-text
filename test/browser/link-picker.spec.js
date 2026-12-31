import { expect, test } from "@playwright/test";

test.use({ trace: { mode: "retain-on-failure", screenshots: false, snapshots: true } });

async function open(page) {
  await page.goto("/test/fixtures/playground.html");
  await page.waitForFunction(() => window.fixtureReady);
}

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === "skipped") return;
  expect(await page.evaluate(() => window.pageErrors)).toEqual([]);
});

test("a picker selection writes panel fields and its opening lifecycle is cleaned up", async ({ page }) => {
  await open(page);
  await page.evaluate(() =>
    mount({
      html: "<p>Hello</p>",
      options: {
        renderLinkPicker({ container, href, text, signal, select }) {
          window.pickerState = { href, text, cleanups: 0, aborted: false };
          signal.addEventListener("abort", () => (window.pickerState.aborted = true));
          const choose = document.createElement("button");
          choose.type = "button";
          choose.textContent = "Choose documentation";
          choose.addEventListener("click", () => select({ href: "/docs", text: "Documentation" }));
          container.append(choose);
          return { cleanup: () => window.pickerState.cleanups++ };
        },
      },
    }),
  );
  await page.evaluate(() => caretIn("Hello", 5));
  await page.locator('[data-command="link"]').click();

  await page.locator(".rt-link-panel").getByRole("button", { name: "Choose documentation" }).click();
  await expect(page.locator(".rt-link-panel input").nth(0)).toHaveValue("/docs");
  await expect(page.locator(".rt-link-panel input").nth(1)).toHaveValue("Documentation");

  await page.locator(".rt-link-panel").getByRole("button", { name: "Cancel" }).click();
  expect(await page.evaluate(() => window.pickerState)).toMatchObject({
    href: "",
    text: "",
    cleanups: 1,
    aborted: true,
  });
  await expect(page.locator(".rt-panel-picker")).toBeHidden();
});

test("picker text updates its own default but never replaces user input", async ({ page }) => {
  await open(page);
  await page.evaluate(() =>
    mount({
      html: "<p>Hello</p>",
      options: {
        renderLinkPicker({ container, select }) {
          for (const [name, href, text] of [
            ["Choose documentation", "/docs", "Documentation"],
            ["Choose pricing", "/pricing", "Pricing"],
          ]) {
            const choose = document.createElement("button");
            choose.type = "button";
            choose.textContent = name;
            choose.addEventListener("click", () => select({ href, text }));
            container.append(choose);
          }
        },
      },
    }),
  );
  await page.evaluate(() => caretIn("Hello", 5));
  await page.locator('[data-command="link"]').click();

  const url = page.locator(".rt-link-panel input").nth(0);
  const text = page.locator(".rt-link-panel input").nth(1);
  await page.locator(".rt-link-panel").getByRole("button", { name: "Choose documentation" }).click();
  await expect(text).toHaveValue("Documentation");
  await page.locator(".rt-link-panel").getByRole("button", { name: "Choose pricing" }).click();
  await expect(url).toHaveValue("/pricing");
  await expect(text).toHaveValue("Pricing");

  await text.fill("Custom label");
  await page.locator(".rt-link-panel").getByRole("button", { name: "Choose documentation" }).click();
  await expect(url).toHaveValue("/docs");
  await expect(text).toHaveValue("Custom label");
});

test("picker-owned outside UI does not close the panel and stale selections are ignored", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    const external = document.createElement("button");
    external.id = "picker-external";
    external.type = "button";
    external.textContent = "External picker surface";
    external.style.cssText = "position:fixed;inset-inline-end:0;inset-block-end:0";
    document.body.append(external);
    mount({
      html: "<p>Hello</p>",
      options: {
        renderLinkPicker({ select }) {
          window.firstSelect ??= select;
          return { contains: (target) => target === external };
        },
      },
    });
  });
  await page.evaluate(() => caretIn("Hello", 5));
  await page.locator('[data-command="link"]').click();

  await page.locator("#picker-external").click();
  await expect(page.locator(".rt-link-panel")).toBeVisible();
  await page.locator(".rt-link-panel").getByRole("button", { name: "Cancel" }).click();

  await page.locator('[data-command="link"]').click();
  await expect(page.locator(".rt-link-panel input").nth(0)).toHaveValue("");
  await expect(page.locator(".rt-link-panel input").nth(1)).toHaveValue("");
  await page.evaluate(() => window.firstSelect({ href: "/stale", text: "Stale" }));
  await expect(page.locator(".rt-link-panel input").nth(0)).toHaveValue("");
  await expect(page.locator(".rt-link-panel input").nth(1)).toHaveValue("");
  await page.evaluate(() => document.querySelector("#picker-external").remove());
});

test("a picker cleanup failure reports an error without interrupting closing", async ({ page }) => {
  await open(page);
  await page.evaluate(() =>
    mount({
      html: "<p>Hello</p>",
      options: {
        renderLinkPicker({ container }) {
          container.append("picker");
          return {
            cleanup() {
              throw new Error("third-party cleanup failed");
            },
          };
        },
      },
    }),
  );
  await page.evaluate(() => caretIn("Hello", 5));
  await page.locator('[data-command="link"]').click();
  await expect(page.locator(".rt-link-panel")).toBeVisible();

  await page.locator(".rt-link-panel").getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".rt-link-panel")).toBeHidden();
  await expect(page.locator(".rt-panel-picker")).toBeHidden();
  expect(await page.evaluate(() => window.events)).toContain("richtext:linkerror");
  expect(await page.evaluate(() => rt._linkRequestController)).toBeNull();
});

test("reopening from a picker abort callback does not cancel the new opening", async ({ page }) => {
  await open(page);
  await page.evaluate(() =>
    mount({
      html: "<p>Hello</p>",
      options: {
        renderLinkPicker({ container, signal }) {
          container.append("picker");
          signal.addEventListener("abort", () => {
            if (window.reopenedFromAbort) return;
            window.reopenedFromAbort = true;
            document.querySelector('[data-command="link"]').click();
          });
        },
      },
    }),
  );
  await page.evaluate(() => caretIn("Hello", 5));
  await page.locator('[data-command="link"]').click();
  await expect(page.locator(".rt-link-panel")).toBeVisible();

  await page.locator(".rt-link-panel").getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".rt-link-panel")).toBeVisible();
  await expect(page.locator(".rt-panel-picker")).toBeVisible();
  expect(await page.evaluate(() => rt._linkRequestController)).not.toBeNull();

  await page.locator(".rt-link-panel").getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".rt-link-panel")).toBeHidden();
  expect(await page.evaluate(() => rt._linkRequestController)).toBeNull();
});
