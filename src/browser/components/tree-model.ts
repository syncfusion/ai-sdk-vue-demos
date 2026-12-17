import type { SourceFile } from './sample-tabs';

export interface TreeNode {
  name: string;
  /** Full path; for a file it is the file's own path. */
  path: string;
  children: TreeNode[];
  file?: SourceFile;
}

/** The first file in tree order (directories first), which is the one the Source tab shows first. */
export function firstFile(node: TreeNode): SourceFile | undefined {
  for (const child of node.children) {
    const found = child.file ?? firstFile(child);
    if (found) return found;
  }
  return undefined;
}

/** Builds the folder tree of `files`: directories before files, each group sorted by name. */
export function buildTree(files: SourceFile[]): TreeNode {
  const root: TreeNode = { name: '', path: '', children: [] };
  for (const file of files) {
    const parts = file.path.split('/');
    let node = root;
    parts.forEach((name, i) => {
      const path = parts.slice(0, i + 1).join('/');
      const isFile = i === parts.length - 1;
      let child = node.children.find((c) => c.path === path);
      if (!child) {
        child = isFile ? { name, path, children: [], file } : { name, path, children: [] };
        node.children.push(child);
      }
      node = child;
    });
  }
  const sort = (node: TreeNode): void => {
    node.children.sort((a, b) => Number(Boolean(a.file)) - Number(Boolean(b.file)) || a.name.localeCompare(b.name));
    node.children.forEach(sort);
  };
  sort(root);
  return root;
}
