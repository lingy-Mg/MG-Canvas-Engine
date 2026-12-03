package app.mgcanvas.desktop

import android.graphics.Color
import android.os.Bundle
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

  override fun onCreate(savedInstanceState: Bundle?) {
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
