type Hand = (words: string) => Promise<boolean>

export function handing(typed: () => string, cut: (length: number) => void): (hand: Hand) => Promise<boolean> {
  let asked: readonly string[] = []
  let by: Hand
  let going: Promise<boolean> | null = null
  async function each(): Promise<boolean> {
    let ok = false
    for (let words = asked[0]; words !== undefined; words = asked[0]) {
      ok = await by(words)
      asked = ok ? asked.slice(1) : []
      if (ok && typed().startsWith(words)) cut(words.length)
    }
    return ok
  }
  return (hand) => {
    let rest = typed()
    const still: string[] = []
    for (const words of asked) {
      const there = rest.startsWith(words)
      if (!there && still.length) break
      still.push(words)
      if (there) rest = rest.slice(words.length)
    }
    asked = rest.trim() ? [...still, rest] : still
    by = hand
    return (going ??= each().finally(() => (going = null)))
  }
}
