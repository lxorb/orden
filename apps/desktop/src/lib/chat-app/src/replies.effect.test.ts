import { expect, onTestFinished, test, vi } from 'vitest'
import { watchReplies } from './replies.svelte'

const CHAT = `c_${'b'.repeat(32)}`
const PUSH = `orden-chat://chat/${CHAT}?message=m9`
test('every reply typed on a push stays on the phone until the outbox of its own account holds it, in its thread (lxorb/orden-issues#2526, lxorb/orden-issues#2194)', async () => {
  let held = [
    { id: 'r1', link: `${PUSH}&as=ada&parent=m1`, words: ' first ' },
    { id: 'r2', link: PUSH, words: 'second' },
    { id: 'r3', link: `${PUSH}&as=ben`, words: 'another account' },
  ]
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    askForTheFrame: () => (window as unknown as { __ordenFrame: (word: string) => void }).__ordenFrame('word'),
    replies: () => JSON.stringify(held),
    replyTaken: (_said: string, id: string) => {
      held = held.filter((one) => one.id !== id)
    },
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const sent: unknown[] = []
  let refused = 0
  const chats = {
    ready: true,
    accountId: 'ada',
    full: true,
    answer: () => Promise.resolve(false),
    post: (chat: string, draft: object) => {
      if (!chats.full) return Promise.resolve(sent.push({ chat, ...draft }))
      refused++
      return Promise.reject(new Error('the disk is full'))
    },
  }
  const watching = watchReplies(chats)
  onTestFinished(watching.stop)
  await vi.waitFor(() => expect(refused).toBe(2))
  expect(held).toHaveLength(3)
  chats.full = false
  watching.take()
  watching.take()
  await vi.waitFor(() => expect(held.map((one) => one.id)).toEqual(['r3']))
  expect(sent).toEqual([
    { chat: CHAT, body: 'first', account: 'ada', message: 'r1', parent: 'm1' },
    { chat: CHAT, body: 'second', account: 'ada', message: 'r2' },
  ])
})
