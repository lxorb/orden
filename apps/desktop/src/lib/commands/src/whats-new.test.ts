import { expect, test, vi } from 'vitest'

const { updates } = await import('../../updates/src/api')
const { appCommands } = await import('./api')
test("What's new opens the popup of what changed since last time, and is found by changelog", () => {
  const shown = vi.spyOn(updates, 'showNews').mockResolvedValue()
  const row = appCommands().find((one) => one.id === 'whats-new')
  expect(row).toMatchObject({ label: "What's new", also: ['changelog', 'release notes'] })
  row?.run()
  expect(shown).toHaveBeenCalledOnce()
})
