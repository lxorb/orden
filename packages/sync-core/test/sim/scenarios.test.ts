import { describe, expect, test } from 'vitest'
import { frame, type Op } from '../../src/wire'
import { ReferenceAccount } from './account'
import { judge, ledger } from './checks'
import { Clock } from './network'

describe('a folder made apart and folded into one of its name (#2386)', () => {
  async function folded(after: Op[] = []) {
    const account = new ReferenceAccount(new Clock(), [])
    const send = (device: string, ops: Op[]) => account.handle(device, 'ops', frame({ ops }))
    await send('a', [{ op: 'a1', t: 'mkdir', id: 'here', parent: null, name: 'Trip', seen: 0 }])
    await send('b', [
      { op: 'b1', t: 'mkdir', id: 'away', parent: null, name: 'Trip', mergeable: true, seen: 0 },
      { op: 'b2', t: 'delete', id: 'away', seen: 0 },
      { op: 'b3', t: 'restore', id: 'away', seen: 0 },
    ])
    await send('a', after)
    const book = ledger(['here', 'away'])
    book.deleted.add('away')
    book.restored.add('away')
    return { view: await account.view(), book }
  }
  test('the account names the folder an id was folded into', async () => {
    const { view } = await folded()
    expect(view.aliases).toEqual({ away: 'here' })
    expect(view.entries.map((entry) => entry.id)).toEqual(['here'])
  })
  test('a folded id that was restored is found under the folder it was folded into', async () => {
    const { view, book } = await folded()
    expect(judge(book, view, [], [])).toEqual([])
    expect(judge(book, { ...view, aliases: {} }, [], [])).toContain('away was restored and is not there')
  })
  test('the folder it was folded into, deleted by another device, is not owed', async () => {
    const { view, book } = await folded([{ op: 'a2', t: 'delete', id: 'here', seen: 99 }])
    book.deleted.add('here')
    book.deletedBy.set('here', new Set([0]))
    expect(view.entries).toEqual([])
    expect(judge(book, view, [], [])).toEqual([])
    book.deletedBy.clear()
    expect(judge(book, view, [], [])).toContain('here was restored and is not there')
  })
})
describe('a marker both sides put at one point (lxorb/orden-issues#2115)', () => {
  const twice = (base: string, local: string, remote: string, text: string) =>
    judge(
      ledger([]),
      { entries: [], texts: { n: text }, versions: [] },
      [],
      [{ id: 'n', base, local, remote, times: { local: 1, remote: 2 }, held: false }],
    )
  test('may be said twice where both only added there, worded apart', () => {
    const [base, mine, theirs] = ['Intro.\n\nOutro.\n', 'mk5z ship on Monday.\n\n', 'mk5z ship on Tuesday.\n\n']
    const local = base.replace('Outro', `${mine}Outro`)
    const remote = base.replace('Outro', `${theirs}Outro`)
    expect(twice(base, local, remote, base.replace('Outro', `${mine}${theirs}Outro`))).toEqual([])
  })
  test.each([
    ['the mk1z', 'mk2z the eggs', 'mk2z the\nthe mk1z', 'mk2z the\nmk2z the eggs', 'mk2z'],
    [
      'plan mk1z we we we the',
      '# mk10z mk11z mk12z mk13z plan mk14z',
      '# mk15z mk11z mk10z mk12z\n\nplan mk1z we we we the',
      '# mk15z mk11z mk10z mk12z\n\n# mk10z mk11z mk12z mk13z plan mk14z',
      'mk10z',
    ],
  ])('is said twice where one side cut words a word away from it: %j', (base, local, remote, text, marker) => {
    expect(twice(base, local, remote, text)).toContain(`${marker} is in n twice`)
    expect(twice(base, remote, local, text)).toContain(`${marker} is in n twice`)
  })
})
