<script lang="ts">
  import { accentColour, theme } from '../../theme/src/api'
  import { type SessionState, STATES } from '../../ai-providers/src/api'

  const { state }: { state: SessionState } = $props()
</script>

<svg
  class="state"
  class:turning={state === 'running'}
  viewBox="0 0 13 13"
  style:color={accentColour(STATES[state].colour, theme.current)}
  aria-hidden="true"><title>{STATES[state].word}</title><path d={STATES[state].mark} /></svg
>

<style>
  .state {
    flex: none;
    width: var(--icon-sm);
    height: var(--icon-sm);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .turning {
    animation: turn 1s linear infinite;
  }
  @media (prefers-reduced-motion: reduce) {
    .turning {
      animation: none;
    }
  }
  @keyframes turn {
    to {
      rotate: 1turn;
    }
  }
</style>
