import { JSDOM } from 'jsdom'
import { expect, test } from 'vitest'
import page from '../../src-tauri/crates/agent-web/src/page.rs?raw'

function rawString(name: string): string {
  const start = page.indexOf(`const ${name}: &str = r"`)
  if (start < 0) throw new Error(`no ${name} in page.rs`)
  const from = page.indexOf('r"', start) + 2
  return page.slice(from, page.indexOf('\n";', from))
}
const FACTS = `function (heard) {${rawString('FIELDS')}${rawString('FACTS_BODY')}}`
const SECRET = 'hunter2-hunter2'
function window(html: string) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://a.example/' })
  return dom.window as unknown as Window & typeof globalThis
}
test("an agent's facts never name a field after what was typed in it", () => {
  const inside = window('<input id="secret" type="password"><input id="card" name="x">')
  const facts = inside.eval(`(${FACTS})`) as (this: Element, heard: unknown[]) => { name: string }
  for (const id of ['secret', 'card']) {
    const field = inside.document.getElementById(id) as HTMLInputElement
    field.value = SECRET
    expect(JSON.stringify(facts.call(field, []))).not.toContain(SECRET)
  }
})
test("an agent's facts still name a button by the words on it", () => {
  const inside = window('<form><input id="go" type="reset" value="Start over"></form>')
  const facts = inside.eval(`(${FACTS})`) as (this: Element, heard: unknown[]) => { name: string }
  const button = inside.document.getElementById('go') as HTMLInputElement
  expect(facts.call(button, []).name).toBe('Start over')
})
test("an agent's facts never name a text field acting as a button after what is in it", () => {
  const inside = window('<input id="field" role="button"><input id="go" type="submit" value="Send">')
  const facts = inside.eval(`(${FACTS})`) as (this: Element, heard: unknown[]) => { name: string }
  const field = inside.document.getElementById('field') as HTMLInputElement
  field.value = SECRET
  expect(JSON.stringify(facts.call(field, []))).not.toContain(SECRET)
  const go = inside.document.getElementById('go') as HTMLInputElement
  expect(facts.call(go, []).name).toBe('Send')
})
