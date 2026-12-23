import { mount, unmount } from 'svelte'
import './host-here'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'

const { workspace } = await import('../../../workspace/src/api')
const { links } = await import('../../../link-index/src/api')
const { unlocks } = await import('../../../protect/src/unlocked.svelte')
const NoteCard = (await import('./NoteCard.svelte')).default
const ROOT = '/space'
const NOTE = `${ROOT}/Diary.md`
const LOCK = { root: ROOT, key: 'Diary.md', way: 'password' as const }
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 'space', name: 'Space', root: ROOT }])
  workspace.protection.set(ROOT, NOTE, 'password')
  unlocks.lockAll()
  vi.spyOn(links, 'targetOf').mockReturnValue('Diary.md')
  vi.spyOn(workspace, 'rootHolding').mockReturnValue(ROOT)
  vi.spyOn(workspace, 'noteText').mockResolvedValue('# Diary\n\nwhat nobody may read')
})
afterEach(() => {
  vi.restoreAllMocks()
  unlocks.lockAll()
  workspace.protection.set(ROOT, NOTE, null)
})
test('a message that came before the note it links to gets its card once the note is here', async () => {
  vi.spyOn(links, 'targetOf').mockRestore()
  void links.build(ROOT)
  const target = document.createElement('div')
  links.targetOf(`${ROOT}/Chat.md`, { kind: 'wikilink', target: 'Plan' })
  const shown = mount(NoteCard, { target, props: { target: 'Plan', from: `${ROOT}/Chat.md` } })
  await settle()
  expect(target.textContent).toBe('')
  links.noteSaved(`${ROOT}/Plan.md`, '# Plan\n')
  await settle()
  expect(target.textContent).toContain('Plan')
  void unmount(shown)
  links.clear()
})
describe('a chat card for a protected note', () => {
  test('shows none of its words while the note is shut, and them once it opens and none when it shuts again', async () => {
    const target = document.createElement('div')
    document.body.append(target)
    const shown = mount(NoteCard, { target, props: { target: 'Diary', from: `${ROOT}/Chat.md` } })
    await settle()
    expect(target.textContent).toContain('Diary')
    expect(target.textContent).not.toContain('nobody')
    unlocks.unlock([LOCK])
    await settle()
    expect(target.textContent).toContain('what nobody may read')
    unlocks.close([LOCK])
    await settle()
    expect(target.textContent).not.toContain('nobody')
    void unmount(shown)
    target.remove()
  })
})
