import katex from 'katex'
import 'katex/contrib/mhchem'

const STRUT = /class="katex-strut" style="height:([\d.]+)em;(?:vertical-align:(-?[\d.]+)em;)?"/g
const HIGHEST_IN_LINE = 1
const DEEPEST_IN_LINE = 0.5
export function reaching(drawn: string): string {
  return drawn.replace(STRUT, (strut, height: string, lift = '0') => {
    const deep = -Number(lift)
    const high = Number(height) - deep
    const past = (high > HIGHEST_IN_LINE ? ' math-high' : '') + (deep > DEEPEST_IN_LINE ? ' math-deep' : '')
    return past ? strut.replace('katex-strut', `katex-strut${past}`) : strut
  })
}
const TAGGED = /class="katex-html"([^>]*>)(.*)(?=<span class="katex-tag">)/s
const besideItsTag = (drawn: string): string =>
  drawn.replace(TAGGED, 'class="katex-html math-tagged"$1<span class="math-lines">$2</span>')
const renderToString: typeof katex.renderToString = (tex, options) => {
  const drawn = katex.renderToString(tex, options)
  return options?.displayMode ? besideItsTag(drawn) : reaching(drawn)
}
const render: typeof katex.render = (tex, host, options) => {
  host.innerHTML = renderToString(tex, options)
}
export default { ...katex, renderToString, render }
