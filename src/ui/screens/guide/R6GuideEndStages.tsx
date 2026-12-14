import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { DIFFICULTY_IDS, type Balance, type DifficultyId } from '../../../contracts/balance';
import { FAMILIES, RELICS, SPECIES, type R6TowerId, type Species } from '../../../contracts/balanceV2';
import type { R6Runtime } from '../../../domain/r6Balance';
import { biomeForGrade, mapThemeLabel } from '../../../game/r6/mapPhase';
import { DIFFICULTY_COPY } from '../../copy';
import { battleTheme, relicEffectText } from '../../game/r6Display';
import { LineIcon, type LineIconName } from '../../icons/LineIcon';
import { Button, Segmented } from '../../kit';
import { R6_PORTRAIT_ACCENTS, type PortraitRace } from '../home/portraitDeck';
import css from '../GuideScreen.module.css';
import { difficultyReadout } from './difficultyReadout';
import { GUIDE_UI as U } from './guideCopy';
import {
  ensureGuideBiomeResources,
  ensureGuideMonsters,
  renderGuideSpeciesShowcase,
  SPECIES_SHOWCASE_LINEUP,
  type DioramaGrade,
  type GuideAssets,
} from './GuideDioramaEngine';
import { bindGuideCanvasLoop, TowerPortraitChip, type R6StageCommonProps } from './guideStageShared';

// =============================================================================
// 4장: 학년 바이옴 · 난이도 비교 · 단축키 제어판
// =============================================================================
const QUIZ_KEYS = ['1', '2', '3', '4'] as const;
type QuizKey = (typeof QUIZ_KEYS)[number];

interface BattleShortcutSpec {
  readonly id: string;
  readonly keyLabel: string;
  readonly action: string;
  readonly detail: string;
}

const BATTLE_SHORTCUTS: readonly BattleShortcutSpec[] = [
  { id: 'arrow', keyLabel: '방향키', action: '받침 이동', detail: '빈 돌 받침과 타워 사이를 키보드로 빠르게 옮겨 다녀요.' },
  { id: 'enter', keyLabel: '엔터', action: '설치·확인', detail: '고른 받침에 타워를 놓거나 해설 뒤 다음 문제로 넘어가요.' },
  { id: 'undo', keyLabel: '지우기', action: '3초 되돌리기', detail: '타워를 놓은 뒤 3초 안에 누르면 골드를 모두 돌려받아요.' },
  { id: 'mute', keyLabel: 'M키', action: '소리 켜기·끄기', detail: '교실에서 필요할 때 즉시 소리를 켜거나 끌 수 있어요.' },
  { id: 'pause', keyLabel: '정지', action: '일시정지', detail: '전투가 멈추고 문제가 가려져요. 끝내기로 기록을 남겨요.' },
];

const GRADE_OPTIONS: readonly DioramaGrade[] = [3, 4, 5, 6];

export function R6CommandStage({
  balance,
  grade = 3,
  lightTheme = true,
  onGradeChange,
  rowActionRef,
  onActiveRowChange,
}: R6StageCommonProps & { balance: Balance; onGradeChange?: ((g: DioramaGrade) => void) | undefined }) {
  const [difficulty, setDifficulty] = useState<DifficultyId>('Normal');
  const [pressedQuizKey, setPressedQuizKey] = useState<QuizKey>('1');
  const [activeShortcut, setActiveShortcut] = useState<string | null>(null);

  const readout = difficultyReadout(difficulty, balance);
  const diffRule = balance.difficulties[difficulty];
  const enemyHpPct = Math.round(diffRule.enemyHpBP / 100);
  const maxGateHp = balance.difficulties.Easy.gateHp;

  useEffect(() => {
    if (!rowActionRef) return undefined;
    rowActionRef.current = (rowIndex: number) => {
      if (rowIndex === 0) {
        setDifficulty(prev => (prev === 'Normal' ? 'Hard' : 'Normal'));
        setActiveShortcut(null);
      } else if (rowIndex === 1) {
        setActiveShortcut('arrow');
      } else {
        setActiveShortcut('pause');
      }
    };
    return () => { rowActionRef.current = null; };
  }, [rowActionRef]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if ((QUIZ_KEYS as readonly string[]).includes(e.key)) {
        setPressedQuizKey(e.key as QuizKey);
        setActiveShortcut(null);
        onActiveRowChange?.(1);
      } else if (e.key === 'Backspace') {
        setActiveShortcut('undo');
        onActiveRowChange?.(1);
      } else if (e.key.toLowerCase() === 'm') {
        setActiveShortcut('mute');
        onActiveRowChange?.(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onActiveRowChange]);

  const activeShortcutSpec = BATTLE_SHORTCUTS.find(s => s.id === activeShortcut) ?? null;

  return (
    <div className={css.r6Pane}>
      <div className={css.gradeStrip} role="radiogroup" aria-label="학년별 지형 미리보기">
        {GRADE_OPTIONS.map(g => {
          const b = biomeForGrade(g);
          const info = mapThemeLabel(1, g);
          const tone = lightTheme ? 'day' : 'dark';
          const thumb = `${import.meta.env.BASE_URL}assets/r6/map/${b}-${tone}-1x.webp`;
          return (
            <button
              key={g}
              type="button"
              role="radio"
              aria-checked={grade === g}
              className={css.gradeBiomeCard}
              data-biome={b}
              onClick={() => {
                onGradeChange?.(g);
                onActiveRowChange?.(0);
              }}
            >
              <img src={thumb} alt="" width={160} height={96} className={css.gradeBiomeThumb} />
              <span className={css.gradeBiomeText}>
                <strong>{g}학년</strong>
                <span>{info.biomeName}</span>
              </span>
            </button>
          );
        })}
      </div>

      <Segmented<DifficultyId>
        label={U.difficultyGroup}
        className={css.wrap4}
        options={DIFFICULTY_IDS.map(id => ({ value: id, label: DIFFICULTY_COPY[id].label }))}
        value={difficulty}
        onChange={next => {
          setDifficulty(next);
          onActiveRowChange?.(0);
        }}
      />

      <div className={css.diffCompareCard} data-readout>
        <div className={css.diffMeters}>
          <div className={css.diffMeterRow}>
            <span className={css.diffMeterLabel}><LineIcon name="hud/gate" size={15} />성문 체력</span>
            <span className={css.diffBarTrack} aria-hidden="true">
              <span className={css.diffBarFill} style={{ width: `${Math.round((readout.gateHp / maxGateHp) * 100)}%` }} />
            </span>
            <strong className={css.diffMeterVal}>{readout.parts[0]}</strong>
          </div>
          <div className={css.diffMeterRow}>
            <span className={css.diffMeterLabel}><LineIcon name="hud/enemies" size={15} />적 체력</span>
            <span className={css.diffBarTrack} aria-hidden="true">
              <span className={css.diffBarFillAmber} style={{ width: `${Math.min(100, Math.round((enemyHpPct / 380) * 100))}%` }} />
            </span>
            <strong className={css.diffMeterVal}>{enemyHpPct}%</strong>
          </div>
        </div>
        <p className={css.readout}>
          <span className={css.readItem}><LineIcon name="hud/gold" size={15} />{readout.parts[1]}</span>
          <span className={css.readScope} data-advanced={readout.advanced}>{readout.parts[2]}</span>
        </p>
      </div>

      <div className={css.shortcutDeck}>
        <div className={css.keyRow}>
          <span className={css.keyGroupLabel}>문제 보기</span>
          <span className={css.keycaps} role="group" aria-label={U.keyGroup}>
            {QUIZ_KEYS.map(k => (
              <Button
                key={k}
                variant="secondary"
                art={false}
                still
                className={css.keycap}
                aria-pressed={!activeShortcut && pressedQuizKey === k}
                onClick={() => {
                  setPressedQuizKey(k);
                  setActiveShortcut(null);
                  onActiveRowChange?.(1);
                }}
              >
                {k}<span className="sr-only">번 보기</span>
              </Button>
            ))}
          </span>
        </div>

        <div className={css.battleKeysRow} role="group" aria-label={U.battleKeyGroup}>
          {BATTLE_SHORTCUTS.map(sc => (
            <button
              key={sc.id}
              type="button"
              className={css.battleKeyBtn}
              aria-pressed={activeShortcut === sc.id}
              onClick={() => {
                setActiveShortcut(sc.id);
                onActiveRowChange?.(sc.id === 'pause' ? 2 : 1);
              }}
            >
              <strong>{sc.keyLabel}</strong>
              <span>{sc.action}</span>
            </button>
          ))}
        </div>

        <p className={css.shortcutReadout} aria-live="polite">
          {activeShortcutSpec ? `${activeShortcutSpec.keyLabel} · ${activeShortcutSpec.detail}` : `${U.keyHint(pressedQuizKey)} · 숫자키로 보기를 바로 고를 수 있어요.`}
        </p>
      </div>
    </div>
  );
}

// =============================================================================
// 5장: 적 5계열 3D 실물 쇼케이스 · 대응 타워 · 해금/보물 타임라인
// =============================================================================
const SPECIES_PORTRAIT_RACE: Record<Species, PortraitRace> = {
  elf: 'elf',
  human: 'human',
  machine: 'mech',
  insect: 'insect',
  stone: 'golem',
};

const SPECIES_GUIDE = {
  elf: {
    icon: 'traits/flying',
    traitTag: '마법 저항 · 비행 특수',
    detail: '이동이 빠르고 마법 공격에 강해요. 비행 정령은 하늘로 날아와 대공 타워가 필요해요.',
    counters: ['rail', 'hangar'] as const,
    counterReasons: {
      rail: '물리 고속 사격으로 마법 저항을 뚫고 비행 적까지 정확히 맞혀요.',
      hangar: '비행 적을 우선 추적하고 추가 피해를 줘요.',
    } as Partial<Record<R6TowerId, string>>,
  },
  human: {
    icon: 'traits/siege',
    traitTag: '물리 저항 · 공성 수레',
    detail: '갑옷과 방패로 물리 공격을 버텨요. 공성 수레는 성문에 피해를 2배로 줘요.',
    counters: ['prism', 'mortar'] as const,
    counterReasons: {
      prism: '마법 연쇄 공격으로 높은 물리 방어를 효과적으로 뚫어요.',
      mortar: '강력한 범위 폭발로 방패병 무리를 한꺼번에 무너뜨려요.',
    } as Partial<Record<R6TowerId, string>>,
  },
  machine: {
    icon: 'traits/armor',
    traitTag: '균형 장갑 · 모함 분열',
    detail: '단단한 보행 기계가 다가와요. 드론 모함을 쓰러뜨리면 작은 조각이 1기 더 나와요.',
    counters: ['mortar', 'rail'] as const,
    counterReasons: {
      mortar: '모함과 분열된 조각을 넓은 폭발 범위로 함께 정리해요.',
      rail: '강한 단일 화력으로 튼튼한 기계 장갑을 빠르게 깎아요.',
    } as Partial<Record<R6TowerId, string>>,
  },
  insect: {
    icon: 'traits/split',
    traitTag: '빠른 무리 · 유충 2분열',
    detail: '빠른 속도로 무리 지어 몰려와요. 유충은 쓰러질 때 작은 적 2기로 나뉘어요.',
    counters: ['cryo', 'prism'] as const,
    counterReasons: {
      cryo: '빠른 무리의 이동 속도를 크게 늦춰 아군 공격 시간을 벌어요.',
      prism: '연쇄 광선으로 몰려오는 분열 무리를 한 번에 여러 기 맞혀요.',
    } as Partial<Record<R6TowerId, string>>,
  },
  stone: {
    icon: 'traits/regen',
    traitTag: '높은 체력 · 체력 재생',
    detail: '느리지만 매우 단단해요. 재생 수정은 전투 중 3초마다 최대 3번 체력을 회복해요.',
    counters: ['prism', 'bastion'] as const,
    counterReasons: {
      prism: '4단 무기에서 마법 저항을 깎아 단단한 거인에게 큰 피해를 줘요.',
      bastion: '거인을 뒤로 밀어내면서 이웃 타워의 공격력을 크게 높여 줘요.',
    } as Partial<Record<R6TowerId, string>>,
  },
} satisfies Record<Species, {
  icon: LineIconName;
  traitTag: string;
  detail: string;
  counters: readonly R6TowerId[];
  counterReasons: Partial<Record<R6TowerId, string>>;
}>;

const SHOWCASE_ROLES = ['보병', '특수', '보스'] as const;

export function R6SpeciesStage({
  runtime,
  grade = 3,
  lightTheme = true,
  animate = true,
  rowActionRef,
  onActiveRowChange,
}: R6StageCommonProps & { runtime: R6Runtime }) {
  const [id, setId] = useState<Species>('elf');
  const [focusedUnit, setFocusedUnit] = useState<number>(1);
  const [selectedCounter, setSelectedCounter] = useState<R6TowerId | null>(null);
  const [relicIdx, setRelicIdx] = useState<number>(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const assetsRef = useRef<GuideAssets | null>(null);
  const stateRef = useRef({ id, focusedUnit });

  useEffect(() => {
    stateRef.current = { id, focusedUnit };
  }, [id, focusedUnit]);

  const theme = battleTheme(runtime.rules);
  const species = SPECIES_GUIDE[id];
  const race = SPECIES_PORTRAIT_RACE[id];
  const count = Object.values(runtime.entities).filter(entity => entity.species === id).length;
  const accentStyle = { '--species-accent': R6_PORTRAIT_ACCENTS[race] } as CSSProperties;
  const lineup = SPECIES_SHOWCASE_LINEUP[id];
  const focusedEntityId = lineup[focusedUnit] ?? lineup[1];
  const focusedEntityName = theme.entities[focusedEntityId].name;

  const relicId = RELICS[relicIdx % RELICS.length]!;
  const relicInfo = theme.relics[relicId];
  const relicStats = relicEffectText(runtime.rules.relics.effects[relicId]);

  useEffect(() => {
    if (!rowActionRef) return undefined;
    rowActionRef.current = (rowIndex: number) => {
      if (rowIndex === 0) {
        setRelicIdx(i => (i + 1) % RELICS.length);
      }
    };
    return () => { rowActionRef.current = null; };
  }, [rowActionRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return undefined;
    let cancelled = false;
    let cleanupLoop: (() => void) | null = null;

    void ensureGuideBiomeResources(grade, lightTheme).then(async assets => {
      if (cancelled || !assets) return;
      assetsRef.current = assets;
      await ensureGuideMonsters(SPECIES_SHOWCASE_LINEUP[id]);
      if (cancelled) return;

      cleanupLoop = bindGuideCanvasLoop(canvas, animate, (now, activeAnim) => {
        renderGuideSpeciesShowcase(canvas, assets, {
          grade,
          lightTheme,
          species: stateRef.current.id,
          focusedIndex: stateRef.current.focusedUnit,
          timeMs: now,
          animate: activeAnim,
        });
      });
    });

    return () => {
      cancelled = true;
      cleanupLoop?.();
    };
  }, [grade, lightTheme, id, animate]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const assets = assetsRef.current;
    if (!canvas || !assets) return;
    renderGuideSpeciesShowcase(canvas, assets, {
      grade,
      lightTheme,
      species: id,
      focusedIndex: focusedUnit,
      timeMs: performance.now(),
      animate,
    });
  }, [focusedUnit, id, grade, lightTheme, animate]);

  const activeCounterId = selectedCounter && (species.counters as readonly R6TowerId[]).includes(selectedCounter)
    ? selectedCounter
    : species.counters[0]!;
  const counterReason = species.counterReasons[activeCounterId] ?? '';

  return (
    <div className={css.r6Pane}>
      <Segmented<Species>
        label={U.speciesGroup}
        className={css.speciesTabs}
        options={SPECIES.map(value => ({
          value,
          label: <><LineIcon name={SPECIES_GUIDE[value].icon} size={15} /><span>{theme.species[value].name}</span></>,
        }))}
        value={id}
        onChange={next => {
          setId(next);
          setSelectedCounter(null);
          onActiveRowChange?.(0);
        }}
      />

      <div className={css.speciesShowcaseBox} style={accentStyle}>
        <canvas
          ref={canvasRef}
          className={css.speciesCanvas}
          data-animate={animate}
          role="img"
          aria-label={`${theme.species[id].name} 보병·특수·보스 3차원 행군 시연`}
        />
        <div className={css.speciesUnitPicker} role="radiogroup" aria-label="대표 개체 살펴보기">
          {SHOWCASE_ROLES.map((roleLabel, idx) => (
            <button
              key={roleLabel}
              type="button"
              role="radio"
              aria-checked={focusedUnit === idx}
              className={css.speciesUnitBtn}
              onClick={() => setFocusedUnit(idx)}
            >
              {roleLabel}
            </button>
          ))}
        </div>
        <span className={css.overlayChipLeft}>
          <LineIcon name={species.icon} size={14} />
          <span>{focusedEntityName}</span>
        </span>
      </div>

      <div className={css.speciesReadout} aria-live="polite" style={accentStyle}>
        <div className={css.speciesHead}>
          <img
            src={`assets/ui/study/r6.portrait.${race}.01.webp`}
            width={52}
            height={52}
            alt={`${theme.species[id].name} 대표 초상`}
            className={css.speciesPortrait}
          />
          <div className={css.speciesMeta}>
            <strong>
              <span>{theme.species[id].name} · {count}개체</span>
              <span className={css.speciesTraitTag}>{species.traitTag}</span>
            </strong>
            <p>{species.detail}</p>
          </div>
        </div>

        <div className={css.speciesChips}>
          <span className={css.chipLabel}>추천 대응 타워</span>
          {species.counters.map(tid => (
            <button
              key={tid}
              type="button"
              className={css.counterChipBtn}
              aria-pressed={activeCounterId === tid}
              onClick={() => setSelectedCounter(tid)}
            >
              <TowerPortraitChip type={tid} level={6} size={20} />
              <span>{theme.towers[tid].name}</span>
            </button>
          ))}
        </div>
        <p className={css.counterTip}>{counterReason}</p>
        <p className={css.lineageNote}>{FAMILIES.map(family => theme.lineages[family].name).join(' · ')} 각 4단계 + 보스 4종</p>
      </div>

      <div className={css.milestoneBox} aria-label={U.milestoneGroup}>
        <div className={css.milestoneHeader}>
          <strong>전장 해금과 보물 12종</strong>
          <button
            type="button"
            className={css.relicCycleBtn}
            onClick={() => setRelicIdx(i => (i + 1) % RELICS.length)}
          >
            다른 보물 보기 ({relicIdx + 1}/{RELICS.length})
          </button>
        </div>
        <div className={css.milestoneStrip}>
          <span className={css.milestoneChip}>3웨이브 · 프리즘 탑</span>
          <span className={css.milestoneChip}>5웨이브마다 · 보스·분위기 전환</span>
          <span className={css.milestoneChip}>6웨이브 · 드론 격납고</span>
          <span className={css.milestoneChip}>9웨이브 · 방벽 기지</span>
        </div>
        <p className={css.relicPreview} aria-live="polite">
          <strong>보물 예시 · {relicInfo.name}</strong>
          <span>{relicStats}</span>
        </p>
      </div>
    </div>
  );
}
