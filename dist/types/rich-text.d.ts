import Squire from "squire-rte";
import { LinkPanel } from "./link-panel.js";
export type MentionInsert = {
    type: "mention";
    id: string;
    label: string;
    mentionType?: string;
};
export type TextInsert = {
    type: "text";
    text: string;
};
export type HtmlInsert = {
    type: "html";
    html: string;
};
export type SuggestionInsert = MentionInsert | TextInsert | HtmlInsert;
export type SuggestionContext = {
    trigger: string;
    query: string;
    signal: AbortSignal;
    richText: RichText;
};
export type SuggestionProvider = {
    trigger: string;
    minChars?: number;
    kind?: "mention" | "generic";
    mentionType?: string;
    search: (query: string, context: SuggestionContext) => any[] | Promise<any[]>;
    getLabel?: (item: any) => string;
    getId?: (item: any) => string;
    renderItem?: (item: any, context: SuggestionContext) => Node;
    insert?: (item: any, context: SuggestionContext) => SuggestionInsert;
};
export type ActiveSuggestionContext = SuggestionContext & {
    range: Range;
};
export type ToolbarButtonOverride = {
    /**
     * Accessible name and tooltip.
     */
    label?: string;
    /**
     * Visible content: a string is rendered as text; a function
     * returns a Node (e.g. an icon).
     */
    content?: string | (() => Node);
};
export type LinkPickerSelection = {
    /**
     * URL selected by the picker.
     */
    href: string;
    /**
     * Optional default display text. It does not replace text selected or typed by the user.
     */
    text?: string;
};
export type LinkPickerContext = {
    /**
     * Empty container inside the link panel. It is emptied after every close.
     */
    container: HTMLElement;
    /**
     * URL currently being edited, or an empty string when creating a link.
     */
    href: string;
    /**
     * Current link text or selected text.
     */
    text: string;
    /**
     * Aborted when the panel opening ends.
     */
    signal: AbortSignal;
    /**
     * Write a picker selection to the panel fields.
     */
    select: (selection: LinkPickerSelection) => void;
};
export type LinkPickerHandle = {
    /**
     * Dispose picker widgets when the opening ends.
     */
    cleanup?: () => void;
    /**
     * Whether a document target belongs to picker UI generated
     * outside `container` (for example a top-layer suggestions popover).
     */
    contains?: (target: Node) => boolean;
};
export type LinkPickerRenderer = (context: LinkPickerContext) => void | LinkPickerHandle;
export type LinkRequestContext = {
    /**
     * Current link URL, or an empty string when creating a link.
     */
    href: string;
    /**
     * Current link text or selected text.
     */
    text: string;
    /**
     * Current link target (`_self` means no target).
     */
    target: "_self" | "_blank";
    /**
     * Whether an existing link can be removed.
     */
    canRemove: boolean;
    /**
     * Aborted when the request becomes stale.
     */
    signal: AbortSignal;
    richText: RichText;
};
export type LinkRequestResult = {
    /**
     * URL to apply. An empty string removes the link.
     */
    href: string;
    /**
     * Replacement plain text. Omit it to preserve rich text or use the URL as text.
     */
    text?: string;
    /**
     * `_self` removes the target; omit it to preserve an edited target.
     */
    target?: "_self" | "_blank";
};
export type LinkRequestAnswer = string | LinkRequestResult | null | undefined;
export type RichTextOptions = {
    /**
     * Commands in order; `|` separates groups and `||` moves
     * the following groups to the inline end.
     */
    toolbar?: string[] | string;
    /**
     * Per-command label/content overrides.
     */
    buttons?: Record<string, ToolbarButtonOverride>;
    /**
     * Accessible name of the toolbar. Defaults to "Formatting".
     */
    toolbarLabel?: string;
    /**
     * Accessible name of the suggestion popup. Defaults to "Suggestions".
     */
    suggestionsLabel?: string;
    suggestions?: SuggestionProvider[];
    requestLink?: (context: LinkRequestContext) => LinkRequestAnswer | Promise<LinkRequestAnswer>;
    /**
     * Visible and accessible link-panel labels.
     */
    linkLabels?: Partial<import("./link-panel.js").LinkLabels>;
    /**
     * Optional source picker rendered inside the built-in link panel.
     */
    renderLinkPicker?: LinkPickerRenderer;
    /**
     * Visible and accessible writing-assistant labels.
     */
    writingAssistantLabels?: Partial<import("./writing-assistant.js").WritingAssistantLabels>;
};
/**
 * Small, opinionated Squire adapter. The supplied textarea remains the form-value owner.
 */
export declare class RichText {
    #private;
    source: HTMLTextAreaElement;
    /** @type {{
     * toolbar: string[],
     * buttons: Record<string, ToolbarButtonOverride>,
     * toolbarLabel: string,
     * suggestionsLabel: string,
     * suggestions: SuggestionProvider[],
     * requestLink: (context: LinkRequestContext) => LinkRequestAnswer | Promise<LinkRequestAnswer>,
     * linkLabels: Partial<import("./link-panel.js").LinkLabels>,
     * renderLinkPicker: LinkPickerRenderer | null,
     * writingAssistantLabels: Partial<import("./writing-assistant.js").WritingAssistantLabels>,
     * }} */
    options: {
        toolbar: string[];
        buttons: Record<string, ToolbarButtonOverride>;
        toolbarLabel: string;
        suggestionsLabel: string;
        suggestions: SuggestionProvider[];
        requestLink: (context: LinkRequestContext) => LinkRequestAnswer | Promise<LinkRequestAnswer>;
        linkLabels: Partial<import("./link-panel.js").LinkLabels>;
        renderLinkPicker: LinkPickerRenderer | null;
        writingAssistantLabels: Partial<import("./writing-assistant.js").WritingAssistantLabels>;
    };
    _controller: AbortController;
    /** @type {AbortController | null} */
    _contextController: AbortController | null;
    /** @type {MutationObserver | null} */
    _fieldsetObserver: MutationObserver | null;
    /** @type {HTMLFormElement | null} */
    _form: HTMLFormElement | null;
    _linkRequest: number;
    /** @type {AbortController | null} */
    _linkRequestController: AbortController | null;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    _resetTimer: ReturnType<typeof setTimeout> | undefined;
    _resetPending: boolean;
    _disposed: boolean;
    _sourceWasHidden: boolean;
    /** @type {{ label: HTMLLabelElement, id: string }[]} */
    _generatedLabelIds: {
        label: HTMLLabelElement;
        id: string;
    }[];
    _dispatchingSource: boolean;
    _settingEditor: boolean;
    _focusValue: string;
    _focusSession: boolean;
    _canUndo: boolean;
    _canRedo: boolean;
    _composing: boolean;
    /** @type {AbortController | null} */
    _suggestionAbort: AbortController | null;
    /** @type {{ node: Node, start: number, query: string, provider: SuggestionProvider } | null} */
    _suggestionKey: {
        node: Node;
        start: number;
        query: string;
        provider: SuggestionProvider;
    } | null;
    /** @type {ActiveSuggestionContext | null} */
    _suggestionContext: ActiveSuggestionContext | null;
    /** @type {any[]} */
    _suggestionItems: any[];
    /** @type {SuggestionProvider | null} */
    _suggestionProvider: SuggestionProvider | null;
    _activeSuggestion: number;
    /** @type {(() => void) | null} */
    _stopSuggestionAutoUpdate: (() => void) | null;
    /** @type {LinkPanel | null} */
    linkPanel: LinkPanel | null;
    shell: HTMLDivElement;
    toolbar: HTMLDivElement;
    surface: HTMLDivElement;
    /**
     * Advanced access to the underlying Squire instance (see README "Advanced: Squire access").
     * Destroyed by dispose().
     * @type {Squire}
     */
    squire: Squire;
    suggestionPopup: HTMLDivElement;
    /** @type {MutationObserver} */
    _sourceObserver: MutationObserver;
    /**
     * @param {HTMLTextAreaElement} source
     * @param {RichTextOptions} [options]
     */
    constructor(source: HTMLTextAreaElement, options?: RichTextOptions);
    /** @returns {string} */
    get value(): string;
    /**
     * Disabled directly or through an ancestor `<fieldset disabled>`.
     * @returns {boolean}
     */
    get disabled(): boolean;
    /** @returns {boolean} */
    get editable(): boolean;
    focus(): void;
    /**
     * Re-read the textarea's document context (form, labels, ancestor fieldsets) after it moved in the DOM.
     * `<rich-text>` calls this when it is reconnected.
     * @returns {this}
     */
    refresh(): this;
    /** Pull an externally changed textarea value into Squire. */
    sync(): this;
    /**
     * @param {string} html
     * @returns {this}
     */
    setHTML(html: string): this;
    /** @returns {string} */
    getHTML(): string;
    /**
     * Mentions in document order. Duplicates are preserved intentionally.
     * @returns {{ type: string, id: string, label: string }[]}
     */
    getMentions(): {
        type: string;
        id: string;
        label: string;
    }[];
    /**
     * Insert a structured, atomic mention at the current selection.
     * @param {{ id: string, label: string, type?: string }} mention
     * @returns {this}
     */
    insertMention(mention: {
        id: string;
        label: string;
        type?: string;
    }): this;
    /** Tear down generated UI and restore the source textarea. Safe to call more than once. */
    dispose(): void;
    _bind(): void;
    /** Subscriptions that depend on where the textarea sits: its form, its labels, its ancestor fieldsets. */
    _bindContext(): void;
    /**
     * Single entry point for DOM and Squire listeners. Squire events are fresh CustomEvents that are never
     * dispatched, so they are the only ones without a currentTarget.
     * @param {Event} event
     */
    handleEvent(event: Event): void;
    /** @param {Event} event */
    _onSquireEvent(event: Event): void;
    /** @param {Event} event */
    _onShellEvent(event: Event): void;
    _finishFocusSession(): void;
    /** @param {Event} event */
    _onSourceEvent(event: Event): void;
    /** @param {Event} event */
    _onFormReset(event: Event): void;
    /** @param {Event} event */
    _onLabelClick(event: Event): void;
    /** @param {Event} event */
    _onDocumentPointerdown(event: Event): void;
    _buildToolbar(): void;
    /**
     * @param {string[]} commands
     * @returns {HTMLDivElement | null}
     */
    _buildToolbarGroup(commands: string[]): HTMLDivElement | null;
    /** @returns {HTMLButtonElement[]} */
    _enabledToolbarButtons(): HTMLButtonElement[];
    /** @param {HTMLButtonElement | null} [preferred] */
    _syncToolbarTabStops(preferred?: HTMLButtonElement | null): void;
    /** @param {EventTarget | null} target */
    _rememberToolbarButton(target: EventTarget | null): void;
    /** @param {KeyboardEvent} event */
    _onToolbarKeydown(event: KeyboardEvent): void;
    /** @param {Event} event */
    _onToolbarClick(event: Event): Promise<void>;
    /** @param {string} command */
    _executeCommand(command: string): Promise<void>;
    _cancelLinkRequest(): void;
    _ensureLinkPanel(): void;
    /**
     * Default asynchronous link UI. The answer still goes through the same stale-request and href policy as a
     * custom `requestLink` integration.
     * @param {LinkRequestContext} context
     * @returns {Promise<LinkRequestResult | null>}
     */
    _requestLinkWithPanel(context: LinkRequestContext): Promise<LinkRequestResult | null>;
    _toggleLink(): Promise<void>;
    _updateToolbarState(): void;
    /** @param {string} html */
    _setEditorHTML(html: string): void;
    /** @param {boolean} dispatchInput */
    _syncFromEditor(dispatchInput: boolean): void;
    /**
     * The vocabulary has no inline styles, but anything that restyles the live editor (browser extensions,
     * test harnesses hiding the caret) writes `style` into it. That must never reach the form value.
     * Squire also creates hard-coded DIV blocks (list edits, line fixes) whatever its `blockTag`: they are
     * paragraphs in the value.
     * @returns {string}
     */
    _serialize(): string;
    /** @param {string} type */
    _dispatchSource(type: string): void;
    _copyAccessibility(): void;
    _syncEditableState(): void;
    /**
     * Squire observes attribute mutations on its root and reports them as document edits (input event,
     * undo state). Component state attributes are therefore written outside its observer, and only when
     * they actually change; otherwise every write would trigger an input that writes again.
     * @param {Record<string, string | null>} attributes
     */
    _setSurfaceAttributes(attributes: Record<string, string | null>): void;
    /** Squire ships shortcuts for tags outside the default vocabulary (underline, strike, sub/sup, code). */
    _restrictShortcuts(): void;
    /**
     * Squire auto-links typed and pasted URLs without going through the sanitizer, and its pattern also
     * matches `ftp://`. Restrict it to http(s)/www/bare domains and e-mail addresses (mailto:), which are all
     * inside the link policy. An unrecognised pattern (a future Squire) disables detection instead.
     */
    _restrictLinkDetection(): void;
    /**
     * The popover lives in the shell, outside the Squire surface: it inherits the instance's theme tokens and
     * stays in the interactive subtree of a modal `<dialog>`. As a popover it renders in the top layer, so the
     * shell's clipping does not apply.
     * @returns {HTMLDivElement}
     */
    _createSuggestionPopup(): HTMLDivElement;
    /** @param {KeyboardEvent} event */
    _onEditorKeydown(event: KeyboardEvent): void;
    /**
     * Files are never inserted into the value (no images, no base64): a paste or drop that carries files and no
     * text is handed to the application, which owns attachments. A paste with text (Word/Excel also put an image
     * rendering on the clipboard) stays a text paste.
     * @param {ClipboardEvent | DragEvent} event
     * @returns {boolean} whether the event was taken
     */
    _handOverFiles(event: ClipboardEvent | DragEvent): boolean;
    /**
     * Pasting a lone URL over selected text links that text instead of replacing it. Squire only does this for
     * plain-text clipboards; copying a URL often puts HTML on the clipboard too.
     * @param {ClipboardEvent} event
     */
    _pasteLinkOverSelection(event: ClipboardEvent): void;
    /** Grow a non-collapsed selection so that it never starts or ends inside a mention. */
    _selectWholeMentions(): void;
    /** @param {string} key @returns {boolean} */
    _removeAdjacentMention(key: string): boolean;
    _updateSuggestion(): Promise<void>;
    _renderSuggestions(): void;
    _openSuggestions(): void;
    _positionSuggestion(): void;
    /** @param {number} index */
    _setActiveSuggestion(index: number): void;
    /** @param {number} index */
    _selectSuggestion(index: number): void;
    /** @param {{ id: string, label: string, type?: string }} mention @param {Range} range */
    _insertMention(mention: {
        id: string;
        label: string;
        type?: string;
    }, range: Range): void;
    _closeSuggestions(): void;
    _hideSuggestionRows(): void;
}
//# sourceMappingURL=rich-text.d.ts.map