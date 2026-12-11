"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type DeleteInvitationButtonProps = {
  invitationId: string;
  email?: string;
};

type DeleteInvitationResponse =
  | {
      ok: true;
      data: {
        invitation_id: string;
        deleted_at: string;
      };
    }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
      };
    };

export function DeleteInvitationButton({
  invitationId,
  email,
}: DeleteInvitationButtonProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    const target = email ? `\n\n대상: ${email}` : "";
    const confirmed = window.confirm(
      `이 초대를 삭제하시겠습니까?${target}\n\n삭제하면 목록에서 사라지고, 이 초대 링크로는 더 이상 가입할 수 없습니다.`,
    );

    if (!confirmed || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/admin/invitations/${encodeURIComponent(invitationId)}/delete`,
        {
          method: "POST",
        },
      );

      const result = (await response.json()) as DeleteInvitationResponse;

      if (!result.ok) {
        setError(result.error.message);
        return;
      }

      router.refresh();
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "지금 초대를 삭제할 수 없습니다.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        aria-label={email ? `${email} 초대 삭제` : "초대 삭제"}
        className="rounded-control border border-line-base px-3 py-1.5 text-sm font-medium text-ink-muted hover:border-rose-300 hover:text-rose-700 disabled:cursor-not-allowed disabled:text-ink-faint"
        disabled={isSubmitting}
        onClick={handleClick}
        type="button"
      >
        {isSubmitting ? "삭제 중..." : "삭제"}
      </button>
      {error && <p className="text-xs text-rose-700">{error}</p>}
    </div>
  );
}
