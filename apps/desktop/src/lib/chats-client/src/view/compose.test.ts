import type { Member } from '@orden/chats'
import { describe, expect, test } from 'vitest'
import { MOST_BODY } from '@orden/chats/limits'
import { asFile, enterDoes, LateDrafts, mentionAt, mentionChoices, mentionText, ordenAsked, trimmed } from './compose'

const plain = { shift: false, mod: false }
describe('Enter', () => {
  test('sends, as in every chat', () => {
    expect(enterDoes('hello', plain)).toBe('send')
    expect(enterDoes('> a quote', plain)).toBe('send')
  })
  test('goes on writing a fence or a list', () => {
    expect(enterDoes('```js\nconst a = 1', plain)).toBe('editor')
    expect(enterDoes('```js\nconst a = 1\n```\n', plain)).toBe('send')
    expect(enterDoes('- milk', plain)).toBe('editor')
    expect(enterDoes('1. first', plain)).toBe('editor')
    expect(enterDoes('- [ ] task', plain)).toBe('editor')
  })
  test('Shift is a new line, and Ctrl sends from anywhere', () => {
    expect(enterDoes('hello', { shift: true, mod: false })).toBe('line')
    expect(enterDoes('```\ncode', { shift: false, mod: true })).toBe('send')
  })
})
describe('mentions', () => {
  const members: Member[] = [
    { who: 'user:emil', name: 'Emil Vinu' },
    { who: 'user:lucile', name: 'Lucile Martin', nick: 'Lu' },
    { who: 'user:mia', name: 'Mia Lucas' },
    { who: 'user:eve', name: 'Ève' },
  ]
  test('the one being typed, and only one', () => {
    expect(mentionAt('hi @Lu', 6)).toEqual({ from: 3, query: 'Lu' })
    expect(mentionAt('@', 1)).toEqual({ from: 0, query: '' })
    expect(mentionAt('mail ana@example', 16)).toBeNull()
    expect(mentionAt('hi @Lu there', 12)).toBeNull()
    expect(mentionAt('@Lu\nnext', 8)).toBeNull()
  })
  test('who it could be: names first, then a word of a name, then here and everyone', () => {
    const who = (query: string) =>
      mentionChoices(query, members, 'user:emil').map((one) => (typeof one === 'string' ? one : one.who))
    expect(who('lu')).toEqual(['user:lucile', 'user:mia'])
    expect(who('e')).toEqual(['user:eve', 'everyone'])
    expect(who('h')).toEqual(['here'])
    expect(who('')).toEqual(['user:lucile', 'user:mia', 'user:eve', 'here', 'everyone'])
  })
  test('offers the reader’s own agent at the start of a message, and nowhere else', () => {
    const first = mentionChoices('o', members, 'user:emil', true)
    expect(first).toEqual(['orden'])
    expect(mentionChoices('o', members, 'user:emil')).toEqual([])
    expect(mentionText('orden')).toBe('@orden ')
  })
  test('writes the name the chat shows', () => {
    expect(mentionText(members[1]!)).toBe('@Lu ')
    expect(mentionText(members[2]!)).toBe('@Mia Lucas ')
    expect(mentionText('here')).toBe('@here ')
  })
  test('@orden first is a question to the reader’s agent, not a message', () => {
    expect(ordenAsked('@orden what did we decide?')).toBe('what did we decide?')
    expect(ordenAsked(' @ORDEN\nsum it up ')).toBe('sum it up')
    expect(ordenAsked('@orden')).toBe('')
    expect(ordenAsked('thanks @orden')).toBeNull()
    expect(ordenAsked('@nibble')).toBeNull()
  })
  test('a message is sent without blank lines either side', () => {
    expect(trimmed('\n\nhey @Lu\n\nand @everyone  \n\n')).toBe('hey @Lu\n\nand @everyone')
  })
})
describe('words longer than a message holds', () => {
  test('go as a file of the same words, and words that fit go as they are', async () => {
    expect(asFile('a'.repeat(MOST_BODY), 'Text')).toBeNull()
    const long = 'The heron stands still. '.repeat(Math.ceil(MOST_BODY / 24) + 1)
    const file = asFile(long, 'Text')
    expect(file?.name).toBe('Text.md')
    expect(await file?.text()).toBe(long)
  })
})
describe('a composer’s draft kept late (lxorb/orden-issues#2198)', () => {
  test('belongs to the account it was typed in, and says the person emptied it', () => {
    let here: string | null = 'me'
    const late = new LateDrafts(() => here)
    late.changed(false)
    late.changed(true)
    here = 'other'
    expect(late.late).toEqual({ as: 'me', emptied: true })
  })
  test('emptied by the composer itself, after a send, does not say the person emptied it', () => {
    const here: string | null = 'me'
    const late = new LateDrafts(() => here)
    late.changed(false)
    late.setting(() => late.changed(true))
    expect(late.late).toEqual({ as: 'me', emptied: false })
  })
  test('typed again after another account signed in belongs to that account', () => {
    let here: string | null = 'me'
    const late = new LateDrafts(() => here)
    late.changed(false)
    here = 'other'
    late.changed(false)
    expect(late.late).toEqual({ as: 'other', emptied: false })
  })
})
