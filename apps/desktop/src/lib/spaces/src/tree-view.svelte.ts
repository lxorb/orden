import type { Component } from 'svelte'
import type { Entry } from '@orden/contracts'
import type { TreeHost } from '../../tree/src/api'

export const treeView = $state<{ shown: Component<{ tree: Entry; host?: TreeHost }> | null }>({ shown: null })
