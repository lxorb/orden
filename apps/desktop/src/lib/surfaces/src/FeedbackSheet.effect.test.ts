import 'fake-indexeddb/auto'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { account } from '../../accounts/src/api'
import { feedback } from '../../feedback/src/api'
import { owed } from '../../held-database/src/api'
import FeedbackSheet from './FeedbackSheet.svelte'

const net = vi.hoisted(() => ({ asked: [] as string[], answer: (): void => undefined }))
vi.mock('../../accounts/src/api', () => ({
  request: (_path: string, { body }: { body: { text: string } }) => {
    net.asked.push(body.text)
    return new Promise((done) => (net.answer = () => done({ ok: true, url: null })))
  },
}))
const rows = owed<{ key: string; text: string }>('draft')
const onDisk = async (who: string) => (await rows.of(who)).map((one) => one.value.text)
test('a report shows the words kept for it, sends what it shows, and leaves what another account began (lxorb/orden-issues#3048)', async () => {
  await rows.owe('nobody', 'feedback', { key: 'feedback', text: 'It broke' })
  await rows.owe('bo', 'feedback', { key: 'feedback', text: 'Of bo' })
  const target = document.body.appendChild(document.createElement('div'))
  const view = mount(FeedbackSheet, { target })
  feedback.show()
  flushSync()
  const field = () => target.querySelector('textarea')
  await vi.waitFor(() => expect(field()?.value).toBe('It broke'))
  account.token = 'token-bo'
  account.user = { id: 'bo', email: 'bo@example.com', name: null }
  await settle()
  expect(field()?.value).toBe('It broke')
  target.querySelector('form')?.requestSubmit()
  await vi.waitFor(() => expect(net.asked).toEqual(['It broke']))
  net.answer()
  await vi.waitFor(async () => expect([await onDisk('nobody'), await onDisk('bo')]).toEqual([[], ['Of bo']]))
  feedback.show()
  flushSync()
  await vi.waitFor(() => expect(field()?.value).toBe('Of bo'))
  await unmount(view)
})
