// Small inline SVG icon set (stroke icons, currentColor). Each is drawn about 18 of its 24 units wide, so
// they look the same size side by side.
type P = { size?: number };
const base = (size = 20) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
});

export const PlayIcon = ({ size = 20 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M7 4.5v15a1 1 0 0 0 1.53.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5z" />
  </svg>
);
/** The player's (Fluent), as Android's ic_pause. */
export const PauseIcon = ({ size = 20 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M5.75 3C4.78 3 4 3.78 4 4.75v14.5c0 .97.78 1.75 1.75 1.75h3.5c.96 0 1.75-.78 1.75-1.75V4.75C11 3.78 10.2 3 9.25 3zm9 0C13.78 3 13 3.78 13 4.75v14.5c0 .97.78 1.75 1.75 1.75h3.5c.96 0 1.75-.78 1.75-1.75V4.75C20 3.78 19.2 3 18.25 3z" />
  </svg>
);
export const HomeIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M4 10.2 12 4l8 6.2V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />
  </svg>
);
export const LibrariesIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M5 4h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z M15 4h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z M5 14h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z M15 14h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z" />
  </svg>
);
export const SearchIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <circle cx="10.8" cy="10.8" r="7.1" />
    <path d="m20.4 20.4-4.5-4.5" />
  </svg>
);
export const GearIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <circle cx="12" cy="12" r="2.7" />
    <path d="M18.36 14.58a1.46 1.46 0 0 0 .26 1.55l.09 .09a1.72 1.72 0 1 1 -2.41 2.41l-.09 -.09a1.46 1.46 0 0 0 -1.55 -.26 1.46 1.46 0 0 0 -.86 1.29V19.74a1.72 1.72 0 1 1 -3.44 0v-.09a1.46 1.46 0 0 0 -.95 -1.29 1.46 1.46 0 0 0 -1.55 .26l-.09 .09a1.72 1.72 0 1 1 -2.41 -2.41l.09 -.09a1.46 1.46 0 0 0 .26 -1.55 1.46 1.46 0 0 0 -1.29 -.86H4.26a1.72 1.72 0 1 1 0 -3.44h.09a1.46 1.46 0 0 0 1.29 -.95 1.46 1.46 0 0 0 -.26 -1.55l-.09 -.09a1.72 1.72 0 1 1 2.41 -2.41l.09 .09a1.46 1.46 0 0 0 1.55 .26H9.42a1.46 1.46 0 0 0 .86 -1.29V4.26a1.72 1.72 0 1 1 3.44 0v.09a1.46 1.46 0 0 0 .86 1.29 1.46 1.46 0 0 0 1.55 -.26l.09 -.09a1.72 1.72 0 1 1 2.41 2.41l-.09 .09a1.46 1.46 0 0 0 -.26 1.55V9.42a1.46 1.46 0 0 0 1.29 .86H19.74a1.72 1.72 0 1 1 0 3.44h-.09a1.46 1.46 0 0 0 -1.29 .86z" />
  </svg>
);
export const BackIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="m15 18-6-6 6-6" />
  </svg>
);
export const ChevronRight = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="m9 18 6-6-6-6" />
  </svg>
);
export const ChevronLeft = BackIcon;
/** One of several (components/Picker.tsx). */
export const ChevronsIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="m8 10 4-4 4 4M8 14l4 4 4-4" />
  </svg>
);
export const CheckIcon = ({ size }: P) => (
  <svg {...base(size)} strokeWidth={3}>
    <path d="M20 6 9 17l-5-5" />
  </svg>
);
export const HeartIcon = ({ size, filled }: P & { filled?: boolean }) => (
  <svg {...base(size)} fill={filled ? 'currentColor' : 'none'}>
    <path d="M12 20.2 4.6 12.9a4.9 4.9 0 0 1 0-6.9 4.9 4.9 0 0 1 6.9 0l.5.5.5-.5a4.9 4.9 0 0 1 6.9 6.9z" />
  </svg>
);
export const RestartIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);
export const StarIcon = ({ size = 14 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" />
  </svg>
);
export const CloseIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
/** An arrow down onto a line (Android's ic_download). */
export const DownloadIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
  </svg>
);
/** A tick over a line: saved on this computer (Android's ic_downloaded). */
export const DownloadedIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M6 10.5l4 4 8-8M5 21h14" />
  </svg>
);
export const TrashIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
  </svg>
);
export const FolderIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />
  </svg>
);
export const InfoIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5M12 7.6v.1" />
  </svg>
);
/** A television: the show an episode belongs to. */
export const ShowIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <rect x="3" y="5" width="18" height="12" rx="2" />
    <path d="M8 21h8" />
  </svg>
);
export const PlusIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const ShuffleIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M3 7h3.5c2 0 3.2 1 4.2 2.6l2.6 4.8c1 1.6 2.2 2.6 4.2 2.6H21M3 17h3.5c1.5 0 2.6-.6 3.4-1.6M13.9 8.8c.8-1.1 2-1.8 3.6-1.8H21M18 4l3 3-3 3M18 14l3 3-3 3" />
  </svg>
);
export const EyeIcon = ({ size, off }: P & { off?: boolean }) => (
  <svg {...base(size)}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.8" />
    {off && <path d="M4 4l16 16" />}
  </svg>
);
export const UserIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 20.5c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5" />
  </svg>
);
export const ClockIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.2 2" />
  </svg>
);
export const MoreIcon = ({ size }: P) => (
  <svg width={size ?? 20} height={size ?? 20} viewBox="0 0 24 24" fill="currentColor">
    <circle cx="5" cy="12" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="19" cy="12" r="1.8" />
  </svg>
);
/** The order things are in. */
export const SortIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M4 7h16M4 12h10.5M4 17h5" />
  </svg>
);
/** Something didn't work. */
export const AlertIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v5M12 16.2v.1" />
  </svg>
);
/** Opens somewhere else: in the browser. */
export const OutIcon = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M8 6h10v10M18 6 6.5 17.5" />
  </svg>
);
