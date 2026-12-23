import type { Invoke, Read, WroteOver } from '@orden/contracts'
import { joinPath, mustRead } from '../../../platform/src/api'
import { besideOf } from '../web/commands'
import { TAKEN } from '../web/store'
import { fromDisk } from './bytes'
import { mountOf } from './roots'

interface Going {
  rest: string
  dir: boolean
}
interface Taken {
  bytes: Uint8Array
  drop: () => Promise<boolean>
}
interface Side {
  call: Invoke
  at(rest: string): string
  holds(rest: string): Promise<boolean>
  all(): Promise<Going[]>
  take(rest: string): Promise<Taken>
}
interface Listed {
  path: string
  is_dir: boolean
  children?: Listed[]
}
function keptSide(call: Invoke, { mount: { folder, web }, inside }: NonNullable<ReturnType<typeof mountOf>>): Side {
  const at = (rest: string) => `${web}/${inside}${rest}`
  return {
    call,
    at,
    holds: (rest) => folder.holds(`${inside}${rest}`),
    all: async () =>
      (await folder.list())
        .filter(({ path }) => path === inside || path.startsWith(`${inside}/`))
        .map(({ path, entry }) => ({ rest: path.slice(inside.length), dir: !entry.key })),
    async take(rest) {
      const seen = await folder.at(`${inside}${rest}`)
      const bytes = await folder.read(`${inside}${rest}`)
      if (!seen || !bytes) throw new Error(`${inside}${rest} cannot be read`)
      return { bytes, drop: () => folder.remove(`${inside}${rest}`, seen.modified) }
    },
  }
}
function diskSide(call: Invoke, path: string): Side {
  const at = (rest: string) => (rest.startsWith('/') ? joinPath(path, rest.slice(1)) : `${path}${rest}`)
  const holds = (rest: string) => call<boolean>('file_there', { path: at(rest) })
  return {
    call,
    at,
    holds,
    async all() {
      if (await mustRead('file_stamp', { path }, call)) return [{ rest: '', dir: false }]
      if (!(await holds(''))) return []
      const options = { every: true, papers: true, showHidden: true }
      const out: Going[] = [{ rest: '', dir: true }]
      const base = path.replace(/\\/g, '/').replace(/\/+$/, '')
      const walk = (node: Listed) => {
        for (const child of node.children ?? []) {
          out.push({ rest: child.path.replace(/\\/g, '/').slice(base.length), dir: child.is_dir })
          walk(child)
        }
      }
      walk(await call<Listed>('read_tree', { root: path, options }))
      return out
    },
    async take(rest) {
      const seen = await call<Read>('look_note', { path: at(rest) })
      const was = { token: seen.kind === 'gone' ? undefined : seen.token }
      const drop = async () => (await call<WroteOver>('delete_note', { path: at(rest), was })) !== 'changed'
      return { bytes: await fromDisk(at(rest)), drop }
    },
  }
}
export async function across(command: string, args: Record<string, unknown>, web: Invoke, crate: Invoke) {
  if (command !== 'rename_note' && command !== 'copy_path') {
    throw new Error(`${command} cannot reach a space Orden keeps and a folder at once`)
  }
  const [from, to] = [String(args.from), String(args.to)]
  const [kept, into] = [mountOf(from), mountOf(to)]
  const source = kept ? keptSide(web, kept) : diskSide(crate, from)
  const target = into ? keptSide(web, into) : diskSide(crate, to)
  const going = await source.all()
  if (!going.length) throw new Error(`nothing is at ${from}`)
  for (const rest of going[0]?.dir ? [] : besideOf(from, kept !== null && args.alone === true)) {
    if (await source.holds(rest)) going.push({ rest, dir: false })
  }
  for (const rest of [...going.map((one) => one.rest), ...besideOf(to)]) {
    if (await target.holds(rest)) throw new Error(TAKEN)
  }
  going.sort((a, b) => a.rest.length - b.rest.length)
  const taken = new Map<string, Taken['drop']>()
  for (const { rest, dir } of going) {
    const path = target.at(rest)
    if (dir) {
      await target.call('create_folder', { path })
      continue
    }
    const { bytes, drop } = await source.take(rest)
    const wrote = await target.call<WroteOver>('write_bytes', { path, bytes, was: 'none' })
    if (wrote === 'changed') throw new Error(TAKEN)
    taken.set(rest, drop)
  }
  if (command === 'copy_path') return
  for (const { rest, dir } of going.reverse()) {
    if (dir) await source.call('remove_empty_folder', { path: source.at(rest) }).catch(() => undefined)
    else if (besideOf(`${from}${rest}`).some((end) => taken.has(`${rest}${end}`))) continue
    else if (await taken.get(rest)?.()) taken.delete(rest)
  }
}
