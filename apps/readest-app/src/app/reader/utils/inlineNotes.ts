/**
 * 按语 (para notes): print a note at the end of the paragraph it belongs to,
 * so the following body text flows down instead of the note hiding behind the
 * note bubble.
 *
 * Rules this module keeps, why they matter:
 *   - It never draws highlights. Highlights keep the stock `draw-annotation`
 *     path untouched, so nothing about highlighting changes.
 *   - The block is inserted as the paragraph's *next sibling*, not inside it:
 *     the paragraph's own text nodes and ranges stay byte-identical.
 *   - The node carries `cfi-inert`, which foliate's CFI walker skips together
 *     with its subtree, so bookmarks, progress and annotation anchors do not
 *     shift by one node.
 *   - `content` is written with `textContent`; it is never parsed as HTML.
 *   - The block is `display: block` and part of the flow, which is what pushes
 *     the following text down.
 */

import type { ParaNote } from '@/types/book';
import type { FoliateView } from '@/types/view';

export const PARA_NOTE_CLASS = 'readest-para-note';
export const PARA_NOTE_ID_ATTR = 'data-para-note-id';
const STYLE_ELEMENT_ID = 'readest-para-note-style';
const CLICK_BOUND_ATTR = 'data-para-note-click-bound';

/** Block-level containers that can carry an inserted sibling and grow. */
const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DD',
  'DIV',
  'DL',
  'DT',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TD',
  'TH',
  'TR',
  'UL',
]);

/**
 * The book's own CSS applies to this node (it lives in the book's DOM), so
 * every property that could leak in from the stylesheet is pinned here.
 */
const NOTE_STYLE = `
.${PARA_NOTE_CLASS} {
  display: block;
  margin: 0.25em 0 0.75em 0;
  padding: 0.35em 0.6em;
  border-left: 3px solid currentColor;
  border-radius: 2px;
  font-size: 0.85em;
  line-height: 1.5;
  text-indent: 0;
  opacity: 0.9;
  white-space: pre-wrap;
  word-break: break-word;
  font-style: normal;
  font-weight: normal;
  cursor: pointer;
  -webkit-user-select: text;
  user-select: text;
}
.${PARA_NOTE_CLASS}::before {
  content: attr(data-label) "\\00a0";
  opacity: 0.6;
}
.${PARA_NOTE_CLASS}:hover {
  opacity: 1;
}
`;

const isElement = (node: Node | null | undefined): node is Element =>
  !!node && node.nodeType === Node.ELEMENT_NODE;

/**
 * The block-level ancestor that holds this text.
 *
 * Returns null when there is none (body-level text with no container): the
 * note is then skipped rather than appended to the end of the whole section,
 * which would read as a misplaced floating block.
 */
export const findBlockAncestor = (
  node: Node | null | undefined,
  doc: Document,
): HTMLElement | null => {
  let current: Node | null = node ?? null;
  while (current && current !== doc.body && current !== doc.documentElement) {
    if (isElement(current)) {
      const element = current as HTMLElement;
      if (BLOCK_TAGS.has(element.tagName)) return element;
      const display = doc.defaultView?.getComputedStyle(element).display ?? '';
      if (display && !display.startsWith('inline') && display !== 'contents') return element;
    }
    current = current.parentNode;
  }
  return null;
};

const escapeId = (id: string): string =>
  typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(id)
    : id.replace(/["\\]/g, '\\$&');

const ensureStyle = (doc: Document): void => {
  if (doc.getElementById(STYLE_ELEMENT_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  // The stylesheet is not book content either: keep it out of CFI indexing.
  style.setAttribute('cfi-inert', '');
  style.textContent = NOTE_STYLE;
  (doc.head ?? doc.documentElement).appendChild(style);
};

/** A note that should currently have a block in the flow. */
const isPrintable = (note: ParaNote): boolean =>
  !!note && !note.deletedAt && !!note.cfi && !!note.content && note.content.trim().length > 0;

export const findParaNoteNode = (doc: Document, id: string): HTMLElement | null =>
  doc.querySelector<HTMLElement>(`[${PARA_NOTE_ID_ATTR}="${escapeId(id)}"]`);

/** Reconcile this section's DOM with `notes`: add missing, update edited,
 * remove deleted. Returns how many nodes changed, so the caller can skip a
 * relayout when nothing moved. */
export const syncParaNotes = (
  doc: Document | null | undefined,
  view: FoliateView | null | undefined,
  notes: ParaNote[] | null | undefined,
  label = '按语',
): number => {
  if (!doc || !view || !notes) return 0;

  const wanted = new Map<string, ParaNote>();
  for (const note of notes) {
    if (isPrintable(note)) wanted.set(note.id, note);
  }

  let changed = 0;

  // 1. Drop blocks whose note is gone (deleted, edited away, or another book's).
  doc.querySelectorAll(`[${PARA_NOTE_ID_ATTR}]`).forEach((node) => {
    const id = node.getAttribute(PARA_NOTE_ID_ATTR) ?? '';
    if (!wanted.has(id)) {
      node.remove();
      changed += 1;
    }
  });

  if (wanted.size === 0) return changed;

  // 2. Add the missing ones, refresh the edited ones.
  for (const [id, note] of wanted) {
    const content = note.content.trim();
    const existing = findParaNoteNode(doc, id);
    if (existing) {
      if (existing.textContent !== content) {
        existing.textContent = content;
        changed += 1;
      }
      continue;
    }

    let range: Range | null = null;
    try {
      const resolved = view.resolveCFI(note.cfi);
      range = resolved?.anchor?.(doc) ?? null;
    } catch {
      range = null;
    }
    if (!range) continue;

    const block = findBlockAncestor(range.endContainer ?? range.startContainer, doc);
    const parent = block?.parentNode ?? null;
    // No flow container to grow: skip rather than anchor to <body>.
    if (!block || !parent || block === doc.body) continue;

    ensureStyle(doc);
    const el = doc.createElement('div');
    el.className = PARA_NOTE_CLASS;
    el.setAttribute('cfi-inert', '');
    el.setAttribute(PARA_NOTE_ID_ATTR, id);
    el.setAttribute('data-label', label);
    el.textContent = content;
    // Right after the paragraph: the paragraph itself is untouched, and
    // everything below it moves down by the block's height.
    parent.insertBefore(el, block.nextSibling);
    changed += 1;
  }

  return changed;
};

/** Remove the block of one note (called when its note is deleted). */
export const removeParaNote = (doc: Document, id: string): boolean => {
  const node = findParaNoteNode(doc, id);
  if (!node) return false;
  node.remove();
  return true;
};

/**
 * Make the printed blocks clickable so tapping one opens its editor.
 *
 * The listener is registered in the capture phase on the section document:
 * the reader installs its own pointer/selection handlers there, and without
 * capture a tap on the block would be consumed as "tap on empty space" and
 * dismiss the selection before the block ever sees it.
 *
 * Bound once per document (the marker lives on documentElement) because the
 * `load` event can fire more than once for the same section.
 */
export const bindParaNoteClicks = (
  doc: Document,
  onActivate: (id: string, rect: DOMRect) => void,
): (() => void) => {
  if (doc.documentElement.hasAttribute(CLICK_BOUND_ATTR)) return () => {};
  doc.documentElement.setAttribute(CLICK_BOUND_ATTR, '');

  const handler = (event: Event) => {
    const target = event.target as Element | null;
    const block =
      target && typeof target.closest === 'function'
        ? target.closest<HTMLElement>(`[${PARA_NOTE_ID_ATTR}]`)
        : null;
    if (!block) return;
    event.preventDefault();
    event.stopPropagation();
    const id = block.getAttribute(PARA_NOTE_ID_ATTR) ?? '';
    if (id) onActivate(id, block.getBoundingClientRect());
  };

  doc.addEventListener('click', handler, true);
  return () => {
    doc.removeEventListener('click', handler, true);
    doc.documentElement.removeAttribute(CLICK_BOUND_ATTR);
  };
};
