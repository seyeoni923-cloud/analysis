// 하나은행 USD 「송금 보낼 때」 환율을 받아 JSON으로 저장 (GitHub Actions에서 1시간마다 실행)
// 사용: node scripts/fetch-fx.mjs <출력 파일>
// 출처 1: 두나무 공개 시세(하나은행 고시) → 실패하면 출처 2: 네이버 금융 환율 상세(하나은행 고시) HTML
import { writeFileSync, readFileSync, existsSync } from 'node:fs';

const out = process.argv[2] ?? 'fx.json';
const UA = { 'User-Agent': 'Mozilla/5.0 (stone-price-table rate fetcher)' };

async function fromDunamu() {
  const r = await fetch('https://quotation-api-cdn.dunamu.com/v1/forex/recent?codes=FRX.KRWUSD', { headers: UA });
  if (!r.ok) throw new Error('dunamu HTTP ' + r.status);
  const d = (await r.json())?.[0];
  if (!(d?.ttSellingPrice > 0)) throw new Error('dunamu: no ttSellingPrice');
  return {
    rate: d.ttSellingPrice,
    base: d.basePrice ?? null,
    provider: d.provider || '하나은행',
    quotedAt: d.date && d.time ? `${d.date}T${d.time}+09:00` : null,
    source: 'dunamu',
  };
}

async function fromNaver() {
  const r = await fetch('https://finance.naver.com/marketindex/exchangeDetail.naver?marketindexCd=FX_USDKRW', { headers: UA });
  if (!r.ok) throw new Error('naver HTTP ' + r.status);
  const buf = await r.arrayBuffer();
  const head = new TextDecoder('latin1').decode(buf.slice(0, 2000));
  const html = new TextDecoder(/charset=["']?euc-kr/i.test(head + (r.headers.get('content-type') ?? '')) ? 'euc-kr' : 'utf-8').decode(buf);
  if (process.env.FX_DEBUG) {
    for (const k of ['송금', '보내실', '보낼', '하나은행', '매매기준', '__NEXT_DATA__', 'calcPrice', 'ttSell']) {
      const i = html.indexOf(k);
      console.log(`--- ${k} @${i}:`, i < 0 ? '(없음)' : html.slice(Math.max(0, i - 200), i + 900).replace(/\s+/g, ' '));
    }
    console.log('--- length', html.length, html.slice(0, 300).replace(/\s+/g, ' '));
  }
  const num = (label) => {
    const m = html.match(new RegExp(label + '[\\s\\S]{0,200}?<td[^>]*>\\s*([\\d,]+\\.\\d+)'));
    return m ? Number(m[1].replace(/,/g, '')) : null;
  };
  const rate = num('송금 보내실때');
  if (!(rate > 0)) throw new Error('naver: 송금 보내실때 not found');
  const base = (() => {
    const m = html.match(/<p class="no_today">([\s\S]*?)<\/p>/);
    const v = m ? Number(m[1].replace(/<[^>]+>/g, '').replace(/[^\d.]/g, '')) : NaN;
    return v > 0 ? v : null;
  })();
  const t = html.match(/(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2})/);
  return {
    rate,
    base,
    provider: '하나은행',
    quotedAt: t ? `${t[1]}-${t[2]}-${t[3]}T${t[4]}:${t[5]}:00+09:00` : null,
    source: 'naver',
  };
}

if (process.env.FX_DEBUG) {
  const urls = [
    'https://m.stock.naver.com/front-api/marketIndex/prices?category=exchange&reutersCode=FX_USDKRW&page=1&pageSize=2',
    'https://m.stock.naver.com/front-api/marketIndex/productDetail?category=exchange&reutersCode=FX_USDKRW',
    'https://api.stock.naver.com/marketindex/exchange/FX_USDKRW',
    'https://api.stock.naver.com/marketindex/exchange/FX_USDKRW/prices?page=1&pageSize=2',
    'https://api.stock.naver.com/marketindex/exchange/FX_USDKRW/bank?bankCode=HNB',
  ];
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers: UA });
      console.log('=== PROBE', r.status, u, (await r.text()).slice(0, 1200).replace(/\s+/g, ' '));
    } catch (e) {
      console.log('=== PROBE ERR', u, e.message);
    }
  }
  try {
    const r = await fetch('https://finance.naver.com/marketindex/exchangeDetail.naver?marketindexCd=FX_USDKRW', { headers: UA });
    const h = await r.text();
    const found = [...new Set(h.match(/https?:\/\/[a-z.]*(?:api|front-api)[^"'\s<>]*/g) ?? [])].slice(0, 30);
    console.log('=== API URLS IN PAGE', found.join(' | '));
    const scripts = [...new Set(h.match(/src="([^"]+\.js)"/g) ?? [])].slice(0, 40);
    console.log('=== SCRIPTS', scripts.join(' | '));
  } catch (e) {}
}

let fx = null;
const errors = [];
for (const f of [fromDunamu, fromNaver]) {
  try {
    fx = await f();
    break;
  } catch (e) {
    errors.push(e.message);
  }
}
if (!fx) {
  console.error('환율을 못 받았습니다:', errors.join(' / '));
  process.exit(1);
}
const prev = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null;
const data = { currency: 'USD', ...fx, fetchedAt: new Date().toISOString() };
writeFileSync(out, JSON.stringify(data, null, 2) + '\n');
console.log(`${fx.provider} 송금 보낼 때 ${fx.rate} (기준 ${fx.base}) via ${fx.source}` + (prev && prev.rate === fx.rate ? ' — 변동 없음' : ''));
if (errors.length) console.log('앞 출처 실패:', errors.join(' / '));
