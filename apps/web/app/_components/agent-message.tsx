"use client";

import type { CallState, SessionView } from "eve/events";
import { callState, call, part } from "eve/events";
import type {
  Interaction,
  EveInteractionPart,
  EveMessage,
  EveMessagePart,
  EveToolPart,
} from "eve/react";
import { signInEnding } from "eve/events";
import { Fragment, useState, type FormEvent, type ReactNode } from "react";
import { ArrowUpRightIcon, CheckIcon, FileIcon, ImageIcon, RouteIcon, XIcon } from "lucide-react";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { BashToolContent, ToolInput, ToolOutput } from "@/components/ai-elements/tool";
import { Button } from "@/components/ui/button";
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "@/components/ui/questionnaire";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
  TraceWaypoint,
} from "@/components/ui/trace";
import { cn } from "@/lib/utils";
import { approvalSummary, DetourToolCard, RICH_TOOLS, TicketFacts } from "@/components/detour/cards";
import { TripTicketPending } from "@/components/detour/trip-view";

export type AgentAnswer = {
  readonly optionId?: string;
  readonly interactionId: string;
  readonly text?: string;
};

/** How a message answers what the agent asks. */
interface Asks {
  readonly canRespond: (interactionId: string) => boolean;
  readonly onAnswers: (answers: readonly AgentAnswer[]) => void | Promise<void>;
  /** Every question a call asked; its part holds only the latest. */
  readonly questionsFor: (callId: string) => readonly Interaction[];
}

type EveFilePart = Extract<EveMessagePart, { type: "file" }>;
type Step = Extract<EveMessagePart, { type: "reasoning" | "tool" }>;

export function AgentMessage({
  message,
  view,
  ...asks
}: Asks & { readonly message: EveMessage; readonly view: SessionView }) {
  return (
    <Message
      data-optimistic={message.metadata?.optimistic ? "true" : undefined}
      from={message.role}
    >
      <MessageContent>
        {blocksOf(message.parts, asks).map((block, index) =>
          Array.isArray(block) ? (
            <Steps asks={asks} key={partKey(block[0]!, index)} steps={block} view={view} />
          ) : (
            <AgentMessagePart asks={asks} key={partKey(block, index)} part={block} />
          ),
        )}
      </MessageContent>
    </Message>
  );
}

/**
 * A message's parts, with each run of steps (reasoning and calls) gathered into one list. A call
 * that asks a question shows as that question instead, and the model waiting on or cancelling
 * its own tasks isn't activity to show.
 */
function blocksOf(parts: readonly EveMessagePart[], asks: Asks): (EveMessagePart | Step[])[] {
  const blocks: (EveMessagePart | Step[])[] = [];
  for (const part of parts) {
    if (part.type === "tool" && part.kind === "control") continue;
    const isStep =
      part.type === "reasoning" ||
      (part.type === "tool" && asks.questionsFor(part.callId).length === 0);
    const last = blocks.at(-1);
    if (!isStep) blocks.push(part);
    else if (Array.isArray(last)) last.push(part as Step);
    else blocks.push([part as Step]);
  }
  return blocks;
}

function AgentMessagePart({ asks, part }: { readonly asks: Asks; readonly part: EveMessagePart }) {
  switch (part.type) {
    case "text":
      return (
        <MessageResponse caret="block" isAnimating={part.state === "streaming"}>
          {part.text}
        </MessageResponse>
      );
    case "file":
      return <AttachmentPart part={part} />;
    case "interaction":
      return <InteractionPrompt asks={asks} part={part} />;
    case "tool":
      return (
        <div className="space-y-4">
          {asks.questionsFor(part.callId).map((question) => {
            // The call's part shows an answer this client sent at once; the view, once eve has it.
            const { answer, ...request } =
              part.interaction?.interactionId === question.interactionId
                ? part.interaction
                : question;
            return (
              <QuestionRequest
                answer={answer}
                canRespond={asks.canRespond(request.interactionId)}
                interaction={request}
                key={request.interactionId}
                onAnswers={asks.onAnswers}
              />
            );
          })}
        </div>
      );
    default:
      return null;
  }
}

/**
 * A run of steps. Several fold into one line that opens while they work; an approval waits
 * below them, so it stays in view when the list is closed.
 */
function Steps({
  asks,
  steps,
  view,
}: {
  readonly asks: Asks;
  readonly steps: readonly Step[];
  readonly view: SessionView;
}) {
  const [open, setOpen] = useState<boolean>();
  const states = steps.map((step) => stepState(step, view));
  const working = states.some((state) => state === "working");
  const waiting = states.some((state) => state === "waiting");
  const failed = states.filter((state) => state === "failed").length;
  const toolLines = (call: EveToolPart): ReactNode => {
    const nested = steps.filter(
      (step): step is EveToolPart => step.type === "tool" && parentCallIdOf(step) === call.callId,
    );
    return (
      <Fragment key={call.callId}>
        <ToolLine part={call} state={toolCallState(view, call)} />
        {nested.length > 0 ? (
          // Calls made inside this one: their own strip, set in. The join to the next line carries on past it.
          <div className="ml-6 before:top-[5px]!">
            <Trace>{nested.map(toolLines)}</Trace>
          </div>
        ) : null}
      </Fragment>
    );
  };
  const lines = (
    <Trace>
      {steps.map((step, index) =>
        step.type === "reasoning" ? (
          <ReasoningLine key={partKey(step, index)} part={step} />
        ) : isNested(step, steps) ? null : (
          toolLines(step)
        ),
      )}
    </Trace>
  );
  const approvals = steps.flatMap((step) =>
    step.type === "tool" &&
    step.interaction?.request.kind === "approval" &&
    step.interaction.status !== "settled"
      ? [{ interaction: step.interaction, step }]
      : [],
  );

  return (
    <>
      {steps.length === 1 ? (
        lines
      ) : (
        // A run that is working, waiting or has a failed step shows its lines; a clean one folds away.
        <TraceCollapsible onOpenChange={setOpen} open={open ?? (working || waiting || failed > 0)}>
          <TraceCollapsibleTrigger>
            <TraceLine status={working ? "running" : failed > 0 ? "error" : undefined}>
              <TraceIcon>
                <RouteIcon />
              </TraceIcon>
              <TraceTitle className="font-medium">{runTitle(steps, view, { failed, waiting, working })}</TraceTitle>
              <TraceDescription>
                {failed > 0 ? `${failed} of ${steps.length} steps failed` : `${steps.length} steps`}
              </TraceDescription>
            </TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent className="pl-0">{lines}</TraceCollapsibleContent>
        </TraceCollapsible>
      )}
      {approvals.map(({ interaction, step }) => (
        <InteractionActions
          answer={interaction.answer}
          asks={asks}
          interaction={interaction}
          key={interaction.interactionId}
          step={step}
        />
      ))}
      {steps.map((step) => {
        if (step.type !== "tool" || !RICH_TOOLS.has(step.name)) return null;
        const state = toolCallState(view, step);
        if (state === "completed") {
          return <DetourToolCard key={`card:${step.callId}`} name={step.name} output={step.output} />;
        }
        // A route takes a while to build: hold its place in the conversation while it is drawn.
        if (step.name === "build_trip" && (state === undefined || state === "running" || state === "requested")) {
          const title = (step.input as { title?: unknown } | undefined)?.title;
          return <TripTicketPending key={`card:${step.callId}`} title={typeof title === "string" ? title : undefined} />;
        }
        return null;
      })}
    </>
  );
}

/**
 * Whether a call shows under another call of its run: the one it was made inside, such as a
 * `workflow()` program call.
 */
function isNested(step: Step, steps: readonly Step[]): boolean {
  if (step.type !== "tool") return false;
  const parent = parentCallIdOf(step);
  return steps.some((other) => other.type === "tool" && other.callId === parent);
}

/** The call a call was made inside. Earlier eve releases report none. */
function parentCallIdOf(part: EveToolPart): string | undefined {
  const parent = "parentCallId" in part ? part.parentCallId : undefined;
  return typeof parent === "string" ? parent : undefined;
}

function toolCallState(view: SessionView, part: EveToolPart): CallState | undefined {
  return callState(view, part.callId) ?? (part.state === "streaming" ? undefined : part.state);
}

function stepState(step: Step, view: SessionView): "working" | "waiting" | "failed" | "done" {
  if (step.type === "reasoning") return step.state === "streaming" ? "working" : "done";
  const state = toolCallState(view, step);
  if (state === "approval" || state === "blocked") return "waiting";
  const status = state === undefined ? "running" : CALL_LINES[state].status;
  return status === "error" ? "failed" : status === undefined ? "done" : "working";
}

/** How a finished, waiting or working run of steps reads on its one line. */
function runTitle(
  steps: readonly Step[],
  view: SessionView,
  { failed, waiting, working }: { failed: number; waiting: boolean; working: boolean },
): string {
  if (working) return "Working";
  if (waiting) return "Waiting for you";
  const took = duration(steps, view) ?? "";
  if (failed > 0) return `Finished${took}`;
  const planned = steps.some((step) => step.type === "tool" && step.name === "build_trip");
  return `${planned ? "Planned" : "Done"}${took}`;
}

/** " in 12s": from the first step's start to the last one's end, when facts report times. */
function duration(steps: readonly Step[], view: SessionView): string | undefined {
  const times = steps.flatMap((step) => {
    const observed = step.type === "tool" ? call(view, step.callId) : part(view, step.id ?? "");
    if (observed?.startedAt === undefined) return [];
    return [Date.parse(observed.startedAt), Date.parse(observed.endedAt ?? observed.startedAt)];
  });
  if (times.length === 0) return undefined;
  const seconds = Math.round((Math.max(...times) - Math.min(...times)) / 1000);
  if (seconds < 1) return undefined;
  return seconds < 60 ? ` in ${seconds}s` : ` in ${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** How a call's line reads in each state: its status, and a word on why. */
const CALL_LINES: Record<
  CallState,
  { readonly status?: "running" | "error" | "pending"; readonly note?: string }
> = {
  approval: { note: "Needs your OK", status: "pending" },
  blocked: { note: "Waiting for you", status: "running" },
  cancelled: { note: "Stopped" },
  completed: {},
  failed: { note: "Failed", status: "error" },
  rejected: { note: "Denied" },
  requested: { status: "pending" },
  running: { status: "running" },
};

function ToolLine({
  part,
  state,
}: {
  readonly part: EveToolPart;
  readonly state: CallState | undefined;
}) {
  // A call the model is still writing has no row yet.
  const { note, status } = state === undefined ? { status: "running" as const } : CALL_LINES[state];
  // An answer waits on its approval until every approval asked with it is decided.
  const answered =
    state === "approval" && part.interaction?.answer !== undefined ? "Answer sent" : undefined;
  const line = (
    <TraceLine status={status}>
      <TraceIcon>
        <TraceWaypoint status={status} />
      </TraceIcon>
      <TraceTitle>{part.label}</TraceTitle>
      {(answered ?? note) ? <TraceDescription>{answered ?? note}</TraceDescription> : null}
    </TraceLine>
  );
  if (part.input === undefined && part.output === undefined && part.error === undefined)
    return line;

  // Why a call failed is worth reading without opening it: it usually says what to try next.
  const failure =
    state === "failed" && part.name !== "bash" && part.error?.message ? (
      <p className="mt-0.5 pl-6 text-destructive text-xs">{part.error.message}</p>
    ) : null;
  if (failure && part.input === undefined && part.output === undefined) {
    return (
      <div>
        <div>{line}</div>
        {failure}
      </div>
    );
  }

  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      {failure}
      <TraceCollapsibleContent className="space-y-2 text-foreground">
        {part.name === "bash" ? (
          <BashToolContent
            errorText={part.error?.message}
            input={part.input}
            output={part.output}
          />
        ) : (
          <>
            {part.input === undefined ? null : <ToolInput input={part.input} />}
            <ToolOutput errorText={failure ? undefined : part.error?.message} output={part.output} />
          </>
        )}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function ReasoningLine({ part }: { readonly part: Extract<Step, { type: "reasoning" }> }) {
  const [open, setOpen] = useState<boolean>();
  const running = part.state === "streaming";
  const line = (
    <TraceLine status={running ? "running" : undefined}>
      <TraceIcon>
        <TraceWaypoint status={running ? "running" : undefined} />
      </TraceIcon>
      <TraceTitle>{running ? "Thinking" : "Thought it through"}</TraceTitle>
    </TraceLine>
  );
  if (part.text.length === 0) return line;

  return (
    <TraceCollapsible onOpenChange={setOpen} open={open ?? running}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="whitespace-pre-wrap">{part.text}</TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function QuestionRequest({
  canRespond,
  interaction,
  answer,
  onAnswers,
}: {
  readonly canRespond: boolean;
  readonly interaction: Interaction;
  readonly answer?: AgentAnswer;
  readonly onAnswers: (responses: readonly AgentAnswer[]) => void | Promise<void>;
}) {
  const options = interaction.request.options ?? [];
  const acceptsFreeform = interaction.request.allowFreeform === true || options.length === 0;
  const disabled = !canRespond || answer !== undefined;

  const submitResponse = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get(interaction.interactionId);
    if (typeof value !== "string") {
      return;
    }

    const option = options.find(({ id }) => id === value);
    void onAnswers([
      option === undefined
        ? { interactionId: interaction.interactionId, text: value.trim() }
        : { optionId: option.id, interactionId: interaction.interactionId },
    ]);
  };

  return (
    <Questionnaire
      className="rounded-lg border bg-card p-4 text-card-foreground"
      // Validation reads disabled answers as missing, so locking a submitted form in place would
      // flag it invalid. Remounting restores the answer from the response instead.
      key={disabled ? "locked" : "open"}
      onSubmit={submitResponse}
      shortcuts="numbers"
    >
      <QuestionnaireItem name={interaction.interactionId} required>
        <QuestionnaireTitle>{interaction.request.prompt}</QuestionnaireTitle>
        <QuestionnaireChoices>
          {options.map((option) => (
            <QuestionnaireChoice
              className={cn(answer?.optionId === option.id && "data-disabled:opacity-100")}
              defaultChecked={answer?.optionId === option.id}
              disabled={disabled}
              key={option.id}
              value={option.id}
            >
              {option.label}
              {option.description ? (
                <QuestionnaireChoiceDescription>
                  {option.description}
                </QuestionnaireChoiceDescription>
              ) : null}
            </QuestionnaireChoice>
          ))}
          {acceptsFreeform ? (
            <QuestionnaireInput
              aria-label="Answer"
              className={cn(answer?.text !== undefined && "disabled:opacity-100")}
              defaultValue={answer?.text}
              disabled={disabled}
              placeholder={options.length > 0 ? "Or type your own answer" : "Type your answer"}
            />
          ) : null}
        </QuestionnaireChoices>
        <QuestionnaireError />
      </QuestionnaireItem>
      {disabled ? null : (
        <QuestionnaireActions>
          <QuestionnaireSubmit size="sm">Send answer</QuestionnaireSubmit>
        </QuestionnaireActions>
      )}
    </Questionnaire>
  );
}

function AttachmentPart({ part }: { readonly part: EveFilePart }) {
  const label = part.filename ?? "Attachment";
  const detail = [fileKind(part.mediaType, part.filename), formatBytes(part.size)].filter(Boolean).join(", ");
  const isImage = part.mediaType.startsWith("image/") && part.url !== undefined;
  const Icon = isImage ? ImageIcon : FileIcon;
  const body = (
    <span className="flex w-72 max-w-full items-center gap-3 rounded-lg border bg-card p-2.5 text-card-foreground text-sm">
      {isImage ? (
        <img alt={label} className="size-11 shrink-0 rounded-[5px] object-cover" src={part.url} />
      ) : (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[5px] bg-muted text-muted-foreground">
          <Icon className="size-4" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{label}</span>
        {detail ? <span className="block truncate text-muted-foreground text-xs">{detail}</span> : null}
      </span>
      {part.url ? <ArrowUpRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /> : null}
    </span>
  );

  return part.url ? (
    <a
      aria-label={`${label}, opens in a new tab`}
      className="block max-w-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      href={part.url}
      rel="noreferrer"
      target="_blank"
    >
      {body}
    </a>
  ) : (
    body
  );
}

/** An interaction no call carries: a sign-in, the budget prompt, or a question of its own. */
function InteractionPrompt({
  asks,
  part,
}: {
  readonly asks: Asks;
  readonly part: EveInteractionPart;
}) {
  const { request } = part;
  if (request.signIn !== undefined) return <SignInPrompt part={part} />;
  if (request.kind === "question") {
    return (
      <QuestionRequest
        answer={part.answer}
        canRespond={asks.canRespond(part.interactionId)}
        interaction={part}
        onAnswers={asks.onAnswers}
      />
    );
  }
  return <InteractionActions answer={part.answer} asks={asks} interaction={part} />;
}

/** A service that wants the traveller to sign in before the agent can use it (a wallet, say). */
function SignInPrompt({ part }: { readonly part: EveInteractionPart }) {
  const signIn = part.request.signIn;
  const name = signIn?.displayName ?? signIn?.name ?? "the service";
  const isCompleted = part.status === "settled";
  const isAuthorized = part.outcome === "accepted";
  const instructions = signIn?.instructions;
  const description = isCompleted ? part.reason : part.request.prompt;
  const shouldShowInstructions =
    !isCompleted && instructions !== undefined && instructions !== description;
  const activeSignIn = isCompleted ? undefined : signIn;

  if (isCompleted) {
    return (
      <p className="flex items-center gap-1.5 text-sm">
        {isAuthorized ? (
          <CheckIcon aria-hidden="true" className="size-4 text-scenic" />
        ) : (
          <XIcon aria-hidden="true" className="size-4 text-muted-foreground" />
        )}
        <span className={isAuthorized ? undefined : "text-muted-foreground"}>
          {isAuthorized ? `${name} connected` : `${name} sign-in ${signInEnding(part.outcome ?? "withdrawn")}`}
        </span>
      </p>
    );
  }

  return (
    <div className="min-w-0 max-w-xl overflow-hidden rounded-lg border bg-card text-card-foreground [overflow-wrap:anywhere]">
      <div className="space-y-1 px-4 pt-3 pb-3.5">
        <p className="font-display font-bold text-xl leading-tight">Sign in to {name}</p>
        {description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
        {shouldShowInstructions ? <p className="text-muted-foreground text-sm">{instructions}</p> : null}
      </div>
      {activeSignIn?.userCode || activeSignIn?.url ? (
        <>
          <div className="ticket-perforation" />
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
            {activeSignIn.userCode ? (
              <p className="text-muted-foreground text-xs">
                Code
                <span className="block select-all font-display font-bold text-foreground text-xl tracking-wider">
                  {activeSignIn.userCode}
                </span>
              </p>
            ) : (
              <span className="text-muted-foreground text-xs">Opens in a new tab</span>
            )}
            {activeSignIn.url ? (
              <Button asChild variant="sign">
                <a href={activeSignIn.url} rel="noreferrer" target="_blank">
                  Sign in to {name}
                  <ArrowUpRightIcon aria-hidden="true" />
                </a>
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

/** "PDF", "JPEG image": what a file is, in words rather than a media type. */
function fileKind(mediaType: string, filename: string | undefined): string | undefined {
  const [family, subtype = ""] = mediaType.split("/");
  const extension = filename?.includes(".") ? filename.split(".").pop() : undefined;
  const format = (subtype.includes(".") || subtype.includes("-") || subtype === "octet-stream" ? extension : subtype.replace(/\+.*$/, "")) ?? extension;
  if (!format) return family === "image" ? "Image" : undefined;
  const name = format.length <= 4 ? format.toUpperCase() : format;
  return family === "image" ? `${name} image` : family === "audio" ? `${name} audio` : family === "video" ? `${name} video` : name;
}

function formatBytes(size: number | undefined): string | undefined {
  if (size === undefined) {
    return undefined;
  }
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${Math.round(size / 1024)} KB`;
  }
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Something that waits for a yes or no, set as a ticket: what is being approved on the body,
 * the amount and the buttons on the stub. With the call it belongs to, the body shows the
 * facts (which hotel, which nights, what it costs) rather than one sentence.
 */
function InteractionActions({
  answer,
  asks,
  interaction,
  step,
}: {
  readonly answer?: AgentAnswer;
  readonly asks: Asks;
  readonly interaction: Interaction;
  readonly step?: EveToolPart;
}) {
  const options = interaction.request.options ?? [];
  const selectedOption = options.find((option) => option.id === answer?.optionId);
  const summary = step ? approvalSummary(step) : undefined;
  const title = summary?.title ?? interaction.request.prompt;

  if (answer) {
    const denied = selectedOption?.style === "danger" || /den(y|ied)|no\b|cancel/i.test(selectedOption?.label ?? "");
    const said = selectedOption?.label ?? answer.text ?? answer.optionId ?? "answered";
    return (
      <p className="flex items-center gap-1.5 text-sm">
        {denied ? (
          <XIcon aria-hidden="true" className="size-4 text-muted-foreground" />
        ) : (
          <CheckIcon aria-hidden="true" className="size-4 text-scenic" />
        )}
        <span className="text-muted-foreground">
          {title.replace(/\?$/, "")}: <span className="font-medium text-foreground">{pastTense(said)}</span>
        </span>
      </p>
    );
  }

  const canRespond = asks.canRespond(interaction.interactionId);
  return (
    <div className="max-w-xl overflow-hidden rounded-lg border bg-card text-card-foreground [overflow-wrap:anywhere]">
      <div className="px-4 pt-3 pb-3.5">
        <p className="font-display font-bold text-xl leading-tight">{title}</p>
        {summary && summary.rows.length > 0 ? <TicketFacts className="mt-2" rows={summary.rows} /> : null}
        {summary?.note ? (
          <p className={cn("mt-2 text-xs", summary.charges ? "font-medium text-stop" : "text-muted-foreground")}>
            {summary.note}
          </p>
        ) : null}
      </div>
      <div className="ticket-perforation" />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 px-4 py-3">
        {summary?.amount ? (
          <p className="font-display font-bold text-3xl tabular-nums leading-none">{summary.amount}</p>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap gap-2">
          {options.map((option, index) => {
            const danger = option.style === "danger";
            const primary = !danger && index === options.findIndex((o) => o.style !== "danger");
            return (
              <Button
                className="h-auto min-h-9 max-w-full whitespace-normal py-1.5"
                disabled={!canRespond}
                key={option.id}
                onClick={() => {
                  void asks.onAnswers([{ optionId: option.id, interactionId: interaction.interactionId }]);
                }}
                type="button"
                variant={primary ? "sign" : "outline"}
              >
                {primary ? (summary?.approveLabel ?? option.label) : option.label}
              </Button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** "Approve" → "approved", "Deny" → "denied"; anything else is quoted as said. */
function pastTense(label: string): string {
  const word = label.trim().toLowerCase();
  if (word === "approve") return "approved";
  if (word === "deny") return "denied";
  if (word === "allow") return "allowed";
  return label;
}

function partKey(part: EveMessagePart, index: number): string {
  switch (part.type) {
    case "interaction":
      return `interaction:${part.interactionId}`;
    case "tool":
      return part.callId;
    case "reasoning":
    case "text":
      return `${part.type}:${part.id ?? index}`;
    default:
      return `${part.type}:${index}`;
  }
}
