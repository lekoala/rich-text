import { AnchoredPanel } from "./panel.js";
export type LinkLabels = {
    /**
     * Panel title and accessible name.
     */
    title: string;
    /**
     * URL input label.
     */
    url: string;
    /**
     * Display-text input label.
     */
    text: string;
    /**
     * New-tab checkbox label.
     */
    newTab: string;
    /**
     * Remove button label.
     */
    remove: string;
    /**
     * Cancel button label.
     */
    cancel: string;
    /**
     * Apply button label.
     */
    apply: string;
};
/** Internal form panel used by the default link command. */
export declare class LinkPanel {
    panel: AnchoredPanel;
    form: HTMLDivElement;
    input: HTMLInputElement;
    pickerContainer: HTMLDivElement;
    textInput: HTMLInputElement;
    targetInput: HTMLInputElement;
    removeButton: HTMLButtonElement;
    /** @type {((value: import("./rich-text.js").LinkRequestResult | null) => void) | null} */
    _resolve: ((value: import("./rich-text.js").LinkRequestResult | null) => void) | null;
    _nextRequestId: number;
    _requestId: number;
    _initialText: string;
    /** @type {string | null} */
    _pickerText: string | null;
    _renderPicker: import("./rich-text.js").LinkPickerRenderer | null;
    _reportError: (error: unknown) => void;
    /** @type {AbortController | null} */
    _pickerController: AbortController | null;
    /** @type {(() => void) | null} */
    _pickerCleanup: (() => void) | null;
    /** @type {((target: Node) => boolean) | null} */
    _pickerContains: ((target: Node) => boolean) | null;
    /**
     * @param {HTMLElement} parent
     * @param {{ labels?: Partial<LinkLabels>, renderPicker?: import("./rich-text.js").LinkPickerRenderer | null, reportError?: (error: unknown) => void }} [options]
     */
    constructor(parent: HTMLElement, { labels, renderPicker, reportError }?: {
        labels?: Partial<LinkLabels>;
        renderPicker?: import("./rich-text.js").LinkPickerRenderer | null;
        reportError?: (error: unknown) => void;
    });
    /** @returns {boolean} */
    get isOpen(): boolean;
    /**
     * @param {HTMLElement} anchor
     * @param {{ href: string, text: string, target: string, canRemove: boolean }} options
     * @returns {Promise<import("./rich-text.js").LinkRequestResult | null>}
     */
    request(anchor: HTMLElement, { href, text, target, canRemove }: {
        href: string;
        text: string;
        target: string;
        canRemove: boolean;
    }): Promise<import("./rich-text.js").LinkRequestResult | null>;
    cancel(): void;
    destroy(): void;
    /**
     * @param {string} href
     * @param {string} text
     */
    _openPicker(href: string, text: string): void;
    /** @param {import("./rich-text.js").LinkPickerSelection} selection */
    _selectPickerValue(selection: import("./rich-text.js").LinkPickerSelection): void;
    _closePicker(): void;
    _apply(): void;
    /** @param {import("./rich-text.js").LinkRequestResult} value */
    _submit(value: import("./rich-text.js").LinkRequestResult): void;
    /**
     * @param {import("./rich-text.js").LinkRequestResult | null} value
     * @param {number} [requestId]
     */
    _settle(value: import("./rich-text.js").LinkRequestResult | null, requestId?: number): void;
}
//# sourceMappingURL=link-panel.d.ts.map