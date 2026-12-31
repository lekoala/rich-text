/**
 * Internal anchored popover panel. It owns positioning, outside dismissal, Escape dismissal, initial focus
 * and listener cleanup; it deliberately knows nothing about Squire or the editing surface.
 */
export declare class AnchoredPanel {
    document: Document;
    onClose: ((reason: string) => void) | undefined;
    containsAdditional: ((target: Node) => boolean) | undefined;
    placement: import("@lekoala/floating").Placement;
    element: HTMLDivElement;
    /** @type {HTMLElement | null} */
    _anchor: HTMLElement | null;
    /** @type {HTMLElement | null} */
    _previousFocus: HTMLElement | null;
    /** @type {(() => void) | null} */
    _stopUpdate: (() => void) | null;
    /** @type {AbortController | null} */
    _controller: AbortController | null;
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
    constructor({ document: doc, parent, className, label, role, placement, onClose, containsAdditional, }: {
        document: Document;
        parent: HTMLElement;
        className: string;
        label: string;
        role?: string;
        placement?: import("@lekoala/floating").Placement;
        onClose?: (reason: string) => void;
        containsAdditional?: (target: Node) => boolean;
    });
    /** @returns {boolean} */
    get isOpen(): boolean;
    /** @param {Node} node @returns {boolean} */
    contains(node: Node): boolean;
    /**
     * @param {HTMLElement} anchor
     * @param {{ focus?: boolean }} [options]
     */
    open(anchor: HTMLElement, { focus }?: {
        focus?: boolean;
    }): void;
    /** @param {HTMLElement} anchor */
    reanchor(anchor: HTMLElement): void;
    /**
     * @param {string} [reason]
     * @param {boolean} [restoreFocus]
     */
    close(reason?: string, restoreFocus?: boolean): void;
    destroy(): void;
    /** @param {Event} event */
    handleEvent(event: Event): void;
    /** @param {Event} event */
    _onDocumentPointerdown(event: Event): void;
    /** @param {KeyboardEvent} event */
    _onKeydown(event: KeyboardEvent): void;
    _startAutoUpdate(): void;
    _position(): void;
    _focusInitial(): void;
}
//# sourceMappingURL=panel.d.ts.map