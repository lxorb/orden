import { shownPath } from '@orden/markdown/shown'
import type { AgentAnswer } from '../../automation/src/api'
import { keepVersion, notePath } from '../../platform/src/api'
import { type Version, versionsOf, versionText } from '../../history/src/api'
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
import { readable } from '../../reader-verbs/src/api'
import { notes } from './docs'
import { at, judgedNote, noteWritten, writing } from './written'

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
  const now = await notes.readNote(at(judgedNote(note)), path, ['text'])
  const when = new Date(version.at).toISOString().slice(0, 16).replace('T', ' ')
  const question = await asked(call, 'deleting', `Put back ${shownPath(relative)} as it was at ${when}`)
  if (question) return question
  if (now.text?.trim() && !(await keepVersion(path, now.text))) {
    throw new Refused('failed', `the words ${relative} has now could not be kept as a version, so nothing was put back`)
  }
  const wrote = await noteWritten(call, note, words, now.rev)
  return done({ ...wrote, restored: wanted })
}
