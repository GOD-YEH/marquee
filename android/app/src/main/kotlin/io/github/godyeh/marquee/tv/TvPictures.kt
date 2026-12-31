package io.github.godyeh.marquee.tv

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import androidx.compose.ui.graphics.toArgb
import androidx.core.graphics.createBitmap
import coil3.SingletonImageLoader
import coil3.request.CachePolicy
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import io.github.godyeh.marquee.BuildConfig
import io.github.godyeh.marquee.core.Item
import io.github.godyeh.marquee.core.Jellyfin
import io.github.godyeh.marquee.core.cardTitle
import io.github.godyeh.marquee.ui.theme.MqColor
import java.io.File
import java.io.FileNotFoundException
import java.security.MessageDigest
import kotlin.math.roundToInt

/**
 * The pictures of what's on the TV's home screen, kept here for it: that may refuse a server at home without a
 * certificate, and shows them when the server is off too. They're what a card in Continue Watching has, and one without
 * lettering gets the title's.
 */
class TvPictures(private val context: Context) {
    val folder = File(context.filesDir, FOLDER)

    suspend fun of(jf: Jellyfin, it: Item): Uri {
        val wide = jf.landscape(it, WIDTH)?.url
        // An episode is known by its still, and a thumb has the title on it.
        val plain = it.type != "Episode" && it.imageTags["Thumb"] == null && it.parentThumbImageTag == null
        val logo = if (plain) jf.logo(it, WIDTH / 2)?.url else null
        val name = cardTitle(it)
        val whole = file(listOf(wide, logo, name.takeIf { plain }).joinToString("\n"))
        if (wide == null || !whole.exists()) {
            val art = wide?.let { load(it) }
            // Without one, or when it didn't come this time, it's the name; that has an address of its own, because the TV keeps what it has seen.
            if (art == null) return uri(file("name\n$name").also { f -> if (!f.exists()) save(f) { named(name) } })
            val letters = logo?.let { load(it) }
            save(whole) { drawn(art, letters, name.takeIf { plain }) }
        }
        return uri(whole)
    }

    /** The others can go. */
    fun keep(these: List<Uri>) {
        val names = these.mapNotNull { it.lastPathSegment }.toSet()
        folder.listFiles { f -> f.name.endsWith(JPG) && f.name !in names }?.forEach { it.delete() }
    }

    private suspend fun load(url: String): Bitmap? {
        val request = ImageRequest.Builder(context).data(url).allowHardware(false).memoryCachePolicy(CachePolicy.DISABLED).build()
        return (SingletonImageLoader.get(context).execute(request) as? SuccessResult)?.image?.toBitmap()
    }

    /** [art], and on it the title's [letters], or its [name] when it has none: the TV says what something is only once it has the focus. */
    private fun Canvas.drawn(art: Bitmap, letters: Bitmap?, name: String?) {
        // The middle of it, as large as fits.
        val by = minOf(art.width / WIDTH.toFloat(), art.height / HEIGHT.toFloat())
        val (w, h) = (WIDTH * by).roundToInt() to (HEIGHT * by).roundToInt()
        val (x, y) = (art.width - w) / 2 to (art.height - h) / 2
        drawBitmap(art, Rect(x, y, x + w, y + h), RectF(0f, 0f, WIDTH.toFloat(), HEIGHT.toFloat()), SMOOTH)
        if (letters == null && name == null) return
        drawRect(0f, HEIGHT * 0.4f, WIDTH.toFloat(), HEIGHT.toFloat(), Paint().apply { shader = LinearGradient(0f, HEIGHT * 0.4f, 0f, HEIGHT.toFloat(), 0, SHADE, Shader.TileMode.CLAMP) })
        val bottom = HEIGHT - INSET * 1.4f
        if (letters != null) {
            val fits = minOf(WIDTH * 0.5f / letters.width, HEIGHT * 0.26f / letters.height)
            drawBitmap(letters, null, RectF(INSET, bottom - letters.height * fits, INSET + letters.width * fits, bottom), SMOOTH)
        } else if (name != null) {
            val lines = lines(name, HEIGHT * 0.1f, 2, Layout.Alignment.ALIGN_NORMAL)
            translate(INSET, bottom - lines.height)
            lines.draw(this)
        }
    }

    private fun Canvas.named(name: String) {
        drawColor(MqColor.panel2.toArgb())
        val lines = lines(name, HEIGHT * 0.12f, 3, Layout.Alignment.ALIGN_CENTER)
        translate(INSET, (HEIGHT - lines.height) / 2f)
        lines.draw(this)
    }

    private fun lines(name: String, size: Float, most: Int, to: Layout.Alignment): StaticLayout {
        val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = MqColor.text.toArgb()
            textSize = size
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
        }
        return StaticLayout.Builder.obtain(name, 0, name.length, paint, (WIDTH - INSET * 2).roundToInt())
            .setAlignment(to).setMaxLines(most).setEllipsize(TextUtils.TruncateAt.END).build()
    }

    private fun save(to: File, draw: Canvas.() -> Unit) {
        val picture = createBitmap(WIDTH, HEIGHT)
        Canvas(picture).draw()
        folder.mkdirs()
        val half = File(folder, "${to.name}.part")
        half.outputStream().use { picture.compress(Bitmap.CompressFormat.JPEG, 88, it) }
        half.renameTo(to)
        picture.recycle()
    }

    private fun file(of: String) = File(folder, MessageDigest.getInstance("SHA-256").digest(of.toByteArray()).take(16).joinToString("") { "%02x".format(it) } + JPG)

    private fun uri(f: File): Uri = Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(f.name).build()

    /** Hands them to the TV's home screen. They're the library's artwork, under names that nobody can guess, and only to be read. */
    class Provider : ContentProvider() {
        override fun onCreate() = true

        override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
            val name = uri.lastPathSegment?.takeIf { mode == "r" && NAME.matches(it) } ?: throw FileNotFoundException()
            return ParcelFileDescriptor.open(File(File(context!!.filesDir, FOLDER), name), ParcelFileDescriptor.MODE_READ_ONLY)
        }

        override fun getType(uri: Uri) = "image/jpeg"
        override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
        override fun insert(uri: Uri, values: ContentValues?): Uri? = null
        override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0
        override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = 0
    }

    private companion object {
        const val FOLDER = "tv"
        const val JPG = ".jpg"
        const val AUTHORITY = "${BuildConfig.APPLICATION_ID}.tv"
        val NAME = Regex("[0-9a-f]{32}\\.jpg")

        /** Sharp on a 4K TV, whose cards are a quarter of its width. */
        const val WIDTH = 960
        const val HEIGHT = 540
        const val INSET = WIDTH * 0.05f
        const val SHADE = 0xB3000000.toInt()
        val SMOOTH = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    }
}
