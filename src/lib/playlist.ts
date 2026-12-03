/** Next index for a playlist (iPod and Videos) honoring shuffle/repeat; -1 means stop. */
export function nextIndex(
  current: number,
  count: number,
  shuffle: boolean,
  repeat: boolean
): number {
  if (count <= 0) return -1;
  if (shuffle && count > 1) {
    let n = current;
    while (n === current) n = Math.floor(Math.random() * count);
    return n;
  }
  if (current + 1 < count) return current + 1;
  return repeat ? 0 : -1;
}
