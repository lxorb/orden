package so.orden.Orden

import android.app.Activity
import android.content.Context
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebView
import android.webkit.WebViewClient

class Printing(private val activity: Activity) {
  private var loading: WebView? = null
  private var held: WebView? = null

  fun print(html: String) {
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
          printer.print(name, view.createPrintDocumentAdapter(name), PrintAttributes.Builder().build())
        }
      }
    loading?.destroy()
    loading = sheet
    sheet.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
  }
}
