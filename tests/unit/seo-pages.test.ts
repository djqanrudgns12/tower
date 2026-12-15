import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 검색 노출용 정적 파일(robots·sitemap·feed·안내 페이지)과 index.html 구조화 데이터의 일관성 검사.
// FAQPage·BreadcrumbList는 화면 글과 같아야 한다(검색엔진 지침: 화면에 없는 구조화 데이터 금지).

const ROOT = path.resolve(__dirname, '../..');
const ORIGIN = 'https://voca.ssamuniverse.com';
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

const sitemap = read('public/sitemap.xml');
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]!);

/** 사이트맵 주소 → 저장소 파일(홈은 Vite 입력 index.html, 나머지는 public 아래 그대로 복사된다). */
function fileOf(loc: string): string {
  const p = new URL(loc).pathname;
  return p === '/' ? 'index.html' : `public${p}index.html`;
}

function jsonLd(html: string): unknown[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]!));
}

type Node = Record<string, unknown>;
const graphOf = (html: string): Node[] => jsonLd(html).flatMap(d => ((d as Node)['@graph'] as Node[]) ?? [d as Node]);
const text = (s: string) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

describe('검색 노출 정적 파일', () => {
  it('robots.txt는 모든 봇과 네이버 Yeti를 허용하고 사이트맵을 알린다', () => {
    const robots = read('public/robots.txt');
    expect(robots).toMatch(/User-agent: \*\nAllow: \//);
    expect(robots).toMatch(/User-agent: Yeti\nAllow: \//);
    expect(robots).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
    expect(robots).not.toMatch(/Disallow/);
  });

  it('사이트맵의 모든 주소는 실제 파일이 있고 lastmod는 날짜 형식이다', () => {
    expect(locs[0]).toBe(`${ORIGIN}/`);
    expect(locs.length).toBeGreaterThanOrEqual(4);
    for (const loc of locs) expect(existsSync(path.join(ROOT, fileOf(loc))), loc).toBe(true);
    for (const m of sitemap.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)) expect(m[1]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('RSS 항목은 사이트맵 안내 페이지를 가리킨다', () => {
    const feed = read('public/feed.xml');
    const links = [...feed.matchAll(/<item>[\s\S]*?<link>([^<]+)<\/link>/g)].map(m => m[1]!);
    expect(links.length).toBeGreaterThanOrEqual(3);
    for (const link of links) expect(locs).toContain(link);
  });

  it.each(locs)('%s: canonical·og:url·JSON-LD가 맞고 FAQ 구조화 데이터가 화면 글과 같다', loc => {
    const html = read(fileOf(loc));
    expect(html).toContain(`<link rel="canonical" href="${loc}"`);
    expect(html).toContain(`<meta property="og:url" content="${loc}"`);
    expect(html).not.toMatch(/name="robots" content="[^"]*noindex/);
    const nodes = graphOf(html);
    expect(nodes.length).toBeGreaterThan(0);
    expect(JSON.stringify(nodes)).not.toMatch(/AggregateRating|"review"/);

    const crumbs = nodes.find(n => n['@type'] === 'BreadcrumbList');
    if (loc !== `${ORIGIN}/`) {
      const items = (crumbs!['itemListElement'] as Node[]).map(i => i['item']);
      expect(items[0]).toBe(`${ORIGIN}/`);
      expect(items.at(-1)).toBe(loc);
    }

    const faq = nodes.find(n => n['@type'] === 'FAQPage');
    const shown = [...html.matchAll(/<details>\s*<summary>([\s\S]*?)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/g)].map(m => [
      text(m[1]!),
      text(m[2]!),
    ]);
    if (!faq) {
      expect(shown).toEqual([]);
      return;
    }
    const data = (faq['mainEntity'] as Node[]).map(q => [q['name'], (q['acceptedAnswer'] as Node)['text']]);
    expect(data).toEqual(shown);
  });

  it('안내 페이지와 404의 사이트 내부 링크는 모두 있는 파일을 가리킨다', () => {
    const pages = [...locs.map(fileOf), 'public/404.html'];
    for (const file of pages) {
      const html = read(file);
      for (const m of html.matchAll(/(?:href|src)="(\/[^"#?]*)"/g)) {
        const rel = m[1]!;
        if (rel === '/' || rel.startsWith('/src/')) continue;
        const target = path.join(ROOT, 'public', rel);
        const ok = existsSync(target) || existsSync(path.join(target, 'index.html'));
        expect(ok, `${file} -> ${rel}`).toBe(true);
      }
    }
  });

  it('홈에는 네이버 사이트 연관채널 형식(Organization·name·url·sameAs)의 구조화 데이터가 있다', () => {
    const html = read('index.html');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]!) as Record<string, unknown>);
    const channels = blocks.find(b => b['@id'] === 'https://voca.ssamuniverse.com/#channels')!;
    expect(channels['@type']).toBe('Organization');
    expect(channels['name']).toBe('쌤유니버스 보카');
    expect(channels['url']).toBe('https://voca.ssamuniverse.com/');
    const sameAs = channels['sameAs'] as string[];
    expect(sameAs.length).toBeGreaterThanOrEqual(1);
    for (const u of sameAs) expect(u).toMatch(/^https:\/\/(www\.youtube\.com|www\.instagram\.com|blog\.naver\.com|www\.threads\.com)\//);
  });

  it('404 페이지는 색인되지 않는다', () => {
    expect(read('public/404.html')).toContain('<meta name="robots" content="noindex">');
  });

  it('index.html의 정적 소개는 #root 안에 있어 React 마운트 때 바뀌고, 숨김 글자가 없다', () => {
    const html = read('index.html');
    const root = html.match(/<div id="root">([\s\S]*?)\n {4}<\/div>/)?.[1] ?? '';
    expect(root).toContain('<h1>');
    for (const loc of locs.slice(1)) expect(root).toContain(`href="${new URL(loc).pathname}"`);
    expect(html).not.toMatch(/display:\s*none|visibility:\s*hidden/);
    const app = graphOf(html).find(n => n['@id'] === `${ORIGIN}/#app`)!;
    expect((app['offers'] as Node)['price']).toBe('0');
  });
});
