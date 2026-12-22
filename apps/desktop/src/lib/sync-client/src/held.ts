import { readCanvas } from '@orden/markdown/canvas'
import { shownName } from '../../platform/src/api'
import { diverge, excerpt, type EntryKind, type Excerpt } from '@orden/sync-core'
import type { HeldAnswer, Held, HeldNotes, Side } from './asking.svelte'
import type { Core, Holding } from './core'
import { made } from './create'
import { type Doc, MINE } from './docs'
import { leaving, still, tookAway } from './files'
import { turn } from './kinds'
import { folderOf, joined, type SpaceState } from './places'
import { foldIn } from './ingest'
import { project } from './project'
import { keepLosers } from './rejoin'
import { ChangedSince } from './world'
import type { AgainstText } from './records'
import { put, type Change, type EntryRow } from './store'

interface Sides {
  base: string
  local: string
  remote: string
}
function sidesOf(doc: Doc, against: AgainstText): Sides {
  const { mine, theirs } = doc.asked(against)
  return { base: against.t === 'moved' ? doc.confirmedText() : against.base, local: mine, remote: theirs }
}
function planeOf(text: string): string | undefined {
  try {
    readCanvas(text)
    return text
  } catch {
    return undefined
  }
}
function passagesOf(sides: Sides, times: { local: number; remote: number }) {
  const overlaps = diverge(sides.base, sides.local, sides.remote, times).overlaps
  return excerpt(sides.base, sides.local, sides.remote, overlaps)
}
const TRIES = 3
async function chosen(core: Core, space: SpaceState, entry: EntryRow, doc: Doc): Promise<void> {
  for (let tries = 1; tries <= TRIES; tries += 1) {
    core.unfolded.delete(entry.id)
    await core.commit(await foldIn(core, space, entry))
    if (core.isHeld(entry.id)) return
    await core.commit(await project(core, space, entry, doc))
    if (!core.unfolded.has(entry.id)) return
  }
}
export type Names = (device: string | null) => Promise<string>
export class HeldList implements HeldNotes {
  notes: readonly Held[] = []
  changed: ((notes: readonly Held[]) => void) | null = null
  constructor(
    private readonly core: Core,
    private readonly names: Names,
  ) {}
  refresh(): Promise<void> {
    return this.core.use(() => this.read())
  }
  private async read(): Promise<void> {
    const out: Held[] = []
    for (const [id, holding] of this.core.held) {
      const space = this.core.spaceOf(id)
      const entry = space?.entries.get(id)
      if (space && entry && holding.against.t === 'blob') {
        out.push(await this.fileHeld(space, entry, holding, holding.against))
        continue
      }
      const doc = await this.core.doc(id)
      if (!space || !entry || !doc || holding.against.t === 'blob') continue
      out.push(await this.heldOf(space, entry, doc, holding, holding.against))
    }
    this.notes = out
    this.changed?.(out)
  }
  private async heldOf(
    space: SpaceState,
    entry: EntryRow,
    doc: Doc,
    holding: Holding,
    against: AgainstText,
  ): Promise<Held> {
    const sides = sidesOf(doc, against)
    const theirsAt = against.t === 'moved' ? against.at : holding.row.at
    const times = { local: doc.pendingAt || holding.row.at, remote: theirsAt }
    const shown = doc.shape === 'plane' ? null : passagesOf(sides, times)
    const side = (text: string, passage: Excerpt | undefined, device: string, at: number): Side => {
      const out: Side = { device, at, excerpt: passage ?? { text: '', marks: [] } }
      const plane = doc.shape === 'plane' ? planeOf(text) : undefined
      if (plane !== undefined) out.plane = plane
      return out
    }
    return {
      id: entry.id,
      path: this.core.world.join(space.row.root, entry.local_path),
      name: shownName(entry.name),
      mine: side(sides.local, shown?.local, this.core.world.name, times.local),
      theirs: side(sides.remote, shown?.remote, await this.names(holding.row.device), theirsAt),
    }
  }
  private async fileHeld(
    space: SpaceState,
    entry: EntryRow,
    holding: Holding,
    against: Extract<Holding['against'], { t: 'blob' }>,
  ): Promise<Held> {
    const side = (device: string, at: number): Side => ({
      device,
      at,
      excerpt: { text: '', marks: [] },
      file: { name: shownName(entry.name), size: entry.size ?? 0, picture: null },
    })
    return {
      id: entry.id,
      path: this.core.world.join(space.row.root, entry.local_path),
      name: shownName(entry.name),
      mine: side(this.core.world.name, holding.row.at),
      theirs: side(await this.names(holding.row.device), against.at),
    }
  }
  answer(id: string, answer: HeldAnswer): Promise<string | undefined> {
    return this.core.use(() => this.answered(id, answer))
  }
  private async answered(id: string, answer: HeldAnswer): Promise<string | undefined> {
    const core = this.core
    const holding = core.held.get(id)
    const space = core.spaceOf(id)
    const entry = space?.entries.get(id)
    if (!holding || !space || !entry) return undefined
    const { against } = holding
    if (against.t === 'blob') {
      const copy = await this.fileAnswered(space, entry, against, answer)
      await this.read()
      return copy
    }
    const doc = await core.doc(id)
    if (!doc) return undefined
    const { mine: local, theirs: remote } = doc.asked(against)
    const { asked = doc.asked(against) } = against
    const mine = answer === 'mine'
    const copied =
      answer === 'both' ? await writeCopy(core, space, entry.name, folderOf(entry.local_path), local) : undefined
    if (!mine && entry.local_path) {
      await space.disk.keep(core.world.join(space.row.root, entry.local_path), local)
    }
    const changes = keepLosers(core, space, id, { local: !mine, remote: mine }, local, remote)
    if (against.t === 'moved') doc.took(against.update, against.seq)
    doc.write((live) => turn(doc.shape, live, asked.whole, mine ? asked.mine : asked.theirs, MINE))
    doc.flush()
    if (against.t === 'file') {
      core.answers.set(id, { asked: against.local, chosen: mine ? asked.mine : asked.theirs, landed: false })
    }
    if (against.t === 'merge') changes.push(...core.forgetChanges(against.from))
    await core.commit([...changes, ...core.letGoChanges(id), ...core.docChanges(doc)])
    await chosen(core, space, entry, doc)
    const answered = core.answers.get(id)
    if (answered && !holding.saved) answered.landed = true
    let copy: string | undefined
    if (copied !== undefined) {
      const made_ = await made(core, space, { path: copied, folder: false, text: local, kind: entry.kind as EntryKind })
      await core.commit(made_.changes)
      copy = core.world.join(space.row.root, copied)
    }
    await this.read()
    return copy
  }
  private async fileAnswered(
    space: SpaceState,
    entry: EntryRow,
    against: Extract<Holding['against'], { t: 'blob' }>,
    answer: HeldAnswer,
  ): Promise<string | undefined> {
    const core = this.core
    const changes: Change[] = []
    let copy: string | undefined
    if (answer === 'mine') {
      entry.written_hash = against.theirs
      core.touched.add(entry.id)
    } else if (entry.local_path && answer === 'theirs') {
      const was = await still(core, space, entry, against.mine)
      if (was && was !== 'large') await tookAway(core, space, entry, was)
    } else if (entry.local_path) {
      const path = await copyPath(core, space, entry.name, folderOf(entry.local_path))
      const to = core.world.join(space.row.root, path)
      if (await leaving(core, space, entry, (full) => space.disk.move(full, to, 'file'))) {
        changes.push(...(await made(core, space, { path, folder: false, kind: entry.kind as EntryKind })).changes)
        copy = to
      }
    }
    changes.push(...core.letGoChanges(entry.id), put('entries', { ...entry }))
    await core.commit(changes)
    return copy
  }
}
export async function copyPath(core: Core, space: SpaceState, name: string, folder: string): Promise<string> {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const extension = dot > 0 ? name.slice(dot) : ''
  const device = core.world.name.replace(/[\\/:*?"<>|]/g, '')
  for (let counter = 1; ; counter += 1) {
    const suffix = counter === 1 ? '' : ` ${String(counter)}`
    const path = joined(folder, `${stem} (${device})${suffix}${extension}`)
    if (space.at(path)) continue
    if ((await space.disk.look(core.world.join(space.row.root, path))).kind === 'gone') return path
  }
}
export async function writeCopy(
  core: Core,
  space: SpaceState,
  name: string,
  folder: string,
  text: string,
): Promise<string> {
  for (let tries = 1; ; tries += 1) {
    const path = await copyPath(core, space, name, folder)
    try {
      await space.disk.write(core.world.join(space.row.root, path), text, { kind: 'gone' })
      return path
    } catch (error) {
      if (!(error instanceof ChangedSince) || tries === 2) throw error
    }
  }
}
