# 석재 단가표 PWA

작업 시작 전 `HANDOFF.md`를 먼저 읽을 것 (개요·현재 상태·데이터 모델·동작 규칙·남은 작업).
사용자용 설치/배포 안내는 `README.md`.

- 명령: `npm install` / `npm run dev` / `npm run build` (산출물 `dist/`, index.html 단일 파일 + sw/manifest/아이콘)
- 스택: React 18 + TS + Vite 5, Dexie(IndexedDB), vite-plugin-singlefile
- 서버·AI·유료 API 추가 금지. 데이터는 로컬 IndexedDB만
- DB 스키마 변경 시 Dexie version 올리고 마이그레이션 작성 (기존 데이터 보존)
- 가격은 number, 최저가는 같은 그룹 + 같은 통화 + 같은 단위끼리만
- UI 문구는 한국어 현장 석재 용어 그대로
- 변경 후 `npm run build` 무오류 확인
- 사용자는 코드를 직접 보지 않음 → 결과를 화면 기준으로 짧게 설명, 배포 시 사이트 링크 + 단일 index.html 전달
