const WORD_START = /[\s\-./]/;

/** Spotlight ranking: exact > prefix > word-start > substring > subsequence; -1 = no match. */
export function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  const t = text.toLowerCase();
  if (t === q) return 1000;
  if (t.startsWith(q)) return 700;
  for (let i = t.indexOf(q); i !== -1; i = t.indexOf(q, i + 1)) {
    if (WORD_START.test(t[i - 1])) return 400;
  }
  if (t.includes(q)) return 200;
  let qi = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) qi++;
  }
  return qi === q.length ? 50 : -1;
}
