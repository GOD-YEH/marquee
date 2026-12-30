package io.github.godyeh.marquee.ui.screens

import android.content.Context
import android.hardware.input.InputManager
import android.os.Build
import android.view.InputDevice
import android.view.KeyEvent
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.ui.components.GroupRow
import io.github.godyeh.marquee.ui.components.MqGroup
import io.github.godyeh.marquee.ui.components.MqSheet
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.isTv

/** One thing that can be done, and what does it. */
private class Does(val what: String, vararg val by: String)

/** What Marquee is steered with besides fingers, and what each of its buttons does (docs/SHORTCUTS.md has the same). */
private enum class Steering(val row: String, val pages: List<Does>, val player: List<Does>) {
    Controller(
        "Controller Buttons",
        pages = listOf(
            Does("Open or press", "A"), Does("Back", "B"), Does("What a title can do", "X"), Does("Search", "Y"), Does("Play a title", "Start"),
            Does("The place beside this one", "L1", "R1"), Does("Up and down the page", "L2", "R2"), Does("Scroll", "Right Stick"),
        ),
        player = listOf(
            Does("Play or pause", "A", "Start"), Does("Back or forward 10 seconds", "←", "→", "L1", "R1"), Does("Back or forward a minute", "L2", "R2"),
            Does("Go to the controls", "↑", "↓"), Does("Subtitles", "X"), Does("Sound and picture", "Y"), Does("Fill the screen", "Select"),
            Does("Volume", "Right Stick"), Does("Close", "B"),
        ),
    ),
    Remote(
        "Remote Buttons",
        pages = listOf(
            Does("Open or press", "OK"), Does("What a title can do", "Hold OK", "Menu"), Does("Play a title", "Play"),
            Does("Up and down the page", "CH +", "CH −"), Does("Back", "Back"),
        ),
        player = listOf(
            Does("Play or pause", "OK", "Play"), Does("Back or forward 10 seconds", "←", "→"), Does("Go to the controls", "↑", "↓"),
            Does("Subtitles", "CC"), Does("Sound and picture", "Menu"), Does("Chapters, next episode", "Previous", "Next"), Does("Close", "Back"),
        ),
    ),
    Keyboard(
        "Keyboard Shortcuts",
        pages = listOf(
            Does("Search", "Ctrl F"), Does("Reload the page", "Ctrl R"), Does("Settings", "Ctrl ,"), Does("What a title can do", "Menu"),
            Does("Up and down the page", "Page Up", "Page Down"), Does("Back", "Esc"),
        ),
        player = listOf(
            Does("Play or pause", "Space"), Does("Back or forward 10 seconds", "←", "→"), Does("Back or forward a minute", "Shift ←", "Shift →"),
            Does("Volume", "↑", "↓"), Does("Mute", "M"), Does("Fill the screen", "F"), Does("Next subtitles", "S"), Does("Subtitles earlier or later", "Z", "X"),
            Does("Next audio track", "A"), Does("Next episode", "N"), Does("Skip what’s offered", "Enter"), Does("Statistics", "I"), Does("Close", "Esc"),
        ),
    );

    companion object {
        /** What [d] is, if it's one of them. A TV's own remote is part of the TV; a phone's own keys aren't meant. */
        fun of(d: InputDevice, tv: Boolean): Steering? = when {
            d.isVirtual || !tv && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !d.isExternal -> null
            d.supportsSource(InputDevice.SOURCE_GAMEPAD) || d.supportsSource(InputDevice.SOURCE_JOYSTICK) -> Controller
            d.keyboardType == InputDevice.KEYBOARD_TYPE_ALPHABETIC -> Keyboard
            d.supportsSource(InputDevice.SOURCE_DPAD) && d.hasKeys(KeyEvent.KEYCODE_DPAD_UP)[0] -> Remote
            else -> null
        }
    }
}

/** What's connected now, with its name. */
@Composable
private fun rememberSteering(): Map<Steering, String> {
    val manager = LocalContext.current.getSystemService(Context.INPUT_SERVICE) as InputManager
    val tv = LocalConfiguration.current.isTv
    fun all() = manager.inputDeviceIds.toList().mapNotNull { manager.getInputDevice(it) }.mapNotNull { d -> Steering.of(d, tv)?.let { it to d.name } }.reversed().toMap().toSortedMap().toMap()
    var there: Map<Steering, String> by remember(manager, tv) { mutableStateOf(all()) }
    DisposableEffect(manager, tv) {
        val listener = object : InputManager.InputDeviceListener {
            override fun onInputDeviceAdded(id: Int) = look()
            override fun onInputDeviceRemoved(id: Int) = look()
            override fun onInputDeviceChanged(id: Int) = look()
            private fun look() {
                there = all()
            }
        }
        manager.registerInputDeviceListener(listener, null)
        onDispose { manager.unregisterInputDeviceListener(listener) }
    }
    return there
}

/** What each button does, for as long as there's something with buttons connected. */
@Composable
internal fun Controls() {
    val there = rememberSteering()
    if (there.isEmpty()) return
    var open by remember { mutableStateOf<Steering?>(null) }
    MqGroup("Controls") {
        there.forEach { (it, name) ->
            GroupRow(it.row, sub = name.ifBlank { null }, onClick = { open = it }) {
                Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(18.dp))
            }
        }
    }
    open?.let { Buttons(it) { open = null } }
}

@Composable
private fun Buttons(of: Steering, onDismiss: () -> Unit) = MqSheet(of.row, onDismiss) {
    for ((heading, all) in listOf("On Every Page" to of.pages, "While Something Plays" to of.player)) {
        Text(
            heading, color = MqColor.muted, fontSize = MqType.sm, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(start = MqSpace.sp4, top = MqSpace.sp4, bottom = MqSpace.sp1).semantics { heading() },
        )
        all.forEach { line -> ButtonLine(line) }
    }
}

/** It can have the focus, so that a remote gets to the end of them. */
@Composable
private fun ButtonLine(it: Does) {
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    Row(
        Modifier.fillMaxWidth().background(if (focused) MqColor.fill2 else Color.Transparent, MqShape.full).focusable(interactionSource = source)
            .heightIn(min = 40.dp).padding(horizontal = MqSpace.sp4).semantics(mergeDescendants = true) {},
        horizontalArrangement = Arrangement.spacedBy(MqSpace.sp1), verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(it.what, color = MqColor.text2, fontSize = MqType.md, modifier = Modifier.weight(1f).padding(end = MqSpace.sp2))
        it.by.forEach { key ->
            Box(Modifier.background(MqColor.fill2, MqShape.xs).heightIn(min = 24.dp).widthIn(min = 28.dp).padding(horizontal = MqSpace.sp2), contentAlignment = Alignment.Center) {
                Text(key, color = MqColor.text, fontSize = MqType.xs, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, maxLines = 1)
            }
        }
    }
}
