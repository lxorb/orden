import ts from 'typescript'

const SENDER = /[\\/]lib[\\/]platform[\\/]src[\\/](?:tauri|writes)\.ts$/
const SENDS = new Set(['invoke', 'invokeArriving'])
const CHAINED = new Set(['catch', 'then', 'finally'])
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
const settled = new WeakMap()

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
function dropped(node) {
  const one = unwrapped(node)
  if (one.type === 'LogicalExpression') return [...dropped(one.left), ...dropped(one.right)]
  if (one.type === 'ConditionalExpression') return [...dropped(one.consequent), ...dropped(one.alternate)]
  if (one.type === 'SequenceExpression') return one.expressions.flatMap(dropped)
  if (one.type !== 'CallExpression') return []
  const callee = unwrapped(one.callee)
  if (callee.type === 'MemberExpression' && CHAINED.has(named(callee))) return dropped(callee.object)
  return [one]
}
const isSender = (declaration) =>
  (ts.isFunctionDeclaration(declaration) || ts.isVariableDeclaration(declaration)) &&
  SENDS.has(declaration.name?.text) &&
  SENDER.test(declaration.getSourceFile().fileName)
const rootOf = (declaration) => {
  if (ts.isFunctionLike(declaration)) return declaration
  if (ts.isVariableDeclaration(declaration) || ts.isPropertyAssignment(declaration)) return declaration.initializer
  if (ts.isPropertyDeclaration(declaration)) return declaration.initializer
  return undefined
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
    const { program } = services
    const checker = program.getTypeChecker()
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
    const outside = (declaration) => {
      const file = declaration.getSourceFile()
      return file.isDeclarationFile || program.isSourceFileFromExternalLibrary(file)
    }
    const runsInto = (inner) => {
      const call = inner.parent
      if (!ts.isCallOrNewExpression(call) || !call.arguments?.includes(inner)) return false
      const type = checker.getTypeAtLocation(call)
      return thenable(type) && !checker.getAwaitedType(type)?.getCallSignatures().length
    }
    const sends = (top) => {
      const known = settled.get(top)
      if (known !== undefined) return known
      const walked = new Map()
      const visit = (declaration) => {
        if (isSender(declaration)) return true
        if (outside(declaration)) return false
        const known = settled.get(declaration)
        if (known !== undefined) return known
        if (walked.has(declaration)) return walked.get(declaration)
        walked.set(declaration, false)
        const found = reaches(declaration, visit)
        walked.set(declaration, found)
        if (found) settled.set(declaration, true)
        return found
      }
      const found = visit(top)
      if (!found) for (const one of walked.keys()) settled.set(one, false)
      return found
    }
    const reaches = (declaration, visit) => {
      const root = rootOf(declaration)
      if (!root) return false
      if (ts.isIdentifier(root) || ts.isPropertyAccessExpression(root)) return declared(root).some(visit)
      let found = false
      const look = (node) => {
        if (found || ts.isTypeNode(node)) return
        if (node !== root && ts.isFunctionLike(node) && !runsInto(node)) return
        if (ts.isIdentifier(node) && SENDS.has(node.text) && declared(node).some(isSender)) found = true
        else if (ts.isCallExpression(node) && declared(node.expression).some(visit)) found = true
        else ts.forEachChild(node, look)
      }
      look(root)
      return found
    }
    const command = (call) => {
      if (!thenable(checker.getTypeAtLocation(tsOf(call)))) return null
      const callee = tsOf(unwrapped(call.callee))
      const name = named(call.callee)
      if (!callee || !name) return null
      const all = declared(callee)
      if (all.some(isSender)) {
        const [first] = call.arguments
        return first?.type === 'Literal' && typeof first.value === 'string' ? `'${first.value}'` : `${name}()`
      }
      return all.some(sends) ? `${name}()` : null
    }
    const awaited = (node) => {
      let around = node.parent
      while (around && !FUNCTIONS.has(around.type)) around = around.parent
      if (!around) return false
      if (around.async) return true
      const signature = checker.getSignatureFromDeclaration(tsOf(around))
      return !!signature && thenable(checker.getReturnTypeOfSignature(signature))
    }
    const report = (node, expression) => {
      const what = dropped(expression).map(command).find(Boolean)
      if (what && awaited(node)) context.report({ node, messageId: 'floating', data: { what } })
    }
    return {
      "UnaryExpression[operator='void']"(node) {
        report(node, node.argument)
      },
      ExpressionStatement(node) {
        if (node.expression.type === 'UnaryExpression' && node.expression.operator === 'void') return
        report(node, node.expression)
      },
    }
  },
}
