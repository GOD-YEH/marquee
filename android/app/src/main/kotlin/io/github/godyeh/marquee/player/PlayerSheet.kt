package io.github.godyeh.marquee.player

import android.view.KeyEvent
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.util.lerp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.MediaStream
import io.github.godyeh.marquee.core.PictureMode
import io.github.godyeh.marquee.core.Quality
import io.github.godyeh.marquee.core.SubtitleBackground
import io.github.godyeh.marquee.core.SubtitleColor
import io.github.godyeh.marquee.core.SubtitleStyle
import io.github.godyeh.marquee.core.english
import io.github.godyeh.marquee.core.name
import io.github.godyeh.marquee.core.rate
import io.github.godyeh.marquee.core.trackName
import io.github.godyeh.marquee.ui.Choices
import io.github.godyeh.marquee.ui.Floats
import io.github.godyeh.marquee.ui.choice
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.components.MqSwitch
import io.github.godyeh.marquee.ui.components.focusRing
import io.github.godyeh.marquee.ui.components.pressScale
import io.github.godyeh.marquee.ui.glides
import io.github.godyeh.marquee.ui.rememberLast
import io.github.godyeh.marquee.ui.solidGlass
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale
import kotlin.math.abs
import kotlin.math.roundToInt

enum class SheetTab(val label: String) {
    Subtitles("Subtitles"),
    Audio("Audio"),
    Video("Video"),

    /** Not one of the tabs but a page further in, opened from Video. */
    Quality("Quality"),
}

private val TABS = listOf(SheetTab.Subtitles, SheetTab.Audio, SheetTab.Video)

/**
 * Subtitles, sound and picture (§8), the same sheet as the desktop's and the web's (src/overlay/SettingsPanel.tsx).
 * It stands on the bar, whose buttons open it: as wide as that, as tall as what's in it, and with its tabs at its
 * foot, so they stay under the finger. On a device held upright it has the bar's place under the [picture], and
 * on a phone held sideways it's beside it. [onTall] is told how tall it is, or is about to be.
 */
@Composable
internal fun BoxScope.PlayerSheet(model: PlayerModel, frame: Frame, picture: Dp, onTall: (Dp) -> Unit) {
    val tab = rememberLast(model.sheet) ?: SheetTab.Subtitles
    val beside = frame.short
    val still = LocalReducedMotion.current
    Floats(
        model.sheet != null,
        if (beside) Modifier.align(Alignment.BottomEnd).padding(end = frame.promptEnd, bottom = frame.sheetBottom)
        else Modifier.align(Alignment.BottomCenter).padding(bottom = frame.sheetBottom),
        // Beside the picture it comes in from its side. On the bar it comes up from its foot. Either way a moment
        // after the subtitles have begun to make room.
        from = if (beside) DpOffset(28.dp, 0.dp) else DpOffset.Zero, comes = if (beside) MqMotion.slow else MqMotion.fast, after = MqMotion.gap,
    ) {
        val risen = remember { Animatable(if (beside || still) 1f else 0f) }
        LaunchedEffect(risen) { risen.animateTo(1f, MqMotion.arriving(delay = MqMotion.gap)) }
        val density = LocalDensity.current
        val further = tab == SheetTab.Quality
        // The page before this one. With keys the focus goes along into the sheet, to a page further in and back from it;
        // a tab that's pressed keeps it.
        val turned = remember { arrayOf<SheetTab?>(null, null) }
        if (turned[1] != tab) { turned[0] = turned[1]; turned[1] = tab }
        val pages = remember { mutableStateMapOf<SheetTab, Int>() }
        pages[tab]?.let { px -> SideEffect { onTall(with(density) { px.toDp() } + FOOT) } }
        Column(
            Modifier
                .width(frame.sheetWidth)
                .heightIn(max = frame.sheetMost(picture))
                .solidGlass(MqShape.sheet, MqColor.glassOver, high = true)
                .pokes(model)
                // A tap on the glass isn't one on the picture.
                .pointerInput(Unit) { detectTapGestures { } }
                .standsUp(FOOT + 6.dp) { risen.value },
        ) {
            val slide = with(density) { if (still) 0 else 18.dp.roundToPx() }
            AnimatedContent(
                tab,
                Modifier.weight(1f, fill = false),
                transitionSpec = {
                    // Each page comes in from its side, once the words of the one before are gone. The sheet's edge goes to
                    // where the new one needs it and uncovers what's in it, which stays where it is. On its way up it
                    // lets the subtitles go first.
                    val side = if (targetState.ordinal > initialState.ordinal) slide else -slide
                    (fadeIn(MqMotion.arriving(MqMotion.base, MqMotion.gap)) + slideInHorizontally(MqMotion.arriving(MqMotion.base, MqMotion.gap)) { side }) togetherWith
                        fadeOut(MqMotion.fading(MqMotion.press)) using SizeTransform(clip = true) { from, to -> if (still) snap() else MqMotion.arriving(delay = if (to.height > from.height) MqMotion.gap else 0) }
                },
                contentAlignment = Alignment.BottomCenter,
                label = "page",
            ) { page ->
                val enters = remember { turned[0] == null || SheetTab.Quality in turned }
                Page(frame.sheetWide, enters, Modifier.onSizeChanged { pages[page] = it.height }) {
                    when (page) {
                        SheetTab.Subtitles -> SubtitlesPage(model)
                        SheetTab.Audio -> AudioPage(model)
                        SheetTab.Video -> VideoPage(model)
                        SheetTab.Quality -> QualityPage(model)
                    }
                }
            }
            // 6 inside a corner of 28 leaves 22, a control's own.
            Row(Modifier.fillMaxWidth().padding(start = 6.dp, end = 6.dp, bottom = 6.dp), Arrangement.spacedBy(6.dp)) {
                AnimatedContent(
                    further,
                    Modifier.weight(1f),
                    transitionSpec = { fadeIn(MqMotion.arriving(MqMotion.base, MqMotion.gap)) togetherWith fadeOut(MqMotion.fading(MqMotion.press)) },
                    label = "foot",
                ) { page ->
                    if (page) Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        PlayerButton(R.drawable.ic_back, "Back", { model.openSheet(SheetTab.Video) }, Modifier.size(MqSize.ctlH), iconSize = 20.dp, rest = MqColor.fill)
                        Text(
                            SheetTab.Quality.label, color = Over.text, fontSize = MqType.md, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, maxLines = 1,
                            modifier = Modifier.weight(1f).semantics { heading() },
                        )
                    } else {
                        // On its way out it still stands where it was.
                        val at = tab.takeIf { it in TABS } ?: SheetTab.Video
                        Segmented("Settings for", TABS.map { it to it.label }, at, { model.openSheet(it) }, Modifier.fillMaxWidth(), stretch = true, size = MqType.sm)
                    }
                }
                PlayerButton(R.drawable.ic_close, "Close", { model.openSheet(null) }, Modifier.size(MqSize.ctlH), iconSize = 20.dp, rest = MqColor.fill)
            }
        }
    }
}

/** The tabs and the space under them. */
private val FOOT = MqSize.ctlH + 6.dp

/** From the sheet's edge to its words, and how much further out what you press in a list reaches. */
private val SIDE = 20.dp
private val OUT = 12.dp

/** Stands on its foot: [part] of the way up from its [least] height it's cut off there, and what's in it stays where it is. */
private fun Modifier.standsUp(least: Dp, part: () -> Float): Modifier = layout { m, c ->
    val p = m.measure(c)
    val height = lerp(least.roundToPx(), p.height, part()).coerceAtMost(p.height)
    layout(p.width, height) { p.place(0, height - p.height) }
}

/** What scrolls out goes softly at both [ends]. */
private fun Modifier.softEnds(ends: Dp): Modifier =
    graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }.drawWithContent {
        drawContent()
        val soft = ends.toPx() / size.height
        drawRect(Brush.verticalGradient(0f to Color.Transparent, soft to Color.Black, 1f - soft to Color.Black, 1f to Color.Transparent), blendMode = BlendMode.DstIn)
    }

// ---- Pages

/** What to choose from, and how it should be: two columns side by side where the sheet is [wide], else one under the other. */
@Composable
private fun Page(wide: Boolean, enters: Boolean, modifier: Modifier, content: @Composable () -> Unit) {
    val scroll = rememberScrollState()
    val start = remember { Start() }
    val soft = with(LocalDensity.current) { 12.dp.toPx() }
    LaunchedEffect(start) {
        withFrameNanos { }
        val at = start.place()
        if (at != null && at.bottom > scroll.viewportSize - soft) scroll.scrollTo((at.center.y - scroll.viewportSize / 2f).roundToInt())
        // Someone who touches the screen has no focus to move.
        if (enters) runCatching { start.focus.requestFocus() }
    }
    CompositionLocalProvider(LocalWide provides wide, LocalStart provides start) {
        Box(modifier.fillMaxWidth().softEnds(12.dp).verticalScroll(scroll).onPlaced { start.page = it }.padding(horizontal = SIDE - OUT, vertical = 12.dp)) { content() }
    }
}

private val LocalWide = staticCompositionLocalOf { false }

/** Where one starts on a page: at the [row] that's chosen, or the first. It's in sight from the start, and has the focus of a keyboard or a remote. */
private class Start {
    val focus = FocusRequester()
    var page: LayoutCoordinates? = null
    var row: LayoutCoordinates? = null

    fun place(): Rect? {
        val (page, row) = (page ?: return null) to (row ?: return null)
        return if (page.isAttached && row.isAttached) page.localBoundingBoxOf(row, clipBounds = false) else null
    }
}

private val LocalStart = staticCompositionLocalOf { Start() }

@Composable
private fun Modifier.starts(here: Boolean = true): Modifier {
    val start = LocalStart.current
    return if (here) focusRequester(start.focus).onPlaced { start.row = it } else this
}

@Composable
private fun Columns(first: @Composable ColumnScope.() -> Unit, second: @Composable ColumnScope.() -> Unit) {
    if (LocalWide.current) {
        // 36 from words to words, of which a row's own ends are 12 on either side.
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(36.dp - OUT * 2)) {
            Column(Modifier.weight(1f), content = first)
            Column(Modifier.weight(1f), content = second)
        }
    } else {
        Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(MqSpace.sp3)) {
            Column(content = first)
            Column(content = second)
        }
    }
}

@Composable
private fun SubtitlesPage(model: PlayerModel) {
    val s = model.subtitleStyle
    val set = model::styleSubtitles
    val plain = SubtitleStyle()
    Columns({
        TrackList(model.subtitleList, model.subtitleIndex, off = true) { model.setSubtitle(it) }
        lookOf(model.subtitleList.firstOrNull { it.index == model.subtitleIndex })?.let { Hint(it) }
        val moved = s.position != plain.position || model.subtitleDelay != 0
        Section("Position and Timing", { set(s.copy(position = plain.position)); model.delaySubtitles(0) }.takeIf { moved }) {
            SliderRow("Position", s.position.toFloat(), 50f..100f, 1f, { if (it >= 100f) "Bottom" else "${100 - it.roundToInt()}% up" }, { set(s.copy(position = it.roundToInt())) }, plain.position.toFloat())
            SettingRow("Delay") { Stepper("delay", delayLabel(model.subtitleDelay)) { model.delaySubtitles(model.subtitleDelay + it) } }
        }
    }) {
        val text = s.copy(size = plain.size, bold = plain.bold, italic = plain.italic)
        Section("Text", { set(text) }.takeIf { text != s }, first = true) {
            SliderRow("Size", s.size.toFloat(), 50f..200f, 5f, { "${it.roundToInt()}%" }, { set(s.copy(size = it.roundToInt())) }, plain.size.toFloat())
            Row(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp8)) {
                SwitchRow("Bold", s.bold, Modifier.weight(1f)) { set(s.copy(bold = it)) }
                SwitchRow("Italic", s.italic, Modifier.weight(1f)) { set(s.copy(italic = it)) }
            }
        }
        val style = s.copy(color = plain.color, background = plain.background, outline = plain.outline, shadow = plain.shadow)
        Section("Style", { set(style) }.takeIf { style != s }) {
            SettingRow("Color") { Swatches(s.color) { set(s.copy(color = it)) } }
            SettingRow("Background") { Segmented("Background", SubtitleBackground.entries.map { it to it.name }, s.background, { set(s.copy(background = it)) }) }
            SliderRow("Outline", s.outline, 0f..5f, 0.5f, ::offOr, { set(s.copy(outline = it)) }, plain.outline)
            SliderRow("Shadow", s.shadow, 0f..4f, 0.5f, ::offOr, { set(s.copy(shadow = it)) }, plain.shadow)
        }
    }
}

private fun offOr(v: Float) = if (v == 0f) "Off" else english("%.1f", v)

/** What the settings under it can do for a track that has its own look. */
private fun lookOf(s: MediaStream?): String? {
    if (s == null) return null
    val codec = s.codec.orEmpty().lowercase()
    return when {
        s.deliveryMethod == "Encode" -> "Drawn into the picture by the server, as it is."
        codec == "ass" || codec == "ssa" -> "Styled by its maker. Only Size and Delay apply."
        s.isTextSubtitleStream == false -> "Made of pictures. Only Delay applies."
        else -> null
    }
}

@Composable
private fun AudioPage(model: PlayerModel) = Columns({
    if (model.audioList.isEmpty()) Hint("This video has no sound") else TrackList(model.audioList, model.audioIndex, off = false) { model.setAudio(it) }
}) {
    Section("Speed", { model.changeSpeed(1f) }.takeIf { model.speed != 1f }, first = true) {
        Segmented("Speed", SPEEDS, model.speed, { model.changeSpeed(it) }, Modifier.fillMaxWidth(), stretch = true)
    }
}

private val SPEEDS = listOf(0.5f to "0.5×", 0.75f to "0.75×", 1f to "1×", 1.25f to "1.25×", 1.5f to "1.5×", 2f to "2×")

@Composable
private fun VideoPage(model: PlayerModel) = Columns({
    val quality = model.quality
    if (quality != null) FurtherRow(SheetTab.Quality.label, quality.line, Modifier.starts()) { model.openSheet(SheetTab.Quality) }
    Section("Picture", { model.choosePictureMode(PictureMode.Standard) }.takeIf { model.pictureMode != PictureMode.Standard }, first = quality == null) {
        Segmented("Picture mode", PictureMode.entries.map { it to it.label }, model.pictureMode, { model.choosePictureMode(it) }, Modifier.fillMaxWidth(), stretch = true)
    }
    // A finger can't rest on it to ask, as a pointer can.
    if (model.pictureModeBlocked) Hint("HDR video is shown as it is.")
}) {
    Section("Playback", first = true) { SwitchRow("Statistics", model.stats != null) { model.toggleStats() } }
}

/** The file as it is, or something smaller that the server makes of it (core/Quality.kt). */
@Composable
private fun QualityPage(model: PlayerModel) {
    // On its way out it still says what it did.
    val q = rememberLast(model.quality) ?: return
    @Composable
    fun Option(quality: Quality, main: String, extra: String, width: Dp = Dp.Unspecified) = TrackRow(main, extra, q.chosen == quality, width) { model.setQuality(quality) }
    Columns({
        Option(Quality.Auto, "Auto", if (q.chosen == Quality.Auto) q.now?.let { "${it.name} now" }.orEmpty() else "")
        Option(Quality.Original, "Original", q.file)
        Hint("Auto plays the original, or something smaller when your connection can’t keep up. Your server converts it as you watch.")
    }) {
        // As wide as the widest, so what they take stands in one line.
        val width = 44.dp * textScale()
        for (l in q.limits) Option(Quality.Most(l.bitrate), l.name, l.rate, width)
    }
}

// ---- Building blocks

/** A group of settings under a quiet heading. [first]: there's nothing over it. [onReset] when there's something to reset. */
@Composable
private fun Section(title: String, onReset: (() -> Unit)? = null, first: Boolean = false, content: @Composable ColumnScope.() -> Unit) {
    Row(Modifier.fillMaxWidth().padding(start = OUT, top = if (first) 0.dp else MqSpace.sp3).heightIn(min = 32.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
        Text(title, color = Over.muted, fontSize = MqType.xs, fontWeight = FontWeight.SemiBold, modifier = Modifier.semantics { heading() })
        val reset = rememberLast(onReset)
        val there by animateFloatAsState(if (onReset != null) 1f else 0f, MqMotion.fading(), label = "reset")
        if (reset != null && there > 0f) {
            val source = remember { MutableInteractionSource() }
            val pressed by source.collectIsHeldAsState()
            val focused by source.collectIsFocusedAsState()
            val hovered by source.collectIsHoveredAsState()
            val fill by animateColorAsState(if (pressed) MqColor.fill2 else if (hovered) MqColor.fill else MqColor.fill2.copy(alpha = 0f), MqMotion.fading(), label = "fill")
            // Its word lines up with what's under it.
            Box(
                Modifier
                    .graphicsLayer { alpha = there }
                    .focusRing(focused, MqShape.full)
                    .clip(MqShape.full)
                    .background(fill)
                    .clickable(source, indication = null, enabled = onReset != null, onClickLabel = "Reset $title", role = Role.Button, onClick = reset)
                    .heightIn(min = 28.dp)
                    .padding(horizontal = OUT),
                contentAlignment = Alignment.Center,
            ) { Text("Reset", color = Over.text, fontSize = MqType.xs, fontWeight = FontWeight.SemiBold) }
        }
    }
    Column(Modifier.fillMaxWidth().padding(horizontal = OUT), content = content)
}

@Composable
private fun Hint(text: String) {
    Text(text, color = Over.muted, fontSize = MqType.xs, lineHeight = 1.45.em, modifier = Modifier.padding(start = OUT, end = OUT, top = 6.dp, bottom = 4.dp))
}

private val ROW: Dp = 48.dp

/** A setting: its name, and at the other end what sets it. */
@Composable
private fun SettingRow(label: String, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Row(modifier.fillMaxWidth().heightIn(min = ROW), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Text(label, color = Over.text, fontSize = MqType.sm, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        content()
    }
}

/** The whole line is what's tapped. */
@Composable
private fun SwitchRow(label: String, on: Boolean, modifier: Modifier = Modifier, onChange: (Boolean) -> Unit) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    SettingRow(label, modifier.toggleable(on, source, indication = null, role = Role.Switch, onValueChange = onChange)) {
        MqSwitch(on, pressed, Modifier.focusRing(focused, MqShape.full))
    }
}

/** A setting with a page of its own, further in: what's chosen there, and the way to it. */
@Composable
private fun FurtherRow(label: String, value: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val hovered by source.collectIsHoveredAsState()
    val fill by animateColorAsState(if (pressed) MqColor.fill2 else if (hovered) MqColor.fill else MqColor.fill2.copy(alpha = 0f), MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "fill")
    Row(
        modifier
            .fillMaxWidth()
            .height(ROW)
            .focusRing(focused, MqShape.full, inside = true)
            .clip(MqShape.full)
            .background(fill)
            .clickable(source, indication = null, role = Role.Button, onClick = onClick)
            .padding(horizontal = OUT),
        Arrangement.spacedBy(6.dp), Alignment.CenterVertically,
    ) {
        Text(label, color = Over.text, fontSize = MqType.sm, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Text(value, color = Over.text2, fontSize = MqType.sm, maxLines = 1)
        Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null, tint = Over.text2, modifier = Modifier.size(16.dp))
    }
}

@Composable
private fun SliderRow(label: String, value: Float, range: ClosedFloatingPointRange<Float>, step: Float, text: (Float) -> String, onChange: (Float) -> Unit, plain: Float) {
    val larger = textScale()
    Row(Modifier.fillMaxWidth().height(ROW), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Text(label, color = Over.text, fontSize = MqType.sm, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(80.dp * larger))
        PlayerSlider(label, value, range, step, text(value), onChange, { onChange(plain) }, Modifier.weight(1f))
        Text(
            text(value), color = Over.text2, fontSize = MqType.xs, style = Digits, textAlign = TextAlign.End, maxLines = 1, softWrap = false,
            modifier = Modifier.width(50.dp * larger).clearAndSetSemantics {},
        )
    }
}

/** The player's one slider: a thin track, white up to the knob. A tap or a drag sets it, a double tap puts it back; the arrows move it by a step. */
@Composable
private fun PlayerSlider(label: String, value: Float, range: ClosedFloatingPointRange<Float>, step: Float, text: String, onChange: (Float) -> Unit, onReset: () -> Unit, modifier: Modifier) {
    var held by remember { mutableStateOf(false) }
    val now by rememberUpdatedState(value)
    val change by rememberUpdatedState(onChange)
    val reset by rememberUpdatedState(onReset)
    val haptics = LocalHapticFeedback.current
    val still = LocalReducedMotion.current
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    val hovered by source.collectIsHoveredAsState()
    val knob by animateFloatAsState(if ((held || hovered || focused) && !still) 1.25f else 1f, MqMotion.spring(), label = "knob")
    Box(
        modifier
            .height(ROW)
            .onKeyEvent {
                val by = when (it.nativeKeyEvent.keyCode) {
                    KeyEvent.KEYCODE_DPAD_LEFT -> -step
                    KeyEvent.KEYCODE_DPAD_RIGHT -> step
                    else -> return@onKeyEvent false
                }
                val to = (now + by).coerceIn(range)
                if (it.type == KeyEventType.KeyDown && abs(to - now) > step / 2) change(to)
                // At the end of it, the same arrow goes on to what's beside it.
                it.type != KeyEventType.KeyDown || abs(to - now) > step / 2 || it.nativeKeyEvent.repeatCount > 0
            }
            .focusable(interactionSource = source)
            .hoverable(source)
            .pointerInput(range, step) {
                var tappedAt = 0L
                awaitEachGesture {
                    val down = awaitFirstDown()
                    fun pick(x: Float) {
                        val v = range.start + (x / size.width).coerceIn(0f, 1f) * (range.endInclusive - range.start)
                        val to = ((v / step).roundToInt() * step).coerceIn(range)
                        if (abs(to - now) < step / 2) return
                        haptics.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick)
                        change(to)
                    }
                    while (true) {
                        val c = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                        if (c.isConsumed) break
                        val gone = c.position - down.position
                        if (!c.pressed) {
                            if (!held) {
                                if (c.uptimeMillis - tappedAt < 300) reset() else pick(c.position.x)
                                tappedAt = c.uptimeMillis
                            }
                            c.consume()
                            break
                        }
                        // Up or down: that's the sheet scrolling.
                        if (!held && abs(gone.y) > viewConfiguration.touchSlop) break
                        if (!held && abs(gone.x) > viewConfiguration.touchSlop) held = true
                        if (held) {
                            c.consume()
                            pick(c.position.x)
                        }
                    }
                    held = false
                }
            }
            .semantics {
                contentDescription = label
                stateDescription = text
                progressBarRangeInfo = ProgressBarRangeInfo(value, range, ((range.endInclusive - range.start) / step).roundToInt() - 1)
                setProgress { t ->
                    onChange(((t / step).roundToInt() * step).coerceIn(range))
                    true
                }
            }
            .drawBehind {
                val f = ((value - range.start) / (range.endInclusive - range.start)).coerceIn(0f, 1f)
                val h = 4.dp.toPx()
                val top = (size.height - h) / 2
                drawRoundRect(Over.track, Offset(0f, top), Size(size.width, h), CornerRadius(h / 2))
                drawRoundRect(Color.White, Offset(0f, top), Size(size.width * f, h), CornerRadius(h / 2))
                drawKnob(Offset(size.width * f, size.height / 2), knob)
                if (focused) drawCircle(MqColor.focus, 6.dp.toPx() * knob + 3.dp.toPx(), Offset(size.width * f, size.height / 2), style = Stroke(2.dp.toPx()))
            },
    )
}

/** Several side by side, as the pages' tabs: one lit pill that glides to the choice. */
@Composable
private fun <T : Any> Segmented(label: String, options: List<Pair<T, String>>, chosen: T, onChoose: (T) -> Unit, modifier: Modifier = Modifier, stretch: Boolean = false, size: TextUnit = MqType.xs) {
    val choices = remember { Choices() }
    Row(
        modifier
            .height(MqSize.ctlH)
            .background(MqColor.fill, MqShape.full)
            .padding(horizontal = MqSize.inset)
            .glides(choices, chosen, MqColor.fill3, inset = MqSize.inset)
            .selectableGroup()
            .semantics { contentDescription = label },
    ) {
        for ((key, name) in options) {
            val source = remember { MutableInteractionSource() }
            val focused by source.collectIsFocusedAsState()
            val hovered by source.collectIsHoveredAsState()
            val tint by animateColorAsState(if (key == chosen || hovered) Over.text else Over.text2, MqMotion.fading(), label = "option")
            Box(
                (if (stretch) Modifier.weight(1f) else Modifier)
                    .fillMaxHeight()
                    .choice(choices, key)
                    .selectable(key == chosen, source, indication = null, role = Role.RadioButton) { onChoose(key) }
                    .padding(vertical = MqSize.inset)
                    .focusRing(focused, MqShape.full, inside = true)
                    .fillMaxHeight()
                    .padding(horizontal = if (stretch) 0.dp else 11.dp),
                contentAlignment = Alignment.Center,
            ) { Text(name, color = tint, fontSize = size, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false) }
        }
    }
}

@Composable
private fun Swatches(chosen: SubtitleColor, onChoose: (SubtitleColor) -> Unit) {
    // 28 across and 12 apart; each takes a finger halfway to the next one. The last one ends where the other rows do.
    Row(Modifier.offset(x = 6.dp).selectableGroup()) {
        for (c in SubtitleColor.entries) {
            val source = remember { MutableInteractionSource() }
            val pressed by source.collectIsHeldAsState()
            val focused by source.collectIsFocusedAsState()
            val on by animateFloatAsState(if (c == chosen) 1f else 0f, MqMotion.fading(), label = "chosen")
            val scale = pressScale(pressed, 0.9f)
            Box(
                Modifier
                    .size(40.dp, ROW)
                    .selectable(c == chosen, source, indication = null, role = Role.RadioButton) { onChoose(c) }
                    .semantics { contentDescription = c.label }
                    .drawBehind {
                        val r = 14.dp.toPx() * scale
                        drawCircle(Color(0xFF000000 or c.rgb.toLong()), r)
                        if (on > 0f) {
                            drawCircle(MqColor.glassSolid, r + 1.dp.toPx(), alpha = on, style = Stroke(2.dp.toPx()))
                            drawCircle(Color.White, r + 3.dp.toPx(), alpha = on, style = Stroke(2.dp.toPx()))
                        }
                        if (focused) drawCircle(MqColor.focus, r + 5.dp.toPx(), style = Stroke(2.dp.toPx()))
                    },
            )
        }
    }
}

@Composable
private fun Stepper(what: String, value: String, onStep: (Int) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        PlayerButton(R.drawable.ic_subtract, "Less $what", { onStep(-1) }, Modifier.size(MqSize.ctlH), iconSize = 16.dp, rest = MqColor.fill2)
        Text(value, color = Over.text, fontSize = MqType.xs, fontWeight = FontWeight.SemiBold, style = Digits, textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.widthIn(min = 76.dp))
        PlayerButton(R.drawable.ic_add, "More $what", { onStep(1) }, Modifier.size(MqSize.ctlH), iconSize = 16.dp, rest = MqColor.fill2)
    }
}

/** The tracks come first, right under the tab that names them. A long list scrolls by itself, so what's under it is never far. */
@Composable
private fun TrackList(tracks: List<MediaStream>, chosen: Int?, off: Boolean, onPick: (Int) -> Unit) {
    val scroll = rememberScrollState()
    val density = LocalDensity.current
    // It opens at the chosen one.
    LaunchedEffect(Unit) {
        val i = tracks.indexOfFirst { it.index == chosen } + if (off) 1 else 0
        if (i > 3) scroll.scrollTo(with(density) { (MqSize.ctlH * (i - 2)).roundToPx() })
    }
    // A part of the next one shows there's more.
    Column(Modifier.fillMaxWidth().heightIn(max = MqSize.ctlH * 4.6f).clip(RoundedCornerShape(MqSize.ctlH / 2)).verticalScroll(scroll).selectableGroup()) {
        if (off) TrackRow("Off", "", chosen == null || tracks.none { it.index == chosen }) { onPick(-1) }
        tracks.forEachIndexed { i, t ->
            val (main, extra) = trackName(t, i + 1)
            TrackRow(main, extra, t.index == chosen) { onPick(t.index) }
        }
    }
}

/** As in the pages' menus: a tick at the choice. [width]: what [main] takes at least, where the [extra] of several stand in one line. */
@Composable
private fun TrackRow(main: String, extra: String, on: Boolean, width: Dp = Dp.Unspecified, onClick: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val hovered by source.collectIsHoveredAsState()
    val fill by animateColorAsState(if (pressed) MqColor.fill2 else if (hovered) MqColor.fill else MqColor.fill2.copy(alpha = 0f), MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "fill")
    val tint by animateColorAsState(if (on) Over.text else Over.text2, MqMotion.fading(), label = "text")
    val tick by animateFloatAsState(if (on) 1f else 0f, MqMotion.fading(), label = "tick")
    Row(
        Modifier
            .fillMaxWidth()
            .height(MqSize.ctlH)
            .starts(on)
            .focusRing(focused, MqShape.full, inside = true)
            .clip(MqShape.full)
            .background(fill)
            .selectable(on, source, indication = null, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = OUT),
        Arrangement.spacedBy(10.dp), Alignment.CenterVertically,
    ) {
        Icon(painterResource(R.drawable.ic_check), contentDescription = null, tint = MqColor.accent.copy(alpha = tick), modifier = Modifier.size(16.dp))
        Text(main, color = tint, fontSize = MqType.sm, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium, maxLines = 1, modifier = Modifier.widthIn(min = width))
        if (extra.isNotEmpty()) Text(extra, color = Over.muted, fontSize = MqType.xs, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
