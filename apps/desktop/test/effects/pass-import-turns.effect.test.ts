import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { settle } from './settle'

interface Asked {
  name: string
  answer: (vaults: { name: string; items: unknown[] }[]) => void
  fail: (error: Error) => void
}
const asked: Asked[] = []
vi.mock('../../src/lib/pass-sync/src/import-file', () => ({
  isSealed: () => false,
  importedFrom: (_source: string, name: string) =>
    new Promise((resolve, reject) => {
      asked.push({
        name,
        answer: (vaults) => resolve({ vaults, skipped: [] }),
        fail: reject,
      })
    }),
}))
vi.mock('../../src/lib/pass-sync/src/store.svelte', () => ({
  pass: { vaults: [], importItems: async () => ({ added: 0 }) },
}))
const chooser: ((files: File[]) => void)[] = []
vi.mock('../../src/lib/ui-controls/src/choose-files', async (original) => ({
  ...(await original<object>()),
  chooseFiles: () => new Promise<File[]>((answer) => chooser.push(answer)),
}))
const { default: SettingsImport } = await import('../../src/lib/pass-ui/src/SettingsImport.svelte')
let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  shown = undefined
  asked.length = 0
  chooser.length = 0
  document.body.innerHTML = ''
})
async function choose(name: string) {
  const button = [...document.querySelectorAll<HTMLButtonElement>('.orden-chip')].find(
    (one) => one.textContent === 'Choose a file',
  )
  if (!button) throw new Error('no Choose a file')
  button.click()
  const bytes = new TextEncoder().encode('name,url,username,password\n')
  chooser.at(-1)?.([new File([bytes], name)])
  await settle()
}
test('a file read after another was chosen does not stand in for the one chosen last', async () => {
  shown = mount(SettingsImport, { target: document.body })
  flushSync()
  await choose('old.csv')
  await choose('new.csv')
  expect(asked.map((one) => one.name)).toEqual(['old.csv', 'new.csv'])
  asked[1]?.answer([{ name: 'New', items: [{}] }])
  await settle()
  asked[0]?.answer([{ name: 'Old', items: [{}, {}, {}] }])
  await settle()
  expect(document.body.textContent).toContain('new.csv')
  expect(document.body.textContent).toContain('New')
  expect(document.body.textContent).not.toContain('Old')
})
test('a read that fails after another file was chosen says nothing over it, and leaves it pressable', async () => {
  shown = mount(SettingsImport, { target: document.body })
  flushSync()
  await choose('old.csv')
  document.querySelector<HTMLButtonElement>('button.source')?.click()
  flushSync()
  asked[0]?.fail(new Error('This file could not be read.'))
  await settle()
  expect(document.querySelector('[role=alert]')).toBeNull()
  await choose('new.csv')
  asked[1]?.answer([{ name: 'New', items: [{}] }])
  await settle()
  const button = [...document.querySelectorAll<HTMLButtonElement>('.orden-button')].find((one) =>
    one.textContent.includes('Import'),
  )
  expect(button?.disabled).toBe(false)
})
