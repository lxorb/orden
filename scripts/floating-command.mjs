import ts from 'typescript'

const SENDS = new Set(['invoke', 'invokeArriving'])
const sending = new WeakMap()
const CHAINED = new Set(['catch', 'then', 'finally'])
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

const named = (callee) => {
  if (callee.type === 'ChainExpression') return named(callee.expression)
  if (callee.type === 'Identifier') return callee.name
  if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier')
    return callee.property.name
  return null
}
const unwrapped = (node) =>
  node.type === 'ChainExpression' || node.type === 'TSNonNullExpression' || node.type === 'TSAsExpression'
    ? unwrapped(node.expression)
    : node
function sentBy(node) {
  const call = unwrapped(node)
  if (call.type !== 'CallExpression') return null
  const callee = unwrapped(call.callee)
  if (callee.type === 'MemberExpression' && CHAINED.has(named(callee))) return sentBy(callee.object)
  return call
}
const bodyOf = (declaration) => {
  if (ts.isVariableDeclaration(declaration)) return declaration.initializer
  return ts.isFunctionLike(declaration) ? declaration : undefined
}

export const floatingCommand = {
  meta: {
    type: 'problem',
    messages: {
      floating:
        '{{what}} is sent and not waited for, in a function its caller waits on: await it or return it, so the caller goes on once it is out; a send that is meant not to be waited for says so with unawaited() from @orden/contracts.',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices
    if (!services?.program) return {}
    const checker = services.program.getTypeChecker()
    const tsOf = (node) => services.esTreeNodeToTSNodeMap.get(node)
    const thenable = (type) =>
      (type.isUnion() ? type.types : [type]).some(
        (one) =>
          (one.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0 &&
          !!checker.getPropertyOfType(checker.getApparentType(one), 'then'),
      )
    const declared = (node) => {
      let symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(node) ? node.name : node)
      if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
      return symbol?.declarations ?? []
    }
    const sends = (declaration) => {
      const file = declaration.getSourceFile()
      if (file.isDeclarationFile || services.program.isSourceFileFromExternalLibrary(file)) return false
      if (sending.has(declaration)) return sending.get(declaration)
      sending.set(declaration, false)
      let found = false
      const look = (node) => {
        if (found) return
        if (ts.isIdentifier(node) && SENDS.has(node.text)) found = true
        else if (ts.isCallExpression(node) && declared(node.expression).some(sends)) found = true
        else ts.forEachChild(node, look)
      }
      const body = bodyOf(declaration)
      if (body) look(body)
      sending.set(declaration, found)
      return found
    }
    const command = (call) => {
      const name = named(call.callee)
      if (!name || !thenable(checker.getTypeAtLocation(tsOf(call)))) return null
      if (SENDS.has(name)) {
        const [first] = call.arguments
        return first?.type === 'Literal' && typeof first.value === 'string' ? `'${first.value}'` : `${name}()`
      }
      const callee = tsOf(unwrapped(call.callee))
      return callee && declared(callee).some(sends) ? `${name}()` : null
    }
    const awaited = (node) => {
      let around = node.parent
      while (around && !FUNCTIONS.has(around.type)) around = around.parent
      if (!around) return false
      if (around.async) return true
      const signature = checker.getSignatureFromDeclaration(tsOf(around))
      return !!signature && thenable(checker.getReturnTypeOfSignature(signature))
    }
    const dropped = (node, expression) => {
      const call = sentBy(expression)
      if (!call) return
      const what = command(call)
      if (what && awaited(node)) context.report({ node, messageId: 'floating', data: { what } })
    }
    return {
      "UnaryExpression[operator='void']"(node) {
        dropped(node, node.argument)
      },
      ExpressionStatement(node) {
        if (node.expression.type === 'UnaryExpression' && node.expression.operator === 'void') return
        dropped(node, node.expression)
      },
    }
  },
}
