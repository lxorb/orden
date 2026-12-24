import { vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
providePort('backend.web', { invoke: <T>() => Promise.resolve(0 as T) })
