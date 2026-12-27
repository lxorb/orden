import { quietly } from '../../platform/src/api'
import { onceLoaded, pressLoaded } from '@orden/contracts'
import { type Base, pressed, readButtons, type Row } from '@orden/bases'
import { openOutside } from '../../workspace/src/api'
import { writeRow } from './act'
import { clockHere } from './days'

const acting = onceLoaded(() => import('../../automation/src/api').then((one) => one.automationActs()))
export async function pressButton(base: Base, name: string, row: Row): Promise<void> {
  const button = readButtons(base).find((one) => one.name === name)
  if (!button) return
  const press = pressed(button, { title: row.file.basename, ...clockHere() })
  await writeRow(row, { note: press.set })
  if (press.command !== undefined) {
    const { runCommand } = await pressLoaded(acting)
    try {
      await runCommand({ id: press.command }, 'link')
    } catch (error: unknown) {
      quietly(error)
    }
  }
  if (press.open !== undefined) await openOutside(press.open)
}
