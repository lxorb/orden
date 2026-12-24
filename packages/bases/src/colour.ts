import { type Node, parseExpression } from './expr/parse'

export interface ColourRule {
  when: string
  tone: string
}
export function colourExpression(rules: readonly ColourRule[]): string | undefined {
  if (!rules.length) return undefined
  return rules.reduceRight((rest, rule) => `if(${rule.when}, ${JSON.stringify(rule.tone)}, ${rest})`, 'null')
}
export function colourRules(expression: string | undefined): ColourRule[] | null {
  if (expression === undefined) return []
  const rules: ColourRule[] = []
  let node: Node
  try {
    node = parseExpression(expression)
  } catch {
    return null
  }
  while (node.type !== 'literal' || node.value !== null) {
    if (node.type !== 'call' || node.callee.type !== 'name' || node.callee.name !== 'if') return null
    const [, tone, next, ...more] = node.args
    if (tone?.type !== 'literal' || typeof tone.value !== 'string' || !next || more.length) return null
    const [, when] = /^\s*(.*?)\s*,\s*$/s.exec(expression.slice(node.at + 1, tone.at)) ?? []
    if (!when) return null
    rules.push({ when, tone: tone.value })
    node = next
  }
  return rules
}
export const priorityTone = (priority: number): string | undefined =>
  (({ 1: 'var(--callout-note)', 2: 'var(--callout-warning)', 3: 'var(--danger)' }) as Record<number, string>)[priority]
