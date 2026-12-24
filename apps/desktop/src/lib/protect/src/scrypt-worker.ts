import { scrypt } from './scrypt'
import type { Asked } from './scrypt-off'

self.onmessage = ({ data }: MessageEvent<Asked>) => self.postMessage(scrypt(...data))
