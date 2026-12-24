import { assetType, fromBase64, nameOf, normalise, parent, toBase64 } from '../../../platform/src/api'
import { type FileRow, type Held, KEEP, readsAsText, type Row, type Rows, stillAs, type Trashed } from '../web/store'
import type { KeptScan } from '../web/scans'
import type { Check, InternalEntry, InternalFolder, InternalTrashed } from './folder'

export function internalRows(folder: InternalFolder, root: string): Rows {
  const base = normalise(root)
  const inSpace = (path: string): string => {
    const at = normalise(path)
    if (at === base) return ''
    if (!at.startsWith(`${base}/`)) throw new Error(`${path} is not in ${root}`)
    return at.slice(base.length + 1)
  }
  const address = (path: string) => (path ? `${base}/${path}` : base)
  let kept = new Map<string, KeptScan>()
  const rowOf = async (path: string, { key, modified, made }: InternalEntry): Promise<Row | undefined> => {
    if (!key) return undefined
    const content = readsAsText(path) ? await folder.bytes.readText(key) : null
    if (content !== null) return { path, content, modified, created: made }
    const bytes = await folder.bytes.read(key)
    return bytes ? { path, type: assetType(path), data: toBase64(bytes), modified } : undefined
  }
  const at = (path: string) => folder.through(inSpace(path), (entry) => rowOf(normalise(path), entry))
  const listing = async (from = base) =>
    (await folder.list())
      .map(({ path, entry }) => ({ path: entry.key ? address(path) : `${address(path)}/${KEEP}`, entry }))
      .filter(({ path }) => path.startsWith(`${from}/`))
      .sort((a, b) => (a.path < b.path ? -1 : 1))
  const bytesOf = (held: Held) => ('content' in held ? held.content : fromBase64(held.data))
  const holding =
    (path: string, seen: Held): Check =>
    async (there) =>
      stillAs(there ? await rowOf(path, there) : undefined, seen)
  const free =
    (path: string, folders: boolean): Check =>
    (there) => {
      const above = inSpace(parent(path))
      return Promise.resolve(!there && (folders || !above || folder.atNow(above)?.key === null))
    }
  const listed = ({ held: _, from, ...one }: InternalTrashed): Trashed => ({ ...one, from: address(from) })
  const whether = async (path: string, act: () => Promise<void>) => {
    if (!(await folder.holds(inSpace(path)))) return false
    await act()
    return true
  }
  return {
    at,
    async write(path, next) {
      await folder.write(inSpace(path), bytesOf(next))
    },
    swap: async (path, seen, next, folders = false) =>
      (await folder.write(inSpace(path), bytesOf(next), seen ? holding(path, seen) : free(path, folders))) !== null,
    drop: (path, beside, seen) =>
      folder.remove(inSpace(path), seen ? holding(path, seen) : (there) => Promise.resolve(!!there?.key), beside),
    async mkdir(path) {
      const there = await folder.holds(inSpace(path))
      await folder.mkdir(inSpace(path))
      return !there
    },
    stamp: (path, modified, created) => folder.stamp(inSpace(path), modified, created),
    move: (from, to, beside) => whether(from, () => folder.move(inSpace(from), inSpace(to), beside)),
    copy: (from, to, beside) => whether(from, () => folder.copy(inSpace(from), inSpace(to), beside)),
    remove: (path, empty = false) => folder.removeFolder(inSpace(path), empty),
    holds: (path) => folder.holds(inSpace(path)),
    stats: async (from) =>
      (await listing(from)).map(({ path, entry: { key, modified, made, size } }) => ({
        path,
        modified,
        created: made,
        size,
        turn: `${key} ${modified} ${nameOf(path)}`,
      })),
    learn: () => Promise.resolve(),
    scans: {
      below: () => Promise.resolve([...kept.values()]),
      keep(found) {
        for (const one of found) kept.set(one.path, one)
        return Promise.resolve()
      },
      only(there) {
        kept = new Map([...kept].filter(([path]) => there.has(path)))
        return Promise.resolve()
      },
    },
    words: {
      paths: async (from) =>
        (await listing(from)).filter(({ path, entry }) => !entry.key || readsAsText(path)).map(({ path }) => path),
      async between(from, to) {
        const out: FileRow[] = []
        for (const { path, entry } of await listing()) {
          if (path < from || path > to) continue
          if (!entry.key) out.push({ path, content: '', modified: entry.modified, created: entry.made })
          else if (readsAsText(path)) {
            const row = await at(path)
            if (row && 'content' in row) out.push(row)
          }
        }
        return out
      },
    },
    pictures: async (from) =>
      (await listing(from)).filter(({ path, entry }) => entry.key && !readsAsText(path)).map(({ path }) => path),
    trash: {
      async take(path, item, beside, seen) {
        const taken = await folder.toTrash(inSpace(path), item, beside, seen && holding(path, seen))
        return taken ? { ...item, from: normalise(path) } : null
      },
      async words(path, content, item) {
        await folder.wordsToTrash(inSpace(path), content, item)
        return { ...item, from: normalise(path) }
      },
      list: async () => (await folder.trash()).map(listed),
      async restore(id, to) {
        await folder.fromTrash(id, inSpace(to))
        return true
      },
      purge: (id) => folder.purge(id),
    },
  }
}
