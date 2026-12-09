"use client";

import { Player, type PlayerRef } from "@remotion/player";
import { RectangleHorizontal, RectangleVertical } from "lucide-react";
import { type KeyboardEvent, type Ref, useEffect, useMemo, useRef, useState } from "react";
import type { Trip } from "../../../../agent/lib/trip";
import { cn } from "@/lib/utils";
import {
  getTripVideoDimensions,
  getTripVideoDuration,
  TRIP_VIDEO_FPS,
  TripVideo,
  type VideoFormat,
} from "../../video/TripVideo";

/** The two cuts of the trip video, and where each one is meant to be posted. */
export const VIDEO_FORMATS = [
  { id: "vertical", label: "Vertical", fits: "Reels, Stories, TikTok", icon: RectangleVertical },
  { id: "landscape", label: "Landscape", fits: "X, YouTube", icon: RectangleHorizontal },
] as const satisfies readonly { id: VideoFormat; label: string; fits: string; icon: typeof RectangleVertical }[];

/**
 * Vertical / landscape switch. Two equal buttons side by side; with `detailed` it becomes a
 * stacked list from `lg` up that also says where each format fits.
 */
export function VideoFormatToggle({
  value,
  onChange,
  disabled = false,
  detailed = false,
  className,
}: {
  value: VideoFormat;
  onChange: (format: VideoFormat) => void;
  disabled?: boolean;
  detailed?: boolean;
  className?: string;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const onArrow = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + VIDEO_FORMATS.length) % VIDEO_FORMATS.length;
    onChange(VIDEO_FORMATS[next].id);
    buttons.current[next]?.focus();
  };
  return (
    <div
      aria-label="Video format"
      className={cn("grid grid-cols-2 gap-1.5", detailed && "lg:grid-cols-1 lg:gap-2", className)}
      role="radiogroup"
    >
      {VIDEO_FORMATS.map(({ id, label, fits, icon: Icon }, index) => {
        const checked = value === id;
        return (
          <button
            aria-checked={checked}
            className={cn(
              "flex h-10 items-center justify-center gap-2 rounded-md border px-3 font-medium text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:pointer-events-none disabled:opacity-50",
              detailed && "lg:h-auto lg:justify-start lg:gap-3 lg:px-3.5 lg:py-2.5 lg:text-left",
              checked ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-accent",
            )}
            data-format-toggle={id}
            disabled={disabled}
            key={id}
            onClick={() => onChange(id)}
            onKeyDown={(event) => onArrow(event, index)}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            role="radio"
            tabIndex={checked ? 0 : -1}
            type="button"
          >
            <Icon className="size-4 shrink-0" />
            <span className="flex min-w-0 flex-col">
              <span>{label}</span>
              {detailed ? (
                <span className={cn("hidden font-normal text-xs lg:block", checked ? "text-primary-foreground/75" : "text-muted-foreground")}>
                  {fits}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * A fixed stage with the player laid on it. The stage keeps the size its caller gives it and the
 * frame is fitted inside in whichever orientation is selected (container units, so it is never
 * cropped or letterboxed), which means switching format moves nothing around it.
 */
export function TripVideoStage({
  trip,
  format,
  className,
  playerRef,
}: {
  trip: Trip;
  format: VideoFormat;
  /** Must give the stage a definite width and height. */
  className?: string;
  playerRef?: Ref<PlayerRef>;
}) {
  const { width, height } = getTripVideoDimensions(format);
  const duration = useMemo(() => getTripVideoDuration(trip), [trip]);
  const inputProps = useMemo(() => ({ trip, format }), [trip, format]);
  return (
    <div className={cn("flex items-center justify-center rounded-lg bg-muted p-2 [container-type:size] sm:p-3", className)}>
      <div
        className="overflow-hidden rounded-md"
        style={{ aspectRatio: `${width} / ${height}`, width: `min(100cqw, calc(100cqh * ${width} / ${height}))` }}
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

/** Inline Player with a format toggle; used by /video-preview for testing. */
export function TripVideoInlinePlayer({ trip, initialFormat = "vertical" }: { trip: Trip; initialFormat?: VideoFormat }) {
  const [format, setFormat] = useState<VideoFormat>(initialFormat);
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
    <div className="flex flex-col gap-3" data-format={format} data-testid="inline-player">
      <VideoFormatToggle className="w-full max-w-xs" onChange={setFormat} value={format} />
      <TripVideoStage className="h-[min(78dvh,46rem)] w-full" format={format} playerRef={playerRef} trip={trip} />
    </div>
  );
}
