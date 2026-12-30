/**
 * The model is instructed to return a fragment only. Reject conversational output rather than inserting it.
 * @param {string} output
 * @returns {string}
 */
export declare function extractAssistantHtml(output: string): string;
export type WritingAssistantHost = {
    shell: HTMLElement;
    toolbar: HTMLElement;
    surface: HTMLElement;
    source: HTMLTextAreaElement;
    editable: () => boolean;
    getHTML: () => string;
    sanitizeHTML: (html: string) => string;
    replaceHTML: (html: string) => void;
    focusEditor: () => void;
    closeTransientUI: () => void;
    reportError: (action: string, error: unknown) => void;
    rebuildToolbar: () => void;
    updateToolbar: () => void;
};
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
export declare class WritingAssistant {
    #private;
    /**
     * @param {WritingAssistantHost} host
     * @param {"auto" | "native"} mode
     */
    constructor(host: WritingAssistantHost, mode: "auto" | "native");
    /** @returns {boolean} */
    get visible(): boolean;
    /** @returns {boolean} */
    get busy(): boolean;
    toggle(): void;
    /** Cancel stale model work after an edit without closing input UI the user may still be using. */
    invalidate(): void;
    /** Cancel model work and close transient UI after content replacement or a readonly/disabled transition. */
    reset(): void;
    /** Close menus and panels without cancelling an in-flight model answer. */
    closeOverlays(): void;
    /** @param {HTMLButtonElement | null} anchor */
    reanchor(anchor: HTMLButtonElement | null): void;
    dispose(): void;
}
//# sourceMappingURL=writing-assistant.d.ts.map