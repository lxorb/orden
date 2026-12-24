import katex from 'katex'
import 'katex/contrib/mhchem'
import {
  type MathComponent,
  MathCurlyBrackets,
  MathFraction,
  MathFunction,
  MathIntegral,
  MathLimitLower,
  MathLimitUpper,
  MathRadical,
  MathRoundBrackets,
  MathRun,
  MathSquareBrackets,
  MathSubScript,
  MathSubSuperScript,
  MathSum,
  MathSuperScript,
} from 'docx'
import { tried } from '../../platform/src/api'

const SUMS = new Map([
  ['∑', MathSum],
  ['∫', MathIntegral],
])
const BRACKETS = new Map([
  ['(', { close: ')', Around: MathRoundBrackets }],
  ['[', { close: ']', Around: MathSquareBrackets }],
  ['{', { close: '}', Around: MathCurlyBrackets }],
])
const APPLIES = '\u2061'
const signOf = (node: Element | undefined): string => node?.textContent ?? ''
const isScripted = (node: Element): boolean => /^m(?:sub|sup|under|over)/.test(node.localName)
const baseOf = (node: Element): Element => (isScripted(node) ? node.children[0] : null) ?? node
function rowOf(nodes: readonly Element[]): MathComponent[] {
  const out: MathComponent[] = []
  for (let at = 0; at < nodes.length;) {
    const [parts, next] = unitAt(nodes, at)
    for (const part of parts) out.push(part)
    at = next
  }
  return out
}
function unitAt(nodes: readonly Element[], at: number): [MathComponent[], number] {
  const node = nodes[at]
  if (!node) return [[], at]
  const base = baseOf(node)
  const Sum = SUMS.get(signOf(base))
  if (Sum) return [[new Sum({ children: rowOf(nodes.slice(at + 1)), ...scriptsOf(node) })], nodes.length]
  const bracket = node.localName === 'mo' ? BRACKETS.get(signOf(node)) : undefined
  const end = bracket ? closing(nodes, at, bracket.close) : -1
  const last = nodes[end]
  if (bracket && last) {
    const around = new bracket.Around({ children: rowOf(nodes.slice(at + 1, end)) })
    return [withScripts(last, [around]), end + 1]
  }
  const applies = signOf(nodes[at + 1]) === APPLIES ? 2 : signOf(base).endsWith(APPLIES) ? 1 : 0
  if (!applies) return [shapeOf(node), at + 1]
  const [children, next] = unitAt(nodes, at + applies)
  const name = shapeOf(node)
  return [children.length ? [new MathFunction({ name, children })] : name, next]
}
function closing(nodes: readonly Element[], from: number, close: string): number {
  const open = signOf(nodes[from])
  let depth = 0
  return nodes.findIndex((node, at) => {
    if (at < from) return false
    const sign = signOf(baseOf(node))
    depth += Number(sign === open) - Number(sign === close)
    return depth === 0
  })
}
function scriptsOf(node: Element): { subScript?: MathComponent[]; superScript?: MathComponent[] } {
  const scripts = isScripted(node) ? [...node.children].slice(1).map((one) => rowOf([one])) : []
  const below = /sub|under/.test(node.localName) ? scripts[0] : undefined
  const above = /sup|over$/.test(node.localName) ? scripts.at(-1) : undefined
  return { ...(below && { subScript: below }), ...(above && { superScript: above }) }
}
function withScripts(node: Element, children: MathComponent[]): MathComponent[] {
  if (node.getAttribute('accent') === 'true') throw new Error('an accent has no shape')
  const { subScript, superScript } = scriptsOf(node)
  if (node.localName === 'msubsup' && subScript && superScript) {
    return [new MathSubSuperScript({ children, subScript, superScript })]
  }
  if (node.localName === 'msub' && subScript) return [new MathSubScript({ children, subScript })]
  if (node.localName === 'msup' && superScript) return [new MathSuperScript({ children, superScript })]
  const upper = superScript ? [new MathLimitUpper({ children, limit: superScript })] : children
  return subScript ? [new MathLimitLower({ children: upper, limit: subScript })] : upper
}
function shapeOf(node: Element): MathComponent[] {
  if (isScripted(node)) return withScripts(node, shapeOf(baseOf(node)))
  const inside = [...node.children]
  const [first = [], second = []] = inside.map((one) => rowOf([one]))
  switch (node.localName) {
    case 'mi':
    case 'mn':
    case 'mo':
    case 'mtext': {
      if ((node.getAttribute('mathvariant') ?? 'normal') !== 'normal') break
      if (inside.length) return rowOf(inside)
      const said = signOf(node).replaceAll(APPLIES, '')
      return said ? [new MathRun(said)] : []
    }
    case 'mspace':
      return parseFloat(node.getAttribute('width') ?? '') > 0 ? [new MathRun('\u00a0')] : []
    case 'mrow':
    case 'mstyle':
      return rowOf(inside)
    case 'mfrac':
      if (node.hasAttribute('linethickness')) break
      return [new MathFraction({ numerator: first, denominator: second })]
    case 'msqrt':
      return [new MathRadical({ children: rowOf(inside) })]
    case 'mroot':
      return [new MathRadical({ children: first, degree: second })]
  }
  throw new Error(`${node.localName} has no shape`)
}
const refused = (): never => {
  throw new Error('a link or picture has no shape')
}
export function ommlFor(tex: string): MathComponent[] | null {
  return tried(() => {
    const drawn = katex.renderToString(tex, { output: 'mathml', displayMode: true, trust: refused })
    const row = new DOMParser().parseFromString(drawn, 'text/html').querySelector('semantics')?.firstElementChild
    const parts = row ? rowOf([row]) : []
    return parts.length ? parts : null
  })
}
