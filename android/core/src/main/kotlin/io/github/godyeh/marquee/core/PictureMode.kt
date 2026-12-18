package io.github.godyeh.marquee.core

import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * Picture mode, the same maths in every Marquee player (docs/STANDARDS.md, "Picture modes"):
 * the web and Mac player (src/web/upscaler.ts), Windows (resources/mpv/shaders/marquee-colour.glsl)
 * and this app, which applies it as a colour lookup table.
 */
enum class PictureMode(val label: String, val hint: String) {
    /** The video as it was made. */
    Standard("Standard", "The video as it was made"),

    /** Colour stretched about 1.4 times in linear light, up to the edge of what can be shown. */
    Vivid("Vivid", "Richer colour, like Infuse on a wide-colour screen"),

    /** Film and TV mastering's 2.4 gamma instead of about 2.2: deeper midtones and shadows. */
    Cinema("Cinema", "Deeper shadows and midtones, like a TV’s movie mode"),
    ;

    companion object {
        fun from(name: String?): PictureMode = entries.firstOrNull { it.name == name } ?: Standard
    }
}

/** How far Vivid stretches colour from grey, in linear light. */
const val VIVID_STRENGTH = 1.4

private const val GAMMA = 2.2
private val LUMA = doubleArrayOf(0.2126, 0.7152, 0.0722)

/** One gamma-encoded colour (each 0..1) through a picture mode. */
fun applyPictureMode(mode: PictureMode, rgb: DoubleArray): DoubleArray {
    val e = DoubleArray(3) { rgb[it].coerceIn(0.0, 1.0) }
    return when (mode) {
        PictureMode.Standard -> e
        PictureMode.Cinema -> DoubleArray(3) { e[it].pow(2.4 / GAMMA) }
        PictureMode.Vivid -> {
            val lin = DoubleArray(3) { e[it].pow(GAMMA) }
            val y = lin[0] * LUMA[0] + lin[1] * LUMA[1] + lin[2] * LUMA[2]
            val d = DoubleArray(3) { lin[it] - y }
            // Stretch, but no further than the edge of the colour range, so the strongest colours
            // keep their hue instead of clipping.
            var room = Double.MAX_VALUE
            for (c in d) {
                if (c > 1e-6) room = min(room, (1 - y) / c)
                else if (c < -1e-6) room = min(room, y / -c)
            }
            val s = min(VIVID_STRENGTH, max(1.0, room))
            DoubleArray(3) { max(0.0, y + s * d[it]).pow(1 / GAMMA) }
        }
    }
}

/**
 * The picture mode as a size³ lookup table of ARGB colours, indexed [red][green][blue], or null
 * for Standard (nothing to do).
 */
fun pictureModeLut(mode: PictureMode, size: Int = 33): Array<Array<IntArray>>? {
    if (mode == PictureMode.Standard) return null
    val step = 1.0 / (size - 1)
    return Array(size) { r ->
        Array(size) { g ->
            IntArray(size) { b ->
                val o = applyPictureMode(mode, doubleArrayOf(r * step, g * step, b * step))
                val byte = { v: Double -> (v.coerceIn(0.0, 1.0) * 255 + 0.5).toInt() }
                (0xFF shl 24) or (byte(o[0]) shl 16) or (byte(o[1]) shl 8) or byte(o[2])
            }
        }
    }
}

/** HDR and Dolby Vision video is always shown as it is. */
fun MediaSource.isHdr(): Boolean {
    val v = mediaStreams.firstOrNull { it.type == "Video" } ?: return false
    val sdr = { s: String? -> s.isNullOrBlank() || s.equals("SDR", true) || s.equals("Unknown", true) }
    return !(sdr(v.videoRange) && sdr(v.videoRangeType))
}
