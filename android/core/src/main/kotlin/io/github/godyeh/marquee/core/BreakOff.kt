package io.github.godyeh.marquee.core

import okhttp3.Call
import okhttp3.Interceptor
import okhttp3.Response
import okhttp3.ResponseBody
import okio.Buffer
import okio.BufferedSource
import okio.ForwardingSource
import okio.buffer

/**
 * Ends a request at once when its answer isn't read to the end. OkHttp by itself reads on first, for up to a tenth of a
 * second, so the connection can be used again: in vain with a film. And a player breaks off two or three requests before
 * the first picture (it reads the start of the file, then its index, then the place), and one with every jump.
 */
object BreakOff : Interceptor {
    /** What's left of an answer is read when it's no more than this. */
    private const val LITTLE = 64L shl 10

    override fun intercept(chain: Interceptor.Chain): Response {
        val answer = chain.proceed(chain.request())
        return answer.newBuilder().body(Body(answer.body ?: return answer, chain.call())).build()
    }

    private class Body(private val whole: ResponseBody, private val call: Call) : ResponseBody() {
        private var read = 0L
        private var ended = false

        private val source = object : ForwardingSource(whole.source()) {
            override fun read(sink: Buffer, byteCount: Long): Long = super.read(sink, byteCount).also { if (it < 0) ended = true else read += it }

            override fun close() {
                val length = whole.contentLength()
                if (!ended && (length < 0 || length - read > LITTLE)) call.cancel()
                super.close()
            }
        }.buffer()

        override fun contentType() = whole.contentType()
        override fun contentLength() = whole.contentLength()
        override fun source(): BufferedSource = source
    }
}
