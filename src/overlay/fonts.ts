// Subtitle fonts offered in the player: the ones Windows and macOS come with, and one that's often added to them. Only
// the ones installed here are shown, and none comes with Marquee. `family` is the name mpv/libass is given on Windows.

export interface SubFont {
  family: string;
  /** What the list calls it, when that isn't the family. */
  label?: string;
  /** How to preview it in the list (CSS). */
  css: { fontFamily: string; fontWeight?: number };
  group: 'Standard' | 'Chinese' | 'Japanese' | 'Korean';
  /** Sample text shown next to the name. */
  sample: string;
  /** Ships with every Windows install: skip the installed check there. */
  always?: boolean;
}

const f = (family: string, group: SubFont['group'], sample: string, always = false, weight?: number, cssFamily = family): SubFont => ({
  family,
  css: { fontFamily: `"${cssFamily}"`, fontWeight: weight },
  group,
  sample,
  always,
});

/** The default subtitle font (PLAYER_DEFAULTS). Where it isn't installed, the system's own font stands in. */
const DEFAULT_FAMILY = 'Segoe UI Semibold';
const SYSTEM: SubFont = {
  family: DEFAULT_FAMILY,
  label: 'System',
  css: { fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif', fontWeight: 600 },
  group: 'Standard',
  sample: 'Aa',
};

const SUB_FONTS: SubFont[] = [
  f(DEFAULT_FAMILY, 'Standard', 'Aa', true, 600, 'Segoe UI'),
  f('Segoe UI', 'Standard', 'Aa', true),
  f('Helvetica Neue', 'Standard', 'Aa'),
  f('Avenir Next', 'Standard', 'Aa'),
  f('Arial', 'Standard', 'Aa', true),
  f('Calibri', 'Standard', 'Aa'),
  f('Verdana', 'Standard', 'Aa', true),
  f('Tahoma', 'Standard', 'Aa', true),
  f('Trebuchet MS', 'Standard', 'Aa', true),
  f('Bahnschrift', 'Standard', 'Aa'),
  f('Georgia', 'Standard', 'Aa', true),
  f('Times New Roman', 'Standard', 'Aa', true),
  f('Cambria', 'Standard', 'Aa'),
  f('Consolas', 'Standard', 'Aa'),
  f('Menlo', 'Standard', 'Aa'),
  f('Microsoft YaHei', 'Chinese', '简体字幕'),
  f('DengXian', 'Chinese', '简体字幕'),
  f('SimHei', 'Chinese', '简体字幕'),
  f('KaiTi', 'Chinese', '简体字幕'),
  f('PingFang SC', 'Chinese', '简体字幕'),
  f('Songti SC', 'Chinese', '简体字幕'),
  f('Kaiti SC', 'Chinese', '简体字幕'),
  // Installed by many for subtitles: its round strokes are what fan-made ones in Chinese are often set in.
  { ...f('FZZhunYuan-M02', 'Chinese', '简体字幕'), label: 'FZZhunYuan' },
  f('Microsoft JhengHei', 'Chinese', '繁體字幕'),
  f('PingFang TC', 'Chinese', '繁體字幕'),
  f('Yu Gothic', 'Japanese', '日本語字幕'),
  f('Meiryo', 'Japanese', '日本語字幕'),
  f('MS Gothic', 'Japanese', '日本語字幕'),
  f('Hiragino Sans', 'Japanese', '日本語字幕'),
  f('Hiragino Mincho ProN', 'Japanese', '日本語字幕'),
  f('Malgun Gothic', 'Korean', '한국어 자막'),
  f('Apple SD Gothic Neo', 'Korean', '한국어 자막'),
];

let cache: SubFont[] | null = null;

/** The fonts installed here, detected by comparing rendered text widths. */
export function installedSubFonts(): SubFont[] {
  if (cache) return cache;
  const windows = /Windows/.test(navigator.userAgent);
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return (cache = windows ? SUB_FONTS : [SYSTEM]);
  const width = (font: string, text: string) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
  const found = SUB_FONTS.filter((sf) => {
    if (sf.always && windows) return true;
    const text = `mmmmmmmmmwwwwwwwiiiiill 0123456789 ${sf.sample}`;
    return ['monospace', 'serif', 'sans-serif'].some((fallback) => width(`40px ${sf.css.fontFamily}, ${fallback}`, text) !== width(`40px ${fallback}`, text));
  });
  return (cache = found.some((x) => x.family === DEFAULT_FAMILY) ? found : [SYSTEM, ...found]);
}

/** The font a family name stands for, as the list shows it. */
export const subFont = (family: string): SubFont | undefined => installedSubFonts().find((x) => x.family === family);
