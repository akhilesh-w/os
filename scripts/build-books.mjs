#!/usr/bin/env node
// Builds public/books/<slug>.json from public-domain plain-text editions.
//
//   node scripts/build-books.mjs            # download + build all
//   node scripts/build-books.mjs meditations  # just one slug
//
// Each source is the UTF-8 .txt edition from Project Gutenberg. We keep only
// the text between the START/END markers, drop the edition's front matter
// (title page, contents), split it into chapters at the heading lines listed
// below, and refuse to write anything that still mentions the distributor —
// so the output is the bare public-domain work, which the license permits.
//
// Keep the metadata in sync with CLASSICS in src/lib/books.ts (tests check it).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'books');

// gutenberg.org first; its official mirror when the main site is down.
const SOURCES = id => [
  `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`,
  `https://gutenberg.pglaf.org/cache/epub/${id}/pg${id}.txt`,
];

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const ORDINAL = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth'];

/**
 * heads: chapter heading lines in reading order. `line` must match a whole
 * line exactly (the contents pages indent their entries, so they never match);
 * `skip` drops that many following non-blank lines (subtitles); `title: null`
 * drops the section up to the next heading.
 */
const BOOKS = [
  {
    slug: 'meditations',
    // George Long's translation (1862), published as "The Thoughts of the
    // Emperor Marcus Aurelius Antoninus", with Long's two introductory essays.
    id: 15877,
    title: 'Meditations',
    author: 'Marcus Aurelius',
    year: 180,
    heads: [
      { line: 'BIOGRAPHICAL SKETCH', title: 'Introduction: Biographical Sketch', skip: 2 },
      { line: 'THE PHILOSOPHY', title: 'Introduction: The Philosophy', skip: 2 },
      { line: 'THE THOUGHTS', title: null },
      ...ORDINAL.map((o, i) => ({ line: `${ROMAN[i]}.`, title: `The ${o} Book` })),
      { line: 'INDEXES.', title: null },
    ],
  },
];

async function download(id) {
  let lastErr;
  for (const url of SOURCES(id)) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'build-books/1.0' } });
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !type.startsWith('text/plain')) throw new Error(`${url}: ${res.status} ${type}`);
      return await res.text();
    } catch (err) {
      lastErr = err;
      console.warn(`  ${err.message ?? err}`);
    }
  }
  throw lastErr;
}

/** The work itself: everything between the *** START / *** END markers. */
function body(raw) {
  const lines = raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex(l => /^\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG/i.test(l));
  const end = lines.findIndex(l => /^\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG/i.test(l));
  if (start < 0 || end < 0 || end <= start) throw new Error('START/END markers not found');
  return lines.slice(start + 1, end);
}

function paragraphs(lines) {
  const out = [];
  let block = [];
  const flush = () => {
    if (block.length === 0) return;
    const b = block;
    block = [];
    if (b.every(l => /^\s*\[Illustration[^\]]*\]\s*$/.test(l))) return;
    // Prose is hard-wrapped near 70 columns, so a block whose lines (bar the
    // last) all stop short is verse, a table or a signature: keep its line
    // breaks, and turn relative indentation into em spaces (which survive
    // the reader's `white-space: pre-line`).
    const verse = b.length > 1 && b.slice(0, -1).every(l => l.trim().length <= 55);
    const indentOf = l => l.length - l.trimStart().length;
    const base = Math.min(...b.map(indentOf));
    const text = verse
      ? b
          .map(l => ' '.repeat(Math.min(4, Math.ceil((indentOf(l) - base) / 4))) + l.trim().replace(/\s+/g, ' '))
          .join('\n')
      : b.map(l => l.trim()).join(' ').replace(/\s+/g, ' ');
    const clean = text.replace(/\[Illustration[^\]]*\]/g, '').trim();
    if (clean) out.push(clean);
  };
  for (const l of lines) {
    if (l.trim() === '') flush();
    else block.push(l);
  }
  flush();
  return out;
}

function chapters(book, lines) {
  const found = [];
  let from = 0;
  for (const head of book.heads) {
    const at = lines.findIndex((l, i) => i >= from && l.trimEnd() === head.line && (lines[i - 1] ?? '').trim() === '');
    if (at < 0) throw new Error(`${book.slug}: heading not found: ${head.line}`);
    found.push({ ...head, at });
    from = at + 1;
  }
  return found.flatMap((head, i) => {
    if (head.title === null) return [];
    let start = head.at + 1;
    for (let skipped = 0; skipped < (head.skip ?? 0); start++) if (lines[start].trim() !== '') skipped++;
    const end = i + 1 < found.length ? found[i + 1].at : lines.length;
    const paras = paragraphs(lines.slice(start, end));
    if (paras.length === 0) throw new Error(`${book.slug}: empty chapter ${head.title}`);
    return [{ title: head.title, paragraphs: paras }];
  });
}

async function build(book) {
  console.log(`${book.slug} (#${book.id})`);
  const lines = body(await download(book.id));
  const json = {
    slug: book.slug,
    title: book.title,
    author: book.author,
    year: book.year,
    chapters: chapters(book, lines),
  };
  const text = JSON.stringify(json);
  if (/gutenberg/i.test(text)) throw new Error(`${book.slug}: distributor text survived stripping`);
  const file = join(OUT_DIR, `${book.slug}.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text + '\n');
  const words = json.chapters.reduce((n, c) => n + c.paragraphs.join(' ').split(/\s+/).length, 0);
  console.log(`  ${json.chapters.length} chapters, ${words.toLocaleString('en-US')} words, ${(text.length / 1024).toFixed(0)} KB`);
}

const only = process.argv.slice(2);
for (const book of BOOKS) if (only.length === 0 || only.includes(book.slug)) await build(book);
