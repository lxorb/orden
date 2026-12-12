import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AGENT_ALIASES } from '@orden/contracts'
import ts from 'typescript'
import { beforeAll, describe, expect, test } from 'vitest'
import { SOURCE } from './files'

const TABLES = [
  'agent-host/src/verbs.ts',
  'terminal/src/agent/verbs.ts',
  'chats-client/src/agent-verbs.ts',
  'time/src/agent.ts',
  'explorer/src/agent-verbs.ts',
].map((one) => join(SOURCE, 'lib', one))
const READERS = new Set(['need', 'maybe', 'text', 'flag', 'count', 'said', 'words', 'yes', 'side'])
const READ_TO_TURN_DOWN: Readonly<Record<string, readonly string[]>> = {
  create_note: ['tab'],
  pdf_highlights: ['comment'],
}
interface Tool {
  name: string
  inputSchema: { properties?: Record<string, unknown> }
}
const TOOLS = new Map(
  (JSON.parse(readFileSync(join(SOURCE, '../src-tauri/crates/ai/src/mcp/tools.json'), 'utf8')) as Tool[]).map((one) => [
    one.name,
    Object.keys(one.inputSchema.properties ?? {}),
  ]),
)
type Mark = 'call' | 'args' | readonly string[] | null
type Fn = ts.FunctionLikeDeclaration

function readsOf(): Map<string, Set<string>> {
  const config = ts.parseJsonConfigFileContent(
    ts.readConfigFile(join(SOURCE, '../tsconfig.json'), (path) => ts.sys.readFile(path)).config,
    ts.sys,
    join(SOURCE, '..'),
  )
  const program = ts.createProgram(TABLES, { ...config.options, noEmit: true, skipLibCheck: true, types: [] })
  const checker = program.getTypeChecker()
  const isFn = (node: ts.Node | undefined): node is Fn =>
    !!node &&
    (ts.isFunctionDeclaration(node) ||
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isMethodDeclaration(node))
  const declOf = (expression: ts.Expression): Fn | null => {
    let symbol = checker.getSymbolAtLocation(expression)
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
    const found = symbol?.valueDeclaration ?? symbol?.declarations?.[0]
    if (isFn(found)) return found
    if (found && ts.isVariableDeclaration(found) && isFn(found.initializer)) return found.initializer
    const signed = checker.getTypeAtLocation(expression).getCallSignatures()[0]?.getDeclaration()
    return isFn(signed) ? signed : null
  }
  const read = (fn: Fn, marks: readonly Mark[], names: Set<string>, seen: Set<string>): void => {
    const key = `${fn.getSourceFile().fileName}:${fn.pos}:${JSON.stringify(marks)}`
    if (seen.has(key) || fn.getSourceFile().fileName.includes('node_modules') || !fn.body) return
    seen.add(key)
    const calls = new Set<ts.Symbol>()
    const args = new Set<ts.Symbol>()
    const bound = new Map<ts.Symbol, readonly string[]>()
    const symbolOf = (node: ts.Node) => (ts.isIdentifier(node) ? checker.getSymbolAtLocation(node) : undefined)
    fn.parameters.forEach((parameter, at) => {
      const symbol = symbolOf(parameter.name)
      const mark = marks[at]
      if (!symbol || parameter.type?.kind === ts.SyntaxKind.UnknownKeyword) return
      if (mark === 'call') calls.add(symbol)
      else if (mark === 'args') args.add(symbol)
      else if (Array.isArray(mark)) bound.set(symbol, mark)
    })
    const kind = (node: ts.Expression): 'call' | 'args' | null => {
      while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) {
        node = node.expression
      }
      const symbol = symbolOf(node)
      if (symbol && calls.has(symbol)) return 'call'
      if (symbol && args.has(symbol)) return 'args'
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'args' && kind(node.expression) === 'call') {
        return 'args'
      }
      return null
    }
    const literals = (node: ts.Expression): readonly string[] | null => {
      const symbol = symbolOf(node)
      const known = symbol && bound.get(symbol)
      if (known) return known
      const type = checker.getTypeAtLocation(node)
      const all = type.isUnion() ? type.types : [type]
      return all.every((one) => one.isStringLiteral()) ? all.map((one) => one.value) : null
    }
    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && node.initializer) {
        const what = kind(node.initializer)
        const symbol = symbolOf(node.name)
        if (symbol && what === 'call') calls.add(symbol)
        if (symbol && what === 'args') args.add(symbol)
        if (what === 'args' && ts.isObjectBindingPattern(node.name)) {
          for (const one of node.name.elements)
            if (!one.dotDotDotToken) names.add((one.propertyName ?? one.name).getText())
        }
      }
      if (ts.isPropertyAccessExpression(node) && kind(node.expression) === 'args') names.add(node.name.text)
      if (ts.isElementAccessExpression(node) && kind(node.expression) === 'args') {
        for (const one of literals(node.argumentExpression) ?? []) names.add(one)
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword) {
        if (ts.isStringLiteralLike(node.left) && kind(node.right) === 'args') names.add(node.left.text)
      }
      if (ts.isCallExpression(node)) {
        const sent: Mark[] = node.arguments.map((one) => kind(one) ?? literals(one))
        const callee = node.expression
        const name = ts.isIdentifier(callee)
          ? callee.text
          : ts.isPropertyAccessExpression(callee)
            ? callee.name.text
            : ''
        const asked = sent[1]
        if (READERS.has(name) && typeof sent[0] === 'string' && Array.isArray(asked)) {
          for (const one of asked) names.add(one)
        } else if (sent.some((one) => typeof one === 'string')) {
          const found = declOf(callee)
          if (found) read(found, sent, names, seen)
        }
      }
      ts.forEachChild(node, visit)
    }
    ts.forEachChild(fn.body, visit)
  }
  const verbs = new Map<string, Set<string>>()
  const fnsOf = (value: ts.Expression): Fn[] => {
    if (isFn(value)) return [value]
    if (ts.isIdentifier(value) || ts.isPropertyAccessExpression(value)) {
      const found = declOf(value)
      return found ? [found] : []
    }
    if (ts.isCallExpression(value)) return value.arguments.flatMap(fnsOf)
    return []
  }
  const collect = (table: ts.ObjectLiteralExpression): void => {
    for (const one of table.properties) {
      if (ts.isSpreadAssignment(one)) {
        const inner = (node: ts.Node): void =>
          ts.isObjectLiteralExpression(node) ? collect(node) : ts.forEachChild(node, inner)
        inner(one.expression)
      } else if (ts.isPropertyAssignment(one) || ts.isShorthandPropertyAssignment(one)) {
        const names = new Set<string>()
        const seen = new Set<string>()
        const value = ts.isShorthandPropertyAssignment(one) ? one.name : one.initializer
        for (const fn of fnsOf(value)) read(fn, ['call'], names, seen)
        verbs.set(one.name.getText().replace(/['"]/g, ''), names)
      }
    }
  }
  for (const path of TABLES) {
    const find = (node: ts.Node): void => {
      const table = ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'verbsOf'
      const first = table ? node.arguments[0] : undefined
      if (first && ts.isObjectLiteralExpression(first)) collect(first)
      ts.forEachChild(node, find)
    }
    const file = program.getSourceFile(path)
    if (file) find(file)
  }
  return verbs
}

describe('an agent verb reads only the arguments its tool names', () => {
  let reads = new Map<string, Set<string>>()
  beforeAll(() => {
    reads = readsOf()
  }, 180_000)
  test('the scan reaches every table and the arguments read through helpers', () => {
    expect([...reads.values()].reduce((sum, one) => sum + one.size, 0)).toBeGreaterThanOrEqual(200)
    expect(reads.size).toBeGreaterThan(50)
    expect([...(reads.get('read_note') ?? [])]).toEqual(expect.arrayContaining(['path', 'tab', 'space', 'include']))
    expect([...(reads.get('add_task') ?? [])]).toEqual(expect.arrayContaining(['title', 'startTime', 'deadlineTime']))
    expect([...(reads.get('react') ?? [])]).toEqual(expect.arrayContaining(['on', 'emoji']))
  })
  test('every argument a verb reads is in its tool’s schema, or an alias in the one table', () => {
    const strays = [...reads].flatMap(([verb, names]) => {
      const named = TOOLS.get(verb)
      if (!named) return []
      const aliases = Object.keys(AGENT_ALIASES[verb] ?? {})
      const refused = READ_TO_TURN_DOWN[verb] ?? []
      return [...names]
        .filter((one) => !named.includes(one) && !aliases.includes(one) && !refused.includes(one))
        .map((one) => `${verb}: ${one}`)
    })
    expect(strays).toEqual([])
  })
  test('an alias maps to an argument of the tool, and is not one itself', () => {
    for (const [verb, aliases] of Object.entries(AGENT_ALIASES)) {
      const named = TOOLS.get(verb) ?? []
      for (const [alias, { to }] of Object.entries(aliases)) {
        expect(named, `${verb}: ${alias}`).toContain(to.split('.')[0])
        expect(named, `${verb}: ${alias}`).not.toContain(alias)
      }
    }
  })
})
