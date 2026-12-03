import { HOME, VfsError, emptyDir, getNode, mkdir, type FSNode, type VFS } from '../../src/lib/vfs';

/** Sorted child names of a directory (the shell's ls order). */
export function listDir(vfs: VFS, abs: string): string[] {
  const n = getNode(vfs, abs);
  if (!n) throw new VfsError('ENOENT', `${abs}: No such file or directory`);
  if (n.type !== 'dir') throw new VfsError('ENOTDIR', `${abs}: Not a directory`);
  return Object.keys(n.children).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

export function makeVFS(opts: { withHome?: boolean } = {}): VFS {
  const vfs: VFS = { root: emptyDir(), cwd: '/', home: HOME };
  if (opts.withHome) {
    mkdir(vfs, HOME, { parents: true });
    vfs.cwd = HOME;
  }
  return vfs;
}

/**
 * Asserts the VFS is a well-formed tree: every reachable node is reached
 * exactly once (no cycles, no shared subtrees), and every node has a valid
 * shape. Throws with the offending path otherwise.
 */
export function assertTree(vfs: VFS): void {
  const seen = new Set<FSNode>();
  const walk = (n: FSNode, path: string) => {
    if (seen.has(n)) throw new Error(`VFS is not a tree: node reachable twice (at ${path})`);
    seen.add(n);
    if (n.type === 'file') {
      if (typeof n.content !== 'string') throw new Error(`bad file content at ${path}`);
      return;
    }
    if (n.type !== 'dir' || typeof n.children !== 'object' || n.children === null) {
      throw new Error(`bad node shape at ${path}`);
    }
    for (const [name, child] of Object.entries(n.children)) {
      if (!name || name.includes('/') || name === '.' || name === '..') {
        throw new Error(`bad child name ${JSON.stringify(name)} under ${path}`);
      }
      walk(child, (path === '/' ? '' : path) + '/' + name);
    }
  };
  walk(vfs.root, '/');
}

/** Canonical, mtime-free snapshot of a (tree-shaped) VFS for equality checks. */
export function snapshot(vfs: VFS): unknown {
  const snap = (n: FSNode): unknown =>
    n.type === 'file'
      ? { f: n.content }
      : Object.fromEntries(
          Object.keys(n.children)
            .sort()
            .map(k => [k, snap(n.children[k])])
        );
  return { root: snap(vfs.root), cwd: vfs.cwd };
}
