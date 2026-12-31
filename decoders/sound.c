// Sound that a browser and most phones can't decode: Dolby Digital, Dolby Digital Plus, DTS and TrueHD. FFmpeg decodes it.
// The apps take it from here in one of two ways: Android as samples (sound_samples), the page of the Mac app and the web
// version as FLAC (sound_block), which loses nothing and is what a browser takes beside a video.
//
// How many channels come out is settled at the start, 1, 2, 6 or 8 of them in the order everybody has them in (front left
// and right, center, bass, back left and right, side left and right), whatever a film's sound does on the way.
#include <libavcodec/avcodec.h>
#include <libavutil/channel_layout.h>
#include <libavutil/mem.h>
#include <math.h>
#include <string.h>

#include "sound.h"

#define MOST_IN 64
#define MOST_OUT 8
/** Samples in a block of FLAC. */
#define BLOCK 4096

struct Sound {
    AVCodecContext *in;
    AVPacket *packet;
    AVFrame *frame;
    int rate, channels, bits;
    /** What has been decoded and not been taken: for each moment a sample of every channel, its highest bits first. */
    int32_t *pcm;
    int count, room;
    /** How much of each channel in the film goes into each that comes out, for the channels it had last. */
    double mix[MOST_OUT][MOST_IN];
    /** The one channel that goes into this one as it is, or -1. */
    int same[MOST_OUT];
    AVChannelLayout had;
    // For FLAC.
    AVCodecContext *out;
    AVFrame *block;
    AVPacket *coded;
};

static enum AVCodecID codecs[] = {AV_CODEC_ID_AC3, AV_CODEC_ID_EAC3, AV_CODEC_ID_DTS, AV_CODEC_ID_TRUEHD};

Sound *sound_open(int codec, int channels) {
    if (codec < 0 || codec > 3) return NULL;
    const AVCodec *decoder = avcodec_find_decoder(codecs[codec]);
    Sound *s = av_mallocz(sizeof *s);
    if (!s || !decoder) goto wrong;
    s->in = avcodec_alloc_context3(decoder);
    s->packet = av_packet_alloc();
    s->frame = av_frame_alloc();
    if (!s->in || !s->packet || !s->frame || avcodec_open2(s->in, decoder, NULL) < 0) goto wrong;
    // FFmpeg takes a new decoder of Dolby Digital for one that has mixed its channels together, and at the first sharp sound
    // it copies a little from one to another. One that starts over doesn't.
    avcodec_flush_buffers(s->in);
    s->channels = channels;
    // Dolby Digital has no more in it than that.
    s->bits = codec < 2 ? 16 : 24;
    return s;
wrong:
    sound_close(s);
    return NULL;
}

void sound_close(Sound *s) {
    if (!s) return;
    avcodec_free_context(&s->in);
    avcodec_free_context(&s->out);
    av_packet_free(&s->packet);
    av_packet_free(&s->coded);
    av_frame_free(&s->frame);
    av_frame_free(&s->block);
    av_channel_layout_uninit(&s->had);
    av_free(s->pcm);
    av_free(s);
}

void sound_reset(Sound *s) {
    avcodec_flush_buffers(s->in);
    s->count = 0;
    // It's over once it has had a short block.
    avcodec_free_context(&s->out);
}

int sound_rate(const Sound *s) { return s->rate; }
int sound_channels(const Sound *s) { return s->channels; }
int sound_bits(const Sound *s) { return s->bits; }
int sound_count(const Sound *s) { return s->count; }

/** 1, 2, 6 or 8. */
static int full(int channels) { return channels < 2 ? 1 : channels == 2 ? 2 : channels <= 6 ? 6 : 8; }

static void mixed(Sound *s, const AVChannelLayout *l) {
    enum { L, R, C, B, BL, BR, SL, SR };
    const double part = M_SQRT1_2;
    const int n = s->channels;
    const int backs = av_channel_layout_index_from_channel(l, AV_CHAN_BACK_LEFT) >= 0;
    int sides = av_channel_layout_index_from_channel(l, AV_CHAN_SIDE_LEFT) >= 0 || av_channel_layout_index_from_channel(l, AV_CHAN_SIDE_SURROUND_LEFT) >= 0;
    // DTS may have speakers far out in front, "wide", instead of those beside the listener. FFmpeg says left and right of the
    // center for them, and has the surrounds behind then, which it doesn't otherwise.
    const int wide = s->in->codec_id == AV_CODEC_ID_DTS && backs && !sides && av_channel_layout_index_from_channel(l, AV_CHAN_FRONT_LEFT_OF_CENTER) >= 0;
    sides |= wide;
    memset(s->mix, 0, sizeof s->mix);
    for (int i = 0; i < l->nb_channels && i < MOST_IN; i++) {
#define INTO(to, much) s->mix[to][i] += (much)
        const enum AVChannel is = av_channel_layout_channel_from_index(l, i);
        // Which side it's on, and whether it's behind.
        int left = 0, right = 0, behind = 0, back = 0, beside = 0;
        switch (is) {
        case AV_CHAN_FRONT_LEFT: case AV_CHAN_STEREO_LEFT: left = 1; break;
        case AV_CHAN_FRONT_RIGHT: case AV_CHAN_STEREO_RIGHT: right = 1; break;
        case AV_CHAN_FRONT_CENTER:
            if (n >= 6) INTO(C, 1);
            else if (n == 2) INTO(L, part), INTO(R, part);
            else INTO(L, 1);
            continue;
        case AV_CHAN_LOW_FREQUENCY: case AV_CHAN_LOW_FREQUENCY_2:
            if (n >= 6) INTO(B, is == AV_CHAN_LOW_FREQUENCY ? 1 : part);
            continue;
        case AV_CHAN_BACK_LEFT: left = behind = back = 1; break;
        case AV_CHAN_BACK_RIGHT: right = behind = back = 1; break;
        case AV_CHAN_SIDE_LEFT: case AV_CHAN_SIDE_SURROUND_LEFT: left = behind = 1; break;
        case AV_CHAN_SIDE_RIGHT: case AV_CHAN_SIDE_SURROUND_RIGHT: right = behind = 1; break;
        case AV_CHAN_SURROUND_DIRECT_LEFT: left = behind = beside = 1; break;
        case AV_CHAN_SURROUND_DIRECT_RIGHT: right = behind = beside = 1; break;
        case AV_CHAN_BACK_CENTER: left = right = behind = back = beside = 1; break;
        case AV_CHAN_FRONT_LEFT_OF_CENTER: case AV_CHAN_WIDE_LEFT: case AV_CHAN_TOP_FRONT_LEFT: left = 1, behind = wide, beside = !wide; break;
        case AV_CHAN_FRONT_RIGHT_OF_CENTER: case AV_CHAN_WIDE_RIGHT: case AV_CHAN_TOP_FRONT_RIGHT: right = 1, behind = wide, beside = !wide; break;
        default: left = right = beside = 1;
        }
        double much = beside ? part : 1;
        if (n == 1) {
            INTO(L, much * (behind ? 0.5 : part));
            continue;
        }
        if (n == 2 && behind) much *= part;
        // The back ones are the sides' where those have none of their own. In a film with both they share the two that 5.1 has.
        if (n == 6 && behind && sides && backs && !beside) much *= part;
        const int side = back && (sides || is == AV_CHAN_BACK_CENTER) ? BL : SL;
        const int to = n == 2 || !behind ? L : n == 6 ? BL : side;
        if (left) INTO(to, much);
        if (right) INTO(to + 1, much);
#undef INTO
    }
    for (int c = 0; c < n; c++) {
        int many = 0, which = -1;
        for (int i = 0; i < l->nb_channels && i < MOST_IN; i++)
            if (s->mix[c][i] != 0) many++, which = s->mix[c][i] == 1 ? i : -1;
        s->same[c] = many == 1 ? which : -1;
    }
    av_channel_layout_uninit(&s->had);
    av_channel_layout_copy(&s->had, l);
}

static int32_t clipped(double x) { return x >= INT32_MAX ? INT32_MAX : x <= INT32_MIN ? INT32_MIN : (int32_t)lrint(x); }

/** A sample of a channel, its highest bits first. */
static int32_t sample(const AVFrame *f, int channel, int i) {
    const int n = f->ch_layout.nb_channels;
    switch (f->format) {
    case AV_SAMPLE_FMT_FLTP: return clipped(((const float *)f->extended_data[channel])[i] * 2147483648.0);
    case AV_SAMPLE_FMT_FLT: return clipped(((const float *)f->extended_data[0])[i * n + channel] * 2147483648.0);
    case AV_SAMPLE_FMT_S32P: return ((const int32_t *)f->extended_data[channel])[i];
    case AV_SAMPLE_FMT_S32: return ((const int32_t *)f->extended_data[0])[i * n + channel];
    case AV_SAMPLE_FMT_S16P: return (int32_t)((uint32_t)((const int16_t *)f->extended_data[channel])[i] << 16);
    case AV_SAMPLE_FMT_S16: return (int32_t)((uint32_t)((const int16_t *)f->extended_data[0])[i * n + channel] << 16);
    default: return 0;
    }
}

static int roomy(Sound *s, int more) {
    if (s->count + more <= s->room) return 1;
    const int room = (s->count + more) * 2;
    int32_t *pcm = av_realloc_array(s->pcm, room, sizeof *pcm * s->channels);
    if (!pcm) return 0;
    s->pcm = pcm;
    s->room = room;
    return 1;
}

static int keep(Sound *s, const AVFrame *f) {
    if (!s->rate) {
        s->rate = f->sample_rate;
        s->channels = full(s->channels > f->ch_layout.nb_channels ? s->channels : f->ch_layout.nb_channels);
    }
    if (f->sample_rate != s->rate) return SOUND_CHANGED;
    if (av_channel_layout_compare(&s->had, &f->ch_layout)) mixed(s, &f->ch_layout);
    if (!roomy(s, f->nb_samples)) return SOUND_WRONG;
    const int n = s->channels;
    int32_t *to = s->pcm + (size_t)s->count * n;
    for (int c = 0; c < n; c++) {
        if (s->same[c] >= 0) {
            for (int i = 0; i < f->nb_samples; i++) to[i * n + c] = sample(f, s->same[c], i);
            continue;
        }
        for (int i = 0; i < f->nb_samples; i++) {
            double sum = 0;
            for (int k = 0; k < f->ch_layout.nb_channels && k < MOST_IN; k++)
                if (s->mix[c][k] != 0) sum += s->mix[c][k] * sample(f, k, i);
            to[i * n + c] = clipped(sum);
        }
    }
    s->count += f->nb_samples;
    return f->nb_samples;
}

int sound_decode(Sound *s, uint8_t *data, int size) {
    int more = 0;
    s->packet->data = data;
    s->packet->size = size;
    int sent = avcodec_send_packet(s->in, s->packet);
    s->packet->data = NULL;
    s->packet->size = 0;
    // A piece that's broken, or that says nothing without the ones before it: the next will do.
    if (sent < 0) return 0;
    for (;;) {
        const int got = avcodec_receive_frame(s->in, s->frame);
        if (got == AVERROR(EAGAIN) || got == AVERROR_EOF) return more;
        if (got < 0) return more;
        const int kept = keep(s, s->frame);
        av_frame_unref(s->frame);
        if (kept < 0) return kept;
        more += kept;
    }
}

int sound_silence(Sound *s, int count, int before) {
    if (!s->rate || before > s->count || !roomy(s, count)) return SOUND_WRONG;
    int32_t *at = s->pcm + (size_t)(s->count - before) * s->channels;
    memmove(at + (size_t)count * s->channels, at, (size_t)before * s->channels * sizeof *at);
    memset(at, 0, (size_t)count * s->channels * sizeof *at);
    s->count += count;
    return count;
}

void sound_undo(Sound *s, int count) { s->count -= count < s->count ? count : s->count; }

void sound_drop(Sound *s, int count) {
    if (count > s->count) count = s->count;
    s->count -= count;
    memmove(s->pcm, s->pcm + (size_t)count * s->channels, (size_t)s->count * s->channels * sizeof *s->pcm);
}

static int16_t short_of(int32_t x) { return (int16_t)(x > INT32_MAX - 0x8000 ? INT16_MAX : (x + 0x8000) >> 16); }

int sound_samples(Sound *s, int16_t *to, int most) {
    const int count = s->count < most ? s->count : most;
    for (int i = 0; i < count * s->channels; i++) to[i] = short_of(s->pcm[i]);
    sound_drop(s, count);
    return count;
}

static int flac(Sound *s) {
    const AVCodec *encoder = avcodec_find_encoder(AV_CODEC_ID_FLAC);
    if (!encoder || !(s->out = avcodec_alloc_context3(encoder))) return 0;
    if (!s->block) s->block = av_frame_alloc();
    if (!s->coded) s->coded = av_packet_alloc();
    if (!s->block || !s->coded) return 0;
    s->out->sample_fmt = s->bits == 16 ? AV_SAMPLE_FMT_S16 : AV_SAMPLE_FMT_S32;
    s->out->bits_per_raw_sample = s->bits;
    s->out->sample_rate = s->rate;
    s->out->frame_size = BLOCK;
    s->out->compression_level = 2;
    av_channel_layout_default(&s->out->ch_layout, s->channels);
    return avcodec_open2(s->out, encoder, NULL) >= 0;
}

/** What a FLAC decoder has to know first (STREAMINFO, 34 bytes). */
const uint8_t *sound_setup(Sound *s) {
    if (!s->rate || (!s->out && !flac(s))) return NULL;
    return s->out->extradata;
}

int sound_block(Sound *s, int last) {
    if (!s->rate || !s->count || (s->count < BLOCK && !last)) return 0;
    if (!s->out && !flac(s)) return SOUND_WRONG;
    const int count = s->count < BLOCK ? s->count : BLOCK;
    AVFrame *f = s->block;
    av_packet_unref(s->coded);
    av_frame_unref(f);
    f->format = s->out->sample_fmt;
    f->nb_samples = count;
    f->sample_rate = s->rate;
    if (av_channel_layout_copy(&f->ch_layout, &s->out->ch_layout) < 0 || av_frame_get_buffer(f, 0) < 0) return SOUND_WRONG;
    const int all = count * s->channels;
    if (s->bits == 16) for (int i = 0; i < all; i++) ((int16_t *)f->data[0])[i] = short_of(s->pcm[i]);
    else memcpy(f->data[0], s->pcm, all * sizeof *s->pcm);
    if (avcodec_send_frame(s->out, f) < 0 || avcodec_receive_packet(s->out, s->coded) < 0) return SOUND_WRONG;
    sound_drop(s, count);
    return s->coded->size;
}

const uint8_t *sound_bytes(const Sound *s) { return s->coded ? s->coded->data : NULL; }

/** Memory for what goes in. FFmpeg reads a little beyond the end. */
uint8_t *sound_memory(int size) { return av_mallocz((size_t)size + AV_INPUT_BUFFER_PADDING_SIZE); }
void sound_free(uint8_t *memory) { av_free(memory); }
