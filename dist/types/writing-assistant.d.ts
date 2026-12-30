import { AnchoredPanel } from "./panel.js";
/**
 * Native writing assistance is shown only when the model is already usable: `downloadable` would otherwise
 * turn a toolbar click into a potentially large browser download.
 * @param {string} language
 * @returns {Promise<boolean>}
 */
export declare function hasNativeWritingAssistant(language: string): Promise<boolean>;
/**
 * Best-effort detection of the Grammit extension toolbar. This only avoids duplicate assistants; it is never
 * used to drive the extension's private DOM.
 * @param {Document | HTMLElement} root
 * @returns {boolean}
 */
export declare function hasGrammit(root: Document | HTMLElement): boolean;
/**
 * Mention identity (`type + id`) is structural and must survive every transformation.
 * @param {string} beforeHtml
 * @param {string} afterHtml
 * @param {Document} doc
 * @returns {boolean}
 */
export declare function mentionsPreserved(beforeHtml: string, afterHtml: string, doc: Document): boolean;
/**
 * The vocabulary is text-first: a correction without meaningful text is not a valid transformation of a non-empty draft.
 * @param {string} html
 * @param {Document} doc
 * @returns {boolean}
 */
export declare function hasAssistantContent(html: string, doc: Document): boolean;
/**
 * The model is instructed to return a fragment only. Reject conversational output rather than inserting it.
 * @param {string} output
 * @returns {string}
 */
export declare function extractAssistantHtml(output: string): string;
export declare class NativeWritingAssistant {
    language: string;
    /** @type {Set<Promise<any>>} */
    _sessionPromises: Set<Promise<any>>;
    /** @type {Set<any>} */
    _sessions: Set<any>;
    /** @param {string} language */
    constructor(language: string);
    /** @returns {Promise<any>} */
    _session(): Promise<any>;
    /**
     * @param {string} html
     * @param {string} action
     * @param {string} [customInstruction]
     * @param {AbortSignal} [signal]
     * @returns {Promise<string>}
     */
    transform(html: string, action: string, customInstruction?: string, signal?: AbortSignal): Promise<string>;
    destroy(): void;
}
/** Internal form panel for a custom writing instruction. */
export declare class WritingInstructionPanel {
    panel: AnchoredPanel;
    form: HTMLDivElement;
    input: HTMLTextAreaElement;
    /** @type {((value: string | null) => void) | null} */
    _resolve: ((value: string | null) => void) | null;
    /** @param {HTMLElement} parent */
    constructor(parent: HTMLElement);
    /**
     * @param {HTMLElement} anchor
     * @returns {Promise<string | null>}
     */
    request(anchor: HTMLElement): Promise<string | null>;
    cancel(): void;
    destroy(): void;
    /** @param {string | null} value */
    _settle(value: string | null): void;
}
//# sourceMappingURL=writing-assistant.d.ts.map