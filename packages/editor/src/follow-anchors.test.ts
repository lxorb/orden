// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { linkOpener } from './links'
import { followAnchors } from './wikilink/follow'
import { keptViews } from '../test/views'

const open = keptViews()
function linkIn(place: string, href = 'https://x.test') {
  const links: string[] = []
  const view = new EditorView({
    state: EditorState.create({ extensions: [linkOpener.of((link) => void links.push(link))] }),
    parent: document.body,
  })
  open.push(view)
  const card = document.createElement('div')
  card.className = place
  const anchor = document.createElement('a')
  anchor.setAttribute('href', href)
  anchor.textContent = 'source'
  card.append(anchor)
  document.body.append(card)
  followAnchors(card, () => view)
  return { anchor, links }
}
function press(target: Element): MouseEvent {
  const keys = { bubbles: true, cancelable: true, button: 0 }
  target.dispatchEvent(new MouseEvent('mousedown', keys))
  const click = new MouseEvent('click', keys)
  target.dispatchEvent(click)
  return click
}
describe('links in a hover card', () => {
  test('open through the link opener on a plain click', () => {
    const { anchor, links } = linkIn('cm-tooltip')
    const click = press(anchor)
    expect(links).toEqual(['https://x.test'])
    expect(click.defaultPrevented).toBe(true)
  })
  test('are never followed by the browser, even when they do not open', () => {
    const { anchor, links } = linkIn('cm-tooltip', 'Plan.md')
    const click = press(anchor)
    expect(links).toEqual([])
    expect(click.defaultPrevented).toBe(true)
  })
  test('in an embed open only when asked, as in the note', () => {
    const { anchor, links } = linkIn('cm-content')
    press(anchor)
    expect(links).toEqual([])
  })
})
