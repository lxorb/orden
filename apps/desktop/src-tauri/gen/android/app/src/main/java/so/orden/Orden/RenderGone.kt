package so.orden.Orden

import android.app.Activity
import android.os.SystemClock
import android.util.Log
import android.view.ViewGroup
import android.webkit.WebView

object RenderGone {
  const val MOST = 3

  const val WITHIN_MS = 60_000L

  private var deaths = emptyList<Long>()

  fun counted(held: List<Long>, now: Long): List<Long> = held.filter { now - it < WITHIN_MS } + now

  fun givesUp(deaths: List<Long>): Boolean = deaths.size > MOST

  @Synchronized
  fun gone(view: WebView): Boolean {
    deaths = counted(deaths, SystemClock.elapsedRealtime())
    val activity = view.context as? Activity
    if (givesUp(deaths) || activity == null) {
      Log.e("Orden", "the page's render process died ${deaths.size} times within a minute; the app ends")
      return false
    }
    Log.w("Orden", "the page's render process is gone; the page is drawn again")
    (view.parent as? ViewGroup)?.removeView(view)
    view.destroy()
    activity.recreate()
    return true
  }
}
