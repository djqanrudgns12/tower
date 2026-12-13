import balanceJson from '../../docs/contracts/balance.candidate.v0.4.json';
import { balanceSchema, type Balance } from '../contracts/balance';

let cachedBalance: Balance | undefined;

/** v1 기준 밸런스 계약을 처음 사용할 때 한 번만 파싱해 메모한다. 운영 번들은 빌드·시험 검증된 정적 계약을 바로 반환한다. */
export function getBalance(): Balance {
  return (cachedBalance ??= import.meta.env.PROD
    ? (balanceJson as unknown as Balance)
    : balanceSchema.parse(balanceJson));
}

/** 기존 호출처 호환용 상수(롤다운 트리 셰이킹을 위해 PURE 표기). */
export const BALANCE: Balance = /* @__PURE__ */ getBalance();
