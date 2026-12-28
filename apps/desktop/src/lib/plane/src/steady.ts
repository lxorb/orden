export function steady<T>(read: () => readonly T[]): () => readonly T[] {
  let held: readonly T[] = []
  return () => {
    const now = read()
    if (now.length !== held.length || now.some((one, at) => one !== held[at])) held = now
    return held
  }
}
