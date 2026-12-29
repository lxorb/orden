import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { startup } from '../../launch/src/api'
import { brandIcon, readIcon } from '../../ui-kit/src/api'
import { Icon } from '../src/api'

test('brand logos are drawn as soon as the part each lies in has come', async () => {
  vi.spyOn(startup, 'turn').mockResolvedValue(undefined)
  const target = document.body.appendChild(document.createElement('div'))
  const logos = ['github', 'zoom', 'no-such-brand'].map((slug) =>
    mount(Icon, { target, props: { icon: readIcon(brandIcon(slug)) } }),
  )
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelectorAll('svg.drawn path')).toHaveLength(2)
  }, 8000)
  await Promise.all(logos.map((one) => unmount(one)))
})
