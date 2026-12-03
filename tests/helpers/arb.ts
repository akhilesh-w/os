import fc from 'fast-check';

/** Names that collide with Object.prototype members when used as plain-object keys. */
export const PROTO_KEYS = [
  'constructor',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
  '__proto__',
  '__defineGetter__',
] as const;

/** A single path segment: short, filesystem-safe, never "." or "..". */
export const segmentArb = fc
  .string({ unit: fc.constantFrom(...'abcxyz019._-'.split('')), minLength: 1, maxLength: 6 })
  .filter(s => s !== '.' && s !== '..');

/** Tiny alphabet so random paths collide often (good for VFS op interleavings). */
export const smallSegArb = fc.constantFrom('a', 'b', 'c');

/** Absolute path over the small alphabet, including "/" itself. */
export const smallAbsPathArb = fc
  .array(smallSegArb, { maxLength: 3 })
  .map(segs => '/' + segs.join('/'));

/** Raw path text: mixes ".", "..", empty segments, "~" — for normalize/resolve. */
export const messyPathArb = fc
  .array(fc.constantFrom('a', 'b', '.', '..', '', '~', 'Users', 'akhileshw', 'akhileshwx'), {
    maxLength: 8,
  })
  .chain(segs => fc.boolean().map(abs => (abs ? '/' : '') + segs.join('/')));
