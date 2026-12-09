"use client";

import type { Activity, SessionView } from "eve/events";
import type { EveMessage, Interaction } from "eve/react";
import { ArrowRight, Map as MapIcon, Plus, TriangleAlert } from "lucide-react";
import { Dialog } from "radix-ui";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { Trip } from "../../../../agent/lib/trip";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
  ConversationTopFade,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent } from "@/components/ai-elements/message";
import { DetourWordmark } from "@/components/detour/brand";
import { TripWorkspaceContext } from "@/components/detour/send-context";
import { TripView } from "@/components/detour/trip-view";
import { Button } from "@/components/ui/button";
import { Trace, TraceIcon, TraceLine, TraceTitle, TraceWaypoint } from "@/components/ui/trace";
import { cn } from "@/lib/utils";
import { type AgentAnswer, AgentMessage } from "./agent-message";

/** Starting points, written the way people actually ask. */
const EXAMPLES: readonly { route: string; detail: string; prompt: string }[] = [
  {
    route: "Berlin to Munich",
    detail: "4 days, castles and old towns",
    prompt: "4 days from Berlin to Munich for 2, castles & old towns, mid-December, ~€600 each",
  },
  {
    route: "Warsaw, fly to Lisbon",
    detail: "5 days down the Atlantic coast",
    prompt: "Fly from Warsaw to Lisbon and road-trip the Portuguese coast for 5 days, 3 friends",
  },
  {
    route: "Milan and the Dolomites",
    detail: "A weekend loop in an EV",
    prompt: "Weekend loop from Milan to the Dolomites in an EV, 2 people, leaving this Friday",
  },
  {
    route: "Three friends from Berlin",
    detail: "Three budgets, three wish lists",
    prompt: "Ana (€500, wants Hallstatt), Kuba (€400, hates >4h drives) and me (wants Prague): plan 4 days from Berlin",
  },
];

interface BuiltTrip {
  trip: Trip;
  warnings?: string[];
}

/** Every plan `build_trip` has finished in this conversation, oldest first. */
function tripsIn(messages: readonly EveMessage[]): BuiltTrip[] {
  const out: BuiltTrip[] = [];
  for (const message of messages) {
    for (const part of message.parts) {
      if (part.type !== "tool" || part.name !== "build_trip") continue;
      const output = part.output as { trip?: Trip; warnings?: string[] } | undefined;
      if (output?.trip && !out.some((b) => b.trip.id === output.trip!.id)) out.push({ trip: output.trip, warnings: output.warnings });
    }
  }
  return out;
}

function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const read = () => setWide(query.matches);
    read();
    query.addEventListener("change", read);
    return () => query.removeEventListener("change", read);
  }, []);
  return wide;
}

/**
 * The page a conversation lives on. Before anything is said it is the front door. Once
 * Detour has built a route, the conversation moves to a rail on the left and the trip
 * (map, days, budget) takes the rest of the screen; on a phone the trip opens over the chat.
 */
export function ChatShell({
  messages,
  showLanding,
  conversation,
  composer,
  onExample,
  canStartNewChat,
}: {
  readonly messages: readonly EveMessage[];
  /** Nothing has been said yet: show the front door instead of an empty conversation. */
  readonly showLanding: boolean;
  /** The scrolling list of messages. */
  readonly conversation: ReactNode;
  readonly composer: ReactNode;
  readonly onExample: (prompt: string) => void;
  readonly canStartNewChat: boolean;
}) {
  const built = useMemo(() => tripsIn(messages), [messages]);
  const wide = useWide();
  const [pickedId, setPickedId] = useState<string>();
  const [sheetOpen, setSheetOpen] = useState(false);
  const latestId = built.at(-1)?.trip.id;
  // A new plan replaces whatever was being looked at.
  useEffect(() => setPickedId(undefined), [latestId]);
  const activeIndex = Math.max(
    0,
    built.findIndex((b) => b.trip.id === (pickedId ?? latestId)),
  );
  const active = built[activeIndex];
  const beside = wide && active !== undefined;

  const workspace = useMemo(
    () => ({
      trips: built.map((b) => b.trip),
      activeId: active?.trip.id,
      beside,
      show: (tripId: string) => {
        setPickedId(tripId);
        if (!wide) setSheetOpen(true);
      },
    }),
    [built, active, beside, wide],
  );

  if (showLanding) {
    return (
      <main className="flex min-h-dvh flex-col bg-background text-foreground">
        <header className="px-5 py-4 sm:px-8 sm:py-6">
          <DetourWordmark />
        </header>
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-5 pb-[10vh] sm:px-8">
          <h1 className="text-balance font-display font-extrabold text-6xl leading-[0.88] tracking-tight sm:text-7xl">
            Where are we driving?
          </h1>
          <p className="mt-4 max-w-lg text-muted-foreground">
            Tell me where from, how many days and who’s coming. I’ll put it on real roads, price it, find the beds, and book them when you say so.
          </p>
          <div className="mt-7">{composer}</div>
          <ul className="mt-8 grid gap-2 sm:grid-cols-2">
            {EXAMPLES.map((example) => (
              <li key={example.route}>
                <button
                  className="group flex w-full items-center gap-3 rounded-md border-2 border-foreground/85 bg-card py-2 pr-2 pl-3 text-left text-card-foreground outline-none hover:border-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  onClick={() => onExample(example.prompt)}
                  title={example.prompt}
                  type="button"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-display font-bold text-xl leading-tight">{example.route}</span>
                    <span className="block truncate text-muted-foreground text-xs">{example.detail}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="flex size-8 shrink-0 items-center justify-center rounded-[4px] bg-muted text-foreground group-hover:bg-sign group-hover:text-sign-foreground"
                  >
                    <ArrowRight className="size-4" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </main>
    );
  }

  const stepVersion = (delta: -1 | 1) => {
    const next = built[activeIndex + delta];
    if (next) setPickedId(next.trip.id);
  };
  const version = { index: activeIndex, count: built.length, onStep: stepVersion };

  return (
    <TripWorkspaceContext.Provider value={workspace}>
      <main className="flex h-dvh overflow-hidden bg-background text-foreground">
        <div className={cn("relative flex min-w-0 flex-col", beside ? "w-[27.5rem] shrink-0 border-r xl:w-[30rem]" : "flex-1")}>
          <header className="flex h-14 shrink-0 items-center justify-between gap-3 px-4 sm:px-5">
            <a aria-label="Detour, home" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/">
              <DetourWordmark />
            </a>
            <div className="flex items-center gap-1.5">
              {active && !beside ? (
                <Button onClick={() => setSheetOpen(true)} size="sm" variant="sign">
                  <MapIcon /> Trip
                </Button>
              ) : null}
              {canStartNewChat ? (
                <Button onClick={() => window.location.assign("/s")} size="sm" type="button" variant="ghost">
                  <Plus /> New trip
                </Button>
              ) : null}
            </div>
          </header>
          {conversation}
          <div className={cn("mx-auto w-full shrink-0 px-4 pt-1 pb-4 sm:px-5", !beside && "max-w-2xl")}>{composer}</div>
        </div>
        {beside && active ? (
          <div className="min-w-0 flex-1">
            <TripView layout="pane" trip={active.trip} version={version} warnings={active.warnings} />
          </div>
        ) : null}
      </main>
      {active && !beside ? (
        <Dialog.Root onOpenChange={setSheetOpen} open={sheetOpen}>
          <Dialog.Portal>
            <Dialog.Content aria-describedby={undefined} className="fixed inset-0 z-40 bg-card outline-none">
              <Dialog.Title className="sr-only">{active.trip.title}</Dialog.Title>
              <TripView layout="sheet" onClose={() => setSheetOpen(false)} trip={active.trip} version={version} warnings={active.warnings} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      ) : null}
    </TripWorkspaceContext.Provider>
  );
}

/** The conversation itself: messages, what Detour is doing right now, and anything that failed. */
export function MessageList({
  messages,
  view,
  hiddenMessageId,
  pending,
  errorMessage,
  canRespond,
  questionsFor,
  onAnswers,
  narrow,
  initial,
  resize,
  scrollRestorationKey,
}: {
  readonly messages: readonly EveMessage[];
  readonly view: SessionView;
  /** The assistant's empty shell while its first activity line stands in for it. */
  readonly hiddenMessageId?: string;
  readonly pending?: Activity;
  readonly errorMessage?: string;
  readonly canRespond: (interactionId: string) => boolean;
  readonly questionsFor: (callId: string) => readonly Interaction[];
  readonly onAnswers: (answers: readonly AgentAnswer[]) => void | Promise<void>;
  /** Keep the column narrow when the conversation has the whole page to itself. */
  readonly narrow?: boolean;
  readonly initial?: false;
  readonly resize?: "smooth" | "instant";
  readonly scrollRestorationKey?: string;
}) {
  return (
    <Conversation className="min-h-0 flex-1" initial={initial} resize={resize} scrollRestorationKey={scrollRestorationKey}>
      <ConversationTopFade />
      <ConversationContent className={cn("mx-auto w-full gap-6 px-4 pt-4 pb-6 sm:px-5", narrow && "max-w-2xl")}>
        {messages.map((message) =>
          message.id === hiddenMessageId ? null : (
            <AgentMessage
              canRespond={canRespond}
              key={message.id}
              message={message}
              onAnswers={onAnswers}
              questionsFor={questionsFor}
              view={view}
            />
          ),
        )}
        {pending ? <PendingActivity activity={pending} /> : null}
        {errorMessage ? <ErrorMessage message={errorMessage} /> : null}
      </ConversationContent>
      <ConversationScrollButton className="bottom-4" />
    </Conversation>
  );
}

function ErrorMessage({ message }: { readonly message: string }) {
  return (
    <Message className="max-w-full" from="assistant">
      <MessageContent>
        <div className="flex w-full max-w-xl items-start gap-2.5 rounded-lg bg-stop-soft px-3 py-2.5 text-sm" role="alert">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-stop" />
          <div>
            <p className="font-medium">That didn’t go through</p>
            <p className="mt-0.5">{message}</p>
            <p className="mt-0.5 text-muted-foreground">Send your message again to retry.</p>
          </div>
        </div>
      </MessageContent>
    </Message>
  );
}

function PendingActivity({ activity }: { readonly activity: Activity }) {
  return (
    <Message aria-live="polite" from="assistant">
      <MessageContent>
        <Trace>
          <TraceLine status="running">
            <TraceIcon>
              <TraceWaypoint status="running" />
            </TraceIcon>
            <TraceTitle>{activityLabel(activity)}</TraceTitle>
          </TraceLine>
        </Trace>
      </MessageContent>
    </Message>
  );
}

function activityLabel(activity: Activity): string {
  switch (activity.kind) {
    case "calling":
      return activity.names.join(", ");
    case "waiting-on-tasks":
      return `Waiting on ${activity.tasks.map((task) => task.name).join(", ")}`;
    case "compacting":
      return "Folding the map (tidying a long conversation)";
    default:
      return "Looking at the map";
  }
}
