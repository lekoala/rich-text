import { autoUpdate, repositionAt } from "@lekoala/floating";
import Squire from "squire-rte";
import {
  isEditorEmpty,
  isSafeHref,
  matchSuggestionText,
  mentionFromElement,
  normalizeLinkRel,
  normalizeLinkTarget,
  normalizeToolbar,
  toolbarSections,
} from "./helpers.js";
import { createToolbarIcon } from "./icons.js";
import { LinkPanel } from "./link-panel.js";
import { AnchoredPanel } from "./panel.js";
import { sanitizeToDOMFragment } from "./sanitize.js";

/**
 * @typedef {Object} MentionInsert
 * @property {"mention"} type
 * @property {string} id
 * @property {string} label
 * @property {string} [mentionType]
 *
 * @typedef {Object} TextInsert
 * @property {"text"} type
 * @property {string} text
 *
 * @typedef {Object} HtmlInsert
 * @property {"html"} type
 * @property {string} html
 *
 * @typedef {MentionInsert | TextInsert | HtmlInsert} SuggestionInsert
 *
 * @typedef {Object} SuggestionContext
 * @property {string} trigger
 * @property {string} query
 * @property {AbortSignal} signal
 * @property {RichText} richText
 *
 * @typedef {Object} SuggestionProvider
 * @property {string} trigger
 * @property {number} [minChars]
 * @property {"mention" | "generic"} [kind]
 * @property {string} [mentionType]
 * @property {(query: string, context: SuggestionContext) => any[] | Promise<any[]>} search
 * @property {(item: any) => string} [getLabel]
 * @property {(item: any) => string} [getId]
 * @property {(item: any, context: SuggestionContext) => Node} [renderItem]
 * @property {(item: any, context: SuggestionContext) => SuggestionInsert} [insert]
 *
 * @typedef {SuggestionContext & { range: Range }} ActiveSuggestionContext
 *
 * @typedef {Object} ToolbarButtonOverride
 * @property {string} [label] Accessible name and tooltip.
 * @property {string | (() => Node)} [content] Visible content: a string is rendered as text; a function
 *   returns a Node (e.g. an icon).
 *
 * @typedef {Object} LinkRequestContext
 * @property {string} href Current link URL, or an empty string when creating a link.
 * @property {string} text Current link text or selected text.
 * @property {"_self" | "_blank"} target Current link target (`_self` means no target).
 * @property {boolean} canRemove Whether an existing link can be removed.
 * @property {AbortSignal} signal Aborted when the request becomes stale.
 * @property {RichText} richText
 *
 * @typedef {Object} LinkRequestResult
 * @property {string} href URL to apply. An empty string removes the link.
 * @property {string} [text] Replacement plain text. Omit it to preserve rich text or use the URL as text.
 * @property {"_self" | "_blank"} [target] `_self` removes the target; omit it to preserve an edited target.
 *
 * @typedef {string | LinkRequestResult | null | undefined} LinkRequestAnswer
 *
 * @typedef {Object} RichTextOptions
 * @property {string[] | string} [toolbar] Commands in order; `|` separates groups and `||` moves
 *   the following groups to the inline end.
 * @property {Record<string, ToolbarButtonOverride>} [buttons] Per-command label/content overrides.
 * @property {string} [toolbarLabel] Accessible name of the toolbar. Defaults to "Formatting".
 * @property {string} [suggestionsLabel] Accessible name of the suggestion popup. Defaults to "Suggestions".
 * @property {SuggestionProvider[]} [suggestions]
 * @property {(context: LinkRequestContext) => LinkRequestAnswer | Promise<LinkRequestAnswer>} [requestLink]
 * @property {Partial<import("./link-panel.js").LinkLabels>} [linkLabels]
 *   Visible and accessible link-panel labels.
 * @property {Partial<import("./writing-assistant.js").WritingAssistantLabels>} [writingAssistantLabels]
 *   Visible and accessible writing-assistant labels.
 */

/**
 * Squire expects the matched text to be exactly the detected link. The e-mail alternative consumes one
 * delimiter to prove the recipient boundary without a lookbehind, so hide that delimiter again in exec.
 */
class LinkDetectionRegExp extends RegExp {
  /** @param {string} text */
  exec(text) {
    const match = super.exec(text);
    if (!match?.[2]) return match;
    const prefixLength = match[0].length - match[2].length;
    if (!prefixLength) return match;
    match[0] = match[0].slice(prefixLength);
    match.index += prefixLength;
    return match;
  }
}

/** @type {Record<string, { label: string, icon: string, toggle?: string }>} */
const BUTTONS = {
  bold: { label: "Bold", icon: "bold", toggle: "B" },
  italic: { label: "Italic", icon: "italic", toggle: "I" },
  "bullet-list": { label: "Bulleted list", icon: "list", toggle: "UL" },
  "ordered-list": { label: "Numbered list", icon: "list-numbers", toggle: "OL" },
  link: { label: "Link", icon: "link", toggle: "A" },
  blockquote: { label: "Quote", icon: "quote", toggle: "BLOCKQUOTE" },
  undo: { label: "Undo", icon: "arrow-back-up" },
  redo: { label: "Redo", icon: "arrow-forward-up" },
  ai: { label: "Writing assistant", icon: "sparkles" },
};

/** Keys that never modify the document; any other key may replace a non-collapsed selection. */
const NAVIGATION_KEYS = new Set([
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "End",
  "Home",
  "PageDown",
  "PageUp",
  "Escape",
  "Tab",
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "CapsLock",
]);

/** Squire uses zero-width spaces as caret placeholders; they are not content. */
const INVISIBLE_TEXT = /^[​﻿]*$/;
const BLOCK_BOUNDARY =
  /^(?:ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|BR|DD|DIV|DL|DT|FIGURE|FOOTER|H[1-6]|HEADER|HR|LI|OL|P|PRE|SECTION|UL)$/;

let uid = 0;

/**
 * Small, opinionated Squire adapter. The supplied textarea remains the form-value owner.
 */
export class RichText {
  /** @type {import("./writing-assistant.js").WritingAssistant | null} */
  #assistant = null;

  /**
   * @param {HTMLTextAreaElement} source
   * @param {RichTextOptions} [options]
   */
  constructor(source, options = {}) {
    if (!(source instanceof HTMLTextAreaElement)) {
      throw new TypeError("RichText requires a textarea source.");
    }

    this.source = source;
    /** @type {{
     * toolbar: string[],
     * buttons: Record<string, ToolbarButtonOverride>,
     * toolbarLabel: string,
     * suggestionsLabel: string,
     * suggestions: SuggestionProvider[],
     * requestLink: (context: LinkRequestContext) => LinkRequestAnswer | Promise<LinkRequestAnswer>,
     * linkLabels: Partial<import("./link-panel.js").LinkLabels>,
     * writingAssistantLabels: Partial<import("./writing-assistant.js").WritingAssistantLabels>,
     * }} */
    this.options = {
      toolbar: normalizeToolbar(options.toolbar),
      buttons: options.buttons ?? {},
      toolbarLabel: options.toolbarLabel ?? "Formatting",
      suggestionsLabel: options.suggestionsLabel ?? "Suggestions",
      suggestions: options.suggestions ?? [],
      requestLink: options.requestLink ?? defaultLinkRequest,
      linkLabels: options.linkLabels ?? {},
      writingAssistantLabels: options.writingAssistantLabels ?? {},
    };

    this._controller = new AbortController();
    /** @type {AbortController | null} */
    this._contextController = null;
    /** @type {MutationObserver | null} */
    this._fieldsetObserver = null;
    /** @type {HTMLFormElement | null} */
    this._form = null;
    this._linkRequest = 0;
    /** @type {AbortController | null} */
    this._linkRequestController = null;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    this._resetTimer = undefined;
    this._resetPending = false;
    this._disposed = false;
    this._sourceWasHidden = source.hasAttribute("hidden");
    /** @type {{ label: HTMLLabelElement, id: string }[]} */
    this._generatedLabelIds = [];
    this._dispatchingSource = false;
    this._settingEditor = false;
    this._focusValue = source.value;
    this._focusSession = false;
    this._canUndo = false;
    this._canRedo = false;
    this._composing = false;
    /** @type {AbortController | null} */
    this._suggestionAbort = null;
    /** @type {{ node: Node, start: number, query: string, provider: SuggestionProvider } | null} */
    this._suggestionKey = null;
    /** @type {ActiveSuggestionContext | null} */
    this._suggestionContext = null;
    /** @type {any[]} */
    this._suggestionItems = [];
    /** @type {SuggestionProvider | null} */
    this._suggestionProvider = null;
    this._activeSuggestion = 0;
    /** @type {(() => void) | null} */
    this._stopSuggestionAutoUpdate = null;
    /** @type {LinkPanel | null} */
    this.linkPanel = null;

    this.shell = source.ownerDocument.createElement("div");
    this.shell.className = "rt-shell";

    this.toolbar = source.ownerDocument.createElement("div");
    this.toolbar.className = "rt-toolbar";
    this.toolbar.setAttribute("role", "toolbar");
    this.toolbar.setAttribute("aria-label", this.options.toolbarLabel);

    this.surface = source.ownerDocument.createElement("div");
    this.surface.className = "rt-editor";
    this.surface.setAttribute("role", "textbox");
    this.surface.setAttribute("aria-multiline", "true");

    this.shell.append(this.toolbar, this.surface);
    source.after(this.shell);
    source.hidden = true;

    this._buildToolbar();
    this._copyAccessibility();

    /**
     * Advanced access to the underlying Squire instance (see README "Advanced: Squire access").
     * Destroyed by dispose().
     * @type {Squire}
     */
    // The sanitizer is not an option: a replacement would bypass the mandatory policy.
    this.squire = new Squire(this.surface, { blockTag: "P", sanitizeToDOMFragment });
    this._restrictShortcuts();
    this._restrictLinkDetection();

    this.suggestionPopup = this._createSuggestionPopup();
    this._bind();
    this._setEditorHTML(source.value);
    this._syncEditableState();
    this.#setupWritingAssistant();
  }

  /** @returns {string} */
  get value() {
    return this.source.value;
  }

  /**
   * Disabled directly or through an ancestor `<fieldset disabled>`.
   * @returns {boolean}
   */
  get disabled() {
    return this.source.disabled || this.source.matches(":disabled");
  }

  /** @returns {boolean} */
  get editable() {
    return !this.disabled && !this.source.readOnly;
  }

  focus() {
    if (this._disposed) return;
    this.squire.focus();
  }

  /**
   * Re-read the textarea's document context (form, labels, ancestor fieldsets) after it moved in the DOM.
   * `<rich-text>` calls this when it is reconnected.
   * @returns {this}
   */
  refresh() {
    if (this._disposed) return this;
    this._bindContext();
    this._copyAccessibility();
    this._syncEditableState();
    return this;
  }

  /** Pull an externally changed textarea value into Squire. */
  sync() {
    if (this._disposed) return this;
    this._setEditorHTML(this.source.value);
    this._syncEditableState();
    return this;
  }

  /**
   * @param {string} html
   * @returns {this}
   */
  setHTML(html) {
    if (!this._disposed) this._setEditorHTML(html);
    return this;
  }

  /** @returns {string} */
  getHTML() {
    return this.source.value;
  }

  /**
   * Mentions in document order. Duplicates are preserved intentionally.
   * @returns {{ type: string, id: string, label: string }[]}
   */
  getMentions() {
    /** @type {{ type: string, id: string, label: string }[]} */
    const mentions = [];
    for (const element of this.surface.querySelectorAll("[data-rt-mention]")) {
      const mention = mentionFromElement(element);
      if (mention) mentions.push(mention);
    }
    return mentions;
  }

  /**
   * Insert a structured, atomic mention at the current selection.
   * @param {{ id: string, label: string, type?: string }} mention
   * @returns {this}
   */
  insertMention(mention) {
    if (this._disposed || !this.editable) return this;
    const range = this.squire.getSelection();
    this._insertMention(mention, range);
    return this;
  }

  /** Tear down generated UI and restore the source textarea. Safe to call more than once. */
  dispose() {
    if (this._disposed) return;
    this._finishFocusSession();
    this._disposed = true;
    clearTimeout(this._resetTimer);
    this._suggestionAbort?.abort();
    this._stopSuggestionAutoUpdate?.();
    this.#assistant?.dispose();
    this._cancelLinkRequest();
    this.linkPanel?.destroy();
    this._controller.abort();
    this._contextController?.abort();
    this._sourceObserver?.disconnect();
    this._fieldsetObserver?.disconnect();
    this.squire.destroy();
    this.suggestionPopup.remove();
    this.shell.remove();

    for (const { label, id } of this._generatedLabelIds) {
      if (label.id === id) label.removeAttribute("id");
    }
    this._generatedLabelIds = [];

    if (this._sourceWasHidden) this.source.setAttribute("hidden", "");
    else this.source.removeAttribute("hidden");
  }

  _bind() {
    const signal = this._controller.signal;

    // Every listener is this object (EventListener interface); handleEvent() routes the events.
    for (const type of ["input", "pathChange", "cursor", "select", "undoStateChange", "pasteImage"]) {
      this.squire.addEventListener(type, this);
    }

    // Squire listens on its root in the capture phase, so at-target listeners run after it. Capturing on
    // the shell (an ancestor) is the only way to act, and preventDefault(), before Squire handles a key.
    // cut/paste/drop: a selection edge inside a mention would let Squire split it into partial mentions.
    for (const type of ["keydown", "beforeinput", "cut", "paste", "drop"]) {
      this.shell.addEventListener(type, this, { capture: true, signal });
    }
    for (const type of ["mousedown", "click", "focusin", "focusout", "compositionstart", "compositionend"]) {
      this.shell.addEventListener(type, this, { signal });
    }
    for (const type of ["input", "change", "invalid"]) {
      this.source.addEventListener(type, this, { signal });
    }
    // Outside pointerdown closes suggestions; pointerdown on a suggestion picks it without moving focus.
    this.source.ownerDocument.addEventListener("pointerdown", this, { capture: true, signal });

    /** @type {MutationObserver} */
    this._sourceObserver = new MutationObserver(() => {
      if (this._disposed) return;
      this._syncEditableState();
      this._copyAccessibility();
    });
    this._sourceObserver.observe(this.source, {
      attributes: true,
      attributeFilter: [
        "disabled",
        "readonly",
        "required",
        "aria-invalid",
        "aria-describedby",
        "aria-label",
        "aria-labelledby",
        "placeholder",
        "spellcheck",
        "autocapitalize",
      ],
    });
    this._bindContext();
  }

  /** Subscriptions that depend on where the textarea sits: its form, its labels, its ancestor fieldsets. */
  _bindContext() {
    this._contextController?.abort();
    this._contextController = new AbortController();
    const signal = this._contextController.signal;

    this._form = this.source.form;
    this._form?.addEventListener("reset", this, { signal });
    for (const label of this.source.labels ?? []) {
      label.addEventListener("click", this, { signal });
    }

    // `<fieldset disabled>` disables the textarea without touching its own attributes.
    this._fieldsetObserver?.disconnect();
    this._fieldsetObserver = new MutationObserver(() => {
      if (!this._disposed) this._syncEditableState();
    });
    for (let fieldset = this.source.parentElement?.closest("fieldset"); fieldset; ) {
      this._fieldsetObserver.observe(fieldset, { attributes: true, attributeFilter: ["disabled"] });
      fieldset = fieldset.parentElement?.closest("fieldset");
    }
  }

  /**
   * Single entry point for DOM and Squire listeners. Squire events are fresh CustomEvents that are never
   * dispatched, so they are the only ones without a currentTarget.
   * @param {Event} event
   */
  handleEvent(event) {
    if (this._disposed) return;
    const current = event.currentTarget;
    if (!current) this._onSquireEvent(event);
    else if (current === this.shell) this._onShellEvent(event);
    else if (current === this.source) this._onSourceEvent(event);
    else if (current === this._form) this._onFormReset(event);
    else if (current === this.source.ownerDocument) this._onDocumentPointerdown(event);
    else if (current instanceof HTMLLabelElement) this._onLabelClick(event);
  }

  /** @param {Event} event */
  _onSquireEvent(event) {
    if (this._settingEditor) return;
    switch (event.type) {
      case "input": {
        const before = this.source.value;
        this._syncFromEditor(true);
        if (this.source.value !== before) this.#assistant?.invalidate();
        if (!this._composing) this._updateSuggestion();
        break;
      }
      case "pathChange":
        this._updateToolbarState();
        break;
      case "cursor":
        this._updateToolbarState();
        if (!this._composing) this._updateSuggestion();
        break;
      case "select":
        this._updateToolbarState();
        this._closeSuggestions();
        break;
      case "undoStateChange": {
        const detail = /** @type {CustomEvent<{ canUndo?: boolean, canRedo?: boolean }>} */ (event).detail;
        this._canUndo = Boolean(detail?.canUndo);
        this._canRedo = Boolean(detail?.canRedo);
        this._updateToolbarState();
        break;
      }
      case "pasteImage":
        event.preventDefault();
        break;
    }
  }

  /** @param {Event} event */
  _onShellEvent(event) {
    const target = event.target instanceof Node ? event.target : null;
    const inSurface = Boolean(target && (target === this.surface || this.surface.contains(target)));
    const inToolbar = Boolean(target && this.toolbar.contains(target));
    if (inSurface && !this.editable && ["beforeinput", "cut", "paste", "drop"].includes(event.type)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    switch (event.type) {
      case "keydown":
        if (inSurface) this._onEditorKeydown(/** @type {KeyboardEvent} */ (event));
        else if (inToolbar) this._onToolbarKeydown(/** @type {KeyboardEvent} */ (event));
        break;
      case "cut":
        if (inSurface) this._selectWholeMentions();
        break;
      case "paste":
      case "drop":
        if (!inSurface || this._handOverFiles(/** @type {ClipboardEvent | DragEvent} */ (event))) break;
        this._selectWholeMentions();
        if (event.type === "paste") this._pasteLinkOverSelection(/** @type {ClipboardEvent} */ (event));
        break;
      case "mousedown":
        // Pointer use of the toolbar keeps focus, and the selection, in the editor. Keyboard users still
        // reach the buttons with Tab (roving tabindex).
        if (inToolbar && target instanceof Element && target.closest("button")) event.preventDefault();
        break;
      case "click":
        if (inToolbar) this._onToolbarClick(event);
        break;
      case "compositionstart":
        this._composing = true;
        this._closeSuggestions();
        break;
      case "compositionend":
        this._composing = false;
        queueMicrotask(() => {
          if (!this._disposed) this._updateSuggestion();
        });
        break;
      case "focusin": {
        const previous = /** @type {FocusEvent} */ (event).relatedTarget;
        if (!(previous instanceof Node) || !this.shell.contains(previous)) {
          this._focusValue = this.source.value;
          this._focusSession = true;
        }
        if (inToolbar) this._rememberToolbarButton(target);
        if (!inSurface) this._closeSuggestions();
        break;
      }
      case "focusout":
        queueMicrotask(() => {
          if (this._disposed) return;
          const active = this.source.ownerDocument.activeElement;
          if (active && this.shell.contains(active)) return;
          this._closeSuggestions();
          this._finishFocusSession();
        });
        break;
    }
  }

  _finishFocusSession() {
    if (!this._focusSession) return;
    this._focusSession = false;
    if (this.source.value !== this._focusValue) this._dispatchSource("change");
  }

  /** @param {Event} event */
  _onSourceEvent(event) {
    if (event.type !== "invalid") {
      // input/change dispatched by external code after it changed textarea.value.
      if (!this._dispatchingSource) this.sync();
      return;
    }
    // The hidden textarea cannot show the native bubble. The visible editor takes focus instead, but
    // only when it is the form's first invalid control, as native interactive validation would do.
    event.preventDefault();
    if (firstInvalidControl(this.source) === this.source) this.focus();
    this.source.dispatchEvent(
      new CustomEvent("richtext:invalid", { bubbles: true, detail: { richText: this } }),
    );
  }

  /** @param {Event} event */
  _onFormReset(event) {
    // Controls are reset after the event is dispatched. A microtask is too early: on a trusted click the
    // checkpoint after this listener runs before the reset. A task also sees a later listener's preventDefault.
    // Until then the editor must not write its stale content over the reset textarea value.
    clearTimeout(this._resetTimer);
    this._resetPending = true;
    this._resetTimer = setTimeout(() => {
      this._resetPending = false;
      if (event.defaultPrevented) {
        this._syncFromEditor(true);
        return;
      }
      this.sync();
      this._focusValue = this.source.value;
    });
  }

  /** @param {Event} event */
  _onLabelClick(event) {
    if (event.defaultPrevented || !this.editable) return;
    // A wrapping label also receives clicks made inside the editor or its toolbar.
    if (event.target instanceof Node && this.shell.contains(event.target)) return;
    queueMicrotask(() => this.focus());
  }

  /** @param {Event} event */
  _onDocumentPointerdown(event) {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (this.suggestionPopup.contains(target)) {
      const element = target instanceof Element ? target : target.parentElement;
      const option = element?.closest("[role=option]");
      if (!(option instanceof HTMLElement)) return;
      // Keep focus (and the caret) in the editor.
      event.preventDefault();
      const index = Number(option.dataset.index);
      if (Number.isInteger(index)) this._selectSuggestion(index);
    } else if (!this.shell.contains(target)) {
      this._closeSuggestions();
    }
  }

  _buildToolbar() {
    const doc = this.source.ownerDocument;
    const active = doc.activeElement;
    const activeCommand =
      active instanceof HTMLButtonElement && this.toolbar.contains(active) ? active.dataset.command : null;
    const focusSession = this._focusSession;
    const focusValue = this._focusValue;
    /** @type {Array<[AnchoredPanel, string]>} */
    const anchoredPanels = [];
    if (this.linkPanel?.panel.isOpen) anchoredPanels.push([this.linkPanel.panel, "link"]);
    this.toolbar.replaceChildren();
    const sections = toolbarSections(this.options.toolbar);
    for (const commands of sections.start) {
      const group = this._buildToolbarGroup(commands);
      if (group) this.toolbar.append(group);
    }
    if (sections.end.length) {
      const endSection = doc.createElement("div");
      endSection.className = "rt-end";
      for (const commands of sections.end) {
        const group = this._buildToolbarGroup(commands);
        if (group) endSection.append(group);
      }
      if (endSection.children.length) this.toolbar.append(endSection);
    }
    this.toolbar.hidden = !this.toolbar.children.length;
    if (this.squire) this._updateToolbarState();
    else this._syncToolbarTabStops();
    for (const [panel, command] of anchoredPanels) {
      const anchor = [...this.toolbar.querySelectorAll("button[data-command]")].find(
        (button) =>
          button instanceof HTMLButtonElement && button.dataset.command === command && !button.disabled,
      );
      if (anchor instanceof HTMLButtonElement) panel.reanchor(anchor);
      else panel.close("rebuild", false);
    }
    const aiAnchor = [...this.toolbar.querySelectorAll("button[data-command]")].find(
      (button) => button instanceof HTMLButtonElement && button.dataset.command === "ai" && !button.disabled,
    );
    this.#assistant?.reanchor(aiAnchor instanceof HTMLButtonElement ? aiAnchor : null);
    if (!activeCommand) return;
    const replacement = [...this.toolbar.querySelectorAll("button[data-command]")].find(
      (button) =>
        button instanceof HTMLButtonElement && button.dataset.command === activeCommand && !button.disabled,
    );
    const fallback =
      replacement instanceof HTMLButtonElement ? replacement : (this._enabledToolbarButtons()[0] ?? null);
    if (fallback) {
      fallback.focus();
      this._syncToolbarTabStops(fallback);
      // Replacing the focused button must not start a new focus session with the edited value as baseline.
      if (focusSession) {
        this._focusSession = true;
        this._focusValue = focusValue;
      }
    } else {
      this.squire?.focus();
    }
  }

  /**
   * @param {string[]} commands
   * @returns {HTMLDivElement | null}
   */
  _buildToolbarGroup(commands) {
    const doc = this.source.ownerDocument;
    const group = doc.createElement("div");
    group.className = "rt-group";
    group.setAttribute("role", "group");
    for (const command of commands) {
      if (command === "ai" && !this.#assistant?.visible) continue;
      const config = BUTTONS[command];
      if (!config) continue;
      const override = this.options.buttons[command] ?? {};
      const label = override.label ?? config.label;
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "rt-button";
      button.dataset.command = command;
      button.setAttribute("aria-label", label);
      button.title = label;
      const contentWrapper = doc.createElement("span");
      contentWrapper.className = "rt-button-content";
      const content = typeof override.content === "function" ? override.content() : override.content;
      if (content instanceof Node) contentWrapper.append(content);
      else if (content != null) contentWrapper.textContent = content;
      else contentWrapper.append(createToolbarIcon(doc, config.icon));
      button.append(contentWrapper);
      if (config.toggle) button.setAttribute("aria-pressed", "false");
      if (command === "ai") {
        button.setAttribute("aria-haspopup", this.#assistant?.popupType ?? "menu");
        button.setAttribute("aria-expanded", "false");
      }
      group.append(button);
    }
    return group.children.length ? group : null;
  }

  async #setupWritingAssistant() {
    if (!this.options.toolbar.includes("ai")) return;
    try {
      const { WritingAssistant } = await import("./writing-assistant.js");
      if (this._disposed) return;
      this.#assistant = new WritingAssistant(
        {
          shell: this.shell,
          toolbar: this.toolbar,
          surface: this.surface,
          source: this.source,
          editable: () => this.editable,
          getHTML: () => this.source.value,
          sanitizeHTML: (html) => this.#sanitizeHTML(html),
          replaceHTML: (html) => this.#replaceDocumentHTML(html),
          focusEditor: () => this.squire.focus(),
          closeTransientUI: () => {
            this._cancelLinkRequest();
            this._closeSuggestions();
          },
          reportError: (action, error) => {
            this.source.dispatchEvent(
              new CustomEvent("richtext:assistanterror", { bubbles: true, detail: { action, error } }),
            );
          },
          rebuildToolbar: () => {
            if (!this._disposed) this._buildToolbar();
          },
          updateToolbar: () => {
            if (!this._disposed) this._updateToolbarState();
          },
        },
        this.options.writingAssistantLabels,
      );
    } catch {
      // Writing assistance is optional: a browser/module failure simply leaves the command hidden.
    }
  }

  /**
   * Sanitize an external whole-document fragment through the same mandatory policy as editor insertion.
   * @param {string} html
   * @returns {string}
   */
  #sanitizeHTML(html) {
    const container = this.source.ownerDocument.createElement("div");
    container.append(sanitizeToDOMFragment(html, this.squire));
    return container.innerHTML;
  }

  /**
   * Replace the whole document as one undoable edit. Container blocks must not capture the replacement:
   * lifting quotes and reselecting the root happens before Squire's mutation observer coalesces the edit.
   * @param {string} html
   */
  #replaceDocumentHTML(html) {
    if (!this.editable) return;
    const range = this.source.ownerDocument.createRange();
    range.selectNodeContents(this.surface);
    this.squire.setSelection(range);
    if (this.surface.querySelector("blockquote")) this.squire.removeQuote();
    range.selectNodeContents(this.surface);
    this.squire.setSelection(range);
    this.squire.insertHTML(html);
    this.squire.focus();
  }

  /** @returns {HTMLButtonElement[]} */
  _enabledToolbarButtons() {
    return [...this.toolbar.querySelectorAll("button:not(:disabled)")].filter(
      (button) => button instanceof HTMLButtonElement,
    );
  }

  /** @param {HTMLButtonElement | null} [preferred] */
  _syncToolbarTabStops(preferred = null) {
    const buttons = this._enabledToolbarButtons();
    const current = buttons.find((button) => button.tabIndex === 0) ?? null;
    const target = preferred && buttons.includes(preferred) ? preferred : (current ?? buttons[0] ?? null);
    for (const button of buttons) button.tabIndex = button === target ? 0 : -1;
  }

  /** @param {EventTarget | null} target */
  _rememberToolbarButton(target) {
    if (target instanceof HTMLButtonElement && this.toolbar.contains(target)) {
      this._syncToolbarTabStops(target);
    }
  }

  /** @param {KeyboardEvent} event */
  _onToolbarKeydown(event) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const buttons = this._enabledToolbarButtons();
    const current = event.target;
    if (!(current instanceof HTMLButtonElement) || !buttons.includes(current)) return;

    let index = buttons.indexOf(current);
    if (event.key === "Home") index = 0;
    else if (event.key === "End") index = buttons.length - 1;
    else {
      const rtl = getComputedStyle(this.toolbar).direction === "rtl";
      const delta = event.key === "ArrowRight" ? (rtl ? -1 : 1) : rtl ? 1 : -1;
      index = (index + delta + buttons.length) % buttons.length;
    }

    event.preventDefault();
    this._syncToolbarTabStops(buttons[index]);
    buttons[index].focus();
  }

  /** @param {Event} event */
  async _onToolbarClick(event) {
    const button = event.target instanceof Element ? event.target.closest("button[data-command]") : null;
    if (!(button instanceof HTMLButtonElement) || button.disabled || !this.editable) return;
    const command = button.dataset.command ?? "";
    await this._executeCommand(command);
    if (!this._disposed) this._updateToolbarState();
  }

  /** @param {string} command */
  async _executeCommand(command) {
    const editor = this.squire;
    switch (command) {
      case "bold":
        editor.hasFormat("B") ? editor.removeBold() : editor.bold();
        break;
      case "italic":
        editor.hasFormat("I") ? editor.removeItalic() : editor.italic();
        break;
      case "bullet-list":
        editor.hasFormat("UL") ? editor.removeList() : editor.makeUnorderedList();
        break;
      case "ordered-list":
        editor.hasFormat("OL") ? editor.removeList() : editor.makeOrderedList();
        break;
      case "blockquote":
        editor.hasFormat("BLOCKQUOTE") ? editor.removeQuote() : editor.increaseQuoteLevel();
        break;
      case "link":
        if (this.linkPanel?.isOpen) {
          this._cancelLinkRequest();
          editor.focus();
        } else await this._toggleLink();
        return;
      case "undo":
        editor.undo();
        break;
      case "redo":
        editor.redo();
        break;
      case "ai":
        this.#assistant?.toggle();
        return;
      default:
        return;
    }
    editor.focus();
  }

  _cancelLinkRequest() {
    this._linkRequest += 1;
    this._linkRequestController?.abort();
    this._linkRequestController = null;
    this.linkPanel?.cancel();
  }

  _ensureLinkPanel() {
    if (!this.linkPanel) this.linkPanel = new LinkPanel(this.shell, this.options.linkLabels);
  }

  /**
   * Default asynchronous link UI. The answer still goes through the same stale-request and href policy as a
   * custom `requestLink` integration.
   * @param {LinkRequestContext} context
   * @returns {Promise<LinkRequestResult | null>}
   */
  _requestLinkWithPanel(context) {
    const button = this.toolbar.querySelector('[data-command="link"]');
    if (!(button instanceof HTMLButtonElement)) return Promise.resolve(null);
    this.#assistant?.closeOverlays();
    this._closeSuggestions();
    this._ensureLinkPanel();
    return /** @type {LinkPanel} */ (this.linkPanel).request(button, {
      href: context.href,
      text: context.text,
      target: context.target,
      canRemove: context.canRemove,
    });
  }

  async _toggleLink() {
    const editor = this.squire;
    this._selectWholeMentions();
    // A live range: it follows edits around it, and its containers change if its own nodes are removed.
    const range = editor.getSelection().cloneRange();
    const { startContainer, endContainer } = range;
    const node = startContainer instanceof Element ? startContainer : startContainer.parentElement;
    const link = node?.closest("a") ?? null;
    const editsLink = Boolean(
      link && (range.collapsed || (link.contains(range.startContainer) && link.contains(range.endContainer))),
    );
    const editedLink = editsLink ? link : null;
    const href = editedLink?.getAttribute("href") ?? "";
    const target = normalizeLinkTarget(editedLink?.getAttribute("target"));
    const text = editedLink ? (editedLink.textContent ?? "") : editor.getSelectedText();

    this._linkRequestController?.abort();
    const controller = new AbortController();
    this._linkRequestController = controller;
    const request = ++this._linkRequest;
    this.linkPanel?.cancel();

    /** @type {LinkRequestAnswer} */
    let answer;
    try {
      answer = await this.options.requestLink({
        href,
        text,
        target: target || "_self",
        canRemove: Boolean(editedLink),
        signal: controller.signal,
        richText: this,
      });
    } catch (error) {
      if (!this._disposed && request === this._linkRequest && this.editable) {
        this.source.dispatchEvent(
          new CustomEvent("richtext:linkerror", { bubbles: true, detail: { error } }),
        );
      }
      return;
    } finally {
      if (this._linkRequestController === controller) this._linkRequestController = null;
    }

    /** @type {LinkRequestResult | null} */
    let next;
    try {
      next = normalizeLinkAnswer(answer);
    } catch (error) {
      if (!this._disposed && request === this._linkRequest && this.editable) {
        this.source.dispatchEvent(
          new CustomEvent("richtext:linkerror", { bubbles: true, detail: { error } }),
        );
      }
      return;
    }

    // The answer applies to the selection it was asked for, or not at all: it is dropped after dispose, a
    // newer request, a content replacement (setHTML/sync/reset), a readonly/disabled switch, or an edit
    // that removed the targeted nodes.
    if (next == null || this._disposed || request !== this._linkRequest || !this.editable) return;
    if (range.startContainer !== startContainer || range.endContainer !== endContainer) return;
    if (!this.surface.contains(startContainer) || !this.surface.contains(endContainer)) return;
    if (link && (!link.isConnected || !this.surface.contains(link))) return;

    editor.focus();
    editor.setSelection(range);
    const value = next.href;
    if (value && !isSafeHref(value)) {
      this.source.dispatchEvent(
        new CustomEvent("richtext:linkerror", {
          bubbles: true,
          detail: { href: value },
        }),
      );
      return;
    }

    if (!value) {
      // Squire's removeLink acts on the selection: from a bare caret inside a link it would do nothing.
      if (editsLink && link && range.collapsed) {
        const whole = this.source.ownerDocument.createRange();
        whole.selectNodeContents(link);
        editor.setSelection(whole);
      }
      editor.removeLink();
      return;
    }

    this._applyLinkEdit(next, range, editsLink ? link : null);
  }

  /**
   * Apply a link insertion/edit as one undoable document mutation. Direct DOM mutation is deliberate here:
   * Squire's format commands wrap each text node separately, which would put anchors inside atomic mentions
   * or split a rich link; `saveUndoState` is Squire's documented checkpoint for this kind of edit.
   * @param {LinkRequestResult} result already normalized and validated
   * @param {Range} range live selection captured with the request
   * @param {HTMLAnchorElement | null} link existing link edited as a whole
   */
  _applyLinkEdit(result, range, link) {
    const editor = this.squire;
    const doc = this.source.ownerDocument;
    editor.saveUndoState(range);

    /** @type {HTMLAnchorElement} */
    let applied;
    let collapseAfter = false;
    if (link) {
      applied = link;
      applyLinkAttributes(applied, result.href, result.target, true);
      if (result.text != null) {
        applied.textContent = result.text;
        collapseAfter = true;
      }
    } else {
      applied = doc.createElement("a");
      applyLinkAttributes(applied, result.href, result.target, false);
      if (range.collapsed) {
        applied.textContent = result.text ?? result.href;
        range.insertNode(applied);
      } else {
        const segments = inlineSelectionSegments(range, this.surface);
        /** @type {Range | null} */
        let insertionRange = null;
        /** @type {Range | null} */
        let lastRange = null;
        const touchedBlocks = new Set();
        for (const segment of segments) {
          if (segment.block) touchedBlocks.add(segment.block);
          const selectedRange = segment.range;
          const fragment = selectedRange.extractContents();
          lastRange = selectedRange;
          if (result.text != null) {
            insertionRange ??= selectedRange.cloneRange();
            continue;
          }
          unwrapFragmentLinks(fragment);
          const links = wrapFragmentInLinks(fragment, result, doc);
          selectedRange.insertNode(fragment);
          if (links.length) applied = links.at(-1) ?? applied;
        }
        if (result.text != null) {
          applied.textContent = result.text;
          (insertionRange ?? range).insertNode(applied);
        } else if (!applied.isConnected) {
          applied.textContent = result.href;
          (lastRange ?? range).insertNode(applied);
        }
        for (const block of touchedBlocks) removeEmptyEditableBlocks(block, this.surface);
      }
      collapseAfter = true;
    }

    if (collapseAfter && applied.parentNode) {
      const after = doc.createRange();
      after.setStartAfter(applied);
      after.collapse(true);
      editor.setSelection(after);
    }
  }

  _updateToolbarState() {
    /** @type {NodeListOf<HTMLButtonElement>} */
    const buttons = this.toolbar.querySelectorAll("button[data-command]");
    for (const button of buttons) {
      const command = button.dataset.command ?? "";
      const config = BUTTONS[command];
      if (config?.toggle) button.setAttribute("aria-pressed", String(this.squire.hasFormat(config.toggle)));
      if (command === "undo") button.disabled = !this._canUndo || !this.editable;
      else if (command === "redo") button.disabled = !this._canRedo || !this.editable;
      else if (command === "ai") {
        const assistantBusy = Boolean(this.#assistant?.busy);
        button.disabled = !this.editable || assistantBusy;
        button.classList.toggle("rt-loading", assistantBusy);
        if (assistantBusy) button.setAttribute("aria-busy", "true");
        else button.removeAttribute("aria-busy");
      } else button.disabled = !this.editable;
    }
    this._syncToolbarTabStops();
  }

  /** @param {string} html */
  _setEditorHTML(html) {
    // A content replacement made after a reset wins over the pending reset sync.
    clearTimeout(this._resetTimer);
    this._resetPending = false;
    this._cancelLinkRequest();
    this.#assistant?.reset();
    this._closeSuggestions();
    this._settingEditor = true;
    try {
      this.squire.modifyDocument(() => this.squire.setHTML(String(html ?? "")));
      this._syncFromEditor(false);
      this._canUndo = this._canRedo = false;
      this._updateToolbarState();
    } finally {
      this._settingEditor = false;
    }
  }

  /** @param {boolean} dispatchInput */
  _syncFromEditor(dispatchInput) {
    if (this._disposed || this._resetPending) return;
    const html = isEditorEmpty(this.surface) ? "" : this._serialize();
    const changed = this.source.value !== html;
    this.source.value = html;
    this._setSurfaceAttributes({ "data-empty": String(!html) });
    if (changed && dispatchInput) this._dispatchSource("input");
  }

  /**
   * The vocabulary has no inline styles, but anything that restyles the live editor (browser extensions,
   * test harnesses hiding the caret) writes `style` into it. That must never reach the form value.
   * Squire also creates hard-coded DIV blocks (list edits, line fixes) whatever its `blockTag`: they are
   * paragraphs in the value.
   * @returns {string}
   */
  _serialize() {
    const html = this.squire.getHTML();
    if (!html.includes("style=") && !html.includes("<div")) return html;
    const template = this.source.ownerDocument.createElement("template");
    template.innerHTML = html;
    const content = template.content;
    for (const element of content.querySelectorAll("[style]")) element.removeAttribute("style");
    for (const div of [...content.querySelectorAll("div")].reverse()) {
      const paragraph = this.source.ownerDocument.createElement("p");
      paragraph.append(...div.childNodes);
      div.replaceWith(paragraph);
    }
    return template.innerHTML;
  }

  /** @param {string} type */
  _dispatchSource(type) {
    this._dispatchingSource = true;
    try {
      this.source.dispatchEvent(new Event(type, { bubbles: true }));
    } finally {
      this._dispatchingSource = false;
    }
  }

  _copyAccessibility() {
    const source = this.source;
    // As on the native control, an authored aria-labelledby wins over <label> elements.
    const labelledBy = source.getAttribute("aria-labelledby")?.split(/\s+/).filter(Boolean) ?? [];

    if (!labelledBy.length) {
      for (const label of source.labels ?? []) {
        if (!label.id) {
          const id = `rt-label-${++uid}`;
          label.id = id;
          this._generatedLabelIds.push({ label, id });
        }
        labelledBy.push(label.id);
      }
    }

    this._setSurfaceAttributes({
      "aria-label": source.getAttribute("aria-label") || null,
      "aria-labelledby": labelledBy.length ? labelledBy.join(" ") : null,
      "aria-describedby": source.getAttribute("aria-describedby"),
      "aria-invalid": source.getAttribute("aria-invalid"),
      "aria-required": String(source.required),
      spellcheck: String(source.spellcheck),
      autocapitalize: source.getAttribute("autocapitalize"),
      "data-placeholder": source.placeholder || "",
    });
  }

  _syncEditableState() {
    const disabled = this.disabled;
    this._setSurfaceAttributes({
      contenteditable: String(this.editable),
      tabindex: disabled ? "-1" : "0",
      "aria-disabled": String(disabled),
      "aria-readonly": String(this.source.readOnly),
    });
    this.shell.toggleAttribute("data-disabled", disabled);
    this.shell.toggleAttribute("data-readonly", this.source.readOnly);
    if (!this.editable) {
      // Re-enabling the editor must not revive a link answer requested before it became non-editable.
      this._cancelLinkRequest();
      this.#assistant?.reset();
      this._closeSuggestions();
    }
    this._updateToolbarState();
  }

  /**
   * Squire observes attribute mutations on its root and reports them as document edits (input event,
   * undo state). Component state attributes are therefore written outside its observer, and only when
   * they actually change; otherwise every write would trigger an input that writes again.
   * @param {Record<string, string | null>} attributes
   */
  _setSurfaceAttributes(attributes) {
    const surface = this.surface;
    const changes = Object.entries(attributes).filter(
      ([name, value]) => surface.getAttribute(name) !== value,
    );
    if (!changes.length) return;
    const apply = () => {
      for (const [name, value] of changes) {
        if (value == null) surface.removeAttribute(name);
        else surface.setAttribute(name, value);
      }
    };
    if (this.squire) this.squire.modifyDocument(apply);
    else apply();
  }

  /** Squire ships shortcuts for tags outside the default vocabulary (underline, strike, sub/sup, code). */
  _restrictShortcuts() {
    for (const modifier of ["Ctrl-", "Meta-"]) {
      // Without a handler, Ctrl+U would fall through to the browser's native underline command.
      this.squire.setKeyHandler(`${modifier}u`, (_editor, event) => event.preventDefault());
      for (const key of ["Shift-5", "Shift-6", "Shift-7", "d"])
        this.squire.setKeyHandler(`${modifier}${key}`, null);
    }
  }

  /**
   * Squire auto-links typed and pasted URLs without going through the sanitizer, and its pattern also
   * matches `ftp://`. Restrict it to http(s)/www/bare domains and e-mail addresses (mailto:), which are all
   * inside the link policy. An unrecognised pattern (a future Squire) disables detection instead.
   */
  _restrictLinkDetection() {
    const pattern = this.squire.linkRegExp;
    const source = pattern.source;
    const urlStart = String.raw`\b(?:((?:`;
    const emailStart = String.raw`([\w\-.%+]{1,64}@`;
    if (!source.startsWith(urlStart) || !source.includes("(?:ht|f)tps?") || !source.includes(emailStart)) {
      this.squire.linkRegExp = /(?!)/;
      return;
    }

    // Consume a delimiter before the recipient so detection cannot restart inside a long local part.
    // LinkDetectionRegExp removes that delimiter from the exposed match; a lookbehind would be shorter,
    // but it prevents the editor from initializing in browsers that do not implement lookbehind.
    // Dots are valid only inside the local part: punctuation before or after it is never linked.
    const restricted = source
      .replace("(?:ht|f)tps?", "https?")
      .replace(urlStart, String.raw`(?:(\b(?:`)
      .replace(
        emailStart,
        String.raw`(?:^|[^\w\-.%+])((?=[\w\-.%+]{1,64}@)[\w%+-](?:[\w\-.%+]{0,62}[\w%+-])?@`,
      );
    this.squire.linkRegExp = new LinkDetectionRegExp(restricted, pattern.flags);
  }

  /**
   * The popover lives in the shell, outside the Squire surface: it inherits the instance's theme tokens and
   * stays in the interactive subtree of a modal `<dialog>`. As a popover it renders in the top layer, so the
   * shell's clipping does not apply.
   * @returns {HTMLDivElement}
   */
  _createSuggestionPopup() {
    const doc = this.source.ownerDocument;
    const popup = doc.createElement("div");
    popup.className = "rt-suggestions";
    popup.id = `rt-suggestions-${++uid}`;
    popup.setAttribute("role", "listbox");
    popup.setAttribute("aria-label", this.options.suggestionsLabel);
    popup.hidden = true;
    if ("showPopover" in popup) popup.setAttribute("popover", "manual");
    this.shell.append(popup);

    if (this.options.suggestions.length) {
      this._setSurfaceAttributes({
        "aria-autocomplete": "list",
        "aria-haspopup": "listbox",
        "aria-controls": popup.id,
      });
    }

    return popup;
  }

  /** @param {KeyboardEvent} event */
  _onEditorKeydown(event) {
    // keyCode 229: WebKit delivers the IME-confirming Enter after compositionend, with isComposing=false.
    if (!this.editable) {
      const copyOrSelect =
        (event.ctrlKey || event.metaKey) && !event.altKey && ["a", "c"].includes(event.key.toLowerCase());
      if (!NAVIGATION_KEYS.has(event.key) && !copyOrSelect) event.preventDefault();
      // Keep native navigation/copy, but do not let Squire handle any readonly key.
      event.stopPropagation();
      return;
    }
    if (event.isComposing || event.keyCode === 229) return;

    if (this._suggestionItems.length) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        this._setActiveSuggestion(
          (this._activeSuggestion + delta + this._suggestionItems.length) % this._suggestionItems.length,
        );
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        this._selectSuggestion(this._activeSuggestion);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        this._closeSuggestions();
        return;
      }
    }

    if ((event.key === "Backspace" || event.key === "Delete") && this._removeAdjacentMention(event.key)) {
      event.preventDefault();
      return;
    }
    if (!NAVIGATION_KEYS.has(event.key)) this._selectWholeMentions();
  }

  /**
   * Files are never inserted into the value (no images, no base64): a paste or drop that carries files and no
   * text is handed to the application, which owns attachments. A paste with text (Word/Excel also put an image
   * rendering on the clipboard) stays a text paste.
   * @param {ClipboardEvent | DragEvent} event
   * @returns {boolean} whether the event was taken
   */
  _handOverFiles(event) {
    const data = "clipboardData" in event ? event.clipboardData : event.dataTransfer;
    const files = [...(data?.files ?? [])];
    if (!data || !files.length || data.getData("text/plain").trim()) return false;
    event.preventDefault();
    // Squire listens on its root: stopping here, in the capture phase, keeps it from handling the event.
    event.stopPropagation();
    if (!this.editable) return true;
    this.source.dispatchEvent(
      new CustomEvent("richtext:files", {
        bubbles: true,
        detail: { files, source: event.type, richText: this },
      }),
    );
    return true;
  }

  /**
   * Pasting a lone URL over selected text links that text instead of replacing it. Squire only does this for
   * plain-text clipboards; copying a URL often puts HTML on the clipboard too.
   * @param {ClipboardEvent} event
   */
  _pasteLinkOverSelection(event) {
    const text = event.clipboardData?.getData("text/plain").trim() ?? "";
    const range = this.squire.getSelection();
    if (!text || range.collapsed || !range.toString().trim()) return;
    const match = this.squire.linkRegExp.exec(text);
    if (!match || match[0].length !== text.length) return;
    // The same href Squire's own link detection builds.
    const href = match[1]
      ? /^https?:/i.test(match[1])
        ? match[1]
        : `http://${match[1]}`
      : `mailto:${match[0]}`;
    if (!isSafeHref(href)) return;
    event.preventDefault();
    event.stopPropagation();
    this.squire.makeLink(href);
  }

  /** Grow a non-collapsed selection so that it never starts or ends inside a mention. */
  _selectWholeMentions() {
    const range = this.squire.getSelection();
    if (range.collapsed) return;
    const start = closestMention(range.startContainer, this.surface);
    const end = closestMention(range.endContainer, this.surface);
    if (!start && !end) return;
    const next = range.cloneRange();
    if (start) next.setStartBefore(start);
    if (end) next.setEndAfter(end);
    this.squire.setSelection(next);
  }

  /** @param {string} key @returns {boolean} */
  _removeAdjacentMention(key) {
    const range = this.squire.getSelection();
    if (!range.collapsed) return false;
    const mention = adjacentMention(range, key === "Backspace" ? -1 : 1, this.surface);
    if (!mention) return false;

    const detail = mentionFromElement(mention);
    // Saving the undo state inserts/removes bookmarks and merges text nodes: read positions afterwards.
    this.squire.saveUndoState(range.cloneRange());
    const parent = mention.parentNode;
    if (!parent) return false;
    const index = [...parent.childNodes].indexOf(mention);
    mention.remove();

    const next = this.source.ownerDocument.createRange();
    next.setStart(parent, Math.max(0, Math.min(index, parent.childNodes.length)));
    next.collapse(true);
    this.squire.setSelection(next);
    this.squire.focus();
    queueMicrotask(() => this._syncFromEditor(true));
    this.source.dispatchEvent(new CustomEvent("richtext:mentionremove", { bubbles: true, detail }));
    return true;
  }

  async _updateSuggestion() {
    const providers = this.options.suggestions;
    const reset = () => {
      this._suggestionKey = null;
      this._closeSuggestions();
    };
    if (!providers.length || this._composing || !this.editable) return reset();

    const range = this.squire.getSelection();
    if (!range.collapsed || !(range.startContainer instanceof Text)) return reset();
    // A mention label is not text the user is typing.
    if (closestMention(range.startContainer, this.surface)) return reset();

    const textBeforeCaret = range.startContainer.data.slice(0, range.startOffset);
    const match = matchSuggestionText(
      textBeforeCaret,
      providers.map((provider) => provider.trigger),
    );
    if (!match) return reset();

    const provider = providers.find((entry) => entry.trigger === match.trigger);
    if (!provider || match.query.length < (provider.minChars ?? 0)) return reset();

    // One query is handled once: Squire reports both `input` and `cursor` for a keystroke, and a query the
    // user dismissed with Escape (or that returned nothing) must not reopen on the next caret event.
    const previous = this._suggestionKey;
    if (
      previous &&
      previous.node === range.startContainer &&
      previous.start === match.start &&
      previous.query === match.query &&
      previous.provider === provider
    ) {
      return;
    }
    this._suggestionKey = { node: range.startContainer, start: match.start, query: match.query, provider };

    const replaceRange = this.source.ownerDocument.createRange();
    replaceRange.setStart(range.startContainer, match.start);
    replaceRange.setEnd(range.startContainer, range.startOffset);

    this._suggestionAbort?.abort();
    const controller = new AbortController();
    this._suggestionAbort = controller;
    const context = {
      trigger: match.trigger,
      query: match.query,
      signal: controller.signal,
      richText: this,
    };

    // Rows of the previous query stay visible while this search runs. If one is picked meanwhile, it must
    // replace the whole current query, not the shorter one it was found for.
    if (this._suggestionItems.length) {
      if (this._suggestionProvider === provider)
        this._suggestionContext = { ...context, range: replaceRange };
      else this._hideSuggestionRows();
    }

    try {
      const items = await provider.search(match.query, context);
      if (controller.signal.aborted) return;
      this._suggestionAbort = null;
      if (!Array.isArray(items) || !items.length) {
        this._closeSuggestions();
        return;
      }
      this._suggestionContext = { ...context, range: replaceRange };
      this._suggestionItems = items;
      this._suggestionProvider = provider;
      this._activeSuggestion = 0;
      this._renderSuggestions();
    } catch (error) {
      if (controller.signal.aborted) return;
      this._closeSuggestions();
      this.source.dispatchEvent(
        new CustomEvent("richtext:suggestionerror", { bubbles: true, detail: { error, provider } }),
      );
    }
  }

  _renderSuggestions() {
    const provider = this._suggestionProvider;
    const context = this._suggestionContext;
    if (!provider || !context) return;

    this.suggestionPopup.replaceChildren();
    this._suggestionItems.forEach((item, index) => {
      const option = this.source.ownerDocument.createElement("div");
      option.className = "rt-suggestion";
      option.id = `${this.suggestionPopup.id}-option-${index}`;
      option.dataset.index = String(index);
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(index === this._activeSuggestion));
      const rendered = provider.renderItem?.(item, context);
      if (rendered instanceof Node) option.append(rendered);
      else option.textContent = suggestionLabel(provider, item);
      this.suggestionPopup.append(option);
    });

    this._openSuggestions();
    this._setActiveSuggestion(this._activeSuggestion);
  }

  _openSuggestions() {
    this.suggestionPopup.hidden = false;
    if (this.suggestionPopup.hasAttribute("popover")) {
      try {
        if (!this.suggestionPopup.matches(":popover-open")) this.suggestionPopup.showPopover();
      } catch {
        // Hidden=false remains the functional fallback.
      }
    }
    this._positionSuggestion();
    this._stopSuggestionAutoUpdate?.();
    this._stopSuggestionAutoUpdate = autoUpdate(null, this.suggestionPopup, () => this._positionSuggestion());
  }

  _positionSuggestion() {
    if (!this._suggestionItems.length) return;
    const rect = this.squire.getCursorPosition();
    repositionAt(rect.left, rect.bottom, this.suggestionPopup, {
      placement: "bottom-start",
      distance: 4,
    });
  }

  /** @param {number} index */
  _setActiveSuggestion(index) {
    if (!this._suggestionItems.length) return;
    this._activeSuggestion = Math.max(0, Math.min(index, this._suggestionItems.length - 1));
    /** @type {NodeListOf<HTMLElement>} */
    const options = this.suggestionPopup.querySelectorAll("[role=option]");
    for (const option of options) {
      const selected = Number(option.dataset.index) === this._activeSuggestion;
      option.setAttribute("aria-selected", String(selected));
      if (selected) {
        this._setSurfaceAttributes({ "aria-activedescendant": option.id });
        option.scrollIntoView({ block: "nearest" });
      }
    }
  }

  /** @param {number} index */
  _selectSuggestion(index) {
    const provider = this._suggestionProvider;
    const context = this._suggestionContext;
    const item = this._suggestionItems[index];
    if (!provider || !context || item === undefined || !this.editable) return;

    /** @type {SuggestionInsert} */
    let insertion;
    try {
      if (provider.insert) insertion = provider.insert(item, context);
      else if (provider.kind === "mention") {
        const label = suggestionLabel(provider, item);
        insertion = {
          type: "mention",
          id: provider.getId?.(item) ?? String(item?.id ?? ""),
          label: label.startsWith(provider.trigger) ? label : `${provider.trigger}${label}`,
          mentionType: provider.mentionType ?? "mention",
        };
      } else {
        insertion = { type: "text", text: suggestionLabel(provider, item) };
      }

      if (
        insertion.type === "mention" &&
        (!String(insertion.id ?? "").trim() || !String(insertion.label ?? "").trim())
      ) {
        throw new TypeError("A mention requires non-empty id and label values.");
      }
    } catch (error) {
      this.source.dispatchEvent(
        new CustomEvent("richtext:suggestionerror", { bubbles: true, detail: { error, provider } }),
      );
      return;
    }

    // Close first: the insertion below changes the caret, which would otherwise start a new search.
    this._closeSuggestions();
    this.squire.setSelection(context.range);
    if (insertion.type === "mention") {
      this._insertMention(
        { id: insertion.id, label: insertion.label, type: insertion.mentionType ?? "mention" },
        context.range,
      );
      this.source.dispatchEvent(
        new CustomEvent("richtext:mentionselect", {
          bubbles: true,
          detail: { item, provider, mention: insertion },
        }),
      );
    } else if (insertion.type === "html") {
      this.squire.insertHTML(insertion.html);
    } else {
      this.squire.insertPlainText(insertion.text, false);
    }

    this.squire.focus();
  }

  /** @param {{ id: string, label: string, type?: string }} mention @param {Range} range */
  _insertMention(mention, range) {
    const id = String(mention.id ?? "").trim();
    const label = String(mention.label ?? "").trim();
    const type = String(mention.type ?? "mention").trim() || "mention";
    if (!id || !label) throw new TypeError("A mention requires non-empty id and label values.");

    const span = this.source.ownerDocument.createElement("span");
    span.setAttribute("data-rt-mention", type);
    span.setAttribute("data-id", id);
    span.setAttribute("contenteditable", "false");
    span.textContent = label;

    // Squire trims a trailing ASCII space from inserted HTML; without a separator at the end of a block the
    // caret would land inside the mention label. A no-break space survives, as Squire does for typed spaces.
    this.squire.setSelection(range);
    this.squire.insertHTML(`${span.outerHTML} `);
  }

  _closeSuggestions() {
    this._suggestionAbort?.abort();
    this._suggestionAbort = null;
    this._hideSuggestionRows();
  }

  _hideSuggestionRows() {
    this._suggestionItems = [];
    this._suggestionProvider = null;
    this._suggestionContext = null;
    this._stopSuggestionAutoUpdate?.();
    this._stopSuggestionAutoUpdate = null;
    if (this.options.suggestions.length) {
      this._setSurfaceAttributes({ "aria-activedescendant": null });
    }

    if (this.suggestionPopup?.hasAttribute("popover")) {
      try {
        if (this.suggestionPopup.matches(":popover-open")) this.suggestionPopup.hidePopover();
      } catch {
        // hidden below is the fallback.
      }
    }
    if (this.suggestionPopup) {
      this.suggestionPopup.hidden = true;
      this.suggestionPopup.replaceChildren();
    }
  }
}

/** @param {LinkRequestContext} context */
function defaultLinkRequest(context) {
  return context.richText._requestLinkWithPanel(context);
}

/**
 * Normalize legacy string answers and structured results to one internal shape.
 * @param {LinkRequestAnswer} answer
 * @returns {LinkRequestResult | null}
 */
function normalizeLinkAnswer(answer) {
  if (answer == null) return null;
  if (typeof answer === "string") return { href: answer.trim() };
  if (typeof answer !== "object") throw new TypeError("A link answer must be a string, an object or null.");
  if (typeof answer.href !== "string") throw new TypeError("A link result requires a string href.");

  /** @type {LinkRequestResult} */
  const result = { href: answer.href.trim() };
  if (answer.text != null) {
    if (typeof answer.text !== "string") throw new TypeError("A link result text must be a string.");
    // Empty or invisible display text is treated as absent so link creation can fall back to the URL.
    if (answer.text.trim()) result.text = answer.text;
  }
  if (answer.target != null) {
    if (answer.target !== "_self" && answer.target !== "_blank") {
      throw new TypeError('A link result target must be "_self" or "_blank".');
    }
    result.target = answer.target;
  }
  return result;
}

/**
 * @param {HTMLAnchorElement} link
 * @param {string} href
 * @param {"_self" | "_blank" | undefined} target
 * @param {boolean} preserveTarget
 */
function applyLinkAttributes(link, href, target, preserveTarget) {
  link.setAttribute("href", href);
  const current = normalizeLinkTarget(link.getAttribute("target"));
  const next = target === undefined ? (preserveTarget ? current : "") : normalizeLinkTarget(target);
  if (next) link.setAttribute("target", next);
  else link.removeAttribute("target");
  const rel = normalizeLinkRel(link.getAttribute("rel"), next);
  if (rel) link.setAttribute("rel", rel);
  else link.removeAttribute("rel");
}

/** @param {DocumentFragment} fragment */
function unwrapFragmentLinks(fragment) {
  for (const link of [...fragment.querySelectorAll("a")]) link.replaceWith(...link.childNodes);
}

const LINK_STRUCTURES = /^(?:P|LI|BLOCKQUOTE|UL|OL|DIV)$/;
const LINK_BLOCKS = /^(?:P|LI|BLOCKQUOTE|DIV)$/;

/**
 * Split the live content into inline runs at block boundaries. A list item with a nested list can therefore
 * contribute its own direct text without swallowing the nested items.
 * @param {Range} selection
 * @param {HTMLElement} root
 * @returns {{ range: Range, block: Element | null }[]}
 */
function inlineSelectionSegments(selection, root) {
  const doc = root.ownerDocument;
  /** @type {{ range: Range, block: Element | null }[]} */
  const segments = [];

  /**
   * @param {Node} container
   * @param {Element | null} block
   */
  const collect = (container, block) => {
    /** @type {Node[]} */
    let run = [];
    const flush = () => {
      if (!run.length) return;
      const range = doc.createRange();
      range.setStartBefore(run[0]);
      range.setEndAfter(run[run.length - 1]);
      const intersected = intersectInlineRange(selection, range);
      if (intersected) segments.push({ range: intersected, block });
      run = [];
    };

    for (const child of container.childNodes) {
      if (child instanceof Element && LINK_STRUCTURES.test(child.nodeName)) {
        flush();
        collect(child, LINK_BLOCKS.test(child.nodeName) ? child : block);
      } else {
        run.push(child);
      }
    }
    flush();
  };

  collect(root, null);
  return segments;
}

/**
 * @param {Range} selection
 * @param {Range} segment
 * @returns {Range | null}
 */
function intersectInlineRange(selection, segment) {
  if (selection.comparePoint(segment.startContainer, segment.startOffset) === 1) return null;
  if (selection.comparePoint(segment.endContainer, segment.endOffset) === -1) return null;
  const range = segment.cloneRange();
  if (selection.comparePoint(segment.startContainer, segment.startOffset) === -1) {
    range.setStart(selection.startContainer, selection.startOffset);
  }
  if (selection.comparePoint(segment.endContainer, segment.endOffset) === 1) {
    range.setEnd(selection.endContainer, selection.endOffset);
  }
  return range.collapsed ? null : range;
}

/**
 * Range extraction leaves cloned block shells behind when a selection covered all their content.
 * @param {Element} block
 * @param {HTMLElement} root
 */
function removeEmptyEditableBlocks(block, root) {
  let current = block;
  while (current !== root && root.contains(current)) {
    const empty =
      !(current.textContent ?? "").replace(/[\s\u200B]+/g, "") &&
      !current.querySelector("br, [data-rt-mention]");
    if (!empty) return;
    const parent = current.parentElement;
    current.remove();
    current = parent?.closest("p, li, blockquote, ul, ol") ?? root;
  }
}

/**
 * Links are inline: wrap each block's selected inline content separately instead of inserting blocks inside
 * one anchor. Loose inline runs still share one anchor.
 * @param {DocumentFragment} fragment
 * @param {LinkRequestResult} result
 * @param {Document} doc
 * @returns {HTMLAnchorElement[]}
 */
function wrapFragmentInLinks(fragment, result, doc) {
  /** @type {HTMLAnchorElement[]} */
  const links = [];

  /** @param {Node} parent */
  const wrapLevel = (parent) => {
    /** @type {Node[]} */
    let run = [];
    const flush = () => {
      if (!run.length) return;
      const meaningful = run.some((node) => node.nodeType === 1 || node.textContent?.trim());
      if (meaningful) {
        const link = doc.createElement("a");
        applyLinkAttributes(link, result.href, result.target, false);
        parent.insertBefore(link, run[0]);
        link.append(...run);
        links.push(link);
      }
      run = [];
    };

    for (const child of [...parent.childNodes]) {
      if (child instanceof Element && LINK_STRUCTURES.test(child.nodeName)) {
        flush();
        wrapLevel(child);
      } else {
        run.push(child);
      }
    }
    flush();
  };

  wrapLevel(fragment);
  return links;
}

/** @param {SuggestionProvider} provider @param {any} item @returns {string} */
function suggestionLabel(provider, item) {
  return String(provider.getLabel?.(item) ?? item?.label ?? item?.name ?? item ?? "");
}

/** @param {Node} node @param {HTMLElement} root @returns {HTMLElement | null} */
function closestMention(node, root) {
  const element = node instanceof Element ? node : node.parentElement;
  const mention = element?.closest("[data-rt-mention]");
  return mention instanceof HTMLElement && mention !== root && root.contains(mention) ? mention : null;
}

/**
 * The node next to `node` in `direction`, climbing out of inline wrappers but never out of a block.
 * @param {Node} node @param {-1 | 1} direction @param {HTMLElement} root @returns {Node | null}
 */
function stepOut(node, direction, root) {
  /** @type {Node | null} */
  let current = node;
  while (current && current !== root) {
    const sibling = direction < 0 ? current.previousSibling : current.nextSibling;
    if (sibling) return sibling;
    current = current.parentNode;
    if (current instanceof Element && BLOCK_BOUNDARY.test(current.nodeName)) return null;
  }
  return null;
}

/**
 * The mention that Backspace (-1) or Delete (1) at a collapsed caret would reach first, if any.
 * Empty/zero-width text and inline wrappers (b, i, a…) between the caret and the mention are skipped;
 * visible text, line breaks and block boundaries are not.
 * @param {Range} range @param {-1 | 1} direction @param {HTMLElement} root @returns {HTMLElement | null}
 */
function adjacentMention(range, direction, root) {
  const container = range.startContainer;
  const offset = range.startOffset;
  const inside = closestMention(container, root);
  if (inside) return inside;

  /** @type {Node | null} */
  let node;
  if (container instanceof Text) {
    const rest = direction < 0 ? container.data.slice(0, offset) : container.data.slice(offset);
    if (!INVISIBLE_TEXT.test(rest)) return null;
    node = stepOut(container, direction, root);
  } else {
    node = container.childNodes[direction < 0 ? offset - 1 : offset] ?? stepOut(container, direction, root);
  }

  while (node) {
    if (node instanceof Text) {
      if (!INVISIBLE_TEXT.test(node.data)) return null;
      node = stepOut(node, direction, root);
    } else if (node instanceof HTMLElement) {
      if (node.hasAttribute("data-rt-mention")) return node;
      if (BLOCK_BOUNDARY.test(node.nodeName)) return null;
      node = (direction < 0 ? node.lastChild : node.firstChild) ?? stepOut(node, direction, root);
    } else {
      node = stepOut(node, direction, root);
    }
  }
  return null;
}

/** @param {HTMLTextAreaElement} source @returns {Element | null} */
function firstInvalidControl(source) {
  const controls = source.form ? [...source.form.elements] : [source];
  return (
    controls.find((control) => {
      const field = /** @type {HTMLTextAreaElement} */ (control);
      return field.willValidate === true && !field.validity.valid;
    }) ?? null
  );
}
