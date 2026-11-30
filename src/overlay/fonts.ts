// Subtitle fonts offered in the player. These are Windows fonts; only the ones
// actually installed are shown. `family` is the name mpv/libass is given.

export interface SubFont {
  family: string;
  /** How to preview it in the list (CSS). */
  css: { fontFamily: string; fontWeight?: number };
  group: 'Standard' | 'Chinese' | 'Japanese' | 'Korean';
  /** Sample text shown next to the name. */
  sample: string;
  /** Ships with every Windows install: skip the installed check. */
  always?: boolean;
}

const f = (family: string, group: SubFont['group'], sample: string, always = false, weight?: number, cssFamily = family): SubFont => ({
  family,
  css: { fontFamily: `"${cssFamily}"`, fontWeight: weight },
  group,
  sample,
  always,
});

export const SUB_FONTS: SubFont[] = [
  f('Segoe UI Semibold', 'Standard', 'Aa', true, 600, 'Segoe UI'),
  f('Segoe UI', 'Standard', 'Aa', true),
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
  f('Microsoft YaHei', 'Chinese', '简体字幕'),
  f('DengXian', 'Chinese', '简体字幕'),
  f('SimHei', 'Chinese', '简体字幕'),
  f('KaiTi', 'Chinese', '简体字幕'),
  f('Microsoft JhengHei', 'Chinese', '繁體字幕'),
  f('Yu Gothic', 'Japanese', '日本語字幕'),
  f('Meiryo', 'Japanese', '日本語字幕'),
  f('MS Gothic', 'Japanese', '日本語字幕'),
  f('Malgun Gothic', 'Korean', '한국어 자막'),
];

let cache: SubFont[] | null = null;

/** Fonts from SUB_FONTS that are installed, detected by comparing rendered text widths. */
export function installedSubFonts(): SubFont[] {
  if (cache) return cache;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return (cache = SUB_FONTS);
  const width = (font: string, text: string) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
  cache = SUB_FONTS.filter((sf) => {
    if (sf.always) return true;
    const text = `mmmmmmmmmwwwwwwwiiiiill 0123456789 ${sf.sample}`;
    return ['monospace', 'serif', 'sans-serif'].some((fallback) => width(`40px "${sf.family}", ${fallback}`, text) !== width(`40px ${fallback}`, text));
  });
  return cache;
}

export function subFontLabel(family: string) {
  return family || 'Default';
}
