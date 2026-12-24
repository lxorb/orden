import { providePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
vi.mock('../../platform/src/tauri', async (actual) => ({
  ...(await actual<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
}))
const opened: (string | undefined)[] = []
providePort('terminal.making', {
  open: async (shell) => void opened.push(shell),
  shells: async (open) => [{ label: 'Ubuntu', icon: [], run: () => open('ubuntu') }],
  warm: async () => undefined,
  pickHost: async () => undefined,
  online: async () => undefined,
})
const { searchEngine } = await import('../../web-tab/src/search-engine.svelte')
await import('../../web-tab/src/api')
const { newKinds } = await import('./new-kinds')
const { workspace } = await import('../../workspace/src/api')
const kind = (name: string) => newKinds().find((one) => one.kind === name)

test('a web page opens the search engine this device chose', async () => {
  const page = vi.spyOn(workspace, 'openPage').mockReturnValue(null)
  searchEngine.choose('duckduckgo')
  await kind('web')?.make()
  expect(page).toHaveBeenCalledWith('https://duckduckgo.com/')
})
test('a terminal opens the default shell, and any other from its menu', async () => {
  await kind('terminal')?.make()
  const [ubuntu] = (await kind('terminal')?.others?.((make) => void make())) ?? []
  if (ubuntu && 'run' in ubuntu) ubuntu.run()
  expect(opened).toEqual([undefined, 'ubuntu'])
})
