import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const read = (name: string) => readFileSync(join(import.meta.dirname, name), 'utf8')
const KIT = read('../../../../../../../packages/themes/src/base.css')
const ruleOf = (source: string, selector: string) =>
  new RegExp(`\\n\\s*${selector.replace(/[.()[\]]/g, '\\$&')} \\{([^}]*)\\}`).exec(source)?.[1] ?? ''

test('every motion in the message list goes through dur or LAYER, so reduced motion stills it (lxorb/orden-issues#1906)', () => {
  for (const name of readdirSync(import.meta.dirname).filter((one) => one.endsWith('.svelte'))) {
    for (const [whole, params] of read(name).matchAll(/\b(?:in|out|transition|animate):\w+=\{\{([\s\S]*?)\}\}/g)) {
      expect(params, `${name}: ${whole}`).toMatch(/dur\(|LAYER\./)
    }
  }
})
test('a picture in a message does not zoom under the pointer (lxorb/orden-issues#1906)', () => {
  const gallery = read('Gallery.svelte')
  expect(gallery).not.toMatch(/:hover[^{]*\{[^}]*transform/)
  expect(gallery).not.toMatch(/scale\(1\.0\d\)/)
})
test('a picture that opens the lightbox shows a pointing hand, whatever the pointer setting, never a magnifier (lxorb/orden-issues#1906)', () => {
  expect(read('Gallery.svelte').match(/class="(one|cell) orden-picture"/g)).toHaveLength(2)
  expect(ruleOf(KIT, '.orden-picture')).toMatch(/cursor: pointer/)
  expect(/\.body :global\(img\) \{([^}]*)\}/.exec(read('MessageRow.svelte'))?.[1]).toMatch(/cursor: pointer/)
  for (const name of readdirSync(import.meta.dirname).filter(
    (one) => one.endsWith('.svelte') && one !== 'Lightbox.svelte',
  )) {
    expect(read(name), name).not.toMatch(/cursor: zoom-in/)
  }
})
test('reactions are solid chips without an outline, mine filled apart, and they grow, count and leave in motion (lxorb/orden-issues#1906)', () => {
  const reactions = read('Reactions.svelte')
  const chip = ruleOf(KIT, '.orden-chip.is-filled')
  const mine = ruleOf(KIT, '.orden-chip.is-filled.is-on')
  expect(reactions).toMatch(/class="reaction orden-chip is-filled"\s+class:is-on=/)
  expect(chip).toMatch(/border-style: none/)
  expect(reactions).not.toMatch(/box-shadow: inset 0 0 0 1px/)
  expect(chip).toMatch(/background: var\(--surface-3\)/)
  expect(mine).toMatch(/background: color-mix\(in srgb, var\(--accent\)/)
  expect(mine).not.toMatch(/border/)
  expect(reactions).toMatch(/class="reactions" transition:grow/)
  expect(reactions).toMatch(/class="reaction orden-chip is-filled"[\s\S]*in:scale[\s\S]*out:scale[\s\S]*animate:flip/)
  expect(reactions).toMatch(/class="count"\s+in:fly[\s\S]*out:fly/)
})
test('chat words are a notch larger than other rows (lxorb/orden-issues#1906)', () => {
  expect(ruleOf(read('MessageRow.svelte'), '.message')).toMatch(/font-size: calc\(var\(--text-row\) \+ 1px\)/)
})
