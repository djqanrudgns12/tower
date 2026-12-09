/**
 * 결정론적 32비트 LCG 의사난수 생성기 및 비반복 라운드로빈 선택기.
 * 오디오 변주·지터·노이즈 생성에서 Math.random()을 일절 쓰지 않는다(PRD §13.3).
 */
export class AudioPrng {
  private seed: number;

  constructor(initialSeed = 0x9e3779b9) {
    this.seed = initialSeed >>> 0;
  }

  /** 0 .. 2^32 - 1 범위의 부호 없는 32비트 정수를 반환한다. */
  nextUint32(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed;
  }

  /** [0, 1) 범위의 균등 실수를 반환한다. */
  nextFloat(): number {
    return this.nextUint32() / 0x1_0000_0000;
  }
}

/**
 * 직전 재생 인덱스를 회피하는 결정론적 라운드로빈 선택기.
 * 동일 SFX 키가 연속으로 같은 변주 인덱스를 반환하지 않는다(연속 동일 확률 0%).
 */
export class DeterministicVariationPicker {
  private readonly lastIndex = new Map<string, number>();

  constructor(private readonly prng: AudioPrng) {}

  next(key: string, count: number): number {
    if (count <= 1) return 0;
    const prev = this.lastIndex.get(key);
    if (count === 2) {
      const idx = prev === 0 ? 1 : 0;
      this.lastIndex.set(key, idx);
      return idx;
    }
    const span = prev === undefined ? count : count - 1;
    const raw = this.prng.nextUint32() % span;
    const idx = prev !== undefined && raw >= prev ? raw + 1 : raw;
    this.lastIndex.set(key, idx);
    return idx;
  }

  reset(): void {
    this.lastIndex.clear();
  }
}
