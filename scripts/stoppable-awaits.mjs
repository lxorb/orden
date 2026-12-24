import { dirname, join, resolve } from 'node:path'

const ENGINES = 'apps/desktop/src/lib/ai-chat/src'
export const ENGINE_FILES = [
  ...['catalogue', 'compact', 'engine', 'request', 'round'].map((name) => `${ENGINES}/chat/${name}.ts`),
  `${ENGINES}/local/engine.ts`,
  `${ENGINES}/opencode/engine.ts`,
]
const STOPPING = `${ENGINES}/chat/stopping.ts`
const isSignal = (node) => node?.type === 'Identifier' && node.name === 'signal'
function variableOf(scope, name) {
  for (let at = scope; at; at = at.upper) {
    const found = at.set.get(name)
    if (found) return found
  }
  return null
}
export const stoppableAwaits = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      deaf: 'Stop has to end this wait at once: await until(signal, …), ending(signal, …) or a function of an engine that is given signal.',
      named: 'A signal is never optional here and is called signal, so every wait below it is seen to hear Stop.',
    },
  },
  create(context) {
    const { sourceCode, filename } = context
    const importedFrom = (made, files) =>
      made?.type === 'ImportBinding' &&
      files.some((file) => `${resolve(dirname(filename), made.parent.source.value)}.ts`.endsWith(join('/', file)))
    const called = (node) =>
      node.type === 'CallExpression' && node.callee.type === 'Identifier'
        ? variableOf(sourceCode.getScope(node), node.callee.name)?.defs[0]
        : undefined
    const helped = (node, names) =>
      importedFrom(called(node), [STOPPING]) && names.includes(node.callee.name) && isSignal(node.arguments[0])
    const ruled = (node) => {
      const made = called(node)
      if (importedFrom(made, ENGINE_FILES)) return node.arguments.some(isSignal)
      const run = made?.type === 'FunctionName' ? made.node : made?.type === 'Variable' ? made.node.init : null
      return !!run && /Function/.test(run.type) && !!variableOf(sourceCode.getScope(run), 'signal')
    }
    const hears = (node) => !!variableOf(sourceCode.getScope(node), 'signal')
    return {
      AwaitExpression(node) {
        const { argument } = node
        if (hears(node) && !helped(argument, ['until', 'ending']) && !ruled(argument))
          context.report({ node, messageId: 'deaf' })
      },
      'ForOfStatement[await=true]'(node) {
        if (hears(node) && !helped(node.right, ['each'])) context.report({ node: node.right, messageId: 'deaf' })
      },
      "Identifier[typeAnnotation.typeAnnotation.typeName.name='AbortSignal']"(node) {
        if (!isSignal(node) || node.optional) context.report({ node, messageId: 'named' })
      },
    }
  },
}
