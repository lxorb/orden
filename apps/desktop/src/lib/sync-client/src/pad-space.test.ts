import '../../sync-ports'
import { expect, test } from 'vitest'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { firstPass, freshDevice } from '../test/sim-device'

const NOTE = 'Scratchpad.md'
const WORDS = 'bread and milk\n'
const refused = (route: string, body: unknown) =>
  route === 'ops'
    ? { results: (body as { ops: { op: string }[] }).ops.map(({ op }) => ({ op, refused: 'role' })), cursor: 0 }
    : undefined
test('the file of the scratchpad, deleted or renamed by another program, is written again, and another file is let be', async () => {
  const account = new ReferenceAccount(new Clock(), [{ id: 'pad', name: NOTE, text: WORDS }])
  const { engine, disk, space } = await freshDevice(account, 'here', {}, refused, undefined, 'pad-1')
  const { root } = space().row
  const file = `${root}/${NOTE}`
  const told: unknown[] = []
  engine.on('said', (event) => told.push(event))
  engine.on('unsynced', (event) => told.push(event))
  expect(await firstPass(engine.core, space(), null)).toBe(true)
  await engine.pass('pad-1')
  expect(disk.files.get(file)).toBe(WORDS)
  await disk.remove(file)
  await engine.removed(file)
  for (let round = 0; round < 3; round += 1) await engine.pass('pad-1')
  expect(disk.files.get(file)).toBe(WORDS)
  await disk.move(file, `${root}/Other.md`)
  await engine.moved(file, `${root}/Other.md`)
  for (let round = 0; round < 3; round += 1) await engine.pass('pad-1')
  expect([...disk.files]).toEqual([[file, WORDS]])
  const stray = `${root}/Stray.md`
  await disk.typed(stray, 'of another program\n')
  await engine.created(stray, false, 'of another program\n')
  await engine.pass('pad-1')
  expect(disk.files.get(stray)).toBe('of another program\n')
  await disk.typed(file, `${WORDS}by another program\n`)
  const phone = await freshDevice(account, 'phone', {}, refused, undefined, 'pad-1')
  await firstPass(phone.engine.core, phone.space(), null)
  await phone.engine.pass('pad-1')
  const there = `${phone.space().row.root}/${NOTE}`
  await phone.disk.typed(there, `from the phone\n${WORDS}`)
  await phone.engine.foreign(there)
  await phone.engine.pass('pad-1')
  await engine.foreign(file)
  for (let round = 0; round < 3; round += 1) await engine.pass('pad-1')
  await phone.engine.pass('pad-1')
  const both = `from the phone\n${WORDS}by another program\n`
  expect([disk.files.get(file), [...phone.disk.files]]).toEqual([both, [[there, both]]])
  expect(told).toEqual([])
  expect(engine.waiting('pad-1')).toBe(false)
})
const CALL = 'call Ann about the rent'
const GONE = 'of a text no one has any more'
test.each([
  ['the record of it is lost', null],
  ['the text both had is gone', { cursor: 0, notes: { [NOTE]: { id: 'pad', version: 1, hash: GONE } } }],
])('where two devices wrote apart and %s, both texts stand, each line once, and no one is asked', async (_, record) => {
  const theirs = `milk\neggs\n\ntea\n`
  const account = new ReferenceAccount(new Clock(), [{ id: 'pad', name: NOTE, text: theirs }])
  const mine = { [NOTE]: `milk\neggs\n\nbread\nmilk\n` }
  const { engine, disk, space } = await freshDevice(account, 'here', mine, refused, undefined, 'pad-1')
  await firstPass(engine.core, space(), record)
  for (let round = 0; round < 3; round += 1) await engine.pass('pad-1')
  const both = `${theirs}\nbread\nmilk\n`
  expect([[...disk.files.values()], engine.held.notes, engine.waiting('pad-1')]).toEqual([[both], [], false])
  const phone = await freshDevice(account, 'phone', {}, refused, undefined, 'pad-1')
  await firstPass(phone.engine.core, phone.space(), null)
  await phone.engine.pass('pad-1')
  expect([...phone.disk.files.values()]).toEqual([both])
})
test('two devices that rewrote one long line apart keep both lines, and no one is asked', async () => {
  const account = new ReferenceAccount(new Clock(), [{ id: 'pad', name: NOTE, text: `${CALL}\n` }])
  const [here, phone] = await Promise.all(
    ['here', 'phone'].map((name) => freshDevice(account, name, {}, refused, undefined, 'pad-1')),
  )
  if (!here || !phone) throw new Error('no device')
  const lines = [
    'the landlord wants the money by Friday, so ask the bank first and then write to them\n',
    'nothing is owed any more, as the whole of it went out with the salary of last month\n',
  ]
  for (const one of [here, phone]) {
    await firstPass(one.engine.core, one.space(), null)
    await one.engine.pass('pad-1')
  }
  for (const [at, one] of [phone, here].entries()) {
    const file = `${one.space().row.root}/${NOTE}`
    await one.disk.typed(file, lines[at] ?? '')
    await one.engine.foreign(file)
  }
  for (let round = 0; round < 3; round += 1) for (const one of [phone, here]) await one.engine.pass('pad-1')
  const [words, there] = [here, phone].map(({ disk }) => [...disk.files.values()])
  expect(words).toEqual([`${lines[0] ?? ''}\n${lines[1] ?? ''}`])
  expect([there, here.engine.held.notes, phone.engine.held.notes]).toEqual([words, [], []])
})
