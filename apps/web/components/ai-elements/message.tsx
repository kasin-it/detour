"use client";

import { Button } from "@/components/ui/button";
import { ButtonGroup, ButtonGroupText } from "@/components/ui/button-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { cjk } from "@streamdown/cjk";
import { code } from "@streamdown/code";
import { math } from "@streamdown/math";
import { mermaid } from "@streamdown/mermaid";
import type { UIMessage } from "ai";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { ComponentProps, HTMLAttributes, ReactElement } from "react";
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Streamdown } from "streamdown";

export type MessageProps = HTMLAttributes<HTMLDivElement> & {
  from: UIMessage["role"];
};

export const Message = ({ className, from, ...props }: MessageProps) => (
  <div
    className={cn(
      "group flex w-full flex-col gap-2",
      from === "user" ? "is-user ml-auto max-w-[85%] justify-end" : "is-assistant max-w-full",
      className,
    )}
    {...props}
  />
);

export type MessageContentProps = HTMLAttributes<HTMLDivElement>;

export const MessageContent = ({ children, className, ...props }: MessageContentProps) => (
  <div
    className={cn(
      "flex w-fit min-w-0 max-w-full flex-col gap-3 wrap-break-word text-sm",
      // What the traveller said: an asphalt plate, set to the right. In the dark theme the plate is
      // a quiet one, because an inverted (near-white) block would be the brightest thing on screen.
      "group-[.is-user]:ml-auto group-[.is-user]:max-w-[min(34rem,100%)] group-[.is-user]:overflow-hidden group-[.is-user]:rounded-lg group-[.is-user]:bg-primary group-[.is-user]:px-3.5 group-[.is-user]:py-2 group-[.is-user]:text-primary-foreground dark:group-[.is-user]:bg-secondary dark:group-[.is-user]:text-secondary-foreground",
      // Links in the reply are motorway blue, which would not read on the plate.
      "group-[.is-user]:[&_[data-streamdown=link]]:text-current group-[.is-user]:[&_[data-streamdown=link]]:decoration-current",
      "group-[.is-assistant]:w-full group-[.is-assistant]:text-foreground",
      "group-data-[optimistic=true]:opacity-70",
      className,
    )}
    {...props}
  >
    {children}
  </div>
);

export type MessageActionsProps = ComponentProps<"div">;

export const MessageActions = ({ className, children, ...props }: MessageActionsProps) => (
  <div className={cn("flex items-center gap-1", className)} {...props}>
    {children}
  </div>
);

export type MessageActionProps = ComponentProps<typeof Button> & {
  tooltip?: string;
  label?: string;
};

export const MessageAction = ({
  tooltip,
  children,
  label,
  variant = "ghost",
  size = "icon-sm",
  ...props
}: MessageActionProps) => {
  const button = (
    <Button size={size} type="button" variant={variant} {...props}>
      {children}
      <span className="sr-only">{label || tooltip}</span>
    </Button>
  );

  if (tooltip) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
          <TooltipContent>
            <p>{tooltip}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return button;
};

interface MessageBranchContextType {
  currentBranch: number;
  totalBranches: number;
  goToPrevious: () => void;
  goToNext: () => void;
  branches: ReactElement[];
  setBranches: (branches: ReactElement[]) => void;
}

const MessageBranchContext = createContext<MessageBranchContextType | null>(null);

const useMessageBranch = () => {
  const context = useContext(MessageBranchContext);

  if (!context) {
    throw new Error("MessageBranch components must be used within MessageBranch");
  }

  return context;
};

export type MessageBranchProps = HTMLAttributes<HTMLDivElement> & {
  defaultBranch?: number;
  onBranchChange?: (branchIndex: number) => void;
};

export const MessageBranch = ({
  defaultBranch = 0,
  onBranchChange,
  className,
  ...props
}: MessageBranchProps) => {
  const [currentBranch, setCurrentBranch] = useState(defaultBranch);
  const [branches, setBranches] = useState<ReactElement[]>([]);

  const handleBranchChange = useCallback(
    (newBranch: number) => {
      setCurrentBranch(newBranch);
      onBranchChange?.(newBranch);
    },
    [onBranchChange],
  );

  const goToPrevious = useCallback(() => {
    const newBranch = currentBranch > 0 ? currentBranch - 1 : branches.length - 1;
    handleBranchChange(newBranch);
  }, [currentBranch, branches.length, handleBranchChange]);

  const goToNext = useCallback(() => {
    const newBranch = currentBranch < branches.length - 1 ? currentBranch + 1 : 0;
    handleBranchChange(newBranch);
  }, [currentBranch, branches.length, handleBranchChange]);

  const contextValue = useMemo<MessageBranchContextType>(
    () => ({
      branches,
      currentBranch,
      goToNext,
      goToPrevious,
      setBranches,
      totalBranches: branches.length,
    }),
    [branches, currentBranch, goToNext, goToPrevious],
  );

  return (
    <MessageBranchContext.Provider value={contextValue}>
      <div className={cn("grid w-full gap-2 [&>div]:pb-0", className)} {...props} />
    </MessageBranchContext.Provider>
  );
};

export type MessageBranchContentProps = HTMLAttributes<HTMLDivElement>;

export const MessageBranchContent = ({ children, ...props }: MessageBranchContentProps) => {
  const { currentBranch, setBranches, branches } = useMessageBranch();
  const childrenArray = useMemo(
    () => (Array.isArray(children) ? children : [children]),
    [children],
  );

  // Use useEffect to update branches when they change
  useEffect(() => {
    if (branches.length !== childrenArray.length) {
      setBranches(childrenArray);
    }
  }, [childrenArray, branches, setBranches]);

  return childrenArray.map((branch, index) => (
    <div
      className={cn(
        "grid gap-2 overflow-hidden [&>div]:pb-0",
        index === currentBranch ? "block" : "hidden",
      )}
      key={branch.key}
      {...props}
    >
      {branch}
    </div>
  ));
};

export type MessageBranchSelectorProps = ComponentProps<typeof ButtonGroup>;

export const MessageBranchSelector = ({ className, ...props }: MessageBranchSelectorProps) => {
  const { totalBranches } = useMessageBranch();

  // Don't render if there's only one branch
  if (totalBranches <= 1) {
    return null;
  }

  return (
    <ButtonGroup
      className={cn(
        "[&>*:not(:first-child)]:rounded-l-md [&>*:not(:last-child)]:rounded-r-md",
        className,
      )}
      orientation="horizontal"
      {...props}
    />
  );
};

export type MessageBranchPreviousProps = ComponentProps<typeof Button>;

export const MessageBranchPrevious = ({ children, ...props }: MessageBranchPreviousProps) => {
  const { goToPrevious, totalBranches } = useMessageBranch();

  return (
    <Button
      aria-label="Previous branch"
      disabled={totalBranches <= 1}
      onClick={goToPrevious}
      size="icon-sm"
      type="button"
      variant="ghost"
      {...props}
    >
      {children ?? <ChevronLeftIcon size={14} />}
    </Button>
  );
};

export type MessageBranchNextProps = ComponentProps<typeof Button>;

export const MessageBranchNext = ({ children, ...props }: MessageBranchNextProps) => {
  const { goToNext, totalBranches } = useMessageBranch();

  return (
    <Button
      aria-label="Next branch"
      disabled={totalBranches <= 1}
      onClick={goToNext}
      size="icon-sm"
      type="button"
      variant="ghost"
      {...props}
    >
      {children ?? <ChevronRightIcon size={14} />}
    </Button>
  );
};

export type MessageBranchPageProps = HTMLAttributes<HTMLSpanElement>;

export const MessageBranchPage = ({ className, ...props }: MessageBranchPageProps) => {
  const { currentBranch, totalBranches } = useMessageBranch();

  return (
    <ButtonGroupText
      className={cn("border-none bg-transparent text-muted-foreground shadow-none", className)}
      {...props}
    >
      {currentBranch + 1} of {totalBranches}
    </ButtonGroupText>
  );
};

export type MessageResponseProps = ComponentProps<typeof Streamdown>;

const streamdownPlugins = { cjk, code, math, mermaid };

// A table in a travel chat is read, not exported: no copy, download or fullscreen bar above it.
const streamdownControls = { table: false };

/**
 * How the reply's markdown is set: Sofia Sans on the page at a 68-character measure, headings in
 * the condensed display face, links in motorway blue. Streamdown marks what it renders with
 * `data-streamdown`, and these rules restyle those elements from the wrapper.
 */
const prose = [
  "size-full max-w-[68ch] space-y-3 text-sm leading-[1.6] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
  // Links
  "[&_[data-streamdown=link]]:rounded-sm [&_[data-streamdown=link]]:font-medium [&_[data-streamdown=link]]:text-motorway [&_[data-streamdown=link]]:underline [&_[data-streamdown=link]]:decoration-motorway/40 [&_[data-streamdown=link]]:underline-offset-[3px] [&_[data-streamdown=link]]:outline-none hover:[&_[data-streamdown=link]]:decoration-current focus-visible:[&_[data-streamdown=link]]:ring-2 focus-visible:[&_[data-streamdown=link]]:ring-ring",
  // Headings: condensed and close to their text, never page-title size inside a reply.
  "[&_[data-streamdown^=heading-]]:mt-5 [&_[data-streamdown^=heading-]]:mb-1 [&_[data-streamdown^=heading-]]:text-balance [&_[data-streamdown^=heading-]]:leading-tight",
  "[&_[data-streamdown=heading-1]]:font-display [&_[data-streamdown=heading-1]]:font-bold [&_[data-streamdown=heading-1]]:text-2xl",
  "[&_[data-streamdown=heading-2]]:font-display [&_[data-streamdown=heading-2]]:font-bold [&_[data-streamdown=heading-2]]:text-xl",
  "[&_[data-streamdown=heading-3]]:font-display [&_[data-streamdown=heading-3]]:font-bold [&_[data-streamdown=heading-3]]:text-lg",
  "[&_[data-streamdown=heading-4]]:text-sm [&_[data-streamdown=heading-5]]:text-sm [&_[data-streamdown=heading-6]]:text-sm",
  // Lists: hanging markers, so wrapped lines align with the text and not the bullet.
  "[&_[data-streamdown=ordered-list]]:list-outside [&_[data-streamdown=ordered-list]]:ps-5 [&_[data-streamdown=unordered-list]]:list-outside [&_[data-streamdown=unordered-list]]:ps-5",
  "[&_[data-streamdown=list-item]]:py-0.5 [&_[data-streamdown=list-item]]:ps-1 [&_[data-streamdown=list-item]]:marker:text-muted-foreground [&_[data-streamdown=ordered-list]>li]:marker:tabular-nums",
  // Tables: one sheet with hairlines, figures that line up.
  "[&_[data-streamdown=table-wrapper]]:my-3 [&_[data-streamdown=table-wrapper]]:border-0 [&_[data-streamdown=table-wrapper]]:p-0 [&_[data-streamdown=table-wrapper]>div]:rounded-lg [&_[data-streamdown=table-wrapper]>div]:bg-card",
  "[&_[data-streamdown=table]]:tabular-nums [&_[data-streamdown=table-header]]:bg-transparent [&_[data-streamdown=table-header-cell]]:px-3 [&_[data-streamdown=table-header-cell]]:font-medium [&_[data-streamdown=table-header-cell]]:text-muted-foreground [&_[data-streamdown=table-header-cell]]:text-xs [&_[data-streamdown=table-cell]]:px-3 [&_[data-streamdown=table-cell]]:align-top",
  // The rest
  "[&_[data-streamdown=inline-code]]:rounded-[5px] [&_[data-streamdown=inline-code]]:text-[0.85em]",
  "[&_[data-streamdown=blockquote]]:my-3 [&_[data-streamdown=blockquote]]:border-border [&_[data-streamdown=blockquote]]:border-s-2 [&_[data-streamdown=blockquote]]:not-italic",
  "[&_[data-streamdown=horizontal-rule]]:my-5",
].join(" ");

export const MessageResponse = memo(
  ({ className, ...props }: MessageResponseProps) => (
    <Streamdown
      className={cn(prose, className)}
      controls={streamdownControls}
      plugins={streamdownPlugins}
      {...props}
    />
  ),
  (prevProps, nextProps) =>
    prevProps.children === nextProps.children && nextProps.isAnimating === prevProps.isAnimating,
);

MessageResponse.displayName = "MessageResponse";

export type MessageToolbarProps = ComponentProps<"div">;

export const MessageToolbar = ({ className, children, ...props }: MessageToolbarProps) => (
  <div className={cn("mt-4 flex w-full items-center justify-between gap-4", className)} {...props}>
    {children}
  </div>
);
