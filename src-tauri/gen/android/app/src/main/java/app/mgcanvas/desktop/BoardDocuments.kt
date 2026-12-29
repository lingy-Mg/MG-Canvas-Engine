package app.mgcanvas.desktop

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.ParcelFileDescriptor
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
import java.io.FileDescriptor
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
  private data class Stamp(val size: Long?, val modified: Long?)
  private data class Candidate(val grant: Grant, val persistable: Boolean, val stamp: Stamp?)
  private data class Snapshot(val token: String, val file: File, val candidate: Candidate?)
  private val resolver = context.contentResolver
  private val grants = mutableMapOf<String, Grant>()
  private val stamps = mutableMapOf<String, Stamp?>()
  private var snapshot: Snapshot? = null

  companion object {
    // Activity recreation must not create a second backup/commit writer.
    private val worker = Executors.newSingleThreadExecutor()
    private const val LIMIT = 288L * 1024 * 1024
    private const val READ = Intent.FLAG_GRANT_READ_URI_PERMISSION
    private const val WRITE = Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    private data class Incoming(val uri: Uri, val flags: Int, val shared: Boolean)
    private val pending = java.util.ArrayDeque<Incoming>()

    @Suppress("DEPRECATION")
    @Synchronized fun receive(intent: Intent): Boolean {
      val shared = intent.action == Intent.ACTION_SEND
      val uri = when (intent.action) {
        Intent.ACTION_VIEW, Intent.ACTION_EDIT -> intent.data
        Intent.ACTION_SEND -> runCatching {
          intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) ?: intent.clipData?.takeIf { it.itemCount == 1 }?.getItemAt(0)?.uri
        }.getOrNull()
        else -> null
      } ?: return false
      if (uri.scheme != "content" || pending.size >= 8) return false
      pending.addLast(Incoming(uri, intent.flags, shared))
      return true
    }

    @Synchronized private fun next() = pending.pollFirst()
  }

  private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
  private fun id(uri: Uri) = hex(MessageDigest.getInstance("SHA-256").digest(uri.toString().toByteArray()))
  // The pending file blocks further writes after an interrupted commit. A
  // confirmed commit retains its predecessor separately without blocking edits.
  private fun backup(key: String, confirmed: Boolean = false): File {
    require(key.matches(Regex("[a-f0-9]{64}")))
    val prefix = if (confirmed) "history" else "previous"
    return File(context.noBackupFilesDir, "$prefix-$key.mgcanvas")
  }

  private fun syncBackups() {
    val directory = Os.open(context.noBackupFilesDir.path, OsConstants.O_RDONLY, 0)
    try { Os.fsync(directory) } finally { Os.close(directory) }
  }

  private fun digest(input: InputStream, copy: OutputStream? = null, limit: Long = LIMIT): String = input.use {
    val hash = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(65536)
    var total = 0L
    while (true) {
      val n = input.read(buffer)
      if (n < 0) break
      total += n
      if (total > limit) throw IOException("TOO_LARGE")
      hash.update(buffer, 0, n)
      copy?.write(buffer, 0, n)
    }
    hex(hash.digest())
  }

  private fun open(uri: Uri) = resolver.openInputStream(uri) ?: throw IOException()
  private fun allowed(uri: Uri, mode: Int) =
    context.checkUriPermission(uri, Process.myPid(), Process.myUid(), mode) == PackageManager.PERMISSION_GRANTED

  private fun displayName(uri: Uri) = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
    if (it.moveToFirst()) it.getString(0) else null
  }

  private fun name(uri: Uri): String {
    val display = displayName(uri) ?: uri.lastPathSegment?.substringAfterLast('/') ?: throw IOException("NOT_BOARD")
    if (!display.endsWith(".mgcanvas", ignoreCase = true)) throw IOException("NOT_BOARD")
    return display
  }

  // Only a hint for foreground idle checks. Never authorize a write using metadata.
  private fun stamp(uri: Uri): Stamp? = runCatching {
    val columns = arrayOf(OpenableColumns.SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED)
    resolver.query(uri, columns, null, null, null)?.use { cursor ->
      if (!cursor.moveToFirst()) return@use null
      fun value(column: String) = cursor.getColumnIndex(column).takeIf { it >= 0 && !cursor.isNull(it) }?.let { cursor.getLong(it) }
      Stamp(value(columns[0]), value(columns[1]))
    }
  }.getOrNull()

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
    put("previous", backup(key, confirmed = true).isFile)
  }

  private fun snapshot(input: InputStream, result: JSObject, candidate: Candidate? = null): JSObject {
    snapshot?.file?.delete()
    val file = File.createTempFile("board-", ".tmp", context.cacheDir)
    try {
      val hash = file.outputStream().use { digest(input, it) }
      val token = UUID.randomUUID().toString()
      snapshot = Snapshot(token, file, candidate)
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

  private fun readOriginal(key: String, uri: Uri, result: JSObject, candidate: Candidate? = null): JSObject {
    return try {
      snapshot(open(uri), result, candidate)
    } catch (error: Exception) {
      if (!backup(key, confirmed = true).isFile) throw error
      JSObject().put("key", key).put("previous", true)
    }
  }

  private fun acquire(uri: Uri, flags: Int, shared: Boolean = false): JSObject {
    if (uri.scheme != "content" || uri.authority.isNullOrBlank() ||
      uri.authority == context.packageName + ".fileprovider" || !allowed(uri, READ)) throw IOException()
    // Sharing sends a copy. Even a pre-existing writable grant must not link it.
    if (shared) {
      val result = JSObject().put("name", name(uri)).put("shared", true)
      return snapshot(open(uri), result)
    }
    val canWrite = flags and WRITE != 0 && writable(uri)
    val saved = resolver.persistedUriPermissions.firstOrNull { it.uri == uri && it.isReadPermission }
    val key = id(uri)
    val grant = Grant(uri, canWrite || saved?.isWritePermission == true,
      saved != null && (!canWrite || saved.isWritePermission))
    val result = describe(key, grant)
    // A failed write may leave the original empty, malformed or unreadable.
    // Let the editor offer the independent backup before opening those bytes.
    if (backup(key).isFile) return result
    val candidate = Candidate(grant, flags and Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION != 0, stamp(uri))
    return readOriginal(key, uri, result, candidate)
  }

  private fun accept(handle: Snapshot, key: String): JSObject {
    val candidate = handle.candidate ?: throw IOException()
    val grant = candidate.grant
    val uri = grant.uri
    if (id(uri) != key || !allowed(uri, READ)) throw IOException()
    // Only an adopted project or a confirmed reauthorization may retain access.
    // Discarded snapshots never touch any existing permission, even for this URI.
    if (candidate.persistable && !grant.persisted) {
      try {
        resolver.takePersistableUriPermission(uri, if (grant.writable) READ or WRITE else READ)
      } catch (_: SecurityException) { /* Temporary access may still be usable. */ }
    }
    val persisted = resolver.persistedUriPermissions.any {
      it.uri == uri && it.isReadPermission && (!grant.writable || it.isWritePermission)
    }
    grants[key] = grant.copy(persisted = persisted)
    stamps[key] = candidate.stamp
    return JSObject().put("persisted", persisted)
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
      "next" -> next()?.let { acquire(it.uri, it.flags, it.shared) } ?: JSObject()
      "hint" -> {
        val grant = grant(args.key)
        val uri = grant.uri
        val changed = backup(args.key).exists() || !allowed(uri, READ) ||
          (grant.writable && !allowed(uri, WRITE)) || stamp(uri) != stamps[args.key]
        JSObject().put("changed", changed)
      }
      "probe", "reopen" -> {
        if (backup(args.key).isFile) {
          return@run JSObject().put("key", args.key).put("backup", true)
        }
        val grant = grant(args.key)
        val result = describe(args.key, grant)
        val before = stamp(grant.uri)
        val access = if (args.kind == "reopen") readOriginal(args.key, grant.uri, result)
          else result.put("hash", digest(open(grant.uri)))
        stamps[args.key] = before
        access
      }
      "backup" -> {
        val confirmed = !backup(args.key).isFile
        snapshot(backup(args.key, confirmed).inputStream(), JSObject()
          .put("name", "Recovery.mgcanvas").put("previous", confirmed))
      }
      "recovered" -> {
        // The validated backup has its own durable entry in the local library.
        // Do not remove a newer backup on a late acknowledgement.
        val previous = backup(args.key)
        if (digest(previous.inputStream()) != args.token || !previous.delete()) throw IOException()
        JSObject()
      }
      "chunk", "accept", "release" -> {
        val handle = snapshot?.takeIf { it.token == args.token } ?: throw IOException()
        if (args.kind == "accept") return@run accept(handle, args.key)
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

  private fun writeAll(fd: FileDescriptor, staged: File, buffer: ByteArray) {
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
  }

  // ACTION_CREATE_DOCUMENT may also return a tapped existing file. No manual
  // export (including attachments) has a trusted baseline for replacing it.
  fun exportNew(invoke: Invoke, uri: Uri) {
    worker.execute {
      try {
        val args = invoke.parseArgs(SaveRequest::class.java)
        if (uri.scheme != "content" || uri.authority == context.packageName + ".fileprovider") throw IOException()
        val staged = File(args.path)
        val expected = digest(staged.inputStream(), limit = staged.length())
        val key = id(uri)
        if (key in grants || backup(key).exists() || resolver.persistedUriPermissions.any { it.uri == uri } ||
          open(uri).use { it.read() } != -1) {
          invoke.reject("COPY_REQUIRES_NEW_FILE")
          return@execute
        }
        resolver.openFileDescriptor(uri, "rw")?.use { handle ->
          val fd = handle.fileDescriptor
          val stat = Os.fstat(fd)
          if (!OsConstants.S_ISREG(stat.st_mode)) throw IOException()
          Os.lseek(fd, 0, OsConstants.SEEK_SET)
          val buffer = ByteArray(65536)
          if (stat.st_size != 0L || Os.read(fd, buffer, 0, 1) != 0) {
            invoke.reject("COPY_REQUIRES_NEW_FILE")
            return@execute
          }
          writeAll(fd, staged, buffer)
          Os.fsync(fd)
        } ?: throw IOException()
        if (digest(open(uri), limit = staged.length()) != expected) throw IOException()
        val name = runCatching { displayName(uri) }.getOrNull() ?: args.name
        invoke.resolve(JSObject().put("name", name))
      } catch (_: Exception) {
        invoke.reject("EXPORT_UNVERIFIED")
      }
    }
  }

  // SAF has no universal compare-and-swap operation. Never use "wt" here: it can
  // destroy the original before we have checked the actual writable descriptor.
  private fun replace(key: String, expected: String, staged: File): String {
    val grant = grant(key)
    val uri = grant.uri
    name(uri)
    if (!grant.writable || !writable(uri)) return "readonly"
    val previous = backup(key)
    if (previous.exists()) return "backup"
    val temp = File.createTempFile("before-", ".tmp", context.noBackupFilesDir)
    try {
      val baseline = temp.outputStream().use { out ->
        digest(open(uri), out).also { out.fd.sync() }
      }
      if (baseline != expected) return "conflict"
      if (digest(temp.inputStream()) != baseline) throw IOException()
      val patch = GuardedBoardWrite.plan(temp, staged) ?: return "copy"
      val nextHash = hex(patch.digest)
      if (baseline == nextHash) return nextHash
      resolver.openFileDescriptor(uri, "rw")?.use { handle ->
        val fd = handle.fileDescriptor
        if (!OsConstants.S_ISREG(Os.fstat(fd).st_mode)) return "readonly"
        if (Os.fcntlInt(fd, OsConstants.F_GETFL, 0) and OsConstants.O_APPEND != 0) return "copy"
        ParcelFileDescriptor.AutoCloseOutputStream(ParcelFileDescriptor.dup(fd)).use { stream ->
          // Cooperative exclusion only. Recheck the actual bytes even under lock.
          val lock = try { stream.channel.tryLock() } catch (_: IOException) { return "copy" }
          if (lock == null) return "conflict"
          lock.use {
            val initial = Os.fstat(fd)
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
            if (!temp.renameTo(previous)) throw IOException()
            syncBackups()
            val applied = patch.apply(object : GuardedBoardWrite.Target {
              override fun size(): Long {
                val current = Os.fstat(fd)
                if (current.st_mtim != initial.st_mtim || current.st_ctim != initial.st_ctim) return -1L
                return current.st_size
              }
              override fun read(offset: Long, bytes: ByteArray, start: Int, count: Int) =
                Os.pread(fd, bytes, start, count, offset)
              override fun write(offset: Long, bytes: ByteArray) =
                Os.pwrite(fd, bytes, 0, bytes.size, offset)
            })
            if (!applied) return if (previous.delete()) "conflict" else "backup"
            Os.fsync(fd)
          }
        }
      } ?: throw IOException()
      val before = stamp(uri)
      if (digest(open(uri)) != nextHash) return "backup"
      stamps[key] = before
      if (!previous.renameTo(backup(key, confirmed = true))) return "backup"
      syncBackups()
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
