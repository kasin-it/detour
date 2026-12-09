"use client";

import { RotateCw } from "lucide-react";
import { useEffect } from "react";
import { DetourWordmark } from "@/components/detour/brand";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  // What was thrown may not be an Error; only a server error carries a digest to quote.
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-5 sm:px-8">
      <header className="py-4 sm:py-6">
        <a aria-label="Detour, home" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/">
          <DetourWordmark />
        </a>
      </header>
      <div className="flex flex-1 flex-col justify-center pb-[12vh]">
        <h1 className="text-balance font-display font-extrabold text-6xl leading-[0.88] tracking-tight sm:text-7xl">
          This page broke down.
        </h1>
        <p className="mt-4 max-w-md text-muted-foreground">
          Something failed while drawing it. Your conversation is kept on the server, so loading the page again picks it up where it stopped.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button onClick={() => retry()} variant="sign">
            <RotateCw /> Load it again
          </Button>
          <Button asChild variant="outline">
            <a href="/">Start a new trip</a>
          </Button>
        </div>
        {digest ? <p className="mt-6 text-muted-foreground text-xs">Reference {digest}</p> : null}
      </div>
    </main>
  );
}
