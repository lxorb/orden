import { answering } from '../../asking/src/api'
import type { Judging } from './classify'
import { judge } from './kinds'

answering((one: Judging) => judge(one.shape, one.base, one.local, one.remote, one.times, one.merged))
