import { providePort } from '@orden/contracts'

providePort('writes.gate', { refuses: () => null, holdsSpaceAt: () => false })
