#!/usr/bin/env node
// IndexNow 알림(2026-12-16). 배포 뒤 바뀐 안내 쪽 주소를 검색엔진에 바로 알린다.
// api.indexnow.org(Bing 등 참여 엔진에 공유)와 네이버 서치어드바이저 창구에 같은 목록을 보낸다.
// 키는 public/<키>.txt 파일 이름과 내용이 같다(IndexNow 규약상 공개 값이다).
//
//   node tools/seo/indexnow.mjs --before <커밋> --after <커밋>   두 커밋 사이에 바뀐 쪽만 보낸다
//   node tools/seo/indexnow.mjs --all                           사이트맵의 모든 주소를 보낸다
//   --dry-run                                                   보내지 않고 목록만 찍는다
// 사이트맵에 있는 주소만 보낸다. 실패해도 배포는 이미 끝났으므로 0으로 끝낸다.

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HOST = 'voca.ssamuniverse.com';
const SITE = `https://${HOST}`;
const ENDPOINTS = ['https://api.indexnow.org/indexnow', 'https://searchadvisor.naver.com/indexnow'];

const args = process.argv.slice(2);
const opt = name => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const dryRun = args.includes('--dry-run');

const keyFile = readdirSync(path.join(ROOT, 'public')).find(f => /^[0-9a-f]{32}\.txt$/.test(f));
if (!keyFile) {
  console.log('[indexnow] 키 파일(public/<32자>.txt)이 없어 건너뜁니다.');
  process.exit(0);
}
const key = readFileSync(path.join(ROOT, 'public', keyFile), 'utf8').trim();

const sitemapUrls = [...readFileSync(path.join(ROOT, 'public/sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);

/** 바뀐 파일 → 주소. 홈은 index.html, 안내 쪽은 public/<경로>/index.html */
function urlOf(file) {
  if (file === 'index.html') return `${SITE}/`;
  const m = file.match(/^public\/(.+\/)index\.html$/);
  return m ? `${SITE}/${m[1]}` : null;
}

let urls;
const before = opt('--before');
const after = opt('--after') ?? 'HEAD';
if (args.includes('--all') || !before || /^0+$/.test(before)) {
  urls = sitemapUrls;
} else {
  let changed;
  try {
    changed = execFileSync('git', ['diff', '--name-only', before, after], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch {
    console.log('[indexnow] 이전 커밋을 찾지 못해 사이트맵 전체를 보냅니다.');
    changed = null;
  }
  urls = changed === null ? sitemapUrls : [...new Set(changed.map(urlOf).filter(u => u && sitemapUrls.includes(u)))];
}

if (!urls.length) {
  console.log('[indexnow] 바뀐 안내 쪽이 없어 보내지 않습니다.');
  process.exit(0);
}
console.log(`[indexnow] ${urls.length}개 주소:\n  ${urls.join('\n  ')}`);
if (dryRun) process.exit(0);

// 키 파일이 사이트 루트에 있어 keyLocation은 보내지 않는다(기본 위치). 네이버는 홈 주소와 keyLocation을 함께 받으면 422 "Invalid urls"를 돌려준다(2026-12-16 재현).
const body = JSON.stringify({ host: HOST, key, urlList: urls });
for (const endpoint of ENDPOINTS) {
  try {
    const res = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body });
    console.log(`[indexnow] ${endpoint} → ${res.status}`);
  } catch (e) {
    console.log(`[indexnow] ${endpoint} → 실패: ${e instanceof Error ? e.message : String(e)}`);
  }
}
