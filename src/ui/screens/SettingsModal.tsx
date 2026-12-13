import { useEffect, useState, type ReactNode } from 'react';
import { APP_BUILD_ID, APP_NAME_EN, APP_NAME_KO, APP_VERSION } from '../../appMeta';
import { flushPendingRunSyncs, getPendingSyncCount, subscribeRankingSync } from '../../application/lobby';
import {
  BGM_STEPS,
  clearLocalHistory,
  SFX_STEPS,
  type FontScale,
  type MotionMode,
  type Settings,
  type VolumeStepBgm,
  type VolumeStepSfx,
} from '../../application/session';
import { DEFAULTS } from '../../content';
import { biomeFromMapId } from '../audio/scales';
import { SoundDirector } from '../audio/sound';
import { SETTINGS_COPY as T } from '../copy';
import { LineIcon } from '../icons/LineIcon';
import { Button, Card, Modal, ModalTabPanel, ModalTabs, ModalTabShell, Segmented, Toggle, type ModalTabOption, type SegmentOption } from '../kit';
import { SETTINGS_SECTIONS as S } from './home/homeCopy';
import { R6_HOME_CREST } from './r6Map';
import css from './SettingsModal.module.css';

type SettingsTabId = 'sound' | 'display' | 'records';

interface Props {
  settings: Settings;
  inRun?: boolean;
  initialTab?: SettingsTabId;
  onUpdate(patch: Partial<Settings>): void;
  onHistoryCleared(): void;
  onClose(): void;
}

/** 기본값인 칸은 이름 아래 '(기본)'을 작게 붙인다(S2). 칸 높이는 44px 안이다. */
const withMark = (text: string, isBase: boolean): ReactNode =>
  isBase ? <span className={css.optTwo}><span>{text}</span><span className={css.optMark}>{S.base}</span></span> : text;
const baseSr = (isBase: boolean) => (isBase ? `, ${S.baseSr}` : '');

const fontOptions = (): SegmentOption<FontScale>[] => [
  { value: 'base', label: withMark('보통', true), ariaLabel: `글자 보통${baseSr(true)}` },
  { value: 'large', label: '크게', ariaLabel: '글자 크게' },
  { value: 'xlarge', label: '아주 크게', ariaLabel: '글자 아주 크게' },
];

/** 움직임의 기본값은 기기의 '움직임 줄이기' 설정을 따른다(persistence/settings.ts defaults와 같은 규칙). */
const motionOptions = (base: MotionMode): SegmentOption<MotionMode>[] => [
  { value: 'full', label: withMark('전체', base === 'full'), ariaLabel: `전체 연출${baseSr(base === 'full')}` },
  { value: 'simple', label: withMark('간단', base === 'simple'), ariaLabel: `간단한 연출${baseSr(base === 'simple')}` },
  { value: 'minimal', label: withMark('정지', base === 'minimal'), ariaLabel: `정지${baseSr(base === 'minimal')}` },
];

/** 소리 크기 단계(0.2 같은 값)를 고르기 칸으로. 값이 숫자라 문자열로 바꿔 Segmented에 넘긴다. */
const volumeOptions = (steps: readonly number[], base: number): SegmentOption<string>[] =>
  steps.map(step => ({
    value: String(step),
    label: withMark(`${Math.round(step * 100)}%`, step === base),
    ariaLabel: `${Math.round(step * 100)}퍼센트${step === base ? ' (기본)' : ''}`,
  }));
const BGM_OPTIONS = volumeOptions(BGM_STEPS, 0.2);
const SFX_OPTIONS = volumeOptions(SFX_STEPS, 0.4);

const TAB_OPTIONS: readonly ModalTabOption<SettingsTabId>[] = [
  { value: 'sound', label: S.sound, id: 'settings-tab-sound' },
  { value: 'display', label: S.display, id: 'settings-tab-display' },
  { value: 'records', label: S.records, id: 'settings-tab-records' },
];

/** 이름 + 조작 하나. 짧은 설명은 있는 줄에만 단다. */
function Row({ name, hint, contentHint = false, children }: { name: string; hint?: string; contentHint?: boolean; children: ReactNode }) {
  return (
    <div className={css.row}>
      <div className={css.head}>
        <span className={css.name}>{name}</span>
        <div className={css.controlTrack}>{children}</div>
      </div>
      {hint && <p className={css.hint} data-content={contentHint || undefined}>{hint}</p>}
    </div>
  );
}

/** 켜기·끄기 줄. 설명이 있으면 스위치 아래에 붙는다. */
function SwitchRow({ label, checked, hint, contentHint = false, onChange }: { label: string; checked: boolean; hint?: string; contentHint?: boolean; onChange(checked: boolean): void }) {
  return (
    <div className={css.row}>
      <Toggle className={css.switchRow ?? ''} label={label} checked={checked} onChange={onChange} />
      {hint && <p className={css.hint} data-content={contentHint || undefined}>{hint}</p>}
    </div>
  );
}

/**
 * 환경설정(md 680×540 고정 프레임 + 3탭: 소리 / 화면·조작 / 기록 관리).
 * 탭을 전환해도 창 바깥 크기가 흔들리지 않고, 모든 조작 트랙이 오른쪽 고정 축에 정렬된다.
 */
export function SettingsModal({ settings, inRun = false, initialTab = 'sound', onUpdate, onHistoryCleared, onClose }: Props) {
  void inRun;
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [historyError, setHistoryError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearedNotice, setClearedNotice] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [previewSound] = useState(() => {
    const dir = new SoundDirector(DEFAULTS.audio, 5);
    dir.setSceneContext({ biome: biomeFromMapId(undefined, settings.lastGrade) });
    return dir;
  });
  const [fontChoices] = useState(fontOptions);
  const [motionChoices] = useState(() => motionOptions(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'minimal' : 'full'));

  useEffect(() => {
    previewSound.setEnabled(settings.soundOn);
    previewSound.setVolumes(settings.bgmVolume, settings.sfxVolume);
    previewSound.setSceneContext({ biome: biomeFromMapId(undefined, settings.lastGrade) });
  }, [previewSound, settings.soundOn, settings.bgmVolume, settings.sfxVolume, settings.lastGrade]);

  useEffect(() => () => previewSound.dispose(), [previewSound]);

  useEffect(() => {
    const notify = () => setHistoryError(T.blocked);
    window.addEventListener('vocabulary-td.storageBlocked', notify);
    return () => window.removeEventListener('vocabulary-td.storageBlocked', notify);
  }, []);

  useEffect(() => {
    if (tab !== 'records') return undefined;
    let active = true;
    const refreshPending = () => {
      void getPendingSyncCount().then(count => {
        if (active) setPendingSyncCount(count);
      });
    };
    refreshPending();
    const off = subscribeRankingSync(refreshPending);
    return () => {
      active = false;
      off();
    };
  }, [tab]);

  const handleTabChange = (next: SettingsTabId) => {
    setTab(next);
    setConfirmClear(false);
    setSyncNotice('');
  };

  const syncNow = async () => {
    if (syncing) return;
    setSyncing(true);
    setSyncNotice('');
    try {
      await flushPendingRunSyncs({ force: true });
      const left = await getPendingSyncCount();
      setPendingSyncCount(left);
      setSyncNotice(left === 0 ? '모든 기록이 서버와 동기화됐어요.' : `아직 ${left}건이 연결을 기다리고 있어요.`);
      onHistoryCleared();
    } finally {
      setSyncing(false);
    }
  };

  const clearHistory = async () => {
    setClearedNotice(false);
    setHistoryError('');
    try {
      await clearLocalHistory();
      setConfirmClear(false);
      setClearedNotice(true);
      onHistoryCleared();
    } catch {
      setHistoryError(T.clearFailed);
    }
  };

  return (
    <Modal titleId="settingsModalTitle" title={T.title} icon={<LineIcon name="hud/settings" size={18} />} size="md" fixed onClose={onClose}>
      <ModalTabShell>
        <ModalTabs<SettingsTabId>
          label={S.tabLabel}
          options={TAB_OPTIONS}
          value={tab}
          onChange={handleTabChange}
          controls="settings-tabpanel"
        />
        <ModalTabPanel id="settings-tabpanel" labelledBy={`settings-tab-${tab}`} pad="sm">
          {tab === 'sound' && (
            <div className={`${css.rows} ${css.rowsSpacious}`}>
              <SwitchRow
                label={T.sound}
                checked={settings.soundOn}
                hint="수업 중에는 소리를 끄거나 전투 중 M키로 바로 음소거할 수 있어요."
                onChange={on => onUpdate({ soundOn: on })}
              />

              <Row name={T.bgm}>
                <Segmented
                  label={T.bgm}
                  options={BGM_OPTIONS}
                  value={String(settings.bgmVolume)}
                  onChange={v => onUpdate({ bgmVolume: Number(v) as VolumeStepBgm })}
                />
              </Row>

              <Row name={T.sfx}>
                <Segmented
                  label={T.sfx}
                  options={SFX_OPTIONS}
                  value={String(settings.sfxVolume)}
                  onChange={v => onUpdate({ sfxVolume: Number(v) as VolumeStepSfx })}
                />
              </Row>

              <Row name={S.previewSound}>
                <div className={css.previewBtns}>
                  <Button
                    aria-label={`${T.correctSound} ${T.listen}`}
                    disabled={!settings.soundOn}
                    onClick={() => previewSound.preview('correct')}
                  >
                    {T.correctSound}
                  </Button>
                  <Button
                    aria-label={`${T.fireSound} ${T.listen}`}
                    disabled={!settings.soundOn}
                    onClick={() => previewSound.preview('fire.rail')}
                  >
                    {T.fireSound}
                  </Button>
                  <Button
                    aria-label="배경음 듣기"
                    disabled={!settings.soundOn}
                    onClick={() => previewSound.previewBgm()}
                  >
                    배경음 듣기
                  </Button>
                </div>
              </Row>
            </div>
          )}

          {tab === 'display' && (
            <div className={css.rows}>
              <Row name={T.font}>
                <Segmented label={T.font} options={fontChoices} value={settings.fontScale} onChange={fontScale => onUpdate({ fontScale })} />
              </Row>
              <Card sunk pad="sm" className={css.preview} aria-label="글자 크기 미리보기" data-content>{T.fontPreview}</Card>

              <SwitchRow label="밝은 화면" checked={settings.lightTheme === true} onChange={lightTheme => onUpdate({ lightTheme })} />
              <SwitchRow label="가벼운 화면" checked={settings.lightGraphics === true} onChange={lightGraphics => onUpdate({ lightGraphics })} />
              <SwitchRow
                label="색약 보조 색상"
                checked={settings.colorblindPalette === true}
                hint="화면과 전장 표시(체력·상태·성문 피해)에 청록·주홍 안전 배색과 모양을 함께 써요."
                onChange={colorblindPalette => onUpdate({ colorblindPalette })}
              />

              <Row name={T.motion} hint={S.motionHint}>
                <Segmented
                  label={T.motion}
                  options={motionChoices}
                  value={settings.motionMode}
                  onChange={motionMode => onUpdate({ motionMode, motionCustomized: true })}
                />
              </Row>

              <SwitchRow label={T.contrast} checked={settings.highContrastMap} hint={S.contrastHint} onChange={highContrastMap => onUpdate({ highContrastMap })} />
              <SwitchRow label={T.keyHints} checked={settings.showKeyHints} onChange={showKeyHints => onUpdate({ showKeyHints })} />
              <SwitchRow
                label="전투 시작 시 전체화면"
                checked={settings.autoFullscreen !== false}
                hint="새 게임을 시작할 때 화면을 꽉 채워 열어요. 전투 중 F키나 상단 버튼으로 언제든 바꿀 수 있어요."
                onChange={autoFullscreen => onUpdate({ autoFullscreen })}
              />

              <div className={css.row}>
                <Button variant="ghost" className={css.shortcutBtn} aria-expanded={shortcutsOpen} onClick={() => setShortcutsOpen(v => !v)}>
                  <span>단축키 안내</span>
                  <span>{shortcutsOpen ? '접기' : '펼치기'}</span>
                </Button>
                {shortcutsOpen && (
                  <dl className={css.shortcutList}>
                    <div><dt>1~4</dt><dd>문제 보기 고르기</dd></div>
                    <div><dt>1~6</dt><dd>배치 단계 타워 선택</dd></div>
                    <div><dt>방향키 / Enter</dt><dd>전장 자리 이동 · 타워 설치</dd></div>
                    <div><dt>Z / Backspace</dt><dd>방금 설치 되돌리기</dd></div>
                    <div><dt>Space / Enter</dt><dd>다음 문제 · 버튼 실행</dd></div>
                    <div><dt>F</dt><dd>전체화면 켜고 끄기</dd></div>
                    <div><dt>Esc / M</dt><dd>창 닫기 · 소리 켜고 끄기</dd></div>
                  </dl>
                )}
              </div>
            </div>
          )}

          {tab === 'records' && (
            <div className={css.recordsPane}>
              <Card sunk pad="sm" className={css.cautionBox}>
                <div className={css.cautionHead}>
                  <span className={css.cautionTitle}>
                    <span className={css.name}>{T.share}</span>
                  </span>
                  <Button disabled={syncing} onClick={() => void syncNow()}>
                    {syncing ? '동기화 중…' : '지금 동기화'}
                  </Button>
                </div>
                <p className={css.hint} data-content>
                  {T.shareHint}{' '}
                  {pendingSyncCount > 0 ? `전송 대기 중인 기록 ${pendingSyncCount}건` : '모든 기록이 서버와 동기화됐어요.'}
                </p>
                {syncNotice && <p className={css.status} role="status">{syncNotice}</p>}
              </Card>

              <Card sunk pad="sm" className={`${css.cautionBox} ${css.dangerBox}`}>
                <div className={css.cautionHead}>
                  <span className={css.cautionTitle}>
                    <span className={css.cautionTag}>{S.caution}</span>
                    <span className={css.name}>{T.clear}</span>
                  </span>
                  {confirmClear ? (
                    <span className={css.actions}>
                      <Button variant="danger" onClick={() => void clearHistory()}>{T.clearConfirm}</Button>
                      <Button onClick={() => setConfirmClear(false)}>{T.cancel}</Button>
                    </span>
                  ) : (
                    <Button variant="danger" onClick={() => setConfirmClear(true)}>{T.clearAction}</Button>
                  )}
                </div>
                <p className={css.hint} data-content>{T.clearHint}</p>
              </Card>

              {historyError && <p className={css.alert} role="alert">{historyError}</p>}
              {clearedNotice && <p className={css.status} role="status">{T.cleared}</p>}

              <Card sunk pad="sm" className={css.appInfoCard}>
                <div className={css.appInfoRow}>
                  <img src={R6_HOME_CREST} width={28} height={28} alt="" aria-hidden="true" className={css.appInfoCrest} />
                  <div className={css.appInfoText}>
                    <span className={css.appInfoKo}>{APP_NAME_KO}</span>
                    <span className={css.appInfoEn}>{APP_NAME_EN}</span>
                  </div>
                  <span className={css.appVersionTag} data-build-id={APP_BUILD_ID}>
                    v{APP_VERSION}{APP_BUILD_ID !== 'dev' ? ` · ${APP_BUILD_ID}` : ''}
                  </span>
                </div>
              </Card>
            </div>
          )}
        </ModalTabPanel>
      </ModalTabShell>
    </Modal>
  );
}
