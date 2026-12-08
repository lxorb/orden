package so.orden.Orden

import android.view.MotionEvent

object PenButton {
  const val STYLUS = 2
  const val ERASER = 4
  const val BARREL = 0x20 or 0x40
  const val BUTTON_PRESS = 11
  const val BUTTON_RELEASE = 12

  @Volatile var side = false
    private set

  fun rubs(tool: Int, buttons: Int): Boolean = tool == STYLUS && buttons and BARREL != 0

  fun toolFor(tool: Int, buttons: Int): Int = if (rubs(tool, buttons)) ERASER else tool

  fun sideFor(was: Boolean, tool: Int, buttons: Int): Boolean =
    if (rubs(tool, buttons)) true else if (tool == ERASER) false else was

  fun buttonsFor(buttons: Int): Int = buttons and BARREL.inv()

  fun swallowed(action: Int, button: Int): Boolean =
    (action == BUTTON_PRESS || action == BUTTON_RELEASE) && button != 0 && button and BARREL.inv() == 0

  fun erasing(event: MotionEvent): MotionEvent? {
    val count = event.pointerCount
    val buttons = event.buttonState
    side = (0 until count).fold(side) { was, at -> sideFor(was, event.getToolType(at), buttons) }
    if ((0 until count).none { rubs(event.getToolType(it), buttons) }) return null
    val tools =
      Array(count) { at ->
        MotionEvent.PointerProperties().also {
          event.getPointerProperties(at, it)
          it.toolType = toolFor(it.toolType, buttons)
        }
      }
    fun at(past: Int) =
      Array(count) { one ->
        MotionEvent.PointerCoords().also {
          if (past < 0) event.getPointerCoords(one, it) else event.getHistoricalPointerCoords(one, past, it)
        }
      }
    val history = event.historySize
    val copy =
      MotionEvent.obtain(
        event.downTime,
        if (history > 0) event.getHistoricalEventTime(0) else event.eventTime,
        event.action,
        count,
        tools,
        at(if (history > 0) 0 else -1),
        event.metaState,
        buttonsFor(buttons),
        event.xPrecision,
        event.yPrecision,
        event.deviceId,
        event.edgeFlags,
        event.source,
        event.flags,
      )
    for (past in 1 until history) copy.addBatch(event.getHistoricalEventTime(past), at(past), event.metaState)
    if (history > 0) copy.addBatch(event.eventTime, at(-1), event.metaState)
    return copy
  }
}
