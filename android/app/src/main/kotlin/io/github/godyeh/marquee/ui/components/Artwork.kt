package io.github.godyeh.marquee.ui.components

import android.graphics.Bitmap
import android.os.Build
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import coil3.BitmapImage
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.compose.AsyncImage
import coil3.compose.LocalPlatformContext
import coil3.memory.MemoryCache
import coil3.request.ImageRequest
import coil3.size.Size
import coil3.toBitmap
import io.github.godyeh.marquee.core.Art
import io.github.godyeh.marquee.core.Pictures
import io.github.godyeh.marquee.core.blurPixels
import io.github.godyeh.marquee.graph
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Soft pictures made from BlurHashes, a couple of kilobytes each. */
private val soft = LruCache<String, ImageBitmap>(256)

/** The soft version of a picture, to show until it's here; null when the server didn't send one. */
private fun softPicture(hash: String, wide: Boolean): ImageBitmap? {
    val key = if (wide) "w$hash" else hash
    soft.get(key)?.let { return it }
    val w = if (wide) 32 else 20
    val h = if (wide) 18 else 30
    val pixels = blurPixels(hash, w, h) ?: return null
    return Bitmap.createBitmap(pixels, w, h, Bitmap.Config.ARGB_8888).asImageBitmap().also { soft.put(key, it) }
}

/** Fills the frame with the soft version of [art], until the picture has [covered] it. */
@Composable
private fun Modifier.softly(art: Art?, wide: Boolean, covered: State<Boolean>): Modifier {
    val picture = remember(art?.hash, wide) { art?.hash?.let { softPicture(it, wide) } }
    return drawBehind {
        if (covered.value) return@drawBehind
        drawRect(MqColor.panel)
        if (picture != null) drawImage(picture, dstSize = IntSize(size.width.toInt(), size.height.toInt()), filterQuality = FilterQuality.Low)
    }
}

/** The pictures that have come: one that's here small already shows until it's here large. */
private val pictures = Pictures()

/**
 * Asks for a picture. It's kept in memory by address alone, so any screen (and the artwork that
 * travels between two of them) finds it again. [whole]: as large as the server sends it.
 */
internal fun pictureRequest(context: PlatformContext, url: String, whole: Boolean): ImageRequest =
    ImageRequest.Builder(context).data(url).memoryCacheKey(url).placeholderMemoryCacheKey(pictures.standIn(url))
        .listener(onSuccess = { _, r -> pictures.arrived(url, r.image.width) })
        .apply { if (whole) size(Size.ORIGINAL) }.build()

/** Whether the picture at [url] couldn't be loaded. It's tried again once the server is back. */
@Composable
internal fun rememberFailed(url: String?): MutableState<Boolean> {
    val connection = LocalContext.current.graph.connection
    val state = remember(url, connection.returns) { mutableStateOf(false) }
    // It may be the first to notice that the server is gone, if the page itself was here already.
    if (state.value) LaunchedEffect(Unit) { connection.doubt() }
    return state
}

/** A hair of light along the inside of a picture, so a dark one still ends somewhere. Goes on something clipped to [shape]. */
fun Modifier.artEdge(shape: Shape): Modifier = drawWithCache {
    val outline = shape.createOutline(size, layoutDirection, this)
    val hair = Stroke(2 * 0.5.dp.toPx().coerceAtLeast(1f)) // half of it is cut off
    onDrawWithContent {
        drawContent()
        drawOutline(outline, MqColor.artEdge, style = hair)
    }
}

/**
 * A picture from the server (components/Img.tsx): a soft version of it fills the frame at once, and
 * the picture fades in over that when it's here. Without one, or if it can't be loaded, [fallback]
 * (usually the name) stands in. Decorative: what it belongs to carries the name. With a [shape] it's a
 * picture of its own, with a hair of light along its edge; without one it's part of something.
 */
@Composable
fun Artwork(
    art: Art?,
    modifier: Modifier = Modifier,
    shape: Shape? = MqShape.art,
    wide: Boolean = false,
    alignment: Alignment = Alignment.Center,
    fallback: String? = null,
    fallbackStyle: TextStyle = MaterialTheme.typography.bodySmall,
    /** Loads it as large as the server sends it, not the size it's laid out at (which may be changing). */
    whole: Boolean = false,
) {
    var failed by rememberFailed(art?.url)
    val covered = remember(art?.url) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    Box(
        modifier.then(if (shape != null) Modifier.clip(shape).artEdge(shape) else Modifier).softly(art, wide, covered),
        contentAlignment = Alignment.Center,
    ) {
        if (art == null || failed) {
            if (fallback != null) {
                Box(Modifier.matchParentSize().background(NoPicture))
                Text(
                    fallback,
                    color = MqColor.dim,
                    style = fallbackStyle,
                    fontWeight = FontWeight.SemiBold,
                    textAlign = TextAlign.Center,
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(MqSpace.sp3).clearAndSetSemantics {},
                )
            }
        } else {
            val context = LocalPlatformContext.current
            val request = remember(art.url, whole, context) { pictureRequest(context, art.url, whole) }
            AsyncImage(
                request, contentDescription = null, contentScale = ContentScale.Crop, alignment = alignment,
                onError = { failed = true }, modifier = Modifier.matchParentSize(),
                onSuccess = {
                    // One that can be seen through stays on what's under it.
                    if (it.result.image.let { i -> i is BitmapImage && !i.bitmap.hasAlpha() }) scope.launch {
                        delay(MqMotion.base + 100L) // it fades in
                        covered.value = true
                    }
                },
            )
        }
    }
}

/** A picture that was just on screen, straight from memory; null when it isn't there any more. */
@Composable
internal fun rememberSeen(art: Art?): ImageBitmap? {
    val context = LocalPlatformContext.current
    return remember(art?.url) { art?.let { SingletonImageLoader.get(context).memoryCache?.get(MemoryCache.Key(it.url))?.image?.toBitmap()?.asImageBitmap() } }
}

/** A picture that was just on screen: it's drawn whole at once, whatever size it's given. Nothing when it's gone from memory. */
@Composable
fun SeenPicture(art: Art?, modifier: Modifier = Modifier, alignment: Alignment = Alignment.Center) {
    val picture = rememberSeen(art) ?: return
    Image(picture, contentDescription = null, modifier = modifier, alignment = alignment, contentScale = ContentScale.Crop)
}

/** A picture out of focus. Before Android 12, which can't blur, and on a TV, which would be too slow at it, only its few colours. */
@Composable
fun SoftArtwork(art: Art, blur: Dp) {
    val m = Modifier.fillMaxSize().clipToBounds().graphicsLayer { alpha = 0.6f }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !LocalMqLayout.current.tv) Artwork(art, m.graphicsLayer { scaleX = 1.2f; scaleY = 1.2f }.blur(blur), shape = null, wide = true)
    else Artwork(art.copy(url = ""), m, shape = null, wide = true)
}

/** Behind a name that stands in for a picture. */
private val NoPicture = Brush.linearGradient(listOf(Color(0xFF1C1F27), Color(0xFF121419)), start = Offset.Zero, end = Offset.Infinite)
