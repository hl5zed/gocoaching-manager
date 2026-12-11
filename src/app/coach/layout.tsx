import type { ReactNode } from "react";
import { ShellLayout } from "@/components/layout/ShellLayout";
import type { SidebarNavSection } from "@/components/layout/SidebarNav";
import { ADMIN_NAV_ROLES } from "@/components/layout/adminNav";
import { CoachShellActions } from "@/components/layout/CoachShellActions";
import { getVerifiedRolesFromHeaders } from "@/lib/auth/get-user-roles";

const COACH_NAV: SidebarNavSection[] = [
  {
    title: "코치 작업공간",
    items: [
      { href: "/coach", label: "대시보드", icon: "dashboard", exact: true },
      { href: "/coach/relationships", label: "코칭 관계", icon: "users" },
      { href: "/coach/weekly-logs", label: "기록 현황", icon: "report" },
      { href: "/coach/moksilgi", label: "목실기", icon: "report" },
      { href: "/my-coaching/moksilgi", label: "나의 목실기", icon: "report" },
    ],
  },
  {
    title: "계정",
    items: [
      { href: "/coach/profile", label: "내 프로필", icon: "settings", exact: true },
      { href: "/coach/profile/edit", label: "프로필 수정", icon: "settings" },
    ],
  },
];

/** 관리자 역할을 겸한 코치에게만 보이는 관리자 화면 이동 메뉴 (표시용, 접근 판정은 각 페이지 담당) */
const ADMIN_RETURN_NAV_SECTION: SidebarNavSection = {
  title: "관리자",
  items: [{ href: "/admin", label: "관리자 화면으로", icon: "dashboard", exact: true }],
};

export default async function CoachLayout({ children }: { children: ReactNode }) {
  // /coach는 role-gated 경로라 미들웨어가 set한 헤더에서 role을 읽는다(추가 DB 조회 없음).
  // 헤더가 없으면 기존 코치 전용 메뉴만 보여준다.
  const verifiedRoles = await getVerifiedRolesFromHeaders();
  const isAdmin = (verifiedRoles ?? []).some((role) => ADMIN_NAV_ROLES.includes(role));

  return (
    <ShellLayout
      homeHref="/coach"
      navSections={isAdmin ? [ADMIN_RETURN_NAV_SECTION, ...COACH_NAV] : COACH_NAV}
      topbarActions={<CoachShellActions />}
    >
      {children}
    </ShellLayout>
  );
}
