import { expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

vi.mock('../../platform/src/tauri', (original) => machine(original))
const { spaceLinks } = await import('./api')
const { startup } = await import('../../launch/src/api')
void startup.shown()
disk.files
  .set('/space/Start.md', 'See [[Plan]] and [[Later]].')
  .set('/space/Plan.md', '# Plan')
  .set('/other/Later.md', '# Later')
const wiki = (target: string) => ({ kind: 'wikilink' as const, target })
test('a note moved out of the space leaves its links, and one moved in from another space joins them', async () => {
  const links = spaceLinks()
  await links.build('/space')
  expect(links.targetOf('/space/Start.md', wiki('Plan'))).toBe('Plan.md')
  expect(links.targetOf('/space/Start.md', wiki('Later'))).toBeNull()
  await links.follow({
    op: 'moved',
    kind: 'file',
    from: '/space/Plan.md',
    to: '/other/Plan.md',
    root: '/space',
    into: '/other',
  })
  expect(links.targetOf('/space/Start.md', wiki('Plan'))).toBeNull()
  disk.files.set('/space/Later.md', '# Later')
  await links.follow({
    op: 'moved',
    kind: 'file',
    from: '/other/Later.md',
    to: '/space/Later.md',
    root: '/other',
    into: '/space',
  })
  expect(links.targetOf('/space/Start.md', wiki('Later'))).toBe('Later.md')
})
