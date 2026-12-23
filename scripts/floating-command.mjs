import ts from 'typescript'

const CHAINED = new Set(['catch', 'then', 'finally'])
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
const DROPS = new Set(['forEach', 'map', 'flatMap'])

const unwrapped = (node) =>
  node.type === 'ChainExpression' || node.type === 'TSNonNullExpression' || node.type === 'TSAsExpression'
    ? unwrapped(node.expression)
    : node
const method = (node) => (node.type === 'MemberExpression' && !node.computed ? node.property.name : null)
function dropped(node) {
  const one = unwrapped(node)
  if (one.type === 'LogicalExpression') return [...dropped(one.left), ...dropped(one.right)]
  if (one.type === 'ConditionalExpression') return [...dropped(one.consequent), ...dropped(one.alternate)]
  if (one.type === 'SequenceExpression') return one.expressions.flatMap(dropped)
  if (one.type === 'ImportExpression') return [one]
  if (one.type !== 'CallExpression') return []
  const callee = unwrapped(one.callee)
  if (CHAINED.has(method(callee))) return dropped(callee.object)
  if (!DROPS.has(method(callee))) return [one]
  return [one, ...one.arguments.filter((each) => FUNCTIONS.has(each.type))]
}

export const floatingCommand = {
  meta: {
    type: 'problem',
    messages: {
      floating:
        '{{what}} is started and not waited for, in a function its caller waits on: await it or return it, so the caller goes on once it is done; what is meant not to be waited for says so with unawaited() from @orden/contracts.',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices
    if (!services?.program) return {}
    const checker = services.program.getTypeChecker()
    const tsOf = (node) => services.esTreeNodeToTSNodeMap.get(node)
    const partsOf = (type) => (type.isUnion() ? type.types : [type])
    const promised = (type) =>
      partsOf(type).some(
        (one) =>
          (one.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0 &&
          !!checker.getPropertyOfType(checker.getApparentType(one), 'then'),
      )
    const thenable = (type) =>
      promised(type) ||
      partsOf(type).some((one) => checker.isArrayType(one) && checker.getTypeArguments(one).some(promised))
    const promises = (signature) => !!signature && thenable(checker.getReturnTypeOfSignature(signature))
    const answers = (node) => promises(checker.getSignatureFromDeclaration(tsOf(node)))
    const asks = (signature) => promises(signature) && !signature.declaration?.getSourceFile().isDeclarationFile
    const askedToAnswer = (node) => {
      const own = tsOf(node)
      const type = ts.isExpression(own) ? checker.getContextualType(own) : undefined
      return !!type && partsOf(type).some((one) => one.getCallSignatures().some(asks))
    }
    const floats = (node) =>
      FUNCTIONS.has(node.type) ? answers(node) : thenable(checker.getTypeAtLocation(tsOf(node)))
    const awaited = (node) => {
      let around = node.parent
      while (around && !FUNCTIONS.has(around.type)) around = around.parent
      return !!around && (around.async || answers(around) || askedToAnswer(around))
    }
    const report = (node, expression) => {
      const what = awaited(node) && dropped(expression).find(floats)
      if (!what) return
      const text = context.sourceCode.getText(what.type === 'CallExpression' ? what.callee : what)
      context.report({ node, messageId: 'floating', data: { what: text.split('\n')[0].slice(0, 60) } })
    }
    return {
      "UnaryExpression[operator='void']"(node) {
        report(node, node.argument)
      },
      ExpressionStatement(node) {
        report(node, node.expression)
      },
    }
  },
}
