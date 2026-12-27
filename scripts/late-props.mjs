const RUNE = /^\$(props|derived)$/
const rune = (init) => {
  if (init && /^TS/.test(init.type)) return rune(init.expression)
  const callee = init?.type === 'CallExpression' ? init.callee : null
  const name = callee?.type === 'MemberExpression' ? callee.object.name : callee?.name
  return RUNE.exec(name)?.[1]
}
const inside = (outer, { range }) => outer.range[0] <= range[0] && range[1] <= outer.range[1]
const readsOf = (variable) => variable.references.filter((one) => one.isRead()).map((one) => one.identifier)
const isEvent = (node) => /^on/.test(node.name) && node.parent.type === 'CallExpression' && node.parent.callee === node
const isType = ({ parent }) => parent.type === 'TSTypeQuery'
const isCompared = ({ parent }) => parent.type === 'BinaryExpression' && /^[!=]==$/.test(parent.operator)
function ownedByParent({ scopes }) {
  const made = scopes
    .flatMap((one) => one.variables)
    .map((one) => ({ one, init: one.defs[0]?.type === 'Variable' ? one.defs[0].node.init : null }))
  const reads = new Set(made.filter(({ init }) => rune(init) === 'props').flatMap(({ one }) => readsOf(one)))
  const derived = new Set(made.filter(({ init }) => rune(init) === 'derived'))
  for (let before = -1; before !== derived.size;) {
    before = derived.size
    for (const each of derived)
      if ([...reads].some((read) => inside(each.init, read))) {
        derived.delete(each)
        for (const read of readsOf(each.one)) reads.add(read)
      }
  }
  return new Set([...reads].filter((read) => !isEvent(read) && !isCompared(read) && !isType(read)))
}
const answers = ({ parent }) =>
  parent?.type === 'CallExpression' && ['then', 'catch', 'finally'].includes(parent.callee.property?.name)

export const lateProps = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      late: 'After a wait the parent may hold something else here, or nothing. Take what this act is about into a const before the first wait; what has to be read as it is by then is read in a function of its own.',
    },
  },
  create(context) {
    const owned = ownedByParent(context.sourceCode.scopeManager)
    if (!owned.size) return {}
    const steps = new Map()
    const late = []
    let path
    const step = (one) => {
      for (const segment of path.current) steps.get(segment).push(one)
    }
    const wait = () => step('wait')
    return {
      onCodePathStart({ initialSegment }, node) {
        if (path) step(initialSegment)
        if (answers(node)) late.push(initialSegment)
        path = { upper: path, current: new Set() }
      },
      onCodePathEnd() {
        path = path.upper
      },
      onCodePathSegmentStart(segment) {
        steps.set(segment, [])
        path.current.add(segment)
      },
      onCodePathSegmentEnd(segment) {
        path.current.delete(segment)
      },
      'AwaitExpression:exit': wait,
      'ForOfStatement[await=true] > .body': wait,
      Identifier(node) {
        if (owned.has(node)) step(node)
      },
      'Program:exit'() {
        const told = new Set()
        const follow = (segment, from) => {
          for (const one of steps.get(segment).slice(from))
            if (steps.has(one)) late.push(one)
            else if (one !== 'wait') told.add(one)
          late.push(...segment.nextSegments)
        }
        for (const [segment, all] of steps) if (all.includes('wait')) follow(segment, all.indexOf('wait'))
        const seen = new Set()
        for (let segment = late.pop(); segment; segment = late.pop())
          if (!seen.has(segment) && steps.has(segment)) {
            seen.add(segment)
            follow(segment, 0)
          }
        for (const node of told) context.report({ node, messageId: 'late' })
      },
    }
  },
}
