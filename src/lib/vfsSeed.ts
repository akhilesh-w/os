import {
  HOME,
  emptyDir,
  getNode,
  mkdir,
  writeFile,
  type VFS,
} from './vfs';

const PROJECT_DIR = `${HOME}/site`;

declare const __VFS_SEED_COUNT__: number;

// Counted at build time (vite.config.ts) so a stale stored VFS can be detected
// without loading the seed data itself.
export const SEED_VERSION =
  'v3-' + (typeof __VFS_SEED_COUNT__ === 'number' ? __VFS_SEED_COUNT__ : 0);

export type SeedFiles = Record<string, string>;

export async function loadSeedFiles(): Promise<SeedFiles> {
  const { RAW_SRC, RAW_ROOT } = await import('./vfsSeedData');
  return { ...RAW_SRC, ...RAW_ROOT };
}

/** Adds repo files under ~/site, leaving any path the user already created untouched. */
export function addSeedFiles(vfs: VFS, files: SeedFiles): void {
  for (const [path, content] of Object.entries(files)) {
    const abs = PROJECT_DIR + path;
    if (getNode(vfs, abs)) continue;
    placeFile(vfs, abs, content);
  }
}

function placeFile(vfs: VFS, abs: string, content: string) {
  const segs = abs.split('/').filter(Boolean);
  segs.pop();
  if (segs.length) mkdir(vfs, '/' + segs.join('/'), { parents: true });
  writeFile(vfs, abs, content);
}

const ABOUT_TXT = `Akhilesh Waghmare
Coder, storyteller, explorer of ideas.

This is a virtual filesystem. The files under ~/site/ are the actual
source of this portfolio — they came from the project repo at build
time. Edit them, rm them, redirect into new ones — it all lives in
your browser's localStorage until you 'reset'.

  ~/site         the project repo
  ~/Documents    your stuff
  ~/Desktop      what shows on the desktop

Try:  ls ~/site, cat ~/site/README.md, tree ~/site/src/components
`;

const BASHRC = `# ~/.bashrc — runs on every interactive shell
export PS1='\\u@mac:\\w % '
export EDITOR=pico
alias ll='ls -l'
alias la='ls -a'
alias ..='cd ..'
`;

const BASH_PROFILE = `# ~/.bash_profile
source ~/.bashrc
`;

export function buildSeedVFS(files: SeedFiles = {}): VFS {
  const vfs: VFS = {
    root: emptyDir(),
    cwd: PROJECT_DIR,
    home: HOME,
  };

  mkdir(vfs, '/Users', { parents: true });
  mkdir(vfs, HOME, { parents: true });
  mkdir(vfs, `${HOME}/Documents`, { parents: true });
  mkdir(vfs, `${HOME}/Desktop`, { parents: true });
  mkdir(vfs, `${HOME}/Downloads`, { parents: true });
  mkdir(vfs, '/bin', { parents: true });
  mkdir(vfs, '/etc', { parents: true });
  mkdir(vfs, '/tmp', { parents: true });
  mkdir(vfs, '/var/log', { parents: true });
  mkdir(vfs, PROJECT_DIR, { parents: true });

  writeFile(vfs, `${HOME}/about.txt`, ABOUT_TXT);
  writeFile(vfs, `${HOME}/.bashrc`, BASHRC);
  writeFile(vfs, `${HOME}/.bash_profile`, BASH_PROFILE);
  writeFile(vfs, '/etc/hostname', 'macintosh\n');
  writeFile(
    vfs,
    '/etc/motd',
    'Welcome to Macintosh.\nSystem 7.5.3 — bash 1.0 (akhilesh build)\n'
  );

  addSeedFiles(vfs, files);

  return vfs;
}

export function ensureCwdValid(vfs: VFS): void {
  if (getNode(vfs, vfs.cwd)?.type === 'dir') return;
  vfs.cwd = getNode(vfs, HOME)?.type === 'dir' ? HOME : '/';
}
