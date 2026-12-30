package io.github.godyeh.marquee.ui.components

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.linksOf
import io.github.godyeh.marquee.core.serverPage
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqSize

/** Opens a page in the browser, or says that there's none to open it with. */
@Composable
fun rememberVisit(): (String) -> Unit {
    val app = LocalApp.current
    val links = LocalUriHandler.current
    return remember(app, links) { { url -> runCatching { links.openUri(url) }.onFailure { app.notify("There’s no browser to open this page with", error = true) } } }
}

/** A title's or a person's pages elsewhere (TMDB, IMDb, the server's website), in a menu under a round button; on a phone, in a sheet. */
@Composable
fun LinksButton(item: Item, modifier: Modifier = Modifier, wide: Boolean = false) {
    val visit = rememberVisit()
    val server = LocalJf.current.session.server
    var open by remember { mutableStateOf(false) }
    val links = linksOf(item.externalUrls)
    Box(modifier) {
        MqIconButton(R.drawable.ic_out, "Open in Browser", { open = true }, round = true, wide = wide, iconSize = 18.dp)
        if (LocalMqLayout.current.compact) {
            if (open) MqSheet("Open in Browser", { open = false }) { sheet ->
                links.forEach { l -> SheetItem(l.name, R.drawable.ic_out) { sheet.close { visit(l.url) } } }
                if (links.isNotEmpty()) SheetLine()
                SheetItem("Jellyfin", R.drawable.ic_out) { sheet.close { visit(serverPage(server, item)) } }
            }
        } else MqDropdown(open, { open = false }) {
            val row = @Composable { name: String, url: String ->
                MenuRow(name, R.drawable.ic_out, MqColor.muted, MqColor.text, MenuItemShape, false, null, Modifier.padding(horizontal = MqSize.inset)) { open = false; visit(url) }
            }
            links.forEach { l -> row(l.name, l.url) }
            if (links.isNotEmpty()) SheetLine()
            row("Jellyfin", serverPage(server, item))
        }
    }
}
