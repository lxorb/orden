import { expect, test } from 'vitest'
import type { Load } from '../../crate/src/api'
import { showing } from './failed'

const WHYS = 'offline unknown refused broken unreachable slow certificate blocked loops download stopped empty other'
const url = 'https://a.test/'
test('each way a page fails has its own face and line, and a way on', () => {
  const all = [{ at: 'crashed' }, ...WHYS.split(' ').map((why) => ({ at: 'failed', url, why }))] as Load[]
  const seen = all.map((one) => showing(one, 'a.test'))
  const [lines, moods] = [new Set<string>(), new Set<string>()]
  for (const one of seen) {
    if (one.as !== 'card') throw new Error('a failed page shows a card')
    expect(one.acts).toEqual(['reload'])
    lines.add(one.line)
    moods.add(one.mood)
  }
  expect([lines.size, moods.size]).toEqual([all.length, all.length])
})
test('a page that takes long says so in its place, and only beside it while an older one still stands there', () => {
  const slow = (over: boolean) => showing({ at: 'slow', url, over }, 'a.test')
  expect(slow(false)).toMatchObject({ as: 'card', acts: ['stop', 'reload'] })
  expect(slow(true)).toMatchObject({ as: 'note', acts: ['stop', 'reload'] })
})
