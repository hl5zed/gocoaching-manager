import Link from "next/link";
import { Icon, type IconName } from "@/components/ui";

type QuickLink = {
  href: string;
  label: string;
  description: string;
  icon: IconName;
};

// 사이드바(adminNav.ts)와 같은 권한 기준: 소속·설정은 최고 관리자에게만 노출
const COMMON_LINKS: QuickLink[] = [
  {
    href: "/admin/invitations/new",
    label: "초대 보내기",
    description: "새 회원에게 역할과 소속을 지정해 초대합니다.",
    icon: "report",
  },
  {
    href: "/admin/coaching-relationships/new",
    label: "코칭 관계 등록",
    description: "코치와 코칭 대상자를 연결합니다.",
    icon: "users",
  },
  {
    href: "/admin/coaching-genealogy",
    label: "코칭 관계 보기",
    description: "코칭 계보와 배정 현황을 확인합니다.",
    icon: "users",
  },
  {
    href: "/coach-maker",
    label: "코치메이커 현황",
    description: "팀별 목실기·활동 진행 상황을 확인합니다.",
    icon: "report",
  },
];

const SUPER_ADMIN_LINKS: QuickLink[] = [
  {
    href: "/admin/settings/affiliations",
    label: "소속 선택값 관리",
    description: "회원 소속에 쓰는 선택값을 관리합니다.",
    icon: "users",
  },
  {
    href: "/admin/settings/organizations",
    label: "기관/교회 관리",
    description: "기관과 교회 정보를 관리합니다.",
    icon: "globe",
  },
];

export function AdminQuickLinks({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const links = isSuperAdmin
    ? [...COMMON_LINKS, ...SUPER_ADMIN_LINKS]
    : COMMON_LINKS;

  return (
    <section
      aria-labelledby="admin-quick-links-title"
      className="rounded-card border border-line-base bg-surface-card p-5"
    >
      <h2
        className="text-lg font-semibold text-ink-strong"
        id="admin-quick-links-title"
      >
        바로가기
      </h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        자주 쓰는 관리 작업으로 바로 이동합니다.
      </p>

      <ul className="mt-4 grid gap-2">
        {links.map((link) => (
          <li key={link.href}>
            <Link
              className="flex items-start gap-3 rounded-control border border-line-base bg-surface-app p-3 transition-colors hover:border-ink-faint"
              href={link.href}
            >
              <Icon
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted"
                name={link.icon}
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink-strong">
                  {link.label}
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-ink-muted">
                  {link.description}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
