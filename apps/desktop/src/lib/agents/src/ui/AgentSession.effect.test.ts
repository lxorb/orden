import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { elapse, settle } from '../../../../../test/effects/settle'

const opened = vi.hoisted(() => ({ pages: [] as string[] }))
const { workspace } = await import('../../../workspace/src/api')
vi.spyOn(workspace, 'openPage').mockImplementation((url: string) => {
  opened.pages.push(url)
  return `reader-${String(opened.pages.length)}`
})
const { FakeCrate } = await import('../fake')
const { ended, start, started } = await import('./live.svelte')
const { MOST_LOG_LINES } = await import('./activity.svelte')
const AgentSession = (await import('./AgentSession.svelte')).default
afterEach(() => {
  ended()
  opened.pages = []
  document.body.innerHTML = ''
})
async function drawn(holding = true) {
  const fake = new FakeCrate()
  fake.holding = holding
  void fake.hear(start(fake))
  fake.connect('Claude Code')
  const tab = fake.open('claude-code', 'https://shop.example/cart', 'Cart')
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(AgentSession, { target, props: { agent: 'claude-code' } })
  await settle()
  return { fake, tab, target, close: () => void unmount(shown) }
}
const row = (id: string) => document.querySelector<HTMLButtonElement>(`button[data-agent-tab="${id}"]`)
const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]')
test("an agent's tab opens large, with the page as the agent sees it", async () => {
  const { fake, tab, close } = await drawn()
  expect(row(tab.id)?.disabled).toBe(false)
  row(tab.id)?.click()
  await settle()
  expect(sheet()?.getAttribute('aria-label')).toBe('Cart')
  const picture = sheet()?.querySelector('img')
  expect(picture?.getAttribute('src')).toBe(`data:image/png;base64,${btoa(`${tab.url}#1`)}`)
  expect(fake.asked.filter((one) => one.command === 'peek')).toHaveLength(1)
  fake.act('claude-code', tab.id, 'browser_click')
  await settle()
  expect(sheet()?.querySelector('img')?.getAttribute('src')).toBe(`data:image/png;base64,${btoa(`${tab.url}#2`)}`)
  close()
})
test("an agent's tab opens on a window that does not hold the agents' pages", async () => {
  const { tab, close } = await drawn(false)
  expect(row(tab.id)?.disabled).toBe(false)
  row(tab.id)?.click()
  await settle()
  expect(sheet()).not.toBeNull()
  close()
})
test('taking the tab over makes it a reader tab and closes the view', async () => {
  const { fake, tab, close } = await drawn()
  row(tab.id)?.click()
  await settle()
  const take = [...(sheet()?.querySelectorAll('button') ?? [])].find((one) => one.textContent.trim() === 'Take over')
  take?.click()
  await settle()
  expect(opened.pages).toEqual([tab.url])
  expect(fake.asked.some((one) => one.command === 'adopt')).toBe(true)
  expect(sheet()).toBeNull()
  close()
})
test("a tab's site in punycode reads as itself though no web page was ever opened", async () => {
  const { fake, close } = await drawn()
  const tab = fake.open('claude-code', 'https://xn--mnchen-3ya.de/stadt')
  flushSync()
  const meta = () => row(tab.id)?.querySelector('.orden-row-meta')?.textContent
  expect(meta()).toBe('xn--mnchen-3ya.de')
  await settle()
  expect(meta()).toBe('münchen.de')
  expect(row(tab.id)?.querySelector('.orden-row-label')?.textContent).toBe('münchen.de')
  close()
})
test('the view closes when the agent closes the tab', async () => {
  const { fake, tab, close } = await drawn()
  row(tab.id)?.click()
  await settle()
  expect(sheet()).not.toBeNull()
  fake.emit({ kind: 'closed', agent: 'claude-code', id: tab.id })
  await settle()
  expect(sheet()).toBeNull()
  close()
})
test("an agent's question is still there in a page loaded again, and goes for every page once answered (lxorb/orden-issues#3214)", async () => {
  const { fake, close } = await drawn()
  const asked = { agent: 'claude-code', kind: 'choice', message: 'Deploy?', choices: ['Yes', 'No'] } as const
  const question = fake.question({ ...asked, choices: [...asked.choices] })
  const { id } = question
  close()
  ended()
  void fake.hear(start(fake))
  const again = mount(AgentSession, { target: document.body, props: { agent: 'claude-code' } })
  await settle()
  fake.emit({ kind: 'questioned', question })
  expect(started(fake).seen.asked).toEqual([question])
  await settle()
  const yes = [...document.querySelectorAll('button')].find((one) => one.textContent.trim() === 'Yes')
  yes?.click()
  await settle()
  expect(fake.asked.find((one) => one.command === 'reply')?.args).toEqual([id, 'Yes'])
  expect(started(fake).seen.asked).toEqual([])
  void unmount(again)
})
test("the day's log is read on from where the last read stopped, not whole each time", async () => {
  const { fake, tab, close } = await drawn()
  const activity = started(fake)
  fake.act('claude-code', tab.id, 'browser_click')
  await activity.readLog()
  fake.act('claude-code', tab.id, 'browser_type')
  fake.act('claude-code', tab.id, 'browser_snapshot')
  await activity.readLog()
  const from = fake.asked.filter((one) => one.command === 'log').map((one) => one.args[1])
  expect(from.at(-1)).toBe(fake.lines.length - 2)
  expect(activity.lines).toEqual(fake.lines)
  close()
})
test("a long day's log keeps only its latest lines, however often it is read on", async () => {
  const { fake, tab, close } = await drawn()
  const activity = started(fake)
  for (let read = 0; read < 4; read++) {
    for (let at = 0; at < MOST_LOG_LINES / 2; at++)
      fake.lines.push({ at, agent: 'claude-code', verb: 'browser_click', tab: tab.id, args: {} })
    await activity.readLog()
  }
  expect(activity.lines).toHaveLength(MOST_LOG_LINES)
  expect(activity.lines.at(-1)).toEqual(fake.lines.at(-1))
  expect(activity.lines[0]).toEqual(fake.lines.at(-MOST_LOG_LINES))
  close()
})
test('an agent that never pauses still has its calls read in, about once a second', async () => {
  vi.useFakeTimers()
  try {
    const { fake, tab, close } = await drawn()
    const reads = () => fake.asked.filter((one) => one.command === 'log').length
    const before = reads()
    for (let at = 0; at < 12; at++) {
      fake.act('claude-code', tab.id, 'browser_click')
      flushSync()
      await elapse(400)
    }
    expect(reads() - before).toBeGreaterThanOrEqual(4)
    close()
  } finally {
    vi.useRealTimers()
  }
})
