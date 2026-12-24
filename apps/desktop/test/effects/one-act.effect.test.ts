import { providePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { Disk } from '../disk'

vi.mock('../../src/lib/gates/src/api', () => ({ basesOn: () => true }))
const disk = new Disk()
let undo: Promise<void> | null = null
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) => {
    const answer = await disk.invoke(command, args)
    if (!undo && disk.files.get(NOTE)?.includes('finished:')) undo = workspace.undoFileAction(workspace.undone.last)
    return answer as T
  },
})
const NOTE = '/s/Thesis.md'
const DOING = '---\nstatus: Doing\n---\n'
const RULE = '    - when: { property: status, is: Done }\n      set: { finished: "{{date}}" }\n'
const { workspace } = await import('../../src/lib/workspace/src/api')
const { links } = await import('../../src/lib/link-index/src/api')
const { rows } = await import('../../src/lib/rows/src/api')
const { written } = await import('../../src/lib/parting/src/api')
const { startup } = await import('../../src/lib/launch/src/api')
void startup.shown()
const { startRunner } = await import('../../src/lib/views/src/api')

test('an undo pressed the moment an automation wrote takes back the change that set it off as well', async () => {
  disk.folders.add('/s')
  disk.files.set(NOTE, DOING)
  disk.files.set('/s/Tasks.base', `views: []\norden:\n  automations:\n${RULE}`)
  workspace.changeSpaces(() => [{ id: 'S', name: 'S', root: '/s' }])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
  await links.build('/s')
  await startRunner()
  await rows.whenRead()
  await workspace.replaceInNotes([{ path: NOTE, make: (now) => now.replace('Doing', 'Done') }])
  await written()
  await vi.waitFor(() => expect(undo).not.toBeNull())
  await undo
  expect([disk.files.get(NOTE), workspace.undone.stack]).toEqual([DOING, []])
})
