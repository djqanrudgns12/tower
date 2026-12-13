import { RELICS } from '../../contracts/balanceV2';
import { LineIcon, isLineIcon } from '../icons/LineIcon';
import { BattleIcon } from './BattleIcon';
import { Badge, Button, nextSegment } from '../kit';
import { battleTheme, relicEffectText } from './r6Display';
import dialogCss from './BattleDialogs.module.css';
import { useState } from 'react';
import { TOWER_IDS, type Balance, type TowerId } from '../../contracts/balance';
import { relicDef } from '../../domain/relics';
import { RELIC_TITLE } from '../copy';
import { TowerShieldPortrait } from '../icons/GameIcons';
import { ArtIcon, Modal, type ArtIconName } from '../kit';
import { ChoiceCard, ChoiceList } from './ChoiceCard';
import css from './ChoiceCard.module.css';

interface Props {
  balance: Balance;
  /** 후보 보물 id 3개(balance relics.items 키). */
  choices: readonly string[];
  icons: Record<string, string>;
  /** 휴대폰: 카드를 가로 한 줄 짜임으로 세로로 쌓는다. */
  compact?: boolean;
  wave?: number | undefined;
  onPick(relic: string): void;
}

const ART_ICONS: readonly ArtIconName[] = [
  'coin', 'gate', 'wave', 'star', 'flame', 'note', 'lock', 'chest',
  'trait.armor', 'trait.ward', 'trait.flying', 'trait.swarm', 'trait.fast', 'trait.split', 'trait.clay', 'trait.burrow',
];

/** 보물 전용 원화(public/assets/ui/relic.<id>.webp). 그림 파일이 없거나 못 읽으면 보물 상자 아이콘으로 바꾼다. */
function RelicImage({ id, size }: { id: string; size: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <ArtIcon name="chest" size={size} />;
  return (
    <img
      src={`${import.meta.env.BASE_URL}assets/ui/relic.${id}.webp`}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      style={{ display: 'inline-block', flex: 'none', objectFit: 'contain' }}
      onError={() => setFailed(true)}
    />
  );
}

/** 보물 아이콘(계약 icon): `relic.<보물 id>`는 보물 전용 원화, `tower.<id>`는 타워 초상화, 원화 아이콘 이름은 그 아이콘, 모르는 이름은 보물 상자. */
export function RelicArt({ icon, icons, size }: { icon: string; icons: Record<string, string>; size: number | 'fill' }) {
  if (icon.startsWith('relic.')) return <RelicImage key={icon} id={icon.slice(6)} size={size === 'fill' ? 96 : size} />;
  if (icon.startsWith('tower.')) {
    const type = icon.slice(6) as TowerId;
    if (TOWER_IDS.includes(type)) return <TowerShieldPortrait type={type} icons={icons} size={size} bare />;
  }
  const name = (ART_ICONS as readonly string[]).includes(icon) ? (icon as ArtIconName) : 'chest';
  return <ArtIcon name={name} size={size === 'fill' ? 96 : size} />;
}

/** 보물 이름·한 줄 규칙(화면 읽기·호버 안내). 모르는 id면 id 그대로. */
export function relicLine(b: Balance, id: string): string {
  const r6 = b.r6 && RELICS.find(key => key === id);
  if (r6 && b.r6) {
    const row = battleTheme(b.r6.rules).relics[r6];
    return `${row.name} · ${row.summaryTemplate}`;
  }
  const r = relicDef(b, id);
  return r ? `${r.label} · ${r.summary}` : id;
}

/**
 * 원정 보물 고르기 창(prd-r4 §7.2-F·§9.2): 대장 웨이브를 지키면 막이 전장과 문제 카드까지 덮고, 보물 카드 3장 중 하나를 눌러 바로 고른다.
 * 새 타워·진화와 같은 카드 부품(ChoiceCard)이고 꼭 골라야 하는 창이라 닫기가 없다(kit Modal dismissable=false). 효과는 그 판에서만 있다.
 */
export function RelicCard({ balance, choices, icons, compact = false, wave, onPick }: Props) {
  if (balance.r6) return <R6RelicCard balance={balance.r6.rules} choices={choices} wave={wave} onPick={onPick} />;
  return (
    <Modal
      titleId="relic-title"
      title={<span className={css.titleRow}><ArtIcon name="chest" size={compact ? 28 : 32} />{RELIC_TITLE}</span>}
      size={compact ? 'sm' : 'lg'}
      dismissable={false}
      onClose={() => {}}
    >
      <ChoiceList columns={3} row={compact}>
        {choices.map(id => {
          const r = relicDef(balance, id);
          if (!r) return null;
          return (
            <ChoiceCard
              key={id}
              row={compact}
              icon
              art={<RelicArt icon={r.icon} icons={icons} size={compact ? 64 : 96} />}
              name={r.label}
              desc={r.summary}
              actionLabel={`${r.label} 고르기: ${r.summary}`}
              onPick={() => onPick(id)}
            />
          );
        })}
      </ChoiceList>
    </Modal>
  );
}

function R6RelicCard({ balance, choices, wave, onPick }: {
  balance: NonNullable<Balance['r6']>['rules'];
  choices: readonly string[];
  wave: number | undefined;
  onPick(id: string): void;
}) {
  const theme = battleTheme(balance);
  const options = choices.flatMap(value => {
    const id = RELICS.find(key => key === value);
    return id ? [{ value: id, label: theme.relics[id].name }] : [];
  });
  const [selected, setSelected] = useState(options[0]?.value);
  const current = options.findIndex(o => o.value === selected);
  return (
    <Modal
      titleId="r6-relic-title"
      title="보물 선택"
      icon={<BattleIcon name="chest" size={18} />}
      badge={wave !== undefined ? <Badge tone="amber">{wave}웨이브 보상</Badge> : undefined}
      dismissable={false}
      onClose={() => {}}
    >
      <div className={dialogCss.dialogScope}>
        <div className={dialogCss.relicIntro}>
          <span>이번 판에만 적용돼요</span>
        </div>
        <div className={dialogCss.relicChoices} role="radiogroup" aria-label="고를 보물" onKeyDown={e => {
          const next = nextSegment(options, current, e.key);
          if (next >= 0 && next !== current) {
            e.preventDefault();
            setSelected(options[next]!.value);
            e.currentTarget.querySelectorAll('button')[next]?.focus();
          } else if (e.key === 'Enter' && selected) {
            e.preventDefault();
            onPick(selected);
          }
        }}>
          {options.map(({ value, label }, index) => {
            const icon = `relics/${value}`;
            const effect = balance.relics.effects[value];
            const description = theme.relics[value].summaryTemplate;
            return (
              <button type="button" key={value} role="radio" aria-checked={index === current} tabIndex={index === current ? 0 : -1}
                className={`ceramic-surface ${dialogCss.relicChoice}`} onClick={() => setSelected(value)}>
                <span className={dialogCss.relicIconWell} aria-hidden="true">
                  <LineIcon name={isLineIcon(icon) ? icon : 'hud/chest'} size={24} />
                </span>
                <strong>{label}{index === current && <BattleIcon name="check" size={14} />}</strong>
                <span className={dialogCss.relicEffect}>{relicEffectText(effect)}</span>
                <span className={dialogCss.relicDesc}>{description}</span>
                {effect.towers && <small>{effect.towers.map(type => theme.towers[type].name).join(' · ')}</small>}
              </button>
            );
          })}
        </div>
        <div className={dialogCss.actions}>
          <Button variant="primary" size="lg" disabled={!selected} onClick={() => { if (selected) onPick(selected); }}>
            <BattleIcon name="check" size={18} />{selected ? `${theme.relics[selected].name} 선택` : '선택'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
