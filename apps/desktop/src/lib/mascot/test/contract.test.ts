import { render } from 'svelte/server'
import { expect, test } from 'vitest'
import { Mascot } from '../src/api'

test('draws a face, hidden from screen readers unless it has a name', () => {
  const quiet = render(Mascot, { props: { mood: 'happy' } }).body
  expect(quiet).toContain('<path')
  expect(quiet).toContain('aria-hidden="true"')
  const named = render(Mascot, { props: { mood: 'crying', label: 'Import failed', size: 56 } }).body
  expect(named).toContain('role="img"')
  expect(named).toContain('aria-label="Import failed"')
  expect(named).toContain('font-size: 56px')
})
