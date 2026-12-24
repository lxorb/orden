import { answering } from '../../asking/src/api'
import { scrypt } from './scrypt'
import type { Asked } from './scrypt-off'

answering(({ asked }: Asked) => scrypt(...asked))
