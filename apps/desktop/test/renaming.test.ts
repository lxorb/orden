import { render } from 'svelte/server'
import { expect, test } from 'vitest'
import NameField from '../src/lib/sidebar/src/NameField.svelte'

test.each([
  ['Plan', undefined],
  ['', undefined],
  ['Work/Plan', 'A name cannot hold a slash'],
  ['Beta', 'That name is taken'],
])('the field that renames says why "%s" cannot be written: %s', (value, why) => {
  const { body } = render(NameField, {
    props: {
      of: null,
      value,
      extension: '.md',
      taken: ['Beta.md'],
      oncommit: () => undefined,
      oncancel: () => undefined,
    },
  })
  expect(body.includes('orden-bubble')).toBe(why !== undefined)
  if (why) expect(body).toContain(why)
})
