"use client";

import { Player, type PlayerRef } from "@remotion/player";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Trip } from "../../../../agent/lib/trip";
import { cn } from "@/lib/utils";
import {
  getTripVideoDimensions,
  getTripVideoDuration,
  TRIP_VIDEO_FPS,
  TripVideo,
  type VideoFormat,
} from "../../video/TripVideo";

/** Inline Player with a format toggle; used by /video-preview for testing. */
export function TripVideoInlinePlayer({ trip, initialFormat = "vertical" }: { trip: Trip; initialFormat?: VideoFormat }) {
  const [format, setFormat] = useState<VideoFormat>(initialFormat);
  const { width, height } = getTripVideoDimensions(format);
  const duration = useMemo(() => getTripVideoDuration(trip), [trip]);
  const inputProps = useMemo(() => ({ trip, format }), [trip, format]);
  const playerRef = useRef<PlayerRef>(null);
  // Test hook: lets headless checks seek the preview (window.__tripVideoPlayer.seekTo(n)).
  useEffect(() => {
    const w = window as unknown as { __tripVideoPlayer?: PlayerRef | null };
    w.__tripVideoPlayer = playerRef.current;
    return () => {
      w.__tripVideoPlayer = null;
    };
  }, [format]);
  return (
    <div className="flex flex-col gap-3" data-testid="inline-player" data-format={format}>
      <div className="flex gap-2">
        {(["vertical", "landscape"] as const).map((f) => (
          <button
            key={f}
            type="button"
            data-format-toggle={f}
            onClick={() => setFormat(f)}
            className={cn(
              "rounded-md border px-3 py-1 text-sm capitalize",
              format === f ? "bg-primary text-primary-foreground" : "bg-background",
            )}
          >
            {f}
          </button>
        ))}
      </div>
      <div
        className={cn("overflow-hidden rounded-xl bg-black", format === "vertical" ? "h-[80vh] self-center" : "w-full")}
        style={{ aspectRatio: `${width} / ${height}`, maxWidth: "100%" }}
      >
        <Player
          ref={playerRef}
          key={format}
          component={TripVideo}
          inputProps={inputProps}
          durationInFrames={duration}
          compositionWidth={width}
          compositionHeight={height}
          fps={TRIP_VIDEO_FPS}
          style={{ width: "100%", height: "100%" }}
          controls
          autoPlay
          loop
          // The video is silent. Starting muted stops the Player from waiting on
          // AudioContext.resume(), which never settles without a fresh user gesture
          // and froze autoplay on frame 0.
          initiallyMuted
          showVolumeControls={false}
          numberOfSharedAudioTags={0}
        />
      </div>
    </div>
  );
}
