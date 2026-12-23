import { compile } from 'svelte/compiler'
import { expect, test } from 'vitest'
import { DIR_AUTO, dirOnlyWhenTextChanged } from '../svelte-dir'

const compiled = (source: string) => compile(source, { generate: 'client', filename: 'Probe.svelte' }).js.code

test('an element with dir="auto" is told its direction only through the helper, which looks at its words first', () => {
  const code = compiled(`<script>let { text, lit = false } = $props()</script>
<p dir="auto" class:lit>{text}</p><span dir="auto">{text} and more</span>`)
  expect(code.match(/\w+\.dir = \w+\.dir/g)).toEqual(['p.dir = p.dir', 'span.dir = span.dir'])
  const kept = dirOnlyWhenTextChanged(code) ?? ''
  expect(kept).not.toMatch(/\.dir = \w+\.dir/)
  expect(kept).toContain('$$orden_dir_auto(p);')
  expect(kept).toContain('$$orden_dir_auto(span);')
  expect(kept).toContain(`import { dirAuto as $$orden_dir_auto } from ${JSON.stringify(DIR_AUTO)};`)
})
test('nothing that only looks like it is changed', () => {
  for (const code of [compiled('<p class="x">{1}</p>'), 'a.dir = b.dir;', 'x.a.dir = a.dir;', 'p.dir = p.dir + 1;'])
    expect(dirOnlyWhenTextChanged(code)).toBeNull()
})
