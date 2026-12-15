import { NextRequest, NextResponse } from "next/server";
import { beginOAuth, oauthAppUrl, parseOAuthProvider, safeReturnTo } from "@/lib/oauth";
import { assertRateLimit, RateLimitError } from "@/lib/rate-limit";
import { clientAddressFromHeaders } from "@/lib/request-security";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
) {
  const provider = parseOAuthProvider((await params).provider);
  if (!provider) return NextResponse.redirect(oauthAppUrl("/login?oauthError=provider"));

  // An old Next.js link can send both a router fetch and a document request
  // for one click. Only the navigation should replace the pending OAuth cookie.
  if (
    request.method === "HEAD"
    || request.headers.get("rsc") === "1"
    || request.headers.get("next-router-prefetch") === "1"
    || /\bprefetch\b/i.test(request.headers.get("sec-purpose") ?? request.headers.get("purpose") ?? "")
  ) {
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
  const mode = request.nextUrl.searchParams.get("mode") === "link" ? "link" : "login";
  const returnTo = safeReturnTo(request.nextUrl.searchParams.get("returnTo"), mode === "link" ? "/settings" : "/");
  try {
    const clientAddress = clientAddressFromHeaders(request.headers);
    await assertRateLimit(`oauth-start:${clientAddress}`, 20, 10 * 60_000);
    const authorizationUrl = await beginOAuth(provider, { mode, returnTo });
    return NextResponse.redirect(authorizationUrl);
  } catch (error) {
    const limited = error instanceof RateLimitError;
    if (!limited) console.error("OAuth start failed", provider, error);
    const destination = oauthAppUrl(mode === "link" ? "/settings" : "/login");
    if (mode === "link") {
      destination.searchParams.set("oauth", limited ? "rate-limited" : "failed");
    } else {
      destination.searchParams.set("oauthError", limited ? "rate-limited" : "unavailable");
      if (returnTo !== "/") destination.searchParams.set("returnTo", returnTo);
    }
    return NextResponse.redirect(destination);
  }
}
