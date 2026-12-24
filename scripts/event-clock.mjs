const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
const CLOCKS = new Set(['performance.now', 'Date.now'])

export const eventClock = {
  meta: {
    type: 'problem',
    messages: {
      late: 'The clock tells when Orden got to the event, which on a busy page is long after the person acted: take {{event}}.timeStamp.',
    },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context
    const services = sourceCode.parserServices
    if (!services?.program) return {}
    const checker = services.program.getTypeChecker()
    const typeOf = (node) => checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node))
    const made = (name, node) => {
      let scope = sourceCode.getScope(node)
      while (scope && !scope.set.has(name)) scope = scope.upper
      const one = scope?.set.get(name).defs[0]?.node
      return one?.type === 'VariableDeclarator' ? one.init : one
    }
    const clock = (node) => node?.type === 'CallExpression' && CLOCKS.has(sourceCode.getText(node.callee))
    const reads = (node) =>
      clock(node) || (node.callee.type === 'Identifier' && clock(made(node.callee.name, node)?.body))
    const has = (type, name) => !!checker.getPropertyOfType(type, name)
    const acted = (type) => has(type, 'timeStamp') && !has(type, 'ports')
    const heard = (node) => node.params.find((one) => one.type === 'Identifier' && acted(typeOf(one)))
    return {
      CallExpression(node) {
        if (!reads(node)) return
        let around = node.parent
        while (around && !FUNCTIONS.has(around.type)) around = around.parent
        const event = around && heard(around)
        if (event) context.report({ node, messageId: 'late', data: { event: event.name } })
      },
    }
  },
}
