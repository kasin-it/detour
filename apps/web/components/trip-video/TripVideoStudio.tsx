"use client";

/**
 * Heavy half of the trip-video feature: the Remotion Player preview plus the
 * in-browser MP4 export. Loaded lazily by `TripVideoButton` so the chat page
 * doesn't pay for Remotion / d3 / world-atlas until the dialog is opened.
 */
import { Check, Download, Share2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Trip } from "../../../../agent/lib/trip";
import { Button } from "@/components/ui/button";
import {
  getTripVideoDimensions,
  getTripVideoDuration,
  TRIP_VIDEO_FPS,
  TripVideo,
  type VideoFormat,
} from "../../video/TripVideo";
import { TripVideoStage, VideoFormatToggle } from "./TripVideoPreview";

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
  const seconds = Math.round(duration / TRIP_VIDEO_FPS);
  const percent = rendering ? Math.round(exp.progress * 100) : 0;

  return (
    <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-5">
      <div className="flex items-start justify-between gap-3 lg:col-span-2">
        <div className="min-w-0">
          <h2 className="font-display font-bold text-2xl leading-tight">Trip video</h2>
          <p className="truncate text-muted-foreground text-sm">{trip.title}</p>
        </div>
        {onClose ? (
          <Button aria-label="Close" onClick={onClose} size="icon-sm" variant="ghost">
            <X />
          </Button>
        ) : null}
      </div>

      <TripVideoStage className="h-[min(52dvh,34rem)] w-full lg:h-[min(72dvh,40rem)]" format={format} trip={trip} />

      <div className="flex min-w-0 flex-col gap-4">
        <VideoFormatToggle detailed disabled={rendering} onChange={switchFormat} value={format} />
        <p className="text-muted-foreground text-xs tabular-nums">
          {seconds} seconds, {width} by {height}, no sound. It is drawn and encoded in this browser, nothing is uploaded.
        </p>

        <div aria-live="polite" className="mt-auto flex flex-col gap-2">
          {rendering ? (
            <div>
              <div className="flex items-baseline justify-between text-sm">
                <span>Rendering in your browser</span>
                <span className="font-display font-bold text-lg tabular-nums">{percent}%</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-[3px] bg-muted">
                <div className="h-full bg-sign transition-[width] duration-200" style={{ width: `${percent}%` }} />
              </div>
            </div>
          ) : null}
          {done ? (
            <p className="flex items-start gap-1.5 text-sm">
              <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-scenic" />
              <span className="[overflow-wrap:anywhere]">Saved {exp.fileName}</span>
            </p>
          ) : null}
          {exp.status === "error" ? (
            <p className="rounded-md bg-stop-soft px-3 py-2 text-sm" role="alert">
              The export stopped: {exp.message}
            </p>
          ) : null}

          {rendering ? (
            <Button onClick={() => abortRef.current?.abort()} variant="outline">
              Stop rendering
            </Button>
          ) : (
            <Button onClick={startExport} variant={done ? "outline" : "sign"}>
              <Download />
              {done ? "Export it again" : exp.status === "error" ? "Try the export again" : "Export the video"}
            </Button>
          )}
          {done ? (
            <Button onClick={share} variant="sign">
              {canShareFiles ? <Share2 /> : <Download />}
              {canShareFiles ? "Share the video" : "Download it again"}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
