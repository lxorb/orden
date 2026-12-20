import ts from 'typescript'
import { floatingCommand } from './floating-command.mjs'

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

export const launder = {
  meta: { type: 'problem', messages: { m: '{{what}}' }, schema: [] },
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
    const voidsSend = (decl) => {
      const body = ts.isVariableDeclaration(decl) ? decl.initializer : ts.isFunctionLike(decl) ? decl : undefined
      if (!body) return false
      const file = decl.getSourceFile()
      if (file.isDeclarationFile || services.program.isSourceFileFromExternalLibrary(file)) return false
      let found = false
      const look = (node, depth) => {
        if (found) return
        if (depth > 0 && ts.isFunctionLike(node)) return
        if (ts.isVoidExpression(node)) {
          const text = node.expression.getText()
          if (/\binvoke(Arriving)?\s*\(|\.invoke\(/.test(text)) found = true
        }
        ts.forEachChild(node, (n) => look(n, depth + 1))
      }
      look(body, 0)
      return found
    }
    const awaited = (node) => {
      let around = node.parent
      while (around && !FUNCTIONS.has(around.type)) around = around.parent
      if (!around) return false
      if (around.async) return true
      const signature = checker.getSignatureFromDeclaration(tsOf(around))
      return !!signature && thenable(checker.getReturnTypeOfSignature(signature))
    }
    return {
      CallExpression(node) {
        if (!awaited(node)) return
        if (thenable(checker.getTypeAtLocation(tsOf(node)))) return
        const callee = tsOf(node.callee)
        let symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(callee) ? callee.name : callee)
        if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
        const decls = symbol?.declarations ?? []
        if (decls.some(voidsSend)) context.report({ node, messageId: 'm', data: { what: `launder ${node.callee.type === 'Identifier' ? node.callee.name : context.sourceCode.getText(node.callee)}` } })
      },
    }
  },
}
export const plain = floatingCommand
