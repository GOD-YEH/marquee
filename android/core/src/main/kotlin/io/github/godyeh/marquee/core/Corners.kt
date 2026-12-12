package io.github.godyeh.marquee.core

/**
 * Inner corner radius for a shape nested in the corner of another (STANDARDS §3).
 *
 * [outer] is the parent's outer radius R, [gap] the distance d between the two outer edges along a
 * straight side (an inside stroke counts once: stroke width + padding), and [standalone] the radius
 * B the child has on its own. Close together the two arcs share a centre; further apart the inner
 * corner eases towards its own radius so it doesn't look too round or too sharp:
 * - d ≤ 0.5R: r = R − d
 * - 0.5R < d ≤ 1.25R: r = 0.5R
 * - 1.25R < d < 2R: r moves linearly from 0.5R to B
 * - d ≥ 2R: r = B
 * The result never exceeds half the child's [shortSide]. Use it only where the gap is the same on
 * both sides of the corner; capsules keep their own shape.
 */
fun nestedRadius(outer: Float, gap: Float, standalone: Float, shortSide: Float = Float.POSITIVE_INFINITY): Float {
    val half = 0.5f * outer
    val r = when {
        gap <= half -> outer - gap
        gap <= 1.25f * outer -> half
        gap < 2f * outer -> half + (standalone - half) * (gap - 1.25f * outer) / (0.75f * outer)
        else -> standalone
    }
    return r.coerceIn(0f, shortSide / 2f)
}
