package io.github.godyeh.marquee.player

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.MediaStream
import io.github.godyeh.marquee.core.PictureMode
import io.github.godyeh.marquee.core.SubtitleBackground
import io.github.godyeh.marquee.core.SubtitleColor
import io.github.godyeh.marquee.core.SubtitleStyle
import io.github.godyeh.marquee.core.english
import io.github.godyeh.marquee.core.trackName
import io.github.godyeh.marquee.ui.Choices
import io.github.godyeh.marquee.ui.FloatShadow
import io.github.godyeh.marquee.ui.choice
import io.github.godyeh.marquee.ui.collectIsHeldAsState
import io.github.godyeh.marquee.ui.components.focusRing
import io.github.godyeh.marquee.ui.components.pressScale
import io.github.godyeh.marquee.ui.glides
import io.github.godyeh.marquee.ui.rememberLast
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.textScale
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

enum class SheetTab(val label: String) { Subtitles("Subtitles"), Audio("Audio"), Video("Video") }

/**
 * Subtitles, sound and picture (§8), the same sheet as the desktop's and the web's (src/overlay/SettingsPanel.tsx):
 * over the control bar's right end, or beside the picture on a phone held sideways.
 */
@Composable
internal fun BoxScope.PlayerSheet(model: PlayerModel, frame: Frame) {
    val tab = rememberLast(model.sheet)
    val still = LocalReducedMotion.current
    val rise = with(LocalDensity.current) { 10.dp.roundToPx() }
    val fade = fadeIn(MqMotion.arriving(MqMotion.base))
    // It grows out of the buttons that open it.
    val origin = if (frame.short) TransformOrigin(1f, 1f) else TransformOrigin(0.65f, 1f)
    AnimatedVisibility(
        model.sheet != null,
        if (frame.short) Modifier.align(Alignment.CenterEnd).padding(end = 12.dp + frame.edges.right, top = 12.dp, bottom = 12.dp)
        else Modifier.align(Alignment.BottomEnd).padding(end = (frame.width - frame.dockWidth) / 2, bottom = frame.dockTop + 12.dp),
        enter = if (still) fade else fade + slideInVertically(MqMotion.arriving(MqMotion.base)) { rise } + scaleIn(MqMotion.arriving(MqMotion.base), 0.96f, origin),
        exit = fadeOut(MqMotion.leaving()),
        label = "sheet",
    ) {
        Box(Modifier.width(frame.sheetWidth).pokes(model)) {
            FloatShadow(MqShape.panel, y = 12, radius = 36, alpha = 0.26f)
            Column(
                Modifier
                    .fillMaxWidth()
                    .then(if (frame.short) Modifier.fillMaxHeight() else Modifier.heightIn(max = (frame.height - frame.dockTop - 40.dp - frame.edges.top).coerceIn(200.dp, 600.dp)))
                    .glass(MqShape.panel, Over.sheet)
                    .pointerInput(Unit) { detectTapGestures { } },
            ) {
                Row(Modifier.fillMaxWidth().padding(start = 14.dp, top = 7.dp, end = 6.dp, bottom = 2.dp), Arrangement.spacedBy(2.dp), Alignment.CenterVertically) {
                    Segmented("Settings for", SheetTab.entries.map { it to it.label }, tab ?: SheetTab.Subtitles, { model.openSheet(it) }, Modifier.weight(1f), stretch = true)
                    PlayerButton(R.drawable.ic_dismiss, "Close", { model.openSheet(null) }, Modifier.size(48.dp), size = 36.dp, iconSize = 16.dp)
                }
                val slide = with(LocalDensity.current) { if (still) 0 else 18.dp.roundToPx() }
                AnimatedContent(
                    tab ?: SheetTab.Subtitles,
                    transitionSpec = {
                        // Each page comes in from its side, once the words of the one before are gone.
                        val side = if (targetState.ordinal > initialState.ordinal) slide else -slide
                        (fadeIn(MqMotion.arriving(MqMotion.base, MqMotion.gap)) + slideInHorizontally(MqMotion.arriving(MqMotion.base, MqMotion.gap)) { side }) togetherWith
                            fadeOut(MqMotion.fading(MqMotion.press)) using SizeTransform { _, _ -> MqMotion.moving(MqMotion.base) }
                    },
                    label = "page",
                ) { page ->
                    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, bottom = 10.dp)) {
                        when (page) {
                            SheetTab.Subtitles -> SubtitlesPage(model)
                            SheetTab.Audio -> AudioPage(model)
                            SheetTab.Video -> VideoPage(model)
                        }
                    }
                }
            }
        }
    }
}

// ---- Pages

@Composable
private fun SubtitlesPage(model: PlayerModel) {
    val s = model.subtitleStyle
    val set = model::styleSubtitles
    val plain = SubtitleStyle()
    Section("Track", first = true) {
        TrackList(model.subtitleList, model.subtitleIndex, off = true) { model.setSubtitle(it) }
        lookOf(model.subtitleList.firstOrNull { it.index == model.subtitleIndex })?.let { Hint(it) }
    }
    Section("Text", onReset = { set(s.copy(size = plain.size, bold = plain.bold, italic = plain.italic)) }) {
        SliderRow("Size", s.size.toFloat(), 50f..200f, 5f, { "${it.roundToInt()}%" }, { set(s.copy(size = it.roundToInt())) }, plain.size.toFloat())
        SwitchRow("Bold", s.bold) { set(s.copy(bold = it)) }
        SwitchRow("Italic", s.italic) { set(s.copy(italic = it)) }
    }
    Section(
        "Style",
        onReset = { set(s.copy(color = plain.color, background = plain.background, outline = plain.outline, shadow = plain.shadow, position = plain.position)) },
    ) {
        SettingRow("Color") { Swatches(s.color) { set(s.copy(color = it)) } }
        SettingRow("Background") { Segmented("Background", SubtitleBackground.entries.map { it to it.name }, s.background, { set(s.copy(background = it)) }) }
        SliderRow("Outline", s.outline, 0f..5f, 0.5f, ::offOr, { set(s.copy(outline = it)) }, plain.outline)
        SliderRow("Shadow", s.shadow, 0f..4f, 0.5f, ::offOr, { set(s.copy(shadow = it)) }, plain.shadow)
        SliderRow("Position", s.position.toFloat(), 50f..100f, 1f, { if (it >= 100f) "Bottom" else "${100 - it.roundToInt()}% up" }, { set(s.copy(position = it.roundToInt())) }, plain.position.toFloat())
    }
    Section("Timing", onReset = { model.delaySubtitles(0) }) {
        SettingRow("Delay") { Stepper("delay", delayLabel(model.subtitleDelay)) { model.delaySubtitles(model.subtitleDelay + it) } }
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
private fun AudioPage(model: PlayerModel) {
    Section("Track", first = true) { TrackList(model.audioList, model.audioIndex, off = false) { model.setAudio(it) } }
    Section("Speed", onReset = { model.changeSpeed(1f) }) {
        Segmented("Speed", SPEEDS, model.speed, { model.changeSpeed(it) }, Modifier.fillMaxWidth(), stretch = true)
        Spacer(Modifier.height(4.dp))
    }
}

private val SPEEDS = listOf(0.5f to "0.5×", 0.75f to "0.75×", 1f to "1×", 1.25f to "1.25×", 1.5f to "1.5×", 2f to "2×")

@Composable
private fun VideoPage(model: PlayerModel) {
    Section("Picture", onReset = { model.choosePictureMode(PictureMode.Standard) }, first = true) {
        Segmented("Picture mode", PictureMode.entries.map { it to it.label }, model.pictureMode, { model.choosePictureMode(it) }, Modifier.fillMaxWidth(), stretch = true)
        Hint(
            when {
                model.pictureModeBlocked -> "HDR video is shown as it is."
                model.pictureMode == PictureMode.Vivid -> "Richer color."
                model.pictureMode == PictureMode.Cinema -> "Deeper shadows and midtones, like a TV’s movie mode."
                else -> "The video as it was made."
            },
        )
    }
    Section("Playback") { SwitchRow("Statistics", model.stats != null) { model.toggleStats() } }
}

// ---- Building blocks

@Composable
private fun Section(title: String, onReset: (() -> Unit)? = null, first: Boolean = false, content: @Composable ColumnScope.() -> Unit) {
    if (!first) Box(Modifier.fillMaxWidth().height(0.5.dp).background(Color.White.copy(alpha = 0.1f)))
    Column(Modifier.fillMaxWidth().padding(top = 10.dp, bottom = 6.dp)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 26.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            Text(title.uppercase(Locale.US), color = Over.text3, style = Heading, modifier = Modifier.semantics { contentDescription = title; heading() })
            if (onReset != null) {
                val source = remember { MutableInteractionSource() }
                val pressed by source.collectIsHeldAsState()
                val focused by source.collectIsFocusedAsState()
                val tint by animateColorAsState(if (pressed) Over.text else Over.text2, MqMotion.fading(), label = "reset")
                Text(
                    "Reset", color = tint, fontSize = MqType.Overlay.cap, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.focusRing(focused, MqShape.xs, Over.text).clickable(source, indication = null, role = Role.Button, onClickLabel = "Reset $title", onClick = onReset).padding(start = 8.dp, top = 4.dp, bottom = 4.dp),
                )
            }
        }
        content()
    }
}

@Composable
private fun Hint(text: String) {
    Text(text, color = Over.text3, fontSize = MqType.Overlay.xs, lineHeight = 1.4.em, modifier = Modifier.padding(top = 2.dp, bottom = 6.dp))
}

@Composable
private fun Label(text: String) {
    Text(text, color = Over.text, fontSize = MqType.Overlay.sm, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(86.dp * textScale()))
}

@Composable
private fun SettingRow(label: String, content: @Composable RowScope.() -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Label(label)
        Spacer(Modifier.weight(1f))
        content()
    }
}

@Composable
private fun SwitchRow(label: String, on: Boolean, onChange: (Boolean) -> Unit) {
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    Row(
        Modifier.fillMaxWidth().height(48.dp).focusRing(focused, MqShape.sm, Over.text).toggleable(on, source, indication = null, role = Role.Switch, onValueChange = onChange),
        Arrangement.SpaceBetween, Alignment.CenterVertically,
    ) {
        Label(label)
        val at by animateFloatAsState(if (on) 1f else 0f, MqMotion.spring(), label = "switch")
        val lit by animateFloatAsState(if (on) 1f else 0f, MqMotion.fading(MqMotion.base), label = "track")
        Box(
            Modifier.size(38.dp, 22.dp).drawBehind {
                drawRoundRect(lerp(Color.White.copy(alpha = 0.22f), Color.White, lit), cornerRadius = CornerRadius(size.height / 2))
                val r = 9.dp.toPx()
                val left = 2.dp.toPx() + r
                drawCircle(lerp(Color.White, Color(0xFF1C1C20), lit), r, Offset(left + 16.dp.toPx() * at, size.height / 2))
            },
        )
    }
}

@Composable
private fun SliderRow(label: String, value: Float, range: ClosedFloatingPointRange<Float>, step: Float, text: (Float) -> String, onChange: (Float) -> Unit, plain: Float) {
    Row(Modifier.fillMaxWidth().height(48.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Label(label)
        PlayerSlider(label, value, range, step, text(value), onChange, { onChange(plain) }, Modifier.weight(1f))
        Text(
            text(value), color = Over.text2, fontSize = MqType.Overlay.xs, style = Digits, textAlign = TextAlign.End, maxLines = 1, softWrap = false,
            modifier = Modifier.width(50.dp * textScale()).clearAndSetSemantics {},
        )
    }
}

/** The player's one slider: a thin track, white up to the knob. A tap or a drag sets it, a double tap puts it back. */
@Composable
private fun PlayerSlider(label: String, value: Float, range: ClosedFloatingPointRange<Float>, step: Float, text: String, onChange: (Float) -> Unit, onReset: () -> Unit, modifier: Modifier) {
    var held by remember { mutableStateOf(false) }
    val now by rememberUpdatedState(value)
    val change by rememberUpdatedState(onChange)
    val reset by rememberUpdatedState(onReset)
    val haptics = LocalHapticFeedback.current
    val still = LocalReducedMotion.current
    val knob by animateFloatAsState(if (held && !still) 1.2f else 1f, MqMotion.spring(), label = "knob")
    Box(
        modifier
            .height(48.dp)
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
                val centre = Offset(size.width * f, size.height / 2)
                val r = 6.dp.toPx() * knob
                drawCircle(Over.knobShadow, r + 1.dp.toPx(), centre + Offset(0f, 0.5.dp.toPx()))
                drawCircle(Color.White, r, centre)
            },
    )
}

/** A choice between a few things, all in view: the highlight glides to the chosen one. */
@Composable
private fun <T : Any> Segmented(label: String, options: List<Pair<T, String>>, chosen: T, onChoose: (T) -> Unit, modifier: Modifier = Modifier, stretch: Boolean = false) {
    val choices = remember { Choices() }
    Row(
        modifier
            .height(48.dp)
            // It looks 38 high; a finger has 48.
            .drawBehind {
                val off = 5.dp.toPx()
                drawRoundRect(Color.White.copy(alpha = 0.08f), Offset(0f, off), Size(size.width, size.height - off * 2), CornerRadius(10.dp.toPx()))
            }
            .padding(horizontal = 2.dp)
            .glides(choices, chosen, Over.press, radius = 8.dp, inset = 7.dp)
            .selectableGroup()
            .semantics { contentDescription = label },
        Arrangement.spacedBy(2.dp),
    ) {
        for ((key, name) in options) {
            val source = remember { MutableInteractionSource() }
            val focused by source.collectIsFocusedAsState()
            val tint by animateColorAsState(if (key == chosen) Over.text else Over.text2, MqMotion.fading(), label = "option")
            Box(
                (if (stretch) Modifier.weight(1f) else Modifier)
                    .fillMaxHeight()
                    .choice(choices, key)
                    .selectable(key == chosen, source, indication = null, role = Role.RadioButton) { onChoose(key) }
                    .padding(vertical = 7.dp)
                    .focusRing(focused, MqShape.sm, Over.text)
                    .padding(horizontal = if (stretch) 0.dp else 10.dp),
                contentAlignment = Alignment.Center,
            ) { Text(name, color = tint, fontSize = MqType.Overlay.xs, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false) }
        }
    }
}

@Composable
private fun Swatches(chosen: SubtitleColor, onChoose: (SubtitleColor) -> Unit) {
    // The last one's circle ends where the other rows do.
    Row(Modifier.selectableGroup().padding(end = 0.dp)) {
        for (c in SubtitleColor.entries) {
            val source = remember { MutableInteractionSource() }
            val pressed by source.collectIsHeldAsState()
            val focused by source.collectIsFocusedAsState()
            val on by animateFloatAsState(if (c == chosen) 1f else 0f, MqMotion.fading(), label = "chosen")
            val scale = pressScale(pressed, 0.9f)
            Box(
                Modifier
                    .size(38.dp, 48.dp)
                    .selectable(c == chosen, source, indication = null, role = Role.RadioButton) { onChoose(c) }
                    .semantics { contentDescription = c.label }
                    .drawBehind {
                        val r = 13.dp.toPx() * scale
                        val centre = Offset(size.width - 13.dp.toPx() - 3.dp.toPx(), size.height / 2)
                        drawCircle(Color(0xFF000000 or c.rgb.toLong()), r, centre)
                        if (on > 0f) {
                            drawCircle(Color(0xE6141418), r + 1.dp.toPx(), centre, alpha = on, style = Stroke(2.dp.toPx()))
                            drawCircle(Color.White, r + 2.75.dp.toPx(), centre, alpha = on, style = Stroke(1.5.dp.toPx()))
                        }
                        if (focused) drawCircle(Color.White, r + 5.dp.toPx(), centre, style = Stroke(2.dp.toPx()))
                    },
            )
        }
    }
}

@Composable
private fun Stepper(what: String, value: String, onStep: (Int) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        PlayerButton(R.drawable.ic_subtract, "Less $what", { onStep(-1) }, Modifier.size(44.dp, 48.dp), size = 36.dp, iconSize = 16.dp)
        Text(value, color = Over.text, fontSize = MqType.Overlay.xs, fontWeight = FontWeight.SemiBold, style = Digits, textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.widthIn(min = 70.dp))
        PlayerButton(R.drawable.ic_add, "More $what", { onStep(1) }, Modifier.size(44.dp, 48.dp), size = 36.dp, iconSize = 16.dp)
    }
}

private val ROW: Dp = 48.dp

@Composable
private fun TrackList(tracks: List<MediaStream>, chosen: Int?, off: Boolean, onPick: (Int) -> Unit) {
    if (tracks.isEmpty() && !off) return Hint("No tracks")
    val scroll = rememberScrollState()
    val density = LocalDensity.current
    // A long list opens at the chosen one.
    LaunchedEffect(Unit) {
        val i = tracks.indexOfFirst { it.index == chosen } + if (off) 1 else 0
        if (i > 3) scroll.scrollTo(with(density) { (ROW * (i - 2)).roundToPx() })
    }
    // A part of the next one shows there's more.
    Column(Modifier.fillMaxWidth().heightIn(max = ROW * 5.75f).verticalScroll(scroll).selectableGroup()) {
        if (off) TrackRow("Off", "", chosen == null || tracks.none { it.index == chosen }) { onPick(-1) }
        tracks.forEachIndexed { i, t ->
            val (main, extra) = trackName(t, i + 1)
            TrackRow(main, extra, t.index == chosen) { onPick(t.index) }
        }
    }
}

@Composable
private fun TrackRow(main: String, extra: String, on: Boolean, onClick: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsHeldAsState()
    val focused by source.collectIsFocusedAsState()
    val fill by animateColorAsState(if (pressed) Over.press else Color.Transparent, MqMotion.fading(if (pressed) MqMotion.press else MqMotion.fast), label = "fill")
    val tint by animateColorAsState(if (on) Over.text else Over.text2, MqMotion.fading(), label = "text")
    val tick by animateFloatAsState(if (on) 1f else 0f, MqMotion.fading(), label = "tick")
    Row(
        Modifier
            .fillMaxWidth()
            .height(ROW)
            .focusRing(focused, MqShape.sm, Over.text)
            .clip(MqShape.sm)
            .background(fill)
            .selectable(on, source, indication = null, role = Role.RadioButton, onClick = onClick),
        Arrangement.spacedBy(8.dp), Alignment.CenterVertically,
    ) {
        Icon(painterResource(R.drawable.ic_checkmark), contentDescription = null, tint = Over.text.copy(alpha = tick), modifier = Modifier.size(16.dp))
        Text(main, color = tint, fontSize = MqType.Overlay.sm, fontWeight = FontWeight.SemiBold, maxLines = 1)
        if (extra.isNotEmpty()) Text(extra, color = Over.text3, fontSize = MqType.Overlay.xs, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
