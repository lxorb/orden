import { BasesError } from '../errors'
import { held } from '../plain'
import type { Context, Row } from '../types'
import { globalNamed } from './globals'
import { indexed, member } from './members'
import { type Args, callMethod } from './methods'
import { type BinaryOp, type Node, parseExpression } from './parse'
import { evaluation, spend } from './pattern'
import {
  add,
  arithmetic,
  compare,
  equal,
  fieldOf,
  Ref,
  type Scope,
  settled,
  signed,
  subtract,
  truthy,
  type Val,
  weigh,
} from './runtime'

export type Expression = (scope: Scope) => Val
const NAMES: Record<string, Expression> = {
  file: ({ row }) => row && new Ref('file', row),
  note: ({ row }) => row && new Ref('note', row),
  task: ({ row }) => (row?.task ? new Ref('task', row) : null),
  this: ({ context }) => (context.this ? new Ref('this', context.this) : null),
  formula: () => null,
}
const ordered =
  (holds: (by: number) => boolean) =>
  (a: Val, b: Val, { context }: Scope): Val =>
    holds(compare(a, b, context.zone) ?? NaN)
const BINARY: Record<Exclude<BinaryOp, '&&' | '||'>, (a: Val, b: Val, scope: Scope) => Val> = {
  '==': equal,
  '!=': (a, b, scope) => !equal(a, b, scope),
  '<': ordered((by) => by < 0),
  '>': ordered((by) => by > 0),
  '<=': ordered((by) => by <= 0),
  '>=': ordered((by) => by >= 0),
  '+': add,
  '-': (a, b, { context }) => subtract(a, b, context.zone),
  '*': (a, b) => arithmetic('*', a, b),
  '/': (a, b) => arithmetic('/', a, b),
  '%': (a, b) => arithmetic('%', a, b),
}
const thunks = (args: readonly Expression[], scope: Scope): Args =>
  args.map((arg) => (locals) => arg(locals ? { ...scope, locals: { ...scope.locals, ...locals } } : scope))
const NODES_A_STEP = 32
function sizeOf(part: unknown): number {
  if (typeof part !== 'object' || part === null) return 0
  return Object.values(part).reduce<number>((sum, one) => sum + sizeOf(one), 1)
}
function compileCall({ callee, args: written, at }: Extract<Node, { type: 'call' }>): Expression {
  const args = written.map(compileNode)
  if (callee.type === 'name') {
    const call = globalNamed(callee.name)
    if (!call) throw new BasesError(`There is no function ${callee.name}()`, callee.at)
    return (scope) => call(thunks(args, scope), scope)
  }
  if (callee.type !== 'member') throw new BasesError('Only a function or a method can be called', at)
  const receiver = compileNode(callee.object)
  const each = Math.floor(sizeOf(written) / NODES_A_STEP)
  return (scope) => {
    const on = receiver(scope)
    if (Array.isArray(on)) spend(on.length * each)
    return callMethod(on, callee.name, thunks(args, scope), scope)
  }
}
function compileMember(object: Node, name: string): Expression {
  if (object.type === 'name' && object.name === 'formula') return ({ row, formula }) => row && formula(name, row)
  const on = compileNode(object)
  return (scope) => member(on(scope), name, scope)
}
function compileNode(node: Node): Expression {
  switch (node.type) {
    case 'literal':
      return () => node.value
    case 'regex': {
      let pattern: RegExp
      try {
        pattern = new RegExp(node.pattern, node.flags)
      } catch {
        throw new BasesError(`/${node.pattern}/ is not a pattern`)
      }
      return () => pattern
    }
    case 'list': {
      const items = node.items.map(compileNode)
      return (scope) => {
        spend(items.length)
        return items.map((item) => item(scope))
      }
    }
    case 'object': {
      const entries = node.entries.map(([key, value]) => [key, compileNode(value)] as const)
      return (scope) => Object.fromEntries(entries.map(([key, value]) => [key, settled(value(scope))]))
    }
    case 'name': {
      const { name } = node
      return (
        held(NAMES, name) ??
        (({ row, locals }) =>
          (locals && Object.hasOwn(locals, name) ? locals[name] : row && fieldOf(row.note, name)) ?? null)
      )
    }
    case 'member':
      return compileMember(node.object, node.name)
    case 'index': {
      if (node.index.type === 'literal' && typeof node.index.value === 'string')
        return compileMember(node.object, node.index.value)
      const [object, index] = [compileNode(node.object), compileNode(node.index)]
      return (scope) => indexed(object(scope), index(scope), scope)
    }
    case 'call':
      return compileCall(node)
    case 'unary': {
      const argument = compileNode(node.argument)
      if (node.op === '!') return (scope) => !truthy(argument(scope))
      const sign = node.op === '-' ? -1 : 1
      return (scope) => signed(argument(scope), sign)
    }
    case 'binary': {
      const { op } = node
      const [left, right] = [compileNode(node.left), compileNode(node.right)]
      if (op === '&&' || op === '||')
        return (scope) => {
          const value = left(scope)
          return truthy(value) === (op === '&&') ? right(scope) : value
        }
      const work = BINARY[op]
      return (scope) => work(left(scope), right(scope), scope)
    }
  }
}
const MOST_KEPT = 4000
const kept = new Map<string, Expression>()
export function compile(source: string): Expression {
  const known = kept.get(source)
  if (known) return known
  const run = compileNode(parseExpression(source))
  const compiled: Expression = (scope) => evaluation(run, scope, weigh)
  if (kept.size >= MOST_KEPT) kept.clear()
  kept.set(source, compiled)
  return compiled
}
export function scopeFor(row: Row | null, context: Context, formulas: Record<string, string> = {}): Scope {
  const known = new WeakMap<Row, Map<string, Val>>()
  const running = new Set<string>()
  const scope: Scope = {
    row,
    context,
    locals: null,
    formula: (name, at) => {
      const made = known.get(at) ?? new Map<string, Val>()
      known.set(at, made)
      const value = made.get(name)
      const source = held(formulas, name)
      if (value !== undefined || source === undefined) return value ?? null
      if (running.has(name)) throw new BasesError(`formula.${name} refers to itself`)
      running.add(name)
      try {
        const now = compile(source)({ ...scope, row: at, locals: null })
        made.set(name, now)
        return now
      } finally {
        running.delete(name)
      }
    },
  }
  return scope
}
