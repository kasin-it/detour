import type { Metadata } from "next";
import { PreviewConversation } from "./preview-conversation";

export const metadata: Metadata = { title: "Detour: UI preview" };

/**
 * Every chat surface rendered from saved tool outputs, so the UI can be checked without a model.
 * `?trip=loop|same|oneway|flydrive|long|day` picks the plan on the map (`long` is a fortnight with
 * long names and no photos, `day` a single day), `?state=landing|planning|first|asks|error` shows
 * the front door, a plan being built, a conversation with one finished plan, the things Detour
 * asks (a question, a sign-in, approvals), or a failed turn.
 */
export default async function PreviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  return <PreviewConversation state={one("state")} trip={one("trip")} />;
}
