package io.github.godyeh.marquee.ui.screens

import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.AHEAD
import io.github.godyeh.marquee.core.ApiException
import io.github.godyeh.marquee.core.Art
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.MediaSource
import io.github.godyeh.marquee.core.aboutHere
import io.github.godyeh.marquee.core.castOf
import io.github.godyeh.marquee.core.codecName
import io.github.godyeh.marquee.core.downloadLine
import io.github.godyeh.marquee.core.english
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.core.formatRuntime
import io.github.godyeh.marquee.core.inProgress
import io.github.godyeh.marquee.core.isDownloadable
import io.github.godyeh.marquee.core.mediaBadges
import io.github.godyeh.marquee.core.pickAudio
import io.github.godyeh.marquee.core.pickSubtitle
import io.github.godyeh.marquee.core.pictureOf
import io.github.godyeh.marquee.core.progressPct
import io.github.godyeh.marquee.core.remaining
import io.github.godyeh.marquee.core.trackName
import io.github.godyeh.marquee.player.PlayRequest
import io.github.godyeh.marquee.ui.Acting
import io.github.godyeh.marquee.ui.Arrives
import io.github.godyeh.marquee.ui.Flight
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.LocalScreen
import io.github.godyeh.marquee.ui.REST
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.Says
import io.github.godyeh.marquee.ui.ScreenHeader
import io.github.godyeh.marquee.ui.Telling
import io.github.godyeh.marquee.ui.acts
import io.github.godyeh.marquee.ui.arriving
import io.github.godyeh.marquee.ui.components.Artwork
import io.github.godyeh.marquee.ui.components.BannerCrop
import io.github.godyeh.marquee.ui.components.Before
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.CardRow
import io.github.godyeh.marquee.ui.components.CastRow
import io.github.godyeh.marquee.ui.components.Clamp
import io.github.godyeh.marquee.ui.components.DownloadRing
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.Facts
import io.github.godyeh.marquee.ui.components.FailedPage
import io.github.godyeh.marquee.ui.components.FavoriteButton
import io.github.godyeh.marquee.ui.components.LinksButton
import io.github.godyeh.marquee.ui.components.LinkedName
import io.github.godyeh.marquee.ui.components.Marks
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.MqPicker
import io.github.godyeh.marquee.ui.components.PickOverview
import io.github.godyeh.marquee.ui.components.PickerRow
import io.github.godyeh.marquee.ui.components.Rows
import io.github.godyeh.marquee.ui.components.SeenPicture
import io.github.godyeh.marquee.ui.components.SkeletonBox
import io.github.godyeh.marquee.ui.components.SkeletonPeople
import io.github.godyeh.marquee.ui.components.SkeletonRow
import io.github.godyeh.marquee.ui.components.SoftArtwork
import io.github.godyeh.marquee.ui.components.TitleLogo
import io.github.godyeh.marquee.ui.components.ValueRow
import io.github.godyeh.marquee.ui.components.WatchedButton
import io.github.godyeh.marquee.ui.components.WatchlistButton
import io.github.godyeh.marquee.ui.components.WordsWidth
import io.github.godyeh.marquee.ui.components.bannerFacts
import io.github.godyeh.marquee.ui.components.bannerPlace
import io.github.godyeh.marquee.ui.components.nameGap
import io.github.godyeh.marquee.ui.components.onWay
import io.github.godyeh.marquee.ui.components.rowGap
import io.github.godyeh.marquee.ui.components.titleFacts
import io.github.godyeh.marquee.ui.components.topShade
import io.github.godyeh.marquee.ui.flies
import io.github.godyeh.marquee.ui.follows
import io.github.godyeh.marquee.ui.mainFocus
import io.github.godyeh.marquee.ui.pageColor
import io.github.godyeh.marquee.ui.rememberActing
import io.github.godyeh.marquee.ui.rememberArrival
import io.github.godyeh.marquee.ui.rememberFlight
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.stands
import io.github.godyeh.marquee.ui.tells
import io.github.godyeh.marquee.ui.tellsPlay
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.kept
import io.github.godyeh.marquee.ui.theme.thisDevice
import kotlinx.coroutines.delay

/** A title as far as its page has it: [whole] with everything it shows; [saved] when that's from its download, without the server. */
private class Shown(val item: Item, val whole: Boolean, val saved: Boolean = false)

/** Where things are on a title's page: how high its [picture] is, and where the words begin. [low] on a phone held sideways. */
private class DetailPlaces(val picture: Dp, val top: Dp, val minHead: Dp, val low: Boolean = false)

@Composable
private fun detailPlaces(): DetailPlaces {
    val layout = LocalMqLayout.current
    val h = windowHeight()
    // On a phone its name is at the foot of the picture.
    if (layout.compact) return minOf(layout.width * 1.04f, h * 0.56f).coerceAtLeast(minOf(300.dp, h * 0.7f)).let { DetailPlaces(it, top = it - 128.dp, minHead = 0.dp) }
    // Sideways the words move up under the header, so Play is in sight.
    val low = h <= 480.dp
    val part = minOf(h * 0.88f, layout.width * 0.6f)
    // On a TV what comes next is in sight from the start.
    val picture = if (layout.tv) part else maxOf(minOf(600.dp, h), part)
    // They end where the picture has turned into the page.
    return DetailPlaces(picture, top = headerTop() + if (low) MqSpace.sp2 else MqSpace.sp10, minHead = picture - MqSpace.sp5, low = low)
}

/** How far the page has gone, in pixels, while its first item can be seen. */
private fun LazyListState.gone(): Float = if (firstVisibleItemIndex == 0) firstVisibleItemScrollOffset.toFloat() else Float.MAX_VALUE

/**
 * A title's page. It opens at once with what the list it was opened from knew (its name, facts and
 * overview, ready to play), and the rest (tracks, cast, file details) fills in where it belongs. Its
 * picture is the one that was tapped, grown to its place here.
 */
@Composable
fun DetailScreen(id: String, seasonId: String?) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val layout = LocalMqLayout.current
    val downloads = app.graph.downloads
    val known = remember(id) { app.titles.store.known(id) }
    val load = rememberLoad("detail", id, kept = true) {
        try {
            Shown(jf.item(id), whole = true)
        } catch (e: ApiException) {
            // Without the server, a downloaded title opens with the details saved with it.
            val saved = if (e.status == 0) downloads.entry(id) else null
            if (saved == null) throw e
            Shown(saved.asLeft, whole = true, saved = true)
        }
    }
    val shown = load.data ?: known?.let { Shown(it.item, it.whole) }
    val it = shown?.item
    val whole = shown?.whole == true

    val list = rememberLazyListState()
    ScrollTopOn(Routes.detail(id, seasonId), list)
    val solid by rememberSolidHeader(list)
    // The page's name joins the header once the one on the page has gone under it. Coming back to a page far down, that isn't there at all.
    val nameEnd = remember { mutableFloatStateOf(0f) }
    val headerPx = with(LocalDensity.current) { headerTop().toPx() }
    val named by remember(list, headerPx) { derivedStateOf { list.firstVisibleItemIndex > 0 || (nameEnd.floatValue > 0f && nameEnd.floatValue - list.gone() < headerPx) } }
    // What the page's colour comes from: known before the picture is here.
    val tone = remember(jf, it) { pageColor(it?.let { t -> jf.backdrop(t) ?: jf.landscape(t) }) }
    ScreenHeader(solid, overArt = it != null, title = it?.let { t -> if (t.type == "Episode" && t.seriesName != null) "${t.seriesName}: ${t.name}" else t.name }, named = named, tone = tone)

    val seasons = if (it?.type == "Series") rememberSeasons(it, seasonId) else null
    val flight = rememberFlight()
    val places = detailPlaces()
    val picturePx = with(LocalDensity.current) { places.picture.toPx() }
    val opened = LocalNav.current.carries.of(LocalScreen.current?.entry?.id.orEmpty())
    // On a TV it doesn't move, so it has to be where Home has it.
    val near = if (LocalMqLayout.current.tv) 1f else 0.3f * picturePx
    SideEffect { opened?.inView = { list.gone() < near } }

    Box(Modifier.fillMaxSize()) {
        if (it == null) {
            val e = load.error
            if (e != null) FailedPage("Couldn’t load this title", e, load::reload, Modifier.padding(top = headerTop()))
            else SkeletonDetail(places)
            return@Box
        }
        Backdrop(it, shown.saved, flight, places.picture) { list.gone() }
        val come = rememberArrival(whole)
        val rest = Modifier.follows(flight, REST)
        LazyColumn(state = list, contentPadding = PaddingValues(bottom = pageEnd()), modifier = Modifier.fillMaxSize()) {
            item("head", contentType = "head") { DetailHead(it, !whole && load.loading, shown.saved, places, flight) { nameEnd.floatValue = it } }
            val failed = load.error
            if (!whole && failed != null) {
                // One message for the whole page, and one button that tries all of it again.
                item("failed") {
                    Box(rest.padding(horizontal = layout.pad).padding(bottom = rowGap())) { ErrorBox("Couldn’t load everything about this title", failed, app::reload) }
                }
            }
            if (seasons != null) seasons(seasons, quiet = !whole, rest)
            if (!shown.saved) {
                if (it.type == "Episode") item("season") { Box(rest) { SameSeason(it) } }
                if (whole) {
                    val cast = castOf(it.people)
                    if (cast.isNotEmpty()) item("cast") { Box(rest.arriving(come)) { CastRow(cast) } }
                } else if (load.loading) {
                    item("cast") { Box(rest) { SkeletonPeople() } }
                }
                if (it.type == "Movie" || it.type == "Series") item("similar") { Box(rest) { Similar(it.id, quiet = !whole) } }
            }
        }
    }
}

/**
 * The picture at the top of the page, going into it: it goes up with the page, a little slower and fading, so
 * the words come over it.
 */
@Composable
private fun Backdrop(it: Item, saved: Boolean, flight: Flight, height: Dp, gone: () -> Float) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val compact = LocalMqLayout.current.compact
    val reduced = LocalReducedMotion.current
    val far = with(LocalDensity.current) { windowHeight().toPx() } * 0.9f
    val wide = remember(jf, it, saved) {
        // Without the server, a download's own artwork.
        if (saved) app.graph.downloads.entry(it.id)?.let { e -> app.graph.downloads.artFile(e) }?.let { f -> Art("file://${f.path}") } else jf.backdrop(it)
    }
    // A home video or a title without a backdrop: its own picture, softened to sit behind text.
    val own = remember(jf, it, saved) { if (wide == null && !saved) jf.landscape(it) else null }
    Box(
        Modifier
            .fillMaxWidth()
            .height(height)
            // Past its own height it's out of sight, however far the page has gone.
            .offset { IntOffset(0, -gone().coerceAtMost(height.toPx()).toInt()) }
            .clearAndSetSemantics {},
    ) {
        // Cut off at its own edges, wherever it is: on its way from a card further down it's outside its place here.
        Box(Modifier.bannerPlace(this, height).flies(flight).clipToBounds()) {
            Box(
                Modifier.fillMaxSize().graphicsLayer {
                    val p = if (reduced) 0f else (gone() / far).coerceIn(0f, 1f)
                    scaleX = flight.zoom
                    scaleY = flight.zoom
                    translationY = 0.24f * size.height * p
                    alpha = 1f - 0.65f * p
                },
            ) {
                when {
                    wide != null -> Artwork(wide, Modifier.fillMaxSize(), shape = null, wide = true, alignment = BannerCrop, whole = true)
                    own != null -> SoftArtwork(own, if (compact) 28.dp else 48.dp)
                }
            }
            val came = flight.carried?.art
            if (came != null && came.url != wide?.url) {
                val over = Modifier.graphicsLayer { alpha = flight.cover }
                if (wide != null && pictureOf(came.url) == pictureOf(wide.url)) SeenPicture(came, over.fillMaxSize(), BannerCrop) else SeenPicture(came, over.stands(flight))
            }
            // Over the banner it comes from, the shade was there already.
            Spacer(Modifier.fillMaxSize().graphicsLayer { alpha = if (flight.carried?.banner == true) 1f else flight.progress }.topShade())
        }
    }
}

@Composable
private fun SkeletonDetail(places: DetailPlaces) {
    val layout = LocalMqLayout.current
    Column(
        Modifier.fillMaxWidth().padding(horizontal = layout.pad).padding(top = places.top).heightIn(min = places.minHead - places.top - MqSpace.sp12).widthIn(max = 640.dp),
        verticalArrangement = if (layout.compact) Arrangement.Top else Arrangement.Bottom,
    ) {
        SkeletonBox(Modifier.fillMaxWidth(0.7f).height(44.dp))
        SkeletonBox(Modifier.padding(top = nameGap()).width(240.dp).height(12.dp))
        SkeletonBox(Modifier.padding(top = MqSpace.sp5).fillMaxWidth(0.9f).height(12.dp))
        SkeletonBox(Modifier.padding(top = MqSpace.sp3).fillMaxWidth(0.7f).height(12.dp))
        val play = @Composable { m: Modifier -> SkeletonBox(m, MqShape.full) }
        if (layout.compact) play(Modifier.padding(top = MqSpace.sp6).fillMaxWidth().height(MqSize.touch))
        Row(Modifier.padding(top = if (layout.compact) 10.dp else MqSpace.sp6), horizontalArrangement = Arrangement.spacedBy(if (layout.compact) MqSpace.sp2 else MqSpace.sp3)) {
            if (!layout.compact) play(Modifier.width(140.dp).height(MqSize.ctlH))
            repeat(2) { play(if (layout.compact) Modifier.weight(1f).height(MqSize.ctlH) else Modifier.size(MqSize.ctlH)) }
        }
    }
}

/** What has been picked here for a title: only that is kept as its show's choice. Until then it's the show's, or the file's own default. */
@Stable
private class Tracks(val source: MediaSource?, val audio: Int?, val sub: Int?, val audioPicked: Boolean, val subPicked: Boolean, val setAudio: (Int) -> Unit, val setSub: (Int) -> Unit)

@Composable
private fun rememberTracks(it: Item, source: MediaSource?): Tracks {
    val prefs = LocalApp.current.graph.prefs
    val memory = remember(it.id, it.seriesId) { if (it.type == "Episode") it.seriesId?.let(prefs::tracks) else null }
    var audio by rememberSaveable(source?.id) { mutableStateOf<Int?>(null) }
    var sub by rememberSaveable(source?.id) { mutableStateOf<Int?>(null) }
    val streams = source?.mediaStreams.orEmpty()
    return Tracks(
        source,
        // Not known until the title's details are here: then the player goes by the same rules itself.
        audio ?: source?.let { s -> pickAudio(streams, memory) ?: s.defaultAudioStreamIndex ?: s.audioStreams.firstOrNull()?.index },
        sub ?: source?.let { s -> pickSubtitle(streams, memory) ?: s.defaultSubtitleStreamIndex ?: -1 },
        audio != null, sub != null, { i -> audio = i }, { i -> sub = i },
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DetailHead(given: Item, more: Boolean, saved: Boolean, places: DetailPlaces, flight: Flight, onNameEnd: (Float) -> Unit) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val nav = LocalNav.current
    val layout = LocalMqLayout.current
    val compact = layout.compact
    val downloads = app.graph.downloads
    // Without the server, where it was left on this phone is newer than what the server last said.
    val it = if (saved) given else app.titles.current(given)
    val video = it.type in Item.DIRECT_PLAY_TYPES
    val sources = it.mediaSources
    // A downloaded version is the one picked first: it plays from the phone.
    var picked by rememberSaveable(it.id) { mutableStateOf<String?>(null) }
    val source = sources.firstOrNull { s -> s.id == (picked ?: downloads.entry(it.id)?.sourceId) } ?: sources.firstOrNull()
    val tracks = rememberTracks(it, source)
    val request = PlayRequest(
        it.id, mediaSourceId = source?.id, audioIndex = tracks.audio, subtitleIndex = tracks.sub, rememberAudio = tracks.audioPicked, rememberSubtitle = tracks.subPicked,
    )
    // For a show, Play plays the episode it's up to, and says which.
    // Asked again when some of it has been marked as watched, or not.
    val marked = listOf(app.refreshKey, it.played, it.userData?.unplayedItemCount).hashCode()
    val next = if (it.type == "Series") rememberLoad("detail.next", it.id, refresh = marked, kept = true) { jf.nextEpisode(it.id) }.data?.let { n -> app.titles.current(n) } else null
    // Room for what's still on its way, so nothing moves when it comes.
    val waits = video && more

    val head = remember { arrayOfNulls<LayoutCoordinates>(1) }
    val telling = remember(flight) { Telling(flight) }
    // While it comes from one of Home's picks or goes back there: what that says, where it's not the same.
    val pick = flight.withWords
    Column(
        Modifier
            .fillMaxWidth()
            .onPlaced { c -> head[0] = c }
            .heightIn(min = places.minHead)
            .padding(horizontal = layout.pad)
            .padding(top = places.top, bottom = if (compact) MqSpace.sp10 else MqSpace.sp12)
            .widthIn(max = if (compact) Dp.Infinity else 640.dp),
        verticalArrangement = Arrangement.Bottom,
    ) {
        val episode = it.type == "Episode"
        if (episode && it.seriesName != null && it.seriesId != null) {
            LinkedName({ nav.go(Routes.detail(it.seriesId!!, it.seasonId)) }, Modifier.follows(flight, 0).padding(bottom = MqSpace.sp3), chevron = 18.dp) { m ->
                Text(it.seriesName!!, color = MqColor.text2, style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = m)
            }
        }
        val gap = with(LocalDensity.current) { nameGap().toPx() }
        TitleLogo(
            it.name, if (episode || saved) null else remember(jf, it.id) { jf.logo(it) }, episode = episode,
            // Where it's going to be: measured outside of its movement.
            modifier = Modifier.onPlaced { c -> head[0]?.takeIf { h -> h.isAttached }?.let { h -> onNameEnd(h.localPositionOf(c, Offset(0f, c.size.height - gap)).y) } }
                .tells(telling, Says.NAME).widthIn(max = if (compact) Dp.Infinity else WordsWidth),
        )
        val badges = mediaBadges(source)
        val marks = if (badges.isNotEmpty() || waits) listOfNotNull(it.officialRating?.ifEmpty { null }) + badges else emptyList()
        Facts(titleFacts(it, marked = marks.isNotEmpty()), Modifier.tells(telling, Says.FACTS, 1), telling = telling, before = if (pick) bannerFacts(it) else emptyList())
        // What it’s about goes by here on its way from one of Home’s picks.
        Marks(marks, Modifier.follows(flight, if (flight.carried?.banner == true) 4 else 2).padding(top = 10.dp), waits = waits && badges.isEmpty())
        val tagline = it.taglines.firstOrNull()?.takeIf { t -> t.isNotBlank() && !places.low }
        val overview = it.overview?.takeIf { o -> o.isNotBlank() }?.kept()
        val body = MaterialTheme.typography.bodyLarge.copy(lineHeight = 1.55.em)
        if (tagline != null) {
            // What it's about goes by here on its way from Home's pick.
            val comes = if (flight.carried?.banner == true) Modifier.graphicsLayer { alpha = flight.last } else Modifier.follows(flight, 3)
            Text(tagline, color = MqColor.text, style = body, fontWeight = FontWeight.SemiBold, modifier = comes.padding(top = MqSpace.sp4))
        }
        if (overview != null) {
            Box(Modifier.padding(top = if (tagline != null) MqSpace.sp1 else MqSpace.sp4).tells(telling, Says.ABOUT, 3).widthIn(max = if (compact) Dp.Infinity else WordsWidth).fillMaxWidth()) {
                if (pick) PickOverview(overview, Modifier.clearAndSetSemantics {}.graphicsLayer { alpha = if (flight.comesAlong(Says.ABOUT)) 1f else 0f })
                Clamp(overview, 4, body, MqColor.text2, Modifier.graphicsLayer { alpha = if (flight.comesAlong(Says.ABOUT)) flight.turned else 1f })
            }
        }
        val plays = if (it.type == "Series") next else it
        val resume = plays?.inProgress == true
        // An episode of a show plays with its own tracks and version.
        val what = if (it.type == "Series") (next ?: it).let { n -> n to PlayRequest(n.id) } else it to request
        // It's likely to be played, so it's made ready once the page has come in. Not where every megabyte costs.
        if (plays != null && !waits && !saved) LaunchedEffect(what.second, plays.userData?.playbackPositionTicks) {
            delay(MqMotion.screen + 50L)
            if (!app.graph.connection.metered) nav.ready(what.first, what.second)
        }
        val play = @Composable { m: Modifier ->
            val says = listOfNotNull(if (resume) "Resume" else "Play", if (it.type == "Series" && next != null) episodeLabel(next) else null).joinToString(" ")
            MqButton(
                says, { nav.play(what.first, what.second) }, m.mainFocus().tellsPlay(flight, 4).onWay { nav.ready(what.first, what.second) }, kind = ButtonKind.Primary, icon = R.drawable.ic_play,
                progress = if (resume) (progressPct(plays) / 100).toFloat() else null, sub = if (resume) remaining(plays) else null, height = if (compact) MqSize.touch else MqSize.ctlH,
                before = if (pick && says != "Play") Before("Play", left = { 1 - 2 * flight.turned }, there = { 2 * flight.turned - 1 }) else null,
            )
        }
        val others = @Composable { m: Modifier ->
            if (video && resume) MqIconButton(R.drawable.ic_restart, "Play from Start", { nav.play(it, request.copy(fromStart = true)) }, m.onWay { nav.ready(it, request) }, round = true, wide = compact, iconSize = 18.dp)
            if (it.canSave) WatchlistButton(it, m, wide = compact)
            WatchedButton(it, m, wide = compact)
            FavoriteButton(it, m, wide = compact)
            // A TV has no browser, and few people keep videos on one: that's in the title's menu there.
            if (video && (!layout.tv || downloads.entry(it.id) != null)) DownloadButton(it, source?.id, tracks, m, wide = compact)
            if (it.type == "Series" && !saved && !layout.tv && next?.canDownload != false) FollowButton(it.id, m, wide = compact)
            if (!saved && !layout.tv) LinksButton(it, m, wide = compact)
        }
        if (compact) {
            // Play across the page, and the rest in equal parts under it.
            play(Modifier.padding(top = MqSpace.sp6).fillMaxWidth())
            Row(Modifier.follows(flight, 5).padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2)) { others(Modifier.weight(1f)) }
        } else {
            Row(Modifier.padding(top = MqSpace.sp6), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) { play(Modifier.weight(1f, fill = false)); others(Modifier.follows(flight, 4)) }
        }
        downloads.entry(it.id)?.takeIf { video }?.let { e ->
            Text(
                if (e.done) (listOf("Downloaded to ${thisDevice()}") + aboutHere(e)).joinToString(" · ") else downloadLine(e, downloads.perSecond),
                color = if (e.state == DownloadState.Failed) MqColor.warn else MqColor.muted, style = MaterialTheme.typography.bodySmall, modifier = Modifier.follows(flight, 5).padding(top = MqSpace.sp3),
            )
        }
        if (it.type == "Series") downloads.following.firstOrNull { f -> f.seriesId == it.id }?.let { f ->
            Text(
                f.why ?: "Keeps the next $AHEAD episodes here until they’re watched",
                color = if (f.why != null) MqColor.warn else MqColor.muted, style = MaterialTheme.typography.bodySmall, modifier = Modifier.follows(flight, 5).padding(top = MqSpace.sp3),
            )
        }
        if (video && (source != null || waits)) Pickers(sources, source, tracks, Modifier.follows(flight, 5)) { picked = it }
    }
}

/** One of a title's choices: which version, soundtrack or subtitles. */
private class Pick(val label: String, val options: List<String>, val selected: Int, val onSelect: (Int) -> Unit)

/** What it plays with, and what file it is: as a group of rows on a phone, in small capsules on a wide screen. */
@Composable
private fun Pickers(sources: List<MediaSource>, source: MediaSource?, tracks: Tracks, modifier: Modifier, onSource: (String) -> Unit) {
    val picks = if (source == null) emptyList() else buildList {
        if (sources.size > 1) add(Pick("Version", sources.map { s -> s.name ?: s.container ?: "File" }, sources.indexOf(source)) { i -> onSource(sources[i].id) })
        val audio = source.audioStreams
        if (audio.isNotEmpty()) {
            add(Pick("Audio", audio.mapIndexed { i, a -> trackName(a, i + 1).line }, audio.indexOfFirst { a -> a.index == tracks.audio }.coerceAtLeast(0)) { i -> tracks.setAudio(audio[i].index) })
        }
        val subs = source.subtitleStreams
        add(
            Pick("Subtitles", listOf("Off") + subs.mapIndexed { i, s -> trackName(s, i + 1).line }, subs.indexOfFirst { s -> s.index == tracks.sub } + 1) { i ->
                tracks.setSub(if (i == 0) -1 else subs[i - 1].index)
            },
        )
    }
    // Room for them, so nothing moves when they're here.
    val waiting = if (source == null) listOf("Audio", "Subtitles") else emptyList()
    val file = source?.takeIf { s -> (s.size ?: 0) > 0 }?.let(::fileInfo).orEmpty()
    if (LocalMqLayout.current.compact) {
        Rows(modifier.padding(top = MqSpace.sp5)) {
            picks.forEach { p -> PickerRow(p.label, p.options, p.selected, p.onSelect) }
            waiting.forEach { ValueRow(it, null) }
            if (source == null || file.isNotEmpty()) ValueRow("File", if (source == null) null else file)
        }
        return
    }
    FlowRow(modifier.padding(top = MqSpace.sp5), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
        picks.forEach { p -> MqPicker(p.label, p.options, p.selected, p.onSelect, named = true) }
        waiting.forEach { SkeletonBox(Modifier.width(180.dp).height(MqSize.ctlHSm), MqShape.full) }
    }
    if (source == null) SkeletonBox(modifier.padding(top = MqSpace.sp4).width(200.dp).height(12.dp))
    else if (file.isNotEmpty()) Text(file, color = MqColor.muted, style = MaterialTheme.typography.bodySmall, modifier = modifier.padding(top = MqSpace.sp3))
}

/** "MKV · HEVC · 48 GB · 62.1 Mbps". */
private fun fileInfo(s: MediaSource): String {
    val size = s.size?.takeIf { it > 0 }?.let(::formatBytes)
    val mbps = s.bitrate?.takeIf { it > 0 }?.let { english("%.1f Mbps", it / 1e6) }
    return listOfNotNull(s.container?.uppercase(), codecName(s.videoStream?.codec), size, mbps).filter { it.isNotEmpty() }.joinToString(" · ")
}

/** Download's sign, whose arrow falls onto its line when it's used. */
@Composable
private fun DownloadSign(falls: Acting, tint: Color, modifier: Modifier) {
    Box(modifier) {
        Icon(painterResource(R.drawable.ic_download_arrow), contentDescription = null, tint = tint, modifier = Modifier.fillMaxSize().acts(falls, shift = DpOffset(0.dp, 3.dp)))
        Icon(painterResource(R.drawable.ic_download_line), contentDescription = null, tint = tint, modifier = Modifier.fillMaxSize())
    }
}

/**
 * Download (§11, Android): starts it; while it downloads, a ring shows how far it is; once it's on
 * the phone, it's lit. Either of those opens Downloads.
 */
@Composable
private fun DownloadButton(it: Item, sourceId: String?, tracks: Tracks, modifier: Modifier, wide: Boolean) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val nav = LocalNav.current
    val downloads = app.graph.downloads
    val e = downloads.entry(it.id)
    if (e == null && !isDownloadable(it)) return
    var starting by remember { mutableStateOf(false) }
    val falls = rememberActing()
    val start = {
        if (!starting) {
            starting = true
            falls.go()
            app.viewModelScopeLaunch {
                val why = downloads.start(jf, it, sourceId, tracks.audio, tracks.sub)
                starting = false
                app.notify(why ?: "Downloading ${it.name}", error = why != null)
            }
        }
    }
    MqIconButton(
        if (e?.done == true) R.drawable.ic_downloaded else R.drawable.ic_download,
        when {
            e == null -> "Download"
            e.done -> "Downloaded to ${thisDevice()}, open Downloads"
            e.state == DownloadState.Failed -> "Try the Download Again"
            else -> "${downloadLine(e)}, open Downloads"
        },
        { if (e == null || e.state == DownloadState.Failed) start() else nav.go(Routes.DOWNLOADS) },
        modifier, round = true, wide = wide, on = if (e?.done == true) true else null, iconSize = 18.dp,
        sign = if (e?.done == true) null else { tint, m -> DownloadSign(falls, tint, m) },
        over = if (e != null && !e.done && e.state != DownloadState.Failed) ({ DownloadRing(e.fraction) }) else null,
    )
}

/** A show's own download button (§11): lit while its next episodes come by themselves. */
@Composable
private fun FollowButton(seriesId: String, modifier: Modifier, wide: Boolean) {
    val app = LocalApp.current
    val on = app.graph.downloads.following.any { it.seriesId == seriesId }
    val falls = rememberActing()
    MqIconButton(
        R.drawable.ic_download, if (on) "Stop Downloading Next Episodes" else "Download Next Episodes",
        {
            if (!on) falls.go()
            app.follow(seriesId, !on)
        },
        modifier, round = true, wide = wide, on = on, iconSize = 18.dp, sign = { tint, m -> DownloadSign(falls, tint, m) },
    )
}

@Composable
private fun Similar(id: String, quiet: Boolean) {
    val jf = LocalJf.current
    val sim = rememberLoad("similar", id, refresh = 0, kept = true) { jf.similar(id).items }
    val e = sim.error
    if (sim.data == null && e != null) {
        if (!quiet) Box(Modifier.padding(horizontal = LocalMqLayout.current.pad)) { ErrorBox("Couldn’t load more like this", e, sim::reload) }
        return
    }
    Arrives(sim.data != null, waiting = { SkeletonRow("More Like This") }) { CardRow("More Like This", sim.data.orEmpty()) }
}

/** The rest of an episode's season, with it in its place among them. */
@Composable
private fun SameSeason(ep: Item) {
    val jf = LocalJf.current
    val show = ep.seriesId ?: return
    val season = ep.seasonId ?: return
    val load = rememberLoad("episodes", show, season, kept = true) { jf.episodes(show, season).items.distinctBy { it.id } }
    if (load.data == null && load.error != null) return
    val title = ep.seasonName?.let { "More from $it" } ?: "More Episodes"
    Arrives(load.data != null, waiting = { SkeletonRow(title, landscape = true) }) {
        val all = load.data.orEmpty()
        if (all.size > 1) {
            CardRow(title, all, landscape = true, here = ep.id, lines = { e ->
                listOfNotNull(e.indexNumber?.toString(), e.name).joinToString(". ") to listOf(formatRuntime(e.runTimeTicks), remaining(e)).filter { it.isNotEmpty() }.joinToString(" · ")
            })
        }
    }
}
