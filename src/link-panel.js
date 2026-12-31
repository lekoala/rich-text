import { AnchoredPanel } from "./panel.js";

/**
 * @typedef {Object} LinkLabels
 * @property {string} title Panel title and accessible name.
 * @property {string} url URL input label.
 * @property {string} text Display-text input label.
 * @property {string} newTab New-tab checkbox label.
 * @property {string} remove Remove button label.
 * @property {string} cancel Cancel button label.
 * @property {string} apply Apply button label.
 */

/** @type {LinkLabels} */
const DEFAULT_LABELS = {
  title: "Link",
  url: "URL",
  text: "Text",
  newTab: "Open in new tab",
  remove: "Remove",
  cancel: "Cancel",
  apply: "Apply",
};

/** Internal form panel used by the default link command. */
export class LinkPanel {
  /**
   * @param {HTMLElement} parent
   * @param {{ labels?: Partial<LinkLabels>, renderPicker?: import("./rich-text.js").LinkPickerRenderer | null, reportError?: (error: unknown) => void }} [options]
   */
  constructor(parent, { labels = {}, renderPicker = null, reportError = () => undefined } = {}) {
    const doc = parent.ownerDocument;
    const text = { ...DEFAULT_LABELS };
    for (const key of /** @type {(keyof LinkLabels)[]} */ (Object.keys(DEFAULT_LABELS))) {
      const value = labels[key];
      if (typeof value === "string") text[key] = value;
    }

    this.panel = new AnchoredPanel({
      document: doc,
      parent,
      className: "rt-panel rt-link-panel",
      label: text.title,
      containsAdditional: (target) => this._pickerContains?.(target) ?? false,
      onClose: (reason) => {
        const requestId = this._requestId;
        this._closePicker();
        if (reason !== "submit") this._settle(null, requestId);
      },
    });

    const title = doc.createElement("div");
    title.className = "rt-panel-title";
    title.textContent = text.title;

    this.form = doc.createElement("div");
    this.form.className = "rt-panel-form";

    const urlField = doc.createElement("label");
    urlField.className = "rt-panel-field";
    const urlLabel = doc.createElement("span");
    urlLabel.className = "rt-panel-label";
    urlLabel.textContent = text.url;
    this.input = doc.createElement("input");
    this.input.className = "rt-panel-input";
    this.input.type = "text";
    this.input.inputMode = "url";
    this.input.autocomplete = "off";
    this.input.spellcheck = false;
    this.input.placeholder = "https://";
    this.input.dataset.panelInitialFocus = "";
    urlField.append(urlLabel, this.input);

    this.pickerContainer = doc.createElement("div");
    this.pickerContainer.className = "rt-panel-picker";
    this.pickerContainer.hidden = true;

    const textField = doc.createElement("label");
    textField.className = "rt-panel-field";
    const textLabel = doc.createElement("span");
    textLabel.className = "rt-panel-label";
    textLabel.textContent = text.text;
    this.textInput = doc.createElement("input");
    this.textInput.className = "rt-panel-input";
    this.textInput.type = "text";
    this.textInput.autocomplete = "off";
    textField.append(textLabel, this.textInput);

    const targetField = doc.createElement("label");
    targetField.className = "rt-panel-check";
    this.targetInput = doc.createElement("input");
    this.targetInput.type = "checkbox";
    const targetLabel = doc.createElement("span");
    targetLabel.textContent = text.newTab;
    targetField.append(this.targetInput, targetLabel);

    const actions = doc.createElement("div");
    actions.className = "rt-panel-actions";
    this.removeButton = doc.createElement("button");
    this.removeButton.type = "button";
    this.removeButton.textContent = text.remove;
    const cancel = doc.createElement("button");
    cancel.type = "button";
    cancel.textContent = text.cancel;
    const apply = doc.createElement("button");
    apply.type = "button";
    apply.className = "rt-panel-primary";
    apply.textContent = text.apply;
    actions.append(this.removeButton, cancel, apply);
    this.form.append(urlField, this.pickerContainer, textField, targetField, actions);
    this.panel.element.append(title, this.form);

    /** @type {((value: import("./rich-text.js").LinkRequestResult | null) => void) | null} */
    this._resolve = null;
    this._nextRequestId = 0;
    this._requestId = 0;
    this._initialText = "";
    /** @type {string | null} */
    this._pickerText = null;
    this._renderPicker = renderPicker;
    this._reportError = reportError;
    /** @type {AbortController | null} */
    this._pickerController = null;
    /** @type {(() => void) | null} */
    this._pickerCleanup = null;
    /** @type {((target: Node) => boolean) | null} */
    this._pickerContains = null;

    apply.addEventListener("click", () => this._apply());
    for (const input of [this.input, this.textInput]) {
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        this._apply();
      });
    }
    this.removeButton.addEventListener("click", () => this._submit({ href: "" }));
    cancel.addEventListener("click", () => this.panel.close("cancel", true));
  }

  /** @returns {boolean} */
  get isOpen() {
    return this.panel.isOpen;
  }

  /**
   * @param {HTMLElement} anchor
   * @param {{ href: string, text: string, target: string, canRemove: boolean }} options
   * @returns {Promise<import("./rich-text.js").LinkRequestResult | null>}
   */
  request(anchor, { href, text, target, canRemove }) {
    this.panel.close("reopen", false);
    this._settle(null);
    this._closePicker();
    this.input.value = href;
    this.textInput.value = text;
    // Text inputs normalize away line breaks; compare against the value actually displayed so an untouched
    // multiline selection is not mistaken for replacement text.
    this._initialText = this.textInput.value;
    this._pickerText = null;
    this.targetInput.checked = target === "_blank";
    this.removeButton.hidden = !canRemove;
    const requestId = ++this._nextRequestId;
    this._requestId = requestId;
    const answer = new Promise((resolve) => {
      this._resolve = resolve;
    });
    if (this._renderPicker) this._openPicker(href, text);
    this.panel.open(anchor);
    this.input.select();
    return answer;
  }

  cancel() {
    const requestId = this._requestId;
    this.panel.close("cancel", false);
    this._settle(null, requestId);
  }

  destroy() {
    this._settle(null);
    this.panel.destroy();
  }

  /**
   * @param {string} href
   * @param {string} text
   */
  _openPicker(href, text) {
    this._pickerController = new AbortController();
    const signal = this._pickerController.signal;
    this.pickerContainer.hidden = false;
    try {
      const handle = this._renderPicker?.({
        container: this.pickerContainer,
        href,
        text,
        signal,
        select: (selection) => {
          if (!signal.aborted) this._selectPickerValue(selection);
        },
      });
      this._pickerCleanup = handle?.cleanup ?? null;
      this._pickerContains = handle?.contains ?? null;
    } catch (error) {
      this._closePicker();
      throw error;
    }
  }

  /** @param {import("./rich-text.js").LinkPickerSelection} selection */
  _selectPickerValue(selection) {
    if (!selection || typeof selection.href !== "string") {
      throw new TypeError("A link picker selection requires a string href.");
    }
    this.input.value = selection.href;
    if (selection.text == null) return;
    if (typeof selection.text !== "string")
      throw new TypeError("A link picker selection text must be a string.");
    // Picker text is a default, not a replacement for user input. A later picker selection may still update
    // its own previous default until the user edits the field.
    if (this.textInput.value !== "" && this.textInput.value !== this._pickerText) return;
    this.textInput.value = selection.text;
    this._pickerText = selection.text;
  }

  _closePicker() {
    const controller = this._pickerController;
    if (!controller) return;
    const cleanup = this._pickerCleanup;
    this._pickerCleanup = null;
    this._pickerContains = null;
    this._pickerController = null;
    // Detach the previous picker before aborting it: a consumer abort callback may synchronously start the next
    // opening, which must own the shared container when this close operation resumes.
    this.pickerContainer.replaceChildren();
    this.pickerContainer.hidden = true;
    controller.abort();
    try {
      cleanup?.();
    } catch (error) {
      // Third-party teardown must never interrupt panel closing or leave the link request unsettled.
      this._reportError(error);
    }
  }

  _apply() {
    /** @type {import("./rich-text.js").LinkRequestResult} */
    const result = {
      href: this.input.value,
      target: this.targetInput.checked ? "_blank" : "_self",
    };
    if (this.textInput.value !== this._initialText) result.text = this.textInput.value;
    this._submit(result);
  }

  /** @param {import("./rich-text.js").LinkRequestResult} value */
  _submit(value) {
    const requestId = this._requestId;
    this.panel.close("submit", false);
    this._settle(value, requestId);
  }

  /**
   * @param {import("./rich-text.js").LinkRequestResult | null} value
   * @param {number} [requestId]
   */
  _settle(value, requestId = this._requestId) {
    if (requestId !== this._requestId) return;
    const resolve = this._resolve;
    this._resolve = null;
    this._requestId = 0;
    resolve?.(value);
  }
}
