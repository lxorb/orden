import { afterEach, expect, test, vi } from 'vitest'

vi.stubGlobal('localStorage', (await import('../../../../test/disk')).memoryStorage())
const { workspace } = await import('../../workspace/src/api')
const { appCommands } = await import('./api')
afterEach(() => vi.restoreAllMocks())
test.each([false, true])('every row has a name and an id of its own, with a space open: %s', (open) => {
  workspace.changeSpaces(() => (open ? [{ id: 's', name: 'Space', root: '/space' }] : []))
  workspace.activeSpaceId = open ? 's' : null
  for (const key of ['label', 'id'] as const) {
    const names = appCommands().map((one) => one[key])
    expect(names.filter((one, at) => names.indexOf(one) !== at)).toEqual([])
  }
})
test('a row whose name says what it would do next has no tick beside it', () => {
  const rows = (on: boolean) => {
    vi.spyOn(workspace, 'held', 'get').mockReturnValue(on)
    vi.spyOn(workspace, 'stacked').mockReturnValue(on)
    return new Map(appCommands().map((one) => [one.id, one]))
  }
  const [off, on] = [rows(false), rows(true)]
  const renamed = [...on.values()].filter((one) => off.get(one.id)?.label !== one.label)
  expect(renamed.map((one) => [one.label, one.checked])).toEqual([
    ['Unstack tabs', undefined],
    ['Follow the open note', undefined],
  ])
})
