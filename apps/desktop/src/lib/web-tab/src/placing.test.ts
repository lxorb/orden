import { describe, expect, test } from 'vitest'
import { ALL, awayFrom, type Cut, type Over, placementOf, type Standing, watchOf } from './placing'

const pane = { x: 40, y: 30, width: 800, height: 600 }
const cut: Cut = { all: false, hollows: [{ x: 10, y: 10, width: 100, height: 100, radius: 8 }] }
const wider: Cut = { all: false, hollows: [{ x: 0, y: 0, width: 120, height: 120, radius: 18 }] }
const COVERS: Record<string, Over> = {
  nothing: { cut: null, shaded: null, frame: null },
  shadow: { cut: null, shaded: wider, frame: null },
  layer: { cut, shaded: wider, frame: null },
  shade: { cut, shaded: ALL, frame: null },
  scrim: { cut: ALL, shaded: ALL, frame: null },
}
const both = [false, true]
const states: Standing[] = Object.values(COVERS).flatMap((over) =>
  both.flatMap((blank) =>
    both.flatMap((onScreen) =>
      both.flatMap((lent) =>
        both.flatMap((still) =>
          both.flatMap((dozing) =>
            both.flatMap((grounded) =>
              (['cut', 'hollows'] as const).map((layering) => ({
                room: { ...over, pane },
                blank,
                onScreen,
                lent,
                still,
                dozing,
                grounded,
                layering,
              })),
            ),
          ),
        ),
      ),
    ),
  ),
)
describe('where a page stands, in every state it can be in', () => {
  test('a page that has painted nothing, or has no pane, is not moved from where it was built', () => {
    for (const one of states) expect(placementOf({ ...one, room: null })).toBeNull()
    for (const one of states.filter((each) => each.blank)) expect(placementOf(one)).toBeNull()
  })
  const drawn = states.filter((one) => !one.blank)
  test('only a page on screen is ever seen in its pane, whoever else is using it', () => {
    for (const one of drawn.filter((each) => !each.onScreen)) {
      expect(placementOf(one)).toEqual(
        one.lent ? awayFrom(pane) : { pane, visible: false, away: false, frame: null, cut: null },
      )
    }
  })
  test('a page on screen is never over what covers it, and gives way whole to a scrim or the overview', () => {
    for (const one of drawn.filter((each) => each.onScreen)) {
      const said = placementOf(one)
      const covered = one.still || one.room?.cut?.all === true
      if (covered && one.dozing && !one.lent) expect(said?.visible).toBe(false)
      else if (covered && one.layering === 'hollows') expect(said).toEqual(awayFrom(pane))
      else {
        expect(said).toMatchObject({ pane, visible: true, away: false })
        const lies = one.grounded && !one.room?.shaded?.all
        expect(said?.cut).toEqual(covered ? ALL : lies ? one.room?.shaded : one.room?.cut)
      }
    }
  })
  test('its drawing is followed only while something covers it and it is not held still', () => {
    for (const one of drawn) {
      const open = one.onScreen && !one.still && one.room?.shaded
      expect(watchOf(one)).toBe(!open ? 'none' : open.all ? 'half' : 'sharp')
    }
  })
})
