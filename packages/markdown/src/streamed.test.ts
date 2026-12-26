import { describe, expect, test } from 'vitest'
import './eager'
import { renderMarkdown } from './index'
import { dollarMaths, settled, TexDelimiters } from './streamed'

function streamed(text: string, size: number): string {
  const spelling = new TexDelimiters()
  let out = ''
  for (let at = 0; at < text.length; at += size) out += spelling.push(text.slice(at, at + size))
  return out + spelling.end()
}
const SPELLINGS: [string, string][] = [
  ['So \\( x^2 \\) is.', 'So $x^2$ is.'],
  ['So \\(x\\) and \\(y\\).', 'So $x$ and $y$.'],
  ['Where\n\\[\n a + b\n\\]\nthen', 'Where\n$$\n a + b\n$$\nthen'],
  ['\\[ E = mc^2 \\]', '$$\nE = mc^2\n$$'],
  ['Where \\[ a \\] holds', 'Where \n$$\na\n$$\n holds'],
  ['`\\(x\\)` and \\(y\\)', '`\\(x\\)` and $y$'],
  ['```tex\n\\[x\\]\n```\n\\(y\\)', '```tex\n\\[x\\]\n```\n$y$'],
  ['- item\n  ```\n  \\(x\\)\n  ```', '- item\n  ```\n  \\(x\\)\n  ```'],
  ['$$\n\\begin{pmatrix} a \\\\[2pt] b \\end{pmatrix}\n$$', '$$\n\\begin{pmatrix} a \\\\[2pt] b \\end{pmatrix}\n$$'],
  ['a \\) b \\] c \\* d', 'a \\) b \\] c \\* d'],
  ['Already $x$ and $$y$$.', 'Already $x$ and $$y$$.'],
  ['Press the ` key.\n\nThen \\(x\\)', 'Press the ` key.\n\nThen $x$'],
  ['a `b\nc \\(x\\)\nd` and \\(y\\)', 'a `b\nc \\(x\\)\nd` and $y$'],
  ['- ```\n  \\(x\\)\n\nSo \\(y\\)', '- ```\n  \\(x\\)\n\nSo $y$'],
  ['> 1. ~~~~\n>    ~~~\n>    \\(x\\)\n\n\\(y\\)', '> 1. ~~~~\n>    ~~~\n>    \\(x\\)\n\n$y$'],
  ['Press ` now\n```\n\\(x\\)\n```\n\\(y\\)', 'Press ` now\n```\n\\(x\\)\n```\n$y$'],
  ['``` a`b\n\n\\(y\\)', '``` a`b\n\n$y$'],
  ['a\n\n    \\(x\\)', 'a\n\n    \\(x\\)'],
  ['> \\[ a \\]', '> $$\na\n$$'],
  ['-     -->\\(x\\)', '-     -->\\(x\\)'],
  ['*     **b** \\(x\\)', '*     **b** \\(x\\)'],
]
describe('LaTeX delimiters, spelled a note’s way', () => {
  test.each(SPELLINGS)('%j', (written, spelled) => {
    expect(dollarMaths(written)).toBe(spelled)
  })
  test.each(SPELLINGS)('%j the same however it arrives', (written, spelled) => {
    for (const size of [1, 2, 3, 5, 8]) expect(streamed(written, size), `${size}`).toBe(spelled)
  })
  test('holds back no more than it cannot read yet; draws as formulas once spelled', () => {
    const spelling = new TexDelimiters()
    expect(spelling.push('So \\')).toBe('So ')
    expect(spelling.push('(x')).toBe('$x')
    expect(spelling.push(' \\')).toBe('')
    expect(spelling.push(') is')).toBe('$ is')
    expect(spelling.end()).toBe('')
    const html = renderMarkdown(dollarMaths('So \\( x^2 \\) and\n\\[\n\\frac{1}{2}\n\\]\n'))
    expect(html).toContain('math-inline')
    expect(html).toContain('math-block')
    expect(html).not.toContain('\\(')
  })
})
describe('an answer still arriving', () => {
  test.each([
    ['$$\nx^2 +', '$$\nx^2 +\n$$'],
    ['$$\n', ''],
    ['So\n\n$$x^2', 'So\n\n$$x^2$$'],
    ['so `code', 'so `code`'],
    ['so **bold', 'so **bold**'],
    ['so $x^2 + ', 'so $x^2 +$'],
    ['a **b $x_1', 'a **b $x_1$**'],
    ['costs $5 and', 'costs $5 and'],
    ['```js\nlet a = `x', '```js\nlet a = `x\n```'],
    ['~~~~\na\n', '~~~~\na\n~~~~'],
    ['- a\n  ```js\n  b', '- a\n  ```js\n  b\n  ```'],
    ['> - ```\n>   b', '> - ```\n>   b\n>   ```'],
    ['> - ```\n>   b\n', '> - ```\n>   b\n>   ```'],
    ['```\na\n```', '```\na\n```'],
    ['```x``` is code\nmore', '```x``` is code\nmore'],
    ['> ```\n> a\n\nb', '> ```\n> a\n\nb'],
    ['    ```\n    a', '    ```\n    a'],
    ['$x$ and **b** done', '$x$ and **b** done'],
  ])('%j is drawn closed', (arriving, closed) => {
    expect(settled(arriving)).toBe(closed)
  })
  test('draws every length of an answer as what it is becoming', () => {
    const answer = [
      '# Heading',
      '',
      'Inline \\(a^2 + b^2\\) and $c^2$.',
      '',
      '\\[',
      '\\int_0^1 x\\,dx = \\frac{1}{2}',
      '\\]',
      '',
      '- [x] done',
      '- [ ] open',
      '',
      '| a | b |',
      '|---|---|',
      '| 1 | 2 |',
      '',
      '> quoted',
      '',
      '```ts',
      'let a = 1',
      '```',
      '',
      'See [it](https://example.com)[^1].',
      '',
      '[^1]: The note.',
    ].join('\n')
    const whole = renderMarkdown(dollarMaths(answer), { footnotes: true })
    let arrived = ''
    const spelling = new TexDelimiters()
    for (const one of answer) {
      arrived += spelling.push(one)
      const html = renderMarkdown(settled(arrived), { footnotes: true })
      expect(html.replace(/<code[\s\S]*?<\/code>/g, '')).not.toMatch(/\$\$|\\\[|\\\(/)
    }
    arrived += spelling.end()
    expect(renderMarkdown(settled(arrived), { footnotes: true })).toBe(whole)
    expect(whole).toContain('<h1>')
    expect(whole).toContain('math-inline')
    expect(whole).toContain('math-block')
    expect(whole).toContain('task-list-item is-done')
    expect(whole).toContain('<table>')
    expect(whole).toContain('<blockquote>')
    expect(whole).toContain('class="language-ts"')
    expect(whole).toContain('href="https://example.com"')
    expect(whole).toContain('class="footnotes"')
  })
})
const answered = (markdown: string) => renderMarkdown(dollarMaths(markdown), { footnotes: true, escapeHtml: true })
const FORMULAS =
  /<span class="math-inline"[^>]*>[\s\S]*?<\/annotation><\/semantics><\/math><\/span>[\s\S]*?<\/span><\/span><\/span>/g
const wordsOf = (html: string) => html.replace(FORMULAS, '').replace(/<[^>]+>/g, '')
describe('a chat answer’s formulas', () => {
  test.each([
    ['- **Der Bruch:** $|f^{(n+1)}(\\xi)| \\le \\|f^{(n+1)}\\|_\\infty$, also das Maximum', 1],
    ['- **Der Bruch:** \\(|f^{(n+1)}(\\xi)| \\le \\|f^{(n+1)}\\|_\\infty\\), also das Maximum', 1],
    ['Länge $h_j ≤ h$. Jeder Faktor ist also $|x - x_i| \\le h$.', 2],
    ['höchstens $h^{n+1}$.', 1],
    ['über ganz $[a, b]$.', 1],
    ['Knoten $x_0, \\dots, x_n$, dann gibt es ein $ξ$ im Intervall', 2],
    ['**$h_j$** und **\\(h\\)**', 2],
    ['(Länge $h_j$), „$h_j$“ und «\\(h_j\\)»', 3],
    ['Länge $h_j$: die $x$-Werte, $x_i$und $a$–$b$', 5],
    ['中$x$文 und 中\\(y\\)文', 2],
    ['> Zitat $x_1$ und \\(y\\)', 2],
    ['1. Punkt \\(h_j \\le h\\).\n2. Punkt $h^{n+1}$', 2],
  ])('%j are drawn where they sit', (written, count) => {
    const html = answered(written)
    expect(html.match(/class="math-inline"/g)).toHaveLength(count)
    expect(wordsOf(html)).not.toMatch(/[$\\^_]/)
  })
  test.each([
    'Text \\[ a^2 \\] mehr',
    'Gleichung:\n\\[\nx = 1\n\\]\nfolgt',
    '- Liste\n  \\[\n  a^2\n  \\]\n- weiter',
    '- Liste\n  $$\n  a^2\n  $$\n- weiter',
    'line one $$x = 1$$ line',
  ])('%j is drawn as a formula on its own', (written) => {
    const html = answered(written)
    expect(html).toContain('math-block')
    expect(html).not.toMatch(/\$|\\\[|\\\]/)
  })
  test.each(['Kosten $5 and $10', 'Preis $5, Rabatt $3.', 'from $3 to $4, or $5–$10', 'costs $5 and \\(x\\) more'])(
    'money in %j stays money',
    (written) => {
      const html = answered(written)
      expect(html.match(/\$\d/g)?.length).toBe((written.match(/\$\d/g) ?? []).length)
      expect(html.match(/class="math-inline"/g)?.length ?? 0).toBe(written.includes('\\(') ? 1 : 0)
    },
  )
})
