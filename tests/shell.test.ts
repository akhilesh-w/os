import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { complete, makeShell, runLine, type ShellState } from '../src/lib/shell';
import { HOME, getNode, mkdir, normalize, writeFile, readFile } from '../src/lib/vfs';
import { buildSeedVFS, loadSeedFiles } from '../src/lib/vfsSeed';
import { PROTO_KEYS, segmentArb } from './helpers/arb';
import { assertTree, makeVFS } from './helpers/vfs';

const COMMAND_NAMES = [
  'help', 'pwd', 'whoami', 'hostname', 'date', 'uname', 'uptime', 'echo', 'printf', 'clear',
  'cd', 'ls', 'cat', 'head', 'tail', 'wc', 'grep', 'find', 'tree', 'mkdir', 'touch', 'rm',
  'mv', 'cp', 'ln', 'stat', 'file', 'du', 'df', 'env', 'printenv', 'export', 'unset', 'alias',
  'unalias', 'which', 'type', 'history', 'exit', 'logout', 'reset', 'man', 'open', 'll', 'la', 'l', '..',
];

function freshShell(): ShellState {
  const vfs = makeVFS({ withHome: true });
  mkdir(vfs, HOME + '/docs', { parents: true });
  writeFile(vfs, HOME + '/docs/a.txt', 'alpha\nbeta\ngamma\n');
  writeFile(vfs, HOME + '/notes', 'one two\nthree\n');
  return makeShell(vfs);
}

const tokenArb = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(...COMMAND_NAMES) },
  { weight: 1, arbitrary: fc.constantFrom(...PROTO_KEYS) },
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      '|', ';', '>', '>>', '<', '"', "'", '\\', '#', '$HOME', '${PWD}', '~', '.', '..', '/', '*',
      '-n', '-r', '-rf', '-p', '-l', '-a', '-0', '-1', '-L', '2', 'docs', 'docs/a.txt', 'notes', 'x', '(', '[',
    ),
  },
  { weight: 2, arbitrary: fc.string({ maxLength: 6 }) }
);
const lineArb = fc.oneof(
  fc.array(tokenArb, { minLength: 1, maxLength: 8 }).map(t => t.join(' ')),
  fc.string({ maxLength: 30 })
);

describe('shell: total function (invariant)', () => {
  it('runLine never throws, whatever the user types (sequences of lines on one shell)', () => {
    fc.assert(
      fc.property(fc.array(lineArb, { minLength: 1, maxLength: 6 }), lines => {
        const sh = freshShell();
        for (const line of lines) {
          const out = runLine(line, sh);
          expect(typeof out).toBe('string');
          expect(out).not.toContain('undefined');
        }
      }),
      { numRuns: 2000 }
    );
  });

  it('runLine on the realistic subset (no Object.prototype names) never throws and keeps the VFS a tree', () => {
    const safeToken = tokenArb.filter(t => !(PROTO_KEYS as readonly string[]).includes(t));
    fc.assert(
      fc.property(
        fc.array(fc.array(safeToken, { minLength: 1, maxLength: 8 }).map(t => t.join(' ')), { minLength: 1, maxLength: 6 }),
        lines => {
          const sh = freshShell();
          for (const line of lines) {
            // `mv / x` / `cp -r / x` hit the separately-reported root bug; skip them here.
            if (/^\s*(mv|cp)\b.*\s\/(\s|$)/.test(line)) continue;
            expect(typeof runLine(line, sh)).toBe('string');
            assertTree(sh.vfs);
          }
        }
      ),
      { numRuns: 2000 }
    );
  });

  it('every exit code is a number', () => {
    fc.assert(
      fc.property(lineArb.filter(l => !PROTO_KEYS.some(k => l.includes(k))), line => {
        const sh = freshShell();
        runLine(line, sh);
        expect(Number.isInteger(sh.lastExitCode)).toBe(true);
      }),
      { numRuns: 1000 }
    );
  });
});

describe('shell: cd / pwd', () => {
  it('cd <dir>; pwd prints the normalized absolute path (absolute and relative forms)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.array(segmentArb, { minLength: 1, maxLength: 3 }), { minLength: 1, maxLength: 4 }),
        fc.nat(),
        fc.boolean(),
        (paths, pick, relative) => {
          const sh = freshShell();
          const dirs = paths.map(p => HOME + '/' + p.join('/'));
          for (const d of dirs) mkdir(sh.vfs, d, { parents: true });
          const target = dirs[pick % dirs.length];
          const arg = relative ? target.slice(HOME.length + 1) : target;
          runLine(`cd '${arg}'`, sh);
          expect(sh.lastExitCode).toBe(0);
          expect(runLine('pwd', sh)).toBe(normalize(target) + '\n');
          expect(sh.env.PWD).toBe(sh.vfs.cwd);
          runLine('cd ..', sh);
          expect(runLine('pwd', sh)).toBe(normalize(target + '/..') + '\n');
          runLine('cd', sh);
          expect(sh.vfs.cwd).toBe(HOME);
        }
      ),
      { numRuns: 1000 }
    );
  });

  it('a failed cd never changes cwd', () => {
    fc.assert(
      fc.property(fc.oneof(segmentArb, fc.constant('notes'), fc.constant('docs/a.txt')), name => {
        const sh = freshShell();
        fc.pre(getNode(sh.vfs, HOME + '/' + name)?.type !== 'dir');
        const before = sh.vfs.cwd;
        runLine(`cd '${name}'`, sh);
        expect(sh.lastExitCode).toBe(1);
        expect(sh.vfs.cwd).toBe(before);
      }),
      { numRuns: 500 }
    );
  });
});

describe('shell: quoting', () => {
  it("echo '<s>' prints s verbatim (single quotes are literal)", () => {
    const s = fc
      .string({ minLength: 1, maxLength: 12 })
      .filter(x => !x.includes("'") && !x.startsWith('-'));
    fc.assert(
      fc.property(s, str => {
        const sh = freshShell();
        expect(runLine(`echo '${str}'`, sh)).toBe(str + '\n');
      }),
      { numRuns: 2000 }
    );
  });

  it('echo "<s>" prints s verbatim for s without $ \\ " (double quotes keep spaces)', () => {
    const s = fc
      .string({ minLength: 1, maxLength: 12 })
      .filter(x => !/["\\$]/.test(x) && !x.startsWith('-'));
    fc.assert(
      fc.property(s, str => {
        const sh = freshShell();
        expect(runLine(`echo "${str}"`, sh)).toBe(str + '\n');
      }),
      { numRuns: 1000 }
    );
  });

  it('unclosed quotes are a parse error with exit 2, not an exception', () => {
    fc.assert(
      fc.property(fc.constantFrom('"', "'"), fc.string({ maxLength: 8 }), (q, rest) => {
        fc.pre(!rest.includes(q));
        const sh = freshShell();
        const out = runLine(`echo ${q}${rest}`, sh);
        expect(out.startsWith('bash: unexpected EOF')).toBe(true);
        expect(sh.lastExitCode).toBe(2);
      }),
      { numRuns: 500 }
    );
  });
});

describe('shell: redirection', () => {
  const word = fc.string({ unit: fc.constantFrom(...'abc XYZ123'.split('')), minLength: 1, maxLength: 10 })
    .filter(w => w.trim().length > 0 && !w.startsWith('-'));

  it("echo 'x' > f; echo 'y' >> f; cat f  ==  x\\ny\\n", () => {
    fc.assert(
      // `cat -` legitimately means stdin, so exclude dash-leading names.
      fc.property(word, word, segmentArb.filter(n => !n.startsWith('-')), (x, y, f) => {
        const sh = freshShell();
        fc.pre(!getNode(sh.vfs, HOME + '/' + f));
        runLine(`echo '${x}' > '${f}'`, sh);
        expect(runLine(`cat '${f}'`, sh)).toBe(x + '\n');
        runLine(`echo '${y}' >> '${f}'`, sh);
        expect(runLine(`cat '${f}'`, sh)).toBe(x + '\n' + y + '\n');
        expect(readFile(sh.vfs, HOME + '/' + f)).toBe(x + '\n' + y + '\n');
      }),
      { numRuns: 1000 }
    );
  });

  it('redirecting onto a directory reports an error and leaves the directory intact', () => {
    const sh = freshShell();
    const out = runLine('echo hi > docs', sh);
    expect(out).toContain('Is a directory');
    expect(getNode(sh.vfs, HOME + '/docs')?.type).toBe('dir');
  });
});

describe('shell: head / tail', () => {
  // Non-blank lines: a file holding a single blank line is a separate (tiny)
  // head/tail quirk — `head f` prints '' instead of '\n' — see the test below.
  const linesArb = fc.array(fc.string({ unit: fc.constantFrom('a', 'b', ' '), minLength: 1, maxLength: 4 }).filter(l => l.trim() !== ''), { maxLength: 25 });

  function withFile(lines: string[]): ShellState {
    const sh = freshShell();
    writeFile(sh.vfs, HOME + '/f', lines.map(l => l + '\n').join(''));
    return sh;
  }
  const outLines = (s: string) => (s === '' ? [] : s.replace(/\n$/, '').split('\n'));

  it('head -n k f prints exactly the first min(k, N) lines', () => {
    fc.assert(
      fc.property(linesArb, fc.integer({ min: 0, max: 30 }), (lines, k) => {
        const sh = withFile(lines);
        expect(outLines(runLine(`head -n ${k} f`, sh))).toEqual(lines.slice(0, k));
      }),
      { numRuns: 1000 }
    );
  });

  it('tail -n k f / tail -k f print exactly the last min(k, N) lines', () => {
    fc.assert(
      fc.property(linesArb, fc.integer({ min: 0, max: 30 }), fc.boolean(), (lines, k, short) => {
        const sh = withFile(lines);
        const expected = k === 0 ? [] : lines.slice(-k);
        expect(outLines(runLine(short ? `tail -${k} f` : `tail -n ${k} f`, sh))).toEqual(expected);
      }),
      { numRuns: 1000 }
    );
  });
});

describe('shell: blank-line output', () => {
  it('head/tail of a file whose only line is blank print that blank line', () => {
    for (const cmd of ['head f', 'tail f', 'head -n 1 f']) {
      const sh = freshShell();
      writeFile(sh.vfs, HOME + '/f', '\n');
      expect(runLine(cmd, sh)).toBe('\n');
    }
  });
});

describe('shell: grep -F', () => {
  it('grep -F pat f returns exactly the lines containing pat (in order)', () => {
    const textArb = fc.string({ unit: fc.constantFrom(...'ab.*()[]+? '.split('')), maxLength: 6 });
    fc.assert(
      fc.property(fc.array(textArb, { maxLength: 10 }), textArb.filter(p => p.length > 0 && !p.startsWith('-') && p.trim() === p), (lines, pat) => {
        const sh = freshShell();
        writeFile(sh.vfs, HOME + '/g', lines.map(l => l + '\n').join(''));
        const out = runLine(`grep -F '${pat}' g`, sh);
        const expected = lines.filter(l => l.includes(pat));
        expect(out).toBe(expected.map(l => l + '\n').join(''));
        expect(sh.lastExitCode).toBe(expected.length ? 0 : 1);
      }),
      { numRuns: 1000 }
    );
  });
});

describe('shell: Object.prototype names are ordinary names', () => {
  it('an unknown command name reports "command not found" (127)', () => {
    fc.assert(
      fc.property(fc.oneof(fc.constantFrom(...PROTO_KEYS), fc.string({ unit: fc.constantFrom(...'qzkw'.split('')), minLength: 3, maxLength: 6 })), name => {
        const sh = freshShell();
        let out = '';
        expect(() => (out = runLine(name, sh))).not.toThrow();
        expect(out).toBe(`bash: ${name}: command not found\n`);
        expect(sh.lastExitCode).toBe(127);
      }),
      { numRuns: 300 }
    );
  });

  it('an unset $VAR expands to the empty string', () => {
    fc.assert(
      fc.property(fc.oneof(fc.constantFrom(...PROTO_KEYS.filter(k => /^\w+$/.test(k))), fc.constantFrom('NOPE', 'ZZ')), name => {
        const sh = freshShell();
        expect(runLine(`echo "[$${name}]"`, sh)).toBe('[]\n');
      }),
      { numRuns: 100 }
    );
  });

  it('touch <name>; ls lists it; cat <name> is empty', () => {
    fc.assert(
      fc.property(fc.oneof(segmentArb, fc.constantFrom(...PROTO_KEYS)), name => {
        const sh = freshShell();
        runLine('mkdir /t; cd /t', sh);
        // `./` so names like `-a` are files, not flags (as in any real shell).
        runLine(`touch './${name}'`, sh);
        expect(runLine('ls -a', sh)).toBe(name + '\n');
        expect(runLine(`cat './${name}'`, sh)).toBe('');
      }),
      { numRuns: 300 }
    );
  });
});

describe('shell: no prototype pollution', () => {
  it('no filesystem command can add properties to Object.prototype (e.g. `touch __proto__`) — exhaustive', () => {
    const added: string[] = [];
    for (const cmd of ['touch', 'mkdir', 'mkdir -p', 'cp notes', 'mv notes', 'rm -rf', 'cat', 'ls', 'cd']) {
      for (const name of PROTO_KEYS) {
        const before = new Set(Reflect.ownKeys(Object.prototype));
        runLine(`${cmd} ${name}`, freshShell());
        for (const k of Reflect.ownKeys(Object.prototype)) {
          if (before.has(k)) continue;
          added.push(`${cmd} ${name} → Object.prototype.${String(k)}`);
          delete (Object.prototype as Record<string | symbol, unknown>)[k];
        }
      }
    }
    expect(added).toEqual([]);
  });

  it('mv <file> __proto__ keeps the file listable (no silent data loss)', () => {
    const sh = freshShell();
    runLine('mv notes __proto__', sh);
    expect(runLine('ls', sh)).toContain('__proto__');
  });
});

describe('shell: root moves/copies (cp -r / x, mv / x)', () => {
  it('mv / <path> and cp -r / <path> are rejected and leave a well-formed tree', () => {
    fc.assert(
      fc.property(fc.constantFrom('mv', 'cp -r'), segmentArb, (cmd, name) => {
        const sh = freshShell();
        const out = runLine(`${cmd} / /${name}`, sh);
        expect(out).toMatch(/into itself/);
        assertTree(sh.vfs);
        expect(runLine('ls -l /', sh)).not.toMatch(/Maximum call stack/);
      }),
      { numRuns: 200 }
    );
  });
});

describe('shell: tab completion', () => {
  it('complete() never throws and every match extends the typed prefix', () => {
    fc.assert(
      fc.property(lineArb, input => {
        const sh = freshShell();
        const r = complete(input, sh);
        const tail = input.match(/(\S*)$/)?.[1] ?? '';
        const prefix = tail.slice(tail.lastIndexOf('/') + 1);
        for (const m of r.matches) expect(m.startsWith(prefix)).toBe(true);
        if (r.matches.length === 0) expect(r.replaced).toBe(input);
      }),
      { numRuns: 2000 }
    );
  });
});

describe('regression: CLAUDE.md is no longer seeded into the Terminal VFS (cee3f66)', () => {
  it('no CLAUDE.md / .env / test file anywhere in the full seed, and the seed is a tree', async () => {
    const files = await loadSeedFiles();
    expect(Object.keys(files).length).toBeGreaterThan(20);
    const vfs = buildSeedVFS(files);
    assertTree(vfs);
    const found: string[] = [];
    const walk = (p: string) => {
      const n = getNode(vfs, p)!;
      if (n.type === 'file') return;
      for (const k of Object.keys(n.children)) {
        const c = (p === '/' ? '' : p) + '/' + k;
        if (k.toLowerCase() === 'claude.md' || k.startsWith('.env') || k.includes('.test.')) found.push(c);
        walk(c);
      }
    };
    walk('/');
    expect(found).toEqual([]);
    expect(getNode(vfs, vfs.cwd)?.type).toBe('dir');
  });

  it("vite.config's __VFS_SEED_COUNT__ (SEED_VERSION) equals the number of files actually seeded", async () => {
    // Computed specifier keeps tsc from type-checking vite.config.ts (node:fs types).
    const cfgPath = '../vite.config' + '.ts';
    const cfg = (await import(/* @vite-ignore */ cfgPath)).default as { define?: Record<string, string> };
    const declared = Number(JSON.parse(cfg.define!.__VFS_SEED_COUNT__));
    // Vite's import.meta.glob never matches the importing module itself, so
    // countSeedFiles() (which does count src/lib/vfsSeedData.ts) is exactly one
    // higher. Any other drift means the two file filters disagree.
    expect(declared).toBe(Object.keys(await loadSeedFiles()).length + 1);
  });
});

describe('shell: UI side effects', () => {
  it('regression: printing a form feed is just output — only `clear` asks the UI to wipe scrollback', () => {
    fc.assert(
      fc.property(fc.string(), text => {
        const sh = freshShell();
        writeFile(sh.vfs, HOME + '/f', text + '\x0c');
        runLine('cat f', sh);
        expect(sh.clearRequested ?? false).toBe(false);
      }),
      { numRuns: 200 }
    );
    const sh = freshShell();
    runLine('clear', sh);
    expect(sh.clearRequested).toBe(true);
  });

  it('`reset` requests a reseed without leaking a marker into the environment', () => {
    const sh = freshShell();
    runLine('reset', sh);
    expect(sh.resetRequested).toBe(true);
    expect(runLine('env', sh)).not.toMatch(/__RESET__/);
  });
});
