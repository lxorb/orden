import { shownPath } from '@orden/markdown/shown'
import type { AgentAnswer } from '../../automation/src/api'
import { invoke, notePath } from '../../platform/src/api'
import { type Version, versionsOf, versionText } from '../../history/src/api'
import { workspace } from '../../workspace/src/api'
import {
  asked,
  type Call,
  done,
  need,
  Refused,
  judged,
  judgedForWriting,
  onDisk,
  type Place,
  placeOf,
  sharedSource,
} from '../../agent-verbs/src/api'
import { readable, wordsAt } from '../../reader-verbs/src/api'
import { judgedNote, noteWritten, writing } from './written'

function idOf(version: Version): string {
  return `${version.path === null ? 'account' : 'device'}:${version.at}`
}
function located(call: Call, writes: boolean): { place: Place; relative: string } {
  const asked = (writes ? judgedForWriting : judged)(need(call, 'path'))
  return { place: placeOf(call), relative: notePath(asked) ?? asked }
}
export async function listVersions(call: Call): Promise<AgentAnswer> {
  const { place, relative } = located(call, false)
  const versions = await versionsOf(await readable(call, onDisk(place, relative), relative))
  return done(
    versions.map((one) => ({
      version: idOf(one),
      at: new Date(one.at).toISOString(),
      size: one.size,
      by: one.by || (one.path === null ? 'someone' : 'the user'),
    })),
    sharedSource(place, relative),
  )
}
export async function restoreVersion(call: Call): Promise<AgentAnswer> {
  const { place, relative } = located(call, true)
  const note = await writing(call, { place, relative })
  const path = judgedNote(note).reached
  if (path === null) throw new Refused('no_such_file', `there is no note at ${relative}`)
  const wanted = need(call, 'version')
  const version = (await versionsOf(path)).find((one) => idOf(one) === wanted)
  if (!version) {
    throw new Refused('no_such_version', `${relative} has no version ${wanted}: list_versions`)
  }
  const words = await versionText(version, path)
  const now = workspace.documentAt(onDisk(place, relative))?.text ?? (await wordsAt(path, relative))
  if (now === null) throw new Refused('no_such_file', `there is no note at ${relative}`)
  const when = new Date(version.at).toISOString().slice(0, 16).replace('T', ' ')
  const question = await asked(call, 'deleting', `Put back ${shownPath(relative)} as it was at ${when}`)
  if (question) return question
  await invoke('snapshot_note', { path, content: now }).catch(() => undefined)
  const wrote = await noteWritten(call, note, words)
  return done({ ...wrote, restored: wanted })
}
