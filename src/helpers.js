/** `|` separates toolbar groups. */
export const TOOLBAR_SEPARATOR = "|";

/** `||` moves the following toolbar groups to the inline end. */
export const TOOLBAR_END_SEPARATOR = "||";

export const DEFAULT_TOOLBAR = [
  "bold",
  "italic",
  TOOLBAR_SEPARATOR,
  "bullet-list",
  "ordered-list",
  TOOLBAR_SEPARATOR,
  "link",
  "blockquote",
  TOOLBAR_SEPARATOR,
  "undo",
  "redo",
];

const TOOLBAR_COMMANDS = new Set([
  ...DEFAULT_TOOLBAR.filter((entry) => entry !== TOOLBAR_SEPARATOR && entry !== TOOLBAR_END_SEPARATOR),
  "ai",
]);

/**
 * @typedef {Object} SuggestionMatch
 * @property {string} trigger
 * @property {string} query
 * @property {number} start
 */

/**
 * Normalize a toolbar declaration while rejecting unknown commands. `|` starts a new group and `||` moves
 * the following groups to the inline end; empty groups and redundant separators are dropped.
 * @param {string[] | string | null | undefined} value
 * @returns {string[]}
 */
export function normalizeToolbar(value) {
  if (value == null) return [...DEFAULT_TOOLBAR];
  const entries = Array.isArray(value) ? value : (String(value).match(/\|\||\||[^\s,|]+/g) ?? []);
  if (entries.length === 1 && entries[0] === "none") return [];

  /** @type {string[]} */
  const result = [];
  let hasEndSeparator = false;
  for (const entry of entries) {
    if (entry === TOOLBAR_END_SEPARATOR) {
      while (result.at(-1) === TOOLBAR_SEPARATOR) result.pop();
      if (!hasEndSeparator) {
        result.push(entry);
        hasEndSeparator = true;
      }
      continue;
    }
    if (entry === TOOLBAR_SEPARATOR) {
      if (result.length && result.at(-1) !== TOOLBAR_SEPARATOR && result.at(-1) !== TOOLBAR_END_SEPARATOR) {
        result.push(entry);
      }
      continue;
    }
    if (!entry || !TOOLBAR_COMMANDS.has(entry) || result.includes(entry)) continue;
    result.push(entry);
  }
  while (result.at(-1) === TOOLBAR_SEPARATOR || result.at(-1) === TOOLBAR_END_SEPARATOR) result.pop();
  return result;
}

/**
 * Split a normalized toolbar into its inline-start and inline-end groups.
 * @param {string[]} toolbar
 * @returns {{ start: string[][], end: string[][] }}
 */
export function toolbarSections(toolbar) {
  /** @type {string[][]} */
  const start = [[]];
  /** @type {string[][]} */
  const end = [[]];
  let section = start;
  for (const entry of toolbar) {
    if (entry === TOOLBAR_END_SEPARATOR) {
      section = end;
    } else if (entry === TOOLBAR_SEPARATOR) {
      section.push([]);
    } else {
      section.at(-1)?.push(entry);
    }
  }
  return {
    start: start.filter((group) => group.length),
    end: end.filter((group) => group.length),
  };
}

/**
 * Split a normalized toolbar into its groups, in display order.
 * @param {string[]} toolbar
 * @returns {string[][]}
 */
export function toolbarGroups(toolbar) {
  const sections = toolbarSections(toolbar);
  return [...sections.start, ...sections.end];
}

/**
 * Find the active trigger/query in one text node before the caret.
 * Triggers only start at a text boundary; the query itself cannot contain whitespace.
 * @param {string} textBeforeCaret
 * @param {string[]} triggers
 * @returns {SuggestionMatch | null}
 */
export function matchSuggestionText(textBeforeCaret, triggers) {
  let best = null;

  for (const trigger of triggers) {
    if (!trigger) continue;
    const start = textBeforeCaret.lastIndexOf(trigger);
    if (start < 0) continue;
    const before = start === 0 ? "" : textBeforeCaret[start - 1];
    if (before && !/[\s([{]/.test(before)) continue;

    const query = textBeforeCaret.slice(start + trigger.length);
    if (/\s/.test(query)) continue;

    if (!best || start > best.start || (start === best.start && trigger.length > best.trigger.length)) {
      best = { trigger, query, start };
    }
  }

  return best;
}

/**
 * Accept relative/hash URLs and a deliberately small set of schemes.
 * @param {string} href
 * @returns {boolean}
 */
export function isSafeHref(href) {
  const value = String(href ?? "").trim();
  if (!value || /^[\\/]{2}/.test(value)) return false;
  if (value.startsWith("#") || value.startsWith("/") || value.startsWith("./") || value.startsWith("../")) {
    return true;
  }

  try {
    const url = new URL(value, "https://example.invalid/");
    return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol);
  } catch {
    return false;
  }
}

const LINK_REL_TOKENS = ["noopener", "noreferrer", "nofollow", "ugc", "sponsored"];

/**
 * Normalize a link target to the supported vocabulary. `_self` is the absence of a target.
 * @param {string | null | undefined} target
 * @returns {"" | "_blank"}
 */
export function normalizeLinkTarget(target) {
  return target === "_blank" ? "_blank" : "";
}

/**
 * Keep the supported rel tokens in canonical order and protect `_blank` links against reverse tabnabbing.
 * @param {string | null | undefined} rel
 * @param {"" | "_blank"} target
 * @returns {string}
 */
export function normalizeLinkRel(rel, target) {
  const tokens = new Set(
    String(rel ?? "")
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => LINK_REL_TOKENS.includes(token)),
  );
  if (target === "_blank") tokens.add("noopener");
  return LINK_REL_TOKENS.filter((token) => tokens.has(token)).join(" ");
}

/**
 * @param {HTMLElement} root
 * @returns {boolean}
 */
export function isEditorEmpty(root) {
  if (root.querySelector("[data-rt-mention]")) return false;
  return !(root.textContent ?? "").replace(/[\s\u00a0\u200b]+/g, "").length;
}

/**
 * @param {Element} element
 * @returns {{ type: string, id: string, label: string } | null}
 */
export function mentionFromElement(element) {
  if (!(element instanceof HTMLElement) || !element.hasAttribute("data-rt-mention")) return null;
  const type = element.getAttribute("data-rt-mention") || "mention";
  const id = element.getAttribute("data-id") || "";
  return { type, id, label: element.textContent ?? "" };
}
