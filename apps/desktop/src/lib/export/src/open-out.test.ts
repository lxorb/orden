import { SpaceRoles } from '../../../../test/roles'
import { expect, test, vi } from 'vitest'
const theirs = new SpaceRoles()

vi.mock('../../workspace/src/api', () => ({
  workspace: {
    get active() {
      return {
        kind: 'canvas',
        doc: '{}',
        name: 'Board.canvas',
        path: '/space/Board.canvas',
        note: { path: '/space/Board.canvas', shared: null },
      }
    },
    placeInFront: '/space/Board.canvas',
    rootAround: () => '/space',
  },
}))
const { openTarget } = await import('./context')
test.each([true, false])('the open document goes out saying whether it is trusted: %s', (trusted) => {
  theirs.clear()
  if (!trusted) theirs.share('/space')
  expect(openTarget()).toEqual({
    kind: 'canvas',
    source: '{}',
    text: '{}',
    name: 'Board.canvas',
    path: '/space/Board.canvas',
    root: '/space',
    trusted,
  })
})
