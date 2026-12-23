type Hand = (words: string) => Promise<boolean>

export function handing(typed: () => string, cut: (length: number) => void): (hand: Hand) => Promise<boolean> {
  let asked = ''
  let by: Hand
  let going: Promise<boolean> | null = null
  const after = (all: string, words: string) => (all.startsWith(words) ? all.slice(words.length) : all)
  async function each(): Promise<boolean> {
    let ok = false
    while (asked.trim()) {
      const words = asked
      ok = await by(words)
      if (!ok) return false
      asked = after(asked, words)
      if (typed().startsWith(words)) cut(words.length)
    }
    return ok
  }
  return (hand) => {
    asked = typed()
    by = hand
    return (going ??= each().finally(() => (going = null)))
  }
}
