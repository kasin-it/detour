"use client";

import { Clapperboard, LoaderCircle } from "lucide-react";
import { Dialog } from "radix-ui";
import { lazy, Suspense, useState, type ComponentProps } from "react";
import type { Trip } from "../../../../agent/lib/trip";
import { Button } from "@/components/ui/button";

// Remotion, d3-geo and the world atlas only load once the dialog opens.
const TripVideoStudio = lazy(() => import("./TripVideoStudio"));

/** Warm the lazy chunk on hover/focus so the dialog opens instantly. */
function preload() {
  void import("./TripVideoStudio");
}

export function TripVideoButton({
  trip,
  label = "Make trip video",
  ...buttonProps
}: { trip: Trip; label?: string } & Omit<ComponentProps<typeof Button>, "onClick" | "children">) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="outline" onMouseEnter={preload} onFocus={preload} {...buttonProps}>
          <Clapperboard />
          {label}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[96dvh] w-[min(960px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-2xl border bg-background p-4 text-foreground shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:p-5"
        >
          <Dialog.Title className="sr-only">Trip video for {trip.title}</Dialog.Title>
          {open ? (
            <Suspense
              fallback={
                <div className="flex h-[50vh] items-center justify-center gap-2 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" /> Loading video studio…
                </div>
              }
            >
              <TripVideoStudio trip={trip} onClose={() => setOpen(false)} />
            </Suspense>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default TripVideoButton;
