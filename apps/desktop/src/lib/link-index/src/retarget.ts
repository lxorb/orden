import { type NoteIndex, type NoteRef, resolveFile, resolveNote, resolveRelative } from '@orden/editor'
import { coverSrc } from '@orden/markdown/cover'
import {
  decodeTarget,
  fileNames,
  isPagesTarget,
  isPlaneTarget,
  isTabFile,
  type LinkKind,
  parseWikilink,
  type Wikilink,
} from '@orden/markdown/links'
import { sectionOf } from '@orden/markdown/sections'
import type { ScannedNote } from '@orden/scan/note'
import { type OpenNote, workspaceNotes } from '@orden/contracts'
import {
  abreast,
  breathe,
  folderOf,
  insideSpace,
  log,
  nameOf,
  onDisk,
  pathKey,
  samePath,
  versionKept,
} from '../../platform/src/api'
import { type Placed, retargetLinks, stillReaches } from './link-rewrite'
import { BREATHE_EVERY, comparable, hearing, namesOf, nothing, refOf, type Retargeting } from './links.svelte'
import { services } from './services'
import { carried, grouped, type Shift } from './told'

type Fragment = Pick<Wikilink, 'heading' | 'block'>
const WHOLE: Fragment = { heading: null, block: null }
const fragmentOf = (subpath: string | undefined): Fragment => (subpath ? parseWikilink(`_${subpath}`) : null) ?? WHOLE
export async function retargetIn(
  notes: readonly ScannedNote[],
  resolve: (source: string, link: { kind: LinkKind; target: string }) => string | null,
  rewritten: (note: ScannedNote, after: string) => void,
  asked: {
    shifts: readonly Shift[]
    root: string
    open: (path: string) => OpenNote | null
    how: Retargeting
    files: readonly string[]
    listed?: (path: string) => ScannedNote | undefined
  },
): Promise<number> {
  const { shifts, root, open, how, files, listed } = asked
  const { moved = false, only, touched: told, part } = how
  const names = new Set(shifts.map(({ was }) => comparable(nameOf(was))))
  const moving = part === undefined ? carried(shifts) : () => null
  const toward = (path: string, link: Fragment): string | null =>
    part === undefined
      ? moving(path)
      : (link.heading !== null || link.block !== null) && sectionOf(part, link) !== null
        ? (shifts.find(({ was }) => was === path)?.now ?? null)
        : null
  const cardTo = (path: string, subpath?: string) => toward(path, fragmentOf(subpath))
  const movingNames = new Set(
    [...notes.map((one) => one.path), ...files]
      .filter((path) => moving(path) !== null)
      .flatMap((path) => fileNames(nameOf(path)).map(comparable)),
  )
  const arrivingNames = new Set(
    [...notes.map((one) => one.path), ...files]
      .map(moving)
      .filter((path) => path !== null)
      .map((path) => comparable(nameOf(path))),
  )
  const movingAliases = new Set(
    notes
      .filter((one) => moving(one.path) !== null)
      .flatMap((one) => one.aliases.map((alias) => comparable(alias.trim()))),
  )
  let after: NoteIndex | null = null
  const afterMove = (): NoteIndex =>
    (after ??= {
      notes: notes.map((one) => ({ ...refOf(one), path: moving(one.path) ?? one.path })),
      files: files.map((path) => moving(path) ?? path),
      path: null,
      read: nothing,
    })
  const lastOf = (link: { target: string }) => comparable(link.target).split('/').at(-1) ?? ''
  const named = (link: { target: string }) => {
    if (!link.target) return false
    const parts = comparable(link.target).split('/')
    return (
      parts.some((one) => names.has(one)) ||
      movingNames.has(lastOf(link)) ||
      arrivingNames.has(lastOf(link)) ||
      movingAliases.has(comparable(link.target))
    )
  }
  let namedAfter: Map<string, NoteRef[]> | null = null
  const unionsAfter = new Map<string, NoteRef[]>()
  const calledAfterMove = (written: string): NoteRef[] => {
    namedAfter ??= grouped(afterMove().notes, namesOf)
    const whole = comparable(written)
    const last = whole.split('/').at(-1) ?? ''
    const byLast = namedAfter.get(last) ?? []
    const byWhole = whole === last ? [] : (namedAfter.get(whole) ?? [])
    if (!byWhole.length) return byLast
    const held = unionsAfter.get(whole)
    if (held) return held
    const both = [...new Set([...byLast, ...byWhole])]
    unionsAfter.set(whole, both)
    return both
  }
  const filesAfter = new Map<string, string[]>()
  const reaching =
    (source: string, there: string, kind: LinkKind = 'wikilink') =>
    (written: string): boolean => {
      const key = comparable(nameOf(there))
      let called = filesAfter.get(key)
      if (!called) {
        called = afterMove().files.filter((path) => comparable(nameOf(path)) === key)
        filesAfter.set(key, called)
      }
      const index: NoteIndex = {
        notes: calledAfterMove(written),
        files: called,
        path: source,
        read: nothing,
      }
      const note = isTabFile(written)
        ? null
        : kind === 'markdown'
          ? resolveRelative(index, written)
          : resolveNote(index, written)
      const own = lastOf({ target: written.trim() }) === key
      return (note?.path ?? (own ? resolveFile(index, written, kind) : null)) === there
    }
  const backs = new Map((how.back ?? []).map((one) => [pathKey(one.path), one]))
  let touched = 0
  let walked = 0
  await abreast(notes, async (note) => {
    if (++walked % BREATHE_EVERY === 0) await breathe()
    const went = moved ? moving(note.path) : null
    const source = went ?? note.path
    if (only && !only.some((path) => samePath(path, insideSpace(root, source)))) return
    if (!moved && part === undefined && shifts.some(({ was }) => samePath(note.path, was))) return
    const shifted = went !== null && folderOf(went) !== folderOf(note.path)
    const answered = new Map<string, string | Placed | null>()
    const to = (link: { kind: LinkKind; target: string } & Fragment): string | Placed | null => {
      const key = `${link.kind}\0${link.target}\0${link.heading}\0${link.block}`
      const held = answered.get(key)
      if (held !== undefined) return held
      const there = whereNow(link)
      answered.set(key, there)
      return there
    }
    const whereNow = (link: { kind: LinkKind; target: string } & Fragment): string | Placed | null => {
      const found = resolve(note.path, link)
      if (found === null) return null
      const last = link.target.replace(/\\/g, '/').split('/').pop() ?? ''
      const there = toward(found, link) ?? found
      if (link.kind === 'wikilink' && comparable(last) !== comparable(nameOf(found))) {
        const arriving = arrivingNames.has(lastOf(link)) || movingAliases.has(comparable(link.target))
        if (there === found && !shifted && !arriving) return null
        const reaches = reaching(source, there)
        if (reaches(link.target)) return null
        return { path: there, reaches, shown: link.target }
      }
      if (there === found && !shifted) {
        if (!arrivingNames.has(lastOf(link))) return null
        const reaches = reaching(source, there, link.kind)
        if (reaches(link.target)) return null
        return link.kind === 'wikilink' ? { path: there, reaches } : there
      }
      if (link.kind === 'wikilink') {
        const reaches = reaching(source, there)
        return reaches(link.target) ? null : { path: there, reaches }
      }
      const kept = nameOf(there) === nameOf(found)
      const reaches = shifted
        ? stillReaches(source, link, there, kept)
        : kept && reaching(source, there, 'markdown')(link.target)
      if (reaches) return null
      return there
    }
    const plane = isPlaneTarget(note.path)
    const rewrite = plane ? await import('./canvas-rewrite') : null
    const card = rewrite?.cardsMoving(note.path, cardTo) ?? null
    const cover = note.cover
      ? [{ kind: 'markdown' as const, target: decodeTarget(coverSrc(note.cover)), ...WHOLE }]
      : []
    const worth = plane || [...note.links, ...cover].some((link) => (named(link) || shifted) && to(link) !== null)
    const absolute = insideSpace(root, note.path)
    const back = plane ? undefined : backs.get(pathKey(absolute))
    if (!worth && !back) return
    const target = insideSpace(root, source)
    const refused = (why: string): null => {
      log('warn', `the links in ${target} are left as they are: ${why}`)
      how.refused?.push(target)
      return null
    }
    const doc = open(absolute)
    const drawn = doc && rewrite && !isPagesTarget(note.path) ? await services().plane(doc) : null
    const file = card ?? cardTo
    let read = note
    let was: string | null = null
    if (doc && drawn && rewrite) {
      if (!(await versionKept(target, doc.text))) return refused('no version of it was kept')
      try {
        was = drawn.relinked((canvas) => rewrite.retargetPlane(canvas, source, file, to))
      } catch (error) {
        return refused(String(error))
      }
    }
    const seen = new Set<string>()
    const retargeted = (now: string) => {
      seen.add(now)
      if (now === back?.after) return back.before
      read = listed?.(note.path) ?? note
      const words = rewrite ? rewrite.retargetCanvas(now, source, file, to) : retargetLinks(now, source, to)
      return words ?? (was === null ? null : now)
    }
    const wrote = await workspaceNotes()
      .changeText(target, retargeted, { keep: was === null, at: absolute })
      .catch((error: unknown) => refused(String(error)))
    if (!wrote) return
    if (!seen.size && (await onDisk(target)) !== 'gone') return refused('its words could not be read')
    if (wrote.kind === 'left') return
    const { after } = wrote
    const before = was ?? wrote.before
    if (after === before) return
    for (const hear of hearing) hear(target, after, 'here')
    told?.push(target)
    how.wrote?.push({ path: target, before, after })
    rewritten(read, after)
    touched++
  })
  return touched
}
