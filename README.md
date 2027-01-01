# @lekoala/rich-text

A small, opinionated rich-text component built on [Squire](https://github.com/fastmail/Squire).

This package deliberately does **not** implement `contenteditable` editing rules. Squire owns selection,
editing, paste normalisation and undo/redo. `@lekoala/rich-text` owns the product-facing contract around it:

- progressive enhancement of a real `<textarea>`;
- a deliberately small toolbar;
- mandatory HTML sanitisation;
- structured `@mentions`;
- generic caret suggestions (`@`, `/`, or another trigger);
- form/reset/disabled/readonly integration;
- accessible generated UI;
- optional writing assistance through the standard `LanguageModel` surface;
- lifecycle and cleanup.

## Status

Every editing behaviour (mentions, selection, paste, IME, focus, form integration) is covered by real-browser tests
in Chromium, Firefox and WebKit. The API may still change before 1.0; see the [changelog](CHANGELOG.md).

## Install

```sh
bun add @lekoala/rich-text
```

```js
import "@lekoala/rich-text/rich-text.css";
import { defineRichText } from "@lekoala/rich-text";

defineRichText();
```

```html
<label for="note">Project note</label>
<rich-text>
  <textarea id="note" name="note" required></textarea>
</rich-text>
```

Without JavaScript the textarea remains a normal textarea. With JavaScript it is hidden and stays the native
form-value owner; the component never invents a second serialized form state.

`<rich-text>` binds to its direct child textarea. If that textarea is replaced or removed (for example by a
framework re-render), the previous editor is disposed and a new one is bound to the new textarea.

Importing `@lekoala/rich-text` has no registration side effect. Consumers can either call `defineRichText()` or
import `@lekoala/rich-text/define` explicitly.

## Default scope

The default toolbar is intentionally small:

```text
bold italic | bullet-list ordered-list | link blockquote | undo redo
```

Use `toolbar="none"` or provide a list. `|` starts a group; `||` moves the following groups to the
inline end (right in left-to-right interfaces):

```html
<rich-text toolbar="bold italic | bullet-list ordered-list || undo redo">
  <textarea name="note"></textarea>
</rich-text>
```

Images, tables, colors, arbitrary font styles, embeds and attachments are out of scope. Attachments should be
owned by the surrounding composer/application, not serialized as accidental HTML: a paste or drop that carries
files (and no text) inserts nothing and dispatches `richtext:files` instead.

```js
textarea.addEventListener("richtext:files", (event) => {
  const { files, source } = event.detail; // File[], "paste" | "drop"
  composer.attach(files);
});
```

A paste with text stays a text paste even when the clipboard also holds an image (Word and Excel add a rendering
of the selection).

## Mentions

The suggestion seam is generic, but structured mentions are a first-class insertion result.

```js
const box = document.querySelector("rich-text");
box.options = {
  suggestions: [
    {
      trigger: "@",
      kind: "mention",
      mentionType: "user",
      async search(query, { signal }) {
        const response = await fetch(`/api/users?q=${encodeURIComponent(query)}`, { signal });
        return response.json();
      },
      getId: (item) => item.id,
      getLabel: (item) => item.name,
    },
  ],
};
```

A selection is stored as ordinary sanitized HTML:

```html
<span data-rt-mention="user" data-id="abc123" contenteditable="false">@Alice Martin</span>&nbsp;
```

The inserted mention is followed by a no-break space, so the caret always lands after it (Squire trims a plain
trailing space at the end of a block).

The component treats the mention atomically: Backspace/Delete next to it (including across inline wrappers such
as `<b>` and Squire's zero-width caret placeholders) removes it whole and emits `richtext:mentionremove`, and a
selection that starts or ends inside a mention is widened to the whole mention before it is replaced, cut or
dropped. Structured data stays available:

```js
box.richText.getMentions();
// [{ type: "user", id: "abc123", label: "@Alice Martin" }]
```

This is enough for notification/backlink extraction without turning the whole document into a proprietary JSON
schema. If the application starts needing custom document nodes, annotations, nested semantic blocks or
collaboration, that is a signal to use a structured document engine such as Tiptap/ProseMirror or Wordgard rather
than making this package progressively imitate one.

## Slash commands / templates

The same suggestion seam can insert sanitized HTML:

```js
{
  trigger: "/",
  search: (query) => templates.filter((item) => item.label.includes(query)),
  getLabel: (item) => item.label,
  insert: (item) => ({ type: "html", html: item.html }),
}
```

Async suggestion searches are abortable and stale responses are ignored.

## Security

Sanitisation is mandatory and not configurable: there is no option to replace or extend the sanitizer, and it is
not exported. The allowlist is intentionally narrow:

```text
p br b strong i em ul ol li blockquote a
span[data-rt-mention][data-id][contenteditable]
```

Non-mention spans are unwrapped and a mention label is flattened to plain text. `data-rt-mention`, `data-id`
and `contenteditable` are stripped from every other element (a stray `contenteditable="true"` would otherwise
re-enable editing inside a readonly editor).

Mention labels are presentation, not authenticated identity. Pasted HTML and initial values can contain
structured mentions with any `type` and `id`; validate `type + id` and the author's permission on the server
before sending notifications or creating backlinks.

Links follow one policy everywhere (initial value, paste, drop, suggestion HTML and the toolbar): relative/hash
URLs and `http:`, `https:`, `mailto:`, `tel:` only. A link with a missing or refused `href` is unwrapped to its
text. Protocol-relative URLs (`//host/path` and slash/backslash variants) are refused.
The toolbar reports a refused URL with `richtext:linkerror`. Squire's automatic linking of typed/pasted URLs
is restricted to the same policy (`http(s)`, `www.`/bare domains, e-mail addresses as `mailto:`); `ftp://` stays
plain text.

Before the strict pass, HTML entering the editor (paste, drop, initial value, suggestion HTML) is mapped to
what the vocabulary can express, inside DOMPurify's inert document and after a default DOMPurify pass:

- bold/italic expressed as styles become `b`/`i` (Google Docs spans); a `b`/`strong` styled `font-weight:normal`
  is unwrapped (the Google Docs wrapper that would otherwise make a whole paste bold);
- headings become bold paragraphs; `div`-like wrappers become paragraphs or are unwrapped when they hold blocks;
  `pre` keeps its lines as `<br>`; a table becomes one paragraph per row;
- Word (desktop) list paragraphs become flat `ul`/`ol` lists; a lone paragraph in a list item is unwrapped;
- loose lines become paragraphs (Squire would otherwise create `div` blocks, which are also written as `p` in the
  value).

Pasting a lone URL over selected text links that text, within the link policy.

Squire's built-in shortcuts for tags outside the vocabulary (underline, strikethrough, sub/superscript, code)
are disabled so keyboard input cannot produce HTML that the sanitizer would drop on the next load.

The client-side sanitizer is a UI boundary, **not** the persistence security boundary: sanitize/validate HTML again on the server before storing or
rendering untrusted content.

## Form contract

- the authored `<textarea>` owns `name`, `required`, `disabled`, `readonly` and submission; a disabled ancestor
  `<fieldset>` disables the editor too;
- user edits dispatch native `input` on the textarea and `change` when the editor loses focus after a change;
- `form.reset()` restores the authored textarea value and rehydrates Squire;
- an editor containing only Squire's empty block serializes to `""`, so native `required` keeps working;
- native `invalid` emits `richtext:invalid`; the editor takes focus when it is the form's first invalid control
  (the hidden textarea cannot show the native validation bubble, so render your own message on that event);
- external code that changes `textarea.value` can call `richText.sync()` (or dispatch `input`/`change`);
- `<rich-text>` follows its textarea when it is moved to another form or fieldset; a bare `RichText` whose
  textarea moved calls `richText.refresh()`.

`form.checkValidity()` and `textarea.checkValidity()` fire `invalid` just like `reportValidity()`, and the
platform gives no way to tell them apart, so they also move focus to the editor when it is the first invalid
control. For a silent check (live validation while typing), read `textarea.validity.valid` instead.

## Link editing

The default link editor is an anchored panel inside the component. It has URL and display-text fields, an
“Open in new tab” checkbox, Apply/Cancel, and Remove only when an existing link can be removed. It preserves the
editor selection while its inputs are focused, supports Enter submit and Escape/outside dismissal, and keeps the
fast flow intact: select text, open the panel, paste a URL, press Enter. Visible panel labels accept partial
`linkLabels` overrides; English and French dictionaries are exported as `linkLabels` from `./locales/en` and
`./locales/fr`.

A custom `requestLink` receives `{ href, text, target, canRemove, signal, richText }`. `target` is `"_blank"` or
`"_self"` (no target), `canRemove` reports an existing link, and `signal` aborts when the request becomes stale.
It may answer synchronously or with a Promise. Legacy answers remain valid: a non-empty string is the URL, an
empty string removes the link, and `null`/`undefined` cancels. The structured answer is:

```js
{
  href: "/documents/report",
  text: "Read the report", // optional plain-text replacement
  target: "_blank", // optional: "_blank" or "_self"
}
```

An empty structured `href` removes the link, just like a legacy empty string. `text` semantics are deliberate:
return it only when the user really changed the display text.

| Context                       | `text` absent                     | `text` explicitly provided                |
| ----------------------------- | --------------------------------- | ----------------------------------------- |
| insertion without a selection | uses the URL as link text         | inserts that plain text                   |
| insertion with a selection    | preserves the selected formatting | replaces the selection with plain text    |
| editing an existing link      | preserves the link's rich content | replaces the link content with plain text |

An empty `text` is treated as absent so a created link never becomes invisible. When `target` is absent, editing
preserves the current target and creation uses no target; `"_self"` removes the target without serializing
`target="_self"`. Only `_blank` is serialized as a target. The `rel` vocabulary is `noopener`, `noreferrer`,
`nofollow`, `ugc` and `sponsored`; `_blank` always adds `noopener`, and `opener` is always removed. This target/rel
policy applies equally to editing, initial HTML, paste/drop HTML, suggestion HTML and provider answers. Pasting a
lone URL over selected text uses the same edit path; when that selection belongs to an existing link, the link is
edited in place instead of losing its target/rel or inline formatting.

Link creation deliberately delegates document structure to Squire. A selection spanning several inline formats can
therefore be represented by adjacent anchors with the same `href` rather than one wrapper anchor. Explicit
replacement text across block boundaries likewise follows Squire's insertion normalisation, which can merge the
boundary paragraphs. These are accepted engine semantics: rich-text does not maintain a parallel segmentation and
reconstruction engine. A new link whose selection intersects an atomic mention is rejected instead, because Squire's
format walker does not know the mention's `contenteditable="false"` invariant; this reports `richtext:linkerror`
with `detail.reason === "mention"` and leaves the mention intact. Editing an already-existing link in place remains
supported.

The answer is applied to the selection it was requested for, as one undoable edit, and dropped if meanwhile the
editor became readonly/disabled, its content was replaced (`setHTML`, `sync`, reset), another link request
started, the editor was disposed or the targeted content changed or was removed. A rejected or malformed answer reports
`richtext:linkerror`; stale rejections are ignored.

### Link source pickers

Use `renderLinkPicker` when an application needs a source picker (for example an internal-page search) without
rewriting the whole link panel. The renderer is called once for each panel opening with an empty container inside
the panel, the current `href`, the current display/selected `text`, a `select` callback and an `AbortSignal` tied to
that opening.
It may return a handle with `cleanup()` and, when the picker creates a top-layer surface outside that container, a
`contains(target)` predicate. Closing the panel for any reason aborts the signal, runs the cleanup and empties the
container.

```js
renderLinkPicker({ container, href, text, select, signal }) {
  // Render application UI in container. It fills the panel fields; rich-text still owns
  // display text, target, validation, cancellation, focus, application and undo.
  select({ href: "/docs", text: "Documentation" });

  return {
    cleanup() {
      // Dispose application widgets. `signal` is already aborted at this point.
    },
    contains(target) {
      // Return true for picker UI generated outside `container`, such as a suggestions popover.
      return false;
    },
  };
}
```

`select` only writes the panel fields; it does not apply the link. Its optional `text` is a default rather than a
replacement: it fills an empty text field and may be updated by a later picker selection, but it never replaces text
already selected or typed by the user. Direct URL entry remains available. A picker selection after the opening has
ended is ignored. A picker cleanup failure is reported with `richtext:linkerror`
without interrupting the panel's closing or cancellation. This seam is deliberately narrow and provider-agnostic: it is
not a plugin registry, and rich-text remains ignorant of any combobox, media library or CMS API. It belongs to the
built-in panel; a custom `requestLink` replaces that panel and therefore owns picker composition itself.

#### Recipe: internal links with combobox

`demo/combobox-links.html` is the complete runnable recipe. `@lekoala/combobox` is only a devDependency/demo asset:
rich-text does not depend on it, know about it or reimplement its filtering, keyboard navigation, transient remote
results or abort handling. The essential remote-source variant is:

```js
box.configure({
  minChars: 1,
  async load(query, { signal }) {
    const response = await fetch(`/api/pages?q=${encodeURIComponent(query)}`, { signal });
    if (!response.ok) throw new Error("Page search failed");
    // CMS shape { href, label } -> canonical combobox shape { value, label }.
    return (await response.json()).map((page) => ({ value: page.href, label: page.label }));
  },
});

source.addEventListener("combobox:select", (event) => {
  select({ href: event.detail.item.value, text: event.detail.item.label });
});
```

The same `signal` is passed to `fetch`, so a newer search, closing the picker or disposing the panel cannot fill
stale results. The URL input remains free-form: picking a CMS page is an enrichment, never a requirement. When text was
already selected or typed, the panel preserves it instead of replacing it with the CMS title.

#### Recipe: document upload links with Dropzone

`demo/upload-links.html` is the complete runnable recipe. `dropzone` is only a devDependency/demo asset: rich-text
does not depend on it, know about it or reimplement file selection, progress, cancellation or upload errors. The
essential integration is deliberately small:

```js
const dropzone = new Dropzone(element, {
  url: "/api/documents",
  maxFiles: 1,
  hiddenInputContainer: container, // keeps Dropzone's generated input inside the picker lifecycle
});

dropzone.on("success", (file, response) => {
  if (signal.aborted) return;
  select({ href: response.url, text: response.filename ?? file.name });
});

return {
  cleanup() {
    dropzone.destroy(); // aborts in-flight uploads and removes generated inputs
  },
};
```

The server endpoint returns JSON such as `{ "url": "/documents/123/report.pdf", "filename": "report.pdf" }`.
`select` only fills the standard panel fields: the user can still edit the URL or text, cancel, or apply the link
normally. The generated file input has no `name`, so it is not submitted with the host form. In production, the
server owns the retention policy for files whose upload completed but whose link was never applied. The demo's
in-memory `/demo-upload` endpoint exists only in the local test server; static GitHub Pages cannot persist uploads.

#### Recipe: composer attachments with Dropzone

`demo/composer-attachments.html` keeps file attachments outside the rich-text document. Rich-text only detects a
paste/drop that carries files without text and hands those files to the application through `richtext:files`; the
composer then gives them to its uploader:

```js
textarea.addEventListener("richtext:files", ({ detail }) => {
  for (const file of detail.files) dropzone.addFile(file);
});
```

Dropzone owns browsing, progress, cancellation, errors and removal. After a successful upload, the composer creates
its own hidden `attachments[]` form fields from the server response; removing a file removes its field. The generated
file inputs still have no `name`, so only the message and explicit attachment identifiers/URLs are submitted. In
production, the server owns retention of uploaded files that are never submitted. The demo uses the same local
in-memory `/demo-upload` endpoint as the upload-link recipe.

## Toolbar

`toolbar` lists commands in order; `|` starts a group (`role="group"`, rendered as `.rt-group`). `||`
starts the inline-end section: the groups after it are pushed to the end of the toolbar, while keeping their
own group order and keyboard order:

```html
<rich-text toolbar="bold italic | bullet-list ordered-list || undo redo">…</rich-text>
```

Default commands use embedded SVG icons (Tabler geometry, rendered in `currentColor`). Labels and visible content
are per-command overrides. A string `content` is rendered as text; a function returns a Node (an icon), never an
HTML string:

```js
box.options = {
  toolbarLabel: "Mise en forme",
  buttons: {
    bold: { label: "Gras", content: "G" },
    link: {
      label: "Lien",
      content: () => Object.assign(document.createElement("i"), { className: "ti ti-link" }),
    },
  },
  // Any async UI (e.g. an application-specific dialog or internal-page picker) can replace
  // the built-in panel; the answer still goes through isSafeHref and target/rel normalization.
  requestLink: ({ href, signal }) => openLinkDialog({ initialHref: href, signal }),
};
```

The toolbar is one tab stop (arrow keys, Home/End move between buttons). Pointer clicks do not move focus out of
the editor, so the selection survives.

## Writing assistant (experimental)

The `ai` toolbar command integrates the experimental Prompt API (`LanguageModel`). It is opt-in: add the command
to the toolbar and no separate activation option is needed:

```html
<rich-text toolbar="bold italic | link || undo redo | ai">…</rich-text>
```

The toolbar button itself is translated like any other command through `buttons.ai`. Menu items, panels and
preview actions accept partial `writingAssistantLabels` overrides (`{action}` in `previewMeta` is replaced by the
localized action name). Locale dictionaries ship as opt-in subpath imports:

```js
import frenchAssistantLabels from "@lekoala/rich-text/locales/fr";

box.options = {
  buttons: {
    ai: { label: "Assistant rédactionnel", content: "✦" },
  },
  writingAssistantLabels: frenchAssistantLabels,
};
```

Available tags: `ar`, `de`, `en`, `es`, `fr`, `hi`, `id`, `it`, `ja`, `ko`, `nl`, `pl`, `pt-BR`, `pt-PT`, `ru`,
`tr`, `zh-CN`. `en` mirrors the built-in defaults.

For custom wording, pass only the keys to override (or spread a locale before overriding it). Available keys are
`menuLabel`, `proofread`, `rewrite`, `shorten`, `expand`, `customInstruction`, `instructionTitle`,
`instructionPlaceholder`, `instructionCancel`, `instructionGenerate`, `previewLabel`, `previewApply`,
`previewDismiss`, `previewMeta`, `activationTitle`, `activationDescription`, `activationEnable`, `activationClose`
and `activationProgress`:

```js
writingAssistantLabels: {
  ...frenchAssistantLabels,
  previewApply: "Appliquer",
}
```

The component deliberately does not detect external writing assistants or extensions: they can coexist with the
`ai` command, and choosing that command remains an application decision.

The button is not rendered when `LanguageModel.availability()` is `unavailable`. The other standard states are
handled explicitly: `downloadable` opens an activation panel instead of the writing menu, `downloading` follows the
model download with `downloadprogress`, and `available` opens the writing menu directly. Starting activation requires
the explicit Enable AI action. While the download runs, the panel's Close action only hides it and the download
continues in the background; closing the activation panel or typing in the editor does not cancel it. No editor text
is sent to the model merely by rendering, activating or opening the menu: choosing Proofread, Rewrite, Shorten,
Expand or entering a custom instruction is the explicit user action. The component itself makes no application
network call and has no provider/key configuration.

While a request is running, the assistant button is disabled, shows a spinner and exposes `aria-busy`. The returned
fragment is shown in a preview before it is applied, passes through the same mandatory sanitizer as editor HTML,
and is applied as a single undoable edit. Edits made while a request is running invalidate its answer (but never
cancel model activation). Invalid model output is rejected and reported with `richtext:assistanterror`; activation
failures use the same event with `activate` as their action.

### Prompt API polyfill

The assistant intentionally uses the standard `LanguageModel` surface rather than a provider-specific API. An
application can therefore install the [Prompt API polyfill](https://github.com/GoogleChromeLabs/web-ai-demos/tree/main/prompt-api-polyfill)
before initializing the editor; rich-text does not bundle or depend on it:

```js
window.TRANSFORMERS_CONFIG = {
  apiKey: "dummy", // required by the current polyfill loader
  device: "webgpu", // or "wasm" for CPU execution
  dtype: "q4f16",
};

if (!("LanguageModel" in window)) {
  await import("prompt-api-polyfill");
}
```

The polyfill can use local backends such as Transformers.js or WebLLM, or cloud backends such as Gemini, OpenAI or
Firebase AI. Backend choice, keys, consent and network behavior belong to the application. In particular, text may
leave the device with a cloud backend; keep that in mind before enabling the assistant. Small local models should
also be evaluated for the target language and for HTML/mention preservation. `demo/writing-assistant-polyfill.html`
shows a Transformers.js integration whose third-party code and model are loaded only after an explicit user request.

### Shared models and browser extensions

Any browser, extension or host application that exposes the standard `window.LanguageModel` surface can drive the
assistant without provider-specific code in rich-text. These implementations stay external user/application choices:
rich-text neither installs nor configures them. They are experimental integrations to evaluate, not recommendations
for production rollout or prerequisites. They provide an AI engine to pages, not an editing UI.

- [Cross-Origin Storage](https://github.com/web-ai-community/cross-origin-storage-extension) shares large files
  across origins by cryptographic hash. It is available for [Chrome and Chromium-based browsers](https://chromewebstore.google.com/detail/cross-origin-storage/denpnpcgjgikjpoglpjefakmdcbmlgih),
  [Firefox on desktop and Android](https://addons.mozilla.org/en-US/firefox/addon/cross-origin-storage/) and
  [Safari on macOS, iOS and iPadOS](https://apps.apple.com/be/app/cross-origin-storage/id6788319695). Transformers.js
  can use it through `env.experimental_useCrossOriginStorage = true`; the Transformers.js backend in
  `prompt-api-polyfill@1.25.1` enables that flag itself. Cross-site reuse is deliberately constrained: with the
  extension's default privacy mitigations, files are same-site by default; explicit `origins` lists are capped at
  six entries and constrained by a response header; and a file shared globally is visible to other sites only when its
  exact hash is on the
  [Public Hash List](https://github.com/WICG/cross-origin-storage/tree/main/public-hash-list/implementation). Its
  model section is drawn from widely downloaded web-runnable Hugging Face models and models published as supported by
  browser runtimes, so reuse is not guaranteed for an arbitrary model or revision. Even when shared, this concerns
  downloaded model/runtime files, not a loaded model instance, memory or user preferences. The underlying browser API
  is still experimental.
- [Built-in AI](https://github.com/GoogleChromeLabs/web-ai-demos/tree/main/built-in-ai-extension) is a
  [Chrome extension](https://chromewebstore.google.com/detail/built-in-ai/aekdeffgkjegkdbdnkllpaeakcapfjdb) that
  injects `LanguageModel` and related APIs into pages. Its options let the user run Transformers.js locally or choose
  Gemini, OpenAI or Firebase AI in the cloud; cloud backends have the same privacy caveat as a cloud polyfill.
- [Local LLM](https://chromewebstore.google.com/detail/local-llm/chhoefopddonlgkjdgcgkdmiofkpjmof) is another Chrome
  implementation of `window.LanguageModel`, with per-site approval, an on-device default model and optional cloud or
  self-hosted providers.
- [Built-in AI Browser](https://github.com/tomayac/chromium-ios-built-in-ai/) is an experimental iOS/iPadOS browser,
  also distributed on the [App Store](https://apps.apple.com/us/app/built-in-ai-browser/id6824947028), that exposes
  the built-in AI APIs to every page. Apple Foundation Models back them on Apple Intelligence devices and Gemma 4
  E2B backs them on other devices.

Chrome on Android and iOS does not install desktop-style extensions. On Android, the documented Cross-Origin Storage
path is Firefox; on iPhone or iPad, use the Safari extension or the experimental browser. These integrations still
need real-device testing with the target language and HTML before production rollout.

For that reason, the built-in `previewMeta` default is neutral (`{action}`). Applications that know which backend is
installed can make the provenance explicit:

```js
writingAssistantLabels: {
  ...frenchAssistantLabels,
  previewMeta: "{action} · IA cloud",
}
```

## Theming

`rich-text.css` is driven by `--rt-*` custom properties (colours, `--rt-border` for the field frame and
`--rt-divider` for the toolbar separators, quote bar and popover border, `--rt-focus-width`, `--rt-min-height`,
`--rt-max-height`, `--rt-font-size`, button pressed/hover, disabled, link, quote, mention and suggestion tokens).
The suggestion popover is a child of `.rt-shell` (rendered in the top layer), so it inherits the tokens: a theme
overrides them once, on `.rt-shell` or any ancestor. This also keeps suggestions clickable inside a modal
`<dialog>`.

State hooks: `.rt-shell[data-disabled]`, `.rt-shell[data-readonly]`, `.rt-editor[aria-invalid]` (mirrored from the
textarea), `.rt-editor[data-empty="true"]`, `.rt-button[aria-pressed="true"]`,
`.rt-suggestion[aria-selected="true"]`, `.rt-button.rt-loading`.

### Actual CSS

The component stays UI-framework agnostic; Actual skins it through a token bridge rather than an adapter.
`demo/actual.html` is the complete, runnable recipe (tokens, invalid hook, composer layout, Tabler icons, `<dialog>`
link editor). The core of it:

```css
.actual-rich-text .rt-shell {
  --rt-bg: var(--surface);
  --rt-fg: var(--text);
  --rt-border: var(--form-invalid-border, var(--control-border, var(--border)));
  --rt-divider: var(--control-border, var(--border));
  --rt-muted: var(--text-muted);
  --rt-focus: var(--form-invalid-border, var(--focus));
  --rt-focus-width: var(--focus-ring-width);
  --rt-radius: var(--radius);
  --rt-font-size: var(--control-font-size);
  --rt-toolbar-bg: var(--surface-subtle);
  --rt-button-hover: var(--hover-overlay);
  --rt-button-pressed-bg: var(--state-selected);
  --rt-button-pressed-fg: var(--state-selected-fg);
  --rt-disabled-bg: var(--surface-subtle);
  --rt-disabled-fg: var(--state-disabled);
  --rt-link: var(--primary);
  --rt-mention-bg: color-mix(in oklab, var(--surface) var(--soft-bg-mix), var(--primary));
  --rt-mention-fg: color-mix(in oklab, var(--primary) var(--soft-fg-mix), var(--text));
  --rt-suggestion-bg: var(--surface-raised);
  --rt-suggestion-active: var(--hover-overlay);
  --rt-suggestion-shadow: var(--shadow-popout);
}

/* The hidden textarea owns validity: the wrapper re-owns Actual's invalid hook. */
.actual-rich-text:has(textarea[aria-invalid="true"]),
.needs-validation.was-validated .actual-rich-text:has(textarea:invalid) {
  --form-invalid-border: var(--danger);
}
```

Actual still owns presentation and composer chrome (attachments, send, Ctrl/Cmd+Enter); this package owns
rich-text behaviour. Note that Actual's own design notes treat `@`/`/` suggestions as a plain-textarea
improvement; here they are part of the rich editor because mentions are structured, atomic entities.

## API

```js
import { RichText, RichTextElement, defineRichText, isSafeHref, DEFAULT_TOOLBAR } from "@lekoala/rich-text";
```

`new RichText(textarea, options)` enhances a textarea without the custom element; `<rich-text>` does the same
declaratively and exposes the instance as `element.richText` (or `await element.whenReady()`).

| Option                   | Default           | Description                                                                                                                                          |
| ------------------------ | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toolbar`                | `DEFAULT_TOOLBAR` | Commands in order, `\|` separates groups, `\|\|` aligns following groups to the inline end, `"none"` hides the toolbar.                              |
| `buttons`                | `{}`              | Per-command `{ label, content }` overrides.                                                                                                          |
| `toolbarLabel`           | `"Formatting"`    | Accessible name of the toolbar.                                                                                                                      |
| `suggestionsLabel`       | `"Suggestions"`   | Accessible name of the suggestion popup.                                                                                                             |
| `suggestions`            | `[]`              | Suggestion providers (`trigger`, `search`, `kind`, `getLabel`, `getId`, `renderItem`, `insert`, `minChars`, `mentionType`).                          |
| `requestLink`            | built-in panel    | `(context) => string \| LinkRequestResult \| null \| Promise<…>`; empty `href` removes the link.                                                     |
| `linkLabels`             | `{}`              | Partial visible/accessible label overrides for the built-in link panel; `linkLabels` dictionaries are exported by `./locales/en` and `./locales/fr`. |
| `renderLinkPicker`       | `null`            | `(context) => void \| { cleanup?, contains? }`; renders a source picker inside the built-in link panel for one opening.                              |
| `writingAssistantLabels` | `{}`              | Partial visible/accessible label overrides for the writing-assistant UI when `ai` is in the toolbar; dictionaries are available under `./locales/*`. |

| Method            | Description                                                              |
| ----------------- | ------------------------------------------------------------------------ |
| `getHTML()`       | The serialized value (same as `textarea.value`).                         |
| `setHTML(html)`   | Replace the content (sanitized) and update the textarea without `input`. |
| `sync()`          | Pull an externally changed `textarea.value` into the editor.             |
| `refresh()`       | Re-read form, labels, fieldsets and states after the textarea moved.     |
| `getMentions()`   | `{ type, id, label }[]` in document order.                               |
| `insertMention()` | Insert `{ id, label, type? }` at the selection.                          |
| `focus()`         | Focus the editor.                                                        |
| `dispose()`       | Remove the generated UI and listeners, restore the textarea. Idempotent. |

Events are dispatched on the textarea and bubble: native `input`/`change`, and `richtext:invalid`,
`richtext:files`, `richtext:linkerror`, `richtext:mentionselect`, `richtext:mentionremove`,
`richtext:suggestionerror`, `richtext:assistanterror`. The custom
element dispatches `richtext:ready`. A rejected link dialog reports `richtext:linkerror` with `detail.error`;
stale rejections are ignored. Invalid suggestion insertions report `richtext:suggestionerror` and leave the
query and rows available for retry.

Changing `options` or the `toolbar` attribute rebuilds the editor and resets undo history. Any pending
`change` is emitted before teardown; focus and selection are restored in the replacement editor.
`insertMention()` is a no-op while readonly, disabled, or disposed; `setHTML()` and `sync()` remain available
for application-owned value replacements.

### Advanced: Squire access

`richText.squire` is the live [Squire](https://github.com/fastmail/Squire) instance (`squire-rte` 2.x), for
commands the toolbar does not expose (`undo()`, `setSelection()`, `insertHTML()`, `getCursorPosition()`, …). It is a
supported escape hatch, not the primary API, and is covered by a compatibility test.

- Edits made through Squire are user edits: the textarea is updated and `input` is dispatched (prefer `setHTML()`
  to replace the content without `input`).
- `insertHTML()`/`setHTML()` still go through the mandatory sanitizer; the instance does not bypass it.
- Do not reconfigure or destroy it: `setConfig()`, `destroy()`, `linkRegExp` and the key handlers belong to the
  component (vocabulary, link policy, mentions). Use `dispose()` instead of `destroy()`.
- After `dispose()` the instance is destroyed; do not keep references to it.
- A new Squire major version is a breaking change of this package.

## Demos

Live demos: [GitHub Pages](https://lekoala.github.io/rich-text/).

Locally, run `bun run dev`, then open `http://127.0.0.1:4174/`:

- `demo/index.html` — generic: no CSS framework, async mentions, slash snippets, value/mentions/events inspector,
  toolbar configuration, localisation, native form states;
- `demo/actual.html` — the same component inside Actual CSS: theme picker, bridge, composer, states;
- `demo/combobox-links.html` — internal-link search in the standard link panel with `@lekoala/combobox` (run
  `bun run sync` first so `demo/vendor/` assets exist);
- `demo/upload-links.html` — document upload in the standard link panel with Dropzone (run `bun run sync` first;
  the local test server provides its in-memory upload endpoint);
- `demo/composer-attachments.html` — composer-owned attachments beside the editor, with editor paste/drop handed to
  Dropzone through `richtext:files`;
- [`demo/writing-assistant.html`](https://lekoala.github.io/rich-text/demo/writing-assistant.html) — isolated writing
  assistant with French sample text and model availability (uses the standalone bundle; run
  `bun run sync` after source changes).

GitHub Pages is deployed from `master` by the Demo workflow. To enable it in the repository, select
**GitHub Actions** as the source in Settings → Pages.

## Development

The repository follows the same source-first workflow as `@lekoala/combobox`:

```sh
bun install
bun run check          # syntax + lint + JS typecheck + unit tests
bun run test:browser   # Chromium behavioural pass
bun run sync           # generated dist + declaration files
bun run verify         # final packaging gate
bun run check:all      # full Chromium/Firefox/WebKit matrix
```

Real-browser tests are required for changes involving selection, keyboard behaviour, focus, paste, IME, mentions,
ARIA or form integration.

`bun run sync` regenerates `dist/` (bundles and `dist/types` declarations); never edit it by hand.
