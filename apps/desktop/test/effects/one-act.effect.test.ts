import { providePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { Disk } from '../disk'

vi.mock('../../src/lib/gates/src/api', () => ({ basesOn: () => true }))
const disk = new Disk()
let undo: Promise<void> | null = null
const press = () => (undo ??= workspace.undoFileAction(workspace.undone.last))
let answered: (command: string, to: unknown) => unknown = () => undefined
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) => {
    const answer = await disk.invoke(command, args)
    await answered(command, args?.to)
    return answer as T
  },
})
const NOTE = '/s/Thesis.md'
const FILED = '/s/In/Thesis.md'
const DOING = '---\nstatus: Doing\n---\n'
const RULE = '    - when: { property: status, is: Done }\n      set: { finished: "{{date}}" }\n'
const FILES = '    - when: added\n      set: { filed: "yes" }\n'
const { acrossStarting, workspace } = await import('../../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
const { links } = await import('../../src/lib/link-index/src/api')
const { rows } = await import('../../src/lib/rows/src/api')
const { written } = await import('../../src/lib/parting/src/api')
const { startup } = await import('../../src/lib/launch/src/api')
void startup.shown()
const { startRunner } = await import('../../src/lib/views/src/api')

disk.folders.add('/s').add('/s/In')
disk.files.set(NOTE, DOING)
const answers = (on: boolean) => {
  const rules = (rule: string) => `views: []\norden:\n  automations:\n${on ? rule : '    []\n'}`
  disk.files.set('/s/Tasks.base', rules(RULE))
  disk.files.set('/s/Filed.base', `filters: file.inFolder("In")\n${rules(FILES)}`)
}
answers(true)
workspace.changeSpaces(() => [{ id: 'S', name: 'S', root: '/s' }])
workspace.activeSpaceId = 'S'
await workspace.loadTree()
await links.build('/s')
await startRunner()
await rows.whenRead()
const notes = () => [...disk.files].filter(([path]) => path.endsWith('.md')).sort()
const acts: Record<string, () => Promise<unknown>> = {
  'a note moved': () => workspace.move(NOTE, '/s/In'),
  'a note made': () => workspace.createNote('/s/In', 'New.md'),
  'a note copied': () => workspace.copyMany([NOTE], '/s/In'),
}
test.each(Object.keys(acts))('%s goes back and is done again with what an automation wrote on it', async (name) => {
  const before = notes()
  await acts[name]?.()
  await vi.waitFor(() => expect(JSON.stringify(notes())).toContain('filed: '))
  await written()
  const after = notes()
  await workspace.undoFileAction()
  expect([notes(), workspace.undone.stack]).toEqual([before, []])
  await workspace.redoFileAction()
  await written()
  expect([notes(), workspace.undone.stack.length]).toEqual([after, 1])
  await workspace.undoFileAction()
  expect([notes(), workspace.undone.stack]).toEqual([before, []])
})
test('a note written in after the undo is moved again and keeps those words', async () => {
  await workspace.move(NOTE, '/s/In')
  await vi.waitFor(() => expect(disk.files.get(FILED)).toContain('filed: '))
  await workspace.undoFileAction()
  const since = `${DOING}Written since\n`
  await workspace.replaceInNotes([{ path: NOTE, make: () => since }], { undoable: false })
  await workspace.redoFileAction()
  await written()
  expect(notes()).toEqual([[FILED, since]])
  expect(workspace.undone.next).toMatchObject({ steps: [{ kind: 'replace' }] })
  await workspace.undoFileAction()
  await workspace.replaceInNotes([{ path: NOTE, make: () => DOING }], { undoable: false })
})
const says = (was: string, now: string) => () =>
  workspace.replaceInNotes([{ path: NOTE, make: (words) => words.replace(was, now) }])
const turns: Record<string, (() => Promise<unknown>)[]> = {
  'a move': [() => workspace.move(NOTE, '/s/In'), () => workspace.move(FILED, '/s')],
  'the words of a closed note': [says('Doing', 'Done'), says('Done', 'Doing')],
  'the words of an open note': [() => workspace.open(NOTE).then(says('Doing', 'Done')), says('Done', 'Doing')],
}
test.each(Object.keys(turns))('no automation answers an undo or a redo of %s', async (name) => {
  const [act, turnedBack] = turns[name] ?? []
  answers(false)
  await act?.()
  await written()
  const after = notes()
  await workspace.undoFileAction()
  await written()
  answers(true)
  await workspace.redoFileAction()
  await written()
  expect(notes()).toEqual(after)
  await turnedBack?.()
  await written()
  await workspace.undoFileAction()
  await written()
  expect(notes()).toEqual(after)
  await workspace.undoFileAction()
  await written()
  expect([notes(), workspace.undone.stack]).toEqual([[[NOTE, DOING]], []])
})
const seen: string[] = []
const comes = (what: string, timeout: number) =>
  vi.waitFor(() => expect(seen).toContain(what), { timeout }).catch(() => undefined)
test('an undo pressed while the second of two copies lands takes back both', async () => {
  disk.files.set('/s/Other.md', DOING)
  await workspace.loadTree()
  const before = notes()
  seen.length = 0
  answered = (command, to) => {
    seen.push(command)
    if (command === 'trash_item') return comes('landed', 1000)
    if (command !== 'copy_path' || to !== '/s/In/Other.md') return undefined
    void press()
    return comes('trash_item', 100)
  }
  await workspace.copyMany([NOTE, '/s/Other.md'], '/s/In', true)
  seen.push('landed')
  await undo
  undo = null
  await written()
  expect([notes(), workspace.undone.stack]).toEqual([before, []])
})
test('a note deleted while another is moved is a step of its own', async () => {
  const before = notes()
  seen.length = 0
  const removing: Promise<unknown>[] = []
  answered = (command, to) => {
    seen.push(command)
    if (removing.length || command !== 'rename_note' || to !== FILED) return undefined
    removing.push(workspace.remove('/s/Other.md', false))
    return comes('trash_item', 100)
  }
  await workspace.moveMany([NOTE], '/s/In', false, true)
  await Promise.all(removing)
  await written()
  await workspace.undoFileAction()
  expect(notes().map(([path]) => path)).toEqual([FILED, '/s/Other.md'])
  await workspace.undoFileAction()
  expect([notes(), workspace.undone.stack]).toEqual([before, []])
})
test('an undo pressed the moment an automation wrote takes back the change that set it off as well', async () => {
  answered = () => void (disk.files.get(NOTE)?.includes('finished:') && press())
  await workspace.replaceInNotes([{ path: NOTE, make: (now) => now.replace('Doing', 'Done') }])
  await written()
  await vi.waitFor(() => expect(undo).not.toBeNull())
  await undo
  expect([disk.files.get(NOTE), workspace.undone.stack]).toEqual([DOING, []])
})
