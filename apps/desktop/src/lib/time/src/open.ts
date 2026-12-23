import { showTime } from '@orden/contracts'
import { timeOn } from '../../gates/src/api'
import { readSpec, writeSpec } from './spec'

export const openTime = (spec = readSpec('')): boolean => timeOn() && showTime(writeSpec(spec))
