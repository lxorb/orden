<script lang="ts">
  import { untrack } from 'svelte'
  import { hexOfHsv, type Hsv, hsvOf, typedHex, within } from './colour-pick'

  const {
    colour,
    oninput,
    onchange,
  }: { colour: string; oninput?: (hex: string) => void; onchange: (hex: string) => void } = $props()
  const STEP = 0.02
  const HUE_STEP = 4
  let held = $state<Hsv>(untrack(() => hsvOf(colour) ?? { hue: 250, saturation: 0.65, value: 1 }))
  const hex = $derived(hexOfHsv(held))
  let typing = $state<string | null>(null)
  $effect(() => {
    const said = hsvOf(colour)
    if (!said || hexOfHsv(said) === untrack(() => hex)) return
    held = said.saturation && said.value ? said : { ...said, hue: untrack(() => held.hue) }
  })
  function move(next: Hsv) {
    held = next
    oninput?.(hexOfHsv(next))
  }
  function settle() {
    onchange(hex)
  }
  function dragged(event: PointerEvent, read: (box: DOMRect, x: number, y: number) => Hsv) {
    const area = event.currentTarget
    if (!(area instanceof HTMLElement)) return
    const box = area.getBoundingClientRect()
    move(read(box, event.clientX, event.clientY))
  }
  const onArea = (box: DOMRect, x: number, y: number): Hsv => ({
    hue: held.hue,
    saturation: within((x - box.left) / box.width),
    value: within(1 - (y - box.top) / box.height),
  })
  const onHue = (box: DOMRect, x: number): Hsv => ({ ...held, hue: within((x - box.left) / box.width) * 359.9 })
  function grab(event: PointerEvent, read: (box: DOMRect, x: number, y: number) => Hsv) {
    if (event.button !== 0) return
    const area = event.currentTarget
    if (area instanceof HTMLElement) area.setPointerCapture(event.pointerId)
    dragged(event, read)
  }
  function carry(event: PointerEvent, read: (box: DOMRect, x: number, y: number) => Hsv) {
    const area = event.currentTarget
    if (area instanceof HTMLElement && area.hasPointerCapture(event.pointerId)) dragged(event, read)
  }
  function letGo(event: PointerEvent) {
    const area = event.currentTarget
    if (!(area instanceof HTMLElement) || !area.hasPointerCapture(event.pointerId)) return
    area.releasePointerCapture(event.pointerId)
    settle()
  }
  function areaKey(event: KeyboardEvent) {
    const by = event.shiftKey ? STEP * 5 : STEP
    const shifts: Record<string, [number, number]> = {
      ArrowLeft: [-by, 0],
      ArrowRight: [by, 0],
      ArrowUp: [0, by],
      ArrowDown: [0, -by],
    }
    const shift = shifts[event.key]
    if (!shift) return
    event.preventDefault()
    move({ ...held, saturation: within(held.saturation + shift[0]), value: within(held.value + shift[1]) })
    settle()
  }
  function hueKey(event: KeyboardEvent) {
    const by = (event.shiftKey ? 5 : 1) * HUE_STEP
    const shift =
      event.key === 'ArrowLeft' || event.key === 'ArrowDown'
        ? -by
        : event.key === 'ArrowRight' || event.key === 'ArrowUp'
          ? by
          : 0
    if (!shift) return
    event.preventDefault()
    move({ ...held, hue: within(held.hue + shift, 0, 359.9) })
    settle()
  }
  function typed(text: string) {
    typing = text
    const found = typedHex(text)
    const said = found ? hsvOf(found) : null
    if (said) move(said)
  }
  function leaveTyping() {
    if (typing !== null && typedHex(typing)) settle()
    typing = null
  }
</script>

<div class="picker" style:--hue={held.hue} style:--picked={hex}>
  <div
    class="area"
    role="slider"
    tabindex="0"
    aria-label="Shade"
    aria-valuetext={hex}
    aria-valuenow={Math.round(held.saturation * 100)}
    onpointerdown={(event) => grab(event, onArea)}
    onpointermove={(event) => carry(event, onArea)}
    onpointerup={letGo}
    onpointercancel={letGo}
    onkeydown={areaKey}
  >
    <span class="thumb" style:left="{held.saturation * 100}%" style:top="{(1 - held.value) * 100}%"></span>
  </div>
  <div
    class="hue"
    role="slider"
    tabindex="0"
    aria-label="Hue"
    aria-valuemin={0}
    aria-valuemax={360}
    aria-valuenow={Math.round(held.hue)}
    onpointerdown={(event) => grab(event, onHue)}
    onpointermove={(event) => carry(event, onHue)}
    onpointerup={letGo}
    onpointercancel={letGo}
    onkeydown={hueKey}
  >
    <span class="thumb" style:left="{(held.hue / 360) * 100}%"></span>
  </div>
  <div class="row">
    <span class="chosen"></span>
    <input
      class="code"
      aria-label="Hex"
      spellcheck="false"
      autocomplete="off"
      maxlength="7"
      value={typing ?? hex}
      oninput={(event) => typed(event.currentTarget.value)}
      onkeydown={(event) => {
        if (event.key === 'Enter') leaveTyping()
      }}
      onblur={leaveTyping}
    />
  </div>
</div>

<style>
  .picker {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: 100%;
    min-width: 0;
  }
  .area {
    position: relative;
    height: 132px;
    border-radius: var(--radius-md);
    background: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(var(--hue) 100% 50%));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 18%, transparent);
    touch-action: none;
    cursor: crosshair;
    outline: none;
  }
  .hue {
    position: relative;
    height: 14px;
    border-radius: 7px;
    background: linear-gradient(to right, #f00 0%, #ff0 16.7%, #0f0 33.3%, #0ff 50%, #00f 66.7%, #f0f 83.3%, #f00 100%);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 18%, transparent);
    touch-action: none;
    cursor: default;
    outline: none;
  }
  .area:focus-visible,
  .hue:focus-visible {
    box-shadow: 0 0 0 2px var(--accent);
  }
  .thumb {
    position: absolute;
    width: 14px;
    height: 14px;
    translate: -50% -50%;
    border-radius: 50%;
    background: var(--picked);
    box-shadow:
      0 0 0 2px #fff,
      0 0 0 3px rgb(0 0 0 / 0.35),
      0 1px 4px rgb(0 0 0 / 0.3);
    pointer-events: none;
  }
  .hue .thumb {
    top: 50%;
    background: hsl(var(--hue) 100% 50%);
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .chosen {
    flex: none;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: var(--picked);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 28%, transparent);
  }
  .code {
    flex: 1;
    min-width: 0;
    height: 30px;
    padding: 0 var(--space-2);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    text-transform: lowercase;
  }
  .code:focus {
    outline: none;
    border-color: var(--accent);
  }
  :global([data-touch]) .area {
    height: 168px;
  }
  :global([data-touch]) .hue {
    height: 24px;
    border-radius: 12px;
  }
  :global([data-touch]) .thumb {
    width: 22px;
    height: 22px;
  }
  :global([data-touch]) .code {
    height: var(--touch-target);
    font-size: var(--touch-text);
  }
</style>
