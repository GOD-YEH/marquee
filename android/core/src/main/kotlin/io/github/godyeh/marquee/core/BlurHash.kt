package io.github.godyeh.marquee.core

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sign

// BlurHash: the server describes each picture in a few letters, enough to draw a soft version of it
// while the picture itself is on its way (https://blurha.sh). Same as src/blurhash.ts.

private const val DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~"

private fun read(s: String) = s.fold(0) { n, c -> n * 83 + DIGITS.indexOf(c) }
private fun toLinear(v: Int) = if (v <= 10) v / 3294.6 else ((v / 255.0 + 0.055) / 1.055).pow(2.4)
private fun toByte(v: Double): Int {
    val x = v.coerceIn(0.0, 1.0)
    return (255 * if (x <= 0.0031308) x * 12.92 else 1.055 * x.pow(1 / 2.4) - 0.055).roundToInt()
}
private fun signedSquare(v: Double) = sign(v) * v * v

/** The picture's average colour as 0xRRGGBB; null without a (valid) hash. */
fun blurColour(hash: String?): Int? {
    if (hash == null || hash.length < 6 || hash.any { it !in DIGITS }) return null
    return read(hash.substring(2, 6)).takeIf { it <= 0xFFFFFF }
}

/** The picture as opaque ARGB pixels, [w] by [h]; null when [hash] isn't one. */
fun blurPixels(hash: String, w: Int, h: Int): IntArray? {
    if (hash.length < 6 || hash.any { it !in DIGITS }) return null
    val size = read(hash.take(1))
    val nx = size % 9 + 1
    val ny = size / 9 + 1
    if (hash.length != 4 + 2 * nx * ny) return null
    val max = (read(hash.substring(1, 2)) + 1) / 166.0
    val parts = Array(nx * ny) { i ->
        if (i == 0) {
            val v = read(hash.substring(2, 6))
            doubleArrayOf(toLinear(v shr 16), toLinear(v shr 8 and 255), toLinear(v and 255))
        } else {
            val v = read(hash.substring(4 + i * 2, 6 + i * 2))
            DoubleArray(3) { c -> signedSquare((listOf(v / 361, v / 19 % 19, v % 19)[c] - 9) / 9.0) * max }
        }
    }
    val cx = Array(nx) { i -> DoubleArray(w) { x -> cos(PI * i * x / w) } }
    val cy = Array(ny) { j -> DoubleArray(h) { y -> cos(PI * j * y / h) } }
    return IntArray(w * h) { at ->
        val x = at % w
        val y = at / w
        var r = 0.0
        var g = 0.0
        var b = 0.0
        for (j in 0 until ny) for (i in 0 until nx) {
            val k = cx[i][x] * cy[j][y]
            val c = parts[j * nx + i]
            r += c[0] * k
            g += c[1] * k
            b += c[2] * k
        }
        (0xFF shl 24) or (toByte(r) shl 16) or (toByte(g) shl 8) or toByte(b)
    }
}
