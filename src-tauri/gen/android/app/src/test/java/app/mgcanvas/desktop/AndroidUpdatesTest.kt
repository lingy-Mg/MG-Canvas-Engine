package app.mgcanvas.desktop

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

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
