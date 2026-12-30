import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { expect, onTestFinished, test, vi } from 'vitest'
import { overlays, SideColumn } from '../src/api'

function column(how: { open: boolean; over: boolean; peek?: boolean }) {
  const target = document.body.appendChild(document.createElement('div'))
  const onclose = vi.fn()
  const children = createRawSnippet(() => ({ render: () => '<button>Row</button>' }))
  const made = mount(SideColumn, { target, props: { label: 'Files', ...how, onclose, children } })
  flushSync()
  onTestFinished(() => {
    void unmount(made)
    target.remove()
  })
  const box = target.querySelector<HTMLElement>('.column')
  return { shut: box?.inert, covers: box?.querySelector('aside')?.getAttribute('data-covers'), onclose }
}
test('a sidebar beside the page can be used, covers nothing and is no layer', () => {
  expect(column({ open: true, over: false })).toMatchObject({ shut: false, covers: null })
  expect(overlays.depth).toBe(0)
})
test('a sidebar that is shut can not be used and covers nothing', () => {
  expect(column({ open: false, over: false })).toMatchObject({ shut: true, covers: null })
})
test('the window’s edge that keeps the peek out is cut from a web page with it', () => {
  expect(column({ open: false, over: false, peek: true })).toMatchObject({ shut: false, covers: 'edge' })
})
test('a sidebar over the page can be used, leaves the keyboard where it is, and Escape closes it', () => {
  const { onclose, ...drawn } = column({ open: true, over: true })
  expect(drawn).toEqual({ shut: false, covers: 'edge' })
  expect([overlays.depth, overlays.keyed]).toEqual([1, 0])
  overlays.escape()
  expect(onclose).toHaveBeenCalledTimes(1)
})
