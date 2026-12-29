import { assetType, fromBase64, nameOf, normalise, parent, toBase64 } from '../../../platform/src/api'
import { MOST_NOTE_BYTES } from '../web/commands'
import { asKept, type Held, readsAsText, type Row, rowAs, type Rows, shaped, stillAs, type Trashed } from '../web/store'
import { type FileRow, KEEP, unmarked } from '../web/reads'
import type { KeptScan } from '../web/scans'
import type { InternalEntry } from './difference'
import type { Check, InternalFolder, InternalTrashed } from './folder'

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
    async swap(path, seen, next, folders = false) {
      const check = seen ? holding(path, seen) : free(path, folders)
      const held = 'content' in next ? { content: shaped(seen ?? undefined, next.content) } : next
      const entry = await folder.write(inSpace(path), bytesOf(held), check)
      if (!entry) return null
      const sure = 'content' in held ? entry.size <= MOST_NOTE_BYTES : !readsAsText(path)
      const row = sure ? undefined : await rowOf(path, entry).catch(() => undefined)
      const words = 'content' in held ? { content: unmarked(held.content) } : asKept(path, held)
      return row ?? rowAs(path, words, entry.made, entry.modified)
    },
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
    remove: (path, listing) => folder.removeFolder(inSpace(path), listing),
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
    version: () => folder.version(),
    words: {
      paths: async (from) =>
        (await listing(from)).filter(({ path, entry }) => !entry.key || readsAsText(path)).map(({ path }) => path),
      async at(paths) {
        const asked = await Promise.all(
          paths.filter(readsAsText).map(async (path) => ({ path, entry: await folder.at(inSpace(path)) })),
        )
        const keys = asked.flatMap(({ entry }) => entry?.key ?? [])
        const words = await folder.bytes.readTexts(keys)
        const texts = new Map(keys.map((key, one) => [key, words[one]]))
        const rows: FileRow[] = []
        for (const { path, entry } of asked) {
          const content = texts.get(entry?.key ?? '')
          if (entry && typeof content === 'string') {
            rows.push({ path, content, modified: entry.modified, created: entry.made })
            continue
          }
          const row = await at(path)
          if (row && 'content' in row) rows.push(row)
        }
        return rows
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
      async restore(id, spots) {
        const back = await folder.fromTrash(id, (counter) => {
          const spot = spots(counter)
          return spot && { path: inSpace(spot.path), clear: spot.clear.map(inSpace) }
        })
        return address(back)
      },
      purge: (id) => folder.purge(id),
    },
  }
}
