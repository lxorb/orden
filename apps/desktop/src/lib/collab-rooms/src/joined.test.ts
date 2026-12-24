import { describe, expect, test } from 'vitest'
import { entering } from '../../../../test/room-sockets'
import { JoinedRoom } from './joined'

class Probe extends JoinedRoom {
  readonly drawn: string[] = []
  protected nobody() {
    this.drawn.push('nobody')
  }
  protected showPresent() {
    this.drawn.push(this.scheme)
  }
}
describe('a joined room', () => {
  test('draws the others again in a scheme that changed, and only then', () => {
    const room = new Probe(entering(), () => ({}) as never)
    room.repaint('dark')
    room.repaint('light')
    room.repaint('light')
    expect(room.drawn).toEqual(['light'])
  })
})
