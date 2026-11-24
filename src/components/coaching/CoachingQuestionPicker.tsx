"use client";

import { useState } from "react";
import {
  COACHING_QUESTION_TOPICS,
  type CoachingQuestionTopicKey,
} from "@/lib/coaching/question-library";

type InsertTarget = {
  /** 질문을 넣을 textarea의 id */
  textareaId: string;
  label: string;
};

/**
 * 코칭 질문 라이브러리에서 질문을 골라 폼의 textarea에 추가한다.
 * 폼 자체(서버 액션, 필드 이름)는 바꾸지 않고, 지정한 textarea 값 끝에 줄을 바꿔 덧붙인다.
 */
export function CoachingQuestionPicker({ targets }: { targets: InsertTarget[] }) {
  const [open, setOpen] = useState(false);
  const [topicKey, setTopicKey] = useState<CoachingQuestionTopicKey>(
    COACHING_QUESTION_TOPICS[0].key,
  );
  const [lastInserted, setLastInserted] = useState<string | null>(null);
  const topic =
    COACHING_QUESTION_TOPICS.find((item) => item.key === topicKey) ??
    COACHING_QUESTION_TOPICS[0];

  function insertQuestion(question: string, target: InsertTarget) {
    const element = document.getElementById(target.textareaId);

    if (!(element instanceof HTMLTextAreaElement)) {
      return;
    }

    const current = element.value.trimEnd();
    const nextValue = current.length > 0 ? `${current}\n\n${question}` : question;
    const maxLength = element.maxLength > 0 ? element.maxLength : Number.POSITIVE_INFINITY;

    if (nextValue.length > maxLength) {
      setLastInserted("글자 수 제한을 넘어 질문을 넣지 못했습니다.");
      return;
    }

    element.value = nextValue;
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.focus();
    element.setSelectionRange(nextValue.length, nextValue.length);
    setLastInserted(`「${target.label}」에 질문을 넣었습니다.`);
  }

  return (
    <section className="rounded-card border border-line-base bg-surface-sunken p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-ink-strong">코칭 질문 라이브러리</h3>
          <p className="mt-0.5 text-xs text-ink-muted">
            주제별 질문을 골라 피드백에 넣을 수 있습니다. 넣은 뒤 자유롭게 고쳐 쓰세요.
          </p>
        </div>
        <button
          aria-expanded={open}
          className="rounded-md border border-line-base bg-surface-card px-3 py-1.5 text-sm font-medium text-ink-base hover:bg-surface-app"
          onClick={() => setOpen((value) => !value)}
          type="button"
        >
          {open ? "질문 닫기" : "질문 고르기"}
        </button>
      </div>

      {open ? (
        <div className="mt-4">
          <div aria-label="질문 주제" className="flex flex-wrap gap-2" role="tablist">
            {COACHING_QUESTION_TOPICS.map((item) => {
              const selected = item.key === topic.key;

              return (
                <button
                  aria-selected={selected}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${
                    selected
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-line-base bg-surface-card text-ink-base hover:bg-surface-app"
                  }`}
                  key={item.key}
                  onClick={() => setTopicKey(item.key)}
                  role="tab"
                  type="button"
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <p className="mt-3 text-xs text-ink-muted">{topic.description}</p>

          <ul className="mt-3 space-y-2">
            {topic.questions.map((question) => (
              <li
                className="flex flex-col gap-2 rounded-control border border-line-base bg-surface-card p-3 sm:flex-row sm:items-center sm:justify-between"
                key={question}
              >
                <span className="text-sm text-ink-strong">{question}</span>
                <span className="flex shrink-0 flex-wrap gap-1.5">
                  {targets.map((target) => (
                    <button
                      className="rounded-md border border-brand-200 bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100"
                      key={target.textareaId}
                      onClick={() => insertQuestion(question, target)}
                      type="button"
                    >
                      {target.label}에 넣기
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>

          {lastInserted ? (
            <p aria-live="polite" className="mt-3 text-xs text-ink-muted">
              {lastInserted}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
