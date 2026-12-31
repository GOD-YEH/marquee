#!/usr/bin/env bash
# Builds the sound decoders (sound.c with the parts of FFmpeg it needs) for the page and for Android:
#
#   decoders/build.sh wasm      src/web/sound/sound.wasm                     needs Emscripten
#   decoders/build.sh android   android/app/src/main/jniLibs/<abi>/…         needs ANDROID_NDK
#   decoders/build.sh reference decoders/.build/reference/ffmpeg             the command, for check.ts
#
# GitHub does it (.github/workflows/decoders.yml), and what comes of it is in the repo, so nobody needs these tools to
# work on the apps. FFmpeg is under the LGPL this way: nothing that would make it GPL is switched on.
set -euo pipefail

FFMPEG=n9.1
COMMIT=74e4393595cf2b5857f0da925c4e0dd74ea306e5

here=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$here")
work=${WORK:-$here/.build}
mkdir -p "$work"

if [ ! -d "$work/ffmpeg" ]; then
  git clone --quiet --depth 1 --branch "$FFMPEG" https://github.com/FFmpeg/FFmpeg.git "$work/ffmpeg"
fi
[ "$(git -C "$work/ffmpeg" rev-parse HEAD)" = "$COMMIT" ] || { echo "This isn't FFmpeg $FFMPEG as it was when this was written." >&2; exit 1; }

common=(
  --enable-cross-compile --disable-everything --disable-autodetect --disable-programs --disable-doc --disable-network
  --disable-avdevice --disable-avformat --disable-avfilter --disable-swscale --disable-swresample
  --disable-debug --disable-pthreads --enable-static --disable-shared
  --enable-decoder=ac3,eac3,dca,truehd --enable-encoder=flac
)

# Where, and what else configure has to know.
ffmpeg() {
  local to=$1; shift
  mkdir -p "$to"
  (cd "$to" && "$work/ffmpeg/configure" "${common[@]}" "$@" && make -j"$(nproc)" libavcodec/libavcodec.a libavutil/libavutil.a) > "$to.log" 2>&1 || { tail -40 "$to.log" >&2; exit 1; }
  grep -q '^#define CONFIG_GPL 0' "$to/config.h" && grep -q '^#define CONFIG_NONFREE 0' "$to/config.h"
}

wasm() {
  local lib=$work/wasm out=$root/src/web/sound
  ffmpeg "$lib" --target-os=none --arch=x86_32 --disable-asm --disable-stripping --cc=emcc --ar=emar --ranlib=emranlib --nm=emnm --optflags=-O3 --extra-cflags=-msimd128
  mkdir -p "$out"
  local names=_sound_open,_sound_close,_sound_reset,_sound_decode,_sound_silence,_sound_drop,_sound_undo,_sound_rate,_sound_channels,_sound_bits,_sound_count,_sound_block,_sound_bytes,_sound_setup,_sound_memory,_sound_free
  emcc -O3 -msimd128 -Wall -I"$work/ffmpeg" -I"$lib" "$here/sound.c" "$lib/libavcodec/libavcodec.a" "$lib/libavutil/libavutil.a" \
    -sSTANDALONE_WASM --no-entry -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=16MB -sSTACK_SIZE=1MB -sFILESYSTEM=0 -sEXPORTED_FUNCTIONS=$names -o "$out/sound.wasm"
}

android() {
  local bin
  bin=$(echo "$ANDROID_NDK"/toolchains/llvm/prebuilt/*/bin)
  while read -r abi triple more; do
    local lib=$work/$abi out=$root/android/app/src/main/jniLibs/$abi cc=$bin/${triple}26-clang
    # shellcheck disable=SC2086
    ffmpeg "$lib" --target-os=android --enable-pic --cc="$cc" --ar="$bin/llvm-ar" --ranlib="$bin/llvm-ranlib" --nm="$bin/llvm-nm" --strip="$bin/llvm-strip" $more
    mkdir -p "$out"
    # Memory comes in pages of 16 KB on newer phones, and what's in here has to begin on one.
    "$cc" -O3 -Wall -fPIC -shared -fvisibility=hidden -I"$work/ffmpeg" -I"$lib" "$here/sound.c" "$here/android.c" "$lib/libavcodec/libavcodec.a" "$lib/libavutil/libavutil.a" -lm \
      -Wl,-z,max-page-size=16384 -Wl,-Bsymbolic -Wl,--gc-sections -Wl,--exclude-libs,ALL -Wl,--no-undefined -Wl,-soname,libmarqueesound.so -o "$out/libmarqueesound.so"
    "$bin/llvm-strip" "$out/libmarqueesound.so"
  done <<'ABIS'
arm64-v8a aarch64-linux-android --arch=aarch64
armeabi-v7a armv7a-linux-androideabi --arch=arm --cpu=armv7-a --extra-cflags=-mfpu=neon
x86_64 x86_64-linux-android --arch=x86_64 --disable-x86asm
ABIS
}

reference() {
  mkdir -p "$work/reference"
  (cd "$work/reference" && "$work/ffmpeg/configure" --disable-everything --disable-autodetect --disable-doc --disable-debug --disable-asm \
    --enable-protocol=file,pipe --enable-demuxer=matroska --enable-parser=ac3,dca,mlp --enable-decoder=ac3,eac3,dca,truehd \
    --enable-encoder=pcm_f32le --enable-muxer=pcm_f32le --enable-filter=aresample && make -j"$(nproc)" ffmpeg) > "$work/reference.log" 2>&1 || { tail -40 "$work/reference.log" >&2; exit 1; }
}

if [ $# = 0 ]; then set -- wasm android; fi
for what in "$@"; do "$what"; done
