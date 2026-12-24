import { BasesError } from '../errors'

type Literal = null | boolean | number | string
export type BinaryOp = '+' | '-' | '*' | '/' | '%' | '==' | '!=' | '<' | '>' | '<=' | '>=' | '&&' | '||'
type UnaryOp = '!' | '-' | '+'
export type Node =
  | { type: 'literal'; value: Literal; at: number; end: number }
  | { type: 'regex'; pattern: string; flags: string }
  | { type: 'list'; items: Node[] }
  | { type: 'object'; entries: [string, Node][] }
  | { type: 'name'; name: string; at: number }
  | { type: 'member'; object: Node; name: string; at: number }
  | { type: 'index'; object: Node; index: Node }
  | { type: 'call'; callee: Node; args: Node[]; at: number }
  | { type: 'unary'; op: UnaryOp; argument: Node }
  | { type: 'binary'; op: BinaryOp; left: Node; right: Node }
interface Token {
  kind: 'number' | 'string' | 'regex' | 'name' | 'punct' | 'end'
  text: string
  value: string
  at: number
}
const TOKEN =
  /(?<number>\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|"(?<double>[^"\\]*(?:\\.[^"\\]*)*)"|'(?<single>[^'\\]*(?:\\.[^'\\]*)*)'|(?<name>[\p{L}_$][\p{L}\p{N}_$]*)|(?<punct>&&|\|\||[=!<>]=|[-!<>+*/%()[\]{},.:])/suy
const REGEX = /\/((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])*)\/([dgimsuvy]*)/sy
const SPACE = /\s*/y
const ESCAPES = new Map([
  ['n', '\n'],
  ['t', '\t'],
  ['r', '\r'],
  ['b', '\b'],
  ['f', '\f'],
  ['v', '\v'],
  ['0', '\0'],
])
const unescaped = (body: string): string =>
  body.replace(/\\(?:u([0-9a-fA-F]{4})|(.))/gs, (_, code: string | undefined, char: string) =>
    code ? String.fromCharCode(parseInt(code, 16)) : (ESCAPES.get(char) ?? char),
  )
function tokens(source: string): Token[] {
  const out: Token[] = []
  let at = 0
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at
    const found = pattern.exec(source)
    if (found) at = pattern.lastIndex
    return found
  }
  for (;;) {
    take(SPACE)
    const from = at
    const char = source.charAt(at)
    if (!char) return [...out, { kind: 'end', text: '', value: '', at }]
    const before = out.at(-1)
    if (char === '/' && (!before || (before.kind === 'punct' && !/[)\]}]/.test(before.text)))) {
      const found = take(REGEX)
      if (!found) throw new BasesError('A pattern is not closed', at)
      out.push({ kind: 'regex', text: found[1] ?? '', value: found[2] ?? '', at: from })
      continue
    }
    const found = take(TOKEN)
    if (!found) throw new BasesError(/["']/.test(char) ? 'A string is not closed' : `Unexpected "${char}"`, at)
    const { number, name, double, single } = found.groups ?? {}
    const body = double ?? single
    const kind = number ? 'number' : name ? 'name' : body === undefined ? 'punct' : 'string'
    out.push({ kind, text: found[0], value: body === undefined ? found[0] : unescaped(body), at: from })
  }
}
const LEVELS: BinaryOp[][] = [['||'], ['&&'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']]
const CONSTANTS = new Map<string, Literal>([
  ['true', true],
  ['false', false],
  ['null', null],
])
export function parseExpression(source: string): Node {
  const list = tokens(source)
  const end: Token = { kind: 'end', text: '', value: '', at: source.length }
  let at = 0
  const peek = () => list[at] ?? end
  const next = () => list[at++] ?? end
  const is = (text: string) => peek().kind === 'punct' && peek().text === text
  const passed = (text: string) => is(text) && Boolean(next())
  const oneOf = <T extends string>(texts: readonly T[]): T | undefined => {
    const found = texts.find(is)
    if (found) next()
    return found
  }
  const expect = (text: string) => {
    if (passed(text)) return
    const { kind, at } = peek()
    throw new BasesError(kind === 'end' ? `Expected "${text}" at the end` : `Expected "${text}"`, at)
  }
  const until = <T>(close: string, one: () => T): T[] => {
    const out: T[] = []
    while (!is(close)) {
      out.push(one())
      if (!passed(',')) break
    }
    expect(close)
    return out
  }
  const whole = () => binary(0)
  const binary = (level: number): Node => {
    const ops = LEVELS[level]
    if (!ops) return unary()
    let left = binary(level + 1)
    for (let op = oneOf(ops); op; op = oneOf(ops)) left = { type: 'binary', op, left, right: binary(level + 1) }
    return left
  }
  const unary = (): Node => {
    const { at } = peek()
    const op = oneOf<UnaryOp>(['!', '-', '+'])
    if (!op) return postfix(primary())
    const signs = op === '-' && peek().kind === 'number'
    const argument = unary()
    if (signs && argument.type === 'literal' && typeof argument.value === 'number')
      return { ...argument, value: -argument.value, at }
    return { type: 'unary', op, argument }
  }
  const postfix = (start: Node): Node => {
    let node = start
    for (;;) {
      const { at } = peek()
      if (passed('.')) {
        const { kind, text: name, at } = next()
        if (kind !== 'name') throw new BasesError('Expected a name after "."', at)
        node = { type: 'member', object: node, name, at }
      } else if (passed('[')) {
        node = { type: 'index', object: node, index: whole() }
        expect(']')
      } else if (passed('(')) {
        node = { type: 'call', callee: node, args: until(')', whole), at }
      } else return node
    }
  }
  const entry = (): [string, Node] => {
    const { kind, value: key, at } = next()
    if (kind !== 'string' && kind !== 'name') throw new BasesError('Expected a key', at)
    expect(':')
    return [key, whole()]
  }
  const primary = (): Node => {
    if (passed('[')) return { type: 'list', items: until(']', whole) }
    if (passed('{')) return { type: 'object', entries: until('}', entry) }
    if (passed('(')) {
      const inner = whole()
      expect(')')
      return inner
    }
    const { kind, text, value, at } = next()
    const literal = (value: Literal): Node => ({ type: 'literal', value, at, end: at + text.length })
    if (kind === 'number') return literal(Number(value))
    if (kind === 'string') return literal(value)
    if (kind === 'regex') return { type: 'regex', pattern: text, flags: value }
    if (kind === 'end') throw new BasesError('The expression ends too soon', at)
    if (kind === 'punct') throw new BasesError(`Unexpected "${text}"`, at)
    const constant = CONSTANTS.get(text)
    return constant === undefined ? { type: 'name', name: text, at } : literal(constant)
  }
  if (peek().kind === 'end') throw new BasesError('The expression is empty', 0)
  const tree = whole()
  if (peek().kind !== 'end') throw new BasesError(`Unexpected "${peek().text}"`, peek().at)
  return tree
}
