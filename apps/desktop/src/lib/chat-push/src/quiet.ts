import type { PushQuiet } from '@orden/chats/push'
import { telling } from '../../platform/src/api'

export const tellQuiet = (quiet: PushQuiet): void => telling('pushQuiet')?.(quiet)
