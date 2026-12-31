#pragma once
#include <stdint.h>

/** Its rate has changed in the middle, which nothing here can follow. */
#define SOUND_CHANGED -2
#define SOUND_WRONG -1

typedef struct Sound Sound;

/** `codec`: 0 Dolby Digital, 1 Dolby Digital Plus, 2 DTS, 3 TrueHD. `channels`: how many the file says it has, 0 when it doesn't. NULL when it can't be had. */
Sound *sound_open(int codec, int channels);
void sound_close(Sound *s);
/** Before a piece that doesn't follow the last one. */
void sound_reset(Sound *s);

/** Decodes a piece of the file's. How many samples came of it, for each channel: none for one that's broken. */
int sound_decode(Sound *s, uint8_t *data, int size);
/** Puts so many silent ones in, before the last `before` of those that are waiting. */
int sound_silence(Sound *s, int count, int before);
/** Lets go of the first ones, or of the last. */
void sound_drop(Sound *s, int count);
void sound_undo(Sound *s, int count);

/** Known once something has been decoded. */
int sound_rate(const Sound *s);
int sound_channels(const Sound *s);
int sound_bits(const Sound *s);
/** How many samples are waiting to be taken. */
int sound_count(const Sound *s);

/** Takes up to so many of them, in 16 bits. */
int sound_samples(Sound *s, int16_t *to, int most);

/** Takes a block of them as FLAC. How many bytes it has: none while there are too few, unless they're the `last`. */
int sound_block(Sound *s, int last);
const uint8_t *sound_bytes(const Sound *s);
const uint8_t *sound_setup(Sound *s);

uint8_t *sound_memory(int size);
void sound_free(uint8_t *memory);
