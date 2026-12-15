/**
 * 권한 판정 단위 테스트 (route-access.ts, has-role.ts)
 *
 * 실행: node --experimental-strip-types --test tests/route-access.test.ts
 * 새 라이브러리 없이 Node 내장 node:test 를 사용한다.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { UserRole } from "../src/types/database";

type RouteAccessModule = typeof import("../src/lib/auth/route-access");
type HasRoleModule = typeof import("../src/lib/auth/has-role");

const {
  ADMIN_ROUTE_ROLES,
  COACH_MAKER_ROUTE_ROLES,
  COACH_ROUTE_ROLES,
  SUPER_ADMIN_ROUTE_ROLES,
  getAllowedRolesForPath,
  getMiddlewareAuthRequirement,
  isPublicRoute,
} = (await import("../src/lib/auth/route-access.ts" as string)) as RouteAccessModule;

const { hasRole } = (await import("../src/lib/auth/has-role.ts" as string)) as HasRoleModule;

const ALL_ROLES: UserRole[] = [
  "super_admin",
  "country_admin",
  "organization_admin",
  "church_admin",
  "coach_maker",
  "coach",
  "coachee",
];

describe("isPublicRoute", () => {
  test("로그인 전 화면과 초대 수락 API는 공개", () => {
    for (const pathname of [
      "/login",
      "/signup",
      "/unauthorized",
      "/password-reset",
      "/password-reset/confirm",
      "/api/invitations/accept",
    ]) {
      assert.equal(isPublicRoute(pathname), true, pathname);
    }
  });

  test("공개 경로와 비슷하지만 다른 경로는 공개가 아님", () => {
    for (const pathname of [
      "/",
      "/dashboard",
      "/login/extra",
      "/signup/",
      "/password-reset/other",
      "/api/invitations",
      "/api/invitations/revoke",
      "/api/invitations/accept/extra",
      "/api/me",
      "/api/admin/users",
    ]) {
      assert.equal(isPublicRoute(pathname), false, pathname);
    }
  });
});

describe("getAllowedRolesForPath", () => {
  const expectations: Array<[string, UserRole[]]> = [
    ["/super-admin", SUPER_ADMIN_ROUTE_ROLES],
    ["/super-admin/settings", SUPER_ADMIN_ROUTE_ROLES],
    ["/admin", ADMIN_ROUTE_ROLES],
    ["/admin/users", ADMIN_ROUTE_ROLES],
    ["/coach", COACH_ROUTE_ROLES],
    ["/coach/weekly-logs", COACH_ROUTE_ROLES],
    ["/coach-maker", COACH_MAKER_ROUTE_ROLES],
    ["/coach-maker/moksilgi-progress", COACH_MAKER_ROUTE_ROLES],
    ["/api/admin/users", ADMIN_ROUTE_ROLES],
    ["/api/admin/invitations/123/revoke", ADMIN_ROUTE_ROLES],
    ["/api/coach-maker/action-notes", COACH_MAKER_ROUTE_ROLES],
  ];

  for (const [pathname, expectedRoles] of expectations) {
    test(`${pathname} 는 정해진 역할 목록으로 막음`, () => {
      assert.deepEqual(getAllowedRolesForPath(pathname), expectedRoles);
    });
  }

  test("역할 확인 대상이 아닌 경로는 null", () => {
    for (const pathname of [
      "/",
      "/login",
      "/dashboard",
      "/my-coaching",
      "/my-coaching/goals",
      "/profile",
      "/coachee",
      "/administrator",
      "/admins",
      "/super-administrator",
      "/coaches",
      "/coach-makers",
      "/api/me",
      "/api/adminx",
      "/api/admin",
      "/api/coach-makerx/notes",
      "/api/my-coaching/records/daily",
      "/api/invitations/accept",
    ]) {
      assert.equal(getAllowedRolesForPath(pathname), null, pathname);
    }
  });

  test("역할 목록 내용: 하위 역할이 상위 경로에 섞이지 않음", () => {
    assert.deepEqual(SUPER_ADMIN_ROUTE_ROLES, ["super_admin"]);
    assert.deepEqual(
      [...ADMIN_ROUTE_ROLES].sort(),
      ["church_admin", "country_admin", "organization_admin", "super_admin"],
    );
    assert.deepEqual(
      [...COACH_MAKER_ROUTE_ROLES].sort(),
      ["church_admin", "coach_maker", "country_admin", "organization_admin", "super_admin"],
    );
    assert.deepEqual(
      [...COACH_ROUTE_ROLES].sort(),
      ["church_admin", "coach", "coach_maker", "country_admin", "organization_admin", "super_admin"],
    );

    for (const roles of [
      SUPER_ADMIN_ROUTE_ROLES,
      ADMIN_ROUTE_ROLES,
      COACH_MAKER_ROUTE_ROLES,
      COACH_ROUTE_ROLES,
    ]) {
      assert.equal(roles.includes("coachee"), false);
      assert.equal(roles.includes("super_admin"), true);
    }
  });
});

describe("getMiddlewareAuthRequirement", () => {
  test("공개 경로와 보호 대상이 아닌 화면은 인증 불필요(null)", () => {
    for (const pathname of [
      "/login",
      "/signup",
      "/password-reset/confirm",
      "/api/invitations/accept",
      "/",
      "/about",
      "/invitations/accept",
    ]) {
      assert.equal(getMiddlewareAuthRequirement(pathname), null, pathname);
    }
  });

  test("번역 API는 세션만 확인(auth_only)", () => {
    assert.equal(getMiddlewareAuthRequirement("/api/i18n/ko/common"), "auth_only");
  });

  test("일반 보호 화면과 일반 API는 profile 확인", () => {
    for (const pathname of [
      "/dashboard",
      "/dashboard/weekly",
      "/my-coaching",
      "/my-coaching/records",
      "/profile",
      "/coachee",
      "/api/me",
      "/api/profile/locale",
      "/api/my-coaching/records/daily",
      "/api/invitations",
      "/api/some-new-route",
    ]) {
      assert.equal(getMiddlewareAuthRequirement(pathname), "profile", pathname);
    }
  });

  test("역할 확인 경로는 role_gate", () => {
    for (const pathname of [
      "/super-admin",
      "/admin",
      "/admin/users",
      "/coach",
      "/coach-maker/moksilgi-progress",
      "/api/admin/users",
      "/api/coach-maker/action-notes",
    ]) {
      assert.equal(getMiddlewareAuthRequirement(pathname), "role_gate", pathname);
    }
  });

  test("역할 목록이 있는 경로는 항상 role_gate (getAllowedRolesForPath 와 일치)", () => {
    for (const pathname of [
      "/super-admin/x",
      "/admin/x",
      "/coach/x",
      "/coach-maker/x",
      "/api/admin/x",
      "/api/coach-maker/x",
    ]) {
      assert.notEqual(getAllowedRolesForPath(pathname), null, pathname);
      assert.equal(getMiddlewareAuthRequirement(pathname), "role_gate", pathname);
    }
  });

  test("모든 /api/ 경로는 공개 허용 목록이 아니면 최소 세션 확인", () => {
    for (const pathname of [
      "/api/me",
      "/api/admin/users",
      "/api/i18n/en/common",
      "/api/unknown",
      "/api/invitations/revoke",
    ]) {
      assert.notEqual(getMiddlewareAuthRequirement(pathname), null, pathname);
    }
  });
});

describe("hasRole", () => {
  test("허용 역할과 하나라도 겹치면 true", () => {
    assert.equal(hasRole(["coach"], COACH_ROUTE_ROLES), true);
    assert.equal(hasRole(["coachee", "church_admin"], ADMIN_ROUTE_ROLES), true);
    assert.equal(hasRole(["super_admin"], SUPER_ADMIN_ROUTE_ROLES), true);
  });

  test("겹치는 역할이 없으면 false", () => {
    assert.equal(hasRole(["coachee"], COACH_ROUTE_ROLES), false);
    assert.equal(hasRole(["coach", "coach_maker"], ADMIN_ROUTE_ROLES), false);
    assert.equal(hasRole(["country_admin"], SUPER_ADMIN_ROUTE_ROLES), false);
  });

  test("빈 목록은 항상 false", () => {
    assert.equal(hasRole([], ALL_ROLES), false);
    assert.equal(hasRole(ALL_ROLES, []), false);
    assert.equal(hasRole([], []), false);
  });

  test("super_admin 경로는 super_admin 외 모든 역할을 거부", () => {
    for (const role of ALL_ROLES) {
      assert.equal(hasRole([role], SUPER_ADMIN_ROUTE_ROLES), role === "super_admin", role);
    }
  });

  test("관리자 API 경로는 관리자 4개 역할만 허용", () => {
    const allowed = getAllowedRolesForPath("/api/admin/users") ?? [];

    for (const role of ALL_ROLES) {
      const expected =
        role === "super_admin" ||
        role === "country_admin" ||
        role === "organization_admin" ||
        role === "church_admin";
      assert.equal(hasRole([role], allowed), expected, role);
    }
  });
});
