import { createElement } from '../dom';
import type { SourceFile } from './sample-tabs';
import type { TreeNode } from './tree-model';

/** Folder tree. Directories toggle open and closed; files call `onSelect`. Built from text nodes only. */
export function renderTree(
  root: TreeNode,
  onSelect: (file: SourceFile) => void
): { element: HTMLElement; select(file: SourceFile): void } {
  const fileButtons = new Map<SourceFile, HTMLButtonElement>();

  const build = (nodes: TreeNode[]): HTMLUListElement => {
    const list = createElement('ul', { className: 'file-tree__list' });
    for (const node of nodes) {
      const item = createElement('li', { className: 'file-tree__item' });
      if (node.file) {
        const file = node.file;
        const button = createElement('button', {
          className: 'file-tree__row file-tree__file',
          attrs: { type: 'button', title: node.path }
        });
        button.append(createElement('span', { className: 'file-tree__name', text: node.name }));
        button.addEventListener('click', () => onSelect(file));
        fileButtons.set(file, button);
        item.append(button);
      } else {
        const button = createElement('button', {
          className: 'file-tree__row file-tree__dir',
          attrs: { type: 'button', 'aria-expanded': 'true', title: node.path }
        });
        button.append(
          createElement('span', { className: 'file-tree__chevron', attrs: { 'aria-hidden': 'true' } }),
          createElement('span', { className: 'file-tree__name', text: node.name })
        );
        const group = build(node.children);
        button.addEventListener('click', () => {
          const open = button.getAttribute('aria-expanded') !== 'true';
          button.setAttribute('aria-expanded', String(open));
          group.hidden = !open;
        });
        item.append(button, group);
      }
      list.append(item);
    }
    return list;
  };

  const element = createElement('nav', { className: 'file-tree', attrs: { 'aria-label': 'Source files' } });
  element.append(createElement('span', { className: 'file-tree__label', text: 'Sample files' }), build(root.children));
  return {
    element,
    select: (file) => fileButtons.forEach((button, f) => button.setAttribute('aria-current', String(f === file)))
  };
}
