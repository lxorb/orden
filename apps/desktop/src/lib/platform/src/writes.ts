import { type Invoke, portOf, type WriteGate, WriteRefused } from '@orden/contracts'
import { readDisk } from './on-disk'
import { invoke as handedOn, joinPath } from './tauri'

export const invokeArriving: Invoke = <T>(command: string, args?: Args): Promise<T> => handedOn<T>(command, args)
type Args = Record<string, unknown>
type Named = (args: Args, gate: WriteGate) => unknown
const at =
  (...keys: string[]): Named =>
  (args) =>
    keys.map((key) => args[key])
const moving = (args: Args) => args.how !== 'copy'
const PLACED = /^(?:\/|[A-Za-z]:[\\/]|\\\\)/
async function trashedFrom(id: unknown): Promise<unknown> {
  const listed = await readDisk('list_trash')
  const from = listed.kind === 'there' ? listed.value.find((one) => one.id === id)?.from : undefined
  if (from === undefined) return []
  return PLACED.test(from) ? from : joinPath(await invokeArriving<string>('spaces_root'), from)
}
export const WRITES: Readonly<Record<string, Named>> = {
  write_note: at('path'),
  write_bytes: at('path'),
  delete_note: at('path'),
  delete_folder: at('path'),
  rename_note: at('from', 'to'),
  copy_path: at('to'),
  create_folder: at('path'),
  fresh_folder: at('path'),
  remove_empty_folder: at('path'),
  set_file_times: at('path'),
  save_asset: at('notePath'),
  write_highlights: at('path'),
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
function judged(paths: string[], gate: WriteGate): WriteRefused | null {
  if (!paths.length) return new WriteRefused('', 'unclear')
  for (const path of paths) {
    if (!path || UNCLEAR.test(path)) return new WriteRefused(path, 'unclear')
    const why = gate.refuses(path)
    if (why) return new WriteRefused(path, why)
  }
  return null
}
function refusal(command: string, args: Args | undefined): WriteRefused | null | Promise<WriteRefused | null> {
  const named = Object.hasOwn(WRITES, command) ? WRITES[command] : undefined
  if (!named) return null
  const gate = portOf('writes.gate')
  const asked = named(args ?? {}, gate.ok ? gate.value : NO_GATE)
  if (asked === null) return null
  const judge = (found: unknown) => {
    const paths = pathsOf(found)
    if (!gate.ok) return new WriteRefused(paths?.[0] ?? '', 'unguarded')
    return paths === null ? new WriteRefused('', 'unclear') : judged(paths, gate.value)
  }
  return asked instanceof Promise ? asked.then(judge) : judge(asked)
}
export const invoke: Invoke = <T>(command: string, args?: Args): Promise<T> => {
  let refused: WriteRefused | null | Promise<WriteRefused | null>
  try {
    refused = refusal(command, args)
  } catch (error: unknown) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)))
  }
  if (refused instanceof Promise)
    return refused.then((one) => (one ? Promise.reject(one) : invokeArriving<T>(command, args)))
  return refused ? Promise.reject(refused) : invokeArriving<T>(command, args)
}
