import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { registerCommandRows, showLarge, type Source } from '@orden/contracts'
import { reactive } from '../../../../test/effects/runes.svelte'
import { idle } from '../../../../test/effects/settle'

vi.mock('../../history/src/versions', () => ({
  versionsOf: () => Promise.resolve([{ at: 1, size: 20, path: null, by: '' }]),
  versionText: () => Promise.resolve('what nobody may read'),
}))
const { account } = await import('../../accounts/src/api')
const { workspace } = await import('../../workspace/src/api')
const { unlocks } = await import('../../protect/src/unlocked.svelte')
const { appCommands } = await import('../../commands/src/api')
const { exportCommands } = await import('../../export/src/api')
registerCommandRows('export', () => Promise.resolve(exportCommands))
const appMenu = await (await import('../../native-menu/src/api')).appMenuRows()
const { openTarget } = await import('../../export/src/context')
const { choices } = await import('../../modes/src/api')
const { closeHeld, menu, overlays, prompt } = await import('../../ui-kit/src/api')
const ContextMenu = (await (await import('../../context-menu/src/api')).loadContextMenu()).default
const { Sheet, SheetPrompt } = await import('../../ui-controls/src/api')
const PromptSheet = await (await import('../../surfaces/src/api')).promptSheet.ask()
const { DIVIDER } = await import('../../ui-kit/src/menu-item')
const History = (await (await import('../../history/src/api')).loadHistory()).default
type MenuItem = import('../../ui-kit/src/menu-item').MenuItem
const ROOT = '/space'
const NOTE = `${ROOT}/Diary.md`
const LOCK = { root: ROOT, key: 'Diary.md', way: 'password' as const }
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 'space', name: 'Space', root: ROOT }])
  workspace.protection.set(ROOT, NOTE, 'password')
  unlocks.lockAll()
  vi.spyOn(workspace, 'active', 'get').mockReturnValue({
    id: 'diary',
    kind: 'note',
    path: NOTE,
    doc: 'what nobody may read\n\n---\n\nnor this',
    name: 'Diary.md',
    note: { path: NOTE, kind: 'note', text: 'what nobody may read' },
  } as never)
})
afterEach(() => {
  vi.restoreAllMocks()
  menu.hide()
  unlocks.lockAll()
  workspace.protection.set(ROOT, NOTE, null)
  choices.pandoc = false
})
const rows = (groups: ReturnType<typeof appMenu>): MenuItem[] =>
  groups.flatMap((group) => group.rows).filter((one): one is MenuItem => one !== DIVIDER)
describe('a shut note in front', () => {
  test('offers no export, with Pandoc or without', () => {
    expect(exportCommands().filter((one) => !one.disabled)).toEqual([])
    choices.pandoc = true
    expect(exportCommands().filter((one) => !one.disabled)).toEqual([])
  })
  test('offers neither printing nor its version history', () => {
    const open = appCommands().filter((one) => ['print', 'history'].includes(one.id))
    expect(open.every((one) => one.disabled)).toBe(true)
    const file = rows(appMenu({ view: undefined } as never)).filter((one) =>
      ['Print', 'Version history'].includes(one.label),
    )
    expect(file.map((one) => [one.label, one.disabled])).toEqual([
      ['Print', true],
      ['Version history', true],
    ])
  })
  test('gives its words to nothing that was offered before it shut', () => {
    expect(() => openTarget()).toThrow()
    unlocks.unlock([LOCK])
    expect(openTarget().source).toContain('what nobody may read')
  })
  test('hides the large picture that was open when it locked, closes the menu over it, and shows the picture again', async () => {
    unlocks.unlock([LOCK])
    const menus = mount(ContextMenu, { target: document.body })
    showLarge({ path: NOTE }, 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', 'Lake')
    const large = () => document.querySelector<HTMLElement>('.lightbox')?.style.display
    await vi.waitFor(() => expect(large()).toBe(''))
    menu.show({ path: NOTE }, new MouseEvent('contextmenu'), [{ label: 'Copy', icon: [], run: () => undefined }])
    flushSync()
    expect(overlays.depth).toBe(2)
    unlocks.close([LOCK])
    flushSync()
    expect([menu.open, large(), overlays.depth]).toEqual([false, 'none', 0])
    unlocks.unlock([LOCK])
    flushSync()
    expect([large(), overlays.depth]).toEqual(['', 1])
    closeHeld()
    await vi.waitFor(() => expect(large()).toBeUndefined())
    void unmount(menus)
  })
  describe('a sheet with words typed in it', () => {
    const field = () => document.querySelector<HTMLInputElement>('.typed')
    const seen = () => field()?.closest<HTMLElement>('[role=dialog]')?.style.display
    function sheet(source: Source, shut = () => undefined) {
      const asked = reactive({ open: true })
      const words = createRawSnippet(() => ({ render: () => '<input class="typed" />' }))
      const onclose = () => {
        shut()
        asked.open = false
      }
      const props = {
        source,
        title: 'Rewrite',
        onclose,
        children: words,
        get open() {
          return asked.open
        },
      }
      const shown = mount(Sheet, { target: document.body, props })
      onTestFinished(() => void unmount(shown))
      flushSync()
      const typed = field()
      if (typed) typed.value = 'typed and not sent'
      typed?.focus()
      unlocks.close([LOCK])
      flushSync()
      expect([seen(), overlays.depth, field()?.value]).toEqual(['none', 0, 'typed and not sent'])
      expect(document.activeElement).toBe(document.body)
      return asked
    }
    beforeEach(() => unlocks.unlock([LOCK]))
    test('is shown again with them, and with the caret in them, once the note is unlocked', () => {
      sheet({ path: NOTE })
      unlocks.unlock([LOCK])
      flushSync()
      expect([seen(), overlays.depth, field()?.value]).toEqual(['', 1, 'typed and not sent'])
      expect(document.activeElement).toBe(field())
    })
    test('closes when the note moved from its place or lost its lock meanwhile', () => {
      const asked = sheet({ path: NOTE })
      workspace.protection.moved(NOTE, `${ROOT}/Elsewhere.md`, ROOT)
      flushSync()
      expect(asked.open).toBe(false)
      workspace.protection.set(ROOT, `${ROOT}/Elsewhere.md`, null)
    })
    test('follows the note itself to its new place, and closes when the note is gone', () => {
      const note = reactive<{ path: string | null }>({ path: NOTE })
      const asked = sheet({ note })
      note.path = `${ROOT}/Elsewhere.md`
      workspace.protection.moved(NOTE, note.path, ROOT)
      flushSync()
      expect([asked.open, seen()]).toEqual([true, 'none'])
      note.path = null
      flushSync()
      expect(asked.open).toBe(false)
      workspace.protection.set(ROOT, `${ROOT}/Elsewhere.md`, null)
    })
    test.each([
      ['goes with it when it closes behind the lock', 'locked', null],
      ['comes back when it is still there', 'open', 'Yes'],
      ['comes back when it had closed before the lock', 'before', 'Yes'],
    ])('a question over it %s', async (_, closes, answer) => {
      const asked = sheet({ path: NOTE })
      unlocks.unlock([LOCK])
      flushSync()
      const agreed = prompt.ask({ path: NOTE }, { title: 'Sure?', value: 'Yes', confirmLabel: 'Save' })
      flushSync()
      if (closes === 'before') asked.open = false
      await idle(0)
      unlocks.close([LOCK])
      flushSync()
      if (closes === 'locked') asked.open = false
      await idle(0)
      unlocks.unlock([LOCK])
      flushSync()
      expect(prompt.open).toBe(answer !== null)
      prompt.submit()
      expect(await agreed).toBe(answer)
    })
    test('a question over a question goes with it when the one between had closed before the lock', async () => {
      const asked = sheet({ path: NOTE })
      unlocks.unlock([LOCK])
      flushSync()
      const between = prompt.ask({ path: NOTE }, { title: 'Which?', confirmLabel: 'Save' })
      const agreed = prompt.ask({ path: NOTE }, { title: 'Sure?', value: 'Yes', confirmLabel: 'Save' })
      flushSync()
      prompt.dismiss()
      await between
      await idle(0)
      expect(prompt.title).toBe('Sure?')
      unlocks.close([LOCK])
      flushSync()
      asked.open = false
      expect(await agreed).toBeNull()
    })
    test('is closed by signing out, whatever another one does', async () => {
      const stuck = vi.fn().mockImplementationOnce(() => {
        throw new Error('stuck')
      })
      sheet({ path: NOTE }, stuck)
      unlocks.unlock([LOCK])
      flushSync()
      const asked = sheet({ path: NOTE })
      await account.signOut()
      expect([stuck.mock.calls.length > 0, asked.open]).toEqual([true, false])
    })
  })
  test('a question about it waits with what was typed, and others are asked meanwhile', async () => {
    unlocks.unlock([LOCK])
    const own = prompt.ask({ path: NOTE }, { title: 'Name this', value: 'Plan', confirmLabel: 'Save' })
    prompt.value = 'Plan of mine'
    unlocks.close([LOCK])
    flushSync()
    expect(prompt.open).toBe(false)
    const other = prompt.confirm('app', { title: 'Restart?' })
    expect(prompt.title).toBe('Restart?')
    unlocks.unlock([LOCK])
    prompt.submit()
    expect(await other).toBe(true)
    flushSync()
    expect([prompt.title, prompt.value]).toEqual(['Name this', 'Plan of mine'])
    prompt.submit()
    expect(await own).toBe('Plan of mine')
  })
  test.each([
    ['on a phone', SheetPrompt],
    ['on a desk', PromptSheet],
  ])('a question about it %s is hidden at once, not faded out, and another shows in its place', async (_, Asks) => {
    unlocks.unlock([LOCK])
    const shown = mount(Asks, { target: document.body })
    const words = () => document.querySelector<HTMLElement>('[role=dialog]')
    const own = prompt.ask({ path: NOTE }, { title: 'Name this', confirmLabel: 'Save' })
    flushSync()
    expect(words()?.style.display).toBe('')
    const sheet = words()
    unlocks.close([LOCK])
    flushSync()
    expect(sheet?.style.display).toBe('none')
    const other = prompt.confirm('app', { title: 'Restart?' })
    flushSync()
    expect([words()?.style.display, words()?.textContent.includes('Restart?')]).toEqual(['', true])
    prompt.dismissAll()
    expect([await own, await other]).toEqual([null, false])
    void unmount(shown)
  })
  test('a question about it is not asked again once the note has moved or is gone', async () => {
    for (const path of [`${ROOT}/Elsewhere.md`, null]) {
      unlocks.unlock([LOCK])
      const note = reactive<{ path: string | null }>({ path: NOTE })
      const asked = prompt.ask({ note }, { title: 'Name this', confirmLabel: 'Save' })
      unlocks.close([LOCK])
      flushSync()
      note.path = path
      flushSync()
      expect(prompt.open).toBe(false)
      expect(await asked).toBeNull()
    }
  })
  test('closes its version history, and reads no version', async () => {
    const target = document.createElement('div')
    document.body.append(target)
    const shown = mount(History, { target, props: { open: true, onclose: () => undefined }, intro: false })
    await idle(50)
    expect(document.body.textContent).not.toContain('what nobody may read')
    expect(document.querySelector('[role=dialog]')).toBeNull()
    void unmount(shown)
    target.remove()
  })
})
