import { AnchoredPanel } from "./panel.js";
/** Internal form panel used by the default link command. */
export declare class LinkPanel {
    panel: AnchoredPanel;
    form: HTMLDivElement;
    input: HTMLInputElement;
    removeButton: HTMLButtonElement;
    /** @type {((value: string | null) => void) | null} */
    _resolve: ((value: string | null) => void) | null;
    /** @param {HTMLElement} parent */
    constructor(parent: HTMLElement);
    /** @returns {boolean} */
    get isOpen(): boolean;
    /**
     * @param {HTMLElement} anchor
     * @param {{ href: string, canRemove: boolean }} options
     * @returns {Promise<string | null>}
     */
    request(anchor: HTMLElement, { href, canRemove }: {
        href: string;
        canRemove: boolean;
    }): Promise<string | null>;
    cancel(): void;
    destroy(): void;
    /** @param {string} value */
    _submit(value: string): void;
    /** @param {string | null} value */
    _settle(value: string | null): void;
}
//# sourceMappingURL=link-panel.d.ts.map