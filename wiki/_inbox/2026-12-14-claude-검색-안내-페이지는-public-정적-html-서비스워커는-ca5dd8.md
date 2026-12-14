---
id: delta-2026-12-14-ca5dd8
type: delta
title: "검색 안내 페이지는 public 정적 HTML, 서비스워커는 게임 셸 경로만 가로챈다"
status: draft
updated: 2026-12-14
tags: [deploy, verification]
delta_kind: new_lesson
ledger: wiki/lessons/ops-and-workflow.md
by: claude
---

# 교훈 초안 · 검색 안내 페이지는 public 정적 HTML, 서비스워커는 게임 셸 경로만 가로챈다

- **언제**: robots·sitemap·RSS·검색 의도별 안내 페이지(/guide/ 등)를 추가하거나 고칠 때
- **규칙**: 안내 페이지는 public/<경로>/index.html로 두고 sitemap.xml·feed.xml(lastmod는 실제 개정일)을 같이 고친다. FAQPage JSON-LD는 화면 details 글과 똑같이 쓰고, index.html #root 안 정적 소개는 React 마운트가 교체한다. sw.js navigate 처리는 범위 루트와 index.html만 가로챈다
- **왜**: sw.js가 모든 navigate 응답을 셸 URL에 저장해 /guide/ 방문 뒤 오프라인 홈이 안내 페이지로 바뀔 수 있었다(2e0670fb에서 수정). FAQ 불일치는 검색 지침 위반이다
- **검사**: 수동 확인
- **태그**: `deploy`, `verification`
- **근거**: [public/sw.js](../../public/sw.js)
