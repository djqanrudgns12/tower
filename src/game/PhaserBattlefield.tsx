import type Phaser from 'phaser';
import { memo, useEffect, useMemo, useRef, type FocusEventHandler, type KeyboardEventHandler } from 'react';
import type { BattleScene } from './BattleScene';
import { startBattlefield } from './battlefieldGame';
import type { FieldBridge } from './bridge';

interface Props {
  bridge: FieldBridge; width: number; height: number; label: string;
  /** 확대·선택 대상이 바뀔 때만 카메라 레이아웃을 재계산하기 위한 키. */
  layoutTrigger?: string | null;
  /** 전장 키보드(PRD §12.4). 화살표·Enter·Esc는 화면이 처리한다. */
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>; onFocus?: FocusEventHandler<HTMLDivElement>; onBlur?: FocusEventHandler<HTMLDivElement>; hintId?: string;
}

/**
 * Phaser Game 인스턴스는 이 컴포넌트가 하나만 만들고 언마운트 때 파괴한다.
 * StrictMode의 이중 effect에서도 생성→파괴→생성으로 정리된다(공식 React 템플릿의 단일 인스턴스 패턴).
 */
export const PhaserBattlefield = memo(function PhaserBattlefield({
  bridge, width, height, label, layoutTrigger = null, onKeyDown, onFocus, onBlur, hintId,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Phaser.Game | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const lifetime = new AbortController();
    startBattlefield(host.current, bridge, lifetime.signal, instance => { game.current = instance; });
    return () => {
      lifetime.abort();
      game.current?.destroy(true);
      game.current = null;
    };
    // 브리지는 판 하나 동안 같은 객체다.
  }, [bridge]);

  useEffect(() => {
    const g = game.current;
    if (!g || width <= 0 || height <= 0) return;
    // 크기·확대·선택 대상이 바뀔 때만 카메라를 다시 맞춘다.
    const scene = g.scene.getScene('battle') as BattleScene | null;
    if (scene?.sys.isActive()) scene.resizeToHost(width, height);
  }, [width, height, layoutTrigger]);

  const style = useMemo(() => ({ width, height, touchAction: 'none' as const, lineHeight: 0 }), [width, height]);

  // data-keyscope: 전장에 포커스가 있을 때 문항의 1~4 단축키가 답을 내지 않게 구분한다.
  return (
    <div
      ref={host} role="application" aria-roledescription="전장" aria-label={label} aria-describedby={hintId} tabIndex={0} data-keyscope="field"
      onKeyDown={onKeyDown} onFocus={onFocus} onBlur={onBlur} style={style}
    />
  );
});
