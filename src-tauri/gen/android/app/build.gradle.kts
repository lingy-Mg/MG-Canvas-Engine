import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

// Tauri leaves Android at 1.0 without an explicit JSON version. Use the same
// package version as the desktop bundles, even after a previous local build.
val cargoManifest = providers.fileContents(layout.projectDirectory.file("../../../Cargo.toml")).asText.get()
val packageSection = cargoManifest.substringAfter("[package]").substringBefore("[")
val appVersion = Regex("""(?m)^version\s*=\s*"(\d+\.\d+\.\d+)"""").find(packageSection)
    ?.groupValues?.get(1) ?: error("Expected a Cargo package version X.Y.Z")
val updateSigner = providers.fileContents(layout.projectDirectory.file("../../../android-release.sha256")).asText.get().trim()
require(Regex("[0-9a-f]{64}").matches(updateSigner)) { "Invalid Android update certificate fingerprint" }

android {
    compileSdk = 37
    namespace = "app.mgcanvas.desktop"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "app.mgcanvas.desktop"
        buildConfigField("String", "UPDATE_SIGNER_SHA256", "\"$updateSigner\"")
        minSdk = 28
        targetSdk = 37
        val (major, minor, patch) = appVersion.split('.').map { it.toInt() }
        require(major < 2100 && minor < 1000 && patch < 1000) { "Invalid Android version: $appVersion" }
        versionCode = major * 1_000_000 + minor * 1_000 + patch
        versionName = appVersion
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
        }
        getByName("release") {
            // Keep release optimizations and allow upgrades from this machine's debug APK.
            if (providers.environmentVariable("MG_CANVAS_LOCAL_APK").orNull == "1") {
                signingConfig = signingConfigs.getByName("debug")
            }
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.appcompat:appcompat:1.8.0")
    implementation("androidx.activity:activity-ktx:1.13.1")
    implementation("com.google.android.material:material:1.14.0")
    implementation("androidx.lifecycle:lifecycle-process:2.11.1")
    // Keep the Jackson modules pulled in by Tauri's Android bridge on the same 2.x release.
    implementation(platform("com.fasterxml.jackson:jackson-bom:2.23.1"))
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
}

apply(from = file("tauri.build.gradle.kts"))
