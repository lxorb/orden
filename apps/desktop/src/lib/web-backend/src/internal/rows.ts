import { fromBase64, toBase64, assetType, basename, normalise, parent } from '../../../platform/src/api'
import type { PlaneMarks } from '@orden/scan/canvas'
import { type AssetRow, type FileRow, type Held, KEEP, type Rows, type Trashed } from '../web/store'
import type { Check, InternalEntry, InternalFolder } from './folder'

function emptiedFirst(paths: readonly string[], isKeep: (path: string) => boolean): string[] {
  const folders = paths.filter(isKeep).sort((a, b) => b.split('/').length - a.split('/').length)
  return [...paths.filter((path) => !isKeep(path)), ...folders]
}
export function internalRows(folder: InternalFolder, root: string, words: (path: string) => boolean): Rows {
  const base = normalise(root)
  const inSpace = (path: string): string => {
    const at = normalise(path)
    if (at === base) return ''
    if (!at.startsWith(`${base}/`)) throw new Error(`${path} is not in ${root}`)
    return at.slice(base.length + 1)
  }
  const address = (path: string) => (path ? `${base}/${path}` : base)
  const isKeep = (path: string) => basename(path) === KEEP
  const planes = new Map<string, PlaneMarks>()
  const fileRow = async (path: string, entry: InternalEntry): Promise<FileRow | undefined> => {
    if (!entry.key) return undefined
    const content = await folder.bytes.readText(entry.key)
    if (content === null) return undefined
    return { path, content, modified: entry.modified, created: entry.made }
  }
  const keepRow = (path: string, entry: InternalEntry): FileRow => ({
    path: `${path}/${KEEP}`,
    content: '',
    modified: entry.modified,
    created: entry.made,
  })
  const listing = async () => {
    const out: { path: string; entry: InternalEntry }[] = []
    for (const { path, entry } of await folder.list()) {
      out.push({ path: entry.key ? address(path) : `${address(path)}/${KEEP}`, entry })
    }
    return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  }
  const wordRows = async (wanted: (path: string) => boolean) => {
    const out: FileRow[] = []
    for (const { path, entry } of await listing()) {
      if (!wanted(path)) continue
      if (!entry.key) out.push({ path, content: '', modified: entry.modified, created: entry.made })
      else if (words(path)) {
        const row = await fileRow(path, entry)
        if (row) out.push(row)
      }
    }
    return out
  }
  const asset = async (path: string, entry: InternalEntry): Promise<AssetRow | undefined> => {
    if (!entry.key) return undefined
    const bytes = await folder.bytes.read(entry.key)
    if (!bytes) return undefined
    return { path, type: assetType(path), data: toBase64(bytes), modified: entry.modified }
  }
  const unkeep = async (path: string) => {
    const at = inSpace(parent(path))
    const entry = await folder.at(at)
    if (!at || !entry || entry.key) return
    const inside = (await folder.list()).some((one) => one.path.startsWith(`${at}/`))
    if (!inside) await folder.remove(at)
  }
  const write = async (path: string, content: string, plane?: PlaneMarks) => {
    if (isKeep(path)) {
      await folder.mkdir(inSpace(parent(path)))
      return
    }
    await folder.write(inSpace(path), content)
    if (plane) planes.set(normalise(path), plane)
    else planes.delete(normalise(path))
  }
  const files: Rows['files'] = {
    async get(path) {
      if (isKeep(path)) {
        const entry = await folder.at(inSpace(parent(path)))
        return entry && !entry.key ? keepRow(normalise(parent(path)), entry) : undefined
      }
      if (!words(path)) return undefined
      const entry = await folder.at(inSpace(path))
      return entry ? fileRow(normalise(path), entry) : undefined
    },
    paths: async () => (await listing()).filter(({ path, entry }) => !entry.key || words(path)).map(({ path }) => path),
    each: async (visit) => {
      for (const row of await wordRows(() => true)) visit(row)
    },
    between: (from, to) => wordRows((path) => path >= from && path <= to),
    put: (row) => write(row.path, row.content),
    write: (path, content, _at, plane) => write(path, content, plane),
    async remove(path) {
      if (isKeep(path)) return unkeep(path)
      if (!words(path)) return
      const at = inSpace(path)
      if ((await folder.at(at))?.key) await folder.remove(at)
    },
    async move(rows, gone) {
      for (const row of rows) await write(row.path, row.content)
      const leaving = gone.filter((path) => !rows.some((row) => row.path === path))
      for (const path of emptiedFirst(leaving, isKeep)) await files.remove(path)
    },
  }
  const assets: Rows['assets'] = {
    async get(path) {
      if (words(path) || isKeep(path)) return undefined
      const entry = await folder.at(inSpace(path))
      return entry ? asset(normalise(path), entry) : undefined
    },
    paths: async () => (await listing()).filter(({ path, entry }) => entry.key && !words(path)).map(({ path }) => path),
    async put(row) {
      await folder.write(inSpace(row.path), fromBase64(row.data))
    },
    async remove(path) {
      if (words(path) || isKeep(path)) return
      const at = inSpace(path)
      if ((await folder.at(at))?.key) await folder.remove(at)
    },
  }
  const stats: Rows['stats'] = {
    holds: (path) => folder.holds(inSpace(path)),
    all: async () =>
      (await listing()).map(({ path, entry }) => {
        const plane = planes.get(path)
        return {
          path,
          modified: entry.modified,
          created: entry.made,
          size: entry.size,
          ...(plane ? { plane } : {}),
        }
      }),
    learn: (found) => {
      for (const one of found) if (one.plane) planes.set(one.path, one.plane)
      return Promise.resolve()
    },
  }
  const holding =
    (path: string, seen: Held | null): Check =>
    async (there) => {
      if (!seen) {
        const folderAt = inSpace(parent(path))
        return !there && (!folderAt || folder.atNow(folderAt)?.key === null)
      }
      if (!there?.key) return false
      if ('content' in seen) return words(path) && (await folder.bytes.readText(there.key)) === seen.content
      const bytes = words(path) ? null : await folder.bytes.read(there.key)
      return !!bytes && toBase64(bytes) === seen.data
    }
  const swap: Rows['swap'] = async (path, seen, next, aside) => {
    if (aside !== undefined) throw new Error(`${path} is set aside only into its own space's bin`)
    const at = inSpace(path)
    const check = holding(path, seen)
    if (!next) return folder.remove(at, check)
    const wrote = await folder.write(at, 'content' in next ? next.content : fromBase64(next.data), check)
    if (wrote !== null && 'content' in next && next.plane) planes.set(normalise(path), next.plane)
    else if (wrote !== null) planes.delete(normalise(path))
    return wrote !== null
  }
  const listed = (one: Awaited<ReturnType<InternalFolder['trash']>>[number]): Trashed => ({
    id: one.id,
    kind: one.kind,
    name: one.name,
    from: address(one.from),
    trashedAt: one.trashedAt,
    ...(one.apart ? { apart: true } : {}),
    ...(one.arrived ? { arrived: true } : {}),
  })
  return {
    files,
    assets,
    stats,
    swap,
    tree: {
      move: (from, to) => folder.move(inSpace(from), inSpace(to)),
      remove: async (path) => {
        await folder.remove(inSpace(path))
      },
      trash: {
        take: (path, item, beside, seen) =>
          folder.toTrash(
            inSpace(path),
            item,
            beside.map((one) => inSpace(one)),
            seen && holding(path, seen),
          ),
        words: (path, content, item) => folder.wordsToTrash(inSpace(path), content, item),
        list: async () => (await folder.trash()).map(listed),
        restore: (id, to) => folder.fromTrash(id, inSpace(to)),
        purge: (id) => folder.purge(id),
      },
    },
  }
}
