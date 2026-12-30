package app.mgcanvas.desktop

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.annotation.Keep
import androidx.core.content.FileProvider
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import java.io.DataInputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.zip.ZipFile
import kotlin.concurrent.thread

// Separate from the clipboard provider. Only files/updates/ is addressable.
@Keep
class UpdateFileProvider : FileProvider()

@Keep
@InvokeArg
class InstallUpdateRequest {
  lateinit var name: String
}

internal data class ApkIdentity(
  val id: String, val version: String?, val code: Long, val signers: Set<String>
)

internal data class UpdateTarget(val version: String, val code: Long, val abi: String) {
  companion object {
    private val fileName = Regex(
      """Map-It-Out-((0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2}))-android-(arm64|x86_64)\.apk"""
    )

    fun parse(name: String, flavor: String): UpdateTarget? {
      val (version, major, minor, patch, arch) = fileName.matchEntire(name)?.destructured ?: return null
      if (arch != flavor || major.toLong() >= 2100) return null
      // Keep versionCode aligned with app/build.gradle.kts.
      val code = major.toLong() * 1_000_000 + minor.toLong() * 1000 + patch.toLong()
      if (code == 0L) return null
      return UpdateTarget(version, code, if (arch == "arm64") "arm64-v8a" else arch)
    }
  }

  fun validate(current: ApkIdentity, update: ApkIdentity): String? {
    if (current.id != update.id || current.code >= code || update.code != code ||
        update.version != version) return "invalid"
    if (current.signers.isEmpty() || current.signers != update.signers) return "signature"
    return null
  }

  fun hasExpectedLibrary(archive: ZipFile): Boolean {
    val library = archive.entries().asSequence().singleOrNull {
      it.name.startsWith("lib/") && it.name.endsWith("/libmg_canvas_desktop.so")
    } ?: return false
    if (library.name != "lib/$abi/libmg_canvas_desktop.so" || library.size < 64) return false
    // Check the actual ELF64 shared object, even when the directory matches.
    val bytes = ByteArray(64)
    DataInputStream(archive.getInputStream(library)).use { it.readFully(bytes) }
    val header = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
    val machine = if (abi == "arm64-v8a") 183 else 62
    return header.getInt(0) == 0x464c457f && bytes[4].toInt() == 2 &&
      bytes[5].toInt() == 1 && bytes[6].toInt() == 1 && header.getShort(16).toInt() == 3 &&
      header.getShort(18).toInt() == machine && header.getInt(20) == 1 && header.getShort(52).toInt() == 64
  }
}

@Suppress("DEPRECATION") // Use the int flag overloads on all supported versions (API 28+).
internal object AndroidUpdates {
  fun fresh(firstInstall: Long, lastUpdate: Long) = firstInstall > 0 && firstInstall == lastUpdate

  fun compatible(apk: ApkIdentity, flavor: String): Boolean =
    apk.id == "app.mgcanvas.desktop" && (flavor == "x86_64" || flavor == "arm64") &&
      apk.signers.singleOrNull() == BuildConfig.UPDATE_SIGNER_SHA256

  fun info(context: Context): JSObject = try {
    val installed = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
    JSObject().put("fresh", fresh(installed.firstInstallTime, installed.lastUpdateTime))
      .put("compatible", compatible(installed.identity(), BuildConfig.FLAVOR))
  } catch (_: Exception) {
    JSObject().put("fresh", false).put("compatible", false)
  }

  private fun PackageInfo.identity(): ApkIdentity {
    // A previous key in a rotation history must not authorize an update on its own.
    val signing = signingInfo
    val certs = when {
      signing == null -> emptyList()
      signing.hasMultipleSigners() -> signing.apkContentsSigners.orEmpty().toList()
      else -> listOfNotNull(signing.signingCertificateHistory?.lastOrNull())
    }
    val digest = MessageDigest.getInstance("SHA-256")
    return ApkIdentity(packageName, versionName, longVersionCode,
      certs.map { digest.digest(it.toByteArray()).toHexString() }.toSet())
  }

  fun verify(context: Context, apk: File, target: UpdateTarget): String? {
    if (apk.canonicalFile != apk || !apk.isFile) return "invalid"
    val pm = context.packageManager
    val flags = PackageManager.GET_SIGNING_CERTIFICATES
    val installed = pm.getPackageInfo(context.packageName, flags).identity()
    if (!compatible(installed, BuildConfig.FLAVOR)) return "signature"
    val archive = pm.getPackageArchiveInfo(apk.path, flags) ?: return "invalid"
    target.validate(installed, archive.identity())?.let { return it }
    if (!ZipFile(apk).use(target::hasExpectedLibrary)) return "invalid"
    return null
  }

  fun systemIntent(context: Context, apk: File, allowed: Boolean): Intent? {
    val pm = context.packageManager
    val intent = if (allowed) {
      val uri = FileProvider.getUriForFile(context, context.packageName + ".updates", apk)
      Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    } else {
      // A fresh user action after returning from Settings rechecks both signatures.
      Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName))
    }
    // Never pass the grant through a chooser or to an arbitrary APK viewer.
    val flags = PackageManager.MATCH_DEFAULT_ONLY or PackageManager.MATCH_SYSTEM_ONLY
    val handler = pm.queryIntentActivities(intent, flags).map { it.activityInfo }.firstOrNull {
      it.exported && (!allowed || pm.checkPermission(Manifest.permission.INSTALL_PACKAGES,
        it.packageName) == PackageManager.PERMISSION_GRANTED)
    } ?: return null
    return intent.setClassName(handler.packageName, handler.name)
  }

  private fun handoff(activity: Activity, apk: File): String? {
    if (activity.isFinishing || activity.isDestroyed || !activity.hasWindowFocus()) return "busy"
    val allowed = activity.packageManager.canRequestPackageInstalls()
    val intent = systemIntent(activity, apk, allowed) ?: return "install"
    activity.startActivity(intent)
    return if (allowed) null else "permission"
  }

  private fun Invoke.finish(error: String?) {
    val response = JSObject()
    if (error != null) response.put("error", error)
    resolve(response)
  }

  fun install(activity: Activity, invoke: Invoke) {
    thread(name = "update-apk") {
      try {
        val name = invoke.parseArgs(InstallUpdateRequest::class.java).name
        val target = UpdateTarget.parse(name, BuildConfig.FLAVOR)
          ?: return@thread invoke.finish("invalid")
        val apk = File(File(activity.filesDir.canonicalFile, "updates"), name)
        verify(activity, apk, target)?.let { return@thread invoke.finish(it) }
        activity.runOnUiThread {
          val error = try { handoff(activity, apk) } catch (_: Exception) { "install" }
          invoke.finish(error)
        }
      } catch (_: Exception) {
        invoke.finish("invalid")
      }
    }
  }
}
