import { AnchoredPanel } from "./panel.js";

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

/** @returns {any | null} */
function languageModel() {
  return /** @type {any} */ (globalThis).LanguageModel ?? null;
}

/**
 * Native writing assistance is shown only when the model is already usable: `downloadable` would otherwise
 * turn a toolbar click into a potentially large browser download.
 * @param {string} language
 * @returns {Promise<boolean>}
 */
export async function hasNativeWritingAssistant(language) {
  const model = languageModel();
  if (!model) return false;
  try {
    const availability = await model.availability({
      expectedInputs: [{ type: "text", languages: [language] }],
      expectedOutputs: [{ type: "text", languages: [language] }],
    });
    return availability === "available";
  } catch {
    return false;
  }
}

/**
 * Best-effort detection of the Grammit extension toolbar. This only avoids duplicate assistants; it is never
 * used to drive the extension's private DOM.
 * @param {Document | HTMLElement} root
 * @returns {boolean}
 */
export function hasGrammit(root) {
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
export function mentionsPreserved(beforeHtml, afterHtml, doc) {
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
export function hasAssistantContent(html, doc) {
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

export class NativeWritingAssistant {
  /** @param {string} language */
  constructor(language) {
    this.language = language;
    /** @type {Set<Promise<any>>} */
    this._sessionPromises = new Set();
    /** @type {Set<any>} */
    this._sessions = new Set();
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
export class WritingInstructionPanel {
  /** @param {HTMLElement} parent */
  constructor(parent) {
    const doc = parent.ownerDocument;
    this.panel = new AnchoredPanel({
      document: doc,
      parent,
      className: "rt-panel rt-instruction-panel",
      label: "Custom instruction",
      onClose: (reason) => {
        if (reason !== "submit") this._settle(null);
      },
    });

    const title = doc.createElement("div");
    title.className = "rt-panel-title";
    title.textContent = "Custom instruction";
    this.form = doc.createElement("div");
    this.form.className = "rt-panel-form";
    this.input = doc.createElement("textarea");
    this.input.className = "rt-panel-input rt-panel-textarea";
    this.input.rows = 4;
    this.input.placeholder = "Make this message more concise.";
    this.input.dataset.panelInitialFocus = "";
    this.input.setAttribute("aria-label", "Custom instruction");

    const actions = doc.createElement("div");
    actions.className = "rt-panel-actions";
    const cancel = doc.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    const generate = doc.createElement("button");
    generate.type = "button";
    generate.className = "rt-panel-primary";
    generate.textContent = "Generate";
    actions.append(cancel, generate);
    this.form.append(this.input, actions);
    this.panel.element.append(title, this.form);

    /** @type {((value: string | null) => void) | null} */
    this._resolve = null;
    const submit = () => {
      const value = this.input.value.trim();
      if (!value) return;
      this.panel.close("submit", false);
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
