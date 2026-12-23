// Player icons: Microsoft Fluent System Icons (MIT), the standard icon set of
// Windows 11 apps. Filled glyphs for transport, regular (outline) for the rest,
// all on the same 24px grid so weights and sizes match. Vite inlines only the
// SVGs imported here.
import play from '@fluentui/svg-icons/icons/play_24_filled.svg?raw';
import pause from '@fluentui/svg-icons/icons/pause_24_filled.svg?raw';
import previous from '@fluentui/svg-icons/icons/previous_24_filled.svg?raw';
import next from '@fluentui/svg-icons/icons/next_24_filled.svg?raw';
import back10 from '@fluentui/svg-icons/icons/skip_back_10_24_regular.svg?raw';
import forward10 from '@fluentui/svg-icons/icons/skip_forward_10_24_regular.svg?raw';
import speaker0 from '@fluentui/svg-icons/icons/speaker_0_24_regular.svg?raw';
import speaker1 from '@fluentui/svg-icons/icons/speaker_1_24_regular.svg?raw';
import speaker2 from '@fluentui/svg-icons/icons/speaker_2_24_regular.svg?raw';
import speakerMute from '@fluentui/svg-icons/icons/speaker_mute_24_regular.svg?raw';
import settings from '@fluentui/svg-icons/icons/settings_24_regular.svg?raw';
import subtitles from '@fluentui/svg-icons/icons/subtitles_24_regular.svg?raw';
import scaleFit from '@fluentui/svg-icons/icons/scale_fit_24_regular.svg?raw';
import scaleFill from '@fluentui/svg-icons/icons/scale_fill_24_regular.svg?raw';
import fullscreen from '@fluentui/svg-icons/icons/full_screen_maximize_24_regular.svg?raw';
import exitFullscreen from '@fluentui/svg-icons/icons/full_screen_minimize_24_regular.svg?raw';
import dismiss from '@fluentui/svg-icons/icons/dismiss_24_regular.svg?raw';
import checkmark from '@fluentui/svg-icons/icons/checkmark_20_regular.svg?raw';
import chevronLeft from '@fluentui/svg-icons/icons/chevron_left_20_regular.svg?raw';
import chevronRight from '@fluentui/svg-icons/icons/chevron_right_16_regular.svg?raw';
import add from '@fluentui/svg-icons/icons/add_16_regular.svg?raw';
import subtract from '@fluentui/svg-icons/icons/subtract_16_regular.svg?raw';
// The Mac app fills these, as Mac players do (speaker, gear and captions glyphs are solid there).
import speaker0Mac from '@fluentui/svg-icons/icons/speaker_0_24_filled.svg?raw';
import speaker1Mac from '@fluentui/svg-icons/icons/speaker_1_24_filled.svg?raw';
import speaker2Mac from '@fluentui/svg-icons/icons/speaker_2_24_filled.svg?raw';
import speakerMuteMac from '@fluentui/svg-icons/icons/speaker_mute_24_filled.svg?raw';
import settingsMac from '@fluentui/svg-icons/icons/settings_24_filled.svg?raw';
import subtitlesMac from '@fluentui/svg-icons/icons/subtitles_24_filled.svg?raw';
import { IS_MAC_APP } from '../platform';

export const I = {
  play,
  pause,
  previous,
  next,
  back10,
  forward10,
  speaker0: IS_MAC_APP ? speaker0Mac : speaker0,
  speaker1: IS_MAC_APP ? speaker1Mac : speaker1,
  speaker2: IS_MAC_APP ? speaker2Mac : speaker2,
  speakerMute: IS_MAC_APP ? speakerMuteMac : speakerMute,
  settings: IS_MAC_APP ? settingsMac : settings,
  subtitles: IS_MAC_APP ? subtitlesMac : subtitles,
  scaleFit,
  scaleFill,
  fullscreen,
  exitFullscreen,
  dismiss,
  checkmark,
  chevronLeft,
  chevronRight,
  add,
  subtract,
};

/** Two icons in one place, one turning into the other: `b` while `on`, else `a`. */
export function Swap({ on, a, b, size = 20 }: { on: boolean; a: string; b: string; size?: number }) {
  return (
    <span className={`swap ${on ? 'on' : ''}`}>
      <Ico svg={a} size={size} />
      <Ico svg={b} size={size} />
    </span>
  );
}

export function Ico({ svg, size = 20 }: { svg: string; size?: number }) {
  return <span className="ico" style={{ width: size, height: size }} aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />;
}
