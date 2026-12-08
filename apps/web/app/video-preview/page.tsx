import type { Metadata } from "next";
import Link from "next/link";
import type { Trip } from "../../../../agent/lib/trip";
import { TripVideoButton } from "@/components/trip-video/TripVideoDialog";
import { TripVideoInlinePlayer } from "@/components/trip-video/TripVideoPreview";
import bavaria from "@/video/fixtures/session_01M9BHWV61E9YWRJYN37QT6321.json";
import portugal from "@/video/fixtures/session_01M9BJ1C1YY8J76JMJNHXQG1PP.json";
import { sampleTrip } from "@/video/sample-trip";

export const metadata: Metadata = {
  title: "Trip video preview · Detour",
};

/** Real agent-produced trips (saved from chat sessions) plus the hand-written sample. */
const FIXTURES: Record<string, { label: string; trip: Trip }> = {
  sample: { label: "Sample (Berlin → Munich)", trip: sampleTrip },
  portugal: { label: "Portugal fly-drive", trip: portugal as unknown as Trip },
  bavaria: { label: "Bavaria loop", trip: bavaria as unknown as Trip },
};

export default async function VideoPreviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const key = typeof params.fixture === "string" && params.fixture in FIXTURES ? params.fixture : "sample";
  const format = params.format === "landscape" ? "landscape" : "vertical";
  const { trip } = FIXTURES[key];
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Trip video preview</h1>
          <p className="text-sm text-muted-foreground">{trip.title}</p>
          <nav className="mt-2 flex gap-3 text-sm">
            {Object.entries(FIXTURES).map(([k, f]) => (
              <Link
                key={k}
                href={`/video-preview?fixture=${k}`}
                className={k === key ? "font-semibold underline" : "text-muted-foreground hover:underline"}
              >
                {f.label}
              </Link>
            ))}
          </nav>
        </div>
        <TripVideoButton trip={trip} />
      </header>
      <TripVideoInlinePlayer key={`${key}-${format}`} trip={trip} initialFormat={format} />
    </main>
  );
}
