/**
 * 진행 중 계산 공유(singleflight) 단위 테스트 (src/lib/cache/inflight-results.ts)
 *
 * 실행: node --experimental-strip-types --test tests/inflight-results.test.ts
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

type InflightResultsModule = typeof import("../src/lib/cache/inflight-results");

const { InflightResults } = (await import(
  "../src/lib/cache/inflight-results.ts" as string
)) as InflightResultsModule;

/** 캐시 → 진행 중 계산 → 직접 계산 순서로 값을 얻는 호출부를 흉내 낸다. */
async function getValue(
  flights: InstanceType<typeof InflightResults<number>>,
  cache: Map<string, number>,
  key: string,
  compute: () => Promise<number>,
) {
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  const inflight = flights.join(key);
  if (inflight) {
    const shared = await inflight;
    if (shared !== null) return shared;
    return compute();
  }

  const lease = flights.lead(key);
  try {
    const value = await compute();
    cache.set(key, value);
    lease.settle(value);
    return value;
  } finally {
    lease.settle(null);
  }
}

describe("InflightResults", () => {
  test("동시에 들어온 같은 키 요청은 계산을 한 번만 한다", async () => {
    const flights = new InflightResults<number>();
    const cache = new Map<string, number>();
    let computeCount = 0;
    const compute = async () => {
      computeCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return 42;
    };

    const results = await Promise.all(
      Array.from({ length: 10 }, () => getValue(flights, cache, "k", compute)),
    );

    assert.deepEqual(results, Array(10).fill(42));
    assert.equal(computeCount, 1);
    assert.equal(flights.size, 0);
  });

  test("다른 키는 서로 기다리지 않고 각자 계산한다", async () => {
    const flights = new InflightResults<number>();
    const cache = new Map<string, number>();
    let computeCount = 0;
    const compute = async () => {
      computeCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return computeCount;
    };

    await Promise.all([
      getValue(flights, cache, "a", compute),
      getValue(flights, cache, "b", compute),
    ]);

    assert.equal(computeCount, 2);
  });

  test("계산을 맡은 요청이 실패하면 기다리던 요청이 직접 계산한다", async () => {
    const flights = new InflightResults<number>();
    const cache = new Map<string, number>();
    let calls = 0;
    const compute = async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (calls === 1) throw new Error("db down");
      return 7;
    };

    const [first, second] = await Promise.allSettled([
      getValue(flights, cache, "k", compute),
      getValue(flights, cache, "k", compute),
    ]);

    assert.equal(first.status, "rejected");
    assert.deepEqual(second, { status: "fulfilled", value: 7 });
    assert.equal(flights.size, 0);
  });

  test("settle은 여러 번 불려도 첫 값만 쓰고, 끝나면 키가 비워진다", async () => {
    const flights = new InflightResults<number>();
    const lease = flights.lead("k");
    const waiting = flights.join("k");

    lease.settle(1);
    lease.settle(null);

    assert.equal(await waiting, 1);
    assert.equal(flights.join("k"), null);
  });
});
