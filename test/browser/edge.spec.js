import { expect, test } from "@playwright/test";

// Trace screenshots hide the caret by mutating the focused surface's style, which Squire records as an edit.
test.use({ trace: { mode: "retain-on-failure", screenshots: false, snapshots: true } });

/** @param {import("@playwright/test").Page} page */
async function open(page) {
  await page.goto("/test/fixtures/playground.html");
  await page.waitForFunction(() => window.fixtureReady);
}

/** Flush the writing assistant's dynamic import and availability continuations without relying on internals. */
async function flushMicrotasks(page) {
  await page.evaluate(async () => {
    for (let index = 0; index < 5; index += 1) await Promise.resolve();
  });
}

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === "skipped") return;
  expect(await page.evaluate(() => window.pageErrors)).toEqual([]);
});

test.describe("form contract", () => {
  test("mounting and state attributes never count as user edits", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: "<p>Hello</p>", attrs: { required: true } }));
    await page.evaluate(() => document.querySelector("#note").setAttribute("aria-invalid", "true"));
    await expect(page.locator(".rt-editor")).toHaveAttribute("aria-invalid", "true");
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.events)).toEqual([]);
    expect(await page.locator("#note").inputValue()).toBe("<p>Hello</p>");
  });

  test("change fires once after a focus session that edited the value", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: "<p>Hello</p>" }));
    await page.evaluate(() => caretIn("Hello", 5));
    await page.keyboard.type("!");
    await page.locator("#outside").focus();
    await expect
      .poll(() => page.evaluate(() => window.events.filter((type) => type === "change")))
      .toEqual(["change"]);

    await page.evaluate(() => caretIn("Hello!", 0));
    await page.locator("#outside").focus();
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => window.events.filter((type) => type === "change").length)).toBe(1);
  });

  test("readonly keeps mentions and value intact", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: `<p>x${MENTION}</p>`, attrs: { readonly: true } }));
    await expect(page.locator(".rt-editor")).toHaveAttribute("contenteditable", "false");
    const before = await page.locator("#note").inputValue();
    await page.evaluate(() => caretIn("x", 1));
    // Delete, not Backspace: outside an editable host WebKit maps Backspace to history.back().
    await page.keyboard.press("Delete");
    await page.keyboard.type("z");
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveCount(1);
    expect(await page.locator("#note").inputValue()).toBe(before);
    await expect(page.locator('[data-command="bold"]')).toBeDisabled();
  });

  test("a disabled fieldset disables the editor and re-enables it", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: "<p>Hello</p>", fieldset: true }));
    const editor = page.locator(".rt-editor");
    await expect(editor).toHaveAttribute("contenteditable", "true");

    await page.evaluate(() => {
      document.querySelector("fieldset").disabled = true;
    });
    await expect(editor).toHaveAttribute("contenteditable", "false");
    await expect(editor).toHaveAttribute("aria-disabled", "true");
    await expect(page.locator('[data-command="bold"]')).toBeDisabled();

    await page.evaluate(() => {
      document.querySelector("fieldset").disabled = false;
    });
    await expect(editor).toHaveAttribute("contenteditable", "true");
  });

  test("a <rich-text> moved to another form follows its reset and fieldset", async ({ page }) => {
    await open(page);
    await page.evaluate(async () => {
      defineRichText();
      document.querySelector("#root").innerHTML =
        '<form id="old"><rich-text id="host"><textarea name="a"><p>Initial</p></textarea></rich-text></form>' +
        '<form id="next"><fieldset disabled></fieldset></form>';
      const richText = await document.querySelector("#host").whenReady();
      richText.setHTML("<p>Changed</p>");
      document.querySelector("#next fieldset").append(document.querySelector("#host"));
    });
    const editor = page.locator("#host .rt-editor");
    await expect(editor).toHaveAttribute("contenteditable", "false");
    await expect(editor).toHaveAttribute("aria-disabled", "true");

    await page.evaluate(() => {
      document.querySelector("#next fieldset").disabled = false;
    });
    await expect(editor).toHaveAttribute("contenteditable", "true");

    await page.evaluate(() => document.querySelector("#next").reset());
    await expect(editor).toHaveText("Initial");
    await expect(page.locator("#host textarea")).toHaveValue("<p>Initial</p>");
  });

  test("invalid focuses the editor only when it is the first invalid control", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ attrs: { required: true } }));
    await page.evaluate(() => document.querySelector("#form").requestSubmit());
    await expect(page.locator(".rt-editor")).toBeFocused();
    expect(await page.evaluate(() => window.events)).toContain("richtext:invalid");

    await page.evaluate(() => mount({ attrs: { required: true }, before: '<input id="first" required>' }));
    await page.evaluate(() => document.querySelector("#form").requestSubmit());
    await expect(page.locator("#first")).toBeFocused();
    expect(await page.evaluate(() => window.events)).toContain("richtext:invalid");
  });
});

test.describe("sanitizer", () => {
  test("applies the toolbar link policy and strips mention attributes elsewhere", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({
        html:
          '<p contenteditable="true" data-id="x">' +
          '<a href="https://ok.test">ok</a> <a href="vbscript:msgbox(1)">vb</a> <a href="ftp://x.test">ftp</a> ' +
          '<a href=" JaVaScRiPt:alert(1)">js</a> <a href="/rel">rel</a> <a>bare</a> ' +
          '<span data-rt-mention="person" data-id="p1" contenteditable="true" title="t"><b>@Ann</b></span>' +
          "</p>",
      }),
    );
    const value = await page.locator("#note").inputValue();
    expect(value).toContain('href="https://ok.test"');
    expect(value).toContain('href="/rel"');
    expect(value).not.toMatch(/vbscript|ftp:|javascript|<a>/i);
    expect(value).toContain("vb");
    expect(value).toContain(
      '<span data-rt-mention="person" data-id="p1" contenteditable="false">@Ann</span>',
    );
    expect(value).not.toContain('contenteditable="true"');
    expect(value).not.toMatch(/<p [^>]*data-id/);
  });

  test("normalizes link targets and rel tokens through a sanitizer round trip", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({
        html:
          '<p><a href="/blank" target="_blank" rel="opener nofollow invalid noopener">blank</a>' +
          '<a href="/self" target="_self" rel="noreferrer ugc">self</a>' +
          '<a href="/other" target="_parent" rel="sponsored opener">other</a></p>',
      }),
    );
    const readLinks = () =>
      page
        .locator(".rt-editor a")
        .evaluateAll((links) => links.map((link) => [link.getAttribute("target"), link.getAttribute("rel")]));
    expect(await readLinks()).toEqual([
      ["_blank", "noopener nofollow"],
      [null, "noreferrer ugc"],
      [null, "sponsored"],
    ]);

    const value = await page.locator("#note").inputValue();
    await page.evaluate((html) => rt.setHTML(html), value);
    expect(await page.locator("#note").inputValue()).toBe(value);
    expect(await readLinks()).toEqual([
      ["_blank", "noopener nofollow"],
      [null, "noreferrer ugc"],
      [null, "sponsored"],
    ]);
  });

  test("inline styles written into the live editor never reach the value", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: `<p>a ${MENTION} style="x"</p>` }));
    await page.evaluate(() => {
      rt.surface.querySelector("p").style.color = "red";
      rt.surface.querySelector("[data-rt-mention]").style.caretColor = "transparent";
    });
    await page.evaluate(() => caretIn(' style="x"', 10));
    await page.keyboard.type("!");
    await expect(page.locator("#note")).toHaveValue(
      '<p>a <span data-rt-mention="person" data-id="p1" contenteditable="false">@Ann</span> style="x"!</p>',
    );
  });

  test("paste goes through the sanitizer", async ({ page, browserName }) => {
    test.skip(browserName === "firefox", "Firefox ignores clipboardData on synthetic paste events");
    await open(page);
    await page.evaluate(() => mount({ html: "<p>Start</p>" }));
    await page.evaluate(() => caretIn("Start", 5));
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData(
        "text/html",
        '<p> <a href="vbscript:x">bad</a> <u>under</u><img src="x" onerror="window.XSS=1"><script>window.XSS=1</script></p>',
      );
      data.setData("text/plain", " bad under");
      rt.surface.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
    });
    await expect(page.locator(".rt-editor")).toContainText("under");
    const value = await page.locator("#note").inputValue();
    expect(value).not.toMatch(/vbscript|<u>|<img|<script|onerror/);
    expect(await page.evaluate(() => window.XSS)).toBeUndefined();
  });

  test("typed URLs are auto-linked only within the link policy", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount());
    await page.locator(".rt-editor").click();
    await page.keyboard.type("ftp://files.test and https://ok.test done");
    await expect(page.locator(".rt-editor a")).toHaveCount(1);
    await expect(page.locator(".rt-editor a")).toHaveAttribute("href", "https://ok.test");
    expect(await page.locator("#note").inputValue()).not.toContain('href="ftp:');

    await page.evaluate(() => mount());
    await page.locator(".rt-editor").click();
    await page.keyboard.type("%41lice@example.com ");
    await expect(page.locator(".rt-editor a")).toHaveAttribute("href", "mailto:%41lice@example.com");

    await page.evaluate(() => mount());
    await page.locator(".rt-editor").click();
    await page.keyboard.type(`${"a".repeat(64)}.x@example.com `);
    await expect(page.locator(".rt-editor a")).toHaveCount(0);

    await page.evaluate(() => mount());
    await page.locator(".rt-editor").click();
    await page.keyboard.type("...alice@example.com ");
    await expect(page.locator(".rt-editor a")).toHaveCount(0);
  });

  test("the sanitizer cannot be replaced through options", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({
        html: '<p onclick="window.XSS=1">Hello</p>',
        options: {
          sanitizeToDOMFragment(html) {
            const template = document.createElement("template");
            template.innerHTML = html;
            return template.content;
          },
        },
      }),
    );
    await page.locator(".rt-editor p").click();
    await expect(page.locator("#note")).toHaveValue("<p>Hello</p>");
    expect(await page.evaluate(() => window.XSS)).toBeUndefined();
  });

  test("Squire shortcuts outside the vocabulary are disabled", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: "<p>Hello</p>" }));
    await page.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(rt.surface.querySelector("p"));
      rt.squire.focus();
      rt.squire.setSelection(range);
    });
    for (const key of ["Control+u", "Meta+u", "Control+Shift+7", "Control+Shift+5", "Control+Shift+6"]) {
      await page.keyboard.press(key);
    }
    expect(await page.locator("#note").inputValue()).toBe("<p>Hello</p>");
  });
});

/** Real clipboard shapes, trimmed: what each source puts in text/html. */
const CLIPBOARDS = {
  docs: '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1a2b"><p dir="ltr" style="line-height:1.38;margin-top:0pt;"><span style="font-size:11pt;font-family:Arial;font-weight:400;">Plain </span><span style="font-size:11pt;font-weight:700;">bold</span><span style="font-style:italic;font-weight:400;"> italic</span></p><h2 dir="ltr"><span style="font-size:16pt;font-weight:400;">Heading</span></h2><ul style="margin-top:0;"><li dir="ltr" style="list-style-type:disc;"><p dir="ltr" role="presentation"><span style="font-weight:400;">One</span></p></li><li dir="ltr"><p dir="ltr" role="presentation"><span>Two</span></p></li></ul></b><br class="Apple-interchange-newline">',
  word: "<html xmlns:o=\"urn:schemas-microsoft-com:office:office\"><head><style>p.MsoNormal{margin:0cm;font-family:Calibri}</style></head><body lang=FR><!--StartFragment--><p class=MsoListParagraphCxSpFirst style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol;mso-list:Ignore'>·<span style='font:7.0pt \"Times New Roman\"'>&nbsp;&nbsp;&nbsp;&nbsp; </span></span><![endif]>First<o:p></o:p></p><p class=MsoListParagraphCxSpLast style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol;mso-list:Ignore'>·<span style='font:7.0pt \"Times New Roman\"'>&nbsp;&nbsp;&nbsp;&nbsp; </span></span><![endif]>Second<o:p></o:p></p><p class=MsoListParagraphCxSpFirst style='text-indent:-18.0pt;mso-list:l1 level1 lfo2'><![if !supportLists]><span style='mso-list:Ignore'>1.<span style='font:7.0pt \"Times New Roman\"'>&nbsp;&nbsp; </span></span><![endif]>Step<o:p></o:p></p><p class=MsoNormal><b>Bold</b> and <i>italic</i> text<o:p></o:p></p><!--EndFragment--></body></html>",
  web: '<div class="post"><h1>Title</h1><div>Line one</div><div>Line <strong>two</strong></div></div><pre>code a\ncode b\n</pre><table><tbody><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></tbody></table><p style="font-weight:bold">Styled para</p>',
  chat: '<meta charset="utf-8"><span>Hi <b data-stringify-type="bold">team</b></span><br><span>Next <i>line</i></span><div data-stringify-type="pre"><pre>x = 1\ny = 2</pre></div>',
};

/** Dispatch a synthetic paste on the editor: `entries` maps MIME types to data, `files` to file names. */
function paste(page, entries) {
  return page.evaluate((entries) => {
    const data = new DataTransfer();
    for (const [type, value] of Object.entries(entries)) {
      if (type === "files")
        for (const name of value) data.items.add(new File(["x"], name, { type: "image/png" }));
      else data.setData(type, value);
    }
    rt.surface.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, entries);
}

test.describe("paste", () => {
  test("Google Docs, Word, web and chat clipboards keep what the vocabulary can express", async ({
    page,
  }) => {
    await open(page);
    const expected = {
      docs: "<p>Plain <b>bold</b><i> italic</i></p><p><b>Heading</b></p><ul><li>One</li><li>Two</li></ul>",
      word: "<ul><li>First</li><li>Second</li></ul><ol><li>Step</li></ol><p><b>Bold</b> and <i>italic</i> text</p>",
      web:
        "<p><b>Title</b></p><p>Line one</p><p>Line <b>two</b></p><p>code a<br>code b</p><p>A B</p><p>1 2</p>" +
        "<p><b>Styled para</b></p>",
      chat: "<p>Hi <b>team</b></p><p>Next <i>line</i></p><p>x = 1<br>y = 2</p>",
    };
    for (const [source, html] of Object.entries(CLIPBOARDS)) {
      await page.evaluate((html) => mount({ html }), html);
      await expect(page.locator("#note"), source).toHaveValue(expected[source]);
    }
  });

  test("a Docs paste lands as blocks; an inline styled paste stays in the paragraph", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "Firefox ignores clipboardData on synthetic paste events");
    await open(page);
    await page.evaluate(() => mount({ html: "<p>Start</p>" }));
    await page.evaluate(() => caretIn("Start", 5));
    await paste(page, {
      "text/html": '<span style="font-weight:700">Bold</span> tail',
      "text/plain": "Bold tail",
    });
    // Squire keeps a trailing <br> after a paste; what matters is one paragraph.
    await expect(page.locator("#note")).toHaveValue(/^<p>Start<b>Bold<\/b> tail(<br>)?<\/p>$/);

    await page.evaluate(() => mount({ html: "<p>Start</p>" }));
    await page.evaluate(() => caretIn("Start", 5));
    await paste(page, { "text/html": CLIPBOARDS.docs, "text/plain": "Plain bold italic" });
    await expect(page.locator("#note")).toHaveValue(/<ul><li>One<\/li><li>Two(<br>)?<\/li><\/ul>/);
    const value = await page.locator("#note").inputValue();
    expect(value).toContain("<b>bold</b>");
    expect(value).not.toMatch(/<div|<h2|<span|style=|docs-internal/);
  });

  test("Squire's own blocks are paragraphs in the value", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: "<p>item</p>" }));
    await page.locator(".rt-editor p").click();
    await page.getByRole("button", { name: "Bulleted list" }).click();
    await expect(page.locator("#note")).toHaveValue(/^<ul><li>item<\/li><\/ul>/);
    expect(await page.locator("#note").inputValue()).not.toContain("<div");
  });

  test("pasting a URL over selected text links that text", async ({ page, browserName }) => {
    test.skip(browserName === "firefox", "Firefox ignores clipboardData on synthetic paste events");
    await open(page);
    const select = () =>
      page.evaluate(() => {
        const text = rt.surface.querySelector("p").firstChild;
        const range = document.createRange();
        range.setStart(text, 6);
        range.setEnd(text, 11);
        rt.squire.focus();
        rt.squire.setSelection(range);
      });
    await page.evaluate(() => mount({ html: "<p>Hello world</p>" }));
    await select();
    // Copying a URL usually puts HTML on the clipboard too; Squire alone would replace the text.
    await paste(page, {
      "text/html": '<a href="https://ok.test/page">https://ok.test/page</a>',
      "text/plain": "https://ok.test/page",
    });
    await expect(page.locator("#note")).toHaveValue('<p>Hello <a href="https://ok.test/page">world</a></p>');

    // Outside the link policy: an ordinary paste.
    await page.evaluate(() => mount({ html: "<p>Hello world</p>" }));
    await select();
    await paste(page, { "text/plain": "ftp://files.test" });
    await expect(page.locator("#note")).toHaveValue(/^<p>Hello(&nbsp;| )ftp:\/\/files\.test(<br>)?<\/p>$/);

    // A punctuation-first recipient is linked whole, never restarted after the punctuation.
    await page.evaluate(() => mount({ html: "<p>Hello world</p>" }));
    await select();
    await paste(page, { "text/plain": "%41lice@example.com" });
    await expect(page.locator("#note")).toHaveValue(
      '<p>Hello <a href="mailto:%41lice@example.com">world</a></p>',
    );
  });

  test("pasting a URL over a mention-intersecting selection is rejected explicitly", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "Firefox ignores clipboardData on synthetic paste events");
    await open(page);
    await page.evaluate(() => {
      mount({ html: `<p>a${MENTION}bc</p>` });
      const label = rt.surface.querySelector("[data-rt-mention]").firstChild;
      const after = [...rt.surface.querySelector("p").childNodes].find((node) => node.data === "bc");
      const range = document.createRange();
      range.setStart(label, 2);
      range.setEnd(after, 1);
      rt.squire.focus();
      rt.squire.setSelection(range);
    });
    await paste(page, { "text/plain": "https://mention.test/page" });
    await expect(page.locator("#note")).toHaveValue(
      '<p>a<span data-rt-mention="person" data-id="p1" contenteditable="false">@Ann</span>bc</p>',
    );
    await expect(page.locator('.rt-editor a[href="https://mention.test/page"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.events)).toContain("richtext:linkerror");
  });

  test("pasting a URL over an existing rich link edits it in place", async ({ page, browserName }) => {
    test.skip(browserName === "firefox", "Firefox ignores clipboardData on synthetic paste events");
    await open(page);
    await page.evaluate(() => {
      mount({ html: '<p><a href="/old" target="_blank" rel="noopener"><b>rich</b> text</a></p>' });
      const rich = rt.surface.querySelector("b").firstChild;
      const range = document.createRange();
      range.setStart(rich, 1);
      range.setEnd(rich, 3);
      rt.squire.focus();
      rt.squire.setSelection(range);
    });
    await paste(page, { "text/plain": "https://new.test/page" });
    await expect(page.locator("#note")).toHaveValue(
      '<p><a href="https://new.test/page" target="_blank" rel="noopener"><b>rich</b> text</a></p>',
    );
  });

  test("pasted and dropped files are handed to the application, never inserted", async ({
    page,
    browserName,
  }) => {
    await open(page);
    await page.evaluate(() => mount({ html: "<p>Start</p>" }));
    await page.evaluate(() => {
      window.handed = [];
      rt.source.addEventListener("richtext:files", (event) =>
        window.handed.push({
          source: event.detail.source,
          names: event.detail.files.map((file) => file.name),
        }),
      );
    });

    const dropPrevented = await page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(new File(["x"], "dropped.pdf", { type: "application/pdf" }));
      const box = rt.surface.getBoundingClientRect();
      const init = {
        dataTransfer: data,
        bubbles: true,
        cancelable: true,
        clientX: box.x + 5,
        clientY: box.y + 5,
      };
      return !rt.surface.dispatchEvent(new DragEvent("drop", init));
    });
    expect(dropPrevented).toBe(true);
    await expect(page.locator("#note")).toHaveValue("<p>Start</p>");

    const expected = [{ source: "drop", names: ["dropped.pdf"] }];
    if (browserName !== "firefox") {
      await page.evaluate(() => caretIn("Start", 5));
      await paste(page, { files: ["shot.png"] });
      // Word and Excel put an image rendering next to the text: that stays a text paste.
      await paste(page, { "text/plain": "typed", files: ["render.png"] });
      await expect(page.locator("#note")).toHaveValue(/^<p>Starttyped(<br>)?<\/p>$/);
      expected.push({ source: "paste", names: ["shot.png"] });
    }
    expect(await page.evaluate(() => window.handed)).toEqual(expected);
  });
});

test.describe("links", () => {
  /** @param {import("@playwright/test").Page} page */
  async function mountLinks(page) {
    await open(page);
    await page.evaluate(() =>
      mount({
        html: '<p>Go <a href="https://a.test">here</a> now</p>',
        options: { requestLink: () => window.nextLink },
      }),
    );
  }

  test("edits the existing link from a collapsed caret", async ({ page }) => {
    await mountLinks(page);
    await page.evaluate(() => {
      window.nextLink = "https://b.test";
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator(".rt-editor a")).toHaveAttribute("href", "https://b.test");
    await expect(page.locator(".rt-editor a")).toHaveText("here");
    await expect(page.locator(".rt-editor")).toHaveText("Go here now");
  });

  test("an empty answer removes the link around the caret", async ({ page }) => {
    await mountLinks(page);
    await page.evaluate(() => {
      window.nextLink = "";
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator(".rt-editor a")).toHaveCount(0);
    await expect(page.locator(".rt-editor")).toHaveText("Go here now");
  });

  test("an async answer applies to the selection it was asked for", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: "<p>Hello world</p>",
        options: { requestLink: () => new Promise((resolve) => (window.resolveLink = resolve)) },
      });
      caretIn("Hello world", 0);
      const range = rt.squire.getSelection();
      range.setEnd(range.startContainer, 5);
      rt.squire.setSelection(range);
    });
    await page.locator('[data-command="link"]').click();
    await page.evaluate(() => {
      caretIn("Hello world", 11);
      window.resolveLink("https://a.test");
    });
    await expect(page.locator(".rt-editor a")).toHaveText("Hello");
    await expect(page.locator("#note")).toHaveValue('<p><a href="https://a.test">Hello</a> world</p>');
  });

  test("an async answer is dropped when the target content changes meanwhile", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: '<p>Go <a href="/old">here</a> now</p>',
        options: {
          requestLink: ({ signal }) => {
            window.linkSignal = signal;
            return new Promise((resolve) => (window.resolveLink = resolve));
          },
        },
      });
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    // Mutation and resolution in the same task exercise the final content check, not only observer ordering.
    await page.evaluate(() => {
      rt.surface.querySelector("a").firstChild.data = "changed";
      window.resolveLink({ href: "/new", text: "Replacement" });
    });
    await expect.poll(() => page.evaluate(() => window.linkSignal.aborted)).toBe(true);
    await expect(page.locator('.rt-editor a[href="/new"]')).toHaveCount(0);
    await expect(page.locator(".rt-editor")).not.toHaveText(/Replacement/);
  });

  test("an async answer is dropped after readonly, content replacement or a newer request", async ({
    page,
  }) => {
    await open(page);
    await page.evaluate(() => {
      window.resolvers = [];
      mount({
        html: "<p>Hello</p>",
        options: { requestLink: () => new Promise((resolve) => window.resolvers.push(resolve)) },
      });
      caretIn("Hello", 2);
    });
    const button = page.locator('[data-command="link"]');

    await button.click();
    await page.evaluate(() => {
      rt.source.readOnly = true;
      window.resolvers[0]("https://a.test");
    });
    await page.waitForTimeout(50);
    await page.evaluate(() => {
      rt.source.readOnly = false;
      caretIn("Hello", 2);
    });

    await button.click();
    await page.evaluate(() => {
      rt.setHTML("<p>Hello</p>");
      window.resolvers[1]("https://b.test");
    });
    await page.waitForTimeout(50);
    await page.evaluate(() => caretIn("Hello", 2));

    await button.click();
    await button.click();
    await page.evaluate(() => {
      window.resolvers[2]("https://stale.test");
      window.resolvers[3]("https://c.test");
    });
    // Only the newest answer lands (from a bare caret, Squire inserts the URL as the link text).
    await expect(page.locator(".rt-editor a")).toHaveCount(1);
    await expect(page.locator(".rt-editor a")).toHaveAttribute("href", "https://c.test");
  });

  for (const state of ["readonly", "disabled", "fieldset"]) {
    test(`an async answer stays cancelled after ${state} is cleared`, async ({ page }) => {
      await open(page);
      await page.evaluate((state) => {
        mount({
          html: "<p>Hello</p>",
          fieldset: state === "fieldset",
          options: { requestLink: () => new Promise((resolve) => (window.resolveLink = resolve)) },
        });
        caretIn("Hello", 2);
      }, state);
      const button = page.locator('[data-command="link"]');
      await button.click();

      const target = page.locator(state === "fieldset" ? "fieldset" : "#note");
      const attribute = state === "readonly" ? "readonly" : "disabled";
      await target.evaluate((node, attribute) => node.setAttribute(attribute, ""), attribute);
      await expect(button).toBeDisabled();
      await target.evaluate((node, attribute) => node.removeAttribute(attribute), attribute);
      await expect(button).toBeEnabled();

      await page.evaluate(async () => {
        window.resolveLink("https://stale.test");
        await Promise.resolve();
      });
      await expect(page.locator(".rt-editor a")).toHaveCount(0);
      await expect(page.locator("#note")).toHaveValue("<p>Hello</p>");
      expect(await page.evaluate(() => window.events)).not.toContain("input");

      // Re-enabling still allows a newly requested link.
      await page.evaluate(() => caretIn("Hello", 2));
      await button.click();
      await page.evaluate(() => window.resolveLink("https://fresh.test"));
      await expect(page.locator(".rt-editor a")).toHaveAttribute("href", "https://fresh.test");
    });
  }

  test("edits a selection through the default anchored link panel", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({ html: "<p>Hello world</p>" });
      window.submits = 0;
      document.querySelector("#form").addEventListener("submit", () => window.submits++);
      caretIn("Hello world", 0);
      const range = rt.squire.getSelection();
      range.setEnd(range.startContainer, 5);
      rt.squire.setSelection(range);
    });

    await page.locator('[data-command="link"]').click();
    const panel = page.locator(".rt-link-panel");
    await expect(panel).toBeVisible();
    await expect(page.getByLabel("URL")).toBeFocused();
    await expect(page.getByRole("button", { name: "Remove" })).toBeHidden();
    await page.getByLabel("URL").fill("https://a.test");
    await page.getByRole("button", { name: "Apply" }).click();

    expect(await page.evaluate(() => window.submits)).toBe(0);
    await expect(panel).toBeHidden();
    await expect(page.locator(".rt-editor")).toBeFocused();
    await expect(page.locator("#note")).toHaveValue('<p><a href="https://a.test">Hello</a> world</p>');
  });

  test("prefills, removes and cancels the default link panel", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({ html: '<p>Go <a href="https://a.test">here</a> now</p>' });
      caretIn("here", 2);
    });

    await page.locator('[data-command="link"]').click();
    const panel = page.locator(".rt-link-panel");
    await expect(page.getByLabel("URL")).toHaveValue("https://a.test");
    await page.getByRole("button", { name: "Remove" }).click();
    await expect(page.locator(".rt-editor a")).toHaveCount(0);

    await page.evaluate(() => caretIn("Go here now", 10));
    await page.locator('[data-command="link"]').click();
    await page.getByLabel("URL").fill("https://discarded.test");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(page.locator(".rt-editor")).toBeFocused();
    await expect(page.locator(".rt-editor a")).toHaveCount(0);

    await page.locator('[data-command="link"]').click();
    await page.getByLabel("URL").fill("https://enter.test");
    await page.getByLabel("URL").press("Enter");
    await expect(panel).toBeHidden();
    await expect(page.locator(".rt-editor a")).toHaveCount(1);
  });

  test("does not submit the link panel while IME composition is confirming", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({ html: "<p>Hello</p>" });
      caretIn("Hello", 2);
    });

    await page.locator('[data-command="link"]').click();
    const panel = page.locator(".rt-link-panel");
    const input = page.getByLabel("URL");
    await input.fill("https://ime.test");
    await input.evaluate((element) => {
      element.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true }),
      );
    });
    await expect(panel).toBeVisible();
    await expect(page.locator(".rt-editor a")).toHaveCount(0);

    await input.evaluate((element) => {
      element.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", isComposing: false, bubbles: true, cancelable: true }),
      );
    });
    await expect(panel).toBeHidden();
    await expect(page.locator(".rt-editor a")).toHaveAttribute("href", "https://ime.test");
  });

  test("keeps an open link panel anchored when the toolbar is rebuilt", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: () => new Promise((resolve) => (window.resolveAvailability = resolve)),
        create: async () => ({ prompt: async () => "<p>x</p>", destroy() {} }),
      };
      mount({ html: "<p>Hello</p>", options: { toolbar: "link || ai" } });
      caretIn("Hello", 2);
    });

    await page.locator('[data-command="link"]').click();
    await page.getByLabel("URL").fill("https://kept.test");
    await page.evaluate(() => window.resolveAvailability("available"));
    await expect(page.locator('[data-command="ai"]')).toHaveCount(1);
    await expect(page.locator(".rt-link-panel")).toBeVisible();
    await expect(page.getByLabel("URL")).toBeFocused();
    await expect(page.getByLabel("URL")).toHaveValue("https://kept.test");
  });

  test("closes the default link panel when the request context is replaced", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({ html: "<p>Hello</p>" });
      caretIn("Hello", 2);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator(".rt-link-panel")).toBeVisible();
    await page.locator(".rt-editor").click();
    await expect(page.locator(".rt-link-panel")).toBeHidden();

    await page.locator('[data-command="link"]').click();
    await expect(page.locator(".rt-link-panel")).toBeVisible();
    await page.evaluate(() => rt.setHTML("<p>Replacement</p>"));
    await expect(page.locator(".rt-link-panel")).toBeHidden();
  });

  test("refuses unsafe schemes with richtext:linkerror", async ({ page }) => {
    await mountLinks(page);
    await page.evaluate(() => {
      window.nextLink = "javascript:alert(1)";
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    await expect.poll(() => page.evaluate(() => window.events)).toContain("richtext:linkerror");
    await expect(page.locator(".rt-editor a")).toHaveAttribute("href", "https://a.test");
  });

  test("inserts a structured link with text, target and rel", async ({ page }) => {
    await mountLinks(page);
    await page.evaluate(() => {
      rt.setHTML("<p>Hello</p>");
      window.nextLink = { href: "/docs", text: "Documentation", target: "_blank" };
      caretIn("Hello", 5);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator("#note")).toHaveValue(
      '<p>Hello<a href="/docs" target="_blank" rel="noopener">Documentation</a></p>',
    );
  });

  test("uses the URL as text for a structured insertion without text", async ({ page }) => {
    await mountLinks(page);
    await page.evaluate(() => {
      rt.setHTML("<p>Hello</p>");
      window.nextLink = { href: "mailto:hello@example.com" };
      caretIn("Hello", 5);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator(".rt-editor a")).toHaveText("mailto:hello@example.com");
    await expect(page.locator("#note")).toHaveValue(
      '<p>Hello<a href="mailto:hello@example.com">mailto:hello@example.com</a></p>',
    );
  });

  test("wraps a selection without flattening its inline formatting", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: "<p>Hello <b>bold</b> end</p>",
        options: { requestLink: () => window.nextLink },
      });
      window.nextLink = { href: "/selection", target: "_blank" };
      caretIn("bold", 0);
      const range = rt.squire.getSelection();
      range.setEnd(range.startContainer, 4);
      rt.squire.setSelection(range);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator("#note")).toHaveValue(
      '<p>Hello <b><a href="/selection" target="_blank" rel="noopener">bold</a></b> end</p>',
    );
  });

  test("rich selections use Squire's adjacent-link representation", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: "<p>Hello <b>bold</b> plain <i>italic</i> end</p>",
        options: { requestLink: () => window.nextLink },
      });
      window.nextLink = { href: "/x" };
      const bold = rt.surface.querySelector("b").firstChild;
      const italic = rt.surface.querySelector("i").firstChild;
      const range = document.createRange();
      range.setStart(bold, 1);
      range.setEnd(italic, 3);
      rt.squire.setSelection(range);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator("#note")).toHaveValue(
      '<p>Hello <b>b<a href="/x">old</a></b><a href="/x"> plain </a><i><a href="/x">ita</a>lic</i> end</p>',
    );
  });

  test("wraps each block of a multi-block selection instead of nesting blocks in a link", async ({
    page,
  }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: "<p>First</p><p>Second</p>",
        options: { requestLink: () => window.nextLink },
      });
      window.nextLink = { href: "/blocks" };
      const walker = document.createTreeWalker(rt.surface, NodeFilter.SHOW_TEXT);
      const first = walker.nextNode();
      const second = walker.nextNode();
      const range = document.createRange();
      range.setStart(first, 2);
      range.setEnd(second, 3);
      rt.squire.setSelection(range);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator("#note")).toHaveValue(
      '<p>Fi<a href="/blocks">rst</a></p><p><a href="/blocks">Sec</a>ond</p>',
    );
  });

  test("linking across a nested list preserves the list structure and parent text", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: "<ul><li>Parent<ul><li>Child</li></ul></li><li>Sibling</li></ul>",
        options: { requestLink: () => window.nextLink },
      });
      window.nextLink = { href: "/nested" };
      const walker = document.createTreeWalker(rt.surface, NodeFilter.SHOW_TEXT);
      const texts = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node);
      const parent = texts.find((node) => node.data === "Parent");
      const sibling = texts.find((node) => node.data === "Sibling");
      const range = document.createRange();
      range.setStart(parent, 2);
      range.setEnd(sibling, 3);
      rt.squire.setSelection(range);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator("#note")).toHaveValue(
      '<ul><li><p>Pa<a href="/nested">rent</a></p><ul><li><a href="/nested">Child</a></li></ul></li><li><a href="/nested">Sib</a>ling</li></ul>',
    );
  });

  test("explicit replacement text uses Squire block normalization", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: "<p>First</p><p>Second</p>",
        options: { requestLink: () => window.nextLink },
      });
      window.nextLink = { href: "/blocks", text: "Both" };
      const walker = document.createTreeWalker(rt.surface, NodeFilter.SHOW_TEXT);
      const first = walker.nextNode();
      const second = walker.nextNode();
      const range = document.createRange();
      range.setStart(first, 2);
      range.setEnd(second, 3);
      rt.squire.setSelection(range);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator("#note")).toHaveValue('<p>Fi<a href="/blocks">Both</a>ond</p>');
  });

  test("link creation intersecting a mention is rejected", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({ html: `<p>a${MENTION}bc</p>`, options: { requestLink: () => window.nextLink } });
      window.nextLink = { href: "/mention" };
      const label = rt.surface.querySelector("[data-rt-mention]").firstChild;
      const after = [...rt.surface.querySelector("p").childNodes].find((node) => node.data === "bc");
      const range = document.createRange();
      range.setStart(label, 2);
      range.setEnd(after, 1);
      rt.squire.setSelection(range);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator('.rt-editor a[href="/mention"]')).toHaveCount(0);
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveText("@Ann");
    expect(await page.evaluate(() => window.events)).toContain("richtext:linkerror");
  });

  test("editing a rich link without text preserves inline content, title and target", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html:
          '<p>Go <a href="https://a.test" title="hint" target="_blank"><b>here</b><i>now</i>' +
          MENTION +
          "</a> end</p>",
        options: { requestLink: () => window.nextLink },
      });
      window.nextLink = { href: "/documents/report" };
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    const link = page.locator(".rt-editor a");
    await expect(link).toHaveAttribute("href", "/documents/report");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener");
    await expect(link).toHaveAttribute("title", "hint");
    expect(await link.evaluate((node) => node.innerHTML)).toContain("<b>here</b><i>now</i>");
    await expect(link.locator("[data-rt-mention]")).toHaveText("@Ann");
  });

  test("explicit target self removes a target and explicit text flattens a rich link", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: '<p>Go <a href="https://a.test" target="_blank"><b>here</b></a> end</p>',
        options: { requestLink: () => window.nextLink },
      });
      window.nextLink = { href: "/plain", text: "plain", target: "_self" };
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    const link = page.locator(".rt-editor a");
    await expect(link).toHaveAttribute("href", "/plain");
    await expect(link).not.toHaveAttribute("target", "_blank");
    await expect(link).toHaveText("plain");
    expect(await link.evaluate((node) => node.innerHTML)).toBe("plain");
  });

  test("whitespace-only replacement text is treated as absent", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: '<p>Go <a href="https://a.test"><b>here</b></a> now</p>',
        options: { requestLink: () => window.nextLink },
      });
      window.nextLink = { href: "/edited", text: "   " };
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator("#note")).toHaveValue('<p>Go <a href="/edited"><b>here</b></a> now</p>');
  });

  test("a structured empty href removes the link", async ({ page }) => {
    await mountLinks(page);
    await page.evaluate(() => {
      window.nextLink = { href: "" };
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator(".rt-editor a")).toHaveCount(0);
    await expect(page.locator(".rt-editor")).toHaveText("Go here now");
  });

  test("link requests receive the enriched context and cancellation signal", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.contexts = [];
      mount({
        html: '<p>Go <a href="https://a.test" target="_blank">here</a></p>',
        options: {
          requestLink: (context) => {
            window.contexts.push(context);
            return null;
          },
        },
      });
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    await expect.poll(() => page.evaluate(() => window.contexts.length)).toBe(1);
    const context = await page.evaluate(() => ({
      href: window.contexts[0].href,
      text: window.contexts[0].text,
      target: window.contexts[0].target,
      canRemove: window.contexts[0].canRemove,
      aborted: window.contexts[0].signal.aborted,
    }));
    expect(context).toEqual({
      href: "https://a.test",
      text: "here",
      target: "_blank",
      canRemove: true,
      aborted: false,
    });
  });

  test("content replacement aborts a pending custom link request", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: "<p>Hello</p>",
        options: {
          requestLink: (context) => {
            window.linkSignal = context.signal;
            return new Promise(() => {});
          },
        },
      });
      caretIn("Hello", 2);
    });
    await page.locator('[data-command="link"]').click();
    expect(await page.evaluate(() => window.linkSignal.aborted)).toBe(false);
    await page.evaluate(() => rt.setHTML("<p>Replacement</p>"));
    expect(await page.evaluate(() => window.linkSignal.aborted)).toBe(true);
  });

  test("undo and redo treat a structured link insertion as one edit", async ({ page }) => {
    await mountLinks(page);
    await page.evaluate(() => {
      rt.setHTML("<p>Hello</p>");
      window.nextLink = { href: "/undo", text: "link", target: "_blank" };
      caretIn("Hello", 5);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator('[data-command="undo"]')).toBeEnabled();
    await expect(page.locator("#note")).toHaveValue(
      '<p>Hello<a href="/undo" target="_blank" rel="noopener">link</a></p>',
    );

    await page.locator('[data-command="undo"]').click();
    await expect(page.locator("#note")).toHaveValue("<p>Hello</p>");
    await page.locator('[data-command="redo"]').click();
    await expect(page.locator("#note")).toHaveValue(
      '<p>Hello<a href="/undo" target="_blank" rel="noopener">link</a></p>',
    );
  });

  test("undo and redo treat a rich link attribute edit as one edit", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: '<p>Go <a href="https://a.test"><b>here</b></a> now</p>',
        options: { requestLink: () => window.nextLink, toolbar: "link || undo redo" },
      });
      window.nextLink = { href: "/edited", target: "_blank" };
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.locator("#note")).toHaveValue(
      '<p>Go <a href="/edited" target="_blank" rel="noopener"><b>here</b></a> now</p>',
    );
    await expect(page.locator('[data-command="undo"]')).toBeEnabled();

    await page.locator('[data-command="undo"]').click();
    await expect(page.locator("#note")).toHaveValue('<p>Go <a href="https://a.test"><b>here</b></a> now</p>');
    await page.locator('[data-command="redo"]').click();
    await expect(page.locator("#note")).toHaveValue(
      '<p>Go <a href="/edited" target="_blank" rel="noopener"><b>here</b></a> now</p>',
    );
  });

  test("the default panel treats a selection extending outside a link as new link creation", async ({
    page,
  }) => {
    await open(page);
    await page.evaluate(() => {
      mount({ html: '<p><a href="/old" target="_blank" rel="noopener">old</a> tail</p>' });
      const paragraph = rt.surface.querySelector("p");
      const linkText = paragraph.querySelector("a").firstChild;
      const tail = paragraph.lastChild;
      const range = document.createRange();
      range.setStart(linkText, 1);
      range.setEnd(tail, 2);
      rt.squire.setSelection(range);
    });
    await page.locator('[data-command="link"]').click();
    const panel = page.locator(".rt-link-panel");
    await expect(panel.locator("input").first()).toHaveValue("");
    await expect(panel.getByRole("checkbox")).not.toBeChecked();
    await panel.locator("input").first().fill("/new");
    await panel.getByRole("button", { name: "Apply" }).click();
    const link = page.locator('.rt-editor a[href="/new"]');
    await expect(link).not.toHaveAttribute("target", /./);
  });

  test("the default panel does not flatten an untouched multiline selection", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({ html: "<p>First</p><p>Second</p>" });
      const walker = document.createTreeWalker(rt.surface, NodeFilter.SHOW_TEXT);
      const first = walker.nextNode();
      const second = walker.nextNode();
      const range = document.createRange();
      range.setStart(first, 2);
      range.setEnd(second, 3);
      rt.squire.setSelection(range);
    });
    await page.locator('[data-command="link"]').click();
    const panel = page.locator(".rt-link-panel");
    await panel.locator("input").first().fill("/blocks");
    await panel.getByRole("button", { name: "Apply" }).click();
    await expect(page.locator("#note")).toHaveValue(
      '<p>Fi<a href="/blocks">rst</a></p><p><a href="/blocks">Sec</a>ond</p>',
    );
  });

  test("the default panel edits a rich link without flattening unchanged text", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({ html: '<p>Go <a href="https://a.test" target="_blank"><b>here</b></a> now</p>' });
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.getByLabel("URL")).toHaveValue("https://a.test");
    await expect(page.getByLabel("Text")).toHaveValue("here");
    await expect(page.getByLabel("Open in new tab")).toBeChecked();
    await page.getByLabel("URL").fill("/documents/report");
    await page.getByRole("button", { name: "Apply" }).click();

    const link = page.locator(".rt-editor a");
    await expect(link).toHaveAttribute("href", "/documents/report");
    await expect(link).toHaveAttribute("target", "_blank");
    expect(await link.evaluate((node) => node.innerHTML)).toBe("<b>here</b>");
  });

  test("the default panel can replace text, remove the target and use localized labels", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        html: '<p>Go <a href="https://a.test" target="_blank"><b>here</b></a> now</p>',
        options: {
          linkLabels: {
            title: "Lien",
            url: "Adresse",
            text: "Texte",
            newTab: "Nouvel onglet",
            remove: "Supprimer",
            cancel: "Annuler",
            apply: "Appliquer",
          },
        },
      });
      caretIn("here", 2);
    });
    await page.locator('[data-command="link"]').click();
    await expect(page.getByRole("dialog", { name: "Lien" })).toBeVisible();
    await page.getByLabel("Texte").fill("plain");
    await page.getByLabel("Nouvel onglet").uncheck();
    await page.getByRole("button", { name: "Appliquer" }).click();

    const link = page.locator(".rt-editor a");
    await expect(link).toHaveText("plain");
    await expect(link).not.toHaveAttribute("target", "_blank");
    expect(await link.evaluate((node) => node.innerHTML)).toBe("plain");
  });

  test("a reopened link panel is not squeezed by the room of its previous opening", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: "<p>Hello</p>", options: { toolbar: "link" } }));
    const panel = page.getByRole("dialog", { name: "Link" });
    const reopen = async (top) => {
      await page.evaluate((top) => {
        document.querySelector("#root").style.cssText =
          `position:fixed; left:20px; top:${top}px; width:400px`;
        caretIn("Hello", 2);
      }, top);
      await page.locator('[data-command="link"]').click();
      await expect(panel).toBeVisible();
      const state = await panel.evaluate((node) => ({
        placement: node.dataset.placement,
        height: node.offsetHeight,
        full: node.scrollHeight + node.offsetHeight - node.clientHeight,
      }));
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      return state;
    };

    // A short viewport leaves little room below, and none above.
    await page.setViewportSize({ width: 900, height: 200 });
    const cramped = await reopen(0);
    expect(cramped.placement).toBe("bottom-start");
    expect(cramped.height).toBeLessThan(cramped.full);

    // More room below than the previous opening, but the whole panel only fits above.
    await page.setViewportSize({ width: 900, height: 720 });
    const reopened = await reopen(480);
    expect(reopened.placement).toBe("top-start");
    expect(reopened.height).toBe(reopened.full);
  });
});

test.describe("mentions", () => {
  test("Backspace removes a mention across an inline wrapper", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: `<p><b>${MENTION}</b>x</p>` }));
    await page.evaluate(() => caretIn("x", 0));
    await page.keyboard.press("Backspace");
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveCount(0);
    await expect(page.locator(".rt-editor")).toHaveText("x");
    await expect(page.locator("#note")).not.toHaveValue(/data-rt-mention/);
    expect(await page.evaluate(() => window.events)).toContain("richtext:mentionremove");
  });

  test("Backspace skips zero-width caret placeholders", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: `<p>${MENTION}tail</p>` }));
    await page.evaluate(() => {
      const tail = [...rt.surface.querySelector("p").childNodes].find((node) => node.data === "tail");
      const wrapper = document.createElement("i");
      wrapper.append("​");
      tail.before(wrapper);
      caretIn("tail", 0);
    });
    await page.keyboard.press("Backspace");
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveCount(0);
    await expect(page.locator(".rt-editor")).toContainText("tail");
  });

  test("Delete removes the following mention", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: `<p>a${MENTION}b</p>` }));
    await page.evaluate(() => caretIn("a", 1));
    await page.keyboard.press("Delete");
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveCount(0);
    await expect(page.locator(".rt-editor")).toHaveText("ab");
  });

  test("Backspace after visible text deletes only the text", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: `<p>${MENTION} xy</p>` }));
    await page.evaluate(() => caretIn(" xy", 3));
    await page.keyboard.press("Backspace");
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveCount(1);
    await expect(page.locator(".rt-editor")).toHaveText("@Ann x");
  });

  test("Backspace at a block start merges blocks instead of removing the previous mention", async ({
    page,
  }) => {
    await open(page);
    await page.evaluate(() => mount({ html: `<p>${MENTION}</p><p>x</p>` }));
    await page.evaluate(() => caretIn("x", 0));
    await page.keyboard.press("Backspace");
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveCount(1);
    await expect(page.locator(".rt-editor")).toContainText("x");
  });

  test("typing after a mention picked at the end of a block continues after it", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({
        options: {
          suggestions: [{ trigger: "@", kind: "mention", search: () => [{ id: "a", name: "Alice" }] }],
        },
      }),
    );
    await page.locator(".rt-editor").click();
    await page.keyboard.type("@");
    await page.locator(".rt-suggestion").click();
    await page.keyboard.type("hi");
    await expect(page.locator("#note")).toHaveValue(
      '<p><span data-rt-mention="mention" data-id="a" contenteditable="false">@Alice</span>&nbsp;hi</p>',
    );
    await expect(page.locator(".rt-suggestion")).toHaveCount(0);
  });

  test("removal is undoable", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: `<p>a${MENTION}b</p>` }));
    await page.evaluate(() => caretIn("b", 0));
    await page.keyboard.press("Backspace");
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveCount(0);
    await page.evaluate(() => rt.squire.undo());
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveCount(1);
    await expect(page.locator("#note")).toHaveValue(/data-id="p1"/);
  });

  test("a selection that starts inside a mention replaces the whole mention", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: `<p>a${MENTION}bc</p>` }));
    await page.evaluate(() => {
      const label = rt.surface.querySelector("[data-rt-mention]").firstChild;
      const after = [...rt.surface.querySelector("p").childNodes].find((node) => node.data === "bc");
      const range = document.createRange();
      range.setStart(label, 2);
      range.setEnd(after, 1);
      rt.squire.focus();
      rt.squire.setSelection(range);
    });
    await page.keyboard.type("z");
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveCount(0);
    // WebKit clips the native selection to the mention itself, so "b" may survive; the mention never does.
    await expect(page.locator(".rt-editor")).toHaveText(/^azb?c$/);
    await expect(page.locator("#note")).not.toHaveValue(/data-rt-mention|@A|nn/);
  });
});

test.describe("suggestions", () => {
  test("aborts superseded searches, searches each query once and never renders stale rows", async ({
    page,
  }) => {
    await open(page);
    await page.evaluate(() => {
      window.calls = [];
      mount({
        options: {
          suggestions: [
            {
              trigger: "@",
              kind: "mention",
              minChars: 1,
              search(query, { signal }) {
                window.calls.push({ query, signal });
                const delay = query === "a" ? 1000 : 20;
                return new Promise((resolve) =>
                  setTimeout(() => resolve([{ id: query, name: `Res ${query}` }]), delay),
                );
              },
            },
          ],
        },
      });
    });
    await page.locator(".rt-editor").click();
    await page.keyboard.type("@a");
    await page.keyboard.type("b");
    await expect(page.locator(".rt-suggestion")).toHaveText(["Res ab"]);
    await page.waitForTimeout(1100);
    await expect(page.locator(".rt-suggestion")).toHaveText(["Res ab"]);
    const calls = await page.evaluate(() =>
      window.calls.map(({ query, signal }) => ({ query, aborted: signal.aborted })),
    );
    expect(calls).toEqual([
      { query: "a", aborted: true },
      { query: "ab", aborted: false },
    ]);
  });

  test("a row picked while a newer search is pending replaces the whole query", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({
        options: {
          suggestions: [
            {
              trigger: "@",
              kind: "mention",
              minChars: 1,
              search(query) {
                const rows = [{ id: query, name: `Res ${query}` }];
                return query === "a" ? rows : new Promise((resolve) => setTimeout(() => resolve(rows), 2000));
              },
            },
          ],
        },
      }),
    );
    await page.locator(".rt-editor").click();
    await page.keyboard.type("@a");
    await expect(page.locator(".rt-suggestion")).toHaveText(["Res a"]);
    await page.keyboard.type("b");
    await page.keyboard.press("Enter");
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveText("@Res a");
    await expect(page.locator(".rt-editor")).not.toContainText("b");
  });

  test("suggestions expose only supported popup ARIA attributes", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({ options: { suggestions: [{ trigger: "@", search: () => ["Alice", "Bruno"] }] } }),
    );
    const editor = page.locator(".rt-editor");
    const popup = page.locator(".rt-suggestions");
    await expect(popup).toHaveAttribute("aria-label", "Suggestions");
    expect(await editor.evaluate((node) => node.hasAttribute("aria-expanded"))).toBe(false);

    await editor.click();
    await page.keyboard.type("@");
    await expect(page.locator(".rt-suggestion")).toHaveCount(2);
    expect(await editor.evaluate((node) => node.hasAttribute("aria-expanded"))).toBe(false);
    expect(await editor.getAttribute("aria-activedescendant")).toBe(
      await page.locator(".rt-suggestion").first().getAttribute("id"),
    );
    await page.keyboard.press("Escape");
    await expect(popup).toBeHidden();
    expect(await editor.getAttribute("aria-activedescendant")).toBeNull();

    await page.evaluate(() =>
      mount({
        options: {
          suggestionsLabel: "Personnes",
          suggestions: [{ trigger: "@", search: () => ["Alice"] }],
        },
      }),
    );
    await expect(page.locator(".rt-suggestions")).toHaveAttribute("aria-label", "Personnes");
  });

  test("Escape dismisses until the query changes", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({ options: { suggestions: [{ trigger: "@", search: (query) => [`${query}1`, `${query}2`] }] } }),
    );
    await page.locator(".rt-editor").click();
    await page.keyboard.type("@x");
    await expect(page.locator(".rt-suggestion")).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(page.locator(".rt-suggestions")).toBeHidden();
    await page.waitForTimeout(100);
    await expect(page.locator(".rt-suggestions")).toBeHidden();
    await page.keyboard.type("y");
    await expect(page.locator(".rt-suggestion")).toHaveText(["xy1", "xy2"]);
    await expect(page.locator(".rt-suggestions")).toBeVisible();
  });

  test("composition suppresses suggestions until it ends", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({
        options: { suggestions: [{ trigger: "@", minChars: 1, search: (query) => [`hit ${query}`] }] },
      }),
    );
    await page.locator(".rt-editor").click();
    await page.keyboard.type("@");
    await page.evaluate(() =>
      rt.surface.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })),
    );
    // execCommand inserts text without IME events (Playwright's Firefox insertText composes).
    await page.evaluate(() => document.execCommand("insertText", false, "k"));
    await page.waitForTimeout(100);
    await expect(page.locator(".rt-suggestions")).toBeHidden();
    await page.evaluate(() =>
      rt.surface.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })),
    );
    await expect(page.locator(".rt-suggestion")).toHaveText(["hit k"]);
  });

  test("rows are clickable inside a modal dialog", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({
        options: {
          suggestions: [{ trigger: "@", kind: "mention", search: () => [{ id: "a", name: "Alice" }] }],
        },
      });
      const dialog = document.createElement("dialog");
      document.body.append(dialog);
      dialog.append(document.querySelector("#root"));
      dialog.showModal();
    });
    await page.locator(".rt-editor").click();
    await page.keyboard.type("@");
    await page.locator(".rt-suggestion").click();
    await expect(page.locator(".rt-editor [data-rt-mention]")).toHaveText("@Alice");
    await expect(page.locator(".rt-suggestion")).toHaveCount(0);
  });

  test("search errors close the popup and emit richtext:suggestionerror", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({
        options: {
          suggestions: [
            {
              trigger: "@",
              search: async () => {
                throw new Error("offline");
              },
            },
          ],
        },
      }),
    );
    await page.locator(".rt-editor").click();
    await page.keyboard.type("@a");
    await expect.poll(() => page.evaluate(() => window.events)).toContain("richtext:suggestionerror");
    await expect(page.locator(".rt-suggestions")).toBeHidden();
  });

  test("a reopened list is not squeezed by the room of its previous opening", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({
        options: {
          suggestions: [{ trigger: "@", search: () => Array.from({ length: 20 }, (_, i) => `Item ${i}`) }],
        },
      }),
    );
    const popup = page.locator(".rt-suggestions");
    const reopen = async (top) => {
      await page.evaluate((top) => {
        document.querySelector("#root").style.cssText =
          `position:fixed; left:20px; top:${top}px; width:400px`;
      }, top);
      await page.locator(".rt-editor").click({ position: { x: 20, y: 20 } });
      await page.keyboard.type(" @");
      await expect(popup).toBeVisible();
      const state = await popup.evaluate((node) => ({
        placement: node.dataset.placement,
        height: node.offsetHeight,
      }));
      await page.keyboard.press("Escape");
      await expect(popup).toBeHidden();
      return state;
    };

    // A short viewport leaves little room below, and less above.
    await page.setViewportSize({ width: 900, height: 200 });
    const cramped = await reopen(0);
    expect(cramped.placement).toBe("bottom-start");
    expect(cramped.height).toBeLessThan(140);

    // More room below than the previous opening, but the whole list only fits above.
    await page.setViewportSize({ width: 900, height: 720 });
    const reopened = await reopen(420);
    expect(reopened.placement).toBe("top-start");
    expect(reopened.height).toBeGreaterThan(250);
  });
});

test.describe("toolbar", () => {
  test("renders groups and per-command label/content overrides", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({
        options: {
          toolbar: "bold italic | undo",
          toolbarLabel: "Mise en forme",
          buttons: {
            bold: { label: "Gras", content: "G" },
            italic: {
              label: "Italique",
              content: () => {
                const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                svg.setAttribute("viewBox", "0 0 16 16");
                svg.setAttribute("width", "16");
                svg.setAttribute("height", "16");
                const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
                circle.setAttribute("cx", "8");
                circle.setAttribute("cy", "8");
                circle.setAttribute("r", "7");
                svg.append(circle);
                return svg;
              },
            },
          },
        },
      }),
    );
    await expect(page.locator(".rt-toolbar")).toHaveAttribute("aria-label", "Mise en forme");
    await expect(page.locator(".rt-group")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Gras" })).toHaveText("G");
    await expect(page.getByRole("button", { name: "Gras" }).locator("> .rt-button-content")).toHaveCount(1);
    const italicContent = page.getByRole("button", { name: "Italique" }).locator("> .rt-button-content");
    await expect(italicContent).toHaveCount(1);
    await expect(italicContent.locator("svg circle")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Undo" }).locator("svg.rt-icon")).toHaveCount(1);
  });

  test("renders embedded icons at a consistent size", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount());

    for (const command of [
      "bold",
      "italic",
      "bullet-list",
      "ordered-list",
      "link",
      "blockquote",
      "undo",
      "redo",
    ]) {
      const icon = page.locator(`[data-command="${command}"] > .rt-button-content > svg.rt-icon`);
      await expect(icon).toHaveCount(1);
      await expect(icon).toHaveAttribute("aria-hidden", "true");
      expect(await icon.locator("path").count()).toBeGreaterThan(0);
    }

    const metrics = await page.locator('[data-command="bold"] svg.rt-icon').evaluate((icon) => {
      const style = getComputedStyle(icon);
      return {
        width: Number.parseFloat(style.width),
        height: Number.parseFloat(style.height),
        stroke: style.stroke,
        strokeWidth: Number.parseFloat(style.strokeWidth),
      };
    });
    expect(metrics.width).toBe(18);
    expect(metrics.height).toBe(18);
    expect(metrics.stroke).not.toBe("none");
    expect(metrics.strokeWidth).toBe(2);
  });

  test("clicking a button keeps focus and selection in the editor", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: "<p>Hello world</p>" }));
    await page.evaluate(() => {
      const text = rt.surface.querySelector("p").firstChild;
      const range = document.createRange();
      range.setStart(text, 6);
      range.setEnd(text, 11);
      rt.squire.focus();
      rt.squire.setSelection(range);
    });
    await page.getByRole("button", { name: "Bold" }).click();
    await expect(page.locator(".rt-editor")).toBeFocused();
    await expect(page.locator("#note")).toHaveValue("<p>Hello <b>world</b></p>");
    await expect(page.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
  });

  test("hover overlays a pressed button instead of replacing its background", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: "<p><b>x</b></p>" }));
    await page.evaluate(() => {
      const shell = rt.shell;
      shell.style.setProperty("--rt-button-pressed-bg", "rgb(0, 0, 255)");
      shell.style.setProperty("--rt-button-pressed-fg", "rgb(255, 255, 255)");
      shell.style.setProperty("--rt-button-hover", "rgba(0, 0, 0, 0.25)");
      const text = rt.surface.querySelector("b").firstChild;
      const range = document.createRange();
      range.setStart(text, 1);
      rt.squire.focus();
      rt.squire.setSelection(range);
    });
    const bold = page.getByRole("button", { name: "Bold" });
    const italic = page.getByRole("button", { name: "Italic" });
    await expect(bold).toHaveAttribute("aria-pressed", "true");
    const style = (locator) =>
      locator.evaluate((button) => {
        const { backgroundColor, color, boxShadow } = getComputedStyle(button);
        return { backgroundColor, color, boxShadow };
      });

    await bold.hover();
    const pressed = await style(bold);
    expect(pressed.backgroundColor).toBe("rgb(0, 0, 255)");
    expect(pressed.color).toBe("rgb(255, 255, 255)");
    expect(pressed.boxShadow).toContain("rgba(0, 0, 0, 0.25)");

    // The overlay follows the pointer; a plain button still gets it too.
    await italic.hover();
    expect((await style(bold)).boxShadow).toBe("none");
    expect((await style(italic)).boxShadow).toContain("rgba(0, 0, 0, 0.25)");
  });

  test("--rt-border paints only the field frame, not the inner dividers", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({ options: { toolbar: "bold | blockquote" }, html: "<blockquote><p>x</p></blockquote>" }),
    );
    await page.evaluate(() => rt.shell.style.setProperty("--rt-border", "rgb(255, 0, 0)"));
    const colors = await page.evaluate(() => {
      const css = (element, property) => getComputedStyle(element).getPropertyValue(property);
      return {
        frame: css(rt.shell, "border-top-color"),
        toolbar: css(rt.toolbar, "border-bottom-color"),
        group: css(rt.toolbar.querySelector(".rt-group"), "border-right-color"),
        quote: css(rt.surface.querySelector("blockquote"), "border-left-color"),
        popover: css(rt.suggestionPopup, "border-top-color"),
      };
    });
    expect(colors.frame).toBe("rgb(255, 0, 0)");
    for (const inner of [colors.toolbar, colors.group, colors.quote, colors.popover]) {
      expect(inner).not.toBe("rgb(255, 0, 0)");
    }
  });

  test("a separator closes its group, so a wrapped line starts with a button", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({ options: { toolbar: "bold italic | bullet-list ordered-list | undo redo" } }),
    );
    const groups = await page.evaluate(() => {
      rt.shell.style.inlineSize = "7rem";
      return [...rt.toolbar.querySelectorAll(".rt-group")].map((group) => {
        const style = getComputedStyle(group);
        return {
          top: Math.round(group.getBoundingClientRect().top),
          start: style.borderLeftStyle,
          end: style.borderRightStyle,
        };
      });
    });
    expect(groups).toHaveLength(3);
    expect(groups[1].top).toBeGreaterThan(groups[0].top);
    expect(groups.map((group) => group.start)).toEqual(["none", "none", "none"]);
    expect(groups.map((group) => group.end)).toEqual(["solid", "solid", "none"]);
  });

  test("an inline-end separator pushes following groups to the end", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ options: { toolbar: "bold italic | link || undo redo" } }));
    await expect(page.locator(".rt-group")).toHaveCount(3);
    await expect(page.locator(".rt-end")).toHaveCount(1);

    const metrics = await page.evaluate(() => {
      const toolbar = rt.toolbar.getBoundingClientRect();
      const groups = [...rt.toolbar.querySelectorAll(".rt-group")].map((group) =>
        group.getBoundingClientRect(),
      );
      const style = getComputedStyle(rt.toolbar);
      const endStyle = getComputedStyle(rt.toolbar.querySelector(".rt-end"));
      return {
        contentRight: toolbar.right - Number.parseFloat(style.paddingRight),
        startEnd: groups[1].right,
        endStart: groups[2].left,
        endRight: groups[2].right,
        endMargin: Number.parseFloat(endStyle.marginInlineStart),
      };
    });
    expect(metrics.endMargin).toBeGreaterThan(100);
    expect(metrics.endStart - metrics.startEnd).toBeGreaterThan(100);
    expect(Math.abs(metrics.endRight - metrics.contentRight)).toBeLessThanOrEqual(1);

    const wrapped = await page.evaluate(() => {
      rt.shell.style.inlineSize = "8rem";
      const toolbar = rt.toolbar.getBoundingClientRect();
      const groups = [...rt.toolbar.querySelectorAll(".rt-group")].map((group) =>
        group.getBoundingClientRect(),
      );
      const style = getComputedStyle(rt.toolbar);
      return {
        contentRight: toolbar.right - Number.parseFloat(style.paddingRight),
        firstTop: groups[0].top,
        endRight: groups[2].right,
        endTop: groups[2].top,
      };
    });
    expect(wrapped.endTop).toBeGreaterThan(wrapped.firstTop);
    expect(Math.abs(wrapped.endRight - wrapped.contentRight)).toBeLessThanOrEqual(1);
  });

  test("inline-end alignment follows the rtl direction", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ options: { toolbar: "bold italic | link || undo redo" } }));

    const metrics = await page.evaluate(() => {
      rt.shell.dir = "rtl";
      const toolbar = rt.toolbar.getBoundingClientRect();
      const style = getComputedStyle(rt.toolbar);
      const end = rt.toolbar.querySelector(".rt-end").getBoundingClientRect();
      return {
        contentLeft: toolbar.left + Number.parseFloat(style.paddingLeft),
        endLeft: end.left,
      };
    });
    expect(Math.abs(metrics.endLeft - metrics.contentLeft)).toBeLessThanOrEqual(1);
  });

  test("keyboard navigation crosses the inline-end boundary in both directions", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ options: { toolbar: "bold italic || link blockquote" } }));
    await page.getByRole("button", { name: "Bold" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("button", { name: "Italic" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("button", { name: "Link" })).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("button", { name: "Italic" })).toBeFocused();
  });

  test("wrapped inline-end groups align each row to the end", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ options: { toolbar: "bold || undo redo | link blockquote" } }));
    await expect(page.locator(".rt-end .rt-group")).toHaveCount(2);

    const metrics = await page.evaluate(() => {
      rt.shell.style.inlineSize = "9rem";
      const toolbar = rt.toolbar.getBoundingClientRect();
      const style = getComputedStyle(rt.toolbar);
      const groups = [...rt.toolbar.querySelectorAll(".rt-end .rt-group")].map((group) =>
        group.getBoundingClientRect(),
      );
      return {
        contentRight: toolbar.right - Number.parseFloat(style.paddingRight),
        rights: groups.map((rect) => rect.right),
        tops: groups.map((rect) => rect.top),
      };
    });
    expect(metrics.tops[1]).toBeGreaterThan(metrics.tops[0]);
    for (const right of metrics.rights) {
      expect(Math.abs(right - metrics.contentRight)).toBeLessThanOrEqual(1);
    }
  });

  test("a too narrow inline-end group keeps its leading buttons visible", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ options: { toolbar: "bold || undo redo" } }));

    const metrics = await page.evaluate(() => {
      rt.shell.style.inlineSize = "4rem";
      const toolbar = rt.toolbar.getBoundingClientRect();
      const style = getComputedStyle(rt.toolbar);
      const undo = rt.toolbar.querySelector('[data-command="undo"]').getBoundingClientRect();
      return {
        contentLeft: toolbar.left + Number.parseFloat(style.paddingLeft),
        undoLeft: undo.left,
      };
    });
    expect(metrics.undoLeft).toBeGreaterThanOrEqual(metrics.contentLeft - 1);
  });

  test("arrow keys move a single tab stop across groups", async ({ page }) => {
    await open(page);
    await page.evaluate(() => mount({ html: "<p>x</p>" }));
    await page.getByRole("button", { name: "Bold" }).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("button", { name: "Bulleted list" })).toBeFocused();
    const tabStops = await page.locator('.rt-toolbar button[tabindex="0"]').count();
    expect(tabStops).toBe(1);
  });
});

test.describe("writing assistant", () => {
  test("supports keyboard navigation and outside dismissal in the assistant menu", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({ prompt: async () => "<p>x</p>", destroy() {} }),
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold || ai" } });
      document.body.insertAdjacentHTML(
        "beforeend",
        '<button id="outside-focus" type="button">Outside</button>',
      );
    });

    const button = page.getByRole("button", { name: "Writing assistant" });
    await expect(button.locator("svg.rt-icon")).toHaveCount(1);
    await button.click();
    const menu = page.locator(".rt-assistant-menu");
    await expect(menu).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Proofread" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Rewrite" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();

    await button.click();
    await expect(menu).toBeVisible();
    await page.locator('[data-command="bold"]').focus();
    await page.keyboard.press("Enter");
    await expect(menu).toBeHidden();

    await button.click();
    await expect(menu).toBeVisible();
    await button.click();
    await expect(menu).toBeHidden();

    await button.click();
    await expect(menu).toBeVisible();
    await page.locator("#outside-focus").click();
    await expect(menu).toBeHidden();
  });

  test("previews and applies a model correction as one undoable edit", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({
          prompt: async (input) => {
            window.assistantPrompt = input;
            return '<p>Hello <b>corrected world</b> <span data-rt-mention="person" data-id="p1" contenteditable="false">@Ann</span></p>';
          },
          destroy() {},
        }),
      };
      mount({
        html: '<p>Hello <b>world</b> <span data-rt-mention="person" data-id="p1" contenteditable="false">@Ann</span></p>',
        options: { toolbar: "bold || undo redo | ai" },
      });
    });

    const assistant = page.getByRole("button", { name: "Writing assistant" });
    await expect(assistant).toHaveCount(1);
    await assistant.click();
    await expect(page.locator(".rt-assistant-menu")).toBeVisible();
    expect(await page.evaluate(() => window.assistantPrompt)).toBeUndefined();
    await page.getByRole("menuitem", { name: "Proofread" }).click();

    const preview = page.locator(".rt-assistant-preview");
    await expect(preview).toBeVisible();
    await expect(page.getByRole("button", { name: "Apply correction" })).toBeFocused();
    await expect(preview.locator(".rt-assistant-content")).toHaveText("Hello corrected world @Ann");
    const prompt = await page.evaluate(() => window.assistantPrompt);
    expect(prompt).toContain('data-rt-mention="person"');
    expect(prompt).toContain("Correct spelling, grammar and punctuation");

    await page.getByRole("button", { name: "Apply correction" }).click();
    await expect(page.locator("#note")).toHaveValue(
      '<p>Hello <b>corrected world</b> <span data-rt-mention="person" data-id="p1" contenteditable="false">@Ann</span></p>',
    );
    const undo = page.getByRole("button", { name: "Undo" });
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect(page.locator("#note")).toHaveValue(
      '<p>Hello <b>world</b> <span data-rt-mention="person" data-id="p1" contenteditable="false">@Ann</span></p>',
    );
  });

  test("uses a panel for custom instructions before contacting the model", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({
          prompt: async (input) => {
            window.assistantPrompt = input;
            return "<p>Custom corrected</p>";
          },
          destroy() {},
        }),
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold || ai" } });
    });

    await page.getByRole("button", { name: "Writing assistant" }).click();
    await page.getByRole("menuitem", { name: "Custom instruction…" }).click();
    const panel = page.locator(".rt-instruction-panel");
    await expect(panel).toBeVisible();
    await expect(panel.locator("textarea")).toBeFocused();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(panel).toBeHidden();
    await expect(page.locator(".rt-editor")).toBeFocused();
    expect(await page.evaluate(() => window.assistantPrompt)).toBeUndefined();

    await page.getByRole("button", { name: "Writing assistant" }).click();
    await page.getByRole("menuitem", { name: "Custom instruction…" }).click();
    await panel.locator("textarea").fill("Make it warmer");
    await page.getByRole("button", { name: "Generate" }).click();
    await expect(panel).toBeHidden();
    await expect(page.locator(".rt-assistant-preview")).toBeVisible();
    await expect(page.getByRole("button", { name: "Apply correction" })).toBeFocused();
    const prompt = await page.evaluate(() => window.assistantPrompt);
    expect(prompt).toContain("Make it warmer");
    expect(prompt).toContain("<p>Draft</p>");
  });

  test("activates a downloadable model independently from editor input", async ({ page }) => {
    test.setTimeout(15_000);
    await open(page);
    await page.evaluate(() => {
      let activation = false;
      window.createCalls = 0;
      window.activationAborted = false;
      window.LanguageModel = {
        availability: async () => "downloadable",
        create: (options) => {
          window.createCalls += 1;
          if (!activation) {
            activation = true;
            options.signal?.addEventListener("abort", () => {
              window.activationAborted = true;
            });
            options.monitor?.({
              addEventListener: (type, listener) => {
                if (type === "downloadprogress") window.downloadProgress = listener;
              },
            });
            return new Promise((resolve) => {
              window.finishActivation = () =>
                resolve({
                  prompt: async () => "<p>Unused</p>",
                  destroy() {
                    window.activationSessionDestroyed = true;
                  },
                });
            });
          }
          return Promise.resolve({ prompt: async () => "<p>Corrected</p>", destroy() {} });
        },
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold || ai" } });
    });

    const assistant = page.getByRole("button", { name: "Writing assistant" });
    await expect(assistant).toHaveAttribute("aria-haspopup", "dialog");
    await expect(assistant).toHaveAttribute("aria-expanded", "false");
    await assistant.click();
    const panel = page.locator(".rt-activation-panel");
    await expect(panel).toBeVisible();
    await expect(assistant).toHaveAttribute("aria-expanded", "true");
    await expect(assistant).toHaveAttribute("aria-controls", await panel.getAttribute("id"));
    await expect(panel).toContainText(
      "Your browser supports local AI. A one-time model download is required to enable writing assistance.",
    );
    await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Enable AI" })).toBeFocused();
    await page.getByRole("button", { name: "Enable AI" }).click();
    await expect(panel.locator("progress")).toBeVisible();
    await expect(page.getByRole("button", { name: "Close" })).toBeFocused();
    expect(await page.evaluate(() => window.createCalls)).toBe(1);

    await page.evaluate(() => window.downloadProgress({ loaded: 0.4 }));
    await expect(panel.locator(".rt-activation-status")).toHaveText("Downloading the language model… 40%");
    await page.evaluate(() => caretIn("Draft", 5));
    await page.keyboard.type("!");
    await expect(page.locator("#note")).toHaveValue("<p>Draft!</p>");
    await expect(panel).toBeVisible();
    expect(await page.evaluate(() => window.activationAborted)).toBe(false);

    await page.evaluate(() => window.finishActivation());
    await expect(panel).toBeHidden();
    await expect(page.locator(".rt-assistant-menu")).toBeHidden();
    await expect(assistant).toHaveAttribute("aria-haspopup", "menu");
    await expect(assistant).toHaveAttribute("aria-expanded", "false");
    expect(await page.evaluate(() => window.activationSessionDestroyed)).toBe(true);

    await assistant.click();
    await expect(page.locator(".rt-assistant-menu")).toBeVisible();
    await expect(assistant).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("menuitem", { name: "Proofread" }).click();
    await expect(page.locator(".rt-assistant-preview")).toBeVisible();
    await expect(page.locator(".rt-assistant-content")).toHaveText("Corrected");
    expect(await page.evaluate(() => window.createCalls)).toBe(2);
  });

  test("keeps activation dialog aria state through toolbar reanchoring", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "downloadable",
        create: async () => ({ prompt: async () => "<p>Done</p>", destroy() {} }),
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold || ai" } });
    });

    const assistant = page.getByRole("button", { name: "Writing assistant" });
    await expect(assistant).toHaveAttribute("aria-expanded", "false");
    await assistant.click();
    const panel = page.locator(".rt-activation-panel");
    await expect(panel).toBeVisible();
    await expect(assistant).toHaveAttribute("aria-expanded", "true");
    await expect(assistant).toHaveAttribute("aria-controls", await panel.getAttribute("id"));

    await page.evaluate(() => window.rt._buildToolbar());
    await expect(panel).toBeVisible();
    await expect(assistant).toHaveAttribute("aria-expanded", "true");
    await expect(assistant).toHaveAttribute("aria-controls", await panel.getAttribute("id"));

    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(panel).toBeHidden();
    await expect(assistant).toHaveAttribute("aria-expanded", "false");
  });

  test("closing a downloading model does not cancel it", async ({ page }) => {
    test.setTimeout(15_000);
    await open(page);
    await page.evaluate(() => {
      window.createCalls = 0;
      window.activationAborted = false;
      window.LanguageModel = {
        availability: async () => "downloading",
        create: (options) => {
          window.createCalls += 1;
          options.monitor?.({
            addEventListener: (type, listener) => {
              if (type === "downloadprogress") window.downloadProgress = listener;
            },
          });
          return new Promise((resolve) => {
            window.finishActivation = () => resolve({ prompt: async () => "<p>Done</p>", destroy() {} });
            options.signal?.addEventListener("abort", () => {
              window.activationAborted = true;
            });
          });
        },
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold || ai" } });
    });

    const assistant = page.getByRole("button", { name: "Writing assistant" });
    await assistant.click();
    const panel = page.locator(".rt-activation-panel");
    await expect(panel).toBeVisible();
    await expect(panel.locator("progress")).toBeVisible();
    await expect(page.getByRole("button", { name: "Enable AI" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Close" })).toBeFocused();
    await expect(assistant).toHaveAttribute("aria-expanded", "true");
    expect(await page.evaluate(() => window.createCalls)).toBe(1);

    await page.evaluate(() => window.downloadProgress({ loaded: 0.65 }));
    await expect(panel.locator(".rt-activation-status")).toHaveText("Downloading the language model… 65%");
    await page.getByRole("button", { name: "Close" }).click();
    await expect(panel).toBeHidden();
    await expect(assistant).toHaveAttribute("aria-expanded", "false");
    expect(await page.evaluate(() => window.activationAborted)).toBe(false);

    await assistant.click();
    await expect(panel).toBeVisible();
    await expect(page.getByRole("button", { name: "Close" })).toBeFocused();
    await page.evaluate(() => window.finishActivation());
    await expect(panel).toBeHidden();
    await expect(page.locator(".rt-assistant-menu")).toBeVisible();
    await expect(assistant).toHaveAttribute("aria-haspopup", "menu");
    await expect(assistant).toHaveAttribute("aria-expanded", "true");
    await expect
      .poll(() =>
        page.evaluate(() => window.events.filter((type) => type === "richtext:assistanterror").length),
      )
      .toBe(0);
    expect(await page.evaluate(() => window.activationAborted)).toBe(false);
  });

  test("reports an activation failure and restores the enable action", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "downloadable",
        create: async () => {
          throw new Error("Download failed");
        },
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold || ai" } });
    });

    await page.getByRole("button", { name: "Writing assistant" }).click();
    await page.getByRole("button", { name: "Enable AI" }).click();
    await expect
      .poll(() =>
        page.evaluate(() => window.events.filter((type) => type === "richtext:assistanterror").length),
      )
      .toBe(1);
    await expect(page.locator(".rt-activation-panel")).toBeVisible();
    await expect(page.getByRole("button", { name: "Enable AI" })).toBeVisible();
    await expect(page.locator(".rt-assistant-menu")).toBeHidden();
  });

  test("shows a loading state while generating", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({
          prompt: async () =>
            new Promise((resolve) => {
              window.resolveAssistant = () => resolve("<p>Corrected</p>");
            }),
          destroy() {},
        }),
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold || ai" } });
    });

    const assistant = page.getByRole("button", { name: "Writing assistant" });
    await assistant.click();
    await page.getByRole("menuitem", { name: "Proofread" }).click();
    await expect(assistant).toBeDisabled();
    await expect(assistant).toHaveClass(/rt-loading/);
    await expect(assistant).toHaveAttribute("aria-busy", "true");
    const spinner = await assistant.evaluate((button) => {
      const style = getComputedStyle(button, "::after");
      return { width: style.width, height: style.height, animationName: style.animationName };
    });
    expect(Number.parseFloat(spinner.width)).toBeGreaterThan(8);
    expect(Number.parseFloat(spinner.height)).toBeGreaterThan(8);

    await page.evaluate(() => window.resolveAssistant());
    await expect(page.locator(".rt-assistant-preview")).toBeVisible();
    await expect(assistant).toBeEnabled();
    await expect(assistant).not.toHaveClass(/rt-loading/);
    await expect(assistant).not.toHaveAttribute("aria-busy");
  });

  test("restores the loading state when generation fails", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({
          prompt: async () =>
            new Promise((_, reject) => {
              window.rejectAssistant = () => reject(new Error("Model failed"));
            }),
          destroy() {},
        }),
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold || ai" } });
    });

    const assistant = page.getByRole("button", { name: "Writing assistant" });
    await assistant.click();
    await page.getByRole("menuitem", { name: "Proofread" }).click();
    await expect(assistant).toBeDisabled();
    await expect(assistant).toHaveClass(/rt-loading/);
    await expect(assistant).toHaveAttribute("aria-busy", "true");
    await page.evaluate(() => window.rejectAssistant());
    await expect
      .poll(() =>
        page.evaluate(() => window.events.filter((type) => type === "richtext:assistanterror").length),
      )
      .toBe(1);
    await expect(assistant).toBeEnabled();
    await expect(assistant).not.toHaveClass(/rt-loading/);
    await expect(assistant).not.toHaveAttribute("aria-busy");
    await expect(page.locator(".rt-assistant-preview")).toBeHidden();
  });

  test("keeps partial or invalid label overrides safe and inserts action labels literally", async ({
    page,
  }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({ prompt: async () => "<p>Texte corrigé</p>", destroy() {} }),
      };
      mount({
        html: "<p>Brouillon</p>",
        options: {
          toolbar: "bold || ai",
          writingAssistantLabels: {
            proofread: "Correction $&",
            previewApply: undefined,
            previewMeta: "{action}",
          },
        },
      });
    });

    await page.getByRole("button", { name: "Writing assistant" }).click();
    await expect(page.getByRole("menuitem", { name: "Rewrite", exact: true })).toBeVisible();
    await page.getByRole("menuitem", { name: "Correction $&", exact: true }).click();
    const preview = page.locator(".rt-assistant-preview");
    await expect(preview).toBeVisible();
    await expect(preview.locator(".rt-assistant-meta")).toHaveText("Correction $&");
    await expect(page.getByRole("button", { name: "Apply correction", exact: true })).toBeFocused();
  });

  test("accepts preview metadata without an action placeholder", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({ prompt: async () => "<p>Texte corrigé</p>", destroy() {} }),
      };
      mount({
        html: "<p>Brouillon</p>",
        options: {
          toolbar: "bold || ai",
          writingAssistantLabels: {
            proofread: "Relire",
            previewMeta: "sur cet appareil",
          },
        },
      });
    });

    await page.getByRole("button", { name: "Writing assistant" }).click();
    await page.getByRole("menuitem", { name: "Relire", exact: true }).click();
    const preview = page.locator(".rt-assistant-preview");
    await expect(preview).toBeVisible();
    await expect(preview.locator(".rt-assistant-meta")).toHaveText("sur cet appareil");
  });

  test("uses a shipped locale for assistant menus, panels and preview metadata", async ({ page }) => {
    await open(page);
    await page.evaluate(async () => {
      const { default: writingAssistantLabels } = await import("/src/locales/fr.js");
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({ prompt: async () => "<p>Texte corrigé</p>", destroy() {} }),
      };
      mount({
        html: "<p>Brouillon</p>",
        options: {
          toolbar: "bold || ai",
          writingAssistantLabels,
        },
      });
    });

    await page.getByRole("button", { name: "Writing assistant" }).click();
    const menu = page.locator(".rt-assistant-menu");
    await expect(menu).toHaveAttribute("aria-label", "Actions de l’assistant rédactionnel");
    await expect(page.getByRole("menuitem", { name: "Relire", exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Réécrire", exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Raccourcir", exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Développer", exact: true })).toBeVisible();

    await page.getByRole("menuitem", { name: "Instruction personnalisée…", exact: true }).click();
    const panel = page.locator(".rt-instruction-panel");
    await expect(panel).toBeVisible();
    await expect(panel.locator(".rt-panel-title")).toHaveText("Instruction personnalisée");
    const input = page.getByRole("textbox", { name: "Instruction personnalisée" });
    await expect(input).toHaveAttribute("placeholder", "Rends ce message plus concis.");
    await expect(page.getByRole("button", { name: "Annuler", exact: true })).toBeVisible();
    await input.fill("Rends ce texte plus chaleureux");
    await page.getByRole("button", { name: "Générer", exact: true }).click();

    const preview = page.locator(".rt-assistant-preview");
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute("aria-label", "Suggestion de l’assistant rédactionnel");
    await expect(preview.locator(".rt-assistant-meta")).toHaveText("Instruction personnalisée");
    await expect(page.getByRole("button", { name: "Appliquer la correction", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Ignorer", exact: true }).click();
    await expect(preview).toBeHidden();
  });

  test("keeps assistant panels anchored when the toolbar is rebuilt", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({ prompt: async () => "<p>Custom corrected</p>", destroy() {} }),
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold || ai" } });
    });

    await page.getByRole("button", { name: "Writing assistant" }).click();
    await page.getByRole("menuitem", { name: "Custom instruction…" }).click();
    const instruction = page.locator(".rt-instruction-panel");
    await instruction.locator("textarea").fill("Make it warmer");
    await page.evaluate(() => rt._buildToolbar());
    await expect(instruction).toBeVisible();
    await expect(instruction.locator("textarea")).toBeFocused();
    await expect(instruction.locator("textarea")).toHaveValue("Make it warmer");

    await page.getByRole("button", { name: "Generate" }).click();
    const preview = page.locator(".rt-assistant-preview");
    await expect(preview).toBeVisible();
    await page.evaluate(() => rt._buildToolbar());
    await expect(preview).toBeVisible();
    await expect(page.getByRole("button", { name: "Apply correction" })).toBeFocused();
  });

  test("keeps preview actions visible in a short viewport", async ({ page }) => {
    await page.setViewportSize({ width: 500, height: 180 });
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({
          prompt: async () => Array.from({ length: 20 }, (_, index) => `<p>Corrected ${index}</p>`).join(""),
          destroy() {},
        }),
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold || ai" } });
    });

    await page.getByRole("button", { name: "Writing assistant" }).click();
    await page.getByRole("menuitem", { name: "Proofread" }).click();
    const preview = page.locator(".rt-assistant-preview");
    await expect(preview).toBeVisible();
    const metrics = await page.evaluate(() => {
      const preview = document.querySelector(".rt-assistant-preview").getBoundingClientRect();
      const apply = document.querySelector("[data-assistant-apply]").getBoundingClientRect();
      return {
        innerHeight,
        previewTop: preview.top,
        previewBottom: preview.bottom,
        applyBottom: apply.bottom,
        contentHeight: document.querySelector(".rt-assistant-content").getBoundingClientRect().height,
      };
    });
    expect(metrics.previewTop).toBeGreaterThanOrEqual(0);
    expect(metrics.contentHeight).toBeGreaterThanOrEqual(47);
    expect(metrics.previewBottom).toBeLessThanOrEqual(metrics.innerHeight + 1);
    expect(metrics.applyBottom).toBeLessThanOrEqual(metrics.previewBottom + 1);
  });

  test("replaces container blocks instead of nesting the correction inside them", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({ prompt: async () => "<p>Corrected outside quote</p>", destroy() {} }),
      };
      mount({
        html: "<blockquote><p>Quoted draft</p></blockquote>",
        options: { toolbar: "bold || undo redo | ai" },
      });
    });

    await page.getByRole("button", { name: "Writing assistant" }).click();
    await page.getByRole("menuitem", { name: "Proofread" }).click();
    await page.getByRole("button", { name: "Apply correction" }).click();
    await expect(page.locator("#note")).toHaveValue("<p>Corrected outside quote</p>");
    const undo = page.getByRole("button", { name: "Undo" });
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect(page.locator("#note")).toHaveValue("<blockquote><p>Quoted draft</p></blockquote>");
  });

  test("rejects invalid corrections and accepts valid inline fragments", async ({ page }) => {
    test.setTimeout(15_000);
    await open(page);
    await page.evaluate(() => {
      let invalid = 0;
      const invalidResponses = [
        '<p>corrected <span data-rt-mention="person" data-id="p1" contenteditable="false"></span></p>',
        '<p>corrected <b data-rt-mention="person" data-id="p1">@Ann</b></p>',
        "<p>corrected</p> explanation <p>tail</p>",
        "<p><br></p>",
      ];
      window.assistantCreates = 0;
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => {
          window.assistantCreates += 1;
          return {
            prompt: async () => {
              if (invalid < invalidResponses.length) return invalidResponses[invalid++];
              return '<strong>Good</strong> morning <em>everyone</em> <span data-rt-mention="person" data-id="p1" contenteditable="false">@Ann</span>';
            },
            destroy() {},
          };
        },
      };
      mount({
        html: '<p>Hello <span data-rt-mention="person" data-id="p1" contenteditable="false">@Ann</span></p>',
        options: { toolbar: "bold || undo redo | ai" },
      });
    });

    const assistant = page.getByRole("button", { name: "Writing assistant" });
    for (const count of [1, 2, 3, 4]) {
      await assistant.click();
      await page.getByRole("menuitem", { name: "Proofread" }).click();
      await expect
        .poll(() =>
          page.evaluate(() => window.events.filter((type) => type === "richtext:assistanterror").length),
        )
        .toBe(count);
    }
    await expect(page.locator(".rt-assistant-preview")).toBeHidden();

    await assistant.click();
    await page.getByRole("menuitem", { name: "Proofread" }).click();
    await expect(page.locator(".rt-assistant-preview")).toBeVisible();
    await expect(page.locator(".rt-assistant-content")).toHaveText("Good morning everyone @Ann");
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(page.locator(".rt-assistant-preview")).toBeHidden();
    expect(await page.evaluate(() => window.assistantCreates)).toBe(5);
  });

  test("drops a stale answer after content replacement", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({
          prompt: async () =>
            new Promise((resolve) => {
              window.resolveAssistant = () => resolve("<p>Assistant answer</p>");
            }),
          destroy() {},
        }),
      };
      mount({
        html: '<p>Hello <span data-rt-mention="person" data-id="p1" contenteditable="false">@Ann</span></p>',
        options: { toolbar: "bold || undo redo | ai" },
      });
    });

    await page.getByRole("button", { name: "Writing assistant" }).click();
    const assistantButton = page.getByRole("button", { name: "Writing assistant" });
    await page.getByRole("menuitem", { name: "Proofread" }).click();
    await expect(assistantButton).toBeDisabled();
    await page.evaluate(() => {
      rt.setHTML("<p>Changed meanwhile</p>");
      window.resolveAssistant();
    });
    await expect(assistantButton).toBeEnabled();
    await expect(assistantButton).not.toHaveClass(/rt-loading/);
    await expect(assistantButton).not.toHaveAttribute("aria-busy");
    await expect(page.locator(".rt-assistant-preview")).toBeHidden();
    await expect(page.locator("#note")).toHaveValue("<p>Changed meanwhile</p>");
  });

  test("does not steal focus from outside the editor when the preview arrives", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({
          prompt: async () =>
            new Promise((resolve) => {
              window.resolveAssistant = () => resolve("<p>Corrected text</p>");
            }),
          destroy() {},
        }),
      };
      mount({ html: "<p>Draft text</p>", options: { toolbar: "bold || ai" } });
      document.body.insertAdjacentHTML(
        "beforeend",
        '<button id="outside-focus" type="button">Outside</button>',
      );
    });

    await page.getByRole("button", { name: "Writing assistant" }).click();
    await page.getByRole("menuitem", { name: "Proofread" }).click();
    await page.locator("#outside-focus").focus();
    await page.evaluate(() => window.resolveAssistant());
    await expect(page.locator(".rt-assistant-preview")).toBeVisible();
    await expect(page.locator("#outside-focus")).toBeFocused();
  });

  test("does not steal focus from an open panel when the preview arrives", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({
          prompt: () => new Promise((resolve) => (window.resolveAssistant = resolve)),
          destroy() {},
        }),
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold link || ai" } });
    });

    await page.getByRole("button", { name: "Writing assistant" }).click();
    await page.getByRole("menuitem", { name: "Proofread" }).click();
    await page.locator('[data-command="link"]').click();
    await expect(page.getByLabel("URL")).toBeFocused();
    await page.evaluate(() => window.resolveAssistant("<p>Corrected</p>"));
    await expect(page.locator(".rt-assistant-preview")).toBeVisible();
    await expect(page.getByLabel("URL")).toBeFocused();
  });

  test("keeps the change baseline when a focused toolbar is rebuilt", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.LanguageModel = {
        availability: async () => "available",
        create: async () => ({ prompt: async () => "<p>x</p>", destroy() {} }),
      };
      mount({ html: "<p>Draft</p>", options: { toolbar: "bold || ai" } });
      document.body.insertAdjacentHTML(
        "beforeend",
        '<button id="outside-focus" type="button">Outside</button>',
      );
    });

    await page.evaluate(() => caretIn("Draft", 5));
    await page.keyboard.type("!");
    await expect(page.locator("#note")).toHaveValue("<p>Draft!</p>");
    await page.locator('[data-command="bold"]').focus();
    await page.evaluate(() => rt._buildToolbar());
    await expect(page.locator('[data-command="bold"]')).toBeFocused();
    await page.locator("#outside-focus").focus();
    await expect.poll(() => page.evaluate(() => window.events)).toContain("change");
  });

  test("requires the ai command, hides unavailable models, and ignores external assistant UI", async ({
    page,
  }) => {
    await open(page);
    await page.evaluate(() => {
      window.availabilityCalls = 0;
      window.LanguageModel = {
        availability: async () => {
          window.availabilityCalls += 1;
          return "available";
        },
        create: async () => ({ prompt: async () => "<p>x</p>", destroy() {} }),
      };
      mount({ options: { toolbar: "bold" } });
    });
    await flushMicrotasks(page);
    expect(await page.locator('[data-command="ai"]').count()).toBe(0);
    expect(await page.evaluate(() => window.availabilityCalls)).toBe(0);

    await page.evaluate(() => {
      window.LanguageModel.availability = async () => {
        window.availabilityCalls += 1;
        return "unavailable";
      };
      mount({ options: { toolbar: "bold || ai" } });
    });
    await page.waitForFunction(() => window.availabilityCalls === 1);
    await flushMicrotasks(page);
    expect(await page.locator('[data-command="ai"]').count()).toBe(0);

    await page.evaluate(() => {
      window.LanguageModel.availability = async () => {
        window.availabilityCalls += 1;
        return "available";
      };
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="editor-badge-toolbar"><img src="chrome-extension://pkfmoknmnkbidlniedaloiijibdpjjmm/icon.png"></div>',
      );
      mount({ options: { toolbar: "bold || undo redo | ai" } });
    });
    await expect(page.locator('[data-command="ai"]')).toHaveCount(1);
    await page.locator('[data-command="bold"]').focus();
    await page.evaluate(() => {
      rt._canUndo = false;
      rt._canRedo = false;
      rt._buildToolbar();
    });
    await expect(page.locator('[data-command="bold"]')).toBeFocused();
    await expect(page.locator('[data-command="undo"]')).toBeDisabled();
    await expect(page.locator('[data-command="redo"]')).toBeDisabled();

    await page.evaluate(() =>
      mount({
        attrs: { readonly: true },
        options: { toolbar: "bold || undo redo | ai" },
      }),
    );
    await expect(page.locator('[data-command="ai"]')).toBeDisabled();
    await expect(page.locator('[data-command="bold"]')).toBeDisabled();
  });
});

test.describe("lifecycle", () => {
  test("advanced squire access edits as the user, stays sanitized and is destroyed by dispose()", async ({
    page,
  }) => {
    await open(page);
    await page.evaluate(() => mount({ html: "<p>Hi</p>" }));
    await page.evaluate(() => {
      caretIn("Hi", 2);
      rt.squire.insertHTML(
        '<b>bold</b><img src="x" onerror="window.pwned = 1"><a href="javascript:alert(1)">bad</a>',
      );
    });
    await expect(page.locator("#note")).toHaveValue(/<b>bold<\/b>/);
    await expect(page.locator("#note")).not.toHaveValue(/<img|onerror|javascript:/);
    expect(await page.evaluate(() => window.pwned)).toBeUndefined();
    expect(await page.evaluate(() => window.events)).toContain("input");

    await page.evaluate(() => rt.squire.undo());
    await expect(page.locator("#note")).toHaveValue("<p>Hi</p>");

    await page.evaluate(() => rt.dispose());
    await expect(page.locator(".rt-shell")).toHaveCount(0);
  });

  test("dispose() leaves no generated surface, popover or label id behind", async ({ page }) => {
    await open(page);
    await page.evaluate(() =>
      mount({ html: "<p>Hi</p>", options: { suggestions: [{ trigger: "@", search: () => ["one"] }] } }),
    );
    await page.locator(".rt-editor").click();
    await page.keyboard.type(" @");
    await expect(page.locator(".rt-suggestion")).toHaveCount(1);

    await page.evaluate(() => {
      rt.dispose();
      rt.dispose();
      document.querySelector("#form").reset();
      document.querySelector("#note").dispatchEvent(new Event("input"));
    });
    await page.waitForTimeout(50);
    await expect(page.locator(".rt-shell, .rt-suggestions")).toHaveCount(0);
    await expect(page.locator("#note")).toBeVisible();
    await expect(page.locator('label[for="note"]')).not.toHaveAttribute("id", /./);
  });

  test("an authored aria-labelledby wins over labels and is mirrored live", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      mount({ attrs: { "aria-labelledby": "title hint" } });
    });
    const editor = page.locator(".rt-editor");
    await expect(editor).toHaveAttribute("aria-labelledby", "title hint");
    await expect(page.locator('label[for="note"]')).not.toHaveAttribute("id", /./);

    await page.evaluate(() => rt.source.removeAttribute("aria-labelledby"));
    await expect(editor).toHaveAttribute("aria-labelledby", /^rt-label-\d+$/);
  });

  test("<rich-text> rebinds when its textarea is replaced", async ({ page }) => {
    await open(page);
    await page.evaluate(async () => {
      defineRichText();
      document.querySelector("#root").innerHTML =
        '<rich-text id="host"><textarea name="a"><p>First</p></textarea></rich-text>';
      await document.querySelector("#host").whenReady();
    });
    await expect(page.locator("#host .rt-editor")).toHaveText("First");

    await page.evaluate(() => {
      const next = document.createElement("textarea");
      next.name = "b";
      next.value = "<p>Second</p>";
      document.querySelector("#host textarea").replaceWith(next);
    });
    await expect(page.locator("#host .rt-editor")).toHaveText("Second");
    await expect(page.locator("#host .rt-shell")).toHaveCount(1);
    await expect(page.locator("#host textarea")).toBeHidden();
    expect(await page.evaluate(() => document.querySelector("#host").richText.source.name)).toBe("b");

    await page.evaluate(() => document.querySelector("#host textarea").remove());
    await expect(page.locator("#host .rt-shell")).toHaveCount(0);
    expect(await page.evaluate(() => document.querySelector("#host").richText)).toBeNull();
  });
});
