import { AnchoredPanel } from "./panel.js";

/** Internal form panel used by the default link command. */
export class LinkPanel {
  /** @param {HTMLElement} parent */
  constructor(parent) {
    const doc = parent.ownerDocument;
    this.panel = new AnchoredPanel({
      document: doc,
      parent,
      className: "rt-panel rt-link-panel",
      label: "Link",
      onClose: (reason) => {
        if (reason !== "submit") this._settle(null);
      },
    });

    const title = doc.createElement("div");
    title.className = "rt-panel-title";
    title.textContent = "Link";

    this.form = doc.createElement("div");
    this.form.className = "rt-panel-form";
    const field = doc.createElement("label");
    field.className = "rt-panel-field";
    const label = doc.createElement("span");
    label.className = "rt-panel-label";
    label.textContent = "URL";
    this.input = doc.createElement("input");
    this.input.className = "rt-panel-input";
    this.input.type = "text";
    this.input.inputMode = "url";
    this.input.autocomplete = "off";
    this.input.spellcheck = false;
    this.input.placeholder = "https://";
    this.input.dataset.panelInitialFocus = "";
    field.append(label, this.input);

    const actions = doc.createElement("div");
    actions.className = "rt-panel-actions";
    this.removeButton = doc.createElement("button");
    this.removeButton.type = "button";
    this.removeButton.textContent = "Remove";
    const cancel = doc.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    const apply = doc.createElement("button");
    apply.type = "button";
    apply.className = "rt-panel-primary";
    apply.textContent = "Apply";
    actions.append(this.removeButton, cancel, apply);
    this.form.append(field, actions);
    this.panel.element.append(title, this.form);

    /** @type {((value: string | null) => void) | null} */
    this._resolve = null;

    apply.addEventListener("click", () => this._submit(this.input.value));
    this.input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      this._submit(this.input.value);
    });
    this.removeButton.addEventListener("click", () => this._submit(""));
    cancel.addEventListener("click", () => this.panel.close("cancel", true));
  }

  /** @returns {boolean} */
  get isOpen() {
    return this.panel.isOpen;
  }

  /**
   * @param {HTMLElement} anchor
   * @param {{ href: string, canRemove: boolean }} options
   * @returns {Promise<string | null>}
   */
  request(anchor, { href, canRemove }) {
    this.panel.close("reopen", false);
    this._settle(null);
    this.input.value = href;
    this.removeButton.hidden = !canRemove;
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

  /** @param {string} value */
  _submit(value) {
    this.panel.close("submit", false);
    this._settle(value);
  }

  /** @param {string | null} value */
  _settle(value) {
    const resolve = this._resolve;
    this._resolve = null;
    resolve?.(value);
  }
}
