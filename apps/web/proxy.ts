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
 * It only works on a dev server bound to loopback (`npm run dev:web:local`). A plain
 * `next dev` listens on every interface, and there anyone on the same network would be acting
 * as you, so the shortcut stays off. Never active in a build or a deployment.
 */
function asTheDeveloper(request: NextRequest): NextResponse | undefined {
  const token = process.env.VERCEL_OIDC_TOKEN;
  if (process.env.NODE_ENV !== "development" || process.env.DETOUR_DEV_AS_ME !== "1" || !token) return undefined;
  if (!request.nextUrl.pathname.startsWith("/eve/") || request.headers.has("authorization")) return undefined;
  // The server must have been started on a loopback address. Next keeps that address in this
  // variable: plain `next dev` listens on every interface and reports "localhost", and only
  // `-H 127.0.0.1` gives an address the network cannot reach. (`request.nextUrl.hostname` is
  // "localhost" either way, and the client can set Host and X-Forwarded-For to anything, so
  // none of those says who is calling.) If Next stops setting the variable, the shortcut is off.
  if (!/^https?:\/\/(127\.0\.0\.1|\[::1\])(:\d+)?$/.test(process.env.__NEXT_PRIVATE_ORIGIN ?? "")) return undefined;
  // The browser must also have asked for a loopback name, which keeps out a page that points
  // its own domain at 127.0.0.1.
  const asked = (request.headers.get("host") ?? "").replace(/:\d+$/, "");
  if (asked !== "localhost" && asked !== "127.0.0.1" && asked !== "[::1]") return undefined;
  const headers = new Headers(request.headers);
  headers.set("authorization", `Bearer ${token}`);
  return NextResponse.next({ request: { headers } });
}
