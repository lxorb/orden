// @vitest-environment jsdom
import { Document, Math as Maths, Packer, Paragraph } from 'docx'
import JSZip from 'jszip'
import { describe, expect, test } from 'vitest'
import { ommlFor } from './omml'

async function ommlOf(tex: string): Promise<string> {
  const children = ommlFor(tex)
  expect(children, tex).not.toBeNull()
  const file = new Document({
    sections: [{ children: [new Paragraph({ children: [new Maths({ children: children! })] })] }],
  })
  const zip = await JSZip.loadAsync(await Packer.toBase64String(file), { base64: true })
  const xml = await zip.file('word/document.xml')!.async('string')
  return xml
    .slice(xml.indexOf('<m:oMath>') + '<m:oMath>'.length, xml.indexOf('</m:oMath>'))
    .replace(/<m:r><m:t>([^<]*)<\/m:t><\/m:r>/g, '$1')
}
const limits = '<m:naryPr><m:chr m:val="∑"/><m:limLoc m:val="undOvr"/></m:naryPr>'
describe('a formula Word can lay out', () => {
  test.each([
    ['E=mc^2', 'E=m<m:sSup><m:sSupPr/><m:e>c</m:e><m:sup>2</m:sup></m:sSup>'],
    ['x_i', '<m:sSub><m:sSubPr/><m:e>x</m:e><m:sub>i</m:sub></m:sSub>'],
    ['x_i^2', '<m:sSubSup><m:sSubSupPr/><m:e>x</m:e><m:sub>i</m:sub><m:sup>2</m:sup></m:sSubSup>'],
    ['{ab}^2', '<m:sSup><m:sSupPr/><m:e>ab</m:e><m:sup>2</m:sup></m:sSup>'],
    ['\\frac12', '<m:f><m:num>1</m:num><m:den>2</m:den></m:f>'],
    ['\\sqrt{2}', '<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>2</m:e></m:rad>'],
    ['\\sqrt[3]{x}', '<m:rad><m:radPr/><m:deg>3</m:deg><m:e>x</m:e></m:rad>'],
    ['\\sum_{i=1}^{n} i', `<m:nary>${limits}<m:sub>i=1</m:sub><m:sup>n</m:sup><m:e>i</m:e></m:nary>`],
    ['\\left(x+1\\right)', '<m:d><m:dPr/><m:e>x+1</m:e></m:d>'],
    ['(x)^2', '<m:sSup><m:sSupPr/><m:e><m:d><m:dPr/><m:e>x</m:e></m:d></m:e><m:sup>2</m:sup></m:sSup>'],
    ['\\sin(x)y', '<m:func><m:funcPr/><m:fName>sin</m:fName><m:e><m:d><m:dPr/><m:e>x</m:e></m:d></m:e></m:func>y'],
    [
      '\\lim_{x} f',
      '<m:func><m:funcPr/><m:fName><m:limLow><m:e>lim</m:e><m:lim>x</m:lim></m:limLow></m:fName><m:e>f</m:e></m:func>',
    ],
    ['\\alpha\\leq\\Omega\\to\\infty', 'α≤Ω→∞'],
    ['a\\quad b\\!c', 'a\u00a0b\u2009\u2063c'],
    ['[0,1)', '[0,1)'],
    ['a\\overset{!}{=}b', 'a<m:limUpp><m:e>=</m:e><m:lim>!</m:lim></m:limUpp>b'],
    ['\\mathop{\\frac{a}{b}}', '<m:f><m:num>a</m:num><m:den>b</m:den></m:f>'],
    ['\\text{if } x', 'if\u00a0x'],
  ])('%s', async (tex, xml) => {
    expect(await ommlOf(tex)).toBe(xml)
  })
  test('an integral keeps what it is over', async () => {
    const xml = await ommlOf('\\int_0^1 x\\,dx')
    expect(xml).toContain('<m:sub>0</m:sub><m:sup>1</m:sup><m:e>x')
    expect(xml).toMatch(/dx<\/m:e><\/m:nary>$/)
  })
})
test('a formula with a part Word has no shape for, or that is none, is turned down whole', () => {
  const odd = ['\\begin{matrix} a & b \\end{matrix}', '\\vec{x}', '\\mathbb{R}', '\\binom{a}{b}', 'a + \\hat{b}']
  for (const tex of [...odd, '\\href{https://a.b}{x}', '\\nosuchmacro', '\\frac{a}{b', 'x^2^3', '', '   ', '&']) {
    expect(ommlFor(tex), tex).toBeNull()
  }
})
