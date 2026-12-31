import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { extractAssistantHtml } from "../../src/writing-assistant.js";

describe("extractAssistantHtml", () => {
  test("accepts a fragment and unwraps a code fence", () => {
    expect(extractAssistantHtml("<p>Hello</p>")).toBe("<p>Hello</p>");
    expect(extractAssistantHtml("```html\n<p>Hello</p>\n```")).toBe("<p>Hello</p>");
  });

  test("rejects conversational output", () => {
    expect(() => extractAssistantHtml("Here is the correction: <p>Hello</p>")).toThrow(/HTML fragment/);
  });
});

describe("writing assistant locales", () => {
  test("ship only non-empty labels", async () => {
    const directory = fileURLToPath(new URL("../../src/locales/", import.meta.url));
    const files = readdirSync(directory).filter((file) => file.endsWith(".js"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const { default: labels } = await import(join(directory, file));
      for (const value of Object.values(labels)) {
        expect(typeof value).toBe("string");
        expect(value.trim()).not.toBe("");
      }
    }
  });

  test("English and French ship non-empty link labels", async () => {
    for (const locale of ["en", "fr"]) {
      const { linkLabels } = await import(`../../src/locales/${locale}.js`);
      for (const value of Object.values(linkLabels)) {
        expect(typeof value).toBe("string");
        expect(value.trim()).not.toBe("");
      }
    }
  });
});
