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
  if (up.type === 'CallExpression') return up.arguments[0] === node && dropped(up)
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
function fetches(checker, at, deep) {
  if (!at) return false
  if (ts.isParenthesizedExpression(at)) return fetches(checker, at.expression, deep)
  if (ts.isConditionalExpression(at)) return [at.whenTrue, at.whenFalse].some((one) => fetches(checker, one, deep))
  if (ts.isBinaryExpression(at)) return [at.left, at.right].some((one) => fetches(checker, one, deep))
  if (ts.isArrayLiteralExpression(at)) return at.elements.some((one) => fetches(checker, one, deep))
  if (!ts.isCallExpression(at)) return false
  if (at.expression.kind === ts.SyntaxKind.ImportKeyword) return mayMiss(at)
  if (!ts.isPropertyAccessExpression(at.expression)) return loads(checker, at.expression, deep - 1)
  const method = at.expression.name.text
  if (method === 'catch' || (method === 'then' && at.arguments.length > 1)) return false
  if (method === 'all' && at.expression.expression.getText() === 'Promise')
    return fetches(checker, at.arguments[0], deep)
  return fetches(checker, at.expression.expression, deep) || loads(checker, at.expression.name, deep - 1)
}
function waits(checker, node, deep) {
  if (ts.isFunctionLike(node) || (ts.isTryStatement(node) && node.catchClause)) return false
  if ((ts.isAwaitExpression(node) || ts.isReturnStatement(node)) && fetches(checker, node.expression, deep)) return true
  return !!ts.forEachChild(node, (one) => waits(checker, one, deep))
}
const DEEP = 2
function loads(checker, one, deep = DEEP) {
  if (!one || deep < 0) return false
  if (ts.isIdentifier(one)) return loads(checker, madeBy(checker, one), deep)
  if (ts.isCallExpression(one))
    return ['door', 'onceLoaded'].includes(one.expression.getText()) && loads(checker, one.arguments[0], deep)
  if (!ts.isFunctionLike(one) || !one.body) return false
  return ts.isBlock(one.body) ? waits(checker, one.body, deep) : fetches(checker, one.body, deep)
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
