package io.github.godyeh.marquee.ui.screens

import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.ApiException
import io.github.godyeh.marquee.core.Art
import io.github.godyeh.marquee.core.DownloadState
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.MediaSource
import io.github.godyeh.marquee.core.MediaStream
import io.github.godyeh.marquee.core.castOf
import io.github.godyeh.marquee.core.downloadLine
import io.github.godyeh.marquee.core.english
import io.github.godyeh.marquee.core.episodeLabel
import io.github.godyeh.marquee.core.formatBytes
import io.github.godyeh.marquee.core.inProgress
import io.github.godyeh.marquee.core.isDownloadable
import io.github.godyeh.marquee.core.mediaBadges
import io.github.godyeh.marquee.core.pickAudio
import io.github.godyeh.marquee.core.pickSubtitle
import io.github.godyeh.marquee.core.progressPct
import io.github.godyeh.marquee.core.remaining
import io.github.godyeh.marquee.core.trackName
import io.github.godyeh.marquee.player.PlayRequest
import io.github.godyeh.marquee.ui.Arrives
import io.github.godyeh.marquee.ui.Flight
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.LocalJf
import io.github.godyeh.marquee.ui.LocalNav
import io.github.godyeh.marquee.ui.Routes
import io.github.godyeh.marquee.ui.ScreenHeader
import io.github.godyeh.marquee.ui.arriving
import io.github.godyeh.marquee.ui.components.Artwork
import io.github.godyeh.marquee.ui.components.Badges
import io.github.godyeh.marquee.ui.components.BannerCrop
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.CardRow
import io.github.godyeh.marquee.ui.components.CastRow
import io.github.godyeh.marquee.ui.components.DownloadRing
import io.github.godyeh.marquee.ui.components.ErrorBox
import io.github.godyeh.marquee.ui.components.LabelAt
import io.github.godyeh.marquee.ui.components.MetaLine
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.MqSelect
import io.github.godyeh.marquee.ui.components.ProgressLine
import io.github.godyeh.marquee.ui.components.SeenPicture
import io.github.godyeh.marquee.ui.components.SkeletonBox
import io.github.godyeh.marquee.ui.components.SkeletonPeople
import io.github.godyeh.marquee.ui.components.SkeletonRow
import io.github.godyeh.marquee.ui.components.TitleLogo
import io.github.godyeh.marquee.ui.flies
import io.github.godyeh.marquee.ui.rememberArrival
import io.github.godyeh.marquee.ui.rememberFlight
import io.github.godyeh.marquee.ui.rememberLoad
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSize
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.thisDevice

/** A title as far as its page has it: [whole] with everything it shows; [saved] when that's from its download, without the server. */
private class Shown(val item: Item, val whole: Boolean, val saved: Boolean = false)

/** Where things are on a title's page, which is laid out quite differently on a phone. */
private class DetailPlaces(val banner: Dp, val top: Dp, val minHead: Dp, val low: Boolean = false)

@Composable
private fun detailPlaces(): DetailPlaces {
    val layout = LocalMqLayout.current
    val h = windowHeight()
    return if (layout.compact) {
        DetailPlaces(banner = minOf(layout.width * 0.72f, h * 0.52f).coerceAtLeast(260.dp), top = minOf(layout.width * 0.46f, h * 0.34f).coerceAtLeast(180.dp), minHead = 0.dp)
    } else {
        // A phone held sideways: the words move up under the header, so Play is in sight.
        val low = h < 480.dp
        val header = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + layout.headerH
        DetailPlaces(banner = h, top = if (low) header + MqSpace.sp2 else 120.dp, minHead = h * 0.78f, low = low)
    }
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
    // The page's name joins the header once the one on the page has gone under it.
    val nameEnd = remember { mutableFloatStateOf(0f) }
    val headerPx = with(LocalDensity.current) { headerTop().toPx() }
    val named by remember(list, headerPx) { derivedStateOf { nameEnd.floatValue > 0f && nameEnd.floatValue - list.gone() < headerPx } }
    ScreenHeader(solid, overArt = it != null, title = it?.let { t -> if (t.type == "Episode" && t.seriesName != null) "${t.seriesName}: ${t.name}" else t.name }, named = named)

    val seasons = if (it?.type == "Series") rememberSeasons(it, seasonId) else null
    val flight = rememberFlight()
    val places = detailPlaces()
    val bannerPx = with(LocalDensity.current) { places.banner.toPx() }
    SideEffect { flight.carried?.inView = { !layout.compact || list.gone() < 0.7f * bannerPx } }

    Box(Modifier.fillMaxSize()) {
        if (it == null) {
            val e = load.error
            if (e != null) Box(Modifier.padding(horizontal = layout.pad).padding(top = headerTop() + pageTop())) { ErrorBox("Couldn’t load this title.", e, load::reload) }
            else SkeletonDetail(places)
            return@Box
        }
        Banner(it, shown.saved, flight, places.banner) { list.gone() }
        val come = rememberArrival(whole)
        LazyColumn(
            state = list, contentPadding = PaddingValues(bottom = bottomInset() + MqSpace.sp12),
            modifier = Modifier.fillMaxSize().graphicsLayer {
                alpha = flight.body
                translationY = (1f - flight.body) * 12.dp.toPx()
            },
        ) {
            item("head", contentType = "head") { DetailHead(it, whole, shown.saved, places) { nameEnd.floatValue = it } }
            val failed = load.error
            if (!whole && failed != null) {
                item("failed") { Box(Modifier.padding(horizontal = layout.pad)) { ErrorBox("Couldn’t load everything about this title.", failed, load::reload) } }
            }
            if (seasons != null) seasons(seasons)
            if (!shown.saved) {
                if (whole) {
                    val cast = castOf(it.people)
                    if (cast.isNotEmpty()) item("cast") { Box(Modifier.arriving(come)) { CastRow(cast) } }
                } else if (load.loading) {
                    item("cast") { SkeletonPeople() }
                }
                if (it.type == "Movie" || it.type == "Series") item("similar") { Similar(it.id) }
            }
        }
    }
}

/** The picture behind the top of the page: across it on a phone, going up with it; behind the whole page on a wide screen, dimming as it scrolls. */
@Composable
private fun Banner(it: Item, saved: Boolean, flight: Flight, height: Dp, gone: () -> Float) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val compact = LocalMqLayout.current.compact
    val far = with(LocalDensity.current) { windowHeight().toPx() } * 0.7f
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
            .then(if (compact) Modifier.offset { IntOffset(0, -gone().coerceAtMost(height.toPx()).toInt()) } else Modifier)
            .clearAndSetSemantics {},
    ) {
        Box(Modifier.fillMaxSize().flies(flight)) {
            Box(Modifier.fillMaxSize().graphicsLayer { scaleX = flight.zoom; scaleY = flight.zoom }) {
                when {
                    wide != null -> Artwork(wide, Modifier.fillMaxSize(), shape = null, wide = true, alignment = BannerCrop, whole = true)
                    own != null -> SoftArtwork(own, if (compact) 24.dp else 48.dp)
                }
            }
            val came = flight.carried?.art
            if (came != null && came.url != wide?.url) SeenPicture(came, Modifier.fillMaxSize().graphicsLayer { alpha = flight.cover }, BannerCrop)
            // Over the banner it comes from, the shade was there already.
            Box(Modifier.fillMaxSize().graphicsLayer { alpha = if (flight.carried?.banner == true) 1f else flight.progress }.background(if (compact) PhoneShade else WideShade))
            if (!compact) {
                Box(Modifier.fillMaxSize().background(SideShade))
                Box(Modifier.fillMaxSize().graphicsLayer { alpha = 0.82f * (gone() / far).coerceIn(0f, 1f) }.background(MqColor.bg))
            }
        }
    }
}

private val PhoneShade = Brush.verticalGradient(0.3f to MqColor.bg.copy(alpha = 0.08f), 0.72f to MqColor.bg.copy(alpha = 0.62f), 0.99f to MqColor.bg, 1f to MqColor.bg)
private val WideShade = Brush.verticalGradient(0.25f to Color.Transparent, 0.55f to MqColor.bg.copy(alpha = 0.5f), 0.96f to MqColor.bg, 1f to MqColor.bg)
private val SideShade = Brush.horizontalGradient(0f to MqColor.bg.copy(alpha = 0.94f), 0.4f to MqColor.bg.copy(alpha = 0.7f), 0.75f to MqColor.bg.copy(alpha = 0.2f), 1f to MqColor.bg.copy(alpha = 0.2f))

/** A picture out of focus. Before Android 12, which can't blur, only its few colours. */
@Composable
private fun SoftArtwork(art: Art, blur: Dp) {
    val m = Modifier.fillMaxSize().clipToBounds().graphicsLayer { alpha = 0.55f }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) Artwork(art, m.graphicsLayer { scaleX = 1.2f; scaleY = 1.2f }.blur(blur), shape = null, wide = true)
    else Artwork(art.copy(url = ""), m, shape = null, wide = true)
}

@Composable
private fun SkeletonDetail(places: DetailPlaces) {
    val pad = LocalMqLayout.current.pad
    Column(
        Modifier.fillMaxWidth().padding(horizontal = pad).padding(top = places.top).heightIn(min = places.minHead - places.top).widthIn(max = 760.dp),
        verticalArrangement = Arrangement.spacedBy(MqSpace.sp3, if (LocalMqLayout.current.compact) Alignment.Top else Alignment.Bottom),
    ) {
        SkeletonBox(Modifier.fillMaxWidth(0.7f).height(40.dp))
        SkeletonBox(Modifier.width(240.dp).height(14.dp))
        Spacer(Modifier.height(MqSpace.sp1))
        listOf(1f, 0.94f, 0.6f).forEach { SkeletonBox(Modifier.fillMaxWidth(it).height(12.dp)) }
        SkeletonBox(Modifier.padding(top = MqSpace.sp3).then(if (LocalMqLayout.current.compact) Modifier.fillMaxWidth() else Modifier.width(150.dp)).height(48.dp), MqShape.full)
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
private fun DetailHead(given: Item, whole: Boolean, saved: Boolean, places: DetailPlaces, onNameEnd: (Float) -> Unit) {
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
    val next = if (it.type == "Series") rememberLoad("detail.next", it.id, kept = true) { jf.nextEpisode(it.id) }.data?.let { n -> app.titles.current(n) } else null
    // Room for what's still on its way, so nothing moves when it comes.
    val waits = video && !whole

    val head = remember { arrayOfNulls<LayoutCoordinates>(1) }
    Column(
        Modifier
            .fillMaxWidth()
            .onPlaced { c -> head[0] = c }
            .heightIn(min = places.minHead)
            .padding(horizontal = layout.pad)
            .padding(top = places.top, bottom = if (compact) MqSpace.sp8 else MqSpace.sp10)
            .widthIn(max = 760.dp),
        verticalArrangement = Arrangement.Bottom,
    ) {
        if (it.type == "Episode" && it.seriesName != null && it.seriesId != null) {
            MqButton(it.seriesName!!, { nav.go(Routes.detail(it.seriesId!!, it.seasonId)) }, kind = ButtonKind.Link)
        }
        TitleLogo(
            it.name, if (it.type == "Episode" || saved) null else remember(jf, it.id) { jf.logo(it) }, detailTitle(),
            maxWidth = if (compact) layout.width * 0.76f else minOf(520.dp, layout.width * 0.6f), maxHeight = if (compact) 110.dp else minOf(180.dp, windowHeight() * 0.24f),
            modifier = Modifier.onPlaced { c -> head[0]?.takeIf { h -> h.isAttached }?.let { h -> onNameEnd(h.localPositionOf(c, androidx.compose.ui.geometry.Offset(0f, c.size.height.toFloat())).y) } },
        )
        Spacer(Modifier.height(if (compact) MqSpace.sp3 else MqSpace.sp4))
        MetaLine(it, whole = true)
        val badges = mediaBadges(source)
        if (badges.isNotEmpty() || waits) {
            Spacer(Modifier.height(MqSpace.sp4))
            if (badges.isNotEmpty()) Badges(badges)
            else Row(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2)) { listOf(40, 44, 56).forEach { w -> SkeletonBox(Modifier.width(w.dp).height(23.dp)) } }
        }
        val body = MaterialTheme.typography.bodyLarge.copy(lineHeight = 1.6.em)
        it.taglines.firstOrNull()?.takeIf { t -> t.isNotBlank() && !places.low }?.let { t -> Text(t, color = MqColor.text2, style = body, fontStyle = FontStyle.Italic, modifier = Modifier.padding(top = MqSpace.sp5)) }
        it.overview?.takeIf { o -> o.isNotBlank() }?.let { o -> Text(o, color = MqColor.text2, style = body, modifier = Modifier.padding(top = MqSpace.sp4).widthIn(max = 680.dp)) }
        Spacer(Modifier.height(MqSpace.sp8))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3), verticalArrangement = Arrangement.spacedBy(10.dp), itemVerticalAlignment = Alignment.CenterVertically) {
            val play = @Composable { text: String, sub: String?, onClick: () -> Unit ->
                MqButton(text, onClick, if (compact) Modifier.fillMaxWidth() else Modifier, kind = ButtonKind.Primary, icon = R.drawable.ic_play, sub = sub, height = if (compact) 48.dp else 44.dp)
            }
            val resume = video && it.inProgress
            when {
                it.type == "Series" && next != null -> play("${if (next.inProgress) "Resume" else "Play"} ${episodeLabel(next)}", if (next.inProgress) remaining(next) else null) { nav.play(next) }
                it.type == "Series" -> play("Play", null) { nav.play(it) }
                else -> play(if (resume) "Resume" else "Play", if (resume) remaining(it) else null) { nav.play(it, request) }
            }
            if (resume) MqButton("Start Over", { nav.play(it, request.copy(fromStart = true)) }, icon = R.drawable.ic_restart)
            // They take 48 dp each to be easy to hit, and look 44: the first one's edge still lines up with the text.
            Row(Modifier.offset(x = (-2).dp), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
                Marks(it)
                if (video) DownloadButton(it, source?.id)
            }
        }
        downloads.entry(it.id)?.takeIf { video }?.let { e ->
            Text(
                if (e.done) "Downloaded to ${thisDevice()} · ${formatBytes(e.total)}" else downloadLine(e, downloads.perSecond),
                color = if (e.state == DownloadState.Failed) MqColor.warn else MqColor.muted, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = MqSpace.sp3),
            )
        }
        val pct = progressPct(it)
        if (video && pct > 0) {
            ProgressLine((pct / 100).toFloat(), Modifier.padding(top = MqSpace.sp5).then(if (compact) Modifier else Modifier.width(320.dp)), track = Color.White.copy(alpha = 0.2f))
        }
        if (video && (source != null || waits)) Pickers(sources, source, tracks) { picked = it }
    }
}

@Composable
private fun detailTitle(): TextStyle {
    val layout = LocalMqLayout.current
    val size = if (layout.compact) 30f else (layout.width.value * 0.042f).coerceIn(34f, 58f)
    return MaterialTheme.typography.displayLarge.copy(fontSize = size.sp, lineHeight = 1.08.em, fontWeight = FontWeight.ExtraBold)
}

/** Watched and Favorite, as round buttons that answer at once. */
@Composable
private fun Marks(it: Item) {
    val app = LocalApp.current
    MqIconButton(R.drawable.ic_check, if (it.played) "Mark as Unwatched" else "Mark as Watched", { app.setPlayed(it, !it.played) }, round = true, on = it.played, iconSize = 18.dp)
    MqIconButton(
        if (it.isFavorite) R.drawable.ic_heart_filled else R.drawable.ic_heart, if (it.isFavorite) "Remove from Favorites" else "Add to Favorites",
        { app.setFavorite(it, !it.isFavorite) }, round = true, on = it.isFavorite, onColor = MqColor.fav, iconSize = 18.dp,
    )
}

/** Version, audio and subtitles: on a phone one to a line, with room for the whole choice; side by side on a wide screen. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Pickers(sources: List<MediaSource>, source: MediaSource?, tracks: Tracks, onSource: (String) -> Unit) {
    val compact = LocalMqLayout.current.compact
    val at = if (compact) LabelAt.Inside else LabelAt.Above
    val fields = buildList<@Composable (Modifier) -> Unit> {
        if (source == null) {
            listOf("Audio", "Subtitles").forEach { label ->
                add { m ->
                    Column(m, verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
                        if (!compact) Text(label, color = MqColor.muted, fontSize = MqType.xs2, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = MqSpace.sp1))
                        SkeletonBox(Modifier.fillMaxWidth().widthIn(min = 200.dp).height(MqSize.ctlH), MqShape.full)
                    }
                }
            }
            return@buildList
        }
        if (sources.size > 1) {
            add { m -> MqSelect("Version", sources.map { s -> s.name ?: s.container.orEmpty() }, sources.indexOf(source), { i -> onSource(sources[i].id) }, m, at, overArt = true) }
        }
        val audio = source.audioStreams
        if (audio.isNotEmpty()) {
            add { m -> MqSelect("Audio", audio.mapIndexed { i, a -> trackName(a, i + 1).line }, audio.indexOfFirst { a -> a.index == tracks.audio }.coerceAtLeast(0), { i -> tracks.setAudio(audio[i].index) }, m, at, overArt = true) }
        }
        val subs = source.subtitleStreams
        val names = subs.mapIndexed { i, s -> trackName(s, i + 1).line }
        add { m ->
            MqSelect("Subtitles", listOf("Off") + names, subs.indexOfFirst { s -> s.index == tracks.sub } + 1, { i -> tracks.setSub(if (i == 0) -1 else subs[i - 1].index) }, m, at, overArt = true)
        }
    }
    val info = source?.let(::fileInfo).orEmpty()
    if (compact) {
        Column(Modifier.padding(top = MqSpace.sp6), verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
            fields.forEach { it(Modifier) }
            if (info.isNotEmpty()) Box(Modifier.padding(start = MqSpace.sp5, top = MqSpace.sp2)) { FileInfo(info) }
        }
    } else {
        FlowRow(
            Modifier.padding(top = MqSpace.sp6), horizontalArrangement = Arrangement.spacedBy(MqSpace.sp4), verticalArrangement = Arrangement.spacedBy(MqSpace.sp4),
            itemVerticalAlignment = Alignment.Bottom,
        ) {
            // As wide as what's chosen: "English · TrueHD Atmos 7.1" isn't cut.
            fields.forEach { it(Modifier.widthIn(160.dp, 340.dp).width(IntrinsicSize.Max)) }
            if (info.isNotEmpty()) Box(Modifier.padding(bottom = MqSpace.sp3)) { FileInfo(info) }
        }
    }
}

@Composable
private fun FileInfo(text: String) = Text(text, color = MqColor.muted, fontSize = MqType.xs)

/** "MKV · 48 GB · 62.1 Mbps". */
private fun fileInfo(s: MediaSource): String {
    val size = s.size?.takeIf { it > 0 }?.let(::formatBytes)
    val mbps = s.bitrate?.takeIf { it > 0 }?.let { english("%.1f Mbps", it / 1e6) }
    return listOfNotNull(s.container?.uppercase()?.takeIf { it.isNotEmpty() }, size, mbps).joinToString(" · ")
}

/**
 * Download (§11, Android): starts it; while it downloads, a ring shows how far it is; once it's on
 * the phone, it's lit. Either of those opens Downloads.
 */
@Composable
private fun DownloadButton(it: Item, sourceId: String?) {
    val app = LocalApp.current
    val jf = LocalJf.current
    val nav = LocalNav.current
    val downloads = app.graph.downloads
    val e = downloads.entry(it.id)
    if (e == null && !isDownloadable(it)) return
    var starting by remember { mutableStateOf(false) }
    val start = {
        if (!starting) {
            starting = true
            app.viewModelScopeLaunch {
                val why = downloads.start(jf, it, sourceId)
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
        round = true, on = if (e?.done == true) true else null, iconSize = 18.dp,
        over = if (e != null && !e.done && e.state != DownloadState.Failed) ({ DownloadRing(e.fraction) }) else null,
    )
}

@Composable
private fun Similar(id: String) {
    val jf = LocalJf.current
    val sim = rememberLoad("similar", id, refresh = 0, kept = true) { jf.similar(id).items }
    val e = sim.error
    if (sim.data == null && e != null) {
        Box(Modifier.padding(horizontal = LocalMqLayout.current.pad)) { ErrorBox("Couldn’t load more like this.", e, sim::reload) }
        return
    }
    Arrives(sim.data != null, waiting = { SkeletonRow("More Like This") }) { CardRow("More Like This", sim.data.orEmpty()) }
}
