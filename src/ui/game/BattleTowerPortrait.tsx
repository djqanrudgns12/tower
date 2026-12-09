import type { R6TowerId } from '../../contracts/balanceV2';
import { createContext, useContext, useEffect, useState } from 'react';
import type { TowerId } from '../../contracts/balance';
import { evolutionAt, isR6Tower } from '../../domain/r6Towers';
import { headDirection, r6ManifestSchema, r6TowerPackSchema, towerPackPath, type R6Manifest, type R6Sheet, type R6TowerPack } from '../../game/r6/manifest';
import { TowerShieldPortrait } from '../icons/GameIcons';

export const BattlePortraits = createContext<{ r6: boolean; manifest: R6Manifest | null }>({ r6: false, manifest: null });

const assetRoot = `${import.meta.env.BASE_URL}assets/r6/`;
let loaded: Promise<R6Manifest> | undefined;
const towerPacks = new Map<R6TowerId, Promise<R6TowerPack | undefined>>();

function loadPortraitPack(id: R6TowerId) {
  let pending = towerPacks.get(id);
  if (!pending) {
    pending = fetch(assetRoot + towerPackPath(id)).then(async response => {
      if (!response.ok) throw new Error('해금한 타워 그림 목록을 읽지 못했어요');
      return r6TowerPackSchema.parse(await response.json());
    }).catch(() => {
      towerPacks.delete(id);
      return undefined;
    });
    towerPacks.set(id, pending);
  }
  return pending;
}

export function useBattlePortraits(r6: boolean, owned: readonly string[]) {
  const [manifest, setManifest] = useState<R6Manifest | null>(null);
  const ownedKey = owned.join(',');
  useEffect(() => {
    if (!r6) return;
    let active = true;
    loaded ??= fetch(assetRoot + 'manifest-v2.json').then(async response => {
      if (!response.ok) throw new Error('타워 그림 목록을 읽지 못했어요');
      return r6ManifestSchema.parse(await response.json());
    }).catch(error => {
      loaded = undefined;
      throw error;
    });
    void loaded.then(async result => {
      if (!active) return;
      const unlocked = ownedKey.split(',').filter(isR6Tower).filter(id => result.lazyTowers?.includes(id));
      if (!unlocked.length) {
        setManifest(result);
        return;
      }
      const packs = await Promise.all(unlocked.map(loadPortraitPack));
      if (!active) return;
      const towers = { ...result.towers };
      const sheets = { ...result.sheets };
      packs.forEach((pack, index) => {
        if (!pack) return;
        towers[unlocked[index]!] = pack.forms;
        Object.assign(sheets, pack.sheets);
      });
      setManifest({ ...result, towers, sheets });
    }, () => {});
    return () => { active = false; };
  }, [r6, ownedKey]);
  return manifest;
}

const outlines = {
  rail: 'M4 20h16v-3l-3-3H7l-3 3z M9 14V5l3-3 3 3v9 M12 4v7',
  mortar: 'M2 20h20v-5l-4-3H6l-4 3z M7 12l8-8 5 5-3 3 M13 6l5 5',
  cryo: 'M7 21h10 M12 3v18 M8 5h8l4 4-4 4H8L4 9z M4 15l4 4h8l4-4',
  prism: 'M2 21 12 3l10 18z M8 12l4-5 4 5-4 6z',
  hangar: 'M6 5h12l4 7-4 7H6l-4-7z M8 8h8v8H8z M17 5v-3h3',
  bastion: 'M4 21h16v-4l-3-3H7l-3 3z M12 14V9 M4 4l7 2 6 6-7-1z M13 7l4-4',
};

// 시트는 한 줄 또는 여러 줄에 프레임을 담으므로 실제 이미지 너비로 열 수를 구한다.
const sheetSizes = new Map<string, Promise<{ width: number; height: number } | null>>();

function SheetFrame({ sheet, frame, x, y }: { sheet: R6Sheet; frame: number; x: number; y: number }) {
  const url = assetRoot + sheet.file;
  const [loaded, setLoaded] = useState<{ url: string; width: number; height: number } | null>(null);
  useEffect(() => {
    let pending = sheetSizes.get(url);
    if (!pending) {
      pending = new Promise(resolve => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => { sheetSizes.delete(url); resolve(null); };
        img.src = url;
      });
      sheetSizes.set(url, pending);
    }
    let active = true;
    void pending.then(size => { if (active && size) setLoaded({ url, ...size }); });
    return () => { active = false; };
  }, [url]);
  if (loaded?.url !== url) return null;
  const columns = Math.floor(loaded.width / sheet.width);
  if (columns === 0) return null;
  return (
    <svg x={x} y={y} width={sheet.width} height={sheet.height} overflow="hidden">
      <image href={url} x={-(frame % columns) * sheet.width} y={-Math.floor(frame / columns) * sheet.height} width={loaded.width} height={loaded.height} />
    </svg>
  );
}

const portraitStatus = new Map<string, Promise<boolean>>();

function PortraitAtlasFrame({ type, stage, dimension }: {
  type: R6TowerId;
  stage: number;
  dimension: number | string;
}) {
  const url = `${assetRoot}towers/${type}/${type}-portraits.webp`;
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    let pending = portraitStatus.get(url);
    if (!pending) {
      pending = new Promise<boolean>(resolve => {
        const img = new Image();
        img.onload = () => resolve(img.naturalWidth >= 512 && img.naturalHeight >= 384);
        img.onerror = () => resolve(false);
        img.src = url;
      });
      portraitStatus.set(url, pending);
    }
    let active = true;
    void pending.then(ok => { if (active) setReady(ok); });
    return () => { active = false; };
  }, [url]);
  if (ready !== true) return null;
  const col = stage % 4;
  const row = Math.floor(stage / 4);
  return (
    <svg width={dimension} height={dimension} viewBox="0 0 128 128" overflow="hidden" aria-hidden="true" style={{ display: 'block' }}>
      <image href={url} x={-col * 128} y={-row * 128} width={512} height={384} />
    </svg>
  );
}

export function BattleTowerPortrait({ type, icons, size = 42, level = 1 }: {
  type: TowerId | R6TowerId;
  icons: Record<string, string>;
  size?: number | 'fill';
  level?: number;
}) {
  const { r6, manifest } = useContext(BattlePortraits);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const stage = evolutionAt(level).stage;
  const portraitUrl = r6 && isR6Tower(type) ? `${assetRoot}towers/${type}/${type}-portraits.webp` : null;
  useEffect(() => {
    if (!portraitUrl) return;
    let pending = portraitStatus.get(portraitUrl);
    if (!pending) {
      pending = new Promise<boolean>(resolve => {
        const img = new Image();
        img.onload = () => resolve(img.naturalWidth >= 512 && img.naturalHeight >= 384);
        img.onerror = () => resolve(false);
        img.src = portraitUrl;
      });
      portraitStatus.set(portraitUrl, pending);
    }
    let active = true;
    void pending.then(ok => { if (active && ok) setLoadedUrl(portraitUrl); });
    return () => { active = false; };
  }, [portraitUrl]);

  if (!r6 || !isR6Tower(type)) return <TowerShieldPortrait type={type as TowerId} icons={icons} size={size} bare />;
  const dimension = size === 'fill' ? '100%' : size;
  if (portraitUrl && loadedUrl === portraitUrl) {
    return <PortraitAtlasFrame type={type} stage={stage} dimension={dimension} />;
  }
  const form = manifest?.towers[type]?.[stage];
  if (!manifest || !form) {
    return <svg width={dimension} height={dimension} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.25" aria-hidden="true"><path d={outlines[type]} /></svg>;
  }
  const body = manifest.sheets[form.body]!;
  const head = manifest.sheets[form.head]!;
  return (
    <svg width={dimension} height={dimension} viewBox={`0 ${-head.pivot[1]} ${body.width} ${body.height + head.pivot[1]}`} aria-hidden="true">
      <SheetFrame sheet={body} frame={form.bodyFrame} x={0} y={0} />
      <SheetFrame sheet={head} frame={headDirection(0, -1, manifest.projection)} x={form.mount[0] - head.pivot[0]} y={form.mount[1] - head.pivot[1]} />
    </svg>
  );
}
