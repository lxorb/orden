import './lib/backend-ports'
import { invoke } from './lib/platform/src/api'
import './lib/no-workspace-ports'
import './lib/theme-ports'
import '@orden/themes'
import { mount } from 'svelte'
import { loadQuickAddWindow } from './lib/quick-add/src/api'
import { theme } from './lib/theme/src/api'

const target = document.getElementById('app')
if (!target) throw new Error('quick-add.html has no #app to mount into')
theme.init(false)
const { default: Window } = await loadQuickAddWindow()
export default mount(Window, { target })
void invoke('page_ready').catch(() => undefined)
