const LOOPS = new Set(['DoWhileStatement', 'ForInStatement', 'ForOfStatement', 'ForStatement', 'WhileStatement'])
const AT_A_MOMENT = /\bnow\b/
const GLOBAL = /^(?:globalThis|self|window)\./
const isFunction = (node) => /Function/.test(node.type)
function calledName({ callee }) {
  if (callee.type === 'Identifier') return callee.name
  if (callee.type !== 'MemberExpression' || callee.computed) return ''
  const of = callee.object.type === 'ThisExpression' ? 'this' : (callee.object.name ?? '')
  return `${of}.${callee.property.name}`.replace(GLOBAL, '')
}
function ownName(node) {
  if (node.id) return node.id.name
  const { parent } = node
  if (parent.type === 'VariableDeclarator') return parent.id.name ?? null
  const inClass = parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition'
  return inClass ? `this.${parent.key.name}` : null
}
function ancestor(node, wanted, stop = () => false) {
  for (let up = node.parent; up && !stop(up); up = up.parent) if (wanted(up)) return up
  return null
}

export const handRetry = {
  meta: {
    type: 'problem',
    messages: {
      interval:
        'A clock of its own runs on when what it serves is gone: use every, whileSeen or whileShown from the platform api.',
      loop: 'A wait in a loop is a retry written by hand: use found or retrying from the platform api, which wait longer each time and end.',
      timer:
        'A timer that leads back to itself is a retry written by hand: use retrying or every from the platform api.',
    },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context
    const { visitorKeys } = sourceCode
    const callsIn = (node, found = new Set()) => {
      if (node.type === 'CallExpression') found.add(calledName(node))
      for (const key of visitorKeys[node.type] ?? [])
        for (const child of [node[key]].flat()) if (child) callsIn(child, found)
      return found
    }
    const named = new Map()
    const timers = []
    return {
      ':function'(node) {
        const name = ownName(node)
        if (name) named.set(name, node)
      },
      CallExpression(node) {
        const name = calledName(node)
        if (name === 'setInterval') context.report({ node, messageId: 'interval' })
        const [first, second] = node.arguments
        const wait = name === 'setTimeout' ? second : name === 'waited' ? first : null
        if (!wait || wait.value === 0) return
        const through = (one) => isFunction(one) && one.parent.type !== 'NewExpression'
        const awaited = ancestor(node, (one) => one.type === 'AwaitExpression', through)
        if (awaited && ancestor(awaited, (one) => LOOPS.has(one.type), through))
          context.report({ node, messageId: 'loop' })
        else if (name === 'setTimeout' && !AT_A_MOMENT.test(sourceCode.getText(wait))) timers.push(node)
      },
      'Program:exit'() {
        for (const node of timers) {
          const home = ancestor(node, (one) => isFunction(one) && ownName(one) !== null)
          const [run] = node.arguments
          const next = !home || !run ? [] : run.type === 'Identifier' ? [run.name] : [...callsIn(run)]
          const own = home && ownName(home)
          const back = (name) => name === own || (named.has(name) && callsIn(named.get(name)).has(own))
          if (next.some(back)) context.report({ node, messageId: 'timer' })
        }
      },
    }
  },
}
