import { TEXT } from '@orden/rooms'
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { growth, GROWS_AT_MOST } from '../../../scripts/growth'
import { changes, edited, note } from '../test/markdown'
import { CONTESTED, diverge, excerpt } from './diverge'
import { analyse } from './merge3'
import { mergedOn } from './merged-on'
import { seedUpdate } from './seed'
import { textops } from '@orden/rooms/textops'

const LOCAL_NEWER = { local: 2, remote: 1 }
const REMOTE_NEWER = { local: 1, remote: 2 }
function crdtMerge(base: string, local: string, remote: string): string {
  const seed = seedUpdate('n', 1, base)
  const docs = [local, remote].map((text, index) => {
    const doc = new Y.Doc({ guid: 'n' })
    doc.clientID = index + 10
    Y.applyUpdateV2(doc, seed)
    textops(doc.getText(TEXT), base, text)
    return doc
  })
  const [one, other] = docs as [Y.Doc, Y.Doc]
  Y.applyUpdateV2(one, Y.encodeStateAsUpdateV2(other))
  return one.getText(TEXT).toJSON()
}
function cleanLinesAreWhole(base: string, local: string, remote: string, merge: string) {
  const linesOf = (text: string) => text.split('\n').filter(Boolean)
  const [before, mine, theirs, out] = [base, local, remote, merge].map(linesOf) as [
    string[],
    string[],
    string[],
    string[],
  ]
  const owed = [
    ...mine.filter((line) => !before.includes(line)),
    ...theirs.filter((line) => !before.includes(line)),
    ...before.filter((line) => mine.includes(line) && theirs.includes(line)),
  ]
  return {
    missing: owed.filter((line) => !out.includes(line)),
    extra: out.filter((line) => !owed.includes(line)),
  }
}
function lostTyped(base: string, local: string, remote: string, times: { local: number; remote: number }) {
  const lost: string[] = []
  for (const merged of [undefined, crdtMerge(base, local, remote)]) {
    const result = diverge(base, local, remote, times, merged)
    if (result.resolution === null) continue
    const both = result.settled === 'both'
    const kept = (side: 'local' | 'remote') => both || result.overlaps.some((overlap) => overlap.newer !== side)
    const typed = [...(kept('local') ? [] : [local]), ...(kept('remote') ? [] : [remote])]
      .flatMap((text) => text.split(/\s+/))
      .filter((word) => /^mk\d+z$/.test(word) && !base.split(/\s+/).includes(word))
    lost.push(...typed.filter((word) => !result.resolution?.split(/\s+/).includes(word)))
  }
  return lost
}
describe('diverge loses no typed word it does not keep as a version (lxorb/orden-issues#2049)', () => {
  test.each([
    [
      '# Ideas\n\nA long paragraph about what comes next.\n',
      '# Ideas the mk24z on mk4z plan\n\nA long paragraph ship the mk13z mk3z eggs we about what comes next.\n',
      '# Ideas mk10z\n mk7z plan review\nA long paragraph about what comes next. on mk5z\n',
    ],
    [
      'We ship on Monday after the review.\n\n- milk\n- eggs\n',
      'We ship on Monday after eggs we mk2z the review. milk on mk25z after\n\n- milk\n- eggs\n',
      'We ship on Monday after the review. after mk15z\n- milk\n- eggs\n',
    ],
    ['- milk\n- eggs\n', '- milk mk2z\n- eggs\n', '- mil mk6z review\n- eggs\n'],
  ])('%j', (base, local, remote) => {
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      expect(lostTyped(base, local, remote, times)).toEqual([])
      expect(lostTyped(base, remote, local, times)).toEqual([])
    }
  })
  test('property: words typed and cut on both sides', () => {
    const at = fc.double({ min: 0, max: 1, noNaN: true })
    const step = fc.oneof(
      fc.record({ at, words: fc.array(fc.constantFrom('the', 'plan', 'we', 'milk', 'after'), { maxLength: 3 }) }),
      fc.record({ at, cut: fc.integer({ min: 1, max: 20 }) }),
    )
    const base = fc.constantFrom(
      '# Ideas\n\nA long paragraph about what comes next.\n',
      'We ship on Monday after the review.\n\n- milk\n- eggs\n',
    )
    let marker = 0
    const typed = (text: string, steps: readonly { at: number; words?: string[]; cut?: number }[]) =>
      steps.reduce((now, one) => {
        let spot = Math.floor(one.at * now.length)
        if (one.cut) return now.slice(0, spot) + now.slice(spot + one.cut)
        while (spot < now.length && !/\s/.test(now.charAt(spot))) spot++
        marker += 1
        return `${now.slice(0, spot)} ${[...(one.words ?? []), `mk${String(marker)}z`].join(' ')}${now.slice(spot)}`
      }, text)
    fc.assert(
      fc.property(base, fc.array(step, { maxLength: 6 }), fc.array(step, { maxLength: 6 }), (text, mine, theirs) => {
        expect(lostTyped(text, typed(text, mine), typed(text, theirs), LOCAL_NEWER)).toEqual([])
      }),
      { numRuns: 2000 },
    )
  })
})
function resolutions(base: string, local: string, remote: string): string[] {
  const crdt = crdtMerge(base, local, remote)
  return [LOCAL_NEWER, REMOTE_NEWER].flatMap((times) =>
    [undefined, crdt].map((merged) => diverge(base, local, remote, times, merged).resolution ?? ''),
  )
}
function saidTooOften(base: string, local: string, remote: string): string[] {
  const count = (text: string, word: string) => text.split(/\s+/).filter((one) => one === word).length
  return resolutions(base, local, remote).flatMap((said) =>
    [...new Set(said.split(/\s+/))].filter((word) => {
      const most = Math.max(count(local, word), count(remote, word))
      return /^mk\d+z$/.test(word) && most && count(said, word) > most
    }),
  )
}
function spelledAnew(base: string, local: string, remote: string): string[] {
  const known = new Set([...local.split(/\s+/), ...remote.split(/\s+/)])
  return resolutions(base, local, remote).flatMap((said) => said.split(/\s+/).filter((word) => !known.has(word)))
}
describe('a merge says no word more often than a side holds it, nor spells one anew (lxorb/orden-issues#2052)', () => {
  test('and takes no typed word away to say another once', () => {
    const base = 'mk10855z mk10856z mk10857z mk10858z plan\n'
    const local = ' mk10860z mk10855z mk10856z mk10857zmk10859zplan the'
    const remote = 'mk10855z mk10857z mk10858zon plan   mk10856z the'
    expect(diverge(base, local, remote, LOCAL_NEWER).resolution).toContain('mk10858zon')
  })
  const IDEAS = '# Ideas\n\nA long '
  test.each([
    [
      'paragraph about what comes mk3z mk5z we review eggs next.\n',
      'paragraph about what mk3z mk32z mk5z we review eggs next.\n',
      'paragraph about what comes eggs on on mk24z eggs plan after mk25z review eggs mk3z mk5z we review',
    ],
    [
      'mk88644z eggs mk88645z mk88646z next.\n',
      'mk88644z mk88645z mk88647z the on mk88648z eggs mk88649z on on mk88646z next.\n',
      'eggs mk88645z the on mk88650z mk88651z mk88646z next.\n',
    ],
    [
      'we after ship plan ship mk139410z eggs mk139411z after ship plan mk139412z next.\n',
      'we after ship plan ship mk139410z eggs mk139412z next.\n',
      'we after eggs mk139411z after ship plan mk139412z review mk139413z eggs on mk139414z next.\n',
    ],
    ['mk1z the the mk2z next.\n', 'mk1z the mk3z mk4z the the next.\n', 'mk1z the the mk5z next.\n'],
  ])('%j', (base, local, remote) => {
    const [b, l, r] = [base, local, remote].map((text) => IDEAS + text) as [string, string, string]
    expect(saidTooOften(b, l, r)).toEqual([])
    expect(saidTooOften(b, r, l)).toEqual([])
    expect(spelledAnew(b, l, r)).toEqual([])
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) expect(lostTyped(b, l, r, times)).toEqual([])
  })
  test('property: words dropped and written on both sides', () => {
    let marker = 0
    const word = fc.oneof(
      fc.constantFrom('the', 'plan', 'we', 'eggs', 'review', 'after', 'on', 'ship'),
      fc.constant(''),
    )
    const step = fc.record({ at: fc.nat(), drop: fc.nat({ max: 4 }), put: fc.array(word, { maxLength: 8 }) })
    const named = (words: readonly string[]) => words.map((one) => one || `mk${String(++marker)}z`)
    const edited = (words: readonly string[], steps: readonly { at: number; drop: number; put: string[] }[]) =>
      steps.reduce((now, one) => {
        const at = one.at % (now.length + 1)
        return [...now.slice(0, at), ...named(one.put), ...now.slice(at + one.drop)]
      }, words)
    const text = (words: readonly string[], end: string) => `${IDEAS}${words.join(' ')}${end}`
    fc.assert(
      fc.property(
        fc.array(word, { minLength: 3, maxLength: 14 }),
        fc.array(step, { maxLength: 3 }),
        fc.array(step, { maxLength: 3 }),
        fc.constantFrom(' next.\n', '\n'),
        (start, mine, theirs, end) => {
          const words = named(start)
          const [b, l, r] = [words, edited(words, mine), edited(words, theirs)].map((one) => text(one, end)) as [
            string,
            string,
            string,
          ]
          expect(saidTooOften(b, l, r)).toEqual([])
          for (const times of [LOCAL_NEWER, REMOTE_NEWER]) expect(lostTyped(b, l, r, times)).toEqual([])
        },
      ),
      { numRuns: 1000 },
    )
  })
})
describe('words both sides put at one point of an older base are said once (lxorb/orden-issues#2045)', () => {
  const IDEAS = '# Ideas\n\nA long paragraph '
  test.each([
    ['next.\n', 'plan mk6z mk5z next.\n', 'plan mk6z about mk10z monday\n'],
    ['next.\n', 'plan mk6z mk5z next.\n', 'plan mk6z mk9z next.\n'],
    ['about what comes next.\n', 'the plan mk6z mk5z comes next.\n', 'the plan mk6z about mk10z\n'],
  ])('%j', (base, local, remote) => {
    const [b, l, r] = [base, local, remote].map((text) => IDEAS + text) as [string, string, string]
    expect(saidTooOften(b, l, r)).toEqual([])
    expect(saidTooOften(b, r, l)).toEqual([])
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      expect(lostTyped(b, l, r, times)).toEqual([])
      expect(lostTyped(b, r, l, times)).toEqual([])
    }
  })
  test('in the order the side that wrote on wrote them', () => {
    const [b, l, r] = ['next.\n', 'plan mk6z mk5z next.\n', 'plan mk6z about mk10z monday\n'].map(
      (text) => IDEAS + text,
    ) as [string, string, string]
    for (const times of [LOCAL_NEWER, REMOTE_NEWER, { local: 1, remote: 1 }]) {
      expect(diverge(b, l, r, times, crdtMerge(b, l, r)).resolution).toBe(`${IDEAS}plan mk6z mk5z about mk10z monday\n`)
    }
  })
  test('are never read so that a word one side typed is dropped', () => {
    const local = 'review mk24z'
    const remote = 'review mk26z ship\nmk31zmonday monday we mk11zmk13z'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      for (const [one, other] of [
        [local, remote],
        [remote, local],
      ] as const) {
        const result = diverge('', one, other, times)
        expect(result.resolution).toContain('mk24z')
        expect(result.resolution).toContain('mk26z')
      }
    }
  })
  test('property: a passage put at one point on both sides, one of them writing over what came after', () => {
    let marker = 0
    const word = fc.oneof(fc.constantFrom('the', 'plan', 'we', 'eggs', 'review', 'after', 'on'), fc.constant(''))
    const named = (words: readonly string[]) => words.map((one) => one || `mk${String(++marker)}z`)
    fc.assert(
      fc.property(
        fc.array(word, { minLength: 2, maxLength: 10 }),
        fc.nat(),
        fc.array(word, { maxLength: 4 }),
        fc.array(word, { maxLength: 4 }),
        fc.array(word, { maxLength: 4 }),
        fc.nat({ max: 3 }),
        (start, point, shared, mine, theirs, drop) => {
          const words = named(start)
          const at = point % (words.length + 1)
          const passage = named(['', ...shared])
          const side = (own: readonly string[], dropped: number) => [
            ...words.slice(0, at),
            ...passage,
            ...named(['', ...own]),
            ...words.slice(at + dropped),
          ]
          const [b, l, r] = [words, side(mine, 0), side(theirs, drop)].map(
            (one) => `${IDEAS}${one.join(' ')} next.\n`,
          ) as [string, string, string]
          expect(saidTooOften(b, l, r)).toEqual([])
          expect(saidTooOften(b, r, l)).toEqual([])
          for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
            expect(lostTyped(b, l, r, times)).toEqual([])
            expect(lostTyped(b, r, l, times)).toEqual([])
          }
        },
      ),
      { numRuns: 1000 },
    )
  })
})
describe('a passage two devices each put back after a third cut it is said once (lxorb/orden-issues#2067)', () => {
  test.each([
    [
      'A long we mk14z eggs review after review paragraph about what',
      'A long we mk14z eggs review after review paragraph ship plan mk27z monday mk29z milk review mk1z about what',
      '# Ideas\n\nA long paragraph ship mk28z eggs mk1z about what',
    ],
    [
      'We ship on mk9z Monday after the review.\n',
      'We ship on mk9z Monday after the review.\n\n- milk we ship mk1z ship the we after review mk25z\n- mk17z eggs monday mk2z on eggs mk6z eggs\n',
      'We ship mk18z after monday ship milk on plan mk10z monday we mk16z eggs after mk12z plan mk9z Monday after the review.\n- eggs mk6z eggs\n',
    ],
    [
      '# Ideas\n',
      '# Ideas ship mk23z plan monday mk15z we\n\nA long plan eggs mk2z paragraph about what comes\n',
      '# Ideas\n\nA long plan eggs mk2z paragraph about what comes eggs ship mk9z eggs on review we mk12z we after mk18z review eggs milk next.\n',
    ],
    [
      'We ship on Monday on mk11z plan mk3z after the review. mk32z\n',
      'We ship on Monday mk3z after the review.\n mk7z milk\n- milk\n- the milk eggs mk2z eggs eggs\n',
      'We ship on the review.\n mk7z milk\n- milk\n- on milk ship monday review plan mk33z the the mk10z eggs\n',
    ],
  ])('%j', (base, local, remote) => {
    expect(saidTooOften(base, local, remote)).toEqual([])
    expect(saidTooOften(base, remote, local)).toEqual([])
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      expect(lostTyped(base, local, remote, times)).toEqual([])
      expect(lostTyped(base, remote, local, times)).toEqual([])
    }
  })
  test.each([
    [
      'We ship we mk3z after the review. mk8z\n\n- milk\n-',
      'We ship we mk3z after the mk30z eggs review we after mk26z milk mk25z mk29z mk8z\n\n- milk\n-',
      'We ship we mk3z after the after plan mk22z after review. on after review mk8z\n\n- milk\n-',
      'We ship we mk3z after the mk30z eggs after plan mk22z after review we after mk26z milk mk25z mk29z mk8zon after review mk8z\n\n- milk\n-',
    ],
    [
      'We on mk2z ship on Monday monday plan mk3z\n\n- milk\n- eggs',
      'We on mk2z ship we eggs mk26z plan on Monday monday mk3z plan monday ship after on mk37z review mk28z milk mk18z the mk32z ship\n\n- milk\n- eggs',
      'We on mk2z ship on mk3z plan mk8z\n\n- milk\n- eggs',
      'We on mk2z ship we eggs mk26z plan on monday mk3z plan monday ship after on mk37z review mk28z milk mk18z themk3z8 mk32z ship\n\n- milk\n- eggs',
    ],
  ])(
    'a word each side wrote anew where the other had it, which the CRDT holds twice, is said once: %j',
    (base, local, remote, merged) => {
      const known = new Set(`${local} ${remote}`.split(/\s+/))
      for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
        const said = diverge(base, local, remote, times, merged).resolution ?? ''
        for (const word of base.match(/mk\d+z/g) ?? []) expect(said.split(word).length, word).toBe(2)
        expect(said.split(/\s+/).filter((word) => !known.has(word))).toEqual([])
      }
    },
  )
  test('a word one side moved, kept where the other rewrote around its old place, is said once where the CRDT has it once', () => {
    const base =
      'We ship monday eggs review mk4z review mk34z monday milk on Monday mk7z plan after mk1z\n\n- milk\n- eggs\n'
    const local =
      'We ship monday eggs review mk4z review mk34z monday milk on Monday milk eggs mk14z the mk7z plan aftermk13z  mk1z eggs\n- eggs\n'
    const remote =
      'We ship monday eggs review mk4z review mk34z monday milk on Monday mk7z mk1z plan milk after eggs mk27z after\n\n- milk\n- eggs\n'
    const merged =
      'We ship monday eggs review mk4z review mk34z monday milk on Monday milk eggs mk14z the mk7z mk13z mk1z plan milk after eggs mk27z after eggs\n- eggs\n'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const said = diverge(base, local, remote, times, merged).resolution ?? ''
      for (const word of ['mk1z', 'mk7z', 'mk13z', 'mk14z', 'mk27z']) expect(said.split(word).length, word).toBe(2)
    }
  })
  test('a word an earlier merge glued to the next counts where it is glued, so a side that moved it keeps it once', () => {
    const base = 'mk6z monday on mk22z on\nmonday we on mk20z'
    const local = 'mk6z monday mk20z we review mk25z'
    const remote = 'mk6z monday on mk22z on\nmonday we on mk20zmk36z on the review after'
    const merged = 'mk6z monday mk20z we review mk25zmk36z on the review after'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      expect((diverge(base, local, remote, times, merged).resolution ?? '').split('mk20z').length).toBe(2)
    }
  })
  test.each([
    [
      'We ship on Monday after the',
      'We ship mk13z on after mk16z we monday mk26z review on after on Monday after mk30z the mk2z review.\n\n- milk\n- after eggs mk5z plan milk eggs\n',
      'We ship on Monday after the mk2z mk10z on on review.',
      'We ship mk13z on after mk16z we monday mk26z review on after on Monday after mk30z the mk2z mk10z on on  mk2z review.\n\n- milk\n- after eggs mk5z plan milk review.eggs\n',
    ],
    [
      'We ship on Monday after',
      'We ship on Monday after the review. mk2z\n\n-\n- eggs\n',
      'We ship on Monday review. mk2z\n\n- milk after on after mk14z the milk the mk28z\n- eggs\n',
      'We ship on Monday review. mk2z\n\n- milk after on after mk14z the milk the mk28z the review. mk2z\n\n-\n- eggs\n\n- eggs\n',
    ],
  ])(
    'words both sides wrote at one end, among words of the base, are said once and none is lost: %j',
    (base, local, remote, merged) => {
      for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
        for (const crdt of [merged, undefined]) {
          const result = diverge(base, local, remote, times, crdt)
          const said = (result.resolution ?? '').split(/\s+/)
          const kept = (side: 'local' | 'remote') =>
            result.settled === 'both' || result.overlaps.some((overlap) => overlap.newer !== side)
          const typed = [kept('local') ? '' : local, kept('remote') ? '' : remote].join(' ').split(/\s+/)
          for (const word of new Set(`${local} ${remote}`.match(/mk\d+z/g))) {
            const count = said.filter((one) => one === word).length
            expect(count, word).toBeLessThanOrEqual(1)
            if (typed.includes(word)) expect(count, word).toBe(1)
          }
        }
      }
    },
  )
})
describe('a line both sides wrote, one over a paragraph it cut, is said once (lxorb/orden-issues#2087)', () => {
  const PARAGRAPH = 'A long paragraph about what comes mk3z mk24z ship monday mk12z next.'
  test.each([
    [PARAGRAPH, '# mk21z mk14z Ideas', `# mk14z Ideas mk1z\n\n${PARAGRAPH}`],
    [PARAGRAPH, 'mk21z mk14z Ideas', `mk14z Ideas mk1z\n${PARAGRAPH}`],
    [`${PARAGRAPH}\n`, '# mk14z Ideas mk21z\n', `# mk1z mk14z Ideas\n\n${PARAGRAPH}\n`],
    ['the mk8z mk9z', 'mk10z mk11z mk12z', 'mk10z mk11z mk12z mk13z mk14z\nthe mk8z mk9z'],
    ['on the', 'mk2z mk1z the', 'mk1z the\non the'],
    ['the we', '# mk2z mk3z', '# mk3z mk2z\n\nthe we'],
    ['mk1z the', 'mk3z mk4z eggs', 'eggs mk6z mk3z mk5z\nmk1z the'],
  ])('%j', (base, local, remote) => {
    expect(saidTooOften(base, local, remote)).toEqual([])
    expect(saidTooOften(base, remote, local)).toEqual([])
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      expect(lostTyped(base, local, remote, times)).toEqual([])
      expect(lostTyped(base, remote, local, times)).toEqual([])
    }
  })
  test('property: words both wrote, in any order, with words of their own before or after, one side over the paragraph it cut', () => {
    let marker = 0
    const said = fc.oneof(fc.constantFrom('the', 'plan', 'we'), fc.constant(''))
    const word = fc.oneof(fc.constantFrom('eggs', 'review', 'on'), fc.constant(''))
    const own = fc.record({ after: fc.boolean(), word })
    const named = (words: readonly string[]) => words.map((one) => one || `mk${String(++marker)}z`)
    const around = (shared: readonly string[], list: readonly { after: boolean; word: string }[]) =>
      list.reduce((now, one) => (one.after ? [...now, ...named([one.word])] : [...named([one.word]), ...now]), shared)
    fc.assert(
      fc.property(
        fc.array(said, { minLength: 2, maxLength: 10 }),
        fc.array(word, { maxLength: 3 }),
        fc.array(own, { maxLength: 3 }),
        fc.array(own, { maxLength: 3 }),
        fc.nat(),
        fc.nat(),
        fc.constantFrom('', '# '),
        fc.constantFrom('\n', '\n\n'),
        fc.constantFrom('', '\n'),
        (start, both, mine, theirs, from, to, mark, gap, end) => {
          const paragraph = named(start).join(' ')
          const shared = named(['', ...both])
          const moved = [...shared]
          moved.splice(to % moved.length, 0, ...moved.splice(from % moved.length, 1))
          const base = paragraph + end
          const local = mark + around(shared, mine).join(' ') + end
          const remote = mark + around(moved, theirs).join(' ') + gap + paragraph + end
          expect(saidTooOften(base, local, remote)).toEqual([])
          expect(saidTooOften(base, remote, local)).toEqual([])
          for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
            expect(lostTyped(base, local, remote, times)).toEqual([])
            expect(lostTyped(base, remote, local, times)).toEqual([])
          }
        },
      ),
      { numRuns: 300 },
    )
  })
})
describe('a line both sides wrote, one around a word of the paragraph it cut, is said once (lxorb/orden-issues#2115)', () => {
  test.each([
    ['the mk1z', 'mk2z the eggs', 'mk2z the\nthe mk1z'],
    [
      'plan mk1z we we we the',
      '# mk10z mk11z mk12z mk13z plan mk14z',
      '# mk15z mk11z mk10z mk12z\n\nplan mk1z we we we the',
    ],
  ])('%j', (base, local, remote) => {
    expect(saidTooOften(base, local, remote)).toEqual([])
    expect(saidTooOften(base, remote, local)).toEqual([])
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      expect(lostTyped(base, local, remote, times)).toEqual([])
      expect(lostTyped(base, remote, local, times)).toEqual([])
    }
  })
  test('property: words both wrote, one side around a word it kept of the paragraph it cut', () => {
    let marker = 0
    const said = fc.oneof(fc.constantFrom('the', 'plan', 'we'), fc.constant(''))
    const word = fc.oneof(fc.constantFrom('eggs', 'review', 'on'), fc.constant(''))
    const named = (words: readonly string[]) => words.map((one) => one || `mk${String(++marker)}z`)
    fc.assert(
      fc.property(
        fc.array(said, { minLength: 2, maxLength: 8 }),
        fc.array(word, { maxLength: 3 }),
        fc.array(word, { maxLength: 2 }),
        fc.array(word, { maxLength: 2 }),
        fc.nat(),
        fc.boolean(),
        fc.constantFrom('', '# '),
        fc.constantFrom('\n', '\n\n'),
        (start, both, mine, theirs, at, copied, mark, gap) => {
          const paragraph = named(start)
          const kept = paragraph[at % paragraph.length] ?? ''
          const shared = named(['', ...both])
          const base = paragraph.join(' ')
          const local = mark + [...shared, ...named(mine), kept, ...named([''])].join(' ')
          const remote = mark + [...named(theirs), ...shared, ...(copied ? [kept] : [])].join(' ') + gap + base
          expect(saidTooOften(base, local, remote)).toEqual([])
          expect(saidTooOften(base, remote, local)).toEqual([])
          for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
            expect(lostTyped(base, local, remote, times)).toEqual([])
            expect(lostTyped(base, remote, local, times)).toEqual([])
          }
        },
      ),
      { numRuns: 300 },
    )
  })
})
describe('a merge never glues two words that were apart on both sides (lxorb/orden-issues#2068)', () => {
  test.each([
    ['', 'milk mk5z', 'plan we mk1z on\nmk8z'],
    ['', 'mk15z ship eggs', 'review milk mk17z review'],
    [
      '# Ideas\n\nA long paragraph about what comes next.\n',
      'A long paragraph about what comes next.\n',
      '# Ideas mk18z\n\nA long paragraph about what comes next.\n',
    ],
    ['plan mk3z mk5z on', 'plan mk3z on', 'plan mk3z mk5z mk7z on'],
    ['plan mk3z mk5z on', 'plan mk5z on', 'plan mk3z on'],
  ])('%j', (base, local, remote) => {
    expect(spelledAnew(base, local, remote)).toEqual([])
    expect(spelledAnew(base, remote, local)).toEqual([])
  })
  test('property: words dropped and written on both sides, across lines', () => {
    let marker = 0
    const word = fc.oneof(fc.constantFrom('#', 'the', 'plan', 'we', 'eggs', 'review', 'on'), fc.constant(''))
    const part = fc.record({ word, end: fc.constantFrom(' ', ' ', '\n', '\n\n') })
    const named = (parts: readonly { word: string; end: string }[]) =>
      parts.map((one) => (one.word ? one : { ...one, word: `mk${String(++marker)}z` }))
    const step = fc.record({ at: fc.nat(), drop: fc.nat({ max: 4 }), put: fc.array(part, { maxLength: 6 }) })
    fc.assert(
      fc.property(
        fc.array(part, { maxLength: 10 }),
        fc.array(step, { maxLength: 3 }),
        fc.array(step, { maxLength: 3 }),
        (start, mine, theirs) => {
          const parts = named(start)
          const side = (steps: readonly { at: number; drop: number; put: { word: string; end: string }[] }[]) =>
            steps.reduce((now, one) => {
              const at = one.at % (now.length + 1)
              return [...now.slice(0, at), ...named(one.put), ...now.slice(at + one.drop)]
            }, parts)
          const [b, l, r] = [parts, side(mine), side(theirs)].map((one) =>
            one.map((each) => each.word + each.end).join(''),
          ) as [string, string, string]
          expect(spelledAnew(b, l, r)).toEqual([])
          expect(spelledAnew(b, r, l)).toEqual([])
        },
      ),
      { numRuns: 2000 },
    )
  })
})
function saidTooOftenFrom(base: string, local: string, remote: string, merged: string): string[] {
  const count = (text: string, word: string) => text.split(/\s+/).filter((one) => one === word).length
  return [LOCAL_NEWER, REMOTE_NEWER].flatMap((times) => {
    const said = diverge(base, local, remote, times, merged).resolution ?? ''
    return [...new Set(said.split(/\s+/))].filter((word) => {
      const most = Math.max(count(local, word), count(remote, word))
      return /^mk\d+z$/.test(word) && most && count(said, word) > most
    })
  })
}
describe('a CRDT text that glues a word to another hides no word said twice (lxorb/orden-issues#2111)', () => {
  test.each([
    ['about plan ', 'we about plan monday eggs\n', 'mk1z plan we mk2z ', 'mondaymk2z mk2z eggs\n'],
    [
      'A long paragraph about mk19z comes mk7z plan next.\n',
      '# Ideas monday mk21z the we about plan next. monday after mk27z we mk31z milk eggs\n',
      'A long paragraph mk3z after plan ship after mk22z comes mk7z plan next. the we we mk23z milk\n',
      '# Ideas mondaymk23z after plan ship after mk22z the we about plan next. the we we mk23z milknext. monday after mk27z we mk31z milk eggs\n',
    ],
  ])('%j', (base, local, remote, merged) => {
    expect(saidTooOftenFrom(base, local, remote, merged)).toEqual([])
  })
  test('property: a CRDT text with words glued, dropped or put in twice glued to another', () => {
    let marker = 0
    const word = fc.oneof(
      fc.constantFrom('the', 'plan', 'we', 'eggs', 'review', 'after', 'on', 'ship'),
      fc.constant(''),
    )
    const step = fc.record({ at: fc.nat(), drop: fc.nat({ max: 4 }), put: fc.array(word, { maxLength: 8 }) })
    const named = (words: readonly string[]) => words.map((one) => one || `mk${String(++marker)}z`)
    const edited = (words: readonly string[], steps: readonly { at: number; drop: number; put: string[] }[]) =>
      steps.reduce((now, one) => {
        const at = one.at % (now.length + 1)
        return [...now.slice(0, at), ...named(one.put), ...now.slice(at + one.drop)]
      }, words)
    const harm = fc.record({ kind: fc.constantFrom('twice', 'drop', 'glue'), at: fc.nat(), pick: fc.nat() })
    fc.assert(
      fc.property(
        fc.array(word, { minLength: 3, maxLength: 14 }),
        fc.array(step, { maxLength: 3 }),
        fc.array(step, { maxLength: 3 }),
        fc.array(harm, { maxLength: 4 }),
        (start, mine, theirs, harms) => {
          const words = named(start)
          const [b, l, r] = [words, edited(words, mine), edited(words, theirs)].map(
            (one) => `# Ideas\n\nA long ${one.join(' ')} next.\n`,
          ) as [string, string, string]
          const typed = [...new Set(`${l} ${r}`.split(/\s+/))].filter((one) => /^mk\d+z$/.test(one) && !b.includes(one))
          let merged = crdtMerge(b, l, r)
          for (const { kind, at, pick } of harms) {
            const token = [...merged.matchAll(/\S+/g)][at % merged.split(/\s+/).length]
            if (!token) continue
            const end = token.index + token[0].length
            if (kind === 'drop') merged = merged.slice(0, token.index) + merged.slice(end)
            else if (kind === 'glue') merged = merged.slice(0, end) + merged.slice(end).replace(/^ /, '')
            else {
              const twice = typed[pick % Math.max(1, typed.length)]
              if (!twice) continue
              const gone = /^mk\d+z$/.test(token[0]) && token[0] !== twice
              merged = merged.slice(0, token.index) + (gone ? '' : token[0]) + twice + merged.slice(end)
              if (gone) merged = merged.replace(new RegExp(`\\s(${twice})`), '$1')
            }
          }
          expect(saidTooOftenFrom(b, l, r, merged)).toEqual([])
        },
      ),
      { numRuns: 300 },
    )
  })
})
describe('diverge', () => {
  test('the same line taken out on both sides beside its copy, with a heading changed here, loses no other line', () => {
    const base = '# Shop\n- [ ] milk\n- [ ] milk\n- [ ] eggs\n'
    const local = '# Shopping\n- [ ] milk\n- [ ] eggs\n'
    const remote = '# Shop\n- [ ] milk\n- [ ] eggs\n'
    for (const [one, other] of [
      [local, remote],
      [remote, local],
    ] as const) {
      const result = diverge(base, one, other, LOCAL_NEWER)
      expect(result.resolution).toBe(local)
    }
  })
  test('edits in different paragraphs are clean, and the resolution holds both', () => {
    const base = 'First paragraph here.\n\nSecond paragraph there.\n'
    const local = 'First paragraph, edited here.\n\nSecond paragraph there.\n'
    const remote = 'First paragraph here.\n\nSecond paragraph edited there.\n'
    const result = diverge(base, local, remote, LOCAL_NEWER)
    expect(result.verdict).toBe('clean')
    expect(result.resolution).toBe('First paragraph, edited here.\n\nSecond paragraph edited there.\n')
  })
  test('both fixed the same typo: clean, and the fix once, not thethe', () => {
    const base = 'I saw teh cat.'
    const fixed = 'I saw the cat.'
    const merged = crdtMerge(base, fixed, fixed)
    const result = diverge(base, fixed, fixed, LOCAL_NEWER, merged)
    expect(result.verdict).toBe('clean')
    expect(result.resolution).toBe(fixed)
  })
  test('both appended to one list: clean, both kept in the order the CRDT gave', () => {
    const base = '- milk\n'
    const local = '- milk\n- eggs\n'
    const remote = '- milk\n- bread\n'
    const merged = crdtMerge(base, local, remote)
    const result = diverge(base, local, remote, LOCAL_NEWER, merged)
    expect(result.verdict).toBe('clean')
    expect(result.resolution).toBe(merged)
  })
  test('the same word changed two ways: minor, the newer stands', () => {
    const base = 'Meet at the station at noon.'
    const local = 'Meet at the station at one.'
    const remote = 'Meet at the station at two.'
    const newer = diverge(base, local, remote, LOCAL_NEWER)
    expect(newer.verdict).toBe('minor')
    expect(newer.overlaps[0]?.newer).toBe('local')
    expect(newer.resolution).toBe(local)
    const older = diverge(base, local, remote, REMOTE_NEWER, crdtMerge(base, local, remote))
    expect(older.verdict).toBe('minor')
    expect(older.resolution).toBe(remote)
  })
  test('a sentence written two ways: diverged, by size', () => {
    const base = 'We should ship the release on Monday after the review.\n'
    const local = 'Let us hold the release until every reviewer has signed off on it.\n'
    const remote = 'The release goes out Friday morning, whatever the review says.\n'
    const result = diverge(base, local, remote, LOCAL_NEWER)
    expect(result.verdict).toBe('diverged')
    expect(result.overlaps.some((overlap) => overlap.asks === 'size')).toBe(true)
    expect(result.overlaps.every((overlap) => overlap.size > 0)).toBe(true)
    expect(result.resolution).toBeNull()
  })
  test('the boundary is CONTESTED characters, inclusive', () => {
    const word = (length: number) => 'x'.repeat(length)
    const fits = Math.floor(CONTESTED / 3)
    const small = diverge(`a ${word(fits)} b`, `a ${'y'.repeat(fits)} b`, `a ${'z'.repeat(fits)} b`, LOCAL_NEWER)
    expect(small.overlaps[0]?.size).toBeLessThanOrEqual(CONTESTED)
    expect(small.verdict).toBe('minor')
    const big = fits + 1
    const large = diverge(`a ${word(big)} b`, `a ${'y'.repeat(big)} b`, `a ${'z'.repeat(big)} b`, LOCAL_NEWER)
    expect(large.overlaps[0]?.size).toBeGreaterThan(CONTESTED)
    expect(large.verdict).toBe('diverged')
  })
  test('a paragraph deleted on one side and rewritten on the other asks', () => {
    const base = 'Keep this.\n\nBuy milk\n\nKeep that.\n'
    const local = 'Keep this.\n\nKeep that.\n'
    const remote = 'Keep this.\n\nBuy milk and eggs and bread and cheese\n\nKeep that.\n'
    const result = diverge(base, local, remote, LOCAL_NEWER)
    expect(result.verdict).toBe('diverged')
    expect(result.overlaps.some((overlap) => overlap.asks === 'block')).toBe(true)
  })
  test('a paragraph deleted on one side and a typo fixed in it on the other does not', () => {
    const base = 'Keep this.\n\nBuy mlik\n\nKeep that.\n'
    const local = 'Keep this.\n\nKeep that.\n'
    const remote = 'Keep this.\n\nBuy milk\n\nKeep that.\n'
    expect(diverge(base, local, remote, LOCAL_NEWER).verdict).not.toBe('diverged')
  })
  test('a list item deleted while the other side appended to it asks, touching or not', () => {
    const base = '- one\n- buy milk\n- three\n'
    const local = '- one\n- three\n'
    const remote = '- one\n- buy milk, eggs, bread and some cheese\n- three\n'
    expect(diverge(base, local, remote, REMOTE_NEWER).verdict).toBe('diverged')
  })
  test('front matter the merge would break asks', () => {
    const base = '---\na: 1\n---\nb: 2\n'
    const local = '---\na: 1\nb: 2\n---\n'
    const remote = '---\na: 1\n---\n# heading\n'
    const result = diverge(base, local, remote, LOCAL_NEWER)
    expect(result.broken).toBe('front-matter')
    expect(result.verdict).toBe('diverged')
  })
  test('a fence the merge would leave open asks', () => {
    const base = 'A long first paragraph that nobody touches at all.\nqq\n'
    const local = '```\nA long first paragraph that nobody touches at all.\n```\n'
    const remote = 'A long first paragraph that nobody touches at all.\nzz\n'
    const result = diverge(base, local, remote, REMOTE_NEWER)
    expect(result.broken).toBe('fence')
    expect(result.verdict).toBe('diverged')
  })
  test('the excerpt is the first contested passage of each side, the differences marked', () => {
    const base = 'Intro.\n\nWe should ship the release on Monday after the review.\n\nOutro.\n'
    const local = 'Intro.\n\nLet us hold the release until every reviewer has signed off.\n\nOutro.\n'
    const remote = 'Intro.\n\nThe release goes out Friday morning, whatever the review says.\n\nOutro.\n'
    const result = diverge(base, local, remote, LOCAL_NEWER)
    const shown = excerpt(base, local, remote, result.overlaps)
    expect(shown.local.text).toBe('Let us hold the release until every reviewer has signed off.')
    expect(shown.remote.text).toBe('The release goes out Friday morning, whatever the review says.')
    expect(shown.local.marks.length).toBeGreaterThan(0)
    expect(shown.remote.marks.length).toBeGreaterThan(0)
    for (const [from, to] of [...shown.local.marks, ...shown.remote.marks]) {
      expect(from).toBeLessThan(to)
    }
  })
  test('the marks are whole words, and only the words that differ', () => {
    const base = 'Intro.\n\nWe meet on the old bridge at noon with the whole team today.\n\nOutro.\n'
    const local = 'Intro.\n\nWe meet on the new bridge at one with the whole team today.\n\nOutro.\n'
    const remote = 'Intro.\n\nWe meet on the stone bridge at two with the whole team tomorrow.\n\nOutro.\n'
    const shown = excerpt(base, local, remote, diverge(base, local, remote, LOCAL_NEWER).overlaps)
    const marked = (side: { text: string; marks: [number, number][] }) =>
      side.marks.map(([from, to]) => side.text.slice(from, to))
    expect(marked(shown.local)).toEqual(['new', 'one', 'today'])
    expect(marked(shown.remote)).toEqual(['stone', 'two', 'tomorrow'])
  })
  test("a minor overlap keeps the newer side's words where the CRDT ordered them otherwise", () => {
    const base = 'We ship on Monday after the review.\n\n- milk\n- eggs\n'
    const local = 'We ship on Monday after mk8z after the review.\n\n- milk milk the mk3z'
    const remote = 'We mk15z on eggs the ship on Monday after the mk17z mk27z plan milk'
    const merged = 'We mk15z on eggs the ship on Monday after mk8z after the  milk the mk3zmk17z mk27z plan milk'
    const result = diverge(base, local, remote, LOCAL_NEWER, merged)
    expect(result.verdict).toBe('minor')
    for (const word of ['mk3z', 'mk8z', 'mk15z']) expect(result.resolution).toContain(word)
  })
  test('a long line is cut down to the passage and some context', () => {
    const filler = 'word '.repeat(200)
    const base = `${filler}alpha beta gamma ${filler}`
    const local = `${filler}alpha BETA-ONE gamma ${filler}`
    const remote = `${filler}alpha BETA-TWO gamma ${filler}`
    const shown = excerpt(base, local, remote, diverge(base, local, remote, LOCAL_NEWER).overlaps)
    expect(shown.local.text.length).toBeLessThan(400)
    expect(shown.local.text).toContain('BETA-ONE')
  })
  const distinctTimes = fc
    .tuple(fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 0, max: 1000 }))
    .filter(([one, other]) => one !== other)
  test('property: diverge(B, L, B) is clean, and resolves to L', () => {
    fc.assert(
      fc.property(note, changes, (base, mine) => {
        const local = edited(base, mine)
        const result = diverge(base, local, base, LOCAL_NEWER)
        expect(result.verdict).toBe('clean')
        expect(result.resolution).toBe(local)
      }),
      { numRuns: 1000 },
    )
  })
  test('property: disjoint edits are clean and the resolution holds both', () => {
    fc.assert(
      fc.property(note, note, changes, changes, (first, second, mine, theirs) => {
        const separator = '\n\n<!-- apart -->\n\n'
        const base = `${first}${separator}${second}`
        const local = `${edited(first, mine)}${separator}${second}`
        const remote = `${first}${separator}${edited(second, theirs)}`
        const result = diverge(base, local, remote, LOCAL_NEWER)
        expect(result.overlaps).toEqual([])
        if (result.broken === null) {
          expect(result.verdict).toBe('clean')
          expect(result.resolution).toBe(`${edited(first, mine)}${separator}${edited(second, theirs)}`)
        }
      }),
      { numRuns: 1000 },
    )
  })
  test('a passage the older side moved out of an overlap is said once, not twice', () => {
    const base =
      'We milk mk18z ship mk8z on review plan we review mk16z ship mk20z on mk9z milk review on Monday after the review.\n\n- milk\n'
    const local =
      'We milk mk18z ship mk8z on review mk32z plan we review mk16z ship mk20z on mk9z milk review on Monday milk\n'
    const remote =
      'We milk plan mk30z plan on after mk18z ship mk8z on mk20z on mk9z milk review after the review.\n\n- milk\n'
    const merged = crdtMerge(base, local, remote)
    const result = diverge(base, local, remote, LOCAL_NEWER, merged)
    expect(result.verdict).toBe('minor')
    for (const word of ['mk18z', 'mk8z', 'mk32z', 'mk30z']) {
      expect(result.resolution?.split(word).length, word).toBe(2)
    }
  })
  test('a few words two devices each put back over a deletion are said once', () => {
    const base = '# Ideas\n\nA long paragraph review monday about mk3z plan on\n'
    const local = '# Ideas\n mk25z monday\nA long paragraph review monday mk4z we mk2z the mk36z we about what comes\n'
    const remote = '# Ideas\n\nA long paragraph review monday mk4z we mk2z the about mk37z what comes next.\n'
    const result = diverge(base, local, remote, REMOTE_NEWER, crdtMerge(base, local, remote))
    expect(result.verdict).not.toBe('clean')
    expect(result.resolution?.split('mk4z').length ?? 2).toBe(2)
  })
  test('a passage two devices each moved, which the CRDT holds twice, is said once (#436)', () => {
    const base = 'We mk5z ship on Monday after eggs mk1z mk13z monday ship\n\n- milk\n- eggs\n'
    const local =
      'We mk5z ship milk mk7z ship ship review plan mk16z we review on Monday review milk mk26z plan milk the mk18z mk8z on we after eggs mk1z mk13z monday ship mk11z\n'
    const remote =
      'We mk5z ship on Monday after mk14z milk plan eggs mk1z mk13z monday ship\n\n- milk\n- milk review monday mk6z eggs\n'
    const merged =
      'We mk5z ship milk mk7z ship ship review plan mk16z we review on Monday mk14z milk plan review milk mk26z plan milk the mk18z mk8z on we after eggs mk1zeggs mk1z mk13z monday shipmilk review monday mk6z  mk11z\n'
    expect(merged.split('mk1z').length).toBe(3)
    const result = diverge(base, local, remote, REMOTE_NEWER, merged)
    expect(result.verdict).toBe('minor')
    for (const word of ['mk1z', 'mk5z', 'mk6z', 'mk11z', 'mk13z', 'mk14z', 'mk26z']) {
      expect(result.resolution?.split(word).length, word).toBe(2)
    }
  })
  test("the CRDT's merge stands where the text merge would say more twice than it does", () => {
    const base = 'We ship the monday after mk16z ship on Monday mk6z after mk13z the review.'
    const local = 'We ship the monday after mk16z ship on Monday mk6z after mk19z monday themk13z '
    const remote = 'We ship the monday after mk16z ship on Monday mk6z after mk30z on mk13z the review. on mk24z'
    const merged = 'We ship the monday after mk16z ship on Monday mk6z after mk19z monday mk30z on the on mk24zmk13z '
    const result = diverge(base, local, remote, REMOTE_NEWER, merged)
    expect(result.resolution?.split('mk13z').length).toBe(2)
  })
  test('a passage two devices each put back over a deletion, at one point, is said once (#530)', () => {
    const base = ''
    const local = 'mk3z on\nmk17z plan milk mk25z the we after'
    const remote = 'we mk10zmk3z on'
    const merged = 'we mk10zmk3z onmk3z on\nmk17z plan milk mk25z the we after'
    expect(merged.split('mk3z').length).toBe(3)
    const result = diverge(base, local, remote, REMOTE_NEWER, merged)
    expect(result.resolution).toBe('we mk10zmk3z on\nmk17z plan milk mk25z the we after')
  })
  test('a word both sides moved, each to a place of its own, is said once, where the newer put it (#530)', () => {
    const base = 'review on review mk15z review'
    const file = 'review mk31z we review milk ship on review mk15z'
    const ours = 'review on mk15z we review mk30z review mk27z ship review on'
    expect(diverge(base, file, ours, LOCAL_NEWER).resolution).toBe(
      'review mk31z we we review milk ship on review mk15z mk27z ship review on',
    )
    expect(diverge(base, file, ours, REMOTE_NEWER).resolution).toBe(
      'review mk31z we mk15z we review mk30z review mk27z ship review on',
    )
  })
  test('a task each side added, either side of one both deleted, leaves the rest alone', () => {
    const base = '- [ ] alpha\n- [ ] gone item\n- [ ] beta\n- [ ] gamma\n'
    const local = '- [ ] call Ann\n- [ ] alpha\n- [ ] beta\n- [ ] gamma\n'
    const remote = '- [ ] alpha\n- [ ] beta\n- [ ] gamma\n- [ ] call Eve\n'
    const merged = crdtMerge(base, local, remote)
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      for (const crdt of [undefined, merged]) {
        const result = diverge(base, local, remote, times, crdt)
        expect(result.verdict).toBe('clean')
        for (const task of ['alpha', 'beta', 'gamma']) {
          expect(result.resolution).toContain(`- [ ] ${task}\n`)
        }
        expect(result.resolution).toMatch(/^(- \[ \] )?call Ann\n.*call Eve\n$/s)
        expect(result.resolution).not.toContain('gone item')
      }
    }
  })
  test('a task one side added above the one the other side ticked leaves the tick where it was', () => {
    const base = '- [ ] Call Ann\n- [ ] Pay rent\n'
    const local = '- [ ] Call Bob\n- [ ] Call Ann\n- [ ] Pay rent\n'
    const remote = '- [x] Call Ann\n- [ ] Pay rent\n'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const result = diverge(base, local, remote, times)
      expect(result.verdict).toBe('clean')
      expect(result.resolution).toBe('- [ ] Call Bob\n- [x] Call Ann\n- [ ] Pay rent\n')
    }
  })
  test.each([
    ['buy milk and eggs\n', 'buy milk and bread\n', 'buy milk and fresh eggs\n', 'buy milk and fresh bread\n'],
    ['Call Ann on Friday.\n', 'Call Ann on Monday.\n', 'Call Ann on next Friday.\n', 'Call Ann on next Monday.\n'],
    [
      '- [ ] Call Ann on Friday\n',
      '- [ ] Call Ann on Monday\n',
      '- [ ] Call Ann on next Friday\n',
      '- [ ] Call Ann on next Monday\n',
    ],
    [
      'The cat sat on the mat.\n',
      'The cat sat under the mat.\n',
      'The cat sat quietly on the mat.\n',
      'The cat sat quietly under the mat.\n',
    ],
  ])(
    'a word put in before a word the other side replaced goes before its replacement (%j)',
    (base, local, remote, both) => {
      const merged = crdtMerge(base, local, remote)
      for (const [one, other] of [
        [local, remote],
        [remote, local],
      ] as const) {
        for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
          for (const crdt of [undefined, merged]) {
            const result = diverge(base, one, other, times, crdt)
            expect(result.verdict).toBe('clean')
            expect(result.resolution).toBe(both)
          }
        }
      }
    },
  )
  test.each([
    ['- [ ] milk\n', '- [x] milk\n', '- [ ] eggs\n- [x] milk\n', '- [ ] eggs\n- [x] milk\n'],
    ['- [ ] a\n- [ ] b\n', '- [ ] a\n- [ ] new\n- [x] b\n', '- [ ] a\n- [x] b\n', '- [ ] a\n- [ ] new\n- [x] b\n'],
    [
      '- [ ] pay bike\n- [ ] call book\n',
      '- [ ] pay bike\n- [ ] rent buy\n- [x] call book\n',
      '- [x] pay bike\n- [x] call book\n',
      '- [x] pay bike\n- [ ] rent buy\n- [x] call book\n',
    ],
  ])('a task added above one both ticked leaves its own box alone (%j)', (base, local, remote, both) => {
    const merged = crdtMerge(base, local, remote)
    for (const [one, other] of [
      [local, remote],
      [remote, local],
    ] as const) {
      for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
        for (const crdt of [undefined, merged]) {
          const result = diverge(base, one, other, times, crdt)
          expect(result.verdict).toBe('clean')
          expect(result.resolution).toBe(both)
        }
      }
    }
  })
  test.each([
    ['Pay rent, call mum.\n', 'Pay rent, now call mum.\n', 'Pay rent,call mum.\n'],
    ['Pay rent. Call mum.', 'Pay rent. Ann Call mum.', 'Pay rent.Call mum.'],
    ['- [ ] task \n', '- [ ] é task\n', '- [ ] task x\n'],
    [
      'Pay rent.\n\nCall mum.\n\nBuy milk.\n',
      'Pay rent. Call mum.\n\n\nBuy milk.\n',
      'Pay rent.\n\n\nCall mum. Buy milk.\n',
    ],
    [
      'rain hard it on fell home so.\n\nmet the home. so fell so home cat dark.\n',
      ' met the home.\n\nso fell so home cat dark.\n',
      'rain hard it on fell home so.\nmet the home.\n\nso fell so home cat dark.\n',
    ],
    ['- Call Bob', '- L1 task y\n- L2 Bob', '- R1 Call Bob\n- R2 task z'],
  ])('a clean merge runs no two words together and says nothing twice (%j)', (base, local, remote) => {
    const wordsOf = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? []
    const count = (text: string) => {
      const counts = new Map<string, number>()
      for (const word of wordsOf(text)) counts.set(word, (counts.get(word) ?? 0) + 1)
      return counts
    }
    const merged = crdtMerge(base, local, remote)
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      for (const crdt of [undefined, merged]) {
        const result = diverge(base, local, remote, times, crdt)
        if (result.verdict !== 'clean') continue
        const [before, mine, theirs] = [base, local, remote].map(count) as [
          Map<string, number>,
          Map<string, number>,
          Map<string, number>,
        ]
        for (const [word, times] of count(result.resolution ?? '')) {
          const most = Math.max(mine.get(word) ?? 0, theirs.get(word) ?? 0)
          const both = Math.min(mine.get(word) ?? 0, theirs.get(word) ?? 0)
          expect(times, word).toBeLessThanOrEqual(most + Math.max(0, both - (before.get(word) ?? 0)))
        }
      }
    }
  })
  test.each([
    [
      '- cafe\n- now tag uber Z\n',
      '- cafe\n- now tag uber Z Z\neggs\n',
      'noon cafe now a R eggs eggs resume noon call call brown and cafe\n- cafe\n',
    ],
    [
      'top\n- cafe\n- now tag uber Z\n',
      'top\n- cafe\n- now tag uber Z Z\neggs\n',
      'top\nsome long new line written here ending in cafe\n- cafe\n',
    ],
    [
      '- [ ] R\n- [x] rent noon\n- [x] to naïve note milk\n',
      '- [ 😀 R\n- [x] rent noon\n- [x] to naïve note milk\n',
      '- [x] R\n- [x] to naïve note milk\n',
    ],
  ])('a merge that keeps a version writes only lines someone wrote (%j)', (base, local, remote) => {
    const lines = new Set([base, local, remote].flatMap((text) => text.split('\n')))
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const result = diverge(base, local, remote, times)
      if (result.resolution === null) continue
      expect(result.resolution.split('\n').filter((line) => !lines.has(line))).toEqual([])
    }
  })
  test.each([
    [
      '- [ ] Call Bob\n- [ ] Buy milk\n',
      '- [ ] Call Bob at noon\n- [ ] Pay rent\n- [ ] Buy milk\n',
      '- [ ] Call Bob today\n- [ ] Buy milk\n',
    ],
    ['- [ ] Call Bob\n', '- [ ] Call Bob\n- [ ] Pay rent\n', '- [ ] Call Bob today\n'],
    ['- [ ] Call Bob', '- [ ] Call Bob\n- [ ] Pay rent', '- [ ] Call Bob today'],
    ['- [ ] Call Bob\n', '- [ ] Call Bob!\n- [ ] Pay rent\n', '- [x] Call Bob today\n'],
  ])('words added to a line the other side broke there stay on their own line (%j)', (base, local, remote) => {
    const merged = crdtMerge(base, local, remote)
    for (const [one, other] of [
      [local, remote],
      [remote, local],
    ] as const) {
      for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
        for (const crdt of [undefined, merged]) {
          const result = diverge(base, one, other, times, crdt)
          if (result.verdict !== 'clean') continue
          const words = new Set(base.match(/[\p{L}\p{N}]+/gu) ?? [])
          const added = [...one.split('\n'), ...other.split('\n')].filter((line) =>
            (line.match(/[\p{L}\p{N}]+/gu) ?? []).every((word) => !words.has(word)),
          )
          const lines = (result.resolution ?? '').split('\n')
          for (const line of added) expect(lines).toContain(line)
        }
      }
    }
  })
  test('a merge never says a word twice to keep to lines someone wrote (seed 7808)', () => {
    const base = 'mk12z\nreview mk23z\nmk33z review'
    const local = 'mk13z\nmk28zmk12z\nreview mk23z\nmk33z review'
    const remote = 'mk5z after mondaymk12z\nreview mk23z\nmk33z review'
    const merged = 'mk13z\nmk28zmk5z after mondaymk12z\nreview mk23z\nmk33z review'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER, { local: 146, remote: 177 }]) {
      const result = diverge(base, local, remote, times, merged)
      if (result.resolution === null) continue
      expect(result.resolution.match(/mk\d+z/g)?.filter((one) => one === 'mk12z')).toEqual(['mk12z'])
    }
  })
  test('tasks each side added beside ones the other deleted stay tasks of their own', () => {
    const base = '- [ ] alpha\n- [ ] beta\n- [ ] new item\n- [ ] gamma\n'
    const local = '- [ ] new item\n- [ ] read a book\n'
    const remote = '- [ ] alpha\n- [ ] beta\n- [ ] new item\n- [ ] fix gamma\n- [ ] gamma\n'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const result = diverge(base, local, remote, times)
      expect(result.verdict).toBe('clean')
      expect(result.resolution).toMatch(
        /^- \[ \] new item\n(- \[ \] fix gamma\n- \[ \] read a book|- \[ \] read a book\n- \[ \] fix gamma)\n$/,
      )
    }
  })
  test.each([
    ['- call Ann\n', '- L call Ann z\n- call Ann\n', '- R call Ann x\n'],
    ['alpha\n', 'L Book dentist z\n', 'R beta y\nalpha\nR Pay rent z\n'],
    ['Renew passport\n', '\n', 'R Renew passport z\nR alpha z\n'],
  ])('lines added or rewritten on both sides around one line come out whole (%j)', (base, local, remote) => {
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const result = diverge(base, local, remote, times)
      if (result.verdict !== 'clean') continue
      expect(cleanLinesAreWhole(base, local, remote, result.resolution ?? '')).toEqual({
        missing: [],
        extra: [],
      })
    }
  })
  test('a blank line one side took out and the other wrote in is settled as written', () => {
    const base = 'Intro.\n\nOutro.\n'
    const local = 'Intro.\nOutro.\n'
    const remote = 'Intro.\nA line written into the blank one, long enough to be a sentence.\nOutro.\n'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const result = diverge(base, local, remote, times)
      expect(result.verdict).not.toBe('diverged')
      expect(result.resolution).toBe(remote)
    }
  })
  test('property: boxes ticked on one side and tasks added or deleted on the other, merged clean, stay on their tasks', () => {
    const items = ['milk', 'eggs', 'Pay rent', 'Call mum', 'Book dentist', 'alpha', 'beta']
    const added = ['Water plants', 'wash car', 'fix the bike', 'Renew passport']
    const box = (ticked: boolean) => (ticked ? '- [x] ' : '- [ ] ')
    const sideOf = (count: number) =>
      fc.record({
        does: fc.array(fc.constantFrom('keep', 'tick', 'drop'), {
          minLength: count,
          maxLength: count,
        }),
        adds: fc.array(fc.tuple(fc.nat(10), fc.constantFrom(...added), fc.boolean()), {
          maxLength: 2,
        }),
      })
    const tasks = fc
      .uniqueArray(fc.tuple(fc.constantFrom(...items), fc.boolean()), {
        minLength: 1,
        maxLength: 5,
        selector: ([item]) => item,
      })
      .chain((list) => fc.tuple(fc.constant(list), sideOf(list.length), sideOf(list.length), fc.boolean()))
    fc.assert(
      fc.property(tasks, ([list, mine, theirs, ends]) => {
        const text = (lines: readonly string[]) => lines.join('\n') + (ends ? '\n' : '')
        const sideText = (side: typeof mine, tag: string) => {
          const lines: string[] = []
          list.forEach(([item, ticked], at) => {
            if (side.does[at] !== 'drop') lines.push(box(side.does[at] === 'tick' ? !ticked : ticked) + item)
          })
          side.adds.forEach(([at, item, ticked], index) =>
            lines.splice(at % (lines.length + 1), 0, `${box(ticked)}${tag}${index} ${item}`),
          )
          return lines
        }
        const local = sideText(mine, 'L')
        const remote = sideText(theirs, 'R')
        const owed = [
          ...list.flatMap(([item, ticked], at) => {
            const [one, other] = [mine.does[at], theirs.does[at]]
            if (one === 'drop' || other === 'drop') return []
            return [box(one === 'tick' || other === 'tick' ? !ticked : ticked) + item]
          }),
          ...local.filter((line) => / L\d /.test(line)),
          ...remote.filter((line) => / R\d /.test(line)),
        ]
        const base = text(list.map(([item, ticked]) => box(ticked) + item))
        for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
          const result = diverge(base, text(local), text(remote), times)
          if (result.verdict !== 'clean') continue
          const lines = (result.resolution ?? '').split('\n').filter(Boolean)
          expect(lines.filter((line) => !owed.includes(line))).toEqual([])
          expect(owed.filter((line) => !lines.includes(line))).toEqual([])
        }
      }),
      { numRuns: 500 },
    )
  })
  test('property: tasks added and deleted on both sides, merged clean, are each whole', () => {
    const items = ['Buy milk', 'Pay rent', 'Call mum', 'Book dentist', 'alpha', 'beta', 'gamma']
    const pool = [...items, 'new task', 'new item', 'call Ann', 'call Eve', 'read a book']
    const sideOf = (lines: readonly string[]) =>
      fc
        .tuple(
          fc.array(fc.boolean(), { minLength: lines.length, maxLength: lines.length }),
          fc.array(fc.tuple(fc.nat(10), fc.constantFrom(...pool), fc.constantFrom('x', 'y', 'z')), {
            maxLength: 2,
          }),
        )
        .map(([keep, added]) => {
          const out: (string | [string, string])[] = lines.filter((_, at) => keep[at])
          for (const [at, item, tag] of added) out.splice(at % (out.length + 1), 0, [item, tag])
          return out
        })
    const tasks = fc
      .uniqueArray(fc.constantFrom(...pool), { minLength: 1, maxLength: 6 })
      .chain((lines) => fc.tuple(fc.constant(lines), sideOf(lines), sideOf(lines)))
    fc.assert(
      fc.property(fc.constantFrom('- [ ] ', '- ', ''), tasks, (mark, [lines, mine, theirs]) => {
        const text = (list: readonly (string | [string, string])[], side: string) =>
          list
            .map((one) => (typeof one === 'string' ? one : `${side} ${one[0]} ${one[1]}`))
            .map((one) => `${mark}${one}\n`)
            .join('')
        const base = text(lines, '')
        const local = text(mine, 'L')
        const remote = text(theirs, 'R')
        for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
          const result = diverge(base, local, remote, times)
          if (result.verdict !== 'clean') continue
          expect(cleanLinesAreWhole(base, local, remote, result.resolution ?? '')).toEqual({
            missing: [],
            extra: [],
          })
        }
      }),
      { numRuns: 1000 },
    )
  })
  test('a task each side added, after one both deleted, keeps its box', () => {
    const base = '- [ ] Buy milk\n- [ ] Pay rent\n- [ ] Call mum\n- [ ] Book dentist\n'
    const local = '- [ ] Buy milk\n- [ ] Call mum\n- [ ] Book dentist\n- [ ] Water plants\n'
    const remote = '- [ ] Buy milk\n- [ ] Call mum\n- [ ] Book dentist\n- [ ] Renew passport\n'
    const merged = crdtMerge(base, local, remote)
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      for (const crdt of [undefined, merged]) {
        const result = diverge(base, local, remote, times, crdt)
        expect(result.verdict).toBe('clean')
        expect(result.resolution).toContain('- [ ] Water plants\n')
        expect(result.resolution).toContain('- [ ] Renew passport\n')
      }
    }
  })
  test('two new tasks that start with the same word are not one passage said twice', () => {
    const base = '- [ ] a task\n- [ ] gone task\n'
    const local = '- [ ] a task\n- [ ] new task\n'
    const remote = '- [ ] new item\n- [ ] a task\n'
    const words = new Set(`${local} ${remote}`.split(/\s+/))
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const result = diverge(base, local, remote, times, crdtMerge(base, local, remote))
      expect(result.verdict).toBe('minor')
      for (const word of result.resolution?.split(/\s+/) ?? []) {
        expect(words.has(word), word).toBe(true)
      }
    }
  })
  test('words each side wrote anew in a place of its own are both kept, the same or not', () => {
    const base = 'First line.\n\nSecond line.\n'
    const local = 'First line, the plan.\n\nSecond line.\n'
    const remote = 'First line.\n\nSecond line, the plan.\n'
    expect(diverge(base, local, remote, REMOTE_NEWER).resolution).toBe(
      'First line, the plan.\n\nSecond line, the plan.\n',
    )
  })
  test('a line one side wrote that the other wrote too and went on from is not asked about', () => {
    const base = '# Plan\n\nthe line both of them start from\n'
    const line = '\nMachine one, from the train: the platform moved to track nine.\n'
    const local = `${base}${line}`
    const remote = `${base}${line}\nMeanwhile at the desk we drafted the budget for spring.\n`
    for (const times of [REMOTE_NEWER, { local: 2, remote: 1 }]) {
      const result = diverge(base, local, remote, times)
      expect(result.verdict).not.toBe('diverged')
      expect(result.resolution).toBe(remote)
    }
  })
  test('the same verdict and words whichever side is local, where both wrote the same words at one point (lxorb/orden-issues#2119)', () => {
    for (const [base, one, other] of [
      ['', 'café the the', 'the café'],
      ['> the 😀', '> the 😀**bold** the ', '> the the **bold** the 😀'],
      ['the', 'ththe **bold** the e', 'th**bold** Zürich 🇨🇭 e'],
    ] as const) {
      for (const [first, then] of [
        [LOCAL_NEWER, REMOTE_NEWER],
        [REMOTE_NEWER, LOCAL_NEWER],
      ] as const) {
        const forward = diverge(base, one, other, first)
        const backward = diverge(base, other, one, then)
        expect(backward.verdict).toBe(forward.verdict)
        expect(backward.resolution).toBe(forward.resolution)
      }
    }
  })
  test('older words both wrote, the shared ones cut, leave no space at the edge and say the shared word once (lxorb/orden-issues#2119)', () => {
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const said = diverge('', 'café the the', 'the café', times).resolution ?? ''
      expect(said.trim()).toBe(said)
      expect(said.split('café')).toHaveLength(2)
    }
  })
  test('a word a side typed glued to the word before it is not read as moved, so it is kept (lxorb/orden-issues#2119)', () => {
    const remote = '**bold** th**bold** 🇨🇭 e'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const said = diverge('**bold** the', '**bold** th[[Link]] e', remote, times).resolution ?? ''
      expect(said.split('**bold**')).toHaveLength(3)
      expect(said).toContain('[[Link]]')
    }
  })
  test('property: diverge(B, L, R) and diverge(B, R, L) give the same verdict and words', () => {
    fc.assert(
      fc.property(note, changes, changes, distinctTimes, (base, mine, theirs, [one, other]) => {
        const local = edited(base, mine)
        const remote = edited(base, theirs)
        const forward = diverge(base, local, remote, { local: one, remote: other })
        const backward = diverge(base, remote, local, { local: other, remote: one })
        expect(backward.verdict).toBe(forward.verdict)
        expect(backward.resolution).toBe(forward.resolution)
      }),
      { numRuns: 2000 },
    )
  })
  test('property: with the CRDT merge in hand, the resolution keeps its order and drops no word', () => {
    let same = 0
    let clean = 0
    fc.assert(
      fc.property(note, changes, changes, distinctTimes, (base, mine, theirs, [one, other]) => {
        const local = edited(base, mine)
        const remote = edited(base, theirs)
        const merged = crdtMerge(base, local, remote)
        const result = diverge(base, local, remote, { local: one, remote: other }, merged)
        if (result.verdict !== 'clean' || result.resolution === null) return
        clean += 1
        const { alone } = analyse(base, local, remote)
        for (const edit of [...alone.local, ...alone.remote]) {
          expect(result.resolution).toContain(edit.insert)
        }
        if (result.resolution === merged) same += 1
        const doc = new Y.Doc()
        doc.getText(TEXT).insert(0, merged)
        textops(doc.getText(TEXT), merged, result.resolution)
        expect(doc.getText(TEXT).toJSON()).toBe(result.resolution)
      }),
      { numRuns: 1000 },
    )
    expect(same).toBeGreaterThan(clean * 0.9)
  })
  test('a line replaced by a paste of long lines on each side is read in about the time of one diff', () => {
    const words = ['the', 'cat', 'sat', 'on', 'mat', 'we', 'met', 'at', 'noon', 'it', 'was', 'late']
    let seed = 1
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    const line = () => {
      let text = ''
      while (text.length < 990) text += `${words[Math.floor(next() * words.length)]} `
      return text.slice(0, 990)
    }
    const local = Array.from({ length: 200 }, line)
    const remote = Array.from({ length: 200 }, line)
    const base = `${line()}\n`
    const pasted = (lines: string[], count: number) => `${lines.slice(0, count).join('\n')}\n`
    expect(growth((count) => diverge(base, pasted(local, count), pasted(remote, count), LOCAL_NEWER), 50)).toBeLessThan(
      GROWS_AT_MOST,
    )
  })
  test('a word changed at each end of a hundred kilobytes is clean', () => {
    const paragraph = 'The plan for tomorrow is to write, then to rest, then to write again.\n\n'
    const base = paragraph.repeat(Math.ceil(100_000 / paragraph.length))
    const local = base.replace('rest', 'sleep')
    const last = base.lastIndexOf('write')
    const remote = `${base.slice(0, last)}draw${base.slice(last + 'write'.length)}`
    const result = diverge(base, local, remote, LOCAL_NEWER)
    expect(result.verdict).toBe('clean')
    expect(result.overlaps).toEqual([])
    expect(result.resolution).toContain('sleep')
    expect(result.resolution).toContain('draw again')
  })
})
describe('words typed in front of a word the other side wrote around', () => {
  const base = 'We ship on Monday after the review.\n\n- milk\n- eggs\n'
  const local = 'We ship on Monday the mk22z on after the review.\n\n- milk'
  const remote = 'We ship on Monday review mk3z mk4z review on mk8z we after mk2z the review.\n\n- milk\n- eggs\n'
  test('stay in front of it, as the CRDT has them', () => {
    const merged = 'We ship on Monday review mk3z mk4z review on mk8z we the mk22z on after mk2z the review.\n\n- milk'
    const { verdict, resolution } = diverge(base, local, remote, { local: 2, remote: 1 }, merged)
    expect(verdict).toBe('clean')
    expect(resolution).toBe(merged)
  })
  test('are a shared point, the word kept by both', () => {
    const analysis = analyse(base, local, remote)
    expect(analysis.remote.filter((edit) => edit.from === 18)).toEqual([
      { from: 18, to: 18, insert: 'review mk3z mk4z review on mk8z we ' },
    ])
  })
})
describe('the same rewrite made on two devices at once', () => {
  test('is kept once', () => {
    const base = 'Title\n=====\n\nwords\n\nPart\n----\n\nmore\n'
    const both = '# Title\n\nwords\n\n## Part\n\nmore\n'
    const judged = diverge(base, both, both, LOCAL_NEWER)
    expect(judged.verdict).toBe('clean')
    expect(judged.resolution).toBe(both)
  })
})
describe('two sides adding at one point (#2351)', () => {
  const plan = '# Plan\n\nthe start\n\nnative wrote this\n\nweb wrote this\n'
  const added = (base: string, at: number, words: string) => base.slice(0, at) + words + base.slice(at)
  const cases: [string, string, number, string, string][] = [
    ['a shared tail', plan, plan.length, '\nnative at the same time 0\n', '\nweb at the same time 0\n'],
    ['a shared head', plan, plan.length, '\ncall Bob at 3\n', '\ncall Alice at 3\n'],
    [
      'one word apart',
      plan,
      plan.length,
      '\nWe ship on Monday after the review, with milk and eggs.\n',
      '\nWe ship on Tuesday after the review, with milk and eggs.\n',
    ],
    ['a word each inside a line', plan, plan.indexOf('start'), 'big ', 'old '],
  ]
  test.each(cases)('keeps what both wrote whole: %s', (_, base, at, mine, theirs) => {
    const local = added(base, at, mine)
    const remote = added(base, at, theirs)
    const orders = [added(base, at, mine + theirs), added(base, at, theirs + mine)]
    for (const [one, other] of [
      [local, remote],
      [remote, local],
    ] as const) {
      const crdt = crdtMerge(base, one, other)
      for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
        for (const merged of [undefined, crdt]) {
          const result = diverge(base, one, other, times, merged)
          expect(result.verdict).toBe('clean')
          expect(result.overlaps).toEqual([])
          expect(result.settled).toBe('newer')
          expect(orders).toContain(result.resolution)
          if (merged !== undefined) expect(result.resolution).toBe(crdt)
        }
      }
    }
  })
  test.each([
    ['a line', plan.length, '\nnative at the same time 0\n'],
    ['a word inside a line', plan.indexOf('start'), 'big '],
  ])('says what both added alike once: %s', (_, at, words) => {
    const text = added(plan, at, words)
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      for (const merged of [undefined, crdtMerge(plan, text, text)]) {
        expect(diverge(plan, text, text, times, merged).resolution).toBe(text)
      }
    }
  })
  test('takes the fuller of two additions when one holds the other', () => {
    const local = `${plan}\ncall Bob at 3\n`
    const remote = `${plan}\ncall Bob at 3 about the rent\n`
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      for (const merged of [undefined, crdtMerge(plan, local, remote)]) {
        expect(diverge(plan, local, remote, times, merged).resolution).toBe(remote)
      }
    }
  })
})
test('two copies that changed the properties apart meet property by property (lxorb/orden-issues#2825)', () => {
  const [base, times] = ['---\nstatus: Todo\ntags: [a]\n---\nThe plan is good.\n', { local: 2, remote: 1 }]
  const met = (local: string, remote: string, from = base) => {
    const { verdict, resolution } = diverge(from, local, remote, times)
    expect(verdict).toBe('minor')
    expect(mergedOn(from, local, remote)).toBe(resolution)
    return resolution
  }
  const [bare, one] = ['The plan is good.\n', '---\ntags: [a]\n---\nThe plan is good.\n']
  expect(met(bare, one.replace('[a]', '[a, b]'), one)).toBe(one.replace('[a]', '[a, b]'))
  expect(met(`---\nstatus: Doing\n---\n${bare}`, `---\ndue: 1\n---\n${bare}`, bare)).toBe(
    `---\nstatus: Doing\ndue: 1\n---\n${bare}`,
  )
  const far = [
    base.replace('Todo', 'Doing').replace('[a]', '[a, b]').replace('plan', 'big plan'),
    base.replace('Todo', 'Done').replace('[a]', '[c]').replace('good', 'very good'),
  ] as const
  expect(met(...far)).toBe('---\nstatus: Doing\ntags: [c, b]\n---\nThe big plan is very good.\n')
})
