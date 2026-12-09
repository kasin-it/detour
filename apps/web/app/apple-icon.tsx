import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};

export const contentType = "image/png";

/**
 * The Detour mark for home screens. Same geometry as `DetourMark`, but the yellow plate runs to
 * the edges: iOS cuts its own corners and paints anything transparent black.
 */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <svg height="180" viewBox="0 0 32 32" width="180" xmlns="http://www.w3.org/2000/svg">
        <rect fill="#ffc800" height="32" width="32" x="0" y="0" />
        <rect fill="none" height="25" rx="3.5" stroke="#1b2026" strokeWidth="1.5" width="25" x="3.5" y="3.5" />
        <path
          d="M11 25v-5.5a3 3 0 0 1 3-3h4a3 3 0 0 0 3-3V9.5"
          fill="none"
          stroke="#1b2026"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="3"
        />
        <path d="M16.6 11.4 21 6.6l4.4 4.8z" fill="#1b2026" stroke="#1b2026" strokeLinejoin="round" strokeWidth="1" />
      </svg>
    ),
    size,
  );
}
