import { beforeEach, describe, expect, it } from 'vitest';
import {
  PARA_NOTE_CLASS,
  PARA_NOTE_ID_ATTR,
  bindParaNoteClicks,
  findParaNoteNode,
  syncParaNotes,
} from '@/app/reader/utils/inlineNotes';
import type { ParaNote } from '@/types/book';
import type { FoliateView } from '@/types/view';

const makeNote = (over: Partial<ParaNote> = {}): ParaNote => ({
  id: 'para-1',
  cfi: 'epubcfi(/6/4!/4/2/1:0)',
  text: 'world',
  content: '这是按语',
  createdAt: 1,
  updatedAt: 2,
  ...over,
});

const makeDoc = () => {
  const doc = document.implementation.createHTMLDocument('para-note-test');
  doc.body.innerHTML =
    '<p id="p1">Hello <em>world</em> again</p><p id="p2">Next paragraph</p>';
  return doc;
};

const rangeIn = (doc: Document) => {
  const paragraph = doc.getElementById('p1')!;
  const textNode = paragraph.firstChild!;
  const range = doc.createRange();
  range.setStart(textNode, 0);
  range.setEnd(textNode, 5);
  return range;
};

/** The view only has to resolve a CFI into a range inside a section. */
const makeView = () =>
  ({
    resolveCFI: () => ({
      index: 0,
      anchor: (target: Document) => (target.getElementById('p1') ? rangeIn(target) : null),
    }),
  }) as unknown as FoliateView;

describe('para notes', () => {
  let doc: Document;
  let view: FoliateView;

  beforeEach(() => {
    doc = makeDoc();
    view = makeView();
  });

  it('把按语插在段落后面：段落本身不动，后面的正文顺延', () => {
    const changed = syncParaNotes(doc, view, [makeNote()]);

    expect(changed).toBe(1);
    const node = findParaNoteNode(doc, 'para-1')!;
    expect(node.className).toBe(PARA_NOTE_CLASS);
    expect(node.textContent).toBe('这是按语');
    // 插在段落之后，而不是塞进段落内部 —— 段落自己的文本节点和 Range 不动
    expect(node.parentElement).toBe(doc.body);
    expect(node.previousElementSibling?.id).toBe('p1');
    expect(node.nextElementSibling?.id).toBe('p2');
    // cfi-inert 是整件事的关键：有它才不会打乱 CFI 索引
    expect(node.hasAttribute('cfi-inert')).toBe(true);
    expect(node.getAttribute(PARA_NOTE_ID_ATTR)).toBe('para-1');
  });

  it('重复调用是幂等的，不会插第二个块', () => {
    syncParaNotes(doc, view, [makeNote()]);
    const second = syncParaNotes(doc, view, [makeNote()]);

    expect(second).toBe(0);
    expect(doc.querySelectorAll(`[${PARA_NOTE_ID_ATTR}]`).length).toBe(1);
  });

  it('按语内容改了就原地更新，不新增块', () => {
    syncParaNotes(doc, view, [makeNote()]);
    const changed = syncParaNotes(doc, view, [makeNote({ content: '改过的按语' })]);

    expect(changed).toBe(1);
    expect(findParaNoteNode(doc, 'para-1')!.textContent).toBe('改过的按语');
    expect(doc.querySelectorAll(`[${PARA_NOTE_ID_ATTR}]`).length).toBe(1);
  });

  it('空内容 / 已删除的按语不插块', () => {
    expect(syncParaNotes(doc, view, [makeNote({ content: '   ' })])).toBe(0);
    expect(syncParaNotes(doc, view, [makeNote({ deletedAt: 3 })])).toBe(0);
    expect(syncParaNotes(doc, view, [])).toBe(0);
    expect(doc.querySelectorAll(`[${PARA_NOTE_ID_ATTR}]`).length).toBe(0);
  });

  it('删掉按语后下一次同步会把块移除', () => {
    syncParaNotes(doc, view, [makeNote(), makeNote({ id: 'para-2' })]);
    expect(doc.querySelectorAll(`[${PARA_NOTE_ID_ATTR}]`).length).toBe(2);

    const changed = syncParaNotes(doc, view, [makeNote({ id: 'para-2' })]);

    expect(changed).toBe(1);
    expect(findParaNoteNode(doc, 'para-1')).toBeNull();
    expect(findParaNoteNode(doc, 'para-2')).not.toBeNull();
  });

  it('样式表只注入一次', () => {
    syncParaNotes(doc, view, [makeNote(), makeNote({ id: 'para-2' })]);

    expect(doc.querySelectorAll('#readest-para-note-style').length).toBe(1);
  });

  it('正文裸挂在 body 下时不插（宁可这次不显示，也不挂到 body 末尾）', () => {
    const bare = document.implementation.createHTMLDocument('bare');
    bare.body.textContent = 'bare text without a block wrapper';
    const range = bare.createRange();
    range.selectNodeContents(bare.body.firstChild!);
    const bareView = {
      resolveCFI: () => ({ index: 0, anchor: () => range }),
    } as unknown as FoliateView;

    expect(syncParaNotes(bare, bareView, [makeNote()])).toBe(0);
    expect(bare.querySelectorAll(`[${PARA_NOTE_ID_ATTR}]`).length).toBe(0);
  });

  it('CFI 解析不出范围（属于别的章节）时跳过', () => {
    const otherView = {
      resolveCFI: () => ({ index: 1, anchor: () => null }),
    } as unknown as FoliateView;

    expect(syncParaNotes(doc, otherView, [makeNote()])).toBe(0);
    expect(doc.querySelectorAll(`[${PARA_NOTE_ID_ATTR}]`).length).toBe(0);
  });

  it('点击按语块会回调 id，并阻断冒泡', () => {
    syncParaNotes(doc, view, [makeNote()]);

    const activated: string[] = [];
    let bubbledToBody = false;
    doc.body.addEventListener('click', () => {
      bubbledToBody = true;
    });
    bindParaNoteClicks(doc, (id) => activated.push(id));

    findParaNoteNode(doc, 'para-1')!.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    );

    expect(activated).toEqual(['para-1']);
    expect(bubbledToBody).toBe(false);
  });

  it('点正文不会触发按语回调', () => {
    syncParaNotes(doc, view, [makeNote()]);

    let called = 0;
    bindParaNoteClicks(doc, () => called++);
    doc.getElementById('p2')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(called).toBe(0);
  });

  it('同一个 document 只绑一次点击', () => {
    let called = 0;
    bindParaNoteClicks(doc, () => called++);
    bindParaNoteClicks(doc, () => called++);
    syncParaNotes(doc, view, [makeNote()]);

    findParaNoteNode(doc, 'para-1')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(called).toBe(1);
  });
});
