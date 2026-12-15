#!/usr/bin/env node
// 검색 의도별 어휘 안내 쪽 생성기(docs/SCHOOL_ACCESS_PLAN.md 8절 노출 확대, 2026-12-16).
// 공개 문제은행(src/content/questions/grade{3..6}.json)의 승인 문항에서 낱말·뜻·예문을 골라
//   public/vocabulary/grade-{3..6}/index.html  — "초등 N학년 국어 어휘" 학년별 안내
//   public/vocabulary/proverbs/index.html      — "초등 속담·관용구" 안내
// 를 만든다. 고르는 규칙은 문항 id 순서로 정해져 있어, 문제은행이 그대로면 결과도 같다.
// 학교 필터 겉면 낱말 예산(tests/unit/school-filter-copy.test.ts)에 걸리는 낱말이 든 문항은 쓰지 않는다.
//
//   node tools/seo/build-vocab-pages.mjs          쪽을 다시 쓴다
//   node tools/seo/build-vocab-pages.mjs --check  다시 만든 결과가 파일과 다르면 실패한다

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = 'https://voca.ssamuniverse.com';
const PUBLISHED = '2026-12-16';
const MODIFIED = '2026-12-16';
const GRADES = [3, 4, 5, 6];

/** 겉면에 쓰지 않는 낱말(학교 필터 예산 시험과 같은 목록 + 예산 낱말) */
const AVOID = ['게임', '타워', '보스', '공격', '전투', '몬스터', '디펜스', '웹게임', 'game', 'Game'];

const TYPE_LABEL = {
  definition: '뜻 고르기',
  cloze: '빈칸 채우기',
  synonym_context: '문장 속 비슷한 말',
  antonym_context: '문장 속 반대말',
  usage: '바른 쓰임 고르기',
};
const TYPE_ORDER = ['definition', 'cloze', 'synonym_context', 'antonym_context', 'usage'];
const POS_ORDER = ['명사', '동사', '형용사', '부사', '관형사'];
const IDIOM_POS = new Set(['관용구', '속담']);

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = n => n.toLocaleString('en-US');
const clean = s => !AVOID.some(w => s.includes(w));
const ko = (a, b) => a.localeCompare(b, 'ko');

function loadBank(grade) {
  const file = path.join(ROOT, `src/content/questions/grade${grade}.json`);
  const bank = JSON.parse(readFileSync(file, 'utf8'));
  return bank.questions
    .filter(q => q.status === 'published' && q.grade === grade)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const answerOf = q => q.options.find(o => o.id === q.correctOptionId)?.text ?? '';
const textOf = q => [q.stem, q.explanation, ...q.options.map(o => o.text)].join(' ');

/** 빈칸 문항의 빈칸을 정답으로 채운 예문. 깔끔하게 만들 수 없으면 null */
function filledSentence(q) {
  if (q.type !== 'cloze') return null;
  let s = q.stem;
  const quoted = s.match(/「([^」]+)」/);
  if (quoted) s = quoted[1];
  s = s.split(/\s*(?:빈칸에|다음 빈칸|\(\s*\)\s*에 들어갈)/)[0];
  if (!/\(\s*\)/.test(s)) return null;
  s = s.replace(/\(\s*\)/, answerOf(q)).trim();
  if (/\(\s*\)|\?|무엇일까요/.test(s) || s.length > 90 || s.length < 8) return null;
  return s;
}

/** 쓰임 문항의 정답 문장, 또는 빈칸 문항을 채운 문장 */
function exampleSentence(q) {
  const s = q.type === 'usage' ? answerOf(q) : filledSentence(q);
  // 낱말을 따옴표로 인용해 설명하는 문장("…을 ‘골똘히’라고 해요")이나 대화문은 예문으로 쓰지 않는다
  if (!s || s.length > 90 || /[‘’「」“”"]|^\S{1,4}:|라고 (?:해요|합니다)/.test(s)) return null;
  return s;
}

function grabExamples(questions) {
  const byLemma = new Map();
  for (const q of questions) {
    if (!clean(textOf(q))) continue;
    const ex = exampleSentence(q);
    if (ex && !byLemma.has(q.target.lemma)) byLemma.set(q.target.lemma, ex);
  }
  return byLemma;
}

/** 학년 낱말 예시: 뜻 고르기 문항의 정답 뜻풀이, 품사별로 고르게 */
function pickWords(questions, want = 24) {
  const examples = grabExamples(questions);
  const seen = new Set();
  const pools = new Map(POS_ORDER.map(p => [p, []]));
  const tierRank = { basic: 0, core: 1, advanced: 2, challenge: 3 };
  const candidates = questions
    .filter(q => q.type === 'definition' && !IDIOM_POS.has(q.target.partOfSpeech))
    .filter(q => (q.variantTag ?? 'standard') === 'standard' && q.variantTag !== 'dialect')
    .filter(q => clean(textOf(q)))
    .filter(q => answerOf(q).length <= 40)
    .sort((a, b) => (tierRank[a.difficultyTier] ?? 9) - (tierRank[b.difficultyTier] ?? 9) || (a.id < b.id ? -1 : 1));
  for (const q of candidates) {
    const lemma = q.target.lemma;
    if (seen.has(lemma) || !pools.has(q.target.partOfSpeech)) continue;
    seen.add(lemma);
    pools.get(q.target.partOfSpeech).push({ lemma, pos: q.target.partOfSpeech, meaning: answerOf(q), example: examples.get(lemma) ?? null });
  }
  // 예문이 있는 낱말을 먼저, 품사를 돌아가며 고른다
  for (const list of pools.values()) list.sort((a, b) => Number(!a.example) - Number(!b.example));
  const out = [];
  while (out.length < want && [...pools.values()].some(l => l.length)) {
    for (const p of POS_ORDER) {
      const next = pools.get(p).shift();
      if (next && out.length < want) out.push(next);
    }
  }
  return out.sort((a, b) => ko(a.lemma, b.lemma));
}

/** 문제 유형별 실제 문항 하나 */
function pickTypeExamples(questions) {
  const out = [];
  for (const type of TYPE_ORDER) {
    const q = questions.find(
      x => x.type === type && (x.variantTag ?? 'standard') === 'standard' && ['basic', 'core'].includes(x.difficultyTier)
        && clean(textOf(x)) && x.stem.length <= 110 && answerOf(x).length <= 60,
    );
    if (q) out.push({ type, stem: q.stem, answer: answerOf(q) });
  }
  return out;
}

/** 속담·관용구: 해설(뜻풀이)과 예문 */
function pickIdioms(questions, taken) {
  const examples = grabExamples(questions.filter(q => IDIOM_POS.has(q.target.partOfSpeech)));
  const out = [];
  for (const q of questions) {
    const { lemma, partOfSpeech } = q.target;
    if (!IDIOM_POS.has(partOfSpeech) || taken.has(lemma) || !clean(textOf(q))) continue;
    // 정답 고른 까닭을 말하는 해설("…이므로 ‘…’가 알맞아요")은 뜻풀이가 아니므로 같은 말의 다른 문항을 기다린다
    if (!q.explanation || q.explanation.length > 80 || /알맞|이므로|때문에|어울려요/.test(q.explanation)) continue;
    taken.add(lemma);
    out.push({ lemma, pos: partOfSpeech, meaning: q.explanation, example: examples.get(lemma) ?? null });
  }
  return out.sort((a, b) => ko(a.lemma, b.lemma));
}

function countBy(list, key) {
  const m = new Map();
  for (const x of list) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return m;
}

// ───────────────────────── 쪽 틀 ─────────────────────────

const NAV = [
  ['/guide/', '쓰는 법'],
  ['/vocabulary/', '초등 국어 어휘 학습'],
  ['/classroom/', '교실 수업 활용'],
  ['/check/', '학교망 점검'],
  ['/', '학습 열기'],
];

function page({ url, title, description, ogTitle, ogDescription, crumbs, h1, lead, body, graph }) {
  const ld = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2).replace(/</g, '\\u003c');
  const nav = NAV.map(([href, label]) => `      <a href="${href}">${label}</a>`).join('\n');
  const crumbHtml = crumbs
    .map(([name, href], i) => (i === crumbs.length - 1 ? `      <li aria-current="page">${esc(name)}</li>` : `      <li><a href="${href}">${esc(name)}</a></li>`))
    .join('\n');
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#EFE9DC">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="쌤유니버스 보카 · Ssamuniverse Voca">
<meta property="og:locale" content="ko_KR">
<meta property="og:title" content="${esc(ogTitle)}">
<meta property="og:description" content="${esc(ogDescription)}">
<meta property="og:url" content="${SITE}${url}">
<meta property="og:image" content="${SITE}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="alternate" type="application/rss+xml" title="쌤유니버스 보카 안내" href="/feed.xml">
<link rel="stylesheet" href="/seo/site.css">
<!-- 이 쪽은 tools/seo/build-vocab-pages.mjs가 문제은행에서 만든다. 손으로 고치지 말고 생성기를 고친다. -->
<script type="application/ld+json">
${ld}
</script>
</head>
<body>
<header class="site-head">
  <div class="wrap">
    <a class="brand" href="/"><img src="/assets/r6/home/brand-crest.webp" width="32" height="32" alt=""><span>쌤유니버스 보카<small>Ssamuniverse Voca</small></span></a>
    <nav class="site-nav" aria-label="안내 페이지">
${nav}
    </nav>
  </div>
</header>

<main class="wrap">
  <nav class="crumbs" aria-label="현재 위치">
    <ol>
${crumbHtml}
    </ol>
  </nav>

  <div class="hero">
    <h1>${esc(h1)}</h1>
    <p class="lead">${lead}</p>
    <div class="cta-row">
      <a class="cta" href="/">학습 시작</a>
      <span class="cta-note">무료 · 설치 없음 · 회원 가입 없음</span>
    </div>
  </div>
${body}
  <div class="cta-row">
    <a class="cta" href="/">학습 시작</a>
  </div>
</main>

<footer class="site-foot">
  <div class="wrap">
    <nav aria-label="바닥 안내">
      <a href="/">학습 홈</a>
      <a href="/guide/">쓰는 법</a>
      <a href="/vocabulary/">초등 국어 어휘 학습</a>
      <a href="/classroom/">교실 수업 활용</a>
      <a href="/check/">학교망 점검</a>
      <a href="/privacy/">개인정보 처리방침</a>
    </nav>
    <p>쌤유니버스 보카 · 초등교사 찰떡쌤 제작 · 학교·교실 비상업적 수업 활용 자유 · 쿠키·광고·트래커 미사용</p>
  </div>
</footer>
</body>
</html>
`;
}

function webPage(url, name, description, extra = {}) {
  return {
    '@type': 'WebPage',
    '@id': `${SITE}${url}#page`,
    url: `${SITE}${url}`,
    name,
    description,
    inLanguage: 'ko-KR',
    datePublished: PUBLISHED,
    dateModified: MODIFIED,
    isPartOf: { '@id': `${SITE}/#website` },
    about: { '@id': `${SITE}/#app` },
    author: { '@type': 'Person', name: '초등교사 찰떡쌤' },
    ...extra,
  };
}

function breadcrumb(crumbs) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${href}` })),
  };
}

function termSet(url, name, terms) {
  return {
    '@type': 'DefinedTermSet',
    '@id': `${SITE}${url}#terms`,
    name,
    inLanguage: 'ko-KR',
    hasDefinedTerm: terms.map(t => ({ '@type': 'DefinedTerm', name: t.lemma, description: t.meaning, inDefinedTermSet: { '@id': `${SITE}${url}#terms` } })),
  };
}

function wordTable(caption, rows, meaningHead) {
  const tr = rows
    .map(r => `          <tr><th scope="row">${esc(r.lemma)}</th><td>${esc(r.pos)}</td><td>${esc(r.meaning)}${r.example ? `<br><span class="ex">예) ${esc(r.example)}</span>` : ''}</td></tr>`)
    .join('\n');
  return `    <div class="table-scroll">
      <table class="word-table">
        <caption>${esc(caption)}</caption>
        <thead><tr><th scope="col">낱말</th><th scope="col">갈래</th><th scope="col">${meaningHead}</th></tr></thead>
        <tbody>
${tr}
        </tbody>
      </table>
    </div>`;
}

function gradeLinks(current) {
  const items = GRADES.filter(g => g !== current).map(
    g => `      <li><a href="/vocabulary/grade-${g}/"><strong>초등 ${g}학년 국어 어휘</strong>${g}학년 낱말 뜻·예문과 문제 예시</a></li>`,
  );
  return items.join('\n');
}

// ───────────────────────── 학년 쪽 ─────────────────────────

function gradePage(grade, manifest, idiomsAll) {
  const qs = loadBank(grade);
  const bankInfo = manifest.banks.find(b => b.grade === grade);
  const words = pickWords(qs);
  const typeEx = pickTypeExamples(qs);
  const typeCount = countBy(qs, q => q.type);
  const idioms = idiomsAll.get(grade).slice(0, 6);
  const url = `/vocabulary/grade-${grade}/`;
  const title = `초등 ${grade}학년 국어 어휘 학습 | ${grade}학년 낱말 뜻·예문과 문제 예시 - 쌤유니버스 보카`;
  const h1 = `초등 ${grade}학년 국어 어휘 학습`;
  const description = `초등 ${grade}학년 국어 어휘를 익히는 무료 학습 안내예요. ${grade}학년에 맞춰 검수한 낱말 문항 ${fmt(bankInfo.ownCount)}개 가운데 고른 낱말 ${words.length}개의 뜻과 예문, 뜻·빈칸·비슷한 말·반대말·바른 쓰임 문제 예시, 속담·관용구를 담았어요.`;
  const crumbs = [
    ['쌤유니버스 보카', '/'],
    ['초등 국어 어휘 학습', '/vocabulary/'],
    [`초등 ${grade}학년 국어 어휘`, url],
  ];
  const sharedNote = bankInfo.sharedCount
    ? ` ${grade - 1}학년 문항 가운데 두 학년에 함께 쓰도록 검수한 ${fmt(bankInfo.sharedCount)}개를 더해, ${grade}학년을 고르면 <strong>${fmt(bankInfo.questionCount)}개</strong>가 출제돼요.`
    : '';
  const lead = `${grade}학년 문제은행에는 ${grade}학년 수준에 맞춰 검수한 국어 낱말 문항 <strong>${fmt(bankInfo.ownCount)}개</strong>가 있어요.${sharedNote} 아래 낱말과 문제는 모두 실제 문항에서 골랐어요.`;

  const typeRows = TYPE_ORDER.map(t => `          <tr><th scope="row">${TYPE_LABEL[t]}</th><td class="num">${fmt(typeCount.get(t) ?? 0)}</td></tr>`).join('\n');
  const exHtml = typeEx
    .map((e, i) => `      <dt>${i + 1}. ${TYPE_LABEL[e.type]}</dt>\n      <dd>${esc(e.stem)} <span class="ans">정답: ${esc(e.answer)}</span></dd>`)
    .join('\n');
  const idiomBlock = idioms.length
    ? `
  <section aria-labelledby="idioms">
    <h2 id="idioms">${grade}학년에서 만나는 속담·관용구</h2>
    <p>어려움 난이도부터는 속담과 관용구도 나와요. ${grade}학년 문항에서 고른 ${idioms.length}개예요. 학년별 전체 목록은 <a href="/vocabulary/proverbs/">초등 속담·관용구 학습</a>에 있어요.</p>
${wordTable(`${grade}학년 속담·관용구 예시`, idioms, '뜻과 예문')}
  </section>
`
    : '';

  const body = `
  <section aria-labelledby="bank">
    <h2 id="bank">${grade}학년 문제 유형별 문항 수</h2>
    <p>모든 문제는 보기 4개 가운데 하나를 고르는 형식이에요. ${grade}학년 문항 ${fmt(bankInfo.ownCount)}개의 유형별 수예요.</p>
    <div class="table-scroll">
      <table class="compact-table">
        <caption>${grade}학년 문항의 유형별 수</caption>
        <thead><tr><th scope="col">문제 유형</th><th scope="col" class="num">문항 수</th></tr></thead>
        <tbody>
${typeRows}
        </tbody>
        <tfoot><tr><th scope="row">합계</th><td class="num">${fmt(bankInfo.ownCount)}</td></tr></tfoot>
      </table>
    </div>
  </section>

  <section aria-labelledby="words">
    <h2 id="words">${grade}학년 낱말 뜻 예시 ${words.length}개</h2>
    <p>${grade}학년 ‘뜻 고르기’ 문항의 정답 뜻풀이예요. 예문은 같은 낱말의 빈칸 채우기·바른 쓰임 문항에서 가져왔어요. 뜻풀이는 표준국어대사전과 대조해 검수했어요.</p>
${wordTable(`초등 ${grade}학년 국어 낱말 뜻과 예문`, words, '뜻과 예문')}
  </section>

  <section aria-labelledby="types">
    <h2 id="types">${grade}학년 문제 예시</h2>
    <p>문제 유형 5가지를 ${grade}학년 실제 문항으로 보여 드려요.</p>
    <dl class="example">
${exHtml}
    </dl>
  </section>
${idiomBlock}
  <section aria-labelledby="use">
    <h2 id="use">${grade}학년 교실에서 쓰는 방법</h2>
    <ul>
      <li><strong>아침 활동 10분</strong>: 학생이 ${grade}학년과 ‘보통’ 난이도를 골라 한 판을 풀어요. 모르는 낱말은 ‘모르겠어요’로 넘기면 정답과 뜻을 바로 보여 줘요.</li>
      <li><strong>국어 시간 마무리</strong>: 단원에서 배운 낱말을 떠올린 뒤 한 판으로 복습해요. 틀린 낱말은 오답 노트에 모여요.</li>
      <li><strong>복습</strong>: 오답 노트의 낱말은 다른 판에서 2번 맞히면 빠져요. 학생 기기에 기록이 남아 다음 시간에 이어 할 수 있어요.</li>
    </ul>
    <p>QR 입장과 수업 흐름은 <a href="/classroom/">교실 수업 활용법</a>에서 자세히 볼 수 있어요.</p>
  </section>

  <section aria-labelledby="more">
    <h2 id="more">다른 학년 어휘</h2>
    <ul class="related">
${gradeLinks(grade)}
      <li><a href="/vocabulary/proverbs/"><strong>초등 속담·관용구 학습</strong>학년별 속담·관용구 뜻과 예문</a></li>
      <li><a href="/vocabulary/"><strong>초등 국어 어휘 학습</strong>문제은행 규모·문제 유형·검수 기준</a></li>
    </ul>
  </section>
`;
  const graph = [
    webPage(url, `초등 ${grade}학년 국어 어휘 학습`, description, { educationalLevel: `초등학교 ${grade}학년` }),
    breadcrumb(crumbs),
    termSet(url, `초등 ${grade}학년 국어 낱말 뜻 예시`, words),
  ];
  return {
    url,
    title,
    description,
    html: page({
      url,
      title,
      description,
      ogTitle: `초등 ${grade}학년 국어 어휘 학습 — 낱말 뜻·예문과 문제 예시`,
      ogDescription: `${grade}학년 낱말 ${words.length}개의 뜻과 예문, 문제 유형 5가지 예시`,
      crumbs,
      h1,
      lead,
      body,
      graph,
    }),
  };
}

// ───────────────────────── 속담·관용구 쪽 ─────────────────────────

function proverbsPage(idiomsAll) {
  const url = '/vocabulary/proverbs/';
  const total = [...idiomsAll.values()].reduce((n, l) => n + l.length, 0);
  const title = `초등 속담·관용구 학습 | 3~6학년 속담·관용구 ${total}개 뜻과 예문 - 쌤유니버스 보카`;
  const h1 = '초등 속담·관용구 학습 — 학년별 뜻과 예문';
  const description = `초등 3~6학년 국어 문항에 나오는 속담·관용구 ${total}개의 뜻과 예문을 학년별로 모았어요. 어휘력과 문해력을 기르는 무료 국어 어휘 학습 쌤유니버스 보카의 검수 문항에서 골랐어요.`;
  const crumbs = [
    ['쌤유니버스 보카', '/'],
    ['초등 국어 어휘 학습', '/vocabulary/'],
    ['초등 속담·관용구 학습', url],
  ];
  const lead = `관용구는 낱말 뜻을 더해서는 알 수 없는 새 뜻을 가진 말이고, 속담은 조상들의 지혜와 교훈이 담긴 짧은 말이에요. 쌤유니버스 보카에서는 어려움 난이도부터 속담·관용구 문제가 나와요. 아래는 학년별 실제 문항에 나온 <strong>${total}개</strong>예요.`;
  const sections = GRADES.map(g => {
    const list = idiomsAll.get(g);
    if (!list.length) return '';
    const posCount = countBy(list, x => x.pos);
    const summary = [...posCount.entries()].map(([p, n]) => `${p} ${n}개`).join(', ');
    return `
  <section aria-labelledby="g${g}">
    <h2 id="g${g}">${g}학년 속담·관용구 ${list.length}개</h2>
    <p>${g}학년 문항에 처음 나오는 말이에요(${summary}). 아래 학년에 이미 나온 말은 그 학년에만 적었어요.</p>
${wordTable(`초등 ${g}학년 속담·관용구 뜻과 예문`, list, '뜻과 예문')}
  </section>
`;
  }).join('');
  const body = `${sections}
  <section aria-labelledby="how">
    <h2 id="how">속담·관용구를 익히는 방법</h2>
    <ul>
      <li><strong>예문으로 익히기</strong>: 뜻만 외우기보다 예문 속에서 어떤 상황에 쓰는지 함께 읽어요.</li>
      <li><strong>문제로 확인하기</strong>: 학습 화면에서 ‘어려움’ 난이도를 고르면 속담·관용구 문제가 섞여 나와요.</li>
      <li><strong>오답 노트로 복습하기</strong>: 틀린 말은 오답 노트에 모이고, 다른 판에서 2번 맞히면 빠져요.</li>
    </ul>
  </section>

  <section aria-labelledby="more">
    <h2 id="more">학년별 어휘</h2>
    <ul class="related">
${GRADES.map(g => `      <li><a href="/vocabulary/grade-${g}/"><strong>초등 ${g}학년 국어 어휘</strong>${g}학년 낱말 뜻·예문과 문제 예시</a></li>`).join('\n')}
      <li><a href="/vocabulary/"><strong>초등 국어 어휘 학습</strong>문제은행 규모·문제 유형·검수 기준</a></li>
    </ul>
  </section>
`;
  const all = GRADES.flatMap(g => idiomsAll.get(g));
  const graph = [
    webPage(url, '초등 속담·관용구 학습 — 학년별 뜻과 예문', description, { educationalLevel: '초등학교 3~6학년' }),
    breadcrumb(crumbs),
    termSet(url, '초등 3~6학년 속담·관용구', all),
  ];
  return {
    url,
    title,
    description,
    html: page({
      url,
      title,
      description,
      ogTitle: '초등 속담·관용구 학습 — 학년별 뜻과 예문',
      ogDescription: `3~6학년 문항에 나오는 속담·관용구 ${total}개의 뜻과 예문`,
      crumbs,
      h1,
      lead,
      body,
      graph,
    }),
  };
}

// ───────────────────────── 실행 ─────────────────────────

export function buildPages() {
  const manifest = JSON.parse(readFileSync(path.join(ROOT, 'src/content/questions/manifest.json'), 'utf8'));
  const taken = new Set();
  const idiomsAll = new Map(GRADES.map(g => [g, pickIdioms(loadBank(g), taken)]));
  return [...GRADES.map(g => gradePage(g, manifest, idiomsAll)), proverbsPage(idiomsAll)];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  let stale = 0;
  for (const p of buildPages()) {
    const file = path.join(ROOT, 'public', p.url, 'index.html');
    if (check) {
      let cur = '';
      try { cur = readFileSync(file, 'utf8'); } catch { /* 없음 */ }
      if (cur !== p.html) { stale++; console.error(`[seo:pages] 다시 만들어야 함: public${p.url}index.html`); }
      continue;
    }
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, p.html);
    console.log(`[seo:pages] public${p.url}index.html (${Buffer.byteLength(p.html)}바이트)`);
  }
  if (check && stale) process.exit(1);
  if (check) console.log('[seo:pages] 어휘 안내 쪽이 문제은행과 맞습니다.');
}
