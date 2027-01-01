# Changelog

## Unreleased

- Fix: a reopened panel, assistant menu or suggestion list is no longer measured under the height limit of its
  previous opening, which could keep it squeezed on one side while the other had room.
- Update `@lekoala/floating` to 0.3.2: a size change right after opening is no longer missed, and an anchor under a
  CSS `scale()` no longer flips a panel for a rounding error.

## 0.5.0

- Add a narrow `renderLinkPicker` seam: applications can render a provider-agnostic source picker inside the
  built-in link panel, with the current href/text and an abortable opening context, while rich-text keeps ownership
  of validation, text/target fields, lifecycle and undo. Picker-supplied text is a non-destructive default: it never
  replaces text already selected or typed by the user.
- Add an internal-link recipe demonstrating `@lekoala/combobox` inside that panel. The dependency is dev-only;
  arbitrary URL entry remains available and remote searches stay abortable/transient.
- Add a document-upload link recipe demonstrating Dropzone inside the same panel without any core upload API.
  The dependency is dev-only; closing the panel aborts uploads and the application server owns document retention.
- Add a composer-attachments recipe demonstrating Dropzone beside the editor: file paste/drop is handed through
  `richtext:files`, while the composer owns upload state and submitted `attachments[]` fields.
- Enrich the default link panel with display text, an “Open in new tab” checkbox and `linkLabels` localization.
- Extend `requestLink` with `target`, `canRemove` and an abort `signal`, and accept structured
  `{ href, text?, target? }` answers while preserving legacy string/cancellation semantics. Link edits can now
  update URL or target without flattening rich inline content; explicit replacement text remains plain text.
  Creation delegates selection structure to Squire (including adjacent anchors over mixed inline formatting), and
  creation intersecting an atomic mention is rejected rather than letting Squire format inside the mention.
- Normalize link `target`/`rel` through the mandatory sanitizer: only `_blank` is serialized as a target,
  `_blank` forces `noopener`, and `rel` is limited to `noopener`, `noreferrer`, `nofollow`, `ugc` and `sponsored`.
- Simplify writing-assistant activation: declaring the `ai` toolbar command is now the only opt-in. Remove the
  `writingAssistant` option, the `"auto"`/`"native"` modes and Grammit-specific DOM detection; external writing
  assistants no longer affect the `LanguageModel` assistant.

## 0.4.0

- Replace Unicode toolbar glyphs with embedded Tabler SVG icons rendered at a consistent size in `currentColor`;
  `buttons.content` remains the customization seam.
- Toolbar declarations accept `||` to move the following groups to the inline end, so secondary or
  browser-native actions can be placed separately without changing keyboard order.
- Add an experimental opt-in `ai` toolbar command and `writingAssistant` option for browsers exposing a usable
  on-device `LanguageModel`. Actions are explicit, previewed before application, sanitized, undoable and cancelled
  when the document changes; `auto` mode also yields to a detected Grammit assistant.
- Replace the default link prompt with an anchored editing panel and share its internal panel lifecycle with the
  writing assistant's custom-instruction and preview UI. Custom `requestLink` integrations remain supported.
- Show a toolbar spinner while the writing assistant generates a preview and localize the assistant menu, panels,
  actions and preview metadata through `writingAssistantLabels`, with opt-in dictionaries under
  `@lekoala/rich-text/locales/*`.
- Handle the four Prompt API availability states: `downloadable` and `downloading` expose an explicit activation
  panel with progress, while editing or closing the panel does not cancel model activation.
- Keep preview metadata neutral by default and document the optional Prompt API polyfill, including a GitHub Pages
  Transformers.js demo loaded only on demand.
- Document external `LanguageModel` implementations: Cross-Origin Storage for shared model files, Chrome extensions
  exposing the standard API, and the experimental built-in-AI browser for iOS/iPadOS.

## 0.3.0

- Suggestion popups no longer use unsupported `aria-expanded` and have a configurable accessible name through
  `suggestionsLabel` (default `"Suggestions"`).
- Runtime dependencies move to Squire 2.4.11, `@lekoala/floating` 0.3.1 and DOMPurify 3.5.2; the documented and
  tested toolchain is Bun 1.5.0 with current Biome, TypeScript and Playwright.
- Email auto-linking stays within recipient boundaries: an overlong local part cannot restart after punctuation into
  a partial recipient, recipients with leading or trailing dots are not linked, and detection still initializes in
  browsers without regex lookbehind support.
- Readonly/disabled editors block editing keys, cut, paste, drop and mention insertion while retaining navigation/copy.
- Reconfiguration emits pending `change` and restores focus/selection; content replacement resets undo buttons.
- Link dialog rejections and invalid suggestion mentions report application events without uncaught errors.
- Sanitization repairs orphan list items and non-item list content, and treats horizontal rules as separators.
- Protocol-relative links are refused; server validation of mention identities is documented.

- `richText.squire` is documented as an advanced API (Squire 2.x escape hatch), with a compatibility test.

## 0.2.0

- Form reset from a real click now resets the editor on the first click (the sync ran before the controls were reset).
- Hovering a pressed toolbar button overlays `--rt-button-hover` instead of replacing its background, so the pressed
  background and `--rt-button-pressed-fg` stay readable together.
- Toolbar group separators close a group instead of opening the next one, so a wrapped line starts with buttons.
- New `--rt-divider` token for the toolbar separators, quote bar and popover border. `--rt-border` now paints only the
  field frame, so an invalid/state override of it no longer turns the inner lines red.

- Paste fidelity: styles, headings, `div`/`pre`/table wrappers and Word lists from Google Docs, Word, web pages
  and chat apps are mapped to the vocabulary instead of being flattened (or, for Google Docs, made all bold).
- The value no longer contains `div`: Squire's hard-coded DIV blocks (loose lines, list edits) are paragraphs.
- Pasting a lone URL over selected text links the text, also when the clipboard carries HTML.
- New `richtext:files` event: pasted or dropped files (without text) are handed to the application instead of being
  dropped silently or inserted.

## 0.1.0

First release.

- Progressive enhancement of a `<textarea>`, which stays the form-value owner (input/change, reset, required,
  disabled/readonly, disabled fieldsets, `invalid`).
- Small grouped toolbar with configurable labels/content, one tab stop, selection-preserving pointer use.
- Mandatory, non-configurable sanitizer (DOMPurify + the component's own policy); one link policy for values, paste,
  suggestions, the toolbar and Squire's URL auto-detection.
- Structured, atomic `@mentions` and generic caret suggestions (async-safe, IME-aware); the popover lives in the
  editor shell, so it works inside modal dialogs and inherits the instance theme.
- Async link dialog guarded against stale context (readonly switch, content replacement, moved selection).
- `<rich-text>` lifecycle element: rebinds on textarea replacement and follows its textarea across forms/fieldsets.
