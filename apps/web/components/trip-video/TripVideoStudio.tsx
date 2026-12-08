"use client";

/**
 * Heavy half of the trip-video feature: the Remotion Player preview plus the
 * in-browser MP4 export. Loaded lazily by `TripVideoButton` so the chat page
 * doesn't pay for Remotion / d3 / world-atlas until the dialog is opened.
 */
import { Player } from "@remotion/player";
import { Download, LoaderCircle, Monitor, Share2, Smartphone, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Trip } from "../../../../agent/lib/trip";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  getTripVideoDimensions,
  getTripVideoDuration,
  TRIP_VIDEO_FPS,
  TripVideo,
  type VideoFormat,
} from "../../video/TripVideo";

type ExportState =
  | { status: "idle" }
  | { status: "rendering"; progress: number }
  | { status: "done"; blob: Blob; fileName: string; format: VideoFormat }
  | { status: "error"; message: string };

function slugify(s: string) {
  return (
    s
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "trip"
  );
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Renders the composition to a video Blob entirely in the browser (WebCodecs). */
export async function renderTripVideo(
  trip: Trip,
  format: VideoFormat,
  opts: { onProgress?: (p: number) => void; signal?: AbortSignal } = {},
): Promise<{ blob: Blob; extension: "mp4" | "webm" }> {
  const { canRenderMediaOnWeb, renderMediaOnWeb } = await import("@remotion/web-renderer");
  const { width, height } = getTripVideoDimensions(format);

  // Prefer H.264 MP4 (plays everywhere, accepted by Instagram/X); fall back to WebM.
  const attempts = [
    { container: "mp4", videoCodec: "h264" },
    { container: "mp4", videoCodec: null },
    { container: "webm", videoCodec: "vp9" },
  ] as const;
  let chosen: (typeof attempts)[number] | null = null;
  const issues: string[] = [];
  for (const a of attempts) {
    const check = await canRenderMediaOnWeb({
      width,
      height,
      container: a.container,
      videoCodec: a.videoCodec,
      muted: true,
    });
    if (check.canRender) {
      chosen = a;
      break;
    }
    issues.push(...check.issues.filter((i) => i.severity === "error").map((i) => i.message));
  }
  if (!chosen) {
    throw new Error(`This browser can't encode video (${issues[0] ?? "WebCodecs unavailable"}). Try desktop Chrome.`);
  }

  const result = await renderMediaOnWeb({
    composition: {
      id: "TripVideo",
      component: TripVideo,
      width,
      height,
      fps: TRIP_VIDEO_FPS,
      durationInFrames: getTripVideoDuration(trip),
      defaultProps: { trip, format },
    },
    inputProps: { trip, format },
    container: chosen.container,
    videoCodec: chosen.videoCodec,
    videoBitrate: "high",
    muted: true,
    signal: opts.signal ?? null,
    licenseKey: process.env.NEXT_PUBLIC_REMOTION_LICENSE_KEY ?? null,
    onProgress: (p) => opts.onProgress?.(p.progress),
  });
  const blob = await result.getBlob();
  return { blob, extension: chosen.container };
}

export default function TripVideoStudio({ trip, onClose }: { trip: Trip; onClose?: () => void }) {
  const [format, setFormat] = useState<VideoFormat>("vertical");
  const [exp, setExp] = useState<ExportState>({ status: "idle" });
  const abortRef = useRef<AbortController | null>(null);
  const { width, height } = getTripVideoDimensions(format);
  const duration = useMemo(() => getTripVideoDuration(trip), [trip]);
  const inputProps = useMemo(() => ({ trip, format }), [trip, format]);
  const canShareFiles = useMemo(() => {
    if (typeof navigator === "undefined" || typeof navigator.canShare !== "function") return false;
    try {
      return navigator.canShare({ files: [new File([], "x.mp4", { type: "video/mp4" })] });
    } catch {
      return false;
    }
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const startExport = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setExp({ status: "rendering", progress: 0 });
    try {
      const { blob, extension } = await renderTripVideo(trip, format, {
        signal: controller.signal,
        onProgress: (progress) => setExp({ status: "rendering", progress }),
      });
      const fileName = `detour-${slugify(trip.title)}-${format}.${extension}`;
      setExp({ status: "done", blob, fileName, format });
      downloadBlob(blob, fileName);
    } catch (err) {
      if (controller.signal.aborted) {
        setExp({ status: "idle" });
        return;
      }
      console.error("[trip-video] export failed", err);
      setExp({ status: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const share = async () => {
    if (exp.status !== "done") return;
    const file = new File([exp.blob], exp.fileName, { type: exp.blob.type || "video/mp4" });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: trip.title, text: `${trip.title}. Planned with Detour` });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        console.warn("[trip-video] share failed, downloading instead", err);
      }
    }
    downloadBlob(exp.blob, exp.fileName);
  };

  const switchFormat = (f: VideoFormat) => {
    if (exp.status === "rendering") return;
    setFormat(f);
    if (exp.status !== "idle") setExp({ status: "idle" });
  };

  const rendering = exp.status === "rendering";
  const done = exp.status === "done" && exp.format === format;

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">Trip video</h2>
          <p className="truncate text-sm text-muted-foreground">
            {Math.round(duration / TRIP_VIDEO_FPS)} s · {width}×{height} · ready for Reels, Stories and X
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label="Video format" className="flex rounded-lg border bg-muted p-0.5">
            {(
              [
                { id: "vertical", label: "Vertical", icon: Smartphone },
                { id: "landscape", label: "Landscape", icon: Monitor },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={format === id}
                disabled={rendering}
                onClick={() => switchFormat(id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50",
                  format === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" />
                {label}
              </button>
            ))}
          </div>
          {onClose ? (
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close">
              <X />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex min-h-0 justify-center">
        <div
          className={cn(
            "overflow-hidden rounded-xl bg-black shadow-lg",
            format === "vertical" ? "h-[min(64vh,720px)]" : "w-full",
          )}
          style={{ aspectRatio: `${width} / ${height}`, maxWidth: "100%" }}
        >
          <Player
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

      {exp.status === "error" ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          Export failed: {exp.message}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {rendering ? (
          <div className="mr-auto flex min-w-[180px] flex-1 items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-200"
                style={{ width: `${Math.round(exp.progress * 100)}%` }}
              />
            </div>
            <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">
              {Math.round(exp.progress * 100)}%
            </span>
          </div>
        ) : done ? (
          <p className="mr-auto truncate text-sm text-muted-foreground">Saved {exp.fileName}</p>
        ) : null}
        {rendering ? (
          <Button variant="outline" onClick={() => abortRef.current?.abort()}>
            Cancel
          </Button>
        ) : null}
        {done ? (
          <Button variant="outline" onClick={share}>
            {canShareFiles ? <Share2 /> : <Download />}
            {canShareFiles ? "Share" : "Download again"}
          </Button>
        ) : null}
        <Button onClick={startExport} disabled={rendering}>
          {rendering ? <LoaderCircle className="animate-spin" /> : <Download />}
          {rendering ? "Rendering…" : done ? "Export again" : "Export MP4"}
        </Button>
      </div>
    </div>
  );
}
