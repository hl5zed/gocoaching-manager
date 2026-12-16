import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import {
  isAuthRetryableFetchError,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { serializeVerifiedRoles } from "@/lib/auth/get-user-roles";
import { hasRole } from "@/lib/auth/has-role";
import {
  AUTH_EMAIL_HEADER,
  AUTH_USER_ID_HEADER,
  LOCALE_HINT_COOKIE,
  PROFILE_ID_HEADER,
  PROFILE_LOCALE_HEADER,
  PROFILE_LOCALE_KNOWN_HEADER,
  PROFILE_STATUS_HEADER,
  VERIFIED_ROLES_HEADER,
} from "@/lib/auth/identity-headers";
import {
  getAllowedRolesForPath,
  getMiddlewareAuthRequirement,
  isApiRoute,
  isPublicRoute,
} from "@/lib/auth/route-access";
import { isActiveLocale, type ActiveLocale } from "@/lib/i18n/config";
import { toSafeDbErrorLog } from "@/lib/logging/safe-db-error";
import type { Database, ProfileStatus, UserRole } from "@/types/database";

const SUPABASE_HOST = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  : "*.supabase.co";

const CSP_REPORT_ONLY_ENABLED =
  (process.env.CSP_REPORT_ONLY === "1" || process.env.CSP_REPORT_ONLY === "true") &&
  process.env.VERCEL_ENV !== "production";

const LOCALE_HINT_MAX_AGE_SECONDS = 300;

function buildContentSecurityPolicy(options: { reportOnly: boolean }) {
  const directives = [
    "default-src 'self'",
    options.reportOnly
      ? "script-src 'self'"
      : process.env.NODE_ENV === "production"
        ? "script-src 'self' 'unsafe-inline'"
        : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    options.reportOnly
      ? "style-src 'self'"
      : "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://tile.openstreetmap.org",
    "font-src 'self'",
    `connect-src 'self' https://${SUPABASE_HOST} wss://${SUPABASE_HOST}`,
    "frame-ancestors 'none'",
    "form-action 'self'",
    "object-src 'none'",
    "base-uri 'self'",
  ];

  if (options.reportOnly) {
    directives.push("report-uri /api/csp-report");
  }

  return directives.join("; ");
}

const CONTENT_SECURITY_POLICY = buildContentSecurityPolicy({ reportOnly: false });
const CONTENT_SECURITY_POLICY_REPORT_ONLY = buildContentSecurityPolicy({
  reportOnly: true,
});

const securityHeaders = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
} as const;

function applySecurityHeaders(response: NextResponse) {
  for (const [key, value] of Object.entries(securityHeaders)) {
    response.headers.set(key, value);
  }

  if (CSP_REPORT_ONLY_ENABLED) {
    response.headers.set(
      "Content-Security-Policy-Report-Only",
      CONTENT_SECURITY_POLICY_REPORT_ONLY,
    );
  }

  return response;
}

function sanitizeForwardHeaders(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete(AUTH_USER_ID_HEADER);
  headers.delete(AUTH_EMAIL_HEADER);
  headers.delete(PROFILE_ID_HEADER);
  headers.delete(PROFILE_STATUS_HEADER);
  headers.delete(PROFILE_LOCALE_HEADER);
  headers.delete(PROFILE_LOCALE_KNOWN_HEADER);
  headers.delete(VERIFIED_ROLES_HEADER);
  return headers;
}

type ProfileMiddlewareContext = {
  profileId: string;
  status: ProfileStatus | null;
  preferredLocale: ActiveLocale | null;
};

function setLocaleHintCookie(response: NextResponse, preferredLocale: ActiveLocale | null) {
  response.cookies.set(LOCALE_HINT_COOKIE, preferredLocale ?? "none", {
    path: "/",
    sameSite: "lax",
    maxAge: LOCALE_HINT_MAX_AGE_SECONDS,
  });
}

function setProfileContextHeaders(
  requestHeaders: Headers,
  context: ProfileMiddlewareContext,
) {
  requestHeaders.set(PROFILE_ID_HEADER, context.profileId);
  if (context.status) {
    requestHeaders.set(PROFILE_STATUS_HEADER, context.status);
  }
  requestHeaders.set(PROFILE_LOCALE_KNOWN_HEADER, "1");
  if (context.preferredLocale) {
    requestHeaders.set(PROFILE_LOCALE_HEADER, context.preferredLocale);
  }
}

function buildAuthOnlyResponse(
  requestHeaders: Headers,
  baseResponse: NextResponse,
  user: { id: string; email?: string | null },
) {
  requestHeaders.set(AUTH_USER_ID_HEADER, user.id);
  if (user.email) {
    requestHeaders.set(AUTH_EMAIL_HEADER, user.email);
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });

  for (const cookie of baseResponse.cookies.getAll()) {
    response.cookies.set(cookie);
  }

  return applySecurityHeaders(response);
}

function buildProfileAuthorizedResponse(
  requestHeaders: Headers,
  baseResponse: NextResponse,
  user: { id: string; email?: string | null },
  context: ProfileMiddlewareContext,
  verifiedRoles?: UserRole[],
) {
  requestHeaders.set(AUTH_USER_ID_HEADER, user.id);
  if (user.email) {
    requestHeaders.set(AUTH_EMAIL_HEADER, user.email);
  }
  setProfileContextHeaders(requestHeaders, context);

  if (verifiedRoles) {
    requestHeaders.set(VERIFIED_ROLES_HEADER, serializeVerifiedRoles(verifiedRoles));
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });

  for (const cookie of baseResponse.cookies.getAll()) {
    response.cookies.set(cookie);
  }

  setLocaleHintCookie(response, context.preferredLocale);

  return applySecurityHeaders(response);
}

function createLoginRedirect(request: NextRequest) {
  const redirectUrl = new URL("/login", request.url);
  const redirectTo = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  redirectUrl.searchParams.set("redirectTo", redirectTo);
  return applySecurityHeaders(NextResponse.redirect(redirectUrl));
}

function isInvalidRefreshTokenError(error: unknown) {
  if (!error || typeof error !== "object") {
    return false;
  }

  const message =
    "message" in error && typeof error.message === "string"
      ? error.message.toLowerCase()
      : "";

  return (
    message.includes("invalid refresh token") ||
    message.includes("refresh token not found")
  );
}

function clearSupabaseAuthCookies(request: NextRequest, response: NextResponse) {
  for (const cookie of request.cookies.getAll()) {
    if (!cookie.name.startsWith("sb-")) {
      continue;
    }

    request.cookies.delete(cookie.name);
    response.cookies.set(cookie.name, "", {
      maxAge: 0,
      path: "/",
    });
  }

  return response;
}

function createExpiredSessionResponse(request: NextRequest) {
  const response = isApiRoute(request.nextUrl.pathname)
    ? createApiError(401, "SESSION_EXPIRED", "세션이 만료되었습니다. 다시 로그인해 주세요.")
    : createLoginRedirect(request);

  return clearSupabaseAuthCookies(request, response);
}

function createUnauthorizedRedirect(request: NextRequest) {
  return applySecurityHeaders(
    NextResponse.redirect(new URL("/unauthorized", request.url)),
  );
}

function createApiError(status: number, code: string, message: string) {
  return applySecurityHeaders(
    NextResponse.json(
      {
        ok: false,
        error: {
          code,
          message,
        },
      },
      { status },
    ),
  );
}

const SERVICE_UNAVAILABLE_RETRY_AFTER_SECONDS = 5;
const SERVICE_UNAVAILABLE_MESSAGE =
  "일시적으로 서비스를 이용할 수 없습니다. 잠시 후 다시 시도해 주세요.";

type AuthInfraStage = "claims" | "profile";

/**
 * 인증·프로필 조회 인프라 장애 로그. 장애 지표/경보는 이 태그로 집계한다.
 * 사용자 ID·이메일은 남기지 않는다.
 */
function logAuthInfraUnavailable(
  stage: AuthInfraStage,
  pathname: string,
  error: unknown,
) {
  console.error("[proxy] auth_infra_unavailable", {
    stage,
    pathname,
    error: toSafeDbErrorLog(error),
  });
}

/**
 * 인증·프로필 조회가 일시적으로 실패했을 때의 응답(503).
 * 권한 거부(403)·로그인 필요(401)와 구분하고, 쿠키는 지우지 않는다.
 */
function createServiceUnavailableResponse(request: NextRequest) {
  const response = isApiRoute(request.nextUrl.pathname)
    ? NextResponse.json(
        {
          ok: false,
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: SERVICE_UNAVAILABLE_MESSAGE,
          },
        },
        { status: 503 },
      )
    : new NextResponse(buildServiceUnavailableHtml(request), {
        status: 503,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });

  response.headers.set("Retry-After", String(SERVICE_UNAVAILABLE_RETRY_AFTER_SECONDS));
  response.headers.set("Cache-Control", "no-store");

  return applySecurityHeaders(response);
}

function escapeHtmlAttribute(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function buildServiceUnavailableHtml(request: NextRequest) {
  const retryHref = escapeHtmlAttribute(
    `${request.nextUrl.pathname}${request.nextUrl.search}`,
  );

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>잠시 후 다시 시도해 주세요</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;color:#0f172a;font-family:system-ui,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif}
main{max-width:28rem;margin:1.5rem;padding:2rem;background:#fff;border:1px solid #e2e8f0;border-radius:0.75rem;text-align:center}
h1{margin:0 0 0.75rem;font-size:1.25rem}
p{margin:0 0 1.5rem;line-height:1.6;color:#475569}
a{display:inline-block;padding:0.625rem 1.25rem;border-radius:0.5rem;background:#0f172a;color:#fff;text-decoration:none}
</style>
</head>
<body>
<main>
<h1>서비스 연결이 원활하지 않습니다</h1>
<p>${SERVICE_UNAVAILABLE_MESSAGE}<br>로그아웃하거나 다시 로그인하지 않으셔도 됩니다.</p>
<a href="${retryHref}">다시 시도</a>
</main>
</body>
</html>`;
}

function createMiddlewareSupabaseClient(
  request: NextRequest,
  requestHeaders: Headers,
) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Missing Supabase middleware environment variables.");
  }

  let response = NextResponse.next({
    request: { headers: requestHeaders },
  });

  const supabase = createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        response = NextResponse.next({
          request: { headers: requestHeaders },
        });

        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  return {
    supabase,
    getResponse() {
      return response;
    },
  };
}

function getRoleErrorResponse(request: NextRequest) {
  return isApiRoute(request.nextUrl.pathname)
    ? createApiError(403, "FORBIDDEN", "접근 권한이 없습니다.")
    : createUnauthorizedRedirect(request);
}

type ProfileMiddlewareRow = {
  id: string;
  status: ProfileStatus;
  preferred_locale: string | null;
};

type ProfileMiddlewareResult =
  | { ok: true; context: ProfileMiddlewareContext; roles: UserRole[] | null }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "unavailable"; error: unknown };

/** 프로필 조회가 DB 오류로 실패하면 이만큼 기다렸다가 한 번만 다시 시도한다. */
const PROFILE_LOOKUP_RETRY_DELAY_MS = 150;

function toProfileMiddlewareContext(row: ProfileMiddlewareRow): ProfileMiddlewareContext {
  const preferredLocale = isActiveLocale(row.preferred_locale)
    ? row.preferred_locale
    : null;

  return {
    profileId: row.id,
    status: row.status ?? null,
    preferredLocale,
  };
}

/**
 * 프로필 조회. DB 오류(일시 장애)면 짧게 기다렸다가 한 번만 다시 시도한다.
 * 프로필 없음(not_found)은 다시 시도하지 않는다.
 */
async function getProfileForMiddleware(
  supabase: SupabaseClient<Database>,
  authUserId: string,
  includeRoles: boolean,
): Promise<ProfileMiddlewareResult> {
  const firstResult = await queryProfileForMiddleware(
    supabase,
    authUserId,
    includeRoles,
  );

  if (firstResult.ok || firstResult.reason === "not_found") {
    return firstResult;
  }

  await new Promise((resolve) => setTimeout(resolve, PROFILE_LOOKUP_RETRY_DELAY_MS));

  return queryProfileForMiddleware(supabase, authUserId, includeRoles);
}

/**
 * profile 조회. includeRoles 이면 활성 역할을 같은 요청에 함께 불러온다(role_gate 경로의 왕복 1회 절약).
 * 역할 필터는 getRolesByProfileId 와 같다: status=active, is_active, 삭제 안 됨, 만료 안 됨.
 */
async function queryProfileForMiddleware(
  supabase: SupabaseClient<Database>,
  authUserId: string,
  includeRoles: boolean,
): Promise<ProfileMiddlewareResult> {
  if (!includeRoles) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, status, preferred_locale")
      .eq("auth_user_id", authUserId)
      .neq("status", "anonymized")
      .is("deleted_at", null)
      .maybeSingle();

    if (error) {
      return { ok: false, reason: "unavailable", error };
    }

    if (!data) {
      return { ok: false, reason: "not_found" };
    }

    return {
      ok: true,
      context: toProfileMiddlewareContext(data as ProfileMiddlewareRow),
      roles: null,
    };
  }

  const { data, error } = await supabase
    .from("profiles")
    .select("id, status, preferred_locale, user_roles!user_roles_profile_id_fkey(role)")
    .eq("auth_user_id", authUserId)
    .neq("status", "anonymized")
    .is("deleted_at", null)
    .eq("user_roles.status", "active")
    .eq("user_roles.is_active", true)
    .is("user_roles.deleted_at", null)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`, {
      referencedTable: "user_roles",
    })
    .maybeSingle();

  if (error) {
    return { ok: false, reason: "unavailable", error };
  }

  if (!data) {
    return { ok: false, reason: "not_found" };
  }

  const roleRows = (data.user_roles ?? []) as { role: UserRole }[];

  return {
    ok: true,
    context: toProfileMiddlewareContext(data as ProfileMiddlewareRow),
    roles: roleRows.map((roleRow) => roleRow.role),
  };
}

function getDisabledAccountResponse(request: NextRequest) {
  return isApiRoute(request.nextUrl.pathname)
    ? createApiError(
        403,
        "ACCOUNT_DISABLED",
        "비활성화된 계정입니다. 관리자에게 문의하세요.",
      )
    : createUnauthorizedRedirect(request);
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestHeaders = sanitizeForwardHeaders(request);

  if (pathname === "/api/csp-report") {
    return applySecurityHeaders(
      NextResponse.next({ request: { headers: requestHeaders } }),
    );
  }

  if (isPublicRoute(pathname)) {
    return applySecurityHeaders(
      NextResponse.next({ request: { headers: requestHeaders } }),
    );
  }

  const authRequirement = getMiddlewareAuthRequirement(pathname);

  if (!authRequirement) {
    return applySecurityHeaders(
      NextResponse.next({ request: { headers: requestHeaders } }),
    );
  }

  let supabase: SupabaseClient<Database>;
  let getResponse: () => NextResponse;

  try {
    ({ supabase, getResponse } = createMiddlewareSupabaseClient(
      request,
      requestHeaders,
    ));
  } catch {
    return isApiRoute(pathname)
      ? createApiError(401, "UNAUTHORIZED", "로그인이 필요합니다.")
      : createLoginRedirect(request);
  }

  // 비대칭 JWT 서명 키 사용 시 JWKS 로컬 검증으로 네트워크 왕복(~200ms)을 생략한다.
  // HS256(대칭) 키일 경우 getClaims() 내부에서 getUser()로 자동 폴백하므로 동작은 동일하게 안전하다.
  const { data: claimsData, error: claimsError } =
    await supabase.auth.getClaims();

  if (claimsError || !claimsData) {
    if (isInvalidRefreshTokenError(claimsError)) {
      return createExpiredSessionResponse(request);
    }

    if (isAuthRetryableFetchError(claimsError)) {
      logAuthInfraUnavailable("claims", pathname, claimsError);
      return createServiceUnavailableResponse(request);
    }

    return isApiRoute(pathname)
      ? createApiError(401, "UNAUTHORIZED", "로그인이 필요합니다.")
      : createLoginRedirect(request);
  }

  const user = {
    id: claimsData.claims.sub,
    email: claimsData.claims.email ?? null,
  };

  if (authRequirement === "auth_only") {
    return buildAuthOnlyResponse(requestHeaders, getResponse(), user);
  }

  const profileForMiddleware = await getProfileForMiddleware(
    supabase,
    user.id,
    authRequirement === "role_gate",
  );

  if (!profileForMiddleware.ok) {
    if (profileForMiddleware.reason === "unavailable") {
      logAuthInfraUnavailable("profile", pathname, profileForMiddleware.error);
      return createServiceUnavailableResponse(request);
    }

    return getRoleErrorResponse(request);
  }

  const { context, roles: userRoles } = profileForMiddleware;

  if (
    context.status !== null &&
    context.status !== "active" &&
    pathname !== "/dashboard"
  ) {
    return getDisabledAccountResponse(request);
  }

  if (authRequirement === "profile") {
    return buildProfileAuthorizedResponse(
      requestHeaders,
      getResponse(),
      user,
      context,
    );
  }

  const allowedRoles = getAllowedRolesForPath(pathname);

  if (!allowedRoles) {
    return buildProfileAuthorizedResponse(
      requestHeaders,
      getResponse(),
      user,
      context,
    );
  }

  if (!userRoles || !hasRole(userRoles, allowedRoles)) {
    return getRoleErrorResponse(request);
  }

  return buildProfileAuthorizedResponse(
    requestHeaders,
    getResponse(),
    user,
    context,
    userRoles,
  );
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
