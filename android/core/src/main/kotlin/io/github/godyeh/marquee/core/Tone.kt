package io.github.godyeh.marquee.core

import kotlin.math.cbrt
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

// The colour of a title's page (docs/STANDARDS.md §2.1): the app's near-black, turned a little towards its
// artwork's own colour. The same as src/tone.ts.

/** How light the page is, and the most colour it takes: enough to belong to the picture, not to be seen as a colour. */
private const val LIGHT = 0.165
private const val MOST = 0.022

private fun linear(v: Double) = if (v <= 0.04045) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4)
private fun encoded(v: Double) = if (v <= 0.0031308) v * 12.92 else 1.055 * v.pow(1 / 2.4) - 0.055

/** A page's colour for artwork of this average colour, both 0xRRGGBB (OKLab: the same hue, dark, and only so strong). */
fun pageTone(art: Int): Int {
    val r = linear((art shr 16 and 255) / 255.0)
    val g = linear((art shr 8 and 255) / 255.0)
    val b = linear((art and 255) / 255.0)
    val l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    val m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    val s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    val a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
    val c = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
    val strong = hypot(a, c)
    // Of a grey picture nothing; of a colourful one, up to the most.
    val k = if (strong < 0.004) 0.0 else min(MOST, strong * 0.6) / strong
    val x = a * k
    val y = c * k
    val l2 = (LIGHT + 0.3963377774 * x + 0.2158037573 * y).pow(3)
    val m2 = (LIGHT - 0.1055613458 * x - 0.0638541728 * y).pow(3)
    val s2 = (LIGHT - 0.0894841775 * x - 1.291485548 * y).pow(3)
    fun byte(v: Double) = (255 * encoded(v.coerceIn(0.0, 1.0))).roundToInt()
    return (byte(4.0767416621 * l2 - 3.3077115913 * m2 + 0.2309699292 * s2) shl 16) or
        (byte(-1.2684380046 * l2 + 2.6097574011 * m2 - 0.3413193965 * s2) shl 8) or
        byte(-0.0041960863 * l2 - 0.7034186147 * m2 + 1.707614701 * s2)
}
