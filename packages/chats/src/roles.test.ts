import { describe, expect, it } from 'vitest'
import { type Action, type Judged, judged, may, mayEvent, samePost } from './roles'
import type { Event, FileRef, Message, Poll, Post, Posting, Role } from './types'
import { fileNameOf } from './file-name'

const TABLE: [Action, Posting, [boolean, boolean, boolean]][] = [
  ['read', 'writers', [true, true, true]],
  ['read', 'owner', [true, true, true]],
  ['post', 'writers', [false, true, true]],
  ['post', 'owner', [false, false, true]],
  ['edit-own', 'writers', [false, true, true]],
  ['edit-own', 'owner', [false, true, true]],
  ['delete-own', 'owner', [false, true, true]],
  ['pin', 'writers', [false, true, true]],
  ['topic', 'writers', [false, true, true]],
  ['delete-any', 'writers', [false, false, true]],
  ['posting', 'writers', [false, false, true]],
  ['slowmode', 'writers', [false, false, true]],
]
const ROLES: Role[] = ['read', 'write', 'owner']
describe('who may do what', () => {
  it.each(TABLE)('%s where %s post', (action, posting, answers) => {
    expect(ROLES.map((role) => may(role, action, posting))).toEqual(answers)
  })
  it('gives nobody without a role anything', () => {
    for (const [action, posting] of TABLE) expect(may(null, action, posting)).toBe(false)
  })
})
describe('who may send an event', () => {
  const target = '01K6Z8Q3V8A0000000000000AB'
  const post: Event = { kind: 'post', id: 'e1', message: 'm1', body: 'hi' }
  const react: Event = { kind: 'react', id: 'e2', target, emoji: '👍', on: true }
  const edit: Event = { kind: 'edit', id: 'e3', target, body: 'hello' }
  const erase: Event = { kind: 'delete', id: 'e4', target }
  const topic: Event = { kind: 'meta', id: 'e5', topic: 'Chapters' }
  const both: Event = { kind: 'meta', id: 'e6', topic: 'Chapters', posting: 'owner' }
  const nothing: Event = { kind: 'meta', id: 'e7' }
  it('lets a reader send nothing, a reaction included', () => {
    for (const event of [post, react, edit, erase, topic]) {
      expect(mayEvent('read', event, true, 'writers')).toBe(false)
    }
  })
  it('lets a writer post and react unless only the owner posts', () => {
    expect(mayEvent('write', post, false, 'writers')).toBe(true)
    expect(mayEvent('write', react, false, 'writers')).toBe(true)
    expect(mayEvent('write', post, false, 'owner')).toBe(false)
    expect(mayEvent('write', react, false, 'owner')).toBe(false)
  })
  it('lets nobody edit somebody else’s message, the owner included', () => {
    expect(mayEvent('write', edit, true, 'writers')).toBe(true)
    expect(mayEvent('owner', edit, false, 'writers')).toBe(false)
  })
  it('lets the owner delete anybody’s message, a writer only their own', () => {
    expect(mayEvent('write', erase, true, 'writers')).toBe(true)
    expect(mayEvent('write', erase, false, 'writers')).toBe(false)
    expect(mayEvent('owner', erase, false, 'writers')).toBe(true)
  })
  it('asks for the strictest key a settings change sets', () => {
    expect(mayEvent('write', topic, false, 'writers')).toBe(true)
    expect(mayEvent('write', both, false, 'writers')).toBe(false)
    expect(mayEvent('owner', both, false, 'writers')).toBe(true)
  })
  it('takes a settings change that sets nothing from nobody', () => {
    expect(mayEvent('owner', nothing, false, 'writers')).toBe(false)
  })
})
describe('the order the account judges an event in', () => {
  const target = 'm1'
  const held = (deleted: boolean): Message => ({
    id: target,
    seq: 1,
    at: 1,
    author: 'user:ana',
    body: 'hi',
    alsoToChat: false,
    files: [],
    mentions: [],
    reactions: {},
    pinned: false,
    history: [],
    deleted,
    replies: 0,
  })
  const post: Post = { kind: 'post', id: 'e6', message: target, body: 'hi' }
  const events: Event[] = [
    { kind: 'edit', id: 'e1', target, body: 'again' },
    { kind: 'delete', id: 'e2', target },
    { kind: 'react', id: 'e3', target, emoji: '👍', on: true },
    { kind: 'pin', id: 'e4', target, on: true },
    { kind: 'vote', id: 'e5', target, answers: [0] },
    post,
    { kind: 'schedule', id: 'e7', sendAt: 9, post },
  ]
  const W = 'withdrawn'
  const cases: [Role, 'ana' | 'ben', 'held' | 'deleted' | 'missing', boolean, Judged[]][] = [
    ['write', 'ana', 'held', false, [null, null, null, null, null, null, null]],
    ['write', 'ana', 'held', true, [null, null, null, null, null, W, W]],
    ['write', 'ana', 'deleted', false, ['gone', null, 'gone', 'gone', 'gone', null, null]],
    ['write', 'ana', 'deleted', true, [W, W, W, W, W, W, W]],
    ['write', 'ben', 'deleted', false, ['gone', 'role', 'gone', 'gone', 'gone', null, null]],
    ['write', 'ana', 'missing', false, ['gone', 'withdraw', 'gone', 'gone', 'gone', null, null]],
    ['write', 'ana', 'missing', true, [W, W, W, W, W, W, W]],
    ['write', 'ben', 'held', false, ['role', 'role', null, null, null, null, null]],
    ['owner', 'ben', 'missing', false, ['gone', 'withdraw', 'gone', 'gone', 'gone', null, null]],
    ['read', 'ana', 'missing', false, ['gone', 'role', 'gone', 'gone', 'gone', 'role', 'role']],
    ['read', 'ana', 'missing', true, [W, W, W, W, W, W, W]],
  ]
  it.each(cases)(
    'judges the message before the right, then the right: a %s member %s, the message %s, taken back by them: %s',
    (role, name, state, withdrawn, answers) => {
      const message = state === 'missing' ? null : held(state === 'deleted')
      const who = name === 'ana' ? 'user:ana' : 'user:ben'
      const named = (event: Event) => (event.kind === 'post' || event.kind === 'schedule' ? null : message)
      expect(events.map((event) => judged({ who, role }, event, named(event), 'writers', withdrawn))).toEqual(answers)
    },
  )
  it('tells a writer that only the owner posts now', () => {
    expect(judged({ who: 'user:ana', role: 'write' }, post, null, 'owner', false)).toBe('posting')
  })
})
describe('two posts of one message say the same', () => {
  const file: FileRef = { hash: 'f'.repeat(64), name: fileNameOf('a.png'), size: 1, type: 'image/png', width: 4 }
  const poll: Poll = { question: 'q', answers: ['a', 'b'], several: false }
  const post: Post = { kind: 'post', id: 'e1', message: 'm1', body: 'hi', parent: 'm0', files: [file], poll }
  it('when their words, files, poll, parent, quote and place match, whatever their ids, mentions or preview', () => {
    expect(
      samePost(post, {
        ...post,
        id: 'e2',
        mentions: ['user:ana'],
        preview: { url: 'https://orden.so', title: 'Orden' },
      }),
    ).toBe(true)
  })
  it('whatever order the keys of a file or a poll were written in', () => {
    const files: FileRef[] = [{ width: 4, type: 'image/png', size: 1, name: fileNameOf('a.png'), hash: 'f'.repeat(64) }]
    expect(samePost(post, { ...post, files, poll: { several: false, answers: ['a', 'b'], question: 'q' } })).toBe(true)
  })
  it('when one was kept before its file name was cleaned, and the other names that file by its last part (lxorb/orden-issues#2210)', () => {
    const kept = JSON.parse(JSON.stringify({ ...post, files: [{ ...file, name: 'pictures/a.png' }] })) as Post
    expect(samePost(kept, post)).toBe(true)
  })
  const bare: Post = { kind: 'post', id: 'e1', message: 'm1', body: 'hi', parent: 'm0', files: [file] }
  const others: [string, Post][] = [
    ['words', { ...post, body: 'hello' }],
    ['files', { ...post, files: [] }],
    ['file names', { ...post, files: [{ ...file, name: fileNameOf('b.png') }] }],
    ['file bytes', { ...post, files: [{ ...file, hash: 'e'.repeat(64) }] }],
    ['poll answers', { ...post, poll: { ...poll, answers: ['b', 'a'] } }],
    ['poll kinds', { ...post, poll: { ...poll, several: true } }],
    ['polls', bare],
    ['parents', { ...post, parent: 'm9' }],
    ['quotes', { ...post, quote: 'm9' }],
    ['places', { ...post, alsoToChat: true }],
  ]
  it.each(others)('not when their %s differ', (_, other) => {
    expect([samePost(post, other), samePost(other, post)]).toEqual([false, false])
  })
})
