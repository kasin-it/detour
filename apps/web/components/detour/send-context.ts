"use client";

import { createContext, useContext } from "react";
import type { Trip } from "../../../../agent/lib/trip";

/** Lets cards send a follow-up message (e.g. "book this hotel") into the chat. */
export const DetourSendContext = createContext<((text: string) => void) | null>(null);

/** The trips a conversation has built, and which one is on the map. */
export interface TripWorkspace {
  /** Every plan built so far, oldest first. The last one is the current plan. */
  trips: readonly Trip[];
  /** The plan the map is showing. */
  activeId: string | undefined;
  /** True when the trip sits beside the chat; false when it opens over it (phones). */
  beside: boolean;
  /** Put a plan on the map (and open it, where it isn't already beside the chat). */
  show: (tripId: string) => void;
}

export const TripWorkspaceContext = createContext<TripWorkspace | null>(null);

export function useTripWorkspace(): TripWorkspace | null {
  return useContext(TripWorkspaceContext);
}
