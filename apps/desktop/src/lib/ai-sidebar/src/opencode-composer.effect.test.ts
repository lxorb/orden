import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { draw, panel, press } from '../test/stage.svelte'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
vi.mock('../../gates/src/api', async (actual) => ({
  ...(await actual<typeof import('../../gates/src/api')>()),
  opencodeOn: () => true,
}))
vi.mock('../../opencode-client/src/api', async (actual) => ({
  ...(await actual<typeof import('../../opencode-client/src/api')>()),
  opencode: {
    agents: () =>
      Promise.resolve([
        { name: 'build', mode: 'primary', description: 'Builds' },
        { name: 'plan', mode: 'primary', description: 'Plans' },
        { name: 'explore', mode: 'subagent' },
        { name: 'notes', mode: 'primary', description: 'Tidies notes' },
        { name: 'title', mode: 'primary', hidden: true },
      ]),
    providers: () =>
      Promise.resolve({
        all: [
          { id: 'anthropic', name: 'Anthropic', models: {} },
          { id: 'openai', name: 'OpenAI', models: {} },
        ],
        connected: ['anthropic', 'openai'],
        default: {},
      }),
  },
}))
const { menu } = await import('../../ui-kit/src/api')
const { openCodeAgents } = await import('../../ai-chat/src/opencode/agents.svelte')
const Composer = (await import('./Composer.svelte')).default
const ModelPicker = (await import('./ModelPicker.svelte')).default
const menus: string[][] = []
beforeEach(() => {
  menus.length = 0
  panel.head = { id: 'c1', mode: 'approve', model: 'anthropic/claude', effort: 'auto', kept: true, usage: {} }
  vi.spyOn(menu, 'show').mockImplementation((_event, items) => {
    menus.push(items.flatMap((one) => (one ? [one.label] : [])))
    items.find((one) => one?.label === 'Notes')?.run()
    return 0
  })
})
afterEach(() => vi.restoreAllMocks())
describe('the composer with the OpenCode engine (#2470)', () => {
  test('offers the three permission presets, and steps between Approve and Auto alone with the mode key', () => {
    const { target } = draw(Composer)
    target.querySelector<HTMLButtonElement>('.controls .mode:not(.agent)')?.click()
    expect(menus).toEqual([['Approve', 'Auto', 'Full permissions']])
    press(target.querySelector('textarea'), 'Tab', { shiftKey: true })
    expect(panel.setMode).toHaveBeenLastCalledWith('auto')
    expect(panel.nextMode).not.toHaveBeenCalled()
  })
  test('chooses the chat’s agent from OpenCode’s, leaving out helpers and hidden ones', async () => {
    const { target, texts } = draw(Composer)
    expect(texts('.controls .agent')).toEqual(['Build'])
    target.querySelector<HTMLButtonElement>('.controls .agent')?.click()
    await vi.waitFor(() => expect(menus).toEqual([['Build', 'Plan', 'Notes']]))
    flushSync()
    expect(openCodeAgents.of('c1')).toBe('notes')
    expect(texts('.controls .agent')).toEqual(['Notes'])
  })
  test('picks a model under each OpenCode provider', async () => {
    const model = (id: string, name: string) => ({ id, name, efforts: ['auto'], images: false, fast: false })
    panel.models = { p: [model('anthropic/claude', 'Claude'), model('openai/gpt', 'GPT')] }
    panel.popover = 'model'
    const { texts, button } = draw(ModelPicker)
    await vi.waitFor(() => {
      flushSync()
      expect(texts('.provider')).toEqual(['Anthropic', 'OpenAI'])
    })
    expect(texts('.model .orden-row-label')).toEqual(['Claude'])
    button('OpenAI')?.click()
    flushSync()
    expect(texts('.model .orden-row-label')).toEqual(['GPT'])
  })
})
