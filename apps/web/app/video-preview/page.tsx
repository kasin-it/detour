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
  sample: { label: "Sample, Berlin to Munich", trip: sampleTrip },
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
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-muted-foreground text-sm">Test page for the trip video</p>
          <h1 className="font-display font-bold text-3xl leading-tight">{trip.title}</h1>
          <nav aria-label="Fixtures" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {Object.entries(FIXTURES).map(([k, f]) => (
              <Link
                aria-current={k === key ? "page" : undefined}
                className={k === key ? "font-semibold underline underline-offset-4" : "text-motorway underline decoration-motorway/40 underline-offset-4 hover:decoration-current"}
                href={`/video-preview?fixture=${k}`}
                key={k}
              >
                {f.label}
              </Link>
            ))}
          </nav>
        </div>
        <TripVideoButton trip={trip} />
      </header>
      <TripVideoInlinePlayer initialFormat={format} key={`${key}-${format}`} trip={trip} />
    </main>
  );
}
