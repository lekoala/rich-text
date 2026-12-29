import { describe, expect, test } from "bun:test";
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
