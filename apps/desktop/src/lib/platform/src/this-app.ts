import { door } from '@orden/markdown/door'
import { invoke } from './tauri'

interface ThisApp {
  manager: string | null
  stuck: boolean
  sandboxBlocked: boolean
  usageHeld: boolean
}
export const thisApp = door(() => invoke<ThisApp>('this_app'))
