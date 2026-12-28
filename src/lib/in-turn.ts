/** Loads many symbols in parts of `size`, a few parts at a time. */
export async function inTurn<T>(symbols: string[], size: number, load: (part: string[]) => Promise<T>): Promise<T[]> {
  const parts = Array.from({ length: Math.ceil(symbols.length / size) }, (_, i) => symbols.slice(i * size, i * size + size)), out: T[] = [];
  // a few at a time, and once more for a part that failed
  for (let i = 0; i < parts.length; i += 4) out.push(...(await Promise.all(parts.slice(i, i + 4).map((p) => load(p).catch(() => load(p))))));
  return out;
}
