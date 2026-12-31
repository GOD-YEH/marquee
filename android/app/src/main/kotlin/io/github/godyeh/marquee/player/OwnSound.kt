package io.github.godyeh.marquee.player

import android.os.Handler
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.decoder.CryptoConfig
import androidx.media3.decoder.DecoderException
import androidx.media3.decoder.DecoderInputBuffer
import androidx.media3.decoder.SimpleDecoder
import androidx.media3.decoder.SimpleDecoderOutputBuffer
import androidx.media3.exoplayer.audio.AudioRendererEventListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DecoderAudioRenderer
import java.nio.ByteBuffer

/** Marquee's own decoders for Dolby and DTS (decoders/ at the top of the repo), the same ones that the Mac app and the web version have. */
object Decoders {
    /** By the server's names for them, in the order the decoders number them. */
    private val CODECS = listOf("ac3", "eac3", "dts", "truehd")

    /** What they play. Nothing on a phone they weren't built for. */
    val codecs: Set<String> by lazy { if (runCatching { System.loadLibrary("marqueesound") }.isSuccess) CODECS.toSet() else emptySet() }

    /** Which one decodes this, null for none. */
    fun of(mime: String?): Int? = when (mime) {
        MimeTypes.AUDIO_AC3 -> "ac3"
        MimeTypes.AUDIO_E_AC3, MimeTypes.AUDIO_E_AC3_JOC -> "eac3"
        MimeTypes.AUDIO_DTS, MimeTypes.AUDIO_DTS_HD, MimeTypes.AUDIO_DTS_EXPRESS -> "dts"
        MimeTypes.AUDIO_TRUEHD -> "truehd"
        else -> null
    }?.takeIf(codecs::contains)?.let(CODECS::indexOf)

    /** Null (0) when there's no memory for it. */
    external fun open(codec: Int, channels: Int): Long
    external fun close(sound: Long)

    /** Before a piece that doesn't follow the last one. */
    external fun reset(sound: Long)
    external fun rate(sound: Long): Int
    external fun channels(sound: Long): Int

    /** How many samples came of it for each channel, or less than none when it can't go on. */
    external fun decode(sound: Long, data: ByteBuffer, from: Int, size: Int): Int

    /** Takes up to [most] of them, 16 bits each. */
    external fun take(sound: Long, to: ByteBuffer, most: Int): Int
}

/** Plays the sound that nothing else here does: neither a receiver, which gets it as it is, nor a decoder of the device's own. */
@OptIn(UnstableApi::class)
class OwnSound(handler: Handler, listener: AudioRendererEventListener, sink: AudioSink) : DecoderAudioRenderer<OwnDecoder>(handler, listener, sink) {
    override fun getName() = "OwnSound"

    override fun supportsFormatInternal(format: Format): Int = when {
        Decoders.of(format.sampleMimeType) == null -> C.FORMAT_UNSUPPORTED_TYPE
        !sinkSupportsFormat(pcm(format.channelCount.coerceAtLeast(1), format.sampleRate.takeIf { it > 0 } ?: 48_000)) -> C.FORMAT_UNSUPPORTED_SUBTYPE
        format.cryptoType != C.CRYPTO_TYPE_NONE -> C.FORMAT_UNSUPPORTED_DRM
        else -> C.FORMAT_HANDLED
    }

    override fun createDecoder(format: Format, cryptoConfig: CryptoConfig?) = OwnDecoder(checkNotNull(Decoders.of(format.sampleMimeType)), format)

    override fun getOutputFormat(decoder: OwnDecoder): Format = pcm(decoder.channels, decoder.rate)

    private fun pcm(channels: Int, rate: Int): Format = Util.getPcmFormat(C.ENCODING_PCM_16BIT, channels, rate)
}

/** Decodes a sound track piece by piece, on a thread of its own. */
@OptIn(UnstableApi::class)
class OwnDecoder(codec: Int, format: Format) :
    SimpleDecoder<DecoderInputBuffer, SimpleDecoderOutputBuffer, OwnDecoder.Failed>(arrayOfNulls(PIECES), arrayOfNulls(PIECES)) {

    class Failed(why: String, cause: Throwable? = null) : DecoderException(why, cause)

    private val sound = Decoders.open(codec, format.channelCount.coerceAtLeast(0)).also { if (it == 0L) throw Failed("There’s no decoder") }

    /** Known once something has come out, which is when they're asked for. */
    @Volatile var rate = 0
        private set
    @Volatile var channels = 0
        private set

    init {
        setInitialInputBufferSize(if (format.maxInputSize != Format.NO_VALUE) format.maxInputSize else FIRST_SIZE)
    }

    override fun getName() = "Marquee"

    // The decoders read a little beyond a piece's end.
    override fun createInputBuffer() = DecoderInputBuffer(DecoderInputBuffer.BUFFER_REPLACEMENT_MODE_DIRECT, BEYOND)

    override fun createOutputBuffer() = SimpleDecoderOutputBuffer(::releaseOutputBuffer)

    override fun createUnexpectedDecodeException(error: Throwable) = Failed("Decoding went wrong", error)

    override fun decode(input: DecoderInputBuffer, output: SimpleDecoderOutputBuffer, reset: Boolean): Failed? {
        if (reset) Decoders.reset(sound)
        val data = checkNotNull(input.data)
        val count = Decoders.decode(sound, data, data.position(), data.remaining())
        if (count < 0) return Failed("Its sound changes in the middle")
        // A broken one, or one that says nothing without those before it.
        if (count == 0) {
            output.shouldBeSkipped = true
            return null
        }
        rate = Decoders.rate(sound)
        channels = Decoders.channels(sound)
        val to = output.init(input.timeUs, count * channels * 2)
        Decoders.take(sound, to, count)
        return null
    }

    override fun release() {
        super.release()
        Decoders.close(sound)
    }

    private companion object {
        const val PIECES = 16
        const val FIRST_SIZE = 16 * 1024
        const val BEYOND = 64
    }
}
