import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'

const disk = vi.hoisted(() => {
  vi.stubGlobal('__TAURI_INTERNALS__', {})
  return { current: null as import('../../../../test/disk').Disk | null }
})
vi.mock('@tauri-apps/api/core', async (original) => ({
  ...(await original<object>()),
  invoke: (command: string, args?: Record<string, unknown>) => disk.current?.invoke(command, args),
}))
const { Disk } = await import('../../../../test/disk')
const { memoryStorage } = await import('../../../../test/storage')
const hard = new Disk()
disk.current = hard
const store = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(store))
const { hiddenKinds, KINDS_KEY, BASES_WORD, EXPERIMENTAL_WORD } = await import('../../gates/src/api')
const { workspace } = await import('../../workspace/src/api')
const { baseMounting } = await import('../src/api')
const { mountBase } = await baseMounting()
const { readBase } = await import('@orden/bases')
const NOTE = '/space/Note.md'
const CODE = 'views:\n  - type: table\n    name: All\n    order: [ file.name ]\n'
const asked = () =>
  readBase((hard.files.get(NOTE) ?? '').split('```')[1]?.replace(/^base\n/, '') ?? '').views[0]?.filters
const wait = (what: () => void) =>
  vi.waitFor(
    () => {
      flushSync()
      what()
    },
    { timeout: 10_000 },
  )
test('a filter reaches the file once it says what it asks for, and leaves it when it no longer does', async () => {
  store.set(KINDS_KEY, JSON.stringify([EXPERIMENTAL_WORD, BASES_WORD]))
  hiddenKinds.restore()
  hard.folders.add('/space')
  hard.files.set(NOTE, `\`\`\`base\n${CODE}\`\`\`\n`)
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
  await workspace.loadTree()
  const host = document.createElement('div')
  document.body.append(host)
  const stop = mountBase(host, { code: CODE }, NOTE)
  const press = (words: string) =>
    wait(() => {
      const found = [...document.querySelectorAll('button')].find(
        (one) => one.ariaLabel === words || one.textContent.trim() === words,
      )
      expect(found).toBeDefined()
      found?.click()
    })
  const values = () => document.querySelectorAll<HTMLInputElement>('input[aria-label="Value"]')
  const fill = (at: number, value: string) => {
    const field = values()[at]
    if (!field) throw new Error('no value to fill in')
    field.value = value
    field.dispatchEvent(new Event('change', { bubbles: true }))
  }
  try {
    await wait(() => expect(host.querySelector('[role="columnheader"]')).not.toBeNull())
    await press('Filter')
    await press('Add a filter')
    await wait(() => expect(values()).toHaveLength(1))
    expect(asked()).toBeUndefined()
    fill(0, '12')
    await wait(() => expect(asked()).toBe('file.name == 12'))
    await press('Add a filter')
    await wait(() => expect(values()).toHaveLength(2))
    expect(asked()).toBe('file.name == 12')
    fill(1, '7')
    await wait(() => expect(asked()).toEqual({ and: ['file.name == 12', 'file.name == 7'] }))
    fill(0, '')
    await wait(() => expect(asked()).toBe('file.name == 7'))
    fill(0, '9')
    await wait(() => expect(asked()).toEqual({ and: ['file.name == 9', 'file.name == 7'] }))
  } finally {
    stop()
    host.remove()
  }
})
