import { ImageResponse } from "next/og";

export const alt = "Detour: road trips across Europe, planned from one sentence.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// ImageResponse can't read the app's CSS variables or next/font classes, so the two brand colours
// and the type are spelled out here. Keep them in step with globals.css and components/detour/brand.tsx.
const SIGN = "#ffc800";
const ASPHALT = "#1b2026";

const NAME = "detour";
const LINE = ["Road trips across Europe,", "planned from one sentence."];

/**
 * Fetches just the glyphs we draw from Google Fonts (the same family the app loads through
 * next/font). If that fails the image still renders in next/og's built-in face.
 */
async function loadDisplayFont(weight: 700 | 800, text: string): Promise<ArrayBuffer | null> {
  try {
    const css = await fetch(
      `https://fonts.googleapis.com/css2?family=Sofia+Sans+Condensed:wght@${weight}&text=${encodeURIComponent(text)}`,
      { cache: "force-cache" },
    ).then((res) => res.text());
    const url = css.match(/src: url\((.+?)\) format\('(?:opentype|truetype)'\)/)?.[1];
    if (!url) return null;
    const res = await fetch(url, { cache: "force-cache" });
    return res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}

/** The link preview is the detour sign itself: yellow plate, keyline, the bent arrow, the name. */
export default async function OpengraphImage() {
  const [extraBold, bold] = await Promise.all([loadDisplayFont(800, NAME), loadDisplayFont(700, LINE.join(" "))]);
  const fonts = [
    extraBold ? { name: "Detour Display", data: extraBold, weight: 800 as const, style: "normal" as const } : null,
    bold ? { name: "Detour Display", data: bold, weight: 700 as const, style: "normal" as const } : null,
  ].filter((font) => font !== null);

  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", padding: 28, background: SIGN, color: ASPHALT }}>
        <div
          style={{
            display: "flex",
            flex: 1,
            alignItems: "center",
            justifyContent: "space-between",
            border: `8px solid ${ASPHALT}`,
            borderRadius: 34,
            padding: "0 76px 0 80px",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                fontFamily: fonts.length ? "Detour Display" : undefined,
                fontSize: 252,
                fontWeight: 800,
                letterSpacing: -4,
                lineHeight: 0.86,
              }}
            >
              {NAME}
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                marginTop: 30,
                fontFamily: fonts.length ? "Detour Display" : undefined,
                fontSize: 58,
                fontWeight: 700,
                lineHeight: 1.08,
              }}
            >
              {LINE.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </div>
          </div>
          {/* The arrow from the mark: off the straight road, then back on it further along. */}
          <svg height="396" viewBox="7.5 4.5 20 22.5" width="352" xmlns="http://www.w3.org/2000/svg">
            <path
              d="M11 25v-5.5a3 3 0 0 1 3-3h4a3 3 0 0 0 3-3V9.5"
              fill="none"
              stroke={ASPHALT}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="3"
            />
            <path d="M16.6 11.4 21 6.6l4.4 4.8z" fill={ASPHALT} stroke={ASPHALT} strokeLinejoin="round" strokeWidth="1" />
          </svg>
        </div>
      </div>
    ),
    { ...size, ...(fonts.length ? { fonts } : {}) },
  );
}
