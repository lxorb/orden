// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { drawnCell } from '../../test/cells'

test.each([
  ['**Orden**', '<strong>Orden</strong>'],
  ['~~gone~~', '<del>gone</del>'],
  ['use **Orden** daily', 'use <strong>Orden</strong> daily'],
  ['**bold *and* both**', '<strong>bold <em>and</em> both</strong>'],
  ['✅', '✅'],
  ['', ''],
  ['a \\| b', 'a | b'],
  ['`x` and \\| and `y \\| z`', '<code>x</code> and | and <code>y | z</code>'],
  ['`C:\\temp`', '<code>C:\\temp</code>'],
  ['a < b & c', 'a &lt; b &amp; c'],
  ['[Orden](https://orden.so)', '<a href="https://orden.so">Orden</a>'],
  ['[https://a.test](https://a.test)', '<a href="https://a.test">https://a.test</a>'],
  ['see https://x.test now', 'see <a href="https://x.test">https://x.test</a> now'],
  ['<https://x.test>', '<a href="https://x.test">https://x.test</a>'],
  ['[tap](javascript:alert(1))', 'tap'],
  ['[[Note]]', '<a>Note</a>'],
  ['see [[Note\\|alias]] here', 'see <a>alias</a> here'],
])('a table cell holding %j', (source, wanted) => expect(drawnCell(source)).toBe(wanted))
