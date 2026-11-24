/**
 * 코칭 질문 라이브러리(1차): 코드 안의 고정 데이터.
 * 코치가 피드백을 쓸 때 주제별 질문을 골라 넣는 데 사용한다.
 * DB에 저장하지 않으며, 추후 관리자 편집이 필요해지면 테이블로 옮긴다.
 */

export type CoachingQuestionTopicKey =
  | "goal_discovery"
  | "self_awareness"
  | "action_check"
  | "obstacles"
  | "relationships"
  | "leadership"
  | "spiritual_growth";

export type CoachingQuestionTopic = {
  key: CoachingQuestionTopicKey;
  label: string;
  description: string;
  questions: readonly string[];
};

export const COACHING_QUESTION_TOPICS: readonly CoachingQuestionTopic[] = [
  {
    key: "goal_discovery",
    label: "목표 발견",
    description: "무엇을 원하는지 분명하게 합니다.",
    questions: [
      "이 목표를 이루었을 때 가장 달라져 있을 모습은 무엇인가요?",
      "이 목표가 지금 당신에게 중요한 이유는 무엇인가요?",
      "90일 뒤에 돌아보며 '잘했다'고 말하려면 무엇이 이루어져 있어야 할까요?",
      "여러 목표 중 지금 가장 먼저 집중하고 싶은 하나는 무엇인가요?",
      "이 목표가 이루어졌는지 무엇을 보고 알 수 있을까요?",
    ],
  },
  {
    key: "self_awareness",
    label: "자기 이해",
    description: "자신의 강점과 패턴을 돌아봅니다.",
    questions: [
      "이번 주에 가장 당신다웠던 순간은 언제였나요?",
      "잘 될 때와 잘 안 될 때, 어떤 차이가 있었나요?",
      "이번 기록을 쓰면서 새롭게 알게 된 자신의 모습이 있나요?",
      "지금 마음에 가장 크게 자리 잡고 있는 감정은 무엇인가요?",
      "당신의 강점을 이번 목표에 어떻게 활용할 수 있을까요?",
    ],
  },
  {
    key: "action_check",
    label: "실천 점검",
    description: "약속한 실천을 함께 돌아봅니다.",
    questions: [
      "이번 주 실천 중 가장 의미 있었던 한 가지는 무엇인가요?",
      "계획대로 된 부분과 그렇지 않은 부분은 무엇인가요?",
      "다음 주에 꼭 지키고 싶은 작은 실천 하나는 무엇인가요?",
      "그 실천을 언제, 어디서 하면 가장 잘 지킬 수 있을까요?",
      "실천을 잘 했는지 스스로 어떻게 확인할 수 있을까요?",
    ],
  },
  {
    key: "obstacles",
    label: "어려움과 장애물",
    description: "막히는 지점을 함께 살펴봅니다.",
    questions: [
      "실천을 가장 어렵게 만든 것은 무엇이었나요?",
      "그 어려움을 줄이기 위해 바꿀 수 있는 한 가지는 무엇일까요?",
      "비슷한 어려움을 이겨냈던 경험이 있다면 그때는 무엇이 도움이 되었나요?",
      "이 문제를 도와줄 수 있는 사람이나 자원이 있을까요?",
      "목표를 조금 작게 나눈다면 어떤 모습이 될까요?",
    ],
  },
  {
    key: "relationships",
    label: "관계",
    description: "가족·공동체·동역자와의 관계를 돌아봅니다.",
    questions: [
      "이번 주에 고마웠던 사람은 누구였고, 그 이유는 무엇인가요?",
      "지금 더 마음을 써야 할 관계가 있다면 누구인가요?",
      "그 관계를 위해 이번 주에 할 수 있는 작은 행동은 무엇일까요?",
      "주변 사람들은 당신의 변화를 어떻게 느끼고 있을까요?",
    ],
  },
  {
    key: "leadership",
    label: "리더십",
    description: "섬기고 이끄는 자리에서의 성장을 다룹니다.",
    questions: [
      "지금 이끌고 있는 사람들에게 가장 필요한 것은 무엇일까요?",
      "당신이 위임하거나 내려놓아야 할 일은 무엇인가요?",
      "이번 주 리더로서 가장 잘한 결정은 무엇이었나요?",
      "다음 세대 리더를 세우기 위해 지금 할 수 있는 일은 무엇일까요?",
      "어떤 리더로 기억되고 싶나요?",
    ],
  },
  {
    key: "spiritual_growth",
    label: "영적 성장",
    description: "말씀·기도·사역의 관점에서 돌아봅니다.",
    questions: [
      "이번 주 말씀을 통해 마음에 남은 한 구절은 무엇인가요?",
      "기도 가운데 새롭게 깨달은 것이 있나요?",
      "지금 하나님께서 당신에게 바라시는 한 걸음은 무엇이라고 생각하나요?",
      "이번 목표가 당신의 소명이나 사역 비전과 어떻게 연결되나요?",
      "영적으로 지칠 때 다시 회복하게 하는 것은 무엇인가요?",
    ],
  },
];
