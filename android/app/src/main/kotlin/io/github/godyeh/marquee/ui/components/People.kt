package io.github.godyeh.marquee.ui.components

import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.godyeh.marquee.core.CastMember
import io.github.godyeh.marquee.core.initials
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.artSpot
import io.github.godyeh.marquee.ui.rememberArtSpot
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType

@Composable
private fun PeopleRow(scrolls: Boolean = true, entry: RowEntry? = null, content: LazyListScope.() -> Unit) {
    val layout = LocalMqLayout.current
    Column(Modifier.padding(bottom = rowGap())) {
        RowHead("Cast & Crew", Modifier.padding(horizontal = layout.pad))
        Spacer(Modifier.height(underHead()))
        RowInView {
            LazyRow(
                modifier = Modifier.enteredBy(entry),
                contentPadding = PaddingValues(horizontal = layout.pad), userScrollEnabled = scrolls,
                horizontalArrangement = Arrangement.spacedBy(if (layout.compact) MqSpace.sp4 else MqSpace.sp6), content = content,
            )
        }
    }
}

/** Who's in it: round photos with a name and the part. A photo goes along to the person's page. */
@Composable
fun CastRow(cast: List<CastMember>) {
    val compact = LocalMqLayout.current.compact
    val entry = rememberRowEntry()
    val to = entry?.into(cast.map { it.person.id })
    PeopleRow(entry = entry) { items(cast, key = { it.person.id }) { PersonTile(it, if (compact) 84 else 104, Modifier.entry(entry, it.person.id, to)) } }
}

@Composable
private fun PersonTile(who: CastMember, photo: Int, modifier: Modifier) {
    val nav = LocalNav.current
    val jf = LocalJf.current
    val p = who.person
    val art = remember(jf, p) { jf.personImage(p) }
    val spot = rememberArtSpot(p.id, art, corner = (photo / 2).dp)
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    Pressable(
        onClick = { nav.go(Routes.person(p.id, p.name), spot) },
        label = listOf(p.name, who.part).filter { it.isNotEmpty() }.joinToString(", "),
        name = p.id,
        shape = MqShape.box,
        clips = false,
        grows = cardScale(),
        ring = null,
        source = source,
        modifier = modifier.width(photo.dp),
    ) {
        Column(Modifier.fillMaxWidth().clearAndSetSemantics {}, horizontalAlignment = Alignment.CenterHorizontally) {
            Artwork(
                art, Modifier.size(photo.dp).focusRing(focused, MqShape.full).artSpot(spot, nav.carries), shape = MqShape.full, fallback = initials(p.name),
                fallbackStyle = MaterialTheme.typography.bodyLarge.copy(fontSize = MqType.xl2),
            )
            Text(
                p.name, color = MqColor.text, fontSize = MqType.xs, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
                maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = 1.35.em, modifier = Modifier.padding(top = if (photo < 100) MqSpace.sp2 else MqSpace.sp3),
            )
            if (who.part.isNotEmpty()) {
                Text(who.part, color = MqColor.muted, fontSize = MqType.xs2, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
            }
        }
    }
}

@Composable
fun SkeletonPeople() {
    val compact = LocalMqLayout.current.compact
    PeopleRow(scrolls = false) {
        items(if (compact) 5 else 9) {
            Column(Modifier.width(if (compact) 84.dp else 104.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                SkeletonBox(Modifier.size(if (compact) 84.dp else 104.dp), MqShape.full)
                Spacer(Modifier.height(MqSpace.sp3))
                SkeletonBox(Modifier.width(72.dp).height(12.dp))
            }
        }
    }
}
