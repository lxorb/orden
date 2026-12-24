import { registerSettingsPart } from '@orden/contracts'
import { isDesktop } from '../../platform/src/api'
import { partView } from '../../ui-kit/src/api'

registerSettingsPart({
  section: 'ai',
  card: false,
  shown: () => true,
  places: () =>
    isDesktop
      ? [
          {
            label: 'Agents',
            text: ['MCP', 'orden mcp', 'Claude Code', 'Codex', 'token', 'Create a token'],
          },
        ]
      : [],
  load: async () =>
    partView((await import('./access/Access.svelte')).default, (host) => ({
      ondetail: (open: boolean) => host.detail(open),
    })),
})
