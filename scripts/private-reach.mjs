import ts from 'typescript'

const HIDDEN = ts.ModifierFlags.Private | ts.ModifierFlags.Protected
const LOOSE = ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never
const CASTS = new Set(['TSAsExpression', 'TSTypeAssertion', 'TSNonNullExpression', 'TSSatisfiesExpression'])
const SPIES = /^(?:vi|jest)\.spyOn$|^spyOn$/
const KEYED =
  /^(?:Reflect\.(?:get|set|has|defineProperty|deleteProperty|getOwnPropertyDescriptor)|Object\.(?:defineProperty|getOwnPropertyDescriptor))$/

const nameOf = (symbol) => {
  const name = symbol.valueDeclaration?.name
  return name && ts.isPrivateIdentifier(name) ? name.text : symbol.getName()
}
const ownerOf = (symbol) => {
  let at = symbol.valueDeclaration?.parent
  while (at && !ts.isClassLike(at) && !ts.isInterfaceDeclaration(at) && !ts.isSourceFile(at)) at = at.parent
  return at?.name?.text ?? 'its module'
}
const strip = (node) => (CASTS.has(node.type) ? strip(node.expression) : node)
const said = (node, code) =>
  node.type === 'MemberExpression' ? `${said(node.object, code)}.${said(node.property, code)}` : code.getText(node)

export const privateReach = {
  meta: {
    type: 'problem',
    messages: {
      reach:
        'A test reaches {{name}}, which {{owner}} keeps to itself: test what the module offers, or name what the test needs in its api.',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices
    if (!services?.program) return {}
    const checker = services.program.getTypeChecker()
    const file = services.program.getSourceFile(context.physicalFilename)
    const tsOf = (node) => services.esTreeNodeToTSNodeMap.get(node)
    const typeOf = (node) => checker.getTypeAtLocation(tsOf(node))
    const hidden = (symbol, how = HIDDEN) =>
      (symbol.declarations ?? []).some(
        (one) =>
          one.getSourceFile() !== file &&
          ((ts.getCombinedModifierFlags(one) & how) !== 0 || (one.name && ts.isPrivateIdentifier(one.name))),
      )
    const told = new WeakSet()
    const owned = new Map()
    const privates = (type) => {
      if (owned.has(type)) return owned.get(type)
      const out = new Map()
      owned.set(type, out)
      for (const one of type.isUnionOrIntersection() ? type.types : [type]) {
        if (one.flags & LOOSE) continue
        for (const symbol of checker.getPropertiesOfType(checker.getApparentType(one)))
          if (hidden(symbol)) out.set(nameOf(symbol), ownerOf(symbol))
      }
      return out
    }
    const givenTo = ({ defs, references }) => {
      const given = references
        .filter((one) => one.writeExpr && one.writeExpr.parent === one.identifier.parent)
        .map((one) => one.writeExpr)
      for (const { type, name, node } of defs) {
        if (type !== 'Parameter' || !(node.id || node.parent.init === node)) continue
        const at = node.params.findIndex((one) => one === name || one.left === name)
        const [called] = context.sourceCode.getDeclaredVariables(node.id ? node : node.parent)
        for (const { identifier } of called.references)
          if (identifier.parent.callee === identifier) given.push(identifier.parent.arguments[at])
      }
      return given.filter(Boolean)
    }
    const held = (node, seen = new Set()) => {
      const own = privates(typeOf(node))
      if (own.size > 0 || node.type !== 'Identifier') return own
      const variable = context.sourceCode.getScope(node).references.find((one) => one.identifier === node)?.resolved
      if (!variable || seen.has(variable)) return own
      seen.add(variable)
      return new Map(givenTo(variable).flatMap((one) => [...held(strip(one), seen)]))
    }
    const keys = (node) => {
      const type = typeOf(node)
      return (type.isUnion() ? type.types : [type]).filter((one) => one.isStringLiteral()).map((one) => one.value)
    }
    const report = (node, names, onto) => {
      for (const name of names) {
        const owner = onto.get(name)
        if (!owner) continue
        told.add(node)
        context.report({ node, messageId: 'reach', data: { name, owner } })
        return true
      }
    }
    const exposes = (type, onto) =>
      checker
        .getPropertiesOfType(type)
        .filter((symbol) => !hidden(symbol))
        .map(nameOf)
        .filter((name) => onto.has(name))
    const named = (member) =>
      member.computed ? keys(member.property) : member.property.type === 'Identifier' ? [member.property.name] : []
    const reads = (node) => {
      const parent = node.parent
      if (parent.type === 'MemberExpression' && parent.object === node) return [parent]
      if (parent.type !== 'VariableDeclarator' || parent.init !== node || parent.id.type !== 'Identifier') return []
      const [made] = context.sourceCode.getDeclaredVariables(parent)
      return (made?.references ?? [])
        .map((one) => one.identifier)
        .filter((one) => one.parent.type === 'MemberExpression' && one.parent.object === one)
        .map((one) => one.parent)
    }
    const cast = (node) => {
      if (CASTS.has(node.parent.type)) return
      const onto = held(strip(node))
      if (onto.size === 0) return
      const target = typeOf(node)
      const wanted = target.flags & LOOSE ? checker.getContextualType(tsOf(node)) : target
      if (wanted && (wanted.flags & LOOSE) === 0) {
        if (report(node, exposes(wanted, onto), onto) || !wanted.getStringIndexType()) return
      }
      for (const member of reads(node)) report(member, named(member), onto)
    }
    return {
      TSAsExpression: cast,
      TSTypeAssertion: cast,
      MemberExpression(node) {
        if (CASTS.has(node.object.type)) return
        if (node.computed) return report(node, keys(node.property), privates(typeOf(node.object)))
        if (node.property.type !== 'Identifier') return
        const own = node.object.type === 'ThisExpression' || node.object.type === 'Super'
        const symbol = checker.getSymbolAtLocation(tsOf(node.property))
        if (symbol && hidden(symbol, own ? ts.ModifierFlags.Private : HIDDEN))
          context.report({ node, messageId: 'reach', data: { name: nameOf(symbol), owner: ownerOf(symbol) } })
      },
      'CallExpression:exit'(node) {
        const callee = said(node.callee, context.sourceCode)
        const [target, key, ...rest] = node.arguments
        if (!target || !key || target.type === 'SpreadElement' || told.has(target)) return
        const onto = () => held(strip(target))
        if (SPIES.test(callee) || KEYED.test(callee)) return report(node, keys(key), onto())
        if (callee !== 'Object.assign') return
        for (const one of [key, ...rest]) {
          if (one.type === 'SpreadElement') continue
          report(one, exposes(typeOf(one), onto()), onto())
        }
      },
    }
  },
}
