package io.github.godyeh.marquee.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdatesTest {
    @Test
    fun comparesVersionsByNumber() {
        assertTrue(isNewerVersion("0.3.1", "0.3.0"))
        assertTrue(isNewerVersion("v0.3.10", "0.3.9"))
        assertTrue(isNewerVersion("1.0", "0.9.9"))
        assertTrue(isNewerVersion("0.3.0.1", "0.3.0"))
        assertFalse(isNewerVersion("0.3.0", "0.3.0"))
        assertFalse(isNewerVersion("0.3.0", "0.3"))
        assertFalse(isNewerVersion("0.2.9", "0.3.0"))
        assertFalse(isNewerVersion("0.4.0-beta", "0.3.0"))
        assertFalse(isNewerVersion("", "0.3.0"))
    }

    private fun release(tag: String, vararg assets: String) = """
        {"tag_name": "$tag", "html_url": "https://github.com/o/r/releases/tag/$tag",
         "assets": [${assets.joinToString()}]}
    """.trimIndent()

    private fun asset(name: String, size: Long = 100, digest: String? = null) =
        """{"name": "$name", "size": $size, "browser_download_url": "https://github.com/o/r/releases/download/x/$name"${digest?.let { ", \"digest\": \"$it\"" } ?: ""}}"""

    @Test
    fun findsTheApkInARelease() {
        val r = parseAppRelease(
            release(
                "v0.3.2",
                asset("Marquee-Setup-0.3.2.exe", 90_000_000),
                // The one with a name that stays is for downloading by hand.
                asset("Marquee-Android.apk", 15_600_000),
                asset("Marquee-Android-0.3.2.aab", 12_000_000),
                asset("Marquee-Android-0.3.2.apk", 15_600_000, "sha256:ABCDEF0123"),
            ),
        )!!
        assertEquals("0.3.2", r.version)
        assertEquals("https://github.com/o/r/releases/download/x/Marquee-Android-0.3.2.apk", r.apkUrl)
        assertEquals(15_600_000L, r.apkSize)
        assertEquals("abcdef0123", r.sha256)
        assertEquals("https://github.com/o/r/releases/tag/v0.3.2", r.pageUrl)
    }

    @Test
    fun noApkOrNoReleaseMeansNothingToInstall() {
        assertNull(parseAppRelease(release("v0.3.2", asset("Marquee-Setup-0.3.2.exe"))))
        assertNull(parseAppRelease(release("nightly", asset("Marquee-Android-x.apk"))))
        assertNull(parseAppRelease("""{"message": "Not Found"}"""))
        assertNull(parseAppRelease("not json"))
        assertNull(parseAppRelease(release("v0.3.2", asset("Marquee-Android-0.3.2.apk", digest = "md5:1")))?.sha256)
    }
}
