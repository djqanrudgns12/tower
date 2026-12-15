import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 학교 필터 분류 회귀 방지(docs/SCHOOL_ACCESS_PLAN.md 3-2절, 2026-12-16).
// 학교 필터·분류기는 크롤러가 읽는 겉면(제목·설명·구조화 데이터·정적 본문)으로 사이트 갈래를 정한다.
// 겉면에 게임 낱말이 쌓이면 학생망에서 "게임"으로 막힌다. 그래서 겉면 낱말 수를 예산으로 묶는다.
// 앱 안(React 화면·전투 화면)의 용어는 이 검사 대상이 아니다.

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

/** public 아래 모든 index.html(안내 쪽·옛 주소 안내 쪽) */
function publicPages(dir = 'public'): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path.join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (rel === 'public/assets') continue;
    if (statSync(path.join(ROOT, rel)).isDirectory()) out.push(...publicPages(rel));
    else if (name === 'index.html') out.push(rel);
  }
  return out;
}

const PAGES = ['index.html', ...publicPages(), 'public/404.html'];
const SURFACE = [...PAGES, 'public/feed.xml', 'public/manifest.webmanifest'];

/** 옛 이름은 홈 정적 소개의 "이전 이름" 한 번만 둔다(옛 이름으로 찾는 사람을 위해). 낱말 수에서는 뺀다 */
const FORMER_NAME = '어휘력 타워 디펜스';

/** 크롤러가 읽는 글: 스타일·동작 스크립트를 빼고, 태그 안 메타 값과 구조화 데이터는 남긴다 */
function surfaceText(rel: string): string {
  const raw = read(rel);
  if (!rel.endsWith('.html')) return raw;
  return raw
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<script(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
}

const count = (text: string, word: string | RegExp): number =>
  typeof word === 'string' ? text.split(word).length - 1 : (text.match(new RegExp(word.source, `${word.flags}g`)) ?? []).length;

const texts = Object.fromEntries(SURFACE.map(rel => [rel, surfaceText(rel)]));
const all = SURFACE.map(rel => texts[rel]!.split(FORMER_NAME).join(' ')).join('\n');

describe('학교 필터 겉면 낱말 예산', () => {
  it('옛 이름은 홈 정적 소개에 한 번만 남는다', () => {
    const where = SURFACE.flatMap(rel => Array(count(texts[rel]!, FORMER_NAME)).fill(rel));
    expect(where).toEqual(['index.html']);
    expect(texts['index.html']).toContain(`이전 이름: ${FORMER_NAME}`);
  });

  it.each([
    ['디펜스', '디펜스'],
    ['tower defense', /tower\s*defen[cs]e/i],
    ['웹게임', '웹게임'],
    ['VideoGame', 'VideoGame'],
    ['GameApplication', 'GameApplication'],
    ['영문 game', /\bgames?\b/i],
    ['몬스터', '몬스터'],
    ['공격', '공격'],
    ['전투', '전투'],
  ] as const)('금지어 %s는 겉면에 0번', (_label, word) => {
    const hits = SURFACE.filter(rel => count(texts[rel]!.split(FORMER_NAME).join(' '), word) > 0);
    expect(hits).toEqual([]);
  });

  it.each([
    ['게임', 8],
    ['타워', 12],
    ['보스', 2],
  ] as const)('상한 낱말 %s는 겉면 전체에서 %i번 이하', (word, max) => {
    expect(count(all, word)).toBeLessThanOrEqual(max);
  });

  it.each(PAGES)('%s: 제목과 h1에 학습·수업·어휘 가운데 하나가 있다', rel => {
    const html = read(rel);
    const learning = /학습|수업|어휘/;
    expect(html.match(/<title>([^<]*)<\/title>/)?.[1]).toMatch(learning);
    const h1 = html.match(/<h1>([\s\S]*?)<\/h1>/)?.[1];
    if (h1 !== undefined) expect(h1.replace(/<[^>]+>/g, '')).toMatch(learning);
  });

  it('홈 구조화 데이터는 학습 자료(LearningResource)로 적고, 게임 갈래 값을 쓰지 않는다', () => {
    const html = read('index.html');
    const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]!));
    const nodes = ld.flatMap(d => (d['@graph'] as Record<string, unknown>[]) ?? [d]);
    const app = nodes.find(n => n['@id'] === 'https://voca.ssamuniverse.com/#app')!;
    expect(app['@type']).toContain('LearningResource');
    expect(app['applicationCategory']).toBe('EducationalApplication');
    for (const key of ['genre', 'applicationSubCategory', 'gamePlatform']) expect(app).not.toHaveProperty(key);
    // 발행자는 열려 있는 쌤유니버스 루트 대문(교육 도구 모음)을 가리킨다.
    const org = nodes.find(n => n['@id'] === 'https://ssamuniverse.com/#org')!;
    expect(org['@type']).toBe('Organization');
    expect(org['url']).toBe('https://ssamuniverse.com/');
    expect(app['publisher']).toEqual({ '@id': 'https://ssamuniverse.com/#org' });
  });

  it('앱 정보 파일 갈래는 교육 하나뿐이다', () => {
    const manifest = JSON.parse(read('public/manifest.webmanifest')) as { categories: string[] };
    expect(manifest.categories).toEqual(['education']);
  });

  it('옛 주소 /vocabulary-game/은 색인되지 않고 새 주소로 넘긴다', () => {
    const html = read('public/vocabulary-game/index.html');
    expect(html).toContain('<link rel="canonical" href="https://voca.ssamuniverse.com/vocabulary/">');
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('url=/vocabulary/');
    expect(read('public/sitemap.xml')).not.toContain('vocabulary-game');
    expect(read('public/feed.xml')).not.toContain('vocabulary-game');
  });
});
