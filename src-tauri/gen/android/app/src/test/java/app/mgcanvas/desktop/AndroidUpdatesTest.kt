package app.mgcanvas.desktop

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

class AndroidUpdatesTest {
  private val name = "Map-It-Out-0.9.4-android-x86_64.apk"
  private val target = requireNotNull(UpdateTarget.parse(name, "x86_64"))
  private val installed = ApkIdentity("app.example", "0.9.3", 9003, setOf("current"))
  private val candidate = installed.copy(version = "0.9.4", code = 9004)

  @Test fun distinguishesFirstInstallFromUpgradeAndMissingTimes() {
    assertTrue(AndroidUpdates.fresh(123L, 123L))
    assertFalse(AndroidUpdates.fresh(0L, 0L))
    assertFalse(AndroidUpdates.fresh(123L, 124L))
  }

  @Test fun onlyPublicReleaseSignerAndSupportedPackageCanReceiveUpdates() {
    val release = installed.copy(id = "app.mgcanvas.desktop", signers = setOf(BuildConfig.UPDATE_SIGNER_SHA256))
    assertTrue(AndroidUpdates.compatible(release, "arm64"))
    assertTrue(AndroidUpdates.compatible(release, "x86_64"))
    assertFalse(AndroidUpdates.compatible(release, "universal"))
    assertFalse(AndroidUpdates.compatible(release.copy(id = "app.mgcanvas.desktop.qa"), "arm64"))
    for (signers in listOf(emptySet(), setOf("debug"), release.signers + "debug")) {
      assertFalse(AndroidUpdates.compatible(release.copy(signers = signers), "arm64"))
    }
  }

  @Test fun acceptsOnlyReleaseFileNamesForThisBuild() {
    assertEquals(UpdateTarget("0.9.4", 9004, "x86_64"), target)
    assertEquals(UpdateTarget("2099.999.999", 2_099_999_999, "arm64-v8a"),
      UpdateTarget.parse("Map-It-Out-2099.999.999-android-arm64.apk", "arm64"))
    assertNull(UpdateTarget.parse(name, "arm64"))
    for (bad in listOf("../$name", "/$name", ".\\$name", "$name\n", "$name?x", "$name.zip",
      name.replace("x86_64", "universal"), name.replace("Map-It-Out", "Map-It-Out-qa"))) {
      assertNull(bad, UpdateTarget.parse(bad, "x86_64"))
    }
    for (bad in listOf("1.2", "01.0.0", "1.01.0", "1.2.00", "1.2.3-rc", "0.0.0",
      "2100.0.0", "2.1000.0", "2.0.1000")) {
      assertNull(bad, UpdateTarget.parse(name.replace("0.9.4", bad), "x86_64"))
    }
  }

  @Test fun matchesInstalledIdAndBothVersionFieldsAndRejectsDowngrades() {
    assertNull(target.validate(installed, candidate))
    assertEquals("invalid", target.validate(installed, candidate.copy(id = "app.other")))
    assertEquals("invalid", target.validate(installed, candidate.copy(version = null)))
    assertEquals("invalid", target.validate(installed, candidate.copy(version = "0.9.5")))
    assertEquals("invalid", target.validate(installed, candidate.copy(code = 9005)))
    assertEquals("invalid", target.validate(candidate, candidate))
    assertEquals("invalid", target.validate(candidate.copy(code = 9005), candidate))
  }

  @Test fun verifiesTargetAbiInPathAndLibraryHeader() {
    fun elf(machine: Int) = ByteBuffer.allocate(64).order(ByteOrder.LITTLE_ENDIAN)
      .putInt(0, 0x464c457f).put(4, 2).put(5, 1).put(6, 1)
      .putShort(16, 3).putShort(18, machine.toShort()).putInt(20, 1).putShort(52, 64).array()
    fun valid(update: UpdateTarget, vararg entries: Pair<String, ByteArray>): Boolean {
      val apk = File.createTempFile("update-abi", ".apk")
      try {
        ZipOutputStream(apk.outputStream()).use { zip ->
          for ((path, header) in entries) {
            zip.putNextEntry(ZipEntry("lib/$path/libmg_canvas_desktop.so"))
            zip.write(header)
            zip.closeEntry()
          }
        }
        return ZipFile(apk).use(update::hasExpectedLibrary)
      } finally {
        apk.delete()
      }
    }
    val arm = requireNotNull(UpdateTarget.parse(name.replace("x86_64", "arm64"), "arm64"))
    assertTrue(valid(arm, "arm64-v8a" to elf(183)))
    assertTrue(valid(target, "x86_64" to elf(62)))
    assertFalse(valid(target, "x86_64" to elf(183)))
    assertFalse(valid(arm, "arm64-v8a" to elf(62)))
    assertFalse(valid(target, "x86_64" to ByteArray(32)))
    assertFalse(valid(target, "x86_64" to elf(62).also { it[4] = 1 }))
    assertFalse(valid(target, "x86_64" to elf(62), "arm64-v8a" to elf(183)))
  }

  @Test fun requiresExactlyTheSameNonEmptySetOfCurrentSigners() {
    val both = setOf("current", "second")
    for (signers in listOf(emptySet(), setOf("other"), both)) {
      assertEquals("signature", target.validate(installed, candidate.copy(signers = signers)))
    }
    assertEquals("signature", target.validate(installed.copy(signers = emptySet()),
      candidate.copy(signers = emptySet())))
    assertEquals("signature", target.validate(installed.copy(signers = both), candidate))
    assertNull(target.validate(installed.copy(signers = both),
      candidate.copy(signers = setOf("second", "current"))))
  }
}
