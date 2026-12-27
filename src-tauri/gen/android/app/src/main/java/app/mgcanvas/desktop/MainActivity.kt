package app.mgcanvas.desktop

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.MotionEvent
import android.view.View
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

class MainActivity : TauriActivity() {
  private var workbench: WebView? = null
  private var webSafeArea = false
  private var barrelEraser = -1

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    val action = event.actionMasked
    if (action == MotionEvent.ACTION_DOWN) barrelEraser = -1
    val index = event.actionIndex
    if ((action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_POINTER_DOWN) &&
      barrelEraser == -1 && event.getToolType(index) == MotionEvent.TOOL_TYPE_STYLUS &&
      event.isButtonPressed(MotionEvent.BUTTON_STYLUS_PRIMARY)
    ) barrelEraser = event.getPointerId(index)

    val eraserIndex = if (barrelEraser == -1) -1 else event.findPointerIndex(barrelEraser)
    if (action == MotionEvent.ACTION_CANCEL || action == MotionEvent.ACTION_UP ||
      (action == MotionEvent.ACTION_POINTER_UP && index == eraserIndex)
    ) barrelEraser = -1
    if (eraserIndex == -1) return super.dispatchTouchEvent(event)

    // WebView drops the barrel button from touch contacts, but exposes the eraser tool type.
    // Latch the tool at contact and preserve history, pressure and any simultaneous fingers.
    val properties = Array(event.pointerCount) { i ->
      MotionEvent.PointerProperties().also { event.getPointerProperties(i, it) }
    }
    properties[eraserIndex].toolType = MotionEvent.TOOL_TYPE_ERASER
    val coords = Array(event.pointerCount) { MotionEvent.PointerCoords() }
    fun readCoords(sample: Int): Long {
      if (sample == event.historySize) {
        coords.forEachIndexed { i, point -> event.getPointerCoords(i, point) }
        return event.eventTime
      }
      coords.forEachIndexed { i, point -> event.getHistoricalPointerCoords(i, sample, point) }
      return event.getHistoricalEventTime(sample)
    }
    val mapped = MotionEvent.obtain(
      event.downTime, readCoords(0), event.action, event.pointerCount, properties, coords,
      event.metaState, event.buttonState and MotionEvent.BUTTON_STYLUS_PRIMARY.inv(),
      event.xPrecision, event.yPrecision, event.deviceId, event.edgeFlags, event.source, event.flags,
    )
    return try {
      for (sample in 1..event.historySize) mapped.addBatch(readCoords(sample), coords, event.metaState)
      super.dispatchTouchEvent(mapped)
    } finally {
      mapped.recycle()
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    workbench = webView
    if (webSafeArea) {
      WebViewCompat.addWebMessageListener(
        webView, "mgCanvasSystemBars", setOf("https://tauri.localhost")
      ) { _, message, _, isMainFrame, _ ->
        val theme = message.data
        if (isMainFrame && (theme == "light" || theme == "dark")) {
          val controller = WindowCompat.getInsetsController(window, window.decorView)
          controller.isAppearanceLightStatusBars = theme == "light"
          controller.isAppearanceLightNavigationBars = theme == "light"
        }
      }
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    if (BoardDocuments.receive(intent)) {
      workbench?.evaluateJavascript("window.dispatchEvent(new Event('mgcanvas-document'))", null)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    if (savedInstanceState == null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) {
      BoardDocuments.receive(intent)
    }
    // M144 reports system bars and cutouts to CSS even in resized WebViews.
    val webViewMajor = WebView.getCurrentWebViewPackage()?.versionName?.substringBefore('.')?.toIntOrNull() ?: 0
    webSafeArea = webViewMajor >= 144 && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)
    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(Color.rgb(24, 24, 24))
    val ime = WindowInsetsCompat.Type.ime()
    val handledInsets = if (webSafeArea) ime else (
      ime or WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
    )
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val area = insets.getInsets(handledInsets)
      view.updatePadding(left = area.left, top = area.top, right = area.right, bottom = area.bottom)
      WindowInsetsCompat.Builder(insets).setInsets(handledInsets, Insets.NONE).build()
    }
    ViewCompat.requestApplyInsets(content)
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val continueBack = {
          isEnabled = false
          try { onBackPressedDispatcher.onBackPressed() } finally { isEnabled = true }
        }
        val webView = workbench
        if (webView == null) continueBack()
        else webView.evaluateJavascript("window.__MGCANVAS_ANDROID_BACK__?.() ?? false") { handled ->
          if (handled != "true" && !isFinishing && !isDestroyed) continueBack()
        }
      }
    })
  }
}
