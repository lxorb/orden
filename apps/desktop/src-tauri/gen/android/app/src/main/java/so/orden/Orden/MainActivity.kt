package so.orden.Orden

import android.Manifest
import android.content.ActivityNotFoundException
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.util.Base64
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.security.MessageDigest
import java.util.UUID
import org.json.JSONObject

class MainActivity : TauriActivity() {
  companion object {
    const val EXTRA_COMMAND = "so.orden.Orden.command"

    const val EXTRA_OPEN = "so.orden.Orden.open"

    const val EXTRA_TICK = "so.orden.Orden.tick"
    const val EXTRA_TICK_OCCURRENCE = "so.orden.Orden.tick.occurrence"

    const val EXTRA_LINK = "so.orden.Orden.link"

    const val EXTRA_TRACK = "so.orden.Orden.track"

    private const val EXTRA_READ = "so.orden.Orden.read"

    private const val EXTRA_SEAL = "so.orden.Orden.seal"
    private const val SEALS = "orden-seal"

    @Synchronized
    private fun seal(context: Context): String {
      val prefs = context.getSharedPreferences(SEALS, Context.MODE_PRIVATE)
      prefs.getString(SEALS, null)?.let { return it }
      val made = UUID.randomUUID().toString()
      prefs.edit().putString(SEALS, made).commit()
      return made
    }

    fun sealed(context: Context, intent: Intent): Intent =
      intent.putExtra(EXTRA_SEAL, seal(context))

    private fun sealedBy(context: Context, intent: Intent): Boolean {
      val said = intent.getStringExtra(EXTRA_SEAL) ?: return false
      return MessageDigest.isEqual(said.toByteArray(), seal(context).toByteArray())
    }

    private const val MICROPHONE = 0x6d69

    @Volatile private var live: java.lang.ref.WeakReference<MainActivity>? = null

    fun told(script: String) {
      live?.get()?.tell(script)
    }

  }

  @Volatile private var edges = "{\"top\":0,\"right\":0,\"bottom\":0,\"left\":0,\"keyboard\":0,\"height\":0}"

  @Volatile private var command = ""
  @Volatile private var opening = ""
  @Volatile private var link = ""
  private var drawn = false

  private var page: WebView? = null

  private val frame: String = UUID.randomUUID().toString()

  private val dictation by lazy { Dictation(this) }

  private val printing by lazy { Printing(this) }

  private var handing: ByteArray? = null

  private val saving =
    registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
      val bytes = handing
      handing = null
      val target = result.data?.data
      val saved =
        result.resultCode == RESULT_OK && target != null && bytes != null &&
          runCatching { contentResolver.openOutputStream(target, "wt")?.use { it.write(bytes) } != null }
            .getOrDefault(false)
      tell("window.__ordenHandedOut?.($saved)")
    }

  private fun saveAs(name: String, mime: String, bytes: ByteArray) {
    handing = bytes
    val asking =
      Intent(Intent.ACTION_CREATE_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType(mime)
        .putExtra(Intent.EXTRA_TITLE, name)
    try {
      saving.launch(asking)
    } catch (gone: ActivityNotFoundException) {
      handing = null
      tell("window.__ordenHandedOut?.(false)")
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)
    live = java.lang.ref.WeakReference(this)

    val fresh = savedInstanceState == null &&
      ((intent?.flags ?: 0) and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0
    if (fresh) read(intent)
    PushSource.start(this)
    Reminders.turn(this)
    registerReceiver(screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF))
  }

  private val screenOff =
    object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) = tell("dispatchEvent(new Event('orden-left'))")
    }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (read(intent)) tell("window.__ordenHanded?.()")
  }

  @Deprecated("Deprecated in Java")
  @Suppress("MissingSuperCall")
  override fun onBackPressed() {
    val webView = page
    if (webView == null) moveTaskToBack(true)
    else webView.evaluateJavascript("window.__ordenBack?.()") { closed -> if (closed != "true") moveTaskToBack(true) }
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean = penned(event) { super.dispatchTouchEvent(it) }

  override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
    if (PenButton.swallowed(event.actionMasked, event.actionButton)) return true
    return penned(event) { super.dispatchGenericMotionEvent(it) }
  }

  private inline fun penned(event: MotionEvent, pass: (MotionEvent) -> Boolean): Boolean {
    val rubbing = PenButton.erasing(event) ?: return pass(event)
    try {
      return pass(rubbing)
    } finally {
      rubbing.recycle()
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    page?.settings?.textZoom = TextSize.zoom(newConfig.fontScale, BuildConfig.ORDEN_TEXT_FOLLOWS)
  }

  override fun onDestroy() {
    if (live?.get() === this) live = null
    unregisterReceiver(screenOff)
    super.onDestroy()
    page?.let {
      (it.parent as? ViewGroup)?.removeView(it)
      it.destroy()
    }
    page = null
  }

  private fun read(intent: Intent?): Boolean {
    if (intent == null || intent.getBooleanExtra(EXTRA_READ, false)) return false
    intent.putExtra(EXTRA_READ, true)

    val ours = sealedBy(this, intent)
    val asked = if (ours) intent.getStringExtra(EXTRA_COMMAND) ?: "" else ""
    val note = if (ours) intent.getStringExtra(EXTRA_OPEN) ?: "" else ""
    val tick = if (ours) intent.getStringExtra(EXTRA_TICK) ?: "" else ""
    if (asked.isNotEmpty()) command = asked
    if (note.isNotEmpty()) opening = note
    if (tick.isNotEmpty()) Reminders.pressed(this, "done", tick, intent.getStringExtra(EXTRA_TICK_OCCURRENCE))

    val linked = if (ours) intent.getStringExtra(EXTRA_LINK) ?: "" else ""
    if (linked.isNotEmpty()) {
      link = linked
      ChatNotes.answered(this, intent, linked)
    }

    if (ours) {
      Reminders.carried(intent)?.let {
        Reminders.pressed(this, "open", it.path, it.hash)
      }
      intent.getStringExtra(EXTRA_TRACK)?.let { Track.pressed(this, it) }
    }

    val shared = Shared.take(this, intent)
    return shared || asked.isNotEmpty() || note.isNotEmpty() || tick.isNotEmpty() || linked.isNotEmpty()
  }

  override fun onWebViewCreate(webView: WebView) {
    page = webView
    webView.addJavascriptInterface(Bridge(), "__ORDEN_SYSTEM__")
    webView.settings.textZoom =
      TextSize.zoom(resources.configuration.fontScale, BuildConfig.ORDEN_TEXT_FOLLOWS)

    ViewCompat.setOnApplyWindowInsetsListener(webView) { _: View, insets: WindowInsetsCompat ->
      measure(webView, insets)
      insets
    }
    webView.addOnLayoutChangeListener { _, _, top, _, bottom, _, oldTop, _, oldBottom ->
      if (top != oldTop || bottom != oldBottom) {
        ViewCompat.getRootWindowInsets(webView)?.let { measure(webView, it) }
      }
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      webView.isAutoHandwritingEnabled = false
    }
  }

  private fun measure(webView: WebView, insets: WindowInsetsCompat) {
    val keys = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
    val bars =
      insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
    val gestures = insets.getInsets(WindowInsetsCompat.Type.mandatorySystemGestures())
    val place = IntArray(2).also { webView.getLocationInWindow(it) }
    val below = maxOf(0, webView.rootView.height - place[1] - webView.height)
    val density = webView.resources.displayMetrics.density
    fun css(pixels: Int) = (pixels / density).toInt()

    edges =
      "{\"top\":${css(bars.top)},\"right\":${css(bars.right)}," +
        "\"bottom\":${css(maxOf(0, maxOf(bars.bottom, gestures.bottom) - keys))},\"left\":${css(bars.left)}," +
        "\"keyboard\":${css(maxOf(0, keys - below))},\"height\":${css(webView.height)}}"
    webView.evaluateJavascript("window.__ordenInsets?.()", null)
  }

  private val secrets: SharedPreferences by lazy {
    EncryptedSharedPreferences.create(
      this,
      "orden-secrets",
      MasterKey.Builder(this).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
      EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
      EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )
  }

  private fun tell(script: String) {
    val webView = page ?: return
    webView.post { webView.evaluateJavascript(script, null) }
  }

  fun heard(json: String) {
    tell("window.__ordenHeard?.(${JSONObject.quote(json)})")
  }

  private fun ownerAsks(): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
      getSystemService(KeyguardManager::class.java)?.isDeviceSecure == true

  private fun owned(yes: Boolean) {
    tell("window.__ordenOwner?.('${if (yes) "yes" else "no"}')")
  }

  @Suppress("DEPRECATION")
  private fun askOwner(reason: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || !ownerAsks()) return owned(false)
    val prompt = BiometricPrompt.Builder(this).setTitle(reason)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      prompt.setAllowedAuthenticators(
        BiometricManager.Authenticators.BIOMETRIC_WEAK or
          BiometricManager.Authenticators.DEVICE_CREDENTIAL
      )
    } else {
      prompt.setDeviceCredentialAllowed(true)
    }
    prompt
      .build()
      .authenticate(
        CancellationSignal(),
        mainExecutor,
        object : BiometricPrompt.AuthenticationCallback() {
          override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
            owned(true)
          }

          override fun onAuthenticationError(code: Int, message: CharSequence) {
            owned(false)
          }
        },
      )
  }

  fun askForTheMicrophone() {
    runOnUiThread { requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), MICROPHONE) }
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray,
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode != MICROPHONE) return

    val granted =
      grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
    dictation.allowedNow(granted)
  }

  private inner class Bridge {
    @JavascriptInterface fun insets(): String = edges

    @JavascriptInterface
    fun penSide(said: String): Boolean = said == frame && PenButton.side

    @JavascriptInterface
    fun drawn() {
      runOnUiThread {
        if (!drawn) {
          drawn = true
          reportFullyDrawn()
        }
      }
    }

    @JavascriptInterface
    fun askForTheFrame() {
      tell("window.__ordenFrame?.(${JSONObject.quote(frame)})")
    }

    @JavascriptInterface
    fun secretRead(said: String, name: String): String? =
      if (said == frame) secrets.getString(name, null) else null

    @JavascriptInterface
    fun secretWrite(said: String, name: String, secret: String) {
      if (said != frame) return
      secrets.edit().putString(name, secret).apply()
    }

    @JavascriptInterface
    fun secretForget(said: String, name: String) {
      if (said != frame) return
      secrets.edit().remove(name).apply()
    }

    @JavascriptInterface
    fun bars(dark: Boolean) {
      val window = this@MainActivity.window
      window.decorView.post {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = !dark
        controller.isAppearanceLightNavigationBars = !dark
      }
    }

    @JavascriptInterface
    fun handed(said: String): String {
      if (said != frame) return ""
      val json = JSONObject()
      json.put("command", command)
      json.put("open", opening)
      json.put("link", link)
      link = ""
      command = ""
      opening = ""
      return json.toString()
    }

    @JavascriptInterface
    fun shared(said: String): String =
      if (said == frame && Shared.waiting) Shared.json() else ""

    @JavascriptInterface
    fun sharedBytes(said: String, at: Int, offset: Int, length: Int): String =
      if (said == frame) Shared.bytes(at, offset, length) else ""

    @JavascriptInterface
    fun sharedDone(said: String) {
      if (said == frame) Shared.clear(this@MainActivity)
    }

    @JavascriptInterface
    fun widgets(said: String, json: String) {
      if (said == frame) WidgetNotes.write(this@MainActivity, json)
    }

    @JavascriptInterface fun dictates(): Boolean = dictation.available()

    @JavascriptInterface
    fun listen(said: String, on: Boolean): Boolean = said == frame && dictation.listen(on)

    @JavascriptInterface
    fun reminders(said: String, json: String) {
      if (said == frame) Reminders.set(this@MainActivity, json)
    }

    @JavascriptInterface
    fun presses(said: String): String =
      if (said == frame) Reminders.presses(this@MainActivity) else "[]"

    @JavascriptInterface
    fun pressTaken(said: String, press: String) {
      if (said == frame) Reminders.pressTaken(this@MainActivity, press)
    }

    @JavascriptInterface
    fun ownerCan(said: String): Boolean = said == frame && ownerAsks()

    @JavascriptInterface
    fun ownerCheck(said: String, reason: String) {
      if (said == frame) runOnUiThread { askOwner(reason.take(200)) } else owned(false)
    }

    @JavascriptInterface fun exactAlarms(): Boolean = Reminders.exact(this@MainActivity)

    @JavascriptInterface
    fun askExactAlarms() {
      Reminders.openExactSwitch(this@MainActivity)
    }

    @JavascriptInterface
    fun pushToken(said: String): String {
      if (said != frame) return ""
      Showing.askOnce(this@MainActivity)
      return ChatNotes.token(this@MainActivity)
    }

    @JavascriptInterface
    fun pushClear(said: String, chat: String) {
      if (said == frame) ChatNotes.clear(this@MainActivity, chat)
    }

    @JavascriptInterface
    fun pushClearAll(said: String) {
      if (said == frame) ChatNotes.clearAll(this@MainActivity)
    }

    @JavascriptInterface
    fun pushQuiet(said: String, json: String) {
      if (said == frame) ChatNotes.quiet(this@MainActivity, json)
    }

    @JavascriptInterface
    fun pushReads(said: String): String =
      if (said == frame) ChatNotes.reads(this@MainActivity) else "[]"

    @JavascriptInterface
    fun pushReadTaken(said: String, read: String) {
      if (said == frame) ChatNotes.readTaken(this@MainActivity, read)
    }

    @JavascriptInterface
    fun replies(said: String): String =
      if (said == frame) ChatNotes.replies(this@MainActivity) else "[]"

    @JavascriptInterface
    fun replyTaken(said: String, id: String) {
      if (said == frame) ChatNotes.replyTaken(this@MainActivity, id)
    }

    @JavascriptInterface
    fun trackState(said: String, json: String) {
      if (said == frame) Track.set(this@MainActivity, json)
    }

    @JavascriptInterface
    fun trackAsked(said: String): String =
      if (said == frame) Track.asked(this@MainActivity) else "[]"

    @JavascriptInterface
    fun trackTaken(said: String, press: String) {
      if (said == frame) Track.taken(this@MainActivity, press)
    }

    @JavascriptInterface
    fun handOut(said: String, name: String, mime: String, base64: String): Boolean {
      if (said != frame) return false
      val bytes = runCatching { Base64.decode(base64, Base64.DEFAULT) }.getOrNull() ?: return false
      runOnUiThread { saveAs(name.take(120), mime, bytes) }
      return true
    }

    @JavascriptInterface
    fun printOut(said: String, html: String, paper: String): Boolean {
      if (said != frame) return false
      runOnUiThread { printing.print(html, paper) }
      return true
    }
  }
}
