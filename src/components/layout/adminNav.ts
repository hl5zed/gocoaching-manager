import type { UserRole } from "@/types/database";
import type { SidebarNavSection } from "./SidebarNav";

/** 관리자 콘솔 사이드바를 보는 role (admin 콘솔 접근 권한과 동일 기준) */
export const ADMIN_NAV_ROLES: UserRole[] = [
  "super_admin",
  "country_admin",
  "organization_admin",
  "church_admin",
];

export const ADMIN_NAV: SidebarNavSection[] = [
  {
    title: "관리",
    items: [
      { href: "/admin", label: "개요", icon: "dashboard", exact: true },
      { href: "/admin/users", label: "회원·역할", icon: "users" },
      { href: "/admin/invitations", label: "초대 관리", icon: "report" },
      { href: "/admin/signup-requests", label: "가입 신청 승인", icon: "users" },
      { href: "/admin/coaching-genealogy", label: "코칭 관계", icon: "users" },
      { href: "/coach-maker", label: "코치메이커 현황", icon: "report" },
    ],
  },
  {
    title: "계정",
    items: [{ href: "/profile", label: "내 프로필", icon: "settings" }],
  },
];

/**
 * 최고관리자에게만 보이는 소속·설정 메뉴.
 * 메뉴 표시용일 뿐이며, 각 설정 페이지는 자체적으로 requireSuperAdmin 검사를 한다.
 */
export const ADMIN_SETTINGS_NAV_SECTION: SidebarNavSection = {
  title: "소속·설정",
  items: [
    { href: "/admin/settings/affiliations", label: "소속 선택값 관리", icon: "users" },
    { href: "/admin/settings/organizations", label: "기관/교회 관리", icon: "users" },
    { href: "/admin/settings/countries", label: "국가 관리", icon: "globe" },
    { href: "/admin/settings/generations", label: "세대 관리", icon: "users" },
    { href: "/admin/settings", label: "시스템 설정", icon: "settings", exact: true },
  ],
};

/** 역할에 맞는 관리자 사이드바 구성. 최고관리자면 「관리」 다음에 소속·설정 구역을 넣는다. */
export function getAdminNavSections(roles: readonly UserRole[]): SidebarNavSection[] {
  if (!roles.includes("super_admin")) {
    return ADMIN_NAV;
  }

  const [managementSection, ...restSections] = ADMIN_NAV;
  return [managementSection, ADMIN_SETTINGS_NAV_SECTION, ...restSections];
}
