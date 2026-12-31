// Between sound.c and the Android app (player/OwnSound.kt).
#include <jni.h>

#include "sound.h"

#define OF(name) Java_io_github_godyeh_marquee_player_Decoders_##name
#define S ((Sound *)(intptr_t)sound)

JNIEXPORT jlong JNICALL OF(open)(JNIEnv *env, jobject self, jint codec, jint channels) {
    return (jlong)(intptr_t)sound_open(codec, channels);
}
JNIEXPORT void JNICALL OF(close)(JNIEnv *env, jobject self, jlong sound) { sound_close(S); }
JNIEXPORT void JNICALL OF(reset)(JNIEnv *env, jobject self, jlong sound) { sound_reset(S); }
JNIEXPORT jint JNICALL OF(rate)(JNIEnv *env, jobject self, jlong sound) { return sound_rate(S); }
JNIEXPORT jint JNICALL OF(channels)(JNIEnv *env, jobject self, jlong sound) { return sound_channels(S); }
/** `data` has room for FFmpeg to read beyond its end. */
JNIEXPORT jint JNICALL OF(decode)(JNIEnv *env, jobject self, jlong sound, jobject data, jint from, jint size) {
    uint8_t *bytes = (*env)->GetDirectBufferAddress(env, data);
    return bytes ? sound_decode(S, bytes + from, size) : SOUND_WRONG;
}
JNIEXPORT jint JNICALL OF(take)(JNIEnv *env, jobject self, jlong sound, jobject to, jint most) {
    int16_t *samples = (*env)->GetDirectBufferAddress(env, to);
    return samples ? sound_samples(S, samples, most) : SOUND_WRONG;
}
