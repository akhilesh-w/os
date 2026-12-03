export interface Project {
  name: string;
  url: string;
  /** Spotlight subtitle. */
  detail: string;
  /** Finder Kind / Size columns. */
  kind: string;
  size: string;
  icon: 'folder' | 'document';
}

export const PROJECTS: Project[] = [
  { name: 'akhileshw.xyz', url: 'https://akhileshw.xyz', detail: 'Personal site', kind: 'website', size: '124K', icon: 'folder' },
  { name: 'dotfiles', url: 'https://github.com/akhilesh-w/dotfiles', detail: 'Arch Linux config', kind: 'repo', size: '18K', icon: 'folder' },
  { name: 'log', url: 'https://github.com/akhilesh-w/log', detail: 'Notebook', kind: 'notebook', size: '8K', icon: 'document' },
  { name: 'sites', url: 'https://github.com/akhilesh-w/sites', detail: 'Garden of projects', kind: 'repo', size: '32K', icon: 'folder' },
  { name: 'gemini-design-plugin', url: 'https://github.com/akhilesh-w/gemini-design-plugin', detail: 'Gemini CLI plugin', kind: 'plugin', size: '46K', icon: 'folder' },
  { name: 'epoch', url: 'https://github.com/akhilesh-w/epoch', detail: 'Goal tracking app', kind: 'app', size: '54K', icon: 'folder' },
];
