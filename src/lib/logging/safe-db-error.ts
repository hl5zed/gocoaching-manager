/**
 * DB(PostgREST) 오류를 서버 로그에 남길 때 쓰는 안전한 형태.
 *
 * PostgreSQL 오류의 details 에는 "Failing row contains (...)" 나
 * "Key (email)=(...)" 처럼 실제 행 값(개인 기록·이메일 등)이 들어갈 수 있으므로
 * code, message, hint 만 남기고 details 는 버린다.
 */
export type SafeDbErrorLog = {
  code: string | null;
  message: string | null;
  hint: string | null;
};

function readStringField(source: object, key: "code" | "message" | "hint") {
  const value: unknown = Reflect.get(source, key);
  return typeof value === "string" ? value : null;
}

export function toSafeDbErrorLog(error: unknown): SafeDbErrorLog | null {
  if (!error || typeof error !== "object") {
    return null;
  }

  return {
    code: readStringField(error, "code"),
    message: readStringField(error, "message"),
    hint: readStringField(error, "hint"),
  };
}
