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
    textInput: HTMLInputElement;
    targetInput: HTMLInputElement;
    removeButton: HTMLButtonElement;
    /** @type {((value: import("./rich-text.js").LinkRequestResult | null) => void) | null} */
    _resolve: ((value: import("./rich-text.js").LinkRequestResult | null) => void) | null;
    _initialText: string;
    /**
     * @param {HTMLElement} parent
     * @param {Partial<LinkLabels>} [labels]
     */
    constructor(parent: HTMLElement, labels?: Partial<LinkLabels>);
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
    _apply(): void;
    /** @param {import("./rich-text.js").LinkRequestResult} value */
    _submit(value: import("./rich-text.js").LinkRequestResult): void;
    /** @param {import("./rich-text.js").LinkRequestResult | null} value */
    _settle(value: import("./rich-text.js").LinkRequestResult | null): void;
}
//# sourceMappingURL=link-panel.d.ts.map