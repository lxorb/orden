import { portOf, type WriteGate, WriteRefused } from '@orden/contracts'
import { underWay } from '../../parting/src/api'
import { readDisk } from './on-disk'
import { placed } from './space-paths'
import { invoke as native, joinPath } from './tauri'

type Args = Record<string, unknown>
const handedOn = <T>(command: string, args?: Args) =>
  (native as (command: string, args?: Args) => Promise<T>)(command, args)
type Named = (args: Args, gate: WriteGate) => unknown
const at =
  (...keys: string[]): Named =>
  (args) =>
    keys.map((key) => args[key])
const moving = (args: Args) => args.how !== 'copy'
const NOWHERE = Symbol('nothing is there to write')
async function trashedFrom(id: unknown): Promise<unknown> {
  const listed = await readDisk('list_trash')
  if (listed.kind !== 'there') return []
  const from = listed.value.find((one) => one.id === id)?.from
  if (from === undefined) return NOWHERE
  return placed(from) ? from : joinPath(await invokeArriving('spaces_root'), from)
}
export const WRITES: Readonly<Record<string, Named>> = {
  write_note: at('path'),
  write_bytes: at('path'),
  write_own: at('path'),
  land_own: at('path'),
  rewrite_own: at('to'),
  write_picked: at('path'),
  delete_note: at('path'),
  delete_own: at('path'),
  rename_note: at('from', 'to'),
  copy_path: at('to'),
  copy_trash: at('to'),
  create_folder: at('path'),
  fresh_folder: at('path'),
  delete_folder: at('path'),
  remove_empty_folder: at('path'),
  set_file_times: at('path'),
  save_asset: at('notePath'),
  trash_item: (args, gate) => (typeof args.path === 'string' && gate.holdsSpaceAt(args.path) ? null : [args.path]),
  restore_trash: (args) => trashedFrom(args.id),
  print_pdf: at('output'),
  run_pandoc: at('output'),
  explorer_make: at('folder'),
  explorer_rename: at('path'),
  explorer_write: at('folder'),
  explorer_trash: at('paths'),
  explorer_delete: at('paths'),
  explorer_transfer: (args) => [args.folder, moving(args) ? args.sources : []],
  explorer_put: (args) =>
    (Array.isArray(args.pairs) ? (args.pairs as { from?: unknown; to?: unknown }[]) : []).map((pair) =>
      moving(args) ? [pair.from, pair.to] : [pair.to],
    ),
  explorer_untrash: (args) =>
    (Array.isArray(args.tickets) ? (args.tickets as { path?: unknown }[]) : []).map((ticket) => ticket.path),
}
function pathsOf(named: unknown): string[] | null {
  if (typeof named === 'string') return [named]
  if (!Array.isArray(named)) return null
  const all = named.map(pathsOf)
  return all.some((one) => one === null) ? null : (all.flat() as string[])
}
const NO_GATE: WriteGate = { refuses: () => 'unguarded', holdsSpaceAt: () => false }
const UNCLEAR = /(?:^|[\\/])\.{1,2}(?:[\\/]|$)/
function judged(paths: string[], gate: WriteGate, act: 'words' | 'place'): WriteRefused | null {
  if (!paths.length) return new WriteRefused('', 'unclear')
  for (const path of paths) {
    if (!path || UNCLEAR.test(path)) return new WriteRefused(path, 'unclear')
    const why = gate.refuses(path, act)
    if (why) return new WriteRefused(path, why)
  }
  return null
}
type Judged = WriteRefused | typeof NOWHERE | null
function refusal(command: string, args: Args | undefined): Judged | Promise<Judged> {
  const named = Object.hasOwn(WRITES, command) ? WRITES[command] : undefined
  if (!named) return null
  const gate = portOf('writes.gate')
  const asked = named(args ?? {}, gate.ok ? gate.value : NO_GATE)
  if (asked === null) return null
  const judge = (found: unknown) => {
    const paths = pathsOf(found)
    if (!gate.ok) return new WriteRefused(paths?.[0] ?? '', 'unguarded')
    if (found === NOWHERE) return NOWHERE
    return paths === null
      ? new WriteRefused('', 'unclear')
      : judged(paths, gate.value, command === 'write_note' ? 'words' : 'place')
  }
  return asked instanceof Promise ? asked.then(judge) : judge(asked)
}
async function judgedFirst<T>(command: string, args?: Args): Promise<T> {
  const asked = refusal(command, args)
  const refused = asked instanceof Promise ? await asked : asked
  if (refused === NOWHERE) return null as T
  if (refused) throw refused
  return handedOn<T>(command, args)
}
const reaching = (send: typeof handedOn) =>
  ((command: string, args?: Args) => {
    const answer = send(command, args)
    return Object.hasOwn(WRITES, command) ? underWay(answer) : answer
  }) as typeof native
export const invokeArriving = reaching(handedOn)
export const invoke = reaching(judgedFirst)
