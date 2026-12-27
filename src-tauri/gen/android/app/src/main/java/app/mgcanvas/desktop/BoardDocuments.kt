package app.mgcanvas.desktop

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Process
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.system.Os
import android.system.OsConstants
import android.util.Base64
import androidx.annotation.Keep
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors

@Keep
@InvokeArg
class DocumentRequest {
  lateinit var kind: String
  var key: String = ""
  var token: String = ""
  var offset: Int = 0
}

@Keep
@InvokeArg
class CommitRequest {
  lateinit var key: String
  lateinit var expected: String
  lateinit var path: String
}

// Only Android supplies URIs. No file paths, URI strings or privileges come from board data.
internal class BoardDocuments(private val context: Context) {
  private data class Grant(val uri: Uri, val writable: Boolean, val persisted: Boolean)
  private data class Snapshot(val token: String, val file: File)
  private val resolver = context.contentResolver
  private val worker = Executors.newSingleThreadExecutor()
  private val grants = mutableMapOf<String, Grant>()
  private var snapshot: Snapshot? = null

  companion object {
    private const val LIMIT = 72L * 1024 * 1024
    private const val READ = Intent.FLAG_GRANT_READ_URI_PERMISSION
    private const val WRITE = Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    private val pending = java.util.ArrayDeque<Pair<Uri, Int>>()

    @Synchronized fun receive(intent: Intent): Boolean {
      if (intent.action != Intent.ACTION_VIEW && intent.action != Intent.ACTION_EDIT) return false
      val uri = intent.data ?: return false
      if (uri.scheme != "content" || pending.size >= 8) return false
      pending.addLast(Pair(uri, intent.flags))
      return true
    }

    @Synchronized private fun next() = pending.pollFirst()
  }

  private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
  private fun id(uri: Uri) = hex(MessageDigest.getInstance("SHA-256").digest(uri.toString().toByteArray()))
  private fun backup(key: String): File {
    require(key.matches(Regex("[a-f0-9]{64}")))
    return File(context.noBackupFilesDir, "previous-$key.mgcanvas")
  }

  private fun digest(input: InputStream, copy: OutputStream? = null): String = input.use {
    val hash = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(65536)
    var total = 0L
    while (true) {
      val n = input.read(buffer)
      if (n < 0) break
      total += n
      if (total > LIMIT) throw IOException("TOO_LARGE")
      hash.update(buffer, 0, n)
      copy?.write(buffer, 0, n)
    }
    hex(hash.digest())
  }

  private fun open(uri: Uri) = resolver.openInputStream(uri) ?: throw IOException()
  private fun allowed(uri: Uri, mode: Int) =
    context.checkUriPermission(uri, Process.myPid(), Process.myUid(), mode) == PackageManager.PERMISSION_GRANTED

  private fun name(uri: Uri): String {
    val display = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
      if (it.moveToFirst()) it.getString(0) else null
    } ?: uri.lastPathSegment?.substringAfterLast('/') ?: throw IOException("NOT_BOARD")
    if (!display.endsWith(".mgcanvas", ignoreCase = true)) throw IOException("NOT_BOARD")
    return display
  }

  private fun writable(uri: Uri): Boolean {
    if (!allowed(uri, WRITE)) return false
    if (!DocumentsContract.isDocumentUri(context, uri)) return true
    val flags = try {
      resolver.query(uri, arrayOf(DocumentsContract.Document.COLUMN_FLAGS), null, null, null)?.use {
        if (it.moveToFirst() && !it.isNull(0)) it.getInt(0) else null
      }
    } catch (_: Exception) { return false }
    return flags == null || flags and DocumentsContract.Document.FLAG_SUPPORTS_WRITE != 0
  }

  private fun grant(key: String): Grant {
    grants[key]?.let { return it }
    val permission = resolver.persistedUriPermissions.firstOrNull { it.isReadPermission && id(it.uri) == key }
      ?: throw IOException()
    return Grant(permission.uri, permission.isWritePermission, true).also { grants[key] = it }
  }

  private fun describe(key: String, grant: Grant) = JSObject().apply {
    put("key", key)
    put("name", name(grant.uri))
    put("writable", grant.writable && writable(grant.uri))
    put("persisted", grant.persisted)
    put("backup", backup(key).isFile)
  }

  private fun snapshot(input: InputStream, result: JSObject): JSObject {
    snapshot?.file?.delete()
    val file = File.createTempFile("board-", ".tmp", context.cacheDir)
    try {
      val hash = file.outputStream().use { digest(input, it) }
      val token = UUID.randomUUID().toString()
      snapshot = Snapshot(token, file)
      return result.apply {
        put("token", token)
        put("size", file.length())
        put("hash", hash)
      }
    } catch (error: Exception) {
      file.delete()
      throw error
    }
  }

  private fun acquire(uri: Uri, flags: Int): JSObject {
    if (uri.scheme != "content" || uri.authority.isNullOrBlank() ||
      uri.authority == context.packageName + ".fileprovider" || !allowed(uri, READ)) throw IOException()
    name(uri)
    val canWrite = flags and WRITE != 0 && writable(uri)
    if (flags and Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION != 0) {
      try {
        resolver.takePersistableUriPermission(uri, if (canWrite) READ or WRITE else READ)
      } catch (_: SecurityException) { /* A temporary grant can still be used while the activity lives. */ }
    }
    val saved = resolver.persistedUriPermissions.firstOrNull { it.uri == uri && it.isReadPermission }
    val key = id(uri)
    val grant = Grant(uri, canWrite || saved?.isWritePermission == true,
      saved != null && (!canWrite || saved.isWritePermission))
    val result = describe(key, grant)
    // A failed write may leave the original empty, malformed or unreadable.
    // Let the editor offer the independent backup before opening those bytes.
    if (!backup(key).isFile) snapshot(open(uri), result)
    grants[key] = grant
    return result
  }

  private fun run(invoke: Invoke, block: () -> JSObject) {
    worker.execute {
      try {
        invoke.resolve(block())
      } catch (e: Exception) {
        val code = e.message?.takeIf { it == "TOO_LARGE" || it == "NOT_BOARD" } ?: "UNAVAILABLE"
        invoke.resolve(JSObject().put("error", code))
      }
    }
  }

  fun picked(invoke: Invoke, data: Intent) = run(invoke) {
    acquire(data.data ?: throw IOException(), data.flags)
  }

  fun request(invoke: Invoke, args: DocumentRequest) = run(invoke) {
    when (args.kind) {
      "next" -> next()?.let { acquire(it.first, it.second) } ?: JSObject()
      "probe", "reopen" -> {
        if (backup(args.key).isFile) {
          return@run JSObject().put("key", args.key).put("backup", true)
        }
        val grant = grant(args.key)
        val result = describe(args.key, grant)
        if (args.kind == "reopen") snapshot(open(grant.uri), result)
        else result.apply { put("hash", digest(open(grant.uri))) }
      }
      "backup" -> snapshot(backup(args.key).inputStream(), JSObject().put("name", "Recovery.mgcanvas"))
      "recovered" -> {
        // The validated backup has its own durable entry in the local library.
        // Do not remove a newer backup on a late acknowledgement.
        val previous = backup(args.key)
        if (digest(previous.inputStream()) != args.token || !previous.delete()) throw IOException()
        JSObject()
      }
      "chunk", "release" -> {
        val handle = snapshot?.takeIf { it.token == args.token } ?: throw IOException()
        if (args.kind == "release") {
          handle.file.delete()
          snapshot = null
          JSObject()
        } else {
          RandomAccessFile(handle.file, "r").use { file ->
            require(args.offset >= 0 && args.offset < file.length())
            file.seek(args.offset.toLong())
            val data = ByteArray(minOf(256 * 1024L, file.length() - file.filePointer).toInt())
            file.readFully(data)
            JSObject().put("data", Base64.encodeToString(data, Base64.NO_WRAP))
          }
        }
      }
      else -> throw IOException()
    }
  }

  fun commit(invoke: Invoke, args: CommitRequest) = run(invoke) {
    val file = File(args.path)
    require(file.length() in 1..LIMIT)
    val receipt = replace(args.key, args.expected, file)
    JSObject().put("name", receipt)
  }

  // SAF has no universal compare-and-swap operation. Never use "wt" here: it can
  // destroy the original before we have checked the actual writable descriptor.
  private fun replace(key: String, expected: String, staged: File): String {
    val grant = grant(key)
    val uri = grant.uri
    name(uri)
    if (!grant.writable || !writable(uri)) return "readonly"
    val nextHash = digest(staged.inputStream())
    val previous = backup(key)
    if (previous.exists()) return "backup"
    val temp = File.createTempFile("before-", ".tmp", context.noBackupFilesDir)
    try {
      val baseline = temp.outputStream().use { out ->
        digest(open(uri), out).also { out.fd.sync() }
      }
      if (baseline != expected) return "conflict"
      if (baseline == nextHash) return nextHash
      resolver.openFileDescriptor(uri, "rw")?.use { handle ->
        val fd = handle.fileDescriptor
        if (!OsConstants.S_ISREG(Os.fstat(fd).st_mode)) return "readonly"
        Os.lseek(fd, 0, OsConstants.SEEK_SET)
        val hash = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(65536)
        var size = 0L
        while (true) {
          val count = Os.read(fd, buffer, 0, buffer.size)
          if (count == 0) break
          size += count
          if (size > LIMIT) return "conflict"
          hash.update(buffer, 0, count)
        }
        if (hex(hash.digest()) != expected) return "conflict"
        Os.lseek(fd, 0, OsConstants.SEEK_SET)
        if (!temp.renameTo(previous)) throw IOException()
        staged.inputStream().use { source ->
          while (true) {
            val count = source.read(buffer)
            if (count < 0) break
            var pos = 0
            while (pos < count) {
              val written = Os.write(fd, buffer, pos, count - pos)
              if (written <= 0) throw IOException()
              pos += written
            }
          }
        }
        Os.ftruncate(fd, staged.length())
        Os.fsync(fd)
      } ?: throw IOException()
      if (digest(open(uri)) != nextHash) return "backup"
      previous.delete()
      return nextHash
    } catch (e: Exception) {
      // Never roll back over another writer. Offer the pre-write bytes as a separate board.
      if (previous.exists()) return "backup"
      throw e
    } finally {
      temp.delete()
    }
  }
}
