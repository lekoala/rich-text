import { normalizeLinkRel, normalizeLinkTarget } from "./helpers.js";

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
export function editedLinkForRange(range) {
  const node =
    range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const link = node?.closest("a") ?? null;
  if (!link) return null;
  if (range.collapsed || (link.contains(range.startContainer) && link.contains(range.endContainer)))
    return link;
  return null;
}

/**
 * Mentions are atomic application entities. Squire does not know their invariant, so creation over a mention is
 * rejected by callers instead of letting its text-node format walker inside the non-editable element.
 * @param {Range} range
 * @returns {boolean}
 */
export function selectionIncludesMention(range) {
  return Boolean(range.cloneContents().querySelector("[data-rt-mention]"));
}

/**
 * Serialize the requested target enough to detect content or attribute changes that leave the live range's
 * boundary nodes alive. Boundary container text is included because a collapsed range has an empty clone.
 * @param {Range} range
 * @param {HTMLAnchorElement | null} link
 * @returns {string}
 */
export function linkTargetFingerprint(range, link) {
  const doc = range.startContainer.ownerDocument ?? document;
  const contents = doc.createElement("div");
  contents.append(range.cloneContents());
  const target = link ? link.outerHTML : contents.innerHTML;
  return [target, range.startContainer.textContent, range.endContainer.textContent].join("\u0000");
}

/**
 * Apply a link insertion/edit through Squire wherever possible.
 * @param {LinkEditEditor} editor
 * @param {LinkEditResult} result already normalized and validated
 * @param {Range} range live selection captured with the edit intent
 * @param {HTMLElement} root editable surface
 * @param {HTMLAnchorElement | null} link existing link edited as a whole
 */
export function applyLinkEdit(editor, result, range, root, link) {
  const doc = root.ownerDocument;
  if (link) {
    editor.saveUndoState(range);
    applyLinkAttributes(link, result.href, result.target, true);
    if (result.text != null) {
      link.textContent = result.text;
      if (link.parentNode) {
        const after = doc.createRange();
        after.setStartAfter(link);
        after.collapse(true);
        editor.setSelection(after);
      }
    }
    return;
  }

  const anchor = doc.createElement("a");
  applyLinkAttributes(anchor, result.href, result.target, false);
  if (range.collapsed) {
    // Squire's collapsed makeLink inserts a display URL with its scheme stripped; the rich-text contract
    // explicitly uses the full href. insertElement is Squire's inline-element insertion path, with an explicit
    // checkpoint because that method does not record one itself.
    anchor.textContent = result.text ?? result.href;
    editor.saveUndoState(range);
    editor.insertElement(anchor);
    return;
  }
  if (result.text != null) {
    anchor.textContent = result.text;
    editor.insertHTML(anchor.outerHTML);
    return;
  }

  const { href: _href, ...attributes } = attributeMap(anchor);
  editor.makeLink(result.href, attributes);
}

/**
 * @param {HTMLAnchorElement} link
 * @param {string} href
 * @param {"_self" | "_blank" | undefined} target
 * @param {boolean} preserveTarget
 */
function applyLinkAttributes(link, href, target, preserveTarget) {
  link.setAttribute("href", href);
  const current = normalizeLinkTarget(link.getAttribute("target"));
  const next = target === undefined ? (preserveTarget ? current : "") : normalizeLinkTarget(target);
  if (next) link.setAttribute("target", next);
  else link.removeAttribute("target");
  const rel = normalizeLinkRel(link.getAttribute("rel"), next);
  if (rel) link.setAttribute("rel", rel);
  else link.removeAttribute("rel");
}

/**
 * @param {HTMLAnchorElement} link
 * @returns {Record<string, string>}
 */
function attributeMap(link) {
  return Object.fromEntries([...link.attributes].map((attribute) => [attribute.name, attribute.value]));
}
