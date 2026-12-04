// 하나은행 USD 「송금 보낼 때」 환율을 받아 JSON으로 저장 (GitHub Actions에서 1시간마다 실행)
// 사용: node scripts/fetch-fx.mjs <출력 파일>
// 출처: 네이버 증권 시세 API (하나은행 고시). prices[0].sendValue = 송금 보낼 때, closePrice = 매매기준율
import { writeFileSync, readFileSync, existsSync } from 'node:fs';

const out = process.argv[2] ?? 'fx.json';
const UA = { 'User-Agent': 'Mozilla/5.0 (stone-price-table rate fetcher)', Origin: 'https://seyeoni923-cloud.github.io' };
const num = (s) => Number(String(s ?? '').replace(/,/g, ''));

async function json(url) {
  const r = await fetch(url, { headers: UA });
  if (process.env.FX_DEBUG) console.log('=== HEAD', url, 'ACAO=', r.headers.get('access-control-allow-origin'));
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.json();
}

async function fromNaver() {
  const [info, prices] = await Promise.all([
    json('https://api.stock.naver.com/marketindex/exchange/FX_USDKRW').catch(() => null),
    json('https://api.stock.naver.com/marketindex/exchange/FX_USDKRW/prices?page=1&pageSize=1'),
  ]);
  const p = Array.isArray(prices) ? prices[0] : null;
  const rate = num(p?.sendValue);
  if (!(rate > 0)) throw new Error('sendValue 없음: ' + JSON.stringify(p).slice(0, 200));
  const ex = info?.exchangeInfo;
  return {
    rate,
    base: num(ex?.closePrice) || num(p?.closePrice) || null,
    provider: ex?.stockExchangeType?.nameKor || '하나은행',
    round: ex?.degreeCount ?? null, // 고시 회차
    quotedAt: ex?.localTradedAt || (p?.localTradedAt ? p.localTradedAt + 'T00:00:00+09:00' : null),
    source: 'naver',
  };
}

let fx;
try {
  fx = await fromNaver();
} catch (e) {
  console.error('환율을 못 받았습니다:', e.message);
  process.exit(1);
}
const prev = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null;
writeFileSync(out, JSON.stringify({ currency: 'USD', ...fx, fetchedAt: new Date().toISOString() }, null, 2) + '\n');
console.log(`${fx.provider} ${fx.round ?? '-'}회차 송금 보낼 때 ${fx.rate} (기준 ${fx.base}) ${fx.quotedAt}` + (prev && prev.rate === fx.rate ? ' — 변동 없음' : ''));
