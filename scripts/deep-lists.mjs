import ts from 'typescript'

const OBJECT = ts.TypeFlags.Object | ts.TypeFlags.Intersection
const EMPTY = ts.TypeFlags.Null | ts.TypeFlags.Undefined

const parts = (type) => (type.isUnion() ? type.types.flatMap(parts) : [type])
const ours = (one) =>
  ts.isMappedTypeNode(one) || (!ts.isClassLike(one) && !one.getSourceFile().fileName.includes('/node_modules/'))

export const deepLists = {
  meta: {
    type: 'problem',
    messages: {
      deep: 'Deep $state hands out a wrapped copy of each object put into {{type}}, so it never equals the one put in (===, includes, a Map key): keep it in $state.raw and replace it as a whole.',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices
    if (!services?.program) return {}
    const checker = services.program.getTypeChecker()
    const tsOf = (node) => services.esTreeNodeToTSNodeMap.get(node)
    const list = (type) => checker.isArrayType(type) || checker.isTupleType(type)
    const wrapped = (type) =>
      list(type) ||
      ((type.flags & OBJECT) !== 0 && !type.getCallSignatures().length && (type.symbol?.declarations ?? []).every(ours))
    const entries = (type) =>
      list(type) ? checker.getTypeArguments(type) : checker.getIndexInfosOfType(type).map((one) => one.type)
    return {
      "CallExpression[callee.name='$state']"(node) {
        const given = node.typeArguments?.params[0]
        const type = given ? checker.getTypeFromTypeNode(tsOf(given)) : checker.getTypeAtLocation(tsOf(node))
        const held = parts(type)
        const objects = held.filter(wrapped)
        const putIn = held.some((one) => one.flags & EMPTY) ? objects.filter((one) => !entries(one).length) : []
        if (putIn.length || objects.flatMap(entries).flatMap(parts).some(wrapped))
          context.report({ node, messageId: 'deep', data: { type: checker.typeToString(type) } })
      },
    }
  },
}
