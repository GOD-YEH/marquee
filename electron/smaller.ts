// Downloads in less room than their file takes (docs/STANDARDS.md §11, Downloads): the server makes a smaller copy, and
// that's what comes down. Which titles get one, what's asked for, and what's in it. Plain functions with no Electron or
// DOM imports, shared by the main process and the pages. Android has the same rules in core/Smaller.kt.
import { bitrateOf, limitName, within, type Limit } from './quality';
import { isImageSub } from './tracks';
import type { DownloadEntry, PlayRequest, SmallerCopy } from './types';

/** How large downloads may be: their file as it is, or a picture of at most so many lines. */
export type DownloadSize = 'original' | 1080 | 720;

/**
 * Less than streaming takes for the same picture, since this is about room. Jellyfin goes by the bitrate for the size of
 * the picture as well (under 6 Mbps of it there's no 1080p), so each has just enough for its own.
 */
const KEEP: Record<1080 | 720, Limit> = {
  1080: { bitrate: 6_700_000, width: 1920, height: 1080 },
  720: { bitrate: 4_400_000, width: 1280, height: 720 },
};
export const DOWNLOAD_SIZES: DownloadSize[] = ['original', 1080, 720];
/** What was saved, as one of those. */
export const downloadSize = (saved: unknown): DownloadSize => (saved === 1080 || saved === 720 ? saved : 'original');

/** "1080p · up to 3 GB an hour" */
export function downloadSizeName(size: DownloadSize): string {
  if (size === 'original') return 'Original';
  return `${size}p · up to ${Math.round((KEEP[size].bitrate * 3600) / 8e9)} GB an hour`;
}

/** A copy has to save at least this share of the file: making one takes the server long, and the picture is never better for it. */
const WORTH = 0.25;

/** What the server has to keep to for a download of this file, or undefined when its file is small enough as it is. */
export function copyOf(source: any, size: DownloadSize): Limit | undefined {
  const bits = bitrateOf(source);
  if (size === 'original' || !bits) return undefined;
  return KEEP[size].bitrate <= bits * (1 - WORTH) ? KEEP[size] : undefined;
}

/** How many bytes a download of this file comes to: for a copy, at most. */
export function bytesOf(source: any, size: DownloadSize): number {
  const limit = copyOf(source, size);
  const seconds = (source?.RunTimeTicks || 0) / 10_000_000;
  return limit && seconds ? Math.round((limit.bitrate / 8) * seconds) : Number(source?.Size) || 0;
}

/** What to ask the server for. Every part is made anew, so that all of them begin with a whole picture and fit together. */
const profile = {
  Name: 'Marquee (downloads)',
  DirectPlayProfiles: [],
  TranscodingProfiles: [
    { Container: 'mp4', Type: 'Video', Protocol: 'hls', Context: 'Streaming', VideoCodec: 'h264', AudioCodec: 'aac', MaxAudioChannels: '6', MinSegments: 1, BreakOnNonKeyFrames: false },
  ],
  // Text comes beside the video. Subtitles that are pictures aren't here, so the server draws the chosen ones into it.
  SubtitleProfiles: ['srt', 'subrip', 'ass', 'ssa', 'vtt', 'webvtt'].map((Format) => ({ Format, Method: 'External' })),
};

/** The question for the server (`POST /Items/{id}/PlaybackInfo`). */
export const askForCopy = (userId: string, sourceId: string, copy: SmallerCopy) => ({
  UserId: userId,
  MediaSourceId: sourceId,
  AudioStreamIndex: copy.audio,
  SubtitleStreamIndex: copy.drawn ?? -1,
  StartTimeTicks: 0,
  IsPlayback: true,
  AutoOpenLiveStream: true,
  EnableDirectPlay: false,
  EnableDirectStream: false,
  EnableTranscoding: true,
  AllowVideoStreamCopy: false,
  AllowAudioStreamCopy: false,
  MaxStreamingBitrate: copy.bitrate,
  DeviceProfile: within(profile, copy),
});

/** The copy to ask for: with the sound that's chosen, and with subtitles that are pictures drawn into it, since they can't come beside it. */
export function copyWith(source: any, limit: Limit, { audioIndex, subtitleIndex }: { audioIndex?: number; subtitleIndex?: number }): SmallerCopy {
  const streams: any[] = source?.MediaStreams || [];
  const sound = streams.find((s) => s.Type === 'Audio' && s.Index === audioIndex) ?? streams.find((s) => s.Type === 'Audio');
  const words = streams.find((s) => s.Type === 'Subtitle' && s.Index === subtitleIndex);
  return { ...limit, audio: sound?.Index, drawn: words && isImageSub(words.Codec) ? words.Index : undefined };
}

/**
 * The file as the copy has it, for the players and for its page without the server: a smaller picture, one sound, and the
 * subtitles that are text, which are beside it. The streams keep the server's numbers.
 */
export function copied(source: any, copy: SmallerCopy): any {
  const streams: any[] = source?.MediaStreams || [];
  const v = streams.find((s) => s.Type === 'Video');
  const scale = v?.Width > 0 && v.Height > 0 ? Math.min(1, copy.width / v.Width, copy.height / v.Height) : 0;
  const even = (n: number) => Math.round((n * scale) / 2) * 2;
  const picture = v && {
    Type: 'Video', Index: v.Index, Codec: 'h264', BitDepth: 8, VideoRange: 'SDR', VideoRangeType: 'SDR', IsDefault: true,
    ...(scale && { Width: even(v.Width), Height: even(v.Height) }),
    ...(v.AspectRatio && { AspectRatio: v.AspectRatio }),
    ...(v.AverageFrameRate && { AverageFrameRate: v.AverageFrameRate }),
    ...(v.RealFrameRate && { RealFrameRate: v.RealFrameRate }),
  };
  const sounds = streams
    .filter((s) => s.Type === 'Audio' && s.Index === copy.audio)
    .map(({ Index, Language, Title, Channels }) => ({ Type: 'Audio', Index, Language, Title, Codec: 'aac', Channels: Math.min(Channels || 2, 6), IsDefault: true }));
  const words = streams.filter((s) => s.Type === 'Subtitle' && !isImageSub(s.Codec) && s.IsTextSubtitleStream !== false).map((s) => ({ ...s, IsExternal: true }));
  const first = source?.DefaultSubtitleStreamIndex;
  return {
    Id: source.Id,
    Name: source.Name,
    Container: 'mp4',
    RunTimeTicks: source.RunTimeTicks,
    Bitrate: copy.bitrate,
    MediaStreams: [picture, ...sounds, ...words].filter(Boolean),
    DefaultAudioStreamIndex: copy.audio,
    DefaultSubtitleStreamIndex: words.some((s) => s.Index === first) ? first : -1,
  };
}

/**
 * What to play of a smaller copy, for a page or a list that knows the server's file: the copy has one sound, and may have
 * subtitles in its picture already. Undefined when tracks were picked by hand that aren't in it: those are the server's.
 */
export function inCopy<T extends Pick<PlayRequest, 'audioIndex' | 'subtitleIndex' | 'remember'>>({ copy, item, sourceId }: DownloadEntry, req: T): T | undefined {
  if (!copy) return req;
  const streams: any[] = item?.MediaSources?.find((m: any) => m.Id === sourceId)?.MediaStreams || [];
  const { audioIndex, subtitleIndex, remember } = req;
  const beside = streams.some((s) => s.Type === 'Subtitle' && s.Index === subtitleIndex);
  const words = subtitleIndex == null || subtitleIndex < 0 ? undefined : subtitleIndex;
  const otherSound = remember?.audio && audioIndex !== copy.audio;
  const otherWords = remember?.sub && (beside ? undefined : words) !== copy.drawn;
  if (otherSound || otherWords) return undefined;
  const none = copy.drawn != null || (subtitleIndex != null && !beside);
  return { ...req, audioIndex: copy.audio, subtitleIndex: none ? -1 : subtitleIndex };
}

/** "1080p", for a copy. */
export const copyName = (copy: SmallerCopy) => limitName(copy);
