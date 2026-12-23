import { flushSync } from 'svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { draw, listed, panel } from '../test/stage.svelte'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
vi.mock('../../gates/src/api', async (actual) => ({
  ...(await actual<typeof import('../../gates/src/api')>()),
  opencodeOn: () => true,
}))
localStorage.setItem('orden:opencode-since', '1000')
const { openCodeSessions } = await import('../../ai-chat/src/opencode/sessions.svelte')
const Threads = (await import('./Threads.svelte')).default
const Composer = (await import('./Composer.svelte')).default
beforeEach(() => {
  openCodeSessions.set('Herons', 'ses_1')
  panel.heads = [listed('Herons', 2000), listed('Kestrels', 500)]
})
describe('earlier chats with the OpenCode engine (#2470)', () => {
  test('wait under Earlier chats, apart from the chats OpenCode answers', () => {
    const { target, texts } = draw(Threads, { rail: true })
    const titles = () => texts('.row .title')
    expect(titles()).toEqual(['Herons'])
    const rest = [...target.querySelectorAll('button')].find((one) => one.textContent.includes('Earlier chats'))
    expect(rest?.textContent).toContain('1')
    rest?.click()
    flushSync()
    expect(titles()).toEqual(['Herons', 'Kestrels'])
  })
  test('open to be read, with a New chat in place of the message box the others keep', () => {
    const composer = (id: string) => {
      panel.head = { id, title: id, mode: 'approve', model: 'm', effort: 'auto', kept: true, usage: {} }
      return draw(Composer)
    }
    const { target, texts, button, close } = composer('Kestrels')
    expect(target.querySelector('textarea')).toBeNull()
    expect(texts('.earlier').join()).toContain('can be read, not continued')
    button('New chat')?.click()
    expect(panel.newThread).toHaveBeenCalled()
    close()
    const answered = composer('Herons').target
    expect(answered.querySelector('textarea')).not.toBeNull()
    expect(answered.querySelector('.earlier')).toBeNull()
  })
})
