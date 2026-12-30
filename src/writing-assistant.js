import { AnchoredPanel } from "./panel.js";

let uid = 0;

const SYSTEM_PROMPT = `You transform HTML fragments from a small rich text editor.
Return only the transformed HTML fragment: no explanation, markdown, code fence or wrapper document.
Preserve the existing tags, block structure, links and attributes as much as the instruction allows.
Never remove or alter spans with data-rt-mention or their data-id attributes.
For proofreading, edit text nodes only.`;

const INSTRUCTIONS = {
  proofread: "Correct spelling, grammar and punctuation without rewriting the text unnecessarily.",
  rewrite: "Rewrite the text clearly while preserving its meaning and approximate length.",
  shorten: "Shorten the text while preserving its essential meaning.",
  expand: "Expand the text with relevant detail while preserving its meaning and tone.",
};

/**
 * Visible and accessible writing-assistant labels.
 * @typedef {Object} WritingAssistantLabels
 * @property {string} menuLabel Accessible name of the action menu.
 * @property {string} proofread
 * @property {string} rewrite
 * @property {string} shorten
 * @property {string} expand
 * @property {string} customInstruction Action opening the custom-instruction panel.
 * @property {string} instructionTitle Custom-instruction panel title and input accessible name.
 * @property {string} instructionPlaceholder
 * @property {string} instructionCancel
 * @property {string} instructionGenerate
 * @property {string} previewLabel Accessible name of the suggestion panel.
 * @property {string} previewApply
 * @property {string} previewDismiss
 * @property {string} previewMeta Preview metadata template; `{action}` is replaced by the localized action name.
 * @property {string} activationTitle Activation panel title.
 * @property {string} activationDescription Explanation shown before enabling a downloadable model.
 * @property {string} activationEnable Action starting model activation.
 * @property {string} activationClose Action closing the activation panel while download continues.
 * @property {string} activationProgress Download progress template; `{percent}` is replaced by a whole number.
 */

/** @type {WritingAssistantLabels} */
const DEFAULT_LABELS = Object.freeze({
  menuLabel: "Writing assistant actions",
  proofread: "Proofread",
  rewrite: "Rewrite",
  shorten: "Shorten",
  expand: "Expand",
  customInstruction: "Custom instruction…",
  instructionTitle: "Custom instruction",
  instructionPlaceholder: "Make this message more concise.",
  instructionCancel: "Cancel",
  instructionGenerate: "Generate",
  previewLabel: "Writing assistant suggestion",
  previewApply: "Apply correction",
  previewDismiss: "Dismiss",
  previewMeta: "{action}",
  activationTitle: "Writing assistant",
  activationDescription:
    "Your browser supports local AI. A one-time model download is required to enable writing assistance.",
  activationEnable: "Enable AI",
  activationClose: "Close",
  activationProgress: "Downloading the language model… {percent}%",
});

/**
 * Ignore non-string overrides rather than letting `undefined` erase a default at runtime.
 * @param {Partial<WritingAssistantLabels>} overrides
 * @returns {WritingAssistantLabels}
 */
function mergeLabels(overrides) {
  const labels = { ...DEFAULT_LABELS };
  for (const key of /** @type {(keyof WritingAssistantLabels)[]} */ (Object.keys(DEFAULT_LABELS))) {
    const value = overrides[key];
    if (typeof value === "string") labels[key] = value;
  }
  return labels;
}

/** @returns {any | null} */
function languageModel() {
  return /** @type {any} */ (globalThis).LanguageModel ?? null;
}

/**
 * @param {string} language
 * @returns {Promise<"unavailable" | "downloadable" | "downloading" | "available">}
 */
async function nativeWritingAssistantAvailability(language) {
  const model = languageModel();
  if (!model) return "unavailable";
  try {
    const availability = await model.availability({
      expectedInputs: [{ type: "text", languages: [language] }],
      expectedOutputs: [{ type: "text", languages: [language] }],
    });
    if (["unavailable", "downloadable", "downloading", "available"].includes(availability)) {
      return availability;
    }
  } catch {
    // Optional browser AI can fail because of user, platform or language policy.
  }
  return "unavailable";
}

/**
 * Best-effort detection of the Grammit extension toolbar. This only avoids duplicate assistants; it is never
 * used to drive the extension's private DOM.
 * @param {Document | HTMLElement} root
 * @returns {boolean}
 */
function hasGrammit(root) {
  return Boolean(
    root.querySelector(
      '.editor-badge-toolbar img[src^="chrome-extension://pkfmoknmnkbidlniedaloiijibdpjjmm/"]',
    ),
  );
}

/**
 * Mention identity (`type + id`) is structural and must survive every transformation.
 * @param {string} beforeHtml
 * @param {string} afterHtml
 * @param {Document} doc
 * @returns {boolean}
 */
function mentionsPreserved(beforeHtml, afterHtml, doc) {
  /** @param {string} html */
  const identity = (html) => {
    const template = doc.createElement("template");
    template.innerHTML = html;
    return [...template.content.querySelectorAll("[data-rt-mention]")].map(
      (mention) =>
        `${mention.getAttribute("data-rt-mention")}\0${mention.getAttribute("data-id") ?? ""}\0${mention.textContent?.trim() ?? ""}`,
    );
  };
  const before = identity(beforeHtml);
  const after = identity(afterHtml);
  return before.length === after.length && before.every((value, index) => value === after[index]);
}

/**
 * The vocabulary is text-first: a correction without meaningful text is not a valid transformation of a non-empty draft.
 * @param {string} html
 * @param {Document} doc
 * @returns {boolean}
 */
function hasAssistantContent(html, doc) {
  const template = doc.createElement("template");
  template.innerHTML = html;
  return Boolean(template.content.textContent?.trim());
}

/**
 * The model is instructed to return a fragment only. Reject conversational output rather than inserting it.
 * @param {string} output
 * @returns {string}
 */
export function extractAssistantHtml(output) {
  let value = String(output ?? "").trim();
  const fence = value.match(/^```(?:html)?\s*\n([\s\S]*?)\n```$/i);
  if (fence) value = fence[1].trim();
  if (!value.startsWith("<") || !value.endsWith(">")) {
    throw new Error("The writing assistant did not return an HTML fragment.");
  }
  const doc = globalThis.document;
  if (doc) {
    const template = doc.createElement("template");
    template.innerHTML = value;
    if (!template.content.firstElementChild)
      throw new Error("The writing assistant did not return an HTML fragment.");
    let hasBlock = false;
    let hasLooseText = false;
    for (const node of template.content.childNodes) {
      if (node.nodeType === Node.COMMENT_NODE) {
        throw new Error("The writing assistant returned text outside the HTML fragment.");
      }
      if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) hasLooseText = true;
      if (
        node.nodeType === Node.ELEMENT_NODE &&
        /^(?:p|div|ul|ol|li|blockquote|section|article|h[1-6]|pre|table)$/i.test(
          /** @type {Element} */ (node).localName,
        )
      ) {
        hasBlock = true;
      }
    }
    if (hasBlock && hasLooseText) {
      throw new Error("The writing assistant returned text outside the HTML fragment.");
    }
  }
  return value;
}

class NativeWritingAssistant {
  /** @param {string} language */
  constructor(language) {
    this.language = language;
    /** @type {Set<Promise<any>>} */
    this._sessionPromises = new Set();
    /** @type {Set<any>} */
    this._sessions = new Set();
    /** @type {Promise<any> | null} */
    this._activationPromise = null;
  }

  /**
   * Perform browser/model activation once, independently of any later text-correction request.
   * @param {(percent: number) => void} onProgress
   * @param {AbortSignal} signal
   * @returns {Promise<void>}
   */
  async activate(onProgress, signal) {
    if (this._activationPromise) {
      await this._activationPromise;
      return;
    }
    const model = languageModel();
    if (!model) throw new Error("The native language model is unavailable.");
    const promise = model.create({
      expectedInputs: [{ type: "text", languages: [this.language] }],
      expectedOutputs: [{ type: "text", languages: [this.language] }],
      initialPrompts: [{ role: "system", content: SYSTEM_PROMPT }],
      signal,
      /** @param {any} monitor */
      monitor(monitor) {
        monitor.addEventListener("downloadprogress", (/** @type {any} */ event) => {
          const loaded = Number(event.loaded);
          const total = Number(event.total);
          if (!Number.isFinite(loaded)) return;
          const ratio = Number.isFinite(total) && total > 0 ? loaded / total : loaded;
          const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
          onProgress(percent);
        });
      },
    });
    this._activationPromise = promise;
    this._sessionPromises.add(promise);
    try {
      const session = await promise;
      session.destroy?.();
    } finally {
      this._sessionPromises.delete(promise);
      if (this._activationPromise === promise) this._activationPromise = null;
    }
  }

  /** @returns {Promise<any>} */
  async _session() {
    const model = languageModel();
    if (!model) throw new Error("The native language model is unavailable.");
    const promise = model.create({
      expectedInputs: [{ type: "text", languages: [this.language] }],
      expectedOutputs: [{ type: "text", languages: [this.language] }],
      initialPrompts: [{ role: "system", content: SYSTEM_PROMPT }],
    });
    this._sessionPromises.add(promise);
    try {
      const session = await promise;
      this._sessions.add(session);
      return session;
    } finally {
      this._sessionPromises.delete(promise);
    }
  }

  /**
   * @param {string} html
   * @param {string} action
   * @param {string} [customInstruction]
   * @param {AbortSignal} [signal]
   * @returns {Promise<string>}
   */
  async transform(html, action, customInstruction, signal) {
    const instruction =
      action === "custom"
        ? String(customInstruction ?? "").trim()
        : INSTRUCTIONS[/** @type {keyof typeof INSTRUCTIONS} */ (action)];
    if (!instruction) throw new Error("The writing assistant instruction is empty.");
    const session = await this._session();
    try {
      const output = await session.prompt(`Instruction: ${instruction}\n\nHTML fragment:\n${html}`, {
        signal,
      });
      return extractAssistantHtml(output);
    } finally {
      this._sessions.delete(session);
      session.destroy?.();
    }
  }

  destroy() {
    for (const promise of this._sessionPromises) {
      promise.then((session) => session.destroy?.()).catch(() => {});
    }
    for (const session of this._sessions) session.destroy?.();
    this._sessionPromises.clear();
    this._sessions.clear();
  }
}

/** Internal form panel for a custom writing instruction. */
class WritingInstructionPanel {
  /**
   * @param {HTMLElement} parent
   * @param {WritingAssistantLabels} labels
   */
  constructor(parent, labels) {
    const doc = parent.ownerDocument;
    this.panel = new AnchoredPanel({
      document: doc,
      parent,
      className: "rt-panel rt-instruction-panel",
      label: labels.instructionTitle,
      onClose: (reason) => {
        if (reason !== "submit") this._settle(null);
      },
    });

    const title = doc.createElement("div");
    title.className = "rt-panel-title";
    title.textContent = labels.instructionTitle;
    this.form = doc.createElement("div");
    this.form.className = "rt-panel-form";
    this.input = doc.createElement("textarea");
    this.input.className = "rt-panel-input rt-panel-textarea";
    this.input.rows = 4;
    this.input.placeholder = labels.instructionPlaceholder;
    this.input.dataset.panelInitialFocus = "";
    this.input.setAttribute("aria-label", labels.instructionTitle);

    const actions = doc.createElement("div");
    actions.className = "rt-panel-actions";
    const cancel = doc.createElement("button");
    cancel.type = "button";
    cancel.textContent = labels.instructionCancel;
    const generate = doc.createElement("button");
    generate.type = "button";
    generate.className = "rt-panel-primary";
    generate.textContent = labels.instructionGenerate;
    actions.append(cancel, generate);
    this.form.append(this.input, actions);
    this.panel.element.append(title, this.form);

    /** @type {((value: string | null) => void) | null} */
    this._resolve = null;
    const submit = () => {
      const value = this.input.value.trim();
      if (!value) return;
      this.panel.close("submit", true);
      this._settle(value);
    };
    generate.addEventListener("click", submit);
    this.input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      submit();
    });
    cancel.addEventListener("click", () => this.panel.close("cancel", true));
  }

  /**
   * @param {HTMLElement} anchor
   * @returns {Promise<string | null>}
   */
  request(anchor) {
    this.panel.close("reopen", false);
    this._settle(null);
    const answer = new Promise((resolve) => {
      this._resolve = resolve;
    });
    this.panel.open(anchor);
    this.input.select();
    return answer;
  }

  cancel() {
    this.panel.close("cancel", false);
    this._settle(null);
  }

  destroy() {
    this._settle(null);
    this.panel.destroy();
  }

  /** @param {string | null} value */
  _settle(value) {
    const resolve = this._resolve;
    this._resolve = null;
    resolve?.(value);
  }
}

/** Internal activation/download panel for browser-native writing assistance. */
class WritingActivationPanel {
  /**
   * @param {HTMLElement} parent
   * @param {WritingAssistantLabels} labels
   * @param {{ onEnable: () => void, onClose?: (reason: string) => void }} callbacks
   */
  constructor(parent, labels, { onEnable, onClose }) {
    const doc = parent.ownerDocument;
    this.labels = labels;
    this.panel = new AnchoredPanel({
      document: doc,
      parent,
      className: "rt-panel rt-activation-panel",
      label: labels.activationTitle,
      onClose,
    });

    const title = doc.createElement("div");
    title.className = "rt-panel-title";
    title.textContent = labels.activationTitle;
    const description = doc.createElement("p");
    description.className = "rt-activation-description";
    description.textContent = labels.activationDescription;

    this.progressWrap = doc.createElement("div");
    this.progressWrap.className = "rt-activation-progress";
    this.progressWrap.hidden = true;
    this.progress = doc.createElement("progress");
    this.progress.max = 100;
    this.progress.setAttribute("aria-label", labels.activationTitle);
    this.status = doc.createElement("div");
    this.status.className = "rt-activation-status";
    this.status.setAttribute("aria-live", "polite");
    this.progressWrap.append(this.progress, this.status);

    const actions = doc.createElement("div");
    actions.className = "rt-panel-actions";
    const dismiss = doc.createElement("button");
    dismiss.type = "button";
    dismiss.textContent = labels.instructionCancel;
    this.dismiss = dismiss;
    this.enable = doc.createElement("button");
    this.enable.type = "button";
    this.enable.className = "rt-panel-primary";
    this.enable.textContent = labels.activationEnable;
    this.enable.dataset.panelInitialFocus = "";
    actions.append(dismiss, this.enable);
    this.panel.element.append(title, description, this.progressWrap, actions);

    dismiss.addEventListener("click", () => {
      this.panel.close("dismiss", false);
    });
    this.enable.addEventListener("click", onEnable);
  }

  /**
   * @param {HTMLElement} anchor
   * @param {boolean} downloading
   * @param {number | null} percent
   */
  open(anchor, downloading, percent) {
    this.setState(downloading, percent);
    this.panel.open(anchor);
  }

  /**
   * @param {boolean} downloading
   * @param {number | null} percent
   */
  setState(downloading, percent) {
    const enableHadFocus = this.panel.element.ownerDocument.activeElement === this.enable;
    this.enable.hidden = downloading;
    this.dismiss.textContent = downloading ? this.labels.activationClose : this.labels.instructionCancel;
    if (downloading) {
      this.enable.removeAttribute("data-panel-initial-focus");
      this.dismiss.dataset.panelInitialFocus = "";
    } else {
      this.dismiss.removeAttribute("data-panel-initial-focus");
      this.enable.dataset.panelInitialFocus = "";
    }
    if (enableHadFocus) this.dismiss.focus();
    this.progressWrap.hidden = !downloading;
    if (!downloading) return;
    if (percent == null) {
      this.progress.removeAttribute("value");
      this.status.textContent = "";
      return;
    }
    this.progress.value = percent;
    this.status.textContent = this.labels.activationProgress.replaceAll("{percent}", String(percent));
  }

  close() {
    this.panel.close("programmatic", false);
  }

  destroy() {
    this.panel.destroy();
  }
}

/**
 * Integration surface supplied by the editor. The controller owns assistant state and UI; these hooks are the
 * only editing operations it may perform.
 * @typedef {Object} WritingAssistantHost
 * @property {HTMLElement} shell
 * @property {HTMLElement} toolbar
 * @property {HTMLElement} surface
 * @property {HTMLTextAreaElement} source
 * @property {() => boolean} editable
 * @property {() => string} getHTML
 * @property {(html: string) => string} sanitizeHTML
 * @property {(html: string) => void} replaceHTML
 * @property {() => void} focusEditor
 * @property {() => void} closeTransientUI
 * @property {(action: string, error: unknown) => void} reportError
 * @property {() => void} rebuildToolbar
 * @property {() => void} updateToolbar
 */

/** Self-contained controller for the optional browser-native writing assistant. */
export class WritingAssistant {
  /** @type {WritingAssistantHost} */
  #host;
  /** @type {"auto" | "native"} */
  #mode;
  /** @type {WritingAssistantLabels} */
  #labels;
  /** @type {"pending" | "unavailable" | "downloadable" | "downloading" | "available"} */
  #availability = "pending";
  #external = false;
  #contextFocusChecked = false;
  /** @type {NativeWritingAssistant | null} */
  #model = null;
  /** @type {AbortController | null} */
  #abort = null;
  #request = 0;
  #busy = false;
  /** @type {{ action: string, html: string, sourceHtml: string } | null} */
  #pending = null;
  /** @type {AnchoredPanel | null} */
  #menuPanel = null;
  /** @type {HTMLDivElement | null} */
  #menu = null;
  /** @type {HTMLButtonElement | null} */
  #menuAnchor = null;
  /** @type {AnchoredPanel | null} */
  #previewPanel = null;
  /** @type {HTMLDivElement | null} */
  #preview = null;
  /** @type {WritingInstructionPanel | null} */
  #instructionPanel = null;
  /** @type {WritingActivationPanel | null} */
  #activationPanel = null;
  /** @type {HTMLButtonElement | null} */
  #activationAnchor = null;
  /** @type {AbortController | null} */
  #activationAbort = null;
  #activating = false;
  /** @type {number | null} */
  #activationProgress = null;
  #controller = new AbortController();
  #disposed = false;

  /**
   * @param {WritingAssistantHost} host
   * @param {"auto" | "native"} mode
   * @param {Partial<WritingAssistantLabels>} [labels]
   */
  constructor(host, mode, labels = {}) {
    this.#host = host;
    this.#mode = mode;
    this.#labels = mergeLabels(labels);
    const signal = this.#controller.signal;
    host.shell.addEventListener("focusin", () => this.#onFocusIn(), { signal });
    host.shell.addEventListener(
      "focusout",
      () => {
        queueMicrotask(() => {
          if (this.#disposed) return;
          const active = this.#doc().activeElement;
          if (active && this.#host.shell.contains(active)) return;
          this.#closeMenu();
        });
      },
      { signal },
    );
    host.shell.addEventListener(
      "click",
      (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const button = target?.closest("button[data-command]");
        if (
          button instanceof HTMLButtonElement &&
          this.#host.toolbar.contains(button) &&
          button.dataset.command !== "ai"
        ) {
          this.#closeMenu();
        }
      },
      { capture: true, signal },
    );
    this.#refreshContext();
    void this.#setup();
  }

  /** @returns {boolean} */
  get visible() {
    return (
      ["downloadable", "downloading", "available"].includes(this.#availability) &&
      (this.#mode === "native" || !this.#external)
    );
  }

  /** @returns {"menu" | "dialog"} */
  get popupType() {
    return this.#availability === "available" ? "menu" : "dialog";
  }

  /** @returns {boolean} */
  get busy() {
    return this.#busy;
  }

  toggle() {
    if (this.#availability !== "available") {
      if (this.#activationPanel?.panel.isOpen) this.#closeActivation();
      else this.#openActivation();
      return;
    }
    if (this.#menuPanel?.isOpen) this.#closeMenu();
    else this.#openMenu();
  }

  /** Cancel stale model work after an edit without closing input UI the user may still be using. */
  invalidate() {
    this.#cancelRequest();
    this.#closePreview();
  }

  /** Cancel model work and close transient UI after content replacement or a readonly/disabled transition. */
  reset() {
    this.#cancelRequest();
    this.closeOverlays();
  }

  /** Close menus and panels without cancelling in-flight model activation or answers. */
  closeOverlays() {
    this.#closeInstruction();
    this.#closeActivation();
    this.#closeMenu();
    this.#closePreview();
  }

  /** @param {HTMLButtonElement | null} anchor */
  reanchor(anchor) {
    if (this.#activationPanel?.panel.isOpen) {
      if (anchor) {
        if (this.#activationAnchor !== anchor) this.#activationAnchor?.setAttribute("aria-expanded", "false");
        this.#activationAnchor = anchor;
        anchor.setAttribute("aria-controls", this.#activationPanel.panel.element.id);
        anchor.setAttribute("aria-expanded", "true");
        this.#activationPanel.panel.reanchor(anchor);
      } else {
        this.#activationPanel.panel.close("rebuild", false);
      }
    }
    if (this.#instructionPanel?.panel.isOpen) {
      if (anchor) this.#instructionPanel.panel.reanchor(anchor);
      else this.#instructionPanel.panel.close("rebuild", false);
    }
    if (this.#previewPanel?.isOpen) {
      if (anchor) this.#previewPanel.reanchor(anchor);
      else this.#previewPanel.close("rebuild", false);
    }
    if (!this.#menuPanel?.isOpen || !this.#menu) return;
    if (!anchor) {
      this.#closeMenu();
      return;
    }
    if (this.#menuAnchor !== anchor) this.#menuAnchor?.setAttribute("aria-expanded", "false");
    this.#menuAnchor = anchor;
    anchor.setAttribute("aria-controls", this.#menu.id);
    anchor.setAttribute("aria-expanded", "true");
    this.#menuPanel.reanchor(anchor);
  }

  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelRequest();
    this.#activationAbort?.abort();
    this.closeOverlays();
    this.#instructionPanel?.destroy();
    this.#activationPanel?.destroy();
    this.#previewPanel?.destroy();
    this.#menuPanel?.destroy();
    this.#controller.abort();
    this.#model?.destroy();
  }

  /** @returns {Document} */
  #doc() {
    return this.#host.shell.ownerDocument;
  }

  /** @returns {HTMLButtonElement | null} */
  #anchor() {
    const button = this.#host.toolbar.querySelector('[data-command="ai"]');
    return button instanceof HTMLButtonElement ? button : null;
  }

  #onFocusIn() {
    if (this.#contextFocusChecked) return;
    this.#contextFocusChecked = true;
    this.#refreshContext();
  }

  async #setup() {
    try {
      const language = this.#language();
      const availability = await nativeWritingAssistantAvailability(language);
      if (this.#disposed) return;
      this.#availability = availability;
      if (availability === "unavailable") return;
      this.#model = new NativeWritingAssistant(language);
      this.#refreshContext();
      if (this.visible) this.#host.rebuildToolbar();
    } catch {
      if (!this.#disposed) this.#availability = "unavailable";
    }
  }

  /** @returns {string} */
  #language() {
    const source = this.#host.source;
    const doc = source.ownerDocument;
    const value = source.closest("[lang]")?.getAttribute("lang") || doc.documentElement.lang || "en";
    return value.split("-")[0].toLowerCase() || "en";
  }

  #refreshContext() {
    if (this.#mode !== "auto" || this.#external || !hasGrammit(this.#doc())) return;
    this.#external = true;
    this.reset();
    this.#host.rebuildToolbar();
  }

  #ensureUi() {
    if (this.#menu && this.#previewPanel && this.#activationPanel) return;
    const doc = this.#doc();
    const menuPanel = new AnchoredPanel({
      document: doc,
      parent: this.#host.shell,
      className: "rt-assistant-menu",
      label: this.#labels.menuLabel,
      role: "menu",
      onClose: (reason) => {
        const anchor = this.#menuAnchor;
        anchor?.setAttribute("aria-expanded", "false");
        this.#menuAnchor = null;
        if (reason === "escape") anchor?.focus();
      },
    });
    const menu = /** @type {HTMLDivElement} */ (menuPanel.element);
    menu.id = `rt-assistant-menu-${++uid}`;
    for (const [action, label] of [
      ["proofread", this.#labels.proofread],
      ["rewrite", this.#labels.rewrite],
      ["shorten", this.#labels.shorten],
      ["expand", this.#labels.expand],
      ["custom", this.#labels.customInstruction],
    ]) {
      const item = doc.createElement("button");
      item.type = "button";
      item.className = "rt-assistant-action";
      item.dataset.assistantAction = action;
      item.setAttribute("role", "menuitem");
      item.textContent = label;
      menu.append(item);
    }
    menu.addEventListener(
      "mousedown",
      (event) => {
        if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
      },
      { signal: this.#controller.signal },
    );
    menu.addEventListener("keydown", (event) => this.#onMenuKeydown(/** @type {KeyboardEvent} */ (event)), {
      signal: this.#controller.signal,
    });
    menu.addEventListener("click", (event) => this.#onMenuClick(event), { signal: this.#controller.signal });

    const previewPanel = new AnchoredPanel({
      document: doc,
      parent: this.#host.shell,
      className: "rt-panel rt-assistant-preview",
      label: this.#labels.previewLabel,
      onClose: () => {
        this.#pending = null;
      },
    });
    const preview = /** @type {HTMLDivElement} */ (previewPanel.element);
    const meta = doc.createElement("div");
    meta.className = "rt-assistant-meta";
    meta.dataset.assistantMeta = "";
    const content = doc.createElement("div");
    content.className = "rt-assistant-content";
    content.dataset.assistantContent = "";
    const actions = doc.createElement("div");
    actions.className = "rt-assistant-actions rt-panel-actions";
    const apply = doc.createElement("button");
    apply.type = "button";
    apply.className = "rt-panel-primary";
    apply.dataset.assistantApply = "";
    apply.textContent = this.#labels.previewApply;
    const dismiss = doc.createElement("button");
    dismiss.type = "button";
    dismiss.dataset.assistantDismiss = "";
    dismiss.textContent = this.#labels.previewDismiss;
    actions.append(apply, dismiss);
    preview.append(meta, content, actions);
    preview.addEventListener("click", (event) => this.#onPreviewClick(event), {
      signal: this.#controller.signal,
    });

    this.#instructionPanel = new WritingInstructionPanel(this.#host.shell, this.#labels);
    this.#activationPanel = new WritingActivationPanel(this.#host.shell, this.#labels, {
      onEnable: () => this.#startActivation(),
      onClose: () => {
        this.#activationAnchor?.setAttribute("aria-expanded", "false");
        this.#activationAnchor = null;
      },
    });
    this.#menuPanel = menuPanel;
    this.#menu = menu;
    this.#preview = preview;
    this.#previewPanel = previewPanel;
  }

  #openMenu() {
    if (this.#availability !== "available" || !this.visible || this.#busy || !this.#host.editable()) return;
    this.#host.closeTransientUI();
    this.#closeInstruction();
    this.#closeActivation();
    this.#closePreview();
    this.#ensureUi();
    const menu = this.#menu;
    const anchor = this.#anchor();
    if (!menu || !anchor) return;
    this.#menuAnchor = anchor;
    anchor.setAttribute("aria-controls", menu.id);
    anchor.setAttribute("aria-expanded", "true");
    this.#menuPanel?.open(anchor);
  }

  #closeMenu() {
    this.#menuPanel?.close("programmatic", false);
  }

  #openActivation() {
    if (this.#availability === "available" || !this.visible || this.#busy || !this.#host.editable()) {
      return;
    }
    this.#host.closeTransientUI();
    this.#closeInstruction();
    this.#closeMenu();
    this.#closePreview();
    this.#ensureUi();
    const anchor = this.#anchor();
    if (!this.#activationPanel || !anchor) return;
    const start = this.#availability === "downloading" && !this.#activating;
    this.#activationAnchor = anchor;
    anchor.setAttribute("aria-controls", this.#activationPanel.panel.element.id);
    anchor.setAttribute("aria-expanded", "true");
    this.#activationPanel.open(anchor, this.#activating || start, this.#activationProgress);
    if (start) this.#startActivation();
  }

  #closeActivation() {
    this.#activationPanel?.close();
  }

  #syncActivationPanel() {
    this.#activationPanel?.setState(this.#activating, this.#activationProgress);
  }

  #startActivation() {
    if (!this.#model || this.#activating || this.#disposed) return;
    const model = this.#model;
    const controller = new AbortController();
    this.#activationAbort = controller;
    this.#activating = true;
    this.#activationProgress = null;
    this.#syncActivationPanel();
    void model
      .activate((percent) => {
        if (this.#disposed || controller.signal.aborted) return;
        this.#activationProgress = percent;
        this.#syncActivationPanel();
      }, controller.signal)
      .then(
        () => {
          if (this.#disposed) return;
          const panel = this.#activationPanel?.panel;
          const active = this.#doc().activeElement;
          const reopen = Boolean(panel?.isOpen);
          const focusInPanel = Boolean(reopen && active && panel?.contains(active));
          const aborted = controller.signal.aborted;
          this.#activating = false;
          this.#activationAbort = null;
          this.#activationProgress = null;
          this.#availability = "available";
          if (reopen) this.#closeActivation();
          this.#host.rebuildToolbar();
          if (!aborted && focusInPanel && this.visible && this.#host.editable()) this.#openMenu();
        },
        (error) => {
          if (this.#disposed) return;
          this.#activating = false;
          this.#activationAbort = null;
          this.#activationProgress = null;
          if (this.#availability !== "unavailable") this.#availability = "downloadable";
          this.#syncActivationPanel();
          if (!controller.signal.aborted) this.#host.reportError("activate", error);
        },
      );
  }

  /** @param {KeyboardEvent} event */
  #onMenuKeydown(event) {
    const menu = this.#menu;
    if (!menu) return;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = [...menu.querySelectorAll("button")].filter((item) => item instanceof HTMLButtonElement);
    if (!items.length) return;
    let index = items.indexOf(/** @type {HTMLButtonElement} */ (event.target));
    if (event.key === "Home") index = 0;
    else if (event.key === "End") index = items.length - 1;
    else index = (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    event.preventDefault();
    items[index]?.focus();
  }

  /** @param {Event} event */
  #onMenuClick(event) {
    const target = event.target instanceof Element ? event.target : null;
    const action = target?.closest("[data-assistant-action]");
    if (!(action instanceof HTMLElement) || !this.#menu?.contains(action)) return;
    this.#closeMenu();
    this.#host.focusEditor();
    void this.#run(action.dataset.assistantAction ?? "");
  }

  /** @param {Event} event */
  #onPreviewClick(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest("[data-assistant-apply]")) this.#applyPreview();
    else if (target.closest("[data-assistant-dismiss]")) this.#dismissPreview();
  }

  #cancelRequest() {
    this.#request += 1;
    this.#abort?.abort();
    this.#abort = null;
    if (!this.#busy) return;
    this.#busy = false;
    if (!this.#disposed) this.#host.updateToolbar();
  }

  #closeInstruction() {
    this.#instructionPanel?.cancel();
  }

  /** @returns {Promise<string | null>} */
  #requestInstruction() {
    this.#ensureUi();
    const anchor = this.#anchor();
    if (!this.#instructionPanel || !anchor) return Promise.resolve(null);
    this.#host.closeTransientUI();
    this.#closePreview();
    return this.#instructionPanel.request(anchor);
  }

  /** @param {string} action */
  async #run(action) {
    if (
      !this.#model ||
      this.#availability !== "available" ||
      !this.visible ||
      !this.#host.editable() ||
      this.#busy
    ) {
      return;
    }
    let customInstruction;
    if (action === "custom") {
      customInstruction = await this.#requestInstruction();
      if (!customInstruction?.trim() || this.#disposed || !this.#host.editable()) return;
    }
    this.#host.closeTransientUI();
    const html = this.#host.getHTML();
    if (!html.trim()) return;

    const request = ++this.#request;
    this.#abort?.abort();
    const controller = new AbortController();
    this.#abort = controller;
    this.#busy = true;
    this.#closePreview();
    this.#host.updateToolbar();

    try {
      const corrected = await this.#model.transform(html, action, customInstruction, controller.signal);
      if (this.#disposed || controller.signal.aborted || request !== this.#request) return;
      if (this.#host.getHTML() !== html) return;
      const sanitized = this.#host.sanitizeHTML(corrected);
      const doc = this.#doc();
      if (!hasAssistantContent(sanitized, doc)) {
        throw new Error("The writing assistant returned an empty correction.");
      }
      if (!mentionsPreserved(html, sanitized, doc)) {
        throw new Error("The writing assistant changed a structured mention.");
      }
      this.#pending = { action, html: sanitized, sourceHtml: html };
      this.#showPreview();
    } catch (error) {
      if (!controller.signal.aborted && !this.#disposed) this.#host.reportError(action, error);
    } finally {
      if (request === this.#request) {
        this.#abort = null;
        this.#busy = false;
        if (!this.#disposed) this.#host.updateToolbar();
      }
    }
  }

  #showPreview() {
    const pending = this.#pending;
    if (!pending) return;
    this.#ensureUi();
    const preview = this.#preview;
    const anchor = this.#anchor();
    if (!preview || !anchor) return;
    const meta = preview.querySelector("[data-assistant-meta]");
    const content = preview.querySelector("[data-assistant-content]");
    if (meta) {
      /** @type {Record<string, string>} */
      const actionLabels = {
        proofread: this.#labels.proofread,
        rewrite: this.#labels.rewrite,
        shorten: this.#labels.shorten,
        expand: this.#labels.expand,
        custom: this.#labels.instructionTitle,
      };
      const actionLabel = actionLabels[pending.action] ?? pending.action;
      meta.textContent = this.#labels.previewMeta.replaceAll("{action}", () => actionLabel);
    }
    if (content) {
      const template = this.#doc().createElement("template");
      template.innerHTML = pending.html;
      content.replaceChildren(template.content);
    }
    const active = this.#doc().activeElement;
    const focusPreview = Boolean(
      active && (active === this.#host.surface || this.#host.toolbar.contains(active)),
    );
    this.#previewPanel?.open(anchor, { focus: focusPreview });
  }

  #closePreview() {
    this.#pending = null;
    this.#previewPanel?.close("programmatic", false);
  }

  #applyPreview() {
    const pending = this.#pending;
    if (!pending || !this.#host.editable()) return;
    if (this.#host.getHTML() !== pending.sourceHtml) {
      this.#closePreview();
      return;
    }
    this.#closePreview();
    this.#host.replaceHTML(pending.html);
  }

  #dismissPreview() {
    this.#closePreview();
    this.#host.focusEditor();
  }
}
