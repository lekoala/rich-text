export type LinkEditResult = {
    href: string;
    text?: string;
    target?: "_self" | "_blank";
};
export type LinkEditEditor = {
    saveUndoState: (range: Range) => void;
    setSelection: (range: Range) => void;
    makeLink: (href: string, attributes?: Record<string, string>) => void;
    insertHTML: (html: string) => void;
    insertElement: (element: Element) => void;
};
/**
 * Small document-editing helpers for links. Creation intentionally delegates selection, block and undo behavior
 * to Squire's public API; direct DOM mutation is reserved for editing an existing anchor in place.
 *
 * @typedef {Object} LinkEditResult
 * @property {string} href
 * @property {string} [text]
 * @property {"_self" | "_blank"} [target]
 *
 * @typedef {Object} LinkEditEditor
 * @property {(range: Range) => void} saveUndoState
 * @property {(range: Range) => void} setSelection
 * @property {(href: string, attributes?: Record<string, string>) => void} makeLink
 * @property {(html: string) => void} insertHTML
 * @property {(element: Element) => void} insertElement
 */
/**
 * The existing link edited as a whole, or null when the selection creates independent link content.
 * @param {Range} range
 * @returns {HTMLAnchorElement | null}
 */
export declare function editedLinkForRange(range: Range): HTMLAnchorElement | null;
/**
 * Mentions are atomic application entities. Squire does not know their invariant, so creation over a mention is
 * rejected by callers instead of letting its text-node format walker inside the non-editable element.
 * @param {Range} range
 * @returns {boolean}
 */
export declare function selectionIncludesMention(range: Range): boolean;
/**
 * Serialize the requested target enough to detect content or attribute changes that leave the live range's
 * boundary nodes alive. Boundary container text is included because a collapsed range has an empty clone.
 * @param {Range} range
 * @param {HTMLAnchorElement | null} link
 * @returns {string}
 */
export declare function linkTargetFingerprint(range: Range, link: HTMLAnchorElement | null): string;
/**
 * Apply a link insertion/edit through Squire wherever possible.
 * @param {LinkEditEditor} editor
 * @param {LinkEditResult} result already normalized and validated
 * @param {Range} range live selection captured with the edit intent
 * @param {HTMLElement} root editable surface
 * @param {HTMLAnchorElement | null} link existing link edited as a whole
 */
export declare function applyLinkEdit(editor: LinkEditEditor, result: LinkEditResult, range: Range, root: HTMLElement, link: HTMLAnchorElement | null): void;
//# sourceMappingURL=link-edit.d.ts.map