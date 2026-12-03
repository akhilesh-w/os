// Helpers for data whose keys or shape we don't control: ids typed by the
// user, and state rehydrated from localStorage written by older builds.

export function hasOwn(o: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, key);
}

/** Id → item map that can't resolve `constructor`, `__proto__`, etc. */
export function indexById<T extends { id: string }>(items: readonly T[]): Record<string, T> {
  const out = Object.create(null) as Record<string, T>;
  for (const item of items) out[item.id] = item;
  return out;
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** zustand persist `merge` that keeps only the persisted fields `pick` accepts. */
export function sanitizedMerge<S>(pick: (persisted: Record<string, unknown>) => Partial<S>) {
  return (persisted: unknown, current: S): S =>
    isRecord(persisted) ? { ...current, ...pick(persisted) } : current;
}
