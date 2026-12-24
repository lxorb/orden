import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const FUNCTION = /^(Arrow)?Function/
const PASSES = new Set([
  'ArrayExpression',
  'ChainExpression',
  'ConditionalExpression',
  'LogicalExpression',
  'TSAsExpression',
  'TSNonNullExpression',
])
const method = (node) => (node.type === 'MemberExpression' && !node.computed ? node.property.name : null)
const hears = (call) => method(call.callee) === 'catch' || (method(call.callee) === 'then' && call.arguments.length > 1)

function heldBy(node) {
  for (let at = node; ; at = at.parent) {
    if (!at.parent || FUNCTION.test(at.type)) return at
    if (at.parent.type === 'TryStatement' && at.parent.block === at && at.parent.handler) return null
  }
}
function dropped(node) {
  const up = node.parent
  if (up.type === 'ExpressionStatement') return true
  if (up.type === 'UnaryExpression') return up.operator === 'void'
  if (PASSES.has(up.type)) return dropped(up)
  if (up.type === 'MemberExpression') {
    const call = up.parent
    return up.object === node && call.type === 'CallExpression' && !hears(call) && dropped(call)
  }
  if (up.type === 'CallExpression') return up.callee.name === 'unawaited' || dropped(up)
  const answers = up.type === 'ReturnStatement' || (FUNCTION.test(up.type) && up.body === node)
  if (!answers && up.type !== 'AwaitExpression') return false
  const own = answers ? (up.type === 'ReturnStatement' ? heldBy(up) : up) : heldBy(up)
  const call = own?.parent
  if (call?.type !== 'CallExpression') return false
  if (call.callee === own) return dropped(call)
  return ['then', 'finally'].includes(method(call.callee)) && !hears(call) && dropped(call)
}
const LIB = new URL('../apps/desktop/src/lib/', import.meta.url)
const FETCHED_AT_START = [
  ...readFileSync(new URL('note-parts.ts', LIB), 'utf8').matchAll(/'\.\/([\w-]+)\/src\/api'/g),
].map(([, module]) => fileURLToPath(new URL(`${module}/`, LIB)))
const mayMiss = (node) =>
  !node.arguments[0]?.getText().startsWith("'@tauri-apps/") &&
  !FETCHED_AT_START.some((module) => resolve(node.getSourceFile().fileName).startsWith(module))
function madeBy(checker, name) {
  let symbol = checker.getSymbolAtLocation(name)
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  const made = symbol?.valueDeclaration
  return made && ts.isVariableDeclaration(made) ? made.initializer : made
}
function fetches(checker, at) {
  if (!at || !ts.isCallExpression(at)) return false
  if (at.expression.kind === ts.SyntaxKind.ImportKeyword) return mayMiss(at)
  if (!ts.isPropertyAccessExpression(at.expression)) return isDoor(checker, at.expression)
  const method = at.expression.name.text
  if (method === 'catch' || (method === 'then' && at.arguments.length > 1)) return false
  return fetches(checker, at.expression.expression) || isDoor(checker, at.expression.name)
}
function isDoor(checker, one) {
  if (!one) return false
  if (ts.isIdentifier(one)) return isDoor(checker, madeBy(checker, one))
  if (ts.isCallExpression(one)) return one.expression.getText() === 'door' && isDoor(checker, one.arguments[0])
  return ts.isArrowFunction(one) && fetches(checker, one.body)
}
function waits(checker, node) {
  if (ts.isFunctionLike(node) || (ts.isTryStatement(node) && node.catchClause)) return false
  if ((ts.isAwaitExpression(node) || ts.isReturnStatement(node)) && fetches(checker, node.expression)) return true
  return !!ts.forEachChild(node, (one) => waits(checker, one))
}
function loads(checker, name) {
  if (isDoor(checker, name)) return true
  const made = madeBy(checker, name)
  return !!made && ts.isFunctionLike(made) && !!made.body && waits(checker, made.body)
}

export const droppedLoads = {
  meta: {
    type: 'problem',
    messages: {
      dropped:
        'Nobody hears when this part does not arrive, and what it was fetched for is lost: fetch it through untilLoaded() of @orden/contracts, or through pressLoaded() when a person pressed for it.',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices
    const checker = services?.program?.getTypeChecker()
    const report = (node) => {
      if (dropped(node)) context.report({ node, messageId: 'dropped' })
    }
    return {
      ImportExpression: report,
      CallExpression(node) {
        if (!checker) return
        const { expression, arguments: given } = services.esTreeNodeToTSNodeMap.get(node)
        const name = ts.isPropertyAccessExpression(expression) ? expression.name : expression
        const next = ['then', 'finally'].includes(method(node.callee)) && !hears(node) ? given[0] : undefined
        if ([name, next].some((one) => one && ts.isIdentifier(one) && loads(checker, one))) report(node)
      },
    }
  },
}
