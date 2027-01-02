plugins {
    // AGP 9 compiles Kotlin itself, so there's no separate Kotlin Android plugin.
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Release signing. The key never lives in this repo: CI passes it in environment variables (from the
// repo's secrets, see .github/workflows/release.yml), and a computer that builds releases keeps the
// same four values in ~/.gradle/gradle.properties. Without them a release build is left unsigned.
val signingValues = listOf("MARQUEE_KEYSTORE", "MARQUEE_KEYSTORE_PASSWORD", "MARQUEE_KEY_ALIAS", "MARQUEE_KEY_PASSWORD")
    .associateWith { providers.environmentVariable(it).orElse(providers.gradleProperty(it)).orNull?.takeIf(String::isNotBlank) }

android {
    namespace = "io.github.godyeh.marquee"
    // Today's Compose and Coil need the Android 17 SDK with its first minor update (API 37.1).
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        applicationId = "io.github.godyeh.marquee"
        minSdk = 26
        // Google Play takes new apps and updates only if they target Android 16 (API 36) or newer.
        targetSdk = 36
        // libass is native code: phones (64- and 32-bit ARM) and the x86_64 emulator. 32-bit x86 is left out.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
        versionCode = 28
        versionName = "0.17.1"
        // Where the updater looks for new versions. A test can point it at its own copy of GitHub's answer
        // with -PmarqueeUpdateFeed=<url> (HANDOVER, Testing tricks).
        val feed = providers.gradleProperty("marqueeUpdateFeed")
        buildConfigField("String", "UPDATE_FEED", "\"${feed.getOrElse("https://api.github.com/repos/GOD-YEH/marquee/releases/latest")}\"")
        // Every release does. A development build isn't signed like them, and does only when it's given such a copy.
        buildConfigField("boolean", "UPDATES", feed.isPresent.toString())
        // A development build can take any screen for a TV's; so does one like a release with -PmarqueePretends, to
        // measure how smooth that is (HANDOVER, Testing tricks).
        val pretends = providers.gradleProperty("marqueePretends").isPresent
        buildConfigField("boolean", "PRETENDS", "$pretends")
    }

    // What's inside and under which licenses goes along with the app, as with the others.
    sourceSets.getByName("main").assets.directories.add(rootDir.resolve("../notices").path)

    signingConfigs {
        if (signingValues.values.all { it != null }) {
            create("release") {
                storeFile = file(signingValues.getValue("MARQUEE_KEYSTORE")!!)
                storePassword = signingValues["MARQUEE_KEYSTORE_PASSWORD"]
                keyAlias = signingValues["MARQUEE_KEY_ALIAS"]
                keyPassword = signingValues["MARQUEE_KEY_PASSWORD"]
            }
        }
    }

    buildTypes {
        debug {
            buildConfigField("boolean", "PRETENDS", "true")
        }
        release {
            buildConfigField("boolean", "UPDATES", "true")
            signingConfig = signingConfigs.findByName("release")
            isMinifyEnabled = true
            isProfileable = providers.gradleProperty("marqueePretends").isPresent
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    lint {
        // Lint runs in CI (STANDARDS §12); warnings are reported, errors fail the build.
        abortOnError = true
        warningsAsErrors = false
        checkDependencies = false
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi")
    }

    // The libraries bring their few words in 80 languages; Marquee is in English.
    androidResources.localeFilters += "en"

    packaging {
        // Compressed in the APK, and unpacked for the device's own chip: three chips' video libraries are most of the download.
        jniLibs.useLegacyPackaging = true
        resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "META-INF/versions/9/OSGI-INF/MANIFEST.MF")
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(project(":core"))
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.navigation.compose)

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.compose.ui.tooling.preview)
    debugImplementation(libs.compose.ui.tooling)

    implementation(libs.media3.exoplayer)
    // Picture modes: a colour lookup table applied to each frame on the GPU.
    implementation(libs.media3.effect)
    // Single frames of a video, for the pictures over the timeline.
    implementation(libs.media3.inspector.frame)
    implementation(libs.media3.exoplayer.hls)
    implementation(libs.media3.datasource.okhttp)
    implementation(libs.media3.session)
    implementation(libs.media3.ui)
    // ASS/SSA subtitles drawn by libass, as the makers styled them (§11).
    implementation(libs.ass.media)
    // Its libass wrapper, for the Size setting.
    implementation(libs.ass.kt)

    // Installs the precompiled code profiles (Compose's own and baseline-prof.txt) on phones that
    // didn't get the app from Google Play, so scrolling is smooth from the first launch.
    implementation(libs.androidx.profileinstaller)

    implementation(libs.coil.compose)
    implementation(libs.coil.network.okhttp)

    testImplementation(libs.junit)
    testImplementation(libs.okhttp.mockwebserver)
}
