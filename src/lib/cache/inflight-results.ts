/**
 * 같은 키의 계산이 이미 진행 중이면 새 요청이 그 결과를 기다려 함께 쓰게 한다(singleflight).
 *
 * - lead(key): 이 요청이 계산을 맡는다. 돌려받은 lease.settle(값)을 반드시 한 번 불러야 한다.
 *   계산이 실패하면 settle(null)로 끝내고, 기다리던 요청은 각자 계산한다.
 * - join(key): 진행 중인 계산이 있으면 그 결과(성공 값 또는 null)를 기다리는 Promise,
 *   없으면 null(호출자가 lead로 계산을 맡는다).
 *
 * 서버 프로세스 메모리 안에서만 묶인다. 서버(인스턴스)가 여러 대면 인스턴스마다 한 번씩 계산한다.
 */
export type InflightLease<TValue> = {
  settle(value: TValue | null): void;
};

export class InflightResults<TValue> {
  private readonly pending = new Map<string, Promise<TValue | null>>();

  get size() {
    return this.pending.size;
  }

  join(key: string): Promise<TValue | null> | null {
    return this.pending.get(key) ?? null;
  }

  lead(key: string): InflightLease<TValue> {
    let resolvePromise!: (value: TValue | null) => void;
    const promise = new Promise<TValue | null>((resolve) => {
      resolvePromise = resolve;
    });
    let settled = false;

    this.pending.set(key, promise);

    return {
      settle: (value) => {
        if (settled) return;
        settled = true;
        // 같은 키에 더 새 계산이 등록돼 있으면 그것은 지우지 않는다.
        if (this.pending.get(key) === promise) this.pending.delete(key);
        resolvePromise(value);
      },
    };
  }
}
