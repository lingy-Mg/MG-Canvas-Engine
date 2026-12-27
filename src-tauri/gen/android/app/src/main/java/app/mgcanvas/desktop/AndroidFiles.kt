package app.mgcanvas.desktop

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.util.Base64
import androidx.core.content.FileProvider
import android.provider.OpenableColumns
import androidx.activity.result.ActivityResult
import androidx.appcompat.app.AppCompatActivity
import androidx.annotation.Keep
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.InputStream
import java.io.IOException
import kotlin.concurrent.thread

@Keep
@InvokeArg
class SaveRequest {
  lateinit var path: String
  lateinit var name: String
  lateinit var mime: String
  var copyOnly: Boolean = false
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
class ClipboardPart {
  lateinit var mime: String
  var size: Int = 0
}

@Keep
@InvokeArg
class ClipboardFileRequest {
  lateinit var path: String
  lateinit var parts: List<ClipboardPart>
}

@Keep
@TauriPlugin(permissions = [Permission(strings = ["android.permission.ACCESS_LOCAL_NETWORK"], alias = "lan")])
class AndroidFiles(@Volatile private var activity: Activity) : Plugin(activity) {
  private val documents = BoardDocuments(activity.applicationContext)

  @Command
  fun document(invoke: Invoke) {
    val args = invoke.parseArgs(DocumentRequest::class.java)
    if (args.kind != "pick") return documents.request(invoke, args)
    try {
      val picker = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "*/*"
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
          Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
      }
      startActivityForResult(invoke, picker, "pickDocumentResult")
    } catch (_: Exception) {
      invoke.reject("无法打开系统文件选择器。")
    }
  }

  @ActivityCallback
  fun pickDocumentResult(invoke: Invoke, result: ActivityResult) {
    val data = result.data
    when {
      result.resultCode == Activity.RESULT_CANCELED -> invoke.resolve(JSObject())
      result.resultCode != Activity.RESULT_OK || data == null -> invoke.reject("无法读取所选文件。")
      else -> documents.picked(invoke, data)
    }
  }

  @Command
  fun commitDocument(invoke: Invoke) {
    documents.commit(invoke, invoke.parseArgs(CommitRequest::class.java))
  }

  // The plugin can outlive the Activity it was originally created with.
  override fun onResume(activity: AppCompatActivity) {
    this.activity = activity
  }

  private fun localNetworkGranted() = android.os.Build.VERSION.SDK_INT < 37 ||
    activity.checkSelfPermission("android.permission.ACCESS_LOCAL_NETWORK") == android.content.pm.PackageManager.PERMISSION_GRANTED

  @Command
  fun localNetwork(invoke: Invoke) {
    if (localNetworkGranted()) localNetworkResult(invoke)
    else requestPermissionForAlias("lan", invoke, "localNetworkResult")
  }

  @PermissionCallback
  fun localNetworkResult(invoke: Invoke) {
    invoke.resolve(JSObject().put("granted", localNetworkGranted()))
  }

  private val imageTypes = mapOf("image/png" to "png", "image/jpeg" to "jpg", "image/gif" to "gif",
    "image/webp" to "webp", "image/avif" to "avif", "image/bmp" to "bmp", "image/svg+xml" to "svg")
  private val authority get() = activity.packageName + ".fileprovider"

  // Keep large data out of the Binder transaction. Only grant access to individual cache files.
  @Command
  fun copyFiles(invoke: Invoke) {
    thread(name = "clipboard-write") {
      val created = mutableListOf<File>()
      try {
        val args = invoke.parseArgs(ClipboardFileRequest::class.java)
        val dir = File(activity.cacheDir, "clipboard").apply { mkdirs() }
        val images = mutableListOf<Uri>()
        val documents = mutableListOf<Uri>()
        val types = args.parts.map { it.mime }.toTypedArray()
        var text: String? = null
        var html: String? = null
        var remaining = 120 * 1024
        DataInputStream(File(args.path).inputStream().buffered()).use { input ->
          for (part in args.parts) {
            val plain = part.mime == "text/plain"
            val markup = part.mime == "text/html"
            if ((plain || markup) && part.size <= remaining) {
              val value = ByteArray(part.size).also { input.readFully(it) }.toString(Charsets.UTF_8)
              if (plain) text = value else html = value
              remaining -= part.size
              continue
            }
            val ext = if (plain || markup) "txt" else imageTypes[part.mime] ?: throw IOException()
            val prefix = if (plain) "plain-" else if (markup) "fragment-" else "image-"
            val file = File.createTempFile(prefix, ".$ext", dir)
            created.add(file)
            file.outputStream().use { out ->
              val buffer = ByteArray(65536)
              var left = part.size
              while (left > 0) {
                val n = minOf(left, buffer.size)
                input.readFully(buffer, 0, n)
                out.write(buffer, 0, n)
                left -= n
              }
            }
            val uri = FileProvider.getUriForFile(activity, authority, file)
            if (plain || markup) documents.add(uri) else images.add(uri)
          }
        }
        val uris = images + documents
        val clip = ClipData("图个明白", types, ClipData.Item(text ?: if (html != null) "" else null, html, null, uris.firstOrNull()))
        for (uri in uris.drop(1)) clip.addItem(ClipData.Item(uri))
        activity.runOnUiThread {
          try {
            if (!activity.hasWindowFocus()) throw IOException()
            activity.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
            invoke.resolve(JSObject())
            thread(name = "clipboard-cleanup") {
              dir.listFiles()?.filter { it.lastModified() < System.currentTimeMillis() - 86400000L }?.forEach { it.delete() }
            }
          } catch (_: Exception) {
            created.forEach { it.delete() }
            invoke.reject("无法写入安卓剪贴板。")
          }
        }
      } catch (_: Exception) {
        created.forEach { it.delete() }
        invoke.reject("无法准备剪贴板数据。")
      }
    }
  }

  private fun limited(input: InputStream, limit: Int): ByteArray = input.use {
    val output = ByteArrayOutputStream()
    val buffer = ByteArray(65536)
    while (true) {
      val n = it.read(buffer)
      if (n < 0) break
      if (output.size() + n > limit) throw IOException()
      output.write(buffer, 0, n)
    }
    output.toByteArray()
  }

  private fun readClip(invoke: Invoke, clip: ClipData?) {
    thread(name = "clipboard-read") {
      try {
        val items = (0 until (clip?.itemCount ?: 0)).map { clip!!.getItemAt(it) }
        val result = JSObject()
        result.put("text", items.firstOrNull()?.text?.toString())
        result.put("html", items.firstOrNull()?.htmlText)
        val resolver = activity.contentResolver
        val uris = items.mapNotNull { it.uri }.filter { it.scheme == "content" }
        for (uri in uris) {
          val name = uri.lastPathSegment ?: continue
          if (uri.authority != authority || uri.pathSegments.dropLast(1) != listOf("my_cache_images", "clipboard") || !name.endsWith(".txt")) continue
          val key = if (name.startsWith("plain-")) "text" else if (name.startsWith("fragment-")) "html" else continue
          val bytes = limited(resolver.openInputStream(uri) ?: throw IOException(), 32 * 1024 * 1024)
          result.put(key, bytes.toString(Charsets.UTF_8))
        }
        if (!result.optString("html").contains("data-mgcanvas-clipboard")) {
          for (uri in uris) {
            val mime = resolver.getType(uri)?.takeIf { it in imageTypes }
              ?: imageTypes.entries.find { uri.authority == authority && uri.lastPathSegment?.endsWith("." + it.value) == true }?.key
              ?: continue
            val bytes = limited(resolver.openInputStream(uri) ?: throw IOException(), 8 * 1024 * 1024)
            result.put("mime", mime)
            result.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
            break
          }
        }
        invoke.resolve(result)
      } catch (_: Exception) {
        invoke.reject("无法读取剪贴板，请确认图片可访问且不超过 8 MiB。")
      }
    }
  }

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
          readClip(invoke, clipboard.primaryClip)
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
        // Some system pickers return an existing document when it is tapped
        // explicitly. An export must not bypass the original's conflict check.
        if (args.copyOnly && resolver.openInputStream(uri)?.use { it.read() } != -1) {
          invoke.reject("COPY_REQUIRES_NEW_FILE")
          return@thread
        }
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
