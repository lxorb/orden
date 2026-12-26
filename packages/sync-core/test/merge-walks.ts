import { Random } from './sim/random'

export const KINDS = ['daily', 'enter', 'near', 'edit', 'join', 'both', 'wrap', 'plain', 'matter'] as const
export type Kind = (typeof KINDS)[number]
export type Fault = 'lost' | 'matter' | 'fence' | 'twice' | 'order' | 'stray' | 'broken' | 'split' | 'back' | 'glued'
interface Line {
  mark: string
  words: string[]
  from: readonly number[]
}
export interface Three {
  texts: readonly [string, string, string]
  lines: readonly Line[]
  sides: readonly [readonly Line[], readonly Line[]]
}
type Act = (lines: Line[]) => void
const FENCE = '```'
const ROW = '| '
const bare = (mark: string): Line => ({ mark, words: [], from: [] })
const shown = ({ mark, words }: Omit<Line, 'from'>) =>
  mark === ROW ? `${ROW}${words.join(' | ')} |` : mark + words.join(' ')
const textOf = (lines: readonly Line[]) => `${lines.map(shown).join('\n')}\n`

export function threeOf(kind: Kind, seed: number): Three {
  const random = new Random(seed)
  const one = <T>(...list: readonly T[]): T => list[random.int(list.length)] as T
  const used = new Set<string>()
  const word = (): string => {
    const made = Array.from({ length: random.between(2, 7) }, () => String.fromCharCode(97 + random.int(26))).join('')
    if (used.has(made)) return word()
    used.add(made)
    return made
  }
  const line = (mark: string, size = kind === 'near' ? random.between(1, 4) : random.between(2, 6)): Line => ({
    mark,
    words: Array.from({ length: size }, word),
    from: [],
  })
  const some = (least: number, most: number, mark: string, size?: number) =>
    Array.from({ length: random.between(least, most) }, () => line(mark, size))
  const block = (): Line[] => {
    const marks = kind === 'plain' ? ['', '', '- '] : ['', '', '- ', '- [ ] ', '# ', '> ', '    ', ROW, FENCE, '1. ']
    const mark = one(...marks)
    const end = random.chance(0.5) ? [bare('')] : []
    if (mark === FENCE) return [bare(FENCE), ...some(1, 3, ''), bare(FENCE), ...end]
    if (mark !== ROW) return [...some(2, 4, mark), ...end]
    const cells = random.between(2, 3)
    return [line(ROW, cells), bare(`|${' --- |'.repeat(cells)}`), ...some(1, 3, ROW, cells), ...end]
  }
  const matter = kind === 'matter' || (kind !== 'plain' && random.chance(1 / 6))
  const base = [
    ...(matter ? [bare('---'), line('title: ', 2), line('tags: ', 1), bare('---')] : []),
    ...Array.from({ length: random.between(1, 4) }, block).flat(),
  ].map((one, row) => ({ ...one, from: [row] }))
  const at = (lines: readonly Line[], among: number) =>
    kind === 'matter' && random.chance(0.6) ? random.between(1, among) : random.int(lines.length)
  const writes: Act = (lines) => {
    const { words } = one(...lines)
    if (!words.length) return
    const place = random.int(words.length)
    if (random.chance(0.67) || words.length < 2) words.splice(random.int(words.length + 1), 0, word())
    else words.splice(place, 1, ...(random.chance(0.5) ? [word()] : []))
  }
  const adds: Act = (lines) => {
    const place = Math.min(at(lines, 3) + random.int(2), lines.length)
    const near = lines[Math.min(place, lines.length - 1)]
    const mark = near?.words.length && near.mark !== ROW && random.chance(0.5) ? near.mark : one('', '- ')
    const code = random.chance(1 / 8)
    lines.splice(place, 0, ...(code ? [bare(FENCE), line(''), bare(FENCE)] : some(1, 2, mark)))
  }
  const drops: Act = (lines) => {
    if (lines.length > 2) lines.splice(random.int(lines.length), random.between(1, 2))
  }
  const breaks: Act = (lines) => {
    const place = random.int(lines.length)
    const { mark = '', words = [], from = [] } = lines[place] ?? {}
    if (words.length < 3) return
    const cut = random.between(1, words.length - 1)
    lines.splice(place, 1, { mark, from, words: words.slice(0, cut) }, { mark, from, words: words.slice(cut) })
  }
  const joins: Act = (lines) => {
    const place = at(lines, 2)
    const first = lines[place]
    if (!first?.words.length) return
    let [end, left] = [place + 1, one(1, 1, 1, 2, 3)]
    const words = [...first.words]
    for (let next = place + 1; left && next < lines.length; next++) {
      const more = lines[next]?.words ?? []
      if (!more.length && lines[next]?.mark && random.chance(0.67)) break
      if (!more.length) continue
      words.push(...more)
      end = next + 1
      left--
    }
    if (end === place + 1) return
    for (let own = one(0, 1, 1, 1, 2); own; own--) words.splice(random.int(words.length + 1), 0, word())
    if (random.chance(0.2)) words.splice(random.int(words.length), 1)
    const from = lines.slice(place, end).flatMap((next) => next.from)
    lines.splice(place, end - place, { mark: first.mark, words, from })
  }
  const wraps: Act = (lines) => {
    const place = random.int(lines.length)
    const mark = lines[place]?.mark ?? ''
    const past = lines.findIndex((next, index) => index > place && (next.mark !== mark || !next.words.length))
    const end = Math.min(past < 0 ? lines.length : past, place + 5)
    const words = lines.slice(place, end).flatMap((next) => next.words)
    if (end - place < 2 || !words.length) return
    const wide = random.between(2, 7)
    const from = lines.slice(place, end).flatMap((next) => next.from)
    const rows = Array.from({ length: Math.ceil(words.length / wide) }, (_, row) => ({
      mark,
      from,
      words: words.slice(row * wide, (row + 1) * wide),
    }))
    lines.splice(place, end - place, ...rows)
  }
  const after = (...acts: readonly Act[]) => {
    const lines = base.map((one) => ({ ...one, words: [...one.words] }))
    for (const act of acts) act(lines)
    return lines
  }
  const any = (least: number, most: number, ...acts: readonly Act[]) =>
    Array.from({ length: random.between(least, most) }, () => one(...acts))
  const maybe = (chance: number, act: Act) => (random.chance(chance) ? [act] : [])
  const typing = [writes, writes, adds, adds]
  const both = {
    daily: [...typing, writes, drops],
    enter: [...typing, writes, drops, breaks],
    edit: [...typing, breaks, drops],
  }
  const same = kind === 'daily' || kind === 'enter' || kind === 'edit' ? both[kind] : null
  const other = same ?? (kind === 'both' ? [...typing, joins, breaks, wraps] : typing)
  const changes = (): [Line[], Line[]] => {
    if (kind === 'near') return near()
    const theirs = any(2, 4, ...other)
    if (same) return [after(...any(1, 4, ...same)), after(...theirs)]
    if (kind === 'wrap') return [after(wraps, ...maybe(0.33, writes)), after(...theirs)]
    return [after(joins, ...maybe(0.25, joins), ...maybe(0.25, writes)), after(...theirs)]
  }
  const mended = (was: string): string => {
    const at = random.int(was.length)
    const letter = String.fromCharCode(97 + random.int(26))
    const made = one(
      was.slice(0, at) + letter + was.slice(at),
      was.length > 2 ? was.slice(0, at) + was.slice(at + 1) : was + letter,
      at ? was.slice(0, at - 1) + was.charAt(at) + was.charAt(at - 1) + was.slice(at + 1) : was + letter,
      was.slice(0, at) + letter + was.slice(at + 1),
    )
    if (used.has(made)) return mended(was)
    used.add(made)
    return made
  }
  const near = (): [Line[], Line[]] => {
    const rows = base.flatMap(({ words }, row) => (words.length ? [row] : []))
    const row = one(...rows)
    const place = random.int(base[row]?.words.length ?? 0)
    const mends: Act = (lines) => {
      const words = lines[row]?.words ?? []
      words[place] = mended(words[place] ?? word())
    }
    const beside: Act = (lines) => {
      const words = lines[row]?.words ?? []
      const next = place + 1 < words.length ? place + 1 : place - 1
      if (next < 0 || random.chance(0.5)) words.splice(place + random.int(2), 0, word())
      else words[next] = random.chance(0.5) ? word() : mended(words[next] ?? word())
    }
    return [after(mends, ...maybe(0.33, one(...typing))), after(beside, ...maybe(0.33, one(...typing)))]
  }
  const sides = changes()
  if (random.chance(0.5)) sides.reverse()
  return { texts: [textOf(base), textOf(sides[0]), textOf(sides[1])], lines: base, sides }
}
const WORD = /[a-z]{2,}/g
const wordsOf = (text: string): string[] => text.match(WORD) ?? []
function counted(text: string): (word: string) => number {
  const counts = new Map<string, number>()
  for (const word of wordsOf(text)) counts.set(word, (counts.get(word) ?? 0) + 1)
  return (word) => counts.get(word) ?? 0
}
const hasMatter = (text: string) => /^---\n(?:.*\n)*?---\n/.test(text)
const endsInCode = (text: string) =>
  text.split('\n').reduce((open, line) => (open ? line.trim() !== FENCE : /^\s*```/.test(line)), false)
function turned(local: string, remote: string, out: string): boolean {
  const places = [local, remote, out].map((text) => new Map(wordsOf(text).map((word, at) => [word, at])))
  const all = [...(places[0]?.keys() ?? [])].filter((word) => places.every((held) => held.has(word)))
  const order = (held: ReadonlyMap<string, number>, one: string, other: string) =>
    (held.get(one) ?? 0) < (held.get(other) ?? 0)
  return all.some((one, at) =>
    all.slice(at + 1).some((other) => {
      const [mine, theirs, now] = places.map((held) => order(held, one, other))
      return mine === theirs && now !== mine
    }),
  )
}
function strayed(base: string, side: string, out: string): boolean {
  const [was, now] = [new Set(wordsOf(base)), new Set(wordsOf(out))]
  const rows = out.split('\n').map((line) => new Set(wordsOf(line)))
  return side.split('\n').some((line) => {
    const beside = wordsOf(line).filter((word) => was.has(word) && now.has(word))
    const typed = wordsOf(line).filter((word) => !was.has(word) && now.has(word))
    return (
      beside.length > 0 &&
      typed.some((word) => !rows.some((has) => has.has(word) && beside.some((one) => has.has(one))))
    )
  })
}
function ofOneLine({ lines, sides }: Three, out: string): readonly Fault[] {
  const rows = out.split('\n').map((line) => new Set(wordsOf(line)))
  return lines.flatMap((line, row): Fault[] => {
    const [mine = [], theirs = []] = sides.map((side) => side.filter(({ from }) => from.includes(row)))
    const held = [...mine, ...theirs]
    if (!line.words.length || held.some(({ from }) => from.length > 1) || mine.length > 1 || theirs.length > 1)
      return []
    const words = [...line.words, ...held.flatMap((one) => one.words)]
    const stands = rows.filter((has) => words.some((word) => has.has(word))).length
    const changed = held.filter((one) => shown(one) !== shown(line))
    if (held.length === 2) return changed.length === 2 && stands > 1 ? ['split'] : []
    const cut = changed.some((one) => one.words.every((word) => line.words.includes(word)))
    return cut && stands ? ['back'] : []
  })
}
export function faultsOf(three: Three, out: string): Set<Fault> {
  const [base, local, remote] = three.texts
  const faults = new Set<Fault>(ofOneLine(three, out))
  const known = new Set(three.texts.flatMap((text) => text.split(/\s+/)))
  if (out.split(/\s+/).some((word) => !known.has(word))) faults.add('glued')
  const [was, mine, theirs, now] = [counted(base), counted(local), counted(remote), counted(out)]
  for (const word of new Set(wordsOf(base + local + remote))) {
    const [before, left, right, held] = [was(word), mine(word), theirs(word), now(word)]
    if (held > Math.max(before, left, right, 1)) faults.add('twice')
    if (held < (left === right ? left : left + right - before)) faults.add('lost')
  }
  const sides = [base, local, remote]
  if (sides.every(hasMatter) && !hasMatter(out)) faults.add('matter')
  if (!sides.some(endsInCode) && endsInCode(out)) faults.add('fence')
  if (turned(local, remote, out)) faults.add('order')
  if ([local, remote].some((side) => strayed(base, side, out))) faults.add('stray')
  const lines = new Set(out.split('\n'))
  const isNew = (line: string) => wordsOf(line).length && wordsOf(line).every((word) => !was(word))
  if ([local, remote].some((side) => side.split('\n').some((line) => isNew(line) && !lines.has(line)))) {
    faults.add('broken')
  }
  return faults
}
