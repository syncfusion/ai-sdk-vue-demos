import { apisUsedIn } from '../api-catalog';
import { createElement } from '../dom';
import { renderTree } from './file-tree';
import { buildTree, firstFile } from './tree-model';

export interface SourceFile {
  path: string;
  text: string;
}

/** The sample's files, bundled at preparation time by `scripts/prepare-browser.mjs` (the code shown is the code that runs). */
export async function loadSampleSource(folder: string): Promise<SourceFile[]> {
  const { sampleSources } = await import('@sample-browser/source');
  return sampleSources[folder] ?? [];
}

const KEYWORDS = new Set(
  (
    'import export from const let var function return if else for of in while switch case break default ' +
    'new class extends interface type async await try catch finally throw typeof instanceof void as readonly public private ' +
    'true false null undefined this'
  ).split(' ')
);
const TOKEN =
  /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|((?<=[(,=:?!&|{;[]\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\b([A-Za-z_$][\w$]*)\b|(\d+(?:\.\d+)?)/g;

/** Minimal TypeScript highlighting. Built from text nodes only: source text is never parsed as markup. */
export function highlight(code: string): DocumentFragment {
  const out = document.createDocumentFragment();
  let last = 0;
  const span = (cls: string, text: string): void => {
    out.append(createElement('span', { className: cls, text }));
  };
  for (const m of code.matchAll(TOKEN)) {
    const [text, comment, str, word, num] = m;
    const at = m.index ?? 0;
    if (word && !KEYWORDS.has(word)) continue;
    out.append(code.slice(last, at));
    if (comment) span('tok-comment', text);
    else if (str) span('tok-string', text);
    else if (word) span('tok-keyword', text);
    else if (num) span('tok-number', text);
    last = at + text.length;
  }
  out.append(code.slice(last));
  return out;
}

function copyButton(getText: () => string): HTMLButtonElement {
  const button = createElement('button', {
    className: 'source-copy e-btn e-small',
    text: 'Copy file',
    attrs: { type: 'button', 'aria-label': 'Copy file' }
  });
  button.addEventListener('click', () => {
    void navigator.clipboard?.writeText(getText()).then(() => {
      button.textContent = 'Copied';
      setTimeout(() => {
        button.textContent = 'Copy file';
      }, 1500);
    });
  });
  return button;
}

/** Folder tree on the left, selected file's path and highlighted code with a copy button on the right. */
export function renderSourcePanel(files: SourceFile[]): HTMLElement {
  const root = createElement('div', { className: 'source-panel' });
  if (!files.length) {
    root.append(createElement('p', { className: 'pg-empty', text: 'No source files were found for this sample.' }));
    return root;
  }
  const viewer = createElement('div', { className: 'source-viewer' });
  const path = createElement('span', { className: 'source-path' });
  const code = createElement('code', {});
  const gutter = createElement('span', { className: 'source-gutter', attrs: { 'aria-hidden': 'true' } });
  const pre = createElement('pre', { className: 'source-code', attrs: { tabindex: '0' } });
  pre.append(gutter, code);
  const tree = renderTree(buildTree(files), (file) => select(file));
  let current = firstFile(buildTree(files)) ?? files[0];
  const bar = createElement('div', { className: 'source-bar' });
  bar.append(
    path,
    copyButton(() => current.text)
  );
  viewer.append(bar, pre);
  const select = (file: SourceFile): void => {
    current = file;
    tree.select(file);
    path.textContent = file.path.split('/').join(' / ');
    gutter.textContent = file.text
      .split('\n')
      .map((_, i) => i + 1)
      .join('\n');
    code.replaceChildren(highlight(file.text));
  };
  root.append(tree.element, viewer);
  select(current);
  return root;
}

/** Name / Type / Description table of the AI SDK APIs found in the sample's source, linked to the user guide. */
export function renderApiPanel(files: SourceFile[]): HTMLElement {
  const apis = apisUsedIn(files.map((f) => f.text).join('\n'));
  const root = createElement('div', { className: 'api-panel' });
  if (!apis.length) {
    root.append(createElement('p', { className: 'pg-empty', text: 'This sample uses no AI SDK API yet.' }));
    return root;
  }
  const list = createElement('ul', { className: 'api-cards' });
  for (const api of apis) {
    const card = createElement('li', { className: 'api-card' });
    const pkg = /\/api\/([\w-]+)\//.exec(api.url)?.[1];
    card.append(createElement('h3', { className: 'api-card__name', text: api.name }));
    if (pkg)
      card.append(createElement('p', { className: 'api-card__ns', text: `@syncfusion/${pkg} \u00b7 ${api.type}` }));
    card.append(createElement('p', { className: 'api-card__desc', text: api.description }));
    card.append(
      createElement('a', {
        className: 'api-card__link',
        text: 'API reference \u2197',
        attrs: { href: api.url, target: '_blank', rel: 'noopener noreferrer' }
      })
    );
    list.append(card);
  }
  root.append(list);
  return root;
}
