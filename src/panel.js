import { autoUpdate, reposition } from "@lekoala/floating";

let uid = 0;

/**
 * Internal anchored popover panel. It owns positioning, outside dismissal, Escape dismissal, initial focus
 * and listener cleanup; it deliberately knows nothing about Squire or the editing surface.
 */
export class AnchoredPanel {
  /**
   * @param {Object} options
   * @param {Document} options.document
   * @param {HTMLElement} options.parent
   * @param {string} options.className
   * @param {string} options.label
   * @param {string} [options.role]
   * @param {import("@lekoala/floating").Placement} [options.placement]
   * @param {(reason: string) => void} [options.onClose]
   * @param {(target: Node) => boolean} [options.containsAdditional] Whether a generated target outside the panel
   *   still belongs to its UI (for example a top-layer picker).
   */
  constructor({
    document: doc,
    parent,
    className,
    label,
    role = "dialog",
    placement = "bottom-end",
    onClose,
    containsAdditional = undefined,
  }) {
    this.document = doc;
    this.onClose = onClose;
    this.containsAdditional = containsAdditional;
    this.placement = placement;
    this.element = doc.createElement("div");
    this.element.className = className;
    this.element.id = `rt-panel-${++uid}`;
    this.element.setAttribute("role", role);
    this.element.setAttribute("aria-label", label);
    this.element.hidden = true;
    if ("showPopover" in this.element) this.element.setAttribute("popover", "manual");
    parent.append(this.element);

    /** @type {HTMLElement | null} */
    this._anchor = null;
    /** @type {HTMLElement | null} */
    this._previousFocus = null;
    /** @type {(() => void) | null} */
    this._stopUpdate = null;
    /** @type {AbortController | null} */
    this._controller = null;
  }

  /** @returns {boolean} */
  get isOpen() {
    return !this.element.hidden;
  }

  /** @param {Node} node @returns {boolean} */
  contains(node) {
    return this.element.contains(node);
  }

  /**
   * @param {HTMLElement} anchor
   * @param {{ focus?: boolean }} [options]
   */
  open(anchor, { focus = true } = {}) {
    this.close("reopen");
    this._anchor = anchor;
    const active = this.document.activeElement;
    this._previousFocus = active instanceof HTMLElement ? active : null;
    this.element.hidden = false;
    if (this.element.hasAttribute("popover")) {
      try {
        if (!this.element.matches(":popover-open")) this.element.showPopover();
      } catch {
        // hidden=false remains the functional fallback.
      }
    }
    // Or the panel would be measured under the limit of its previous opening.
    this.element.style.removeProperty("--available-height");
    this._position();
    this._startAutoUpdate();

    this._controller = new AbortController();
    const signal = this._controller.signal;
    this.document.addEventListener("pointerdown", this, { capture: true, signal });
    this.element.addEventListener("keydown", this, { signal });

    if (focus) this._focusInitial();
  }

  /** @param {HTMLElement} anchor */
  reanchor(anchor) {
    if (!this.isOpen) return;
    this._anchor = anchor;
    this._position();
    this._startAutoUpdate();
  }

  /**
   * @param {string} [reason]
   * @param {boolean} [restoreFocus]
   */
  close(reason = "programmatic", restoreFocus = reason === "escape") {
    const wasOpen = this.isOpen;
    const previous = this._previousFocus;
    this._stopUpdate?.();
    this._stopUpdate = null;
    this._controller?.abort();
    this._controller = null;
    this._anchor = null;
    this._previousFocus = null;
    if (this.element.hasAttribute("popover")) {
      try {
        if (this.element.matches(":popover-open")) this.element.hidePopover();
      } catch {
        // hidden below is the fallback.
      }
    }
    this.element.hidden = true;
    if (restoreFocus && previous?.isConnected) previous.focus();
    if (wasOpen && reason !== "reopen") this.onClose?.(reason);
  }

  destroy() {
    this.close("destroy", false);
    this.element.remove();
  }

  /** @param {Event} event */
  handleEvent(event) {
    if (event.type === "keydown") this._onKeydown(/** @type {KeyboardEvent} */ (event));
    else this._onDocumentPointerdown(event);
  }

  /** @param {Event} event */
  _onDocumentPointerdown(event) {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (this.element.contains(target)) return;
    if (this.containsAdditional?.(target)) return;
    if (this._anchor?.contains(target)) return;
    this.close("outside", false);
  }

  /** @param {KeyboardEvent} event */
  _onKeydown(event) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    this.close("escape");
  }

  _startAutoUpdate() {
    if (!this._anchor) return;
    this._stopUpdate?.();
    this._stopUpdate = autoUpdate(this._anchor, this.element, () => this._position());
  }

  _position() {
    if (!this._anchor) return;
    reposition(this._anchor, this.element, { placement: this.placement, distance: 4 });
  }

  _focusInitial() {
    const target =
      this.element.querySelector("[data-panel-initial-focus]") ??
      this.element.querySelector("input, textarea, select, button, [tabindex]");
    if (target instanceof HTMLElement) target.focus();
  }
}
