import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const { parse } = createRequire(join(ROOT, 'apps/desktop/package.json'))('svelte/compiler') as {
  parse: (source: string, options: { modern: true }) => object
}
export const COMMANDS = [
  'write_note',
  'write_bytes',
  'delete_note',
  'delete_folder',
  'rename_note',
  'copy_path',
  'create_folder',
  'fresh_folder',
  'remove_empty_folder',
  'set_file_times',
  'save_asset',
  'write_highlights',
  'trash_item',
  'restore_trash',
  'print_pdf',
  'run_pandoc',
  'explorer_make',
  'explorer_rename',
  'explorer_write',
  'explorer_trash',
  'explorer_delete',
  'explorer_transfer',
  'explorer_put',
  'explorer_untrash',
]
const WRAPPERS = [
  'writeInTurn',
  'writeTaking',
  'removeTaking',
  'writeNoteNew',
  'changeText',
  'writeFile',
  'writeIfAbsent',
  'writeBytes',
  'writeBytesIfAbsent',
  'writeFresh',
  'writeNewNote',
  'saveAsset',
  'writeHighlights',
  'copyPath',
]
const AWAY =
  /(?:^|\/)(?:platform|file-writes|sync-client|sync-mirror|web-backend|crate|node_modules|dist|build)\/|\.(?:test|long)\.[jt]s$|(?:^|\/)tests?\//

interface Call {
  callee: string | null
  first: unknown
  args: unknown[]
}
interface Reading {
  call(node: unknown): Call | null
  literals(node: unknown): string[]
  isFunction(node: unknown): boolean
  caughtBy(node: unknown): string | null
  links(outer: unknown, inner: unknown): boolean
  settles(outer: unknown, inner: unknown): boolean
}
const named = (node: unknown): string | null => {
  const shell = node as ts.Node
  if (
    ts.isParenthesizedExpression(shell) ||
    ts.isAsExpression(shell) ||
    ts.isSatisfiesExpression(shell) ||
    ts.isNonNullExpression(shell)
  )
    return named(shell.expression)
  if (ts.isIdentifier(node as ts.Node)) return (node as ts.Identifier).text
  if (ts.isPropertyAccessExpression(node as ts.Node)) return (node as ts.PropertyAccessExpression).name.text
  return null
}
const OF_TS: Reading = {
  call: (node) => {
    if (!ts.isCallExpression(node as ts.Node)) return null
    const { expression, arguments: args } = node as ts.CallExpression
    return { callee: named(expression), first: args[0], args: [...args] }
  },
  literals: (node) => {
    const one = node as ts.Node
    if (ts.isStringLiteralLike(one)) return [one.text]
    if (ts.isConditionalExpression(one)) return [...OF_TS.literals(one.whenTrue), ...OF_TS.literals(one.whenFalse)]
    if (ts.isParenthesizedExpression(one)) return OF_TS.literals(one.expression)
    return []
  },
  isFunction: (node) => ts.isArrowFunction(node as ts.Node) || ts.isFunctionExpression(node as ts.Node),
  links: (outer, inner) => {
    const one = outer as ts.Node
    if (ts.isPropertyAccessExpression(one) || ts.isParenthesizedExpression(one)) return one.expression === inner
    return ts.isCallExpression(one) && (one.expression === inner || THROUGH.has(named(one.expression) ?? ''))
  },
  settles: (outer, inner) => {
    const one = outer as ts.Node
    return ts.isAwaitExpression(one) || ts.isReturnStatement(one) || (ts.isArrowFunction(one) && one.body === inner)
  },
  caughtBy: (node) => {
    const one = node as ts.Node
    const { parent } = one
    if (!ts.isPropertyAccessExpression(parent) || parent.name.text !== 'catch' || parent.expression !== one) return null
    const call = parent.parent
    if (!ts.isCallExpression(call) || call.expression !== parent) return null
    return named(call.arguments[0]) ?? ''
  },
}
interface Tree {
  type?: string
  [key: string]: unknown
}
const treeName = (node: unknown): string | null => {
  const one = node as Tree | null
  if (one?.type === 'Identifier') return one.name as string
  if (one?.type === 'MemberExpression') return treeName(one.property)
  if (['ChainExpression', 'TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression'].includes(one?.type ?? ''))
    return treeName(one?.expression)
  return null
}
const parents = new WeakMap<object, Tree>()
const OF_TREE: Reading = {
  call: (node) => {
    const one = node as Tree
    if (one.type !== 'CallExpression') return null
    const args = one.arguments as unknown[]
    return { callee: treeName(one.callee), first: args[0], args }
  },
  literals: (node) => {
    const one = node as Tree | undefined
    if (one?.type === 'Literal' && typeof one.value === 'string') return [one.value]
    if (one?.type === 'TemplateLiteral' && !(one.expressions as unknown[]).length)
      return [String((one.quasis as { value: { cooked: string } }[])[0]?.value.cooked)]
    if (one?.type === 'ConditionalExpression')
      return [...OF_TREE.literals(one.consequent), ...OF_TREE.literals(one.alternate)]
    return []
  },
  isFunction: (node) => ['ArrowFunctionExpression', 'FunctionExpression'].includes((node as Tree).type ?? ''),
  links: (outer, inner) => {
    const one = outer as Tree
    if (one.type === 'MemberExpression') return one.object === inner
    if (one.type === 'ChainExpression') return one.expression === inner
    return one.type === 'CallExpression' && (one.callee === inner || THROUGH.has(treeName(one.callee) ?? ''))
  },
  settles: (outer, inner) => {
    const one = outer as Tree
    return (
      one.type === 'AwaitExpression' ||
      one.type === 'ReturnStatement' ||
      (one.type === 'ArrowFunctionExpression' && one.body === inner)
    )
  },
  caughtBy: (node) => {
    const member = parents.get(node as object)
    if (member?.type !== 'MemberExpression' || member.object !== node || treeName(member.property) !== 'catch')
      return null
    const call = parents.get(member)
    if (call?.type !== 'CallExpression' || call.callee !== member) return null
    return treeName((call.arguments as unknown[])[0]) ?? ''
  },
}
const QUIET = 'quietly'
const THROUGH = new Set(['then', 'map', 'all', 'allSettled', 'finally'])
const COMMAND = new Set(COMMANDS)

function judge(reading: Reading, node: unknown, above: readonly unknown[]): boolean {
  const call = reading.call(node)
  if (!call?.callee) return false
  const writes =
    WRAPPERS.includes(call.callee) ||
    ((call.callee === 'invoke' || call.callee === 'crate') &&
      reading.literals(call.first).some((one) => COMMAND.has(one)))
  if (!writes || reading.caughtBy(node) === QUIET) return false
  const enclosing = (from: number) => {
    let at = from
    while (at >= 0 && !reading.isFunction(above[at])) at--
    return at
  }
  let body = enclosing(above.length - 1)
  while (body > 0 && THROUGH.has(reading.call(above[body - 1])?.callee ?? '')) {
    let top = body - 1
    while (top > 0 && reading.links(above[top - 1], above[top])) top--
    if (top === 0 || !reading.settles(above[top - 1], above[top])) break
    body = enclosing(top - 1)
  }
  return (
    body < 1 ||
    reading.call(above[body - 1])?.first !== above[body] ||
    reading.call(above[body - 1])?.callee !== 'asked'
  )
}

function ofTs(source: string): number {
  const file = ts.createSourceFile('a.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  let found = 0
  const above: ts.Node[] = []
  const visit = (node: ts.Node) => {
    if (judge(OF_TS, node, above)) found++
    above.push(node)
    ts.forEachChild(node, visit)
    above.pop()
  }
  visit(file)
  return found
}

function ofSvelte(source: string): number {
  let found = 0
  const above: Tree[] = []
  const seen = new WeakSet<object>()
  const visit = (node: Tree) => {
    if (seen.has(node)) return
    seen.add(node)
    if (node.type && judge(OF_TREE, node, above)) found++
    if (node.type) above.push(node)
    for (const [key, value] of Object.entries(node)) {
      if (key === 'parent' || value === null || typeof value !== 'object') continue
      for (const one of Array.isArray(value) ? (value as unknown[]) : [value]) {
        if (one === null || typeof one !== 'object') continue
        if (node.type) parents.set(one, node)
        visit(one as Tree)
      }
    }
    if (node.type) above.pop()
  }
  visit(parse(source, { modern: true }) as Tree)
  return found
}

export function unasked(source: string, svelte = false): number {
  return svelte ? ofSvelte(source) : ofTs(source)
}

export function count(): Record<string, number> {
  const listed = execFileSync('git', ['ls-files', '-z', '--', 'apps/desktop/src/*.ts', 'apps/desktop/src/*.svelte'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
  const out: Record<string, number> = {}
  for (const path of listed.split('\0')) {
    if (!path || AWAY.test(path)) continue
    if (!existsSync(join(ROOT, path))) continue
    const found = unasked(readFileSync(join(ROOT, path), 'utf8'), path.endsWith('.svelte'))
    if (found > 0) out[path] = found
  }
  return out
}
