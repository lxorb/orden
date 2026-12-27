import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Notice } from './notify'

const world = vi.hoisted(() => ({
  asked: [] as { command: string; args: Record<string, unknown> | undefined }[],
  held: [] as { id: string; lead: string; text?: string }[],
  bell: () => Promise.resolve(),
}))
vi.mock('../../platform/src/api', () => ({
  isDesktop: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    world.asked.push({ command, args })
    if (command === 'notice_press_taken') world.held = world.held.filter((one) => one.id !== args?.id)
    return Promise.resolve(command === 'notices_pressed' ? [...world.held] : null)
  },
}))
vi.mock('../../windows/src/api', () => ({
  hearThenTake: async (_name: string, take: () => Promise<void>) => {
    world.bell = take
    await take()
    return () => undefined
  },
}))
const CHAT: Notice = {
  title: 'Lucile',
  body: 'The figures are in',
  tag: 'c_1',
  from: '#thesis',
  silent: true,
  lead: { to: 'chat', chat: 'c_1', message: 'm1', as: 'ada', replied: { seq: 4 } },
  reply: { placeholder: 'Reply', send: 'Send' },
}
async function page(reply: (words: string) => Promise<boolean> = () => Promise.resolve(true)) {
  vi.resetModules()
  const done: unknown[] = []
  const { providePort } = await import('@orden/contracts')
  providePort('notices', {
    open: (lead) => done.push(['open', lead]),
    reply: async (lead, words, id) => {
      const went = await reply(words)
      if (went) done.push(['reply', lead, words, id])
      return went
    },
  })
  return { ...(await import('./api')), done }
}
const leadShown = () => {
  const { notice } = world.asked.find((one) => one.command === 'notice_show')?.args as { notice: { lead: string } }
  return notice.lead
}
beforeEach(() => {
  world.asked = []
  world.held = []
})
describe('notices on a desktop', () => {
  it('names a notice by plain characters the crate takes, the same each time, however its tag is written', async () => {
    const { notify, unshow } = await page()
    for (const tag of ['time-goal:6f1c:1762473600000', 'whatsapp\nme@example.org\nchat 1', 'x'.repeat(80)]) {
      world.asked = []
      notify('Goal reached', 'Uni', tag)
      notify('Goal reached', 'Uni', tag)
      unshow(tag)
      await vi.waitFor(() => expect(world.asked).toHaveLength(3))
      const tags = world.asked.map((one) => (one.args?.notice as { tag?: string } | undefined)?.tag ?? one.args?.name)
      expect(new Set(tags).size).toBe(1)
      expect(tags[0]).toMatch(/^[A-Za-z0-9_-]{1,64}$/)
    }
  })
  it('hands the crate the words, the tag, the answer field and where it leads', async () => {
    ;(await page()).show(CHAT)
    expect(world.asked).toEqual([
      { command: 'notice_show', args: { notice: { ...CHAT, lead: JSON.stringify(CHAT.lead) } } },
    ])
  })
  it('are carried out by any page from what the notice says, also one loaded after it was shown (lxorb/orden-issues#2983)', async () => {
    ;(await page()).show(CHAT)
    const lead = leadShown()
    const later = await page()
    world.held = [
      { id: 'p1', lead },
      { id: 'p2', lead, text: ' on it ' },
      { id: 'p3', lead, text: '   ' },
      { id: 'p4', lead: 'null' },
    ]
    await later.hearPresses()
    expect(later.done).toEqual([
      ['open', CHAT.lead],
      ['reply', CHAT.lead, 'on it', 'p2'],
    ])
    expect(world.held).toEqual([])
  })
  it('stay with the crate until they are carried out, and hold up no other (lxorb/orden-issues#2983)', async () => {
    const answers = [() => Promise.resolve(false), () => Promise.reject(new Error('the disk is full'))]
    const { show, hearPresses, done } = await page(() => (answers.shift() ?? (() => Promise.resolve(true)))())
    show(CHAT)
    const lead = leadShown()
    world.held = [
      { id: 'p1', lead, text: 'one' },
      { id: 'p2', lead, text: 'two' },
      { id: 'p3', lead },
    ]
    await hearPresses()
    expect([world.held.map((one) => one.id), done]).toEqual([['p1', 'p2'], [['open', CHAT.lead]]])
    await world.bell()
    expect(world.held).toEqual([])
    expect(done.slice(1)).toEqual([
      ['reply', CHAT.lead, 'one', 'p1'],
      ['reply', CHAT.lead, 'two', 'p2'],
    ])
  })
})
