import { expect, test } from 'vitest'
import { computed } from '../../../../test/effects/runes.svelte'
import { links } from './links.svelte'

test('who was the first to ask for the index of another space hears of its notes', () => {
  links.clear()
  links.spaceOf = (path) => (path.startsWith('/a/') ? '/a' : path.startsWith('/b/') ? '/b' : null)
  void links.build('/a')
  const names = computed(() => links.index('/b/Plan.md').notes.map((one) => one.name))
  expect(names()).toEqual([])
  links.noteSaved('/b/Kit.md', 'see [[Plan]]')
  expect(names()).toEqual(['Kit'])
})
