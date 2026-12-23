import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
  native: true,
  answers: new Map<string, unknown>(),
}))
vi.mock('./tauri', () => ({
  get isNative() {
    return state.native
  },
  joinPath: (root: string, name: string) => `${root}/${name}`,
  invoke: (command: string, args?: { path?: string; root?: string }) => {
    const key = `${command} ${args?.path ?? args?.root ?? ''}`
    return state.answers.has(key)
      ? Promise.resolve(state.answers.get(key))
      : Promise.reject(new Error(`nothing at ${key}`))
  },
}))
const { isVault, kindOnDisk, onDisk, takenOnDisk, vaultTemplates } = await import('./api')
beforeEach(() => state.answers.clear())
describe('a file on the disk', () => {
  test('on the desktop, is what the crate stamps', async () => {
    state.native = true
    state.answers.set('file_stamp /s/a.md', { modified: 1, len: 1 })
    state.answers.set('file_stamp /s/b.md', null)
    state.answers.set('file_there /s/b.md', false)
    expect(await onDisk('/s/a.md')).toBe('there')
    expect(await onDisk('/s/b.md')).toBe('gone')
  })
  test('on the desktop, is a folder that is there, without reading what it holds', async () => {
    state.native = true
    state.answers.set('file_stamp /s/Work', null)
    state.answers.set('root_there /s/Work', true)
    state.answers.set('file_there /s/Work', true)
    expect(await onDisk('/s/Work')).toBe('there')
  })
  test.each([true, false])('is not said to be gone while nobody can tell (native: %s)', async (on) => {
    state.native = on
    state.answers.set('file_there /s/Odd', true)
    state.answers.set('root_there /s/Odd', false)
    for (const path of ['/s/Odd', '/s/Silent']) {
      expect(await onDisk(path)).toBe('unread')
      await expect(takenOnDisk(path)).rejects.toThrow(`${path} could not be read`)
    }
  })
  test('in the browser, is what the listing holds, folders and pictures too', async () => {
    state.native = false
    state.answers.set('file_stamp /s/a.md', null)
    state.answers.set('path_exists /s/a.md', true)
    state.answers.set('path_exists /s/Work', true)
    state.answers.set('path_exists /s/gone.md', false)
    expect(await onDisk('/s/a.md')).toBe('there')
    expect(await onDisk('/s/Work')).toBe('there')
    expect(await onDisk('/s/gone.md')).toBe('gone')
  })
  test.each([true, false])(
    'has a kind, or says it is gone or cannot be read, never silence (native: %s)',
    async (on) => {
      state.native = on
      for (const path of ['Work', 'gone.md', 'locked.md']) state.answers.set(`file_stamp /s/${path}`, null)
      for (const path of ['gone.md', 'locked.md']) state.answers.set(`root_there /s/${path}`, false)
      state.answers.set('file_stamp /s/.env', { modified: 1, len: 1 })
      state.answers.set('root_there /s/Work', true)
      state.answers.set('read_tree /s', {
        children: [
          { path: '/s/.env', is_dir: false },
          { path: '/s/Work', is_dir: true },
        ],
      })
      state.answers.set('file_there /s/gone.md', false)
      expect(await kindOnDisk('/s/.env')).toBe('file')
      expect(await kindOnDisk('/s/Work')).toBe('folder')
      await expect(kindOnDisk('/s/gone.md')).rejects.toThrow('nothing is there')
      await expect(kindOnDisk('/s/locked.md')).rejects.toThrow('could not be read')
    },
  )
})
test.each([
  [true, 'file_stamp', { modified: 1, len: 1 }],
  [false, 'path_exists', true],
])('a space is a vault by its mark or the settings an older import brought (native: %s)', async (native, asks, yes) => {
  state.native = native
  const put = (...paths: string[]) => paths.forEach((path) => state.answers.set(`${asks} /${asks}/${path}`, yes))
  put('Marked/.vault.json', 'Older/.obsidian/app.json', 'Bare/.obsidian/core-plugins.json')
  expect(await isVault(`/${asks}/Marked`)).toBe(true)
  expect(await isVault(`/${asks}/Older`)).toBe(true)
  expect(await isVault(`/${asks}/Bare`)).toBe(true)
  expect(await isVault(`/${asks}/Plain`)).toBe(false)
  put('Plain/.obsidian/app.json', 'Plain/.obsidian/core-plugins.json', 'Plain/.obsidian/workspace.json')
  expect(await isVault(`/${asks}/Plain`), 'a space of Orden opened in Obsidian').toBe(false)
  put('Plain/.vault.json')
  expect(await isVault(`/${asks}/Plain`)).toBe(true)
})
test.each([
  ['{"folder":"/Extras/Vorlagen/"}', 'Extras/Vorlagen'],
  ['{}', ''],
  ['{"folder":"../elsewhere"}', ''],
  ['not json', ''],
])('the templates folder a vault names in %s is %j', async (text, folder) => {
  state.answers.set('look_note /s/.obsidian/templates.json', { kind: 'text', text })
  expect(await vaultTemplates('/s')).toBe(folder)
  state.answers.set('look_note /s/.vault.json', { kind: 'text', text: '{"folder":"Own"}' })
  expect(await vaultTemplates('/s')).toBe('Own')
})
