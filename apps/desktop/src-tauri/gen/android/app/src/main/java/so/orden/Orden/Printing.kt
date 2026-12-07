package so.orden.Orden

import android.app.Activity
import android.content.Context
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlin.math.abs
import kotlin.math.roundToInt
import org.json.JSONObject

class Printing(private val activity: Activity) {
  private var loading: WebView? = null
  private var held: WebView? = null

  fun print(html: String, paper: String) {
    val attributes = attributesOf(paper)
    val sheet = WebView(activity)
    sheet.settings.javaScriptEnabled = false
    sheet.settings.allowFileAccess = false
    sheet.settings.allowContentAccess = false
    sheet.webViewClient =
      object : WebViewClient() {
        override fun onPageFinished(view: WebView, url: String?) {
          if (loading !== view) return
          loading = null
          held = view
          val name = view.title?.trim()?.takeIf { it.isNotEmpty() && it != "about:blank" } ?: "Orden"
          val printer = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
          printer.print(name, view.createPrintDocumentAdapter(name), attributes)
        }
      }
    loading?.destroy()
    loading = sheet
    sheet.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
  }

  companion object {
    private val KNOWN =
      listOf(
        PrintAttributes.MediaSize.ISO_A3,
        PrintAttributes.MediaSize.ISO_A4,
        PrintAttributes.MediaSize.ISO_A5,
        PrintAttributes.MediaSize.NA_LETTER,
        PrintAttributes.MediaSize.NA_LEGAL,
      )

    fun attributesOf(paper: String): PrintAttributes {
      val read = runCatching { JSONObject(paper) }.getOrNull() ?: return PrintAttributes.Builder().build()
      val wide = (read.optDouble("width") * 1000).roundToInt()
      val tall = (read.optDouble("height") * 1000).roundToInt()
      if (wide <= 0 || tall <= 0) return PrintAttributes.Builder().build()
      val known = KNOWN.firstOrNull { abs(it.widthMils - wide) <= 50 && abs(it.heightMils - tall) <= 50 }
      val size =
        when {
          read.optBoolean("landscape") -> (known ?: PrintAttributes.MediaSize("orden", "Page", wide, tall)).asLandscape()
          known != null -> known.asPortrait()
          else -> PrintAttributes.MediaSize("orden", "Page", wide, tall)
        }
      return PrintAttributes.Builder().setMediaSize(size).build()
    }
  }
}
