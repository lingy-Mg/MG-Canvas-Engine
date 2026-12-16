package app.mgcanvas.desktop

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.result.ActivityResult
import androidx.annotation.Keep
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread

@Keep
@InvokeArg
class SaveRequest {
  lateinit var path: String
  lateinit var name: String
  lateinit var mime: String
}

@Keep
@InvokeArg
class StickyLinkRequest {
  lateinit var url: String
}

@Keep
@InvokeArg
class ClipboardRequest {
  var text: String? = null
  var html: String? = null
}

@Keep
@TauriPlugin
class AndroidFiles(private val activity: Activity) : Plugin(activity) {
  @Command
  fun openStickyLink(invoke: Invoke) {
    activity.runOnUiThread {
      try {
        val uri = Uri.parse(invoke.parseArgs(StickyLinkRequest::class.java).url)
        if (!activity.hasWindowFocus() || uri.scheme !in listOf("http", "https") || uri.host.isNullOrBlank()) {
          invoke.reject("无法打开便签链接。")
          return@runOnUiThread
        }
        activity.startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        invoke.resolve(JSObject())
      } catch (_: Exception) {
        invoke.reject("无法打开默认浏览器。")
      }
    }
  }

  @Command
  fun clipboard(invoke: Invoke) {
    activity.runOnUiThread {
      try {
        if (!activity.hasWindowFocus()) {
          invoke.reject("请在图个明白位于前台时使用剪贴板。")
          return@runOnUiThread
        }
        val args = invoke.parseArgs(ClipboardRequest::class.java)
        val clipboard = activity.getSystemService(ClipboardManager::class.java)
        val text = args.text
        if (text != null) {
          val html = args.html
          clipboard.setPrimaryClip(if (html == null) ClipData.newPlainText("图个明白", text)
                                   else ClipData.newHtmlText("图个明白", text, html))
          invoke.resolve(JSObject())
        } else {
          val clip = clipboard.primaryClip
          val item = if (clip != null && clip.itemCount > 0) clip.getItemAt(0) else null
          val text = item?.text?.toString()
          val html = item?.htmlText
          if ((text?.length ?: 0) + (html?.length ?: 0) > 256 * 1024) {
            invoke.reject("剪贴板内容过大，请通过文件导入。")
          } else {
            invoke.resolve(JSObject().put("text", text).put("html", html))
          }
        }
      } catch (_: Exception) {
        invoke.reject("无法访问安卓剪贴板。")
      }
    }
  }

  @Command
  fun saveFile(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(SaveRequest::class.java)
      val picker = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = args.mime
        putExtra(Intent.EXTRA_TITLE, args.name)
      }
      startActivityForResult(invoke, picker, "saveFileResult")
    } catch (_: Exception) {
      invoke.reject("无法打开系统文件选择器。")
    }
  }

  @ActivityCallback
  fun saveFileResult(invoke: Invoke, result: ActivityResult) {
    if (result.resultCode == Activity.RESULT_CANCELED) {
      invoke.resolve(JSObject())
      return
    }
    val uri = result.data?.data
    if (result.resultCode != Activity.RESULT_OK || uri == null) {
      invoke.reject("系统没有返回保存位置。")
      return
    }
    thread(name = "board-export") {
      try {
        val args = invoke.parseArgs(SaveRequest::class.java)
        val resolver = activity.contentResolver
        val output = resolver.openOutputStream(uri, "wt") ?: throw IOException()
        output.use { target ->
          File(args.path).inputStream().use { it.copyTo(target) }
        }
        val name = runCatching {
          resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
          }
        }.getOrNull() ?: args.name
        invoke.resolve(JSObject().put("name", name))
      } catch (_: Exception) {
        invoke.reject("无法写入所选文件，请重试。")
      }
    }
  }
}
