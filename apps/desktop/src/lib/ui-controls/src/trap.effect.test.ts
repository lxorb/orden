import { tick } from 'svelte'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { hang } from '../../ui-kit/src/api'
import { trap } from './api'

const at = (id: string) => document.getElementById(id)!
const now = () => document.activeElement?.id
async function focused(id: string) {
  at(id).focus()
  await tick()
  return now()
}
const open: { destroy?: () => void }[] = []
const opens = (one: { destroy?: () => void }) => {
  open.push(one)
  return () => {
    open.splice(open.indexOf(one), 1)
    one.destroy?.()
  }
}
beforeEach(() => {
  document.body.innerHTML = `
    <main><textarea id="below"></textarea><div id="old"><input id="old-field" /></div>
      <div id="float"><input id="above" /></div></main>
    <div id="dialog" aria-modal="true"><input id="first" data-lands /><input id="second" /></div>
    <ul id="menu" tabindex="-1"></ul>
    <div id="question" aria-modal="true"><button id="yes" data-lands></button></div>
    <div data-notices><button id="undo"></button></div>`
})
afterEach(() => {
  for (const one of open.splice(0).reverse()) one.destroy?.()
})
test('nothing below a dialog takes the keyboard from it, and what asked for it has it once the dialog is gone', async () => {
  opens(hang(at('old'), { at: { left: 0, top: 0, right: 0, bottom: 0 } }))
  const shut = opens(trap(at('dialog')))
  expect(now()).toBe('first')
  expect(await focused('second')).toBe('second')
  expect(await focused('old-field')).toBe('second')
  expect(await focused('undo')).toBe('undo')
  expect(await focused('below')).toBe('second')
  shut()
  expect(now()).toBe('below')
  expect(await focused('above')).toBe('above')
})
test('a layer opened from a dialog has the keyboard, though its field asks before the layer hangs', async () => {
  opens(trap(at('dialog')))
  at('above').focus()
  const shut = opens(hang(at('float'), { at: { left: 0, top: 0, right: 0, bottom: 0 } }))
  await tick()
  expect(now()).toBe('above')
  expect(await focused('below')).toBe('above')
  shut()
  await tick()
  expect(now()).toBe('first')
  expect(await focused('below')).toBe('first')
})
test('a field let go in a dialog stays let go, and one that is gone leaves the keyboard to the dialog', async () => {
  opens(trap(at('dialog')))
  await focused('second')
  at('second').blur()
  await tick()
  expect(document.activeElement).toBe(document.body)
  await focused('second')
  at('second').blur()
  at('second').remove()
  await tick()
  expect(now()).toBe('first')
})
test('a menu over a dialog keeps the keyboard from what lies below the dialog, and gives it back to the dialog', async () => {
  const shutDialog = opens(trap(at('dialog')))
  await focused('second')
  const shut = opens(trap(at('menu')))
  expect(now()).toBe('menu')
  expect(await focused('below')).toBe('menu')
  shut()
  expect(now()).toBe('second')
  shutDialog()
  expect(now()).toBe('below')
})
test('a question over a dialog keeps it from both, and each has it back in turn', async () => {
  const shutDialog = opens(trap(at('dialog')))
  const shut = opens(trap(at('question')))
  expect(await focused('second')).toBe('yes')
  expect(await focused('below')).toBe('yes')
  shut()
  await tick()
  expect(now()).toBe('first')
  shutDialog()
  expect(now()).toBe('below')
})
