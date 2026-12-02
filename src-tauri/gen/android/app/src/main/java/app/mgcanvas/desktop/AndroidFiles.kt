package app.mgcanvas.desktop

import android.app.Activity
import android.content.Intent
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
@TauriPlugin
class AndroidFiles(private val activity: Activity) : Plugin(activity) {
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
