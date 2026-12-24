import { describe, expect, test, vi } from 'vitest'

const order = vi.hoisted(() => [] as string[])
const answers = vi.hoisted(() => [] as unknown[])
const waiting = vi.hoisted(() => [] as (() => void)[])
vi.mock('../../platform/src/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../platform/src/api')>()
  return { ...original, isDesktop: true, internal: { ...original.internal, routed: () => true } }
})
vi.mock('../../web-backend/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../web-backend/src/api')>()),
  exportSpace: (...args: unknown[]) => {
    order.push('read the space')
    answers.push(args[4])
    if (args[4] === undefined) return Promise.resolve(null)
    return new Promise<null>((resolve) => waiting.push(() => resolve(null)))
  },
}))
const { workspace } = await import('../../workspace/src/api')
const { busy } = await import('../../ui-kit/src/api')
const { appCommands } = await import('./api')
describe('exporting a space right after typing', () => {
  test('reads the space only once the open notes are saved', async () => {
    vi.spyOn(workspace, 'activeSpace', 'get').mockReturnValue({ id: 'mine', name: 'Mine', root: '/Mine' })
    vi.spyOn(workspace, 'savingSettled').mockImplementation(() => Promise.resolve(void order.push('saved')))
    const row = appCommands().find((one) => one.id === 'export-space')
    row?.run()
    await vi.waitFor(() => expect(order).toEqual(['saved', 'read the space']))
    busy.troubles.only()
  })
})
describe('exporting a space for an agent', () => {
  test('hands the answer to the space export, and is over only when the export is', async () => {
    vi.spyOn(workspace, 'activeSpace', 'get').mockReturnValue({ id: 'mine', name: 'Mine', root: '/Mine' })
    vi.spyOn(workspace, 'savingSettled').mockImplementation(() => Promise.resolve())
    const answer = () => Promise.resolve('/agent')
    answers.length = 0
    let over = false
    const going = Promise.resolve(
      appCommands()
        .find((one) => one.id === 'export-space')
        ?.run(answer),
    ).then(() => (over = true))
    await vi.waitFor(() => expect(waiting).toHaveLength(1))
    expect(over).toBe(false)
    waiting.splice(0).forEach((go) => go())
    await going
    expect(answers).toEqual([answer])
    busy.troubles.only()
  })
})
