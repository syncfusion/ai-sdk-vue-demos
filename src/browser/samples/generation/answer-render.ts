import { createElement } from '../../dom';

/**
 * A small Markdown renderer for streamed model text: paragraphs, bullet and numbered lists, pipe tables, `#` headings, fenced code blocks (a `mermaid` fence is shown as diagram source), inline
 * code and bold. Every node is built from text, so model output is never parsed as HTML. Unclosed constructs (a code
 * fence that is still arriving) render as far as they have arrived.
 */
const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;

function inline(parent: HTMLElement, text: string): void {
  for (const part of text.split(INLINE)) {
    if (!part) continue;
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`'))
      parent.append(createElement('code', { className: 'gen-code', text: part.slice(1, -1) }));
    else if (part.length > 4 && part.startsWith('**') && part.endsWith('**'))
      parent.append(createElement('strong', { text: part.slice(2, -2) }));
    else parent.append(part);
  }
}

const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

/** Builds a table from a header row and body rows. Cells are text with inline code and bold only. */
function table(rows: string[][]): HTMLElement {
  const wrap = createElement('div', {
    className: 'gen-answer__table-wrap',
    attrs: { tabindex: '0', role: 'region', 'aria-label': 'Table' }
  });
  const t = createElement('table', { className: 'gen-answer__table' });
  const head = createElement('thead');
  const headRow = createElement('tr');
  for (const c of rows[0]) {
    const th = createElement('th', { attrs: { scope: 'col' } });
    inline(th, c);
    headRow.append(th);
  }
  head.append(headRow);
  const body = createElement('tbody');
  for (const r of rows.slice(1)) {
    const tr = createElement('tr');
    for (const c of r) {
      const td = createElement('td');
      inline(td, c);
      tr.append(td);
    }
    body.append(tr);
  }
  t.append(head, body);
  wrap.append(t);
  return wrap;
}

export function renderAnswer(target: HTMLElement, markdown: string): void {
  const blocks: HTMLElement[] = [];
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let paragraph: string[] = [];
  let list: HTMLElement | null = null;
  let listKind = '';
  const flush = (): void => {
    if (paragraph.length) {
      const p = createElement('p', { className: 'gen-answer__p' });
      paragraph.forEach((line, i) => {
        if (i) p.append(document.createElement('br'));
        inline(p, line);
      });
      blocks.push(p);
    }
    paragraph = [];
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      const lang = /^\s*```\s*([\w-]+)/.exec(line)?.[1]?.toLowerCase();
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      const pre = createElement('pre', { className: 'gen-answer__pre', attrs: { tabindex: '0' } });
      if (lang) pre.dataset.lang = lang;
      pre.append(createElement('code', { text: code.join('\n') }));
      blocks.push(pre);
      continue;
    }
    if (TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
      flush();
      const rows = [cells(line)];
      for (i += 2; i < lines.length && TABLE_ROW.test(lines[i]); i++) rows.push(cells(lines[i]));
      i--;
      blocks.push(table(rows));
      continue;
    }
    const heading = /^\s*(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      const h = createElement(`h${heading[1].length + 2}` as 'h3', { className: 'gen-answer__heading' });
      inline(h, heading[2]);
      blocks.push(h);
      continue;
    }
    const item = /^\s*(?:([-*])|(\d+)\.)\s+(.*)$/.exec(line);
    if (item) {
      const kind = item[1] ? 'ul' : 'ol';
      if (paragraph.length) flush();
      if (!list || listKind !== kind) {
        list = createElement(kind, { className: 'gen-answer__list' });
        listKind = kind;
        blocks.push(list);
      }
      const li = createElement('li');
      inline(li, item[3]);
      list.append(li);
    } else if (!line.trim()) flush();
    else {
      if (list) list = null;
      paragraph.push(line);
    }
  }
  flush();
  target.replaceChildren(...blocks);
}
