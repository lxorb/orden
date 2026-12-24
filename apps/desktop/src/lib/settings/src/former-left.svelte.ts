import { quietly } from '../../platform/src/api'
import { door } from '@orden/markdown/door'
import { formerLeftDoor } from '../../launch/src/api'

type Said = Awaited<ReturnType<typeof formerLeftDoor>>['formerLeft']['said']
class Left {
  left = $state<readonly string[]>([])
  said = $state.raw<Said | null>(null)
  private readonly look = door(async () => {
    const { formerLeft } = await formerLeftDoor()
    await formerLeft.look()
    this.left = formerLeft.left
    this.said = formerLeft.said
  })
  ask(): Promise<void> {
    return this.look().catch(quietly)
  }
}
export const leftBehind = new Left()
