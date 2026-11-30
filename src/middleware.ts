import { NextResponse, type NextRequest } from "next/server";

/**
 * Edge middleware:
 *  - per-request CSP nonce (scripts allowed only with the nonce + 'strict-dynamic')
 *  - request id propagation
 *  - fast redirect to sign-in when a protected page is requested without a session cookie
 *    (the session itself is fully validated server-side on every request)
 */
const CUSTOMER_PREFIXES = ["/dashboard", "/wallet", "/transactions", "/notifications", "/profile", "/support", "/onboarding", "/verify"];
const CUSTOMER_COOKIES = ["__Host-ep_session", "ep_session"];
const ADMIN_COOKIES = ["__Host-ep_admin", "ep_admin"];

function isCustomerPath(pathname: string): boolean {
  return CUSTOMER_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) || /^\/cards\/.+/.test(pathname);
}

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");

  if (!isApi) {
    if (isCustomerPath(pathname) && !CUSTOMER_COOKIES.some((c) => req.cookies.has(c))) {
      const url = req.nextUrl.clone();
      url.pathname = "/login";
      url.search = `?next=${encodeURIComponent(pathname + search)}`;
      return NextResponse.redirect(url);
    }
    if (pathname.startsWith("/admin") && pathname !== "/admin/login" && !ADMIN_COOKIES.some((c) => req.cookies.has(c))) {
      const url = req.nextUrl.clone();
      url.pathname = "/admin/login";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  const nonce = btoa(crypto.randomUUID());
  const requestId = req.headers.get("x-request-id") ?? crypto.randomUUID();
  const dev = process.env.NODE_ENV !== "production";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "frame-src 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join("; ");

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("content-security-policy", csp);

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("content-security-policy", csp);
  res.headers.set("x-request-id", requestId);
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|icons/|manifest.webmanifest|robots.txt).*)"],
};
