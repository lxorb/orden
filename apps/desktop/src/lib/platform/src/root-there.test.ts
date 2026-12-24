import { expect, test } from 'vitest'
import { isRoot, judgeRoot, type Proof, UNTOLD_ROOT } from './api'

const IDS = [null, UNTOLD_ROOT, 'drive', 'other'] as const
const COUNTS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [3, 0],
  [3, 1],
  [3, 3],
] as const
const PROOFS: Proof[] = ['unasked', 'bare', 'known', 'unread', 'none']
const ALL = IDS.flatMap((known) =>
  [undefined, 'drive', 'other'].flatMap((left) =>
    IDS.flatMap((now) =>
      COUNTS.flatMap(([tracked, found]) =>
        [true, false].flatMap((holding) =>
          PROOFS.map((proof) => ({ known, left, now, tracked, found, holding, proof })),
        ),
      ),
    ),
  ),
)
const judged = ({ known, left, now, tracked, found, holding, proof }: (typeof ALL)[number]) =>
  judgeRoot({ rootId: known, left }, now, tracked, found, holding, proof)
const NAMED = {
  'has no id now': (one: (typeof ALL)[number]) => one.now === null,
  'is the one last seen there, or the one left for it': ({ known, left, now }: (typeof ALL)[number]) =>
    now !== null && (now === known || now === left),
}
test('every folder is taken, waited for, or told to be a stranger, and only one with an id written down is away', () => {
  for (const one of ALL) {
    const { known, now, tracked, found, proof } = one
    const said = judged(one)
    const answer = isRoot(said) ? 'taken' : said
    const seen = !tracked || found > 0
    const expected = NAMED['has no id now'](one)
      ? 'unread'
      : NAMED['is the one last seen there, or the one left for it'](one)
        ? 'taken'
        : known !== null
          ? seen && now !== UNTOLD_ROOT
            ? 'taken'
            : 'away'
          : seen || proof === 'bare' || proof === 'known'
            ? 'taken'
            : proof === 'unread'
              ? 'unread'
              : 'stranger'
    expect(answer, JSON.stringify(one)).toBe(expected)
  }
})
test('a missing file is a delete only in the very folder last seen there', () => {
  for (const one of ALL) {
    const said = judged(one)
    if (isRoot(said) && said.absent) expect([one.known, one.known]).toEqual([one.now, said.rootId])
  }
})
