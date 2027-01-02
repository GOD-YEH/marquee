// Plain Kotlin (no Android) so the Jellyfin client and its rules can be unit-tested on any JVM.
plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

// What both sides read: how Chinese characters are said (Pinyin.kt).
sourceSets.main { resources.srcDir("../../shared") }

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    api(libs.kotlinx.coroutines.core)
    api(libs.kotlinx.serialization.json)
    api(libs.okhttp)
    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}

tasks.test {
    // The examples of rules that are written twice, which the desktop's tests read too.
    inputs.dir("../../tests/examples")
    // With a real server (RealServerTest) they always run: its answers aren't the same twice.
    val server = System.getenv("MARQUEE_SERVER")
    inputs.property("server", server.orEmpty())
    outputs.upToDateWhen { server == null }
    outputs.cacheIf { server == null }
    testLogging { exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
