function* outsideQuotes(css: string, from = 0): Generator<[number, string]> {
  let quote = ''
  for (let at = from; at < css.length; at++) {
    const letter = css.charAt(at)
    if (quote) {
      if (letter === quote) quote = ''
    } else if (letter === '"' || letter === "'") quote = letter
    else yield [at, letter]
  }
}
export function bracketsClose(value: string): boolean {
  let depth = 0
  for (const [, letter] of outsideQuotes(value)) {
    if (letter === '(') depth++
    else if (letter === ')' && --depth < 0) return false
  }
  return depth === 0
}
export function declarationsOf(body: string): [string, string][] {
  const ends: number[] = []
  let depth = 0
  for (const [at, letter] of outsideQuotes(body)) {
    if (letter === '(') depth++
    else if (letter === ')') depth = Math.max(0, depth - 1)
    else if (letter === ';' && depth === 0) ends.push(at)
  }
  let start = 0
  return [...ends, body.length].flatMap((end): [string, string][] => {
    const text = body.slice(start, end)
    start = end + 1
    const colon = text.indexOf(':')
    return colon < 0 ? [] : [[text.slice(0, colon).trim(), text.slice(colon + 1).trim()]]
  })
}
function closes(css: string, open: number): number {
  let depth = 0
  for (const [at, letter] of outsideQuotes(css, open)) {
    if (letter === '{') depth++
    else if (letter === '}' && --depth === 0) return at
  }
  return css.length
}
interface Rule {
  prelude: string
  body: string
  closed: boolean
}
export function scan(source: string): { rules: Rule[]; stray: string[] } {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, ' ')
  const rules: Rule[] = []
  const stray: string[] = []
  let at = 0
  while (at < css.length) {
    const open = css.indexOf('{', at)
    const statements = css.slice(at, open < 0 ? css.length : open).split(';')
    const prelude = open < 0 ? '' : (statements.pop() ?? '').trim()
    stray.push(...statements.map((one) => one.trim()).filter(Boolean))
    if (open < 0) break
    const close = closes(css, open)
    const body = css.slice(open + 1, close)
    at = close + 1
    if (body.includes('{') || prelude.startsWith('@') || !prelude) stray.push(prelude || '{')
    else rules.push({ prelude, body, closed: close < css.length })
  }
  return { rules, stray }
}
export function tokensOn(scope: string, css: string): string {
  const aimed = (selector: string): string[] => {
    const said = selector.replace(/['"\s]/g, '').toLowerCase()
    if (said === 'body') return [`:where(${scope}) > *`]
    const [found, root, scheme = ''] = /^(:root|html|)(\[data-theme=(?:dark|light)\])?$/.exec(said) ?? []
    if (!found) return []
    if (root === ':root') return [`${scope}${scheme}`]
    return [`${root === 'html' ? ':not(html)' : ''}:where(${scope})${scheme}`]
  }
  return scan(css)
    .rules.flatMap(({ prelude, body }) => {
      const selectors = prelude.split(',').flatMap(aimed)
      const tokens = declarationsOf(body).filter(([name]) => name.startsWith('--'))
      if (!tokens.length || !selectors.length) return []
      return `${selectors.join(', ')} {${tokens.map(([name, value]) => `${name}: ${value};`).join(' ')}}`
    })
    .join('\n')
}
