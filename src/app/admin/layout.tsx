import type { ReactNode } from "react";
import { ShellLayout } from "@/components/layout/ShellLayout";
import { getAdminNavSections } from "@/components/layout/adminNav";
import { CoachShellActions } from "@/components/layout/CoachShellActions";
import { getVerifiedRolesFromHeaders } from "@/lib/auth/get-user-roles";
import { requireAdminProfile } from "@/lib/auth/require-admin-profile";
import type { UserRole } from "@/types/database";

// 사이드바 메뉴 표시용 역할 조회. 접근 권한 판정은 각 페이지가 그대로 담당한다.
async function getNavRoles(): Promise<UserRole[]> {
  const headerRoles = await getVerifiedRolesFromHeaders();
  if (headerRoles !== undefined) {
    return headerRoles;
  }

  const admin = await requireAdminProfile();
  return admin.ok ? admin.roles : [];
}

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const roles = await getNavRoles();

  return (
    <ShellLayout
      homeHref="/admin"
      navSections={getAdminNavSections(roles)}
      topbarActions={<CoachShellActions />}
    >
      {children}
    </ShellLayout>
  );
}
