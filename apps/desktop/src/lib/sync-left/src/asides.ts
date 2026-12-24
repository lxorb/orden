import { needPort } from '@orden/contracts'
import { numbered } from '@orden/markdown/paths'
import { hash32 } from '@orden/sync-core'
import { answered, fileThere, folderOf, invokeArriving, joinPath, log, nameOf } from '../../platform/src/api'
import type { LeftNote, LeftSpace } from './left-record'

const ASIDE = /^\.(?:orden|nib)-moving-/
const MOST = 100
function nameSetAside(aside: string, id: string): string {
  const name = nameOf(aside).replace(ASIDE, '')
  const mark = [`${hash32(id).toString(36)}-`, `${id}-`].find((one) => name.startsWith(one)) ?? ''
  return name.slice(mark.length)
}
export async function asidesBack(root: string, left: LeftSpace): Promise<LeftSpace> {
  const { moving, ...space } = left
  const notes = { ...space.notes }
  const full = (path: string) => joinPath(root, path)
  const there = (path: string) => fileThere(full(path))
  const rekey = (from: string, to: string, note: LeftNote) => {
    notes[to] = note
    Reflect.deleteProperty(notes, from)
  }
  const cut = moving && notes[moving.from]
  if (moving && cut?.id === moving.id && !notes[moving.to]) {
    if (!(await there(moving.from)) && (await there(moving.to))) rekey(moving.from, moving.to, cut)
  }
  for (const [aside, note] of Object.entries(notes)) {
    if (!ASIDE.test(nameOf(aside)) || !(await there(aside))) continue
    const folder = folderOf(aside)
    const name = nameSetAside(aside, note.id)
    for (let count = 1; count < MOST; count += 1) {
      const to = numbered(folder ? `${folder}/${name}` : name, count)
      if (notes[to] || (await there(to))) continue
      const [from, at] = [full(aside), full(to)]
      const back = () => answered([from, at], () => invokeArriving('rename_note', { from, to: at, arrived: true }))
      try {
        await needPort('sync.workspace').holdingWrites(from, back, back)
        rekey(aside, to, note)
      } catch (error) {
        log('warn', `sync: ${from} could not be put back in sight - ${String(error)}`)
      }
      break
    }
  }
  return { ...space, notes }
}
