package io.github.godyeh.marquee.player

import android.content.Context
import android.os.Looper
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.RelativeSizeSpan
import androidx.annotation.OptIn
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.text.TextOutput

/**
 * Media3's own text subtitles with one fix: lines shown at the same time in the same place are
 * stacked instead of drawn over each other. Media3 draws every cue at its own position, so two
 * lines at the bottom (a bilingual file, or overlapping SRT entries) land on top of one another.
 * ASS and SSA don't come through here: libass draws those (PlayerModel).
 */
@OptIn(UnstableApi::class)
class StackingRenderersFactory(context: Context) : DefaultRenderersFactory(context) {
    override fun buildTextRenderers(
        context: Context,
        output: TextOutput,
        outputLooper: Looper,
        extensionRendererMode: Int,
        out: ArrayList<Renderer>,
    ) = super.buildTextRenderers(context, StackedCues(output), outputLooper, extensionRendererMode, out)
}

@OptIn(UnstableApi::class)
private class StackedCues(private val output: TextOutput) : TextOutput {
    override fun onCues(cueGroup: CueGroup) = output.onCues(CueGroup(stackCues(cueGroup.cues), cueGroup.presentationTimeUs))

    @Deprecated("Media3 still calls it next to onCues(CueGroup).")
    @Suppress("DEPRECATION")
    override fun onCues(cues: List<Cue>) = output.onCues(stackCues(cues))
}

/**
 * Joins text cues that would be drawn in the same place into one, a line each, so they stack.
 * The larger line goes on top (in a bilingual file that's usually the main language), then file
 * order. A smaller line keeps its size relative to the larger one. Pictures and cues anywhere else
 * pass through as they are.
 */
@OptIn(UnstableApi::class)
fun stackCues(cues: List<Cue>): List<Cue> {
    if (cues.size < 2) return cues
    val out = ArrayList<Cue>(cues.size)
    val groups = LinkedHashMap<List<Any?>, MutableList<Cue>>()
    for (c in cues) {
        if (c.text == null || c.bitmap != null) {
            out += c
            continue
        }
        val place = listOf(c.line, c.lineType, c.lineAnchor, c.position, c.positionAnchor, c.verticalType, c.textAlignment)
        groups.getOrPut(place) { ArrayList(2) } += c
    }
    for (g in groups.values) out += if (g.size == 1) g[0] else join(g)
    return out
}

@OptIn(UnstableApi::class)
private fun join(group: List<Cue>): Cue {
    fun size(c: Cue) = if (c.textSizeType != Cue.TYPE_UNSET && c.textSize != Cue.DIMEN_UNSET) c.textSize else 0f
    val ordered = group.sortedByDescending(::size) // stable: equal sizes keep file order
    val largest = size(ordered[0])
    val text = SpannableStringBuilder()
    ordered.forEachIndexed { i, c ->
        if (i > 0) text.append('\n')
        val start = text.length
        text.append(c.text)
        val s = size(c)
        if (largest > 0f && s > 0f && s < largest) {
            text.setSpan(RelativeSizeSpan(s / largest), start, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
    }
    return ordered[0].buildUpon().setText(text).build()
}
