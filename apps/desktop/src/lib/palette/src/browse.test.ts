import { describe, expect, test } from 'vitest'
import { browse } from './browse'
import { commandRow, type Row } from './kinds'
import { command } from './world.fixture'

const COMMANDS = [
  command('print', 'Print'),
  command('new', 'New note'),
  command('reading', 'Reading'),
  command('split-right', 'Split right'),
  command('history', 'Version history'),
  command('feedback', 'Send feedback'),
]
const seen = (rows: readonly Row[]) => rows.map((row) => [row.head ?? '', row.label])
describe('the palette with nothing typed', () => {
  test('follows what was used lately with the groups a menu has, each under its name', () => {
    expect(seen(browse([commandRow(command('reopen', 'Reopen closed tab'))], COMMANDS))).toEqual([
      ['', 'Reopen closed tab'],
      ['This note', 'Version history'],
      ['', 'Print'],
      ['View', 'Reading'],
      ['Create', 'New note'],
      ['Help', 'Send feedback'],
    ])
  })
  test('leaves out a group none of whose rows is there', () => {
    expect(seen(browse([], [command('new', 'New note')]))).toEqual([['Create', 'New note']])
  })
  test('names every row apart, so the arrows pass a command that was used lately and is in the menu too', () => {
    const names = browse([commandRow(command('print', 'Print'))], COMMANDS).map((row) => row.name)
    expect(new Set(names).size).toBe(names.length)
  })
})
