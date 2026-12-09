import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  const routerHost = process.env.VERCEL_URL;
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (process.env.__VERCEL_DEV_RUNNING === "1" && routerHost && forwardedHost !== routerHost) {
    const target = request.nextUrl.clone();
    target.protocol = "http:";
    target.host = routerHost;
    return NextResponse.redirect(target);
  }
  return asTheDeveloper(request) ?? NextResponse.next();
}

/**
 * Local development only, and only with DETOUR_DEV_AS_ME=1: send the developer's own Vercel
 * token with the browser's requests to the agent. Connections that belong to a person (the
 * Agentcard wallet) need a signed-in user, and until the app has real sign-in the local chat
 * is an anonymous `local-dev` caller. With this on, the chat on this machine is you: the
 * Vercel user who ran `eve link`. The token comes from `vercel env pull` and lasts a few hours.
 *
 * Never active in a build or a deployment. Turn it off when the dev server is reachable by
 * anyone else: whoever can open the page would be acting as you.
 */
function asTheDeveloper(request: NextRequest): NextResponse | undefined {
  const token = process.env.VERCEL_OIDC_TOKEN;
  if (process.env.NODE_ENV !== "development" || process.env.DETOUR_DEV_AS_ME !== "1" || !token) return undefined;
  if (!request.nextUrl.pathname.startsWith("/eve/") || request.headers.has("authorization")) return undefined;
  const host = request.nextUrl.hostname;
  if (host !== "localhost" && host !== "127.0.0.1" && host !== "[::1]") return undefined;
  const headers = new Headers(request.headers);
  headers.set("authorization", `Bearer ${token}`);
  return NextResponse.next({ request: { headers } });
}
