import { SpaceRoles } from '../../../../test/roles'
import { expect, test, vi } from 'vitest'
const theirs = new SpaceRoles()

vi.mock('../../workspace/src/api', () => ({
  workspace: {
    get active() {
      return {
        kind: 'canvas',
        doc: '{"text":"[@Mira](orden://person/ab-12)"}',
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
test.each([true, false])(
  'the open document goes out with names for ids, saying whether it is trusted: %s',
  (trusted) => {
    theirs.clear()
    if (!trusted) theirs.share('/space')
    expect(openTarget()).toEqual({
      kind: 'canvas',
      source: '{"text":"@Mira"}',
      text: '{"text":"@Mira"}',
      name: 'Board.canvas',
      path: '/space/Board.canvas',
      root: '/space',
      trusted,
    })
  },
)
