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
function loads(body) {
  let at = body
  if (at && ts.isBlock(at))
    at = at.statements.length === 1 && ts.isReturnStatement(at.statements[0]) ? at.statements[0].expression : null
  while (at && ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression)) at = at.expression.expression
  return !!at && ts.isCallExpression(at) && at.expression.kind === ts.SyntaxKind.ImportKeyword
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
        const called = checker?.getResolvedSignature(services.esTreeNodeToTSNodeMap.get(node))?.declaration
        if (called && loads(called.body)) report(node)
      },
    }
  },
}
