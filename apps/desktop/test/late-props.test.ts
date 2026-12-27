import { type Rule, RuleTester } from 'eslint'
import svelte from 'eslint-plugin-svelte'
import tseslint from 'typescript-eslint'
import { describe, test } from 'vitest'
import { lateProps } from '../../../scripts/late-props.mjs'

RuleTester.describe = describe
RuleTester.it = test
const parser = svelte.configs.base.find((one) => one.files)?.languageOptions?.parser
const tester = new RuleTester({
  languageOptions: { parser, parserOptions: { parser: tseslint.parser } },
})
const HEAD = `const { item, tell, onclose } = $props()!
const id = $derived(item.id)
const place = $derived.by(() => ({ at: id })) as { at: string }
let own = $state(0)
`
const script = (code: string) => ({
  name: code,
  code: `<script lang="ts">\n${HEAD}${code}\n</script>`,
  filename: 'One.svelte',
})
const LATE = [
  `async function act() { await ask(); remove(item.id) }`,
  `async function act() { await ask(); remove(id) }`,
  `async function act() { await ask(); remove(place) }`,
  `async function act() { if (await ask()) remove(item) }`,
  `async function act() { if (own) await ask(); remove(item) }`,
  `async function act() { while (own) { show(item); await ask() } }`,
  `async function act() { try { await ask() } catch { show(item) } }`,
  `async function act() { for await (const one of all) show(one, item) }`,
  `async function act() { await ask(); all.map((one) => show(one, item)) }`,
  `async function act() { await ask(); tell('gone') }`,
  `async function act() { await ask(); done(onclose) }`,
  `const act = () => ask().then((sure) => sure && remove(item))`,
  `const act = () => ask().then(() => { later(() => remove(item)) })`,
  `const act = () => ask().catch(() => show(item))`,
  `const act = () => ask().finally(() => show(item))`,
]
const KEPT = [
  `async function act() { const { id } = item; await ask(); remove(id) }`,
  `async function act() { await remove(item, id) }`,
  `async function act() { if (own) { await ask(); return } remove(item) }`,
  `async function act() { await ask(); own = 1; show(own) }`,
  `async function act() { const asked = item; await ask(); if (asked === item) own = 1 }`,
  `async function act() { await ask(); onclose() }`,
  `const front = () => item\nasync function act() { await ask(); show(front()) }`,
  `const act = () => ask(item).then((said) => show(said))`,
  `async function act() { await ask(); let other: typeof item }`,
  `const act = () => remove(item)`,
]
tester.run('late-props', lateProps as Rule.RuleModule, {
  invalid: [
    ...LATE.map((code) => ({ ...script(code), errors: [{ messageId: 'late' }] })),
    {
      name: 'in the markup',
      code: `<script lang="ts">\n${HEAD}</script>\n<button onclick={async () => { await ask(); remove(item) }}>{item.name}</button>`,
      filename: 'One.svelte',
      errors: [{ messageId: 'late' }],
    },
  ],
  valid: KEPT.map(script),
})
