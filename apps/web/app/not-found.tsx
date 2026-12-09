import type { Metadata } from "next";
import { DetourWordmark } from "@/components/detour/brand";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Detour: that road isn’t on the map" };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-5 sm:px-8">
      <header className="py-4 sm:py-6">
        <a aria-label="Detour, home" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/">
          <DetourWordmark />
        </a>
      </header>
      <div className="flex flex-1 flex-col justify-center pb-[12vh]">
        <h1 className="text-balance font-display font-extrabold text-6xl leading-[0.88] tracking-tight sm:text-7xl">
          That road isn’t on the map.
        </h1>
        <p className="mt-4 max-w-md text-muted-foreground">
          The page you asked for doesn’t exist, or the conversation it pointed to has ended. Nothing is lost: start a new route from the front door.
        </p>
        <div className="mt-6">
          <Button asChild variant="sign">
            <a href="/">Plan a trip</a>
          </Button>
        </div>
      </div>
    </main>
  );
}
