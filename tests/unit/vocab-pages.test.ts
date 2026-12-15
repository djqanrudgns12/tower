import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 검색 의도별 어휘 안내 쪽(tools/seo/build-vocab-pages.mjs, 2026-12-16).
// 쪽의 낱말·뜻은 공개 문제은행에서 뽑는다. 손으로 고치거나 문제은행이 바뀐 채 두면 사실과 다른 뜻이 검색에 노출된다.

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');
const SITE = 'https://voca.ssamuniverse.com';
const PAGES = ['grade-3', 'grade-4', 'grade-5', 'grade-6', 'proverbs'].map(p => `/vocabulary/${p}/`);

type Question = {
  status: string;
  grade: number;
  type: string;
  target: { lemma: string };
  options: { id: string; text: string }[];
  correctOptionId: string;
  explanation: string;
};

/** 낱말 → 그 낱말 승인 문항의 정답·해설 모음 */
const known = new Map<string, Set<string>>();
for (const g of [3, 4, 5, 6]) {
  const bank = JSON.parse(read(`src/content/questions/grade${g}.json`)) as { questions: Question[] };
  for (const q of bank.questions) {
    if (q.status !== 'published' || q.grade !== g) continue;
    const set = known.get(q.target.lemma) ?? new Set<string>();
    set.add(q.options.find(o => o.id === q.correctOptionId)?.text ?? '');
    set.add(q.explanation);
    known.set(q.target.lemma, set);
  }
}

function termsOf(html: string) {
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!) as {
    '@graph': { '@type': string; hasDefinedTerm?: { name: string; description: string }[] }[];
  };
  return ld['@graph'].find(n => n['@type'] === 'DefinedTermSet')!.hasDefinedTerm!;
}

const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

describe('어휘 안내 쪽', () => {
  it('생성기 결과와 파일이 같다(문제은행을 바꿨으면 npm run seo:pages)', () => {
    expect(() => execFileSync('node', ['tools/seo/build-vocab-pages.mjs', '--check'], { cwd: ROOT, stdio: 'pipe' })).not.toThrow();
  });

  it.each(PAGES)('%s: 구조화 데이터의 낱말·뜻은 승인 문항의 정답이나 해설이고, 화면 표에도 있다', url => {
    const html = read(`public${url}index.html`);
    const terms = termsOf(html);
    expect(terms.length).toBeGreaterThanOrEqual(20);
    const rows = [...html.matchAll(/<tr><th scope="row">(.*?)<\/th><td>.*?<\/td><td>(.*?)(?:<br>|<\/td>)/g)].map(m => [unescape(m[1]!), unescape(m[2]!)]);
    for (const t of terms) {
      expect(known.get(t.name), t.name).toBeDefined();
      expect([...known.get(t.name)!], t.name).toContain(t.description);
      expect(rows, t.name).toContainEqual([t.name, t.description]);
    }
  });

  it.each(PAGES)('%s: 사이트맵·RSS·어휘 안내 쪽에서 이어진다', url => {
    expect(read('public/sitemap.xml')).toContain(`<loc>${SITE}${url}</loc>`);
    expect(read('public/feed.xml')).toContain(`<link>${SITE}${url}</link>`);
    expect(read('public/vocabulary/index.html')).toContain(`href="${url}"`);
    expect(read('index.html')).toContain(`href="${url}"`);
    expect(read(`public${url}index.html`)).toContain(`<link rel="canonical" href="${SITE}${url}">`);
  });
});
