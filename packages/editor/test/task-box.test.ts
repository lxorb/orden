// @vitest-environment jsdom
import { expect, test } from 'vitest'
import type { EditorView } from '@codemirror/view'
import { CheckboxWidget } from '../src/live-preview/widgets'

test("a task's box is named for what ticking it means", () => {
  const box = new CheckboxWidget(false).toDOM({} as EditorView).querySelector('input[type="checkbox"]')
  expect(box?.getAttribute('aria-label')).toBe('Done')
})
