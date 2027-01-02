import { mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { elapse, settle } from '../../../../../test/effects/settle'
import { account } from '../../../accounts/src/api'
import { workspace } from '../../../workspace/src/api'
import { chatHosting, loadChatTab } from '../api'
import { ChatPage } from './chat.svelte'
import { conversation } from './seed'

test('a quote goes with the next post and leaves the composer, and ↑ edits the reader’s own last message', async () => {
  const { page, mine, theirs } = await conversation()
  expect(page.lastOwn()?.id).toBe(mine.id)
  page.doing = { t: 'quote', message: theirs }
  await page.post('yes')
  expect(page.doing).toBeNull()
  await vi.waitFor(() => expect(page.messages.at(-1)).toMatchObject({ body: 'yes', quote: theirs.id }))
  page.close()
})
test('sending puts the reader at the end, with the newest messages, wherever the chat was open (lxorb/orden-issues#2566)', async () => {
  const { page, mine } = await conversation()
  page.place = { key: mine.id, offset: 0 }
  page.repliesAtEnd = false
  const latest = vi.spyOn(page.view, 'latest')
  vi.spyOn(page.view, 'atEnd', 'get').mockReturnValueOnce(false)
  await page.post('a reply', { parent: mine.id })
  expect([page.place, page.repliesAtEnd]).toEqual([{ key: mine.id, offset: 0 }, true])
  expect(latest).not.toHaveBeenCalled()
  await page.post('at the end')
  expect(page.place).toBe('end')
  expect(latest).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(page.messages.at(-1)?.body).toBe('at the end'))
  expect(page.view.atEnd).toBe(true)
  page.close()
})
test('a chat stands at its file, and one with no file here at its own place on the account', async () => {
  const { page } = await conversation()
  const { entry } = page
  if (!entry) throw new Error('no entry')
  const asked = vi.spyOn(page.view, 'entry', 'get')
  const homes = [entry, { ...entry, path: null, file: 'n1' }, null].map((one) => {
    asked.mockReturnValue(one)
    return page.home
  })
  expect(homes).toEqual([entry.path, { shared: 'n1', vault: false }, { shared: page.id, vault: false }])
  page.close()
})
test('a jump to a message of the chat takes away replies that cover it, and leaves replies beside it (lxorb/orden-issues#2560)', async () => {
  const { page, mine, theirs } = await conversation()
  for (const narrow of [true, false]) {
    const open = new ChatPage(page.id, () => narrow)
    open.reply(theirs.id)
    await open.jump(mine.id)
    expect([open.replying, open.flashed]).toEqual([narrow ? null : theirs.id, mine.id])
    open.membersOver = true
    expect(open.covered).toBe(narrow)
    await open.jump(mine.id)
    expect(open.covered).toBe(false)
    open.close()
  }
  page.close()
})
async function shown(chat: string, height: number) {
  const room = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(height)
  const resized = new Set<() => void>()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly seen = new Set<Element>()
      constructor(told: ResizeObserverCallback) {
        resized.add(() =>
          told(
            [...this.seen].map((target) => ({ target, borderBoxSize: [] }) as never),
            this,
          ),
        )
      }
      observe = (node: Element) => this.seen.add(node)
      unobserve = (node: Element) => this.seen.delete(node)
      disconnect = () => this.seen.clear()
    },
  )
  const { default: ChatTab } = await loadChatTab()
  const tab = mount(ChatTab, { target: document.body, props: { chat } })
  await vi.waitFor(() => expect(document.querySelector('.message')).not.toBeNull())
  return {
    async resize(to: number) {
      room.mockReturnValue(to)
      for (const tell of resized) tell()
      await settle()
    },
    async close() {
      await unmount(tab)
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    },
  }
}
test('a chat that is not shown asks for no older messages, until it is shown (lxorb/orden-issues#3244)', async () => {
  const { page } = await conversation()
  const older = vi.spyOn(page.view, 'older').mockResolvedValue()
  vi.spyOn(page.view, 'atStart', 'get').mockReturnValue(false)
  const tab = await shown(page.id, 0)
  const asked = async (height: number) => {
    await tab.resize(height)
    return older.mock.calls.length
  }
  expect(await asked(0)).toBe(0)
  const once = await asked(600)
  expect(once).toBeGreaterThan(0)
  expect(await asked(0)).toBe(once)
  expect(await asked(600)).toBeGreaterThan(once)
  await tab.close()
  page.close()
})
test('a chat in front is read only while somebody is here, and as soon as they are back (lxorb/orden-issues#2300)', async () => {
  const { page, theirs } = await conversation()
  const read = vi.spyOn(ChatPage.prototype, 'seen')
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  account.hereFrom(() => 'away')
  const tab = await shown(page.id, 600)
  await tab.resize(600)
  expect(read).not.toHaveBeenCalled()
  account.hereFrom(() => 'active')
  await settle()
  expect(read).toHaveBeenCalledWith(theirs.seq)
  await tab.close()
  page.close()
})
test('a press on a link in a message hands on the note, heading and block it names, and only an address goes to the web (lxorb/orden-issues#3476)', async () => {
  const { page } = await conversation()
  await loadChatTab()
  const [openPlace, followHref] = [vi.fn(), vi.fn()]
  const undo = (await chatHosting()).hostChats({ openPlace, followHref })
  await page.post('[[Plan#To pack]] [[Plan#^day-1]] [plan](Trip%20plan.md#Later) [[//orden.so|Plan]] [web](//orden.so)')
  const tab = await shown(page.id, 600)
  const links = () => [...document.querySelectorAll<HTMLElement>('.message .body a')]
  await vi.waitFor(() => expect(links()).toHaveLength(5))
  for (const link of links()) link.click()
  const place = (target: string, heading: string | null, block: string | null) => [
    { target, heading, block },
    page.home,
  ]
  expect(openPlace.mock.calls).toEqual([
    place('Plan', 'to-pack', null),
    place('Plan', null, 'day-1'),
    place('Trip plan.md', 'Later', null),
    place('//orden.so', null, null),
  ])
  expect(followHref.mock.calls.map(([href]: unknown[]) => href)).toEqual(['//orden.so'])
  undo()
  const opened = vi.spyOn(workspace, 'followLink').mockResolvedValue()
  links()[0]?.click()
  const jump = { path: 'Plan', target: 'Plan', heading: 'to-pack', block: null, page: null }
  expect(opened).toHaveBeenCalledWith(jump, 'plain', page.home)
  await tab.close()
  page.close()
})
test('a poll shows its results at the moment it ends, not at the next minute (lxorb/orden-issues#3379)', async () => {
  const { page } = await conversation()
  const { default: ChatTab } = await loadChatTab()
  vi.useFakeTimers({ now: Date.now() })
  const ends = Date.now() + 90_500
  await page.post('', { poll: { question: 'Where', answers: ['Here', 'There'], several: false, ends } })
  const tab = mount(ChatTab, { target: document.body, props: { chat: page.id } })
  const about = () => document.querySelector('.poll .about')?.textContent
  await elapse(1000)
  expect(about()).toBe('Select one')
  await elapse(ends - Date.now() - 1)
  expect(about()).toBe('Select one')
  await elapse(1)
  expect(about()).toBe('Final results')
  await unmount(tab)
  vi.useRealTimers()
  page.close()
})
test('members that find no room beside a chat and its replies open over them, and stay chosen for a wide tab (lxorb/orden-issues#3388)', async () => {
  Element.prototype.scrollTo = () => undefined
  const { page, theirs } = await conversation()
  await page.post('a reply', { parent: theirs.id })
  const { default: ChatTab } = await loadChatTab()
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(700)
  const tab = mount(ChatTab, { target: document.body, props: { chat: page.id } })
  const press = async (which: string) => {
    await vi.waitFor(() => expect(document.querySelector(which)).not.toBeNull())
    document.querySelector<HTMLElement>(which)?.click()
    await settle()
  }
  const width = () => document.querySelector<HTMLElement>('aside[aria-label=Members]')?.style.width
  await press('button[aria-label=Members]')
  expect(width()).toBe('240px')
  await press('.message .replies')
  await vi.waitFor(() => expect(width()).toBeUndefined())
  await press('button[aria-label=Members]')
  expect(width()).toBe('')
  await press('aside[aria-label=Replies] [aria-label=Close]')
  expect(width()).toBe('240px')
  await press('.message .replies')
  await vi.waitFor(() => expect(width()).toBeUndefined())
  await unmount(tab)
  vi.restoreAllMocks()
  page.close()
})
