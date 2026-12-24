import { shownPath } from '@orden/markdown/shown'
import { notePath, versionKept } from '../../platform/src/api'
import { wholeText } from '../../agent-docs/src/api'
import { type Version, versionsOf, versionText } from '../../history/src/api'
import { type Call, done, need, onDisk, permitted, placeOf, sharedSource } from '../../agent-verbs/src/api'
import { judged, judgedForWriting, type Place, readable, Refused } from '../../reader-verbs/src/api'
import { notes } from './docs'
import { at, noteWritten, Writing } from './written'

function idOf(version: Version): string {
  return `${version.path === null ? 'account' : 'device'}:${version.at}`
}
function located(call: Call, writes: boolean): { place: Place; relative: string } {
  const place = placeOf(call)
  const asked = (writes ? judgedForWriting : judged)(place, need(call, 'path'))
  return { place, relative: notePath(asked) ?? asked }
}
export async function listVersions(call: Call) {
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
export async function restoreVersion(call: Call) {
  const { place, relative } = located(call, true)
  const note = await Writing.of(call, { place, relative })
  const path = note.judged.reached
  if (path === null) throw new Refused('no_such_file', `there is no note at ${relative}`)
  const wanted = need(call, 'version')
  const version = (await versionsOf(path)).find((one) => idOf(one) === wanted)
  if (!version) {
    throw new Refused('no_such_version', `${relative} has no version ${wanted}: list_versions`)
  }
  const words = await versionText(version, path)
  const now = await notes.readNote(at(note.judged), path, ['text'])
  const when = new Date(version.at).toISOString().slice(0, 16).replace('T', ' ')
  await permitted(call, 'deleting', `Put back ${shownPath(relative)} as it was at ${when}`)
  if (now.text && !(await versionKept(path, now.text))) {
    throw new Refused('failed', `the words ${relative} has now could not be kept as a version, so nothing was put back`)
  }
  const wrote = await noteWritten(call, note, words, wholeText(now.text ?? '').rev)
  return done({ ...wrote, restored: wanted })
}
