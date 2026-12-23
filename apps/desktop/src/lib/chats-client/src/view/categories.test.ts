import { describe, expect, test, vi } from 'vitest'
import { prompt } from '../../../ui-kit/src/api'
import { MemoryServer } from '../memory-server'
import type { ChatEntry } from '../shapes'
import { grouped, inSpace, makeChatIn, placeBefore } from './categories.svelte'
import { hostChats } from './host'
import { useStore } from './source.svelte'

const kind = (id: string, place: number, space = 's1') => ({ id, space, name: id, place })
const chat = (id: string, category: string | null = null) => ({ id, category }) as ChatEntry
describe('chat categories', () => {
  test('group the chats of a space, loose ones first and those of a gone category with them', () => {
    const categories = inSpace([kind('b', 2), kind('a', 1), kind('x', 0, 's2')], 's1')
    expect(categories.map((one) => one.id)).toEqual(['a', 'b'])
    const groups = grouped([chat('1'), chat('2', 'b'), chat('3', 'gone'), chat('4', 'a')], categories)
    expect(groups.map((one) => [one.category?.id ?? null, one.chats.map((c) => c.id)])).toEqual([
      [null, ['1', '3']],
      ['a', ['4']],
      ['b', ['2']],
    ])
  })
  test('a moved category lands between its new neighbours', () => {
    const all = [kind('a', 1), kind('b', 2), kind('c', 3)]
    expect(placeBefore(all, 'c', 'a')).toBe(0)
    expect(placeBefore(all, 'c', 'b')).toBe(1.5)
    expect(placeBefore(all, 'a', null)).toBe(4)
    expect(placeBefore(all, 'a', 'c')).toBe(2.5)
    expect(inSpace([], null)).toEqual([])
  })
  test('a chat made for a category stands in it, also where the account made it without one', async () => {
    const server = new MemoryServer('user:me')
    const chats = await server.store()
    useStore(chats)
    const category = await chats.makeCategory('/space', 'Trips')
    await chats.make('/space', 'Rome', category)
    const makeIn = (space: string, name: string) => {
      const chat = server.add(`${space}/${name}.chat`, [{ who: 'user:me', name: 'Me', role: 'owner' }])
      chats.relisted()
      return Promise.resolve(chat)
    }
    const remote = { makeIn, rename: vi.fn(), remove: vi.fn() }
    const undo = hostChats({ remote, makesIn: () => '/space', openEntry: () => undefined })
    vi.spyOn(prompt, 'ask').mockResolvedValue('Oslo')
    makeChatIn(category)
    await vi.waitFor(() => expect(chats.list.map((one) => one.category)).toEqual([category, category]))
    undo()
    await chats.forget()
  })
})
