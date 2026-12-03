import { describe, it, expect, beforeEach } from 'vitest';
import fc from 'fast-check';
import {
  HOME,
  VfsError,
  basename,
  copy,
  dirname,
  displayPath,
  getNode,
  loadVFS,
  mkdir,
  move,
  nodeSize,
  normalize,
  readFile,
  resolvePath,
  rm,
  saveVFS,
  touch,
  writeFile,
  type VFS,
} from '../src/lib/vfs';
import { ensureCwdValid } from '../src/lib/vfsSeed';
import { PROTO_KEYS, messyPathArb, segmentArb, smallAbsPathArb } from './helpers/arb';
import { assertTree, listDir, makeVFS, snapshot } from './helpers/vfs';

/** Run a VFS op; VfsError is an allowed outcome, anything else is a bug. */
function attempt(fn: () => void): VfsError | null {
  try {
    fn();
    return null;
  } catch (e) {
    if (e instanceof VfsError) return e;
    throw e;
  }
}

const isTree = (vfs: VFS) => {
  try {
    assertTree(vfs);
    return true;
  } catch {
    return false;
  }
};

const isInsideOrEqual = (p: string, dir: string) =>
  p === dir || p.startsWith(dir === '/' ? '/' : dir + '/');

// ───────────────────────── path algebra ─────────────────────────

describe('vfs path algebra (invariants)', () => {
  it('normalize is idempotent', () => {
    fc.assert(
      fc.property(messyPathArb, p => {
        expect(normalize(normalize(p))).toBe(normalize(p));
      }),
      { numRuns: 2000 }
    );
  });

  it("normalize never yields '..', '.', or '//' segments for absolute paths", () => {
    fc.assert(
      fc.property(messyPathArb, p => {
        const n = normalize('/' + p);
        expect(n.startsWith('/')).toBe(true);
        expect(n.includes('//')).toBe(false);
        const segs = n.split('/').filter(Boolean);
        expect(segs).not.toContain('..');
        expect(segs).not.toContain('.');
        if (n !== '/') expect(n.endsWith('/')).toBe(false);
      }),
      { numRuns: 2000 }
    );
  });

  it('resolvePath always returns a normalized absolute path (cannot escape /)', () => {
    fc.assert(
      fc.property(smallAbsPathArb, messyPathArb, (cwd, p) => {
        const r = resolvePath(cwd, p);
        expect(r.startsWith('/')).toBe(true);
        expect(normalize(r)).toBe(r);
      }),
      { numRuns: 2000 }
    );
  });

  it('dirname/basename reassemble a normalized path', () => {
    fc.assert(
      fc.property(fc.array(segmentArb, { minLength: 1, maxLength: 5 }), segs => {
        const p = '/' + segs.join('/');
        const d = dirname(p);
        expect((d === '/' ? '' : d) + '/' + basename(p)).toBe(p);
      }),
      { numRuns: 1000 }
    );
  });

  it('displayPath ↔ resolvePath round-trip (incl. ~ prefix lookalikes like /Users/akhileshwx)', () => {
    fc.assert(
      fc.property(messyPathArb, raw => {
        const p = normalize('/' + raw);
        const shown = displayPath(p, HOME);
        expect(resolvePath('/', shown, HOME)).toBe(p);
      }),
      { numRuns: 2000 }
    );
  });
});

// ───────────────────────── tree operations ─────────────────────────

type Real = { vfs: VFS };
type Model = Record<string, never>;

class Op implements fc.Command<Model, Real> {
  constructor(private label: string, readonly fn: (vfs: VFS) => void) {}
  check() {
    return true;
  }
  run(_m: Model, r: Real) {
    attempt(() => this.fn(r.vfs));
    assertTree(r.vfs);
    expect(Number.isFinite(nodeSize(r.vfs.root))).toBe(true);
    // Persistence must keep working: JSON round-trip of the tree.
    expect(() => JSON.stringify(r.vfs.root)).not.toThrow();
  }
  toString() {
    return this.label;
  }
}

const opArb = fc.oneof(
  fc.tuple(smallAbsPathArb, fc.boolean()).map(
    ([p, parents]) => new Op(`mkdir(${p}${parents ? ', -p' : ''})`, v => mkdir(v, p, { parents }))
  ),
  fc.tuple(smallAbsPathArb, fc.constantFrom('', 'x', 'hello')).map(
    ([p, c]) => new Op(`write(${p}, ${JSON.stringify(c)})`, v => writeFile(v, p, c))
  ),
  smallAbsPathArb.map(p => new Op(`touch(${p})`, v => touch(v, p))),
  fc.tuple(smallAbsPathArb, fc.boolean(), fc.boolean()).map(
    ([p, r, f]) => new Op(`rm(${p}, r=${r}, f=${f})`, v => rm(v, p, { recursive: r, force: f }))
  ),
  fc.tuple(smallAbsPathArb, smallAbsPathArb).map(
    ([s, d]) => new Op(`copy(${s}, ${d}, -r)`, v => copy(v, s, d, { recursive: true }))
  ),
  fc.tuple(smallAbsPathArb, smallAbsPathArb).map(([s, d]) => new Op(`move(${s}, ${d})`, v => move(v, s, d)))
);

describe('vfs tree invariants under random op sequences (fc.commands)', () => {
  it('stays a tree (no cycles / shared nodes), only throws VfsError, stays JSON-persistable', () => {
    fc.assert(
      fc.property(fc.commands([opArb], { maxCommands: 40 }), cmds => {
        fc.modelRun(() => ({ model: {} as Model, real: { vfs: makeVFS() } }), cmds);
      }),
      { numRuns: 1000 }
    );
  });

  it('getNode agrees with listDir for every reachable directory', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 30 }), ops => {
        const vfs = makeVFS();
        // Stop at the first op that breaks tree-ness (the root-cycle bug, reported
        // by the fc.commands test) — walking a cyclic tree only burns stack.
        for (const op of ops) {
          attempt(() => op.fn(vfs));
          if (!isTree(vfs)) return;
        }
        const walk = (p: string) => {
          const n = getNode(vfs, p)!;
          if (n.type !== 'dir') return;
          for (const name of listDir(vfs, p)) {
            const child = p === '/' ? '/' + name : p + '/' + name;
            expect(getNode(vfs, child)).toBe(n.children[name]);
            walk(child);
          }
        };
        walk('/');
      }),
      { numRuns: 500 }
    );
  });
});

// ─────────────── regression: cp/mv of a dir into itself (uncommitted fix) ───────────────

describe('regression: copy/move of a directory into itself is rejected atomically', () => {
  const treeArb = fc.array(smallAbsPathArb, { minLength: 1, maxLength: 6 });

  for (const [name, op] of [
    ['copy', (v: VFS, s: string, d: string) => copy(v, s, d, { recursive: true })],
    ['move', (v: VFS, s: string, d: string) => move(v, s, d)],
  ] as const) {
    for (const rootSrc of [false, true]) {
      it(`${name}(${rootSrc ? '"/"' : 'non-root dir'}, itself-or-descendant) throws EINVAL and leaves the tree unchanged`, () => {
        fc.assert(
          fc.property(treeArb, smallAbsPathArb, smallAbsPathArb, (dirs, srcRaw, dstRaw) => {
            const vfs = makeVFS();
            for (const d of dirs) mkdir(vfs, d, { parents: true });
            const src = rootSrc ? '/' : srcRaw;
            fc.pre(rootSrc || src !== '/');
            const srcNode = getNode(vfs, src);
            fc.pre(!!srcNode && srcNode.type === 'dir');
            const dst = normalize(src + dstRaw); // always src itself or inside it
            fc.pre(isInsideOrEqual(dst, src));
            const before = snapshot(vfs);
            const e = attempt(() => op(vfs, src, dst));
            expect(e?.code).toBe('EINVAL');
            assertTree(vfs);
            expect(snapshot(vfs)).toEqual(before);
          }),
          { numRuns: 1000 }
        );
      });
    }
  }
});

// ───────────────────────── round-trips ─────────────────────────

describe('vfs round-trips', () => {
  it('writeFile then readFile returns the content (safe names)', () => {
    fc.assert(
      fc.property(fc.array(segmentArb, { minLength: 1, maxLength: 4 }), fc.string(), (segs, content) => {
        const vfs = makeVFS();
        const p = '/' + segs.join('/');
        mkdir(vfs, dirname(p), { parents: true });
        writeFile(vfs, p, content);
        expect(readFile(vfs, p)).toBe(content);
        expect(listDir(vfs, dirname(p))).toContain(basename(p));
      }),
      { numRuns: 1000 }
    );
  });

  it('any legal filename (incl. Object.prototype names) can be created, listed and read back', () => {
    fc.assert(
      fc.property(fc.oneof(segmentArb, fc.constantFrom(...PROTO_KEYS)), fc.boolean(), (name, asDir) => {
        const vfs = makeVFS();
        const p = '/' + name;
        if (asDir) {
          mkdir(vfs, p);
          expect(getNode(vfs, p)?.type).toBe('dir');
        } else {
          touch(vfs, p);
          expect(readFile(vfs, p)).toBe('');
        }
        expect(listDir(vfs, '/')).toEqual([name]);
      }),
      { numRuns: 1000 }
    );
  });

  it('rm of a nonexistent path with force never throws and never changes the tree', () => {
    fc.assert(
      fc.property(fc.array(smallAbsPathArb, { maxLength: 4 }), smallAbsPathArb, (dirs, p) => {
        const vfs = makeVFS();
        for (const d of dirs) mkdir(vfs, d, { parents: true });
        fc.pre(getNode(vfs, p) === null);
        const before = snapshot(vfs);
        rm(vfs, p, { recursive: true, force: true });
        expect(snapshot(vfs)).toEqual(before);
      }),
      { numRuns: 1000 }
    );
  });
});

// ───────────────────────── persistence ─────────────────────────

describe('vfs persistence', () => {
  beforeEach(() => localStorage.clear());

  it('saveVFS → loadVFS round-trips any tree for the same seed version', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 20 }), ops => {
        localStorage.clear();
        const vfs = makeVFS();
        // Stop at the first op that breaks tree-ness (the root-cycle bug, reported
        // by the fc.commands test) — walking a cyclic tree only burns stack.
        for (const op of ops) {
          attempt(() => op.fn(vfs));
          if (!isTree(vfs)) return;
        }
        saveVFS(vfs, 'seed-1');
        const loaded = loadVFS('seed-1');
        expect(loaded).not.toBeNull();
        expect(snapshot({ ...vfs, root: loaded!.root, cwd: loaded!.cwd })).toEqual(snapshot(vfs));
        expect(loadVFS('seed-2')).toBeNull();
      }),
      { numRuns: 300 }
    );
  });

  it('loadVFS on garbage storage returns null or a structurally valid tree', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.anything(),
          fc.record({ root: fc.anything(), cwd: fc.anything() }),
          fc.record({
            root: fc.record({ type: fc.constant('dir'), children: fc.anything() }, { requiredKeys: ['type'] }),
            cwd: fc.string(),
          })
        ),
        garbage => {
          localStorage.clear();
          localStorage.setItem('os.akhileshw.xyz:vfs:seedVersion', 'seed');
          localStorage.setItem('os.akhileshw.xyz:vfs:v2', JSON.stringify(garbage) ?? 'null');
          const loaded = loadVFS('seed');
          if (loaded === null) return;
          const vfs: VFS = { root: loaded.root, cwd: loaded.cwd, home: HOME };
          expect(() => assertTree(vfs)).not.toThrow();
          expect(() => getNode(vfs, '/a/b')).not.toThrow();
        }
      ),
      { numRuns: 1000 }
    );
  });

  it('ensureCwdValid always leaves cwd pointing at an existing directory', () => {
    fc.assert(
      fc.property(
        fc.array(smallAbsPathArb, { maxLength: 4 }),
        fc.oneof(smallAbsPathArb, fc.constant(HOME)),
        fc.boolean(),
        (dirs, cwd, removeHome) => {
          const vfs = makeVFS({ withHome: true });
          for (const d of dirs) mkdir(vfs, d, { parents: true });
          if (removeHome) rm(vfs, HOME, { recursive: true, force: true });
          vfs.cwd = cwd;
          ensureCwdValid(vfs);
          expect(getNode(vfs, vfs.cwd)?.type).toBe('dir');
        }
      ),
      { numRuns: 1000 }
    );
  });
});
