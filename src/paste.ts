// 카톡·위챗 등에서 복사한 단가 대화 → 단가표 기록 후보 (AI 없이 규칙으로 인식)
// 흐름: 줄/구간으로 나눔 → 각 구간에서 석재·두께·마감·W·경로·단가를 찾음 → 앞 줄의 정보(석재·두께 등)는 다음 줄로 이어짐
//       → 단가가 나온 구간마다 기록 1건 → 같은 거래처·석재의 기존 기록이 하나뿐이면 빠진 칸을 그 기록에서 채움
import type { Currency, PriceUnit, StonePriceRecord } from './types';
import { ROUTES, THICKNESSES, VENDORS, WORK_LOCATIONS, allFinishes, isImportVendor } from './options';
import { NS, W6, productOf, finKey, normalizeWidth, repairTag, routeOf, seriesKey, todayISO } from './utils';

export interface PasteRow {
  key: string;
  stoneNumber: string;
  stoneName: string;
  thickness: string;
  finish: string;
  width: string;
  /** 보수 구분 '' / '보수' / '보수X' */
  repair: string;
  /** '' 완제 / '반제' */
  product: string;
  workLocation: string;
  route: string;
  currency: Currency;
  prices: number[];
  /** 단가 이름 (보수 | 보수X 등). prices와 같은 순서, 없으면 undefined */
  labels?: string[];
  priceUnit: PriceUnit;
  line: string; // 원문 구간
  /** 같은 조건의 기존 최신 기록 (있으면 이전 단가 비교·컬러/구분 채움) */
  prev?: StonePriceRecord;
  /** 기존 기록에서 채운 칸 이름 */
  filled: string[];
  /** 저장할지 (체크) */
  on: boolean;
  /** 정정 등 메모 */
  note: string[];
  /** 마지막 답으로 바뀐 칸 (화면 강조) */
  changed: string[];
}

export interface PasteResult {
  vendor: string;
  date: string; // 못 찾으면 ''
  rows: PasteRow[];
}

// ───── 사전 ─────
const FINISH_ALIASES: [string, string[]][] = [
  ['버너브러쉬', ['버너브러쉬', '버너 브러쉬', '버너브러시', '버너 브러시', '火烧刷', '火烧+刷', '火烧加刷', '火烧面+刷']],
  ['잔다듬 브러쉬', ['잔다듬브러쉬', '잔다듬 브러쉬', '잔다듬브러시', '잔다듬 브러시', '荔枝刷', '荔枝面+刷', '荔枝面刷', '荔枝+刷']],
  ['샌딩 브러쉬', ['샌딩브러쉬', '샌딩 브러쉬', '샌딩브러시', '샌딩 브러시', '喷砂刷', '喷砂+刷']],
  ['연마', ['연마', '폴리싱', '광택', '光面', '抛光', '镜面']],
  ['버너', ['버너', '火烧面', '火烧']],
  ['혼드', ['혼드', '호닝', '亚光', '哑光']],
  ['잔다듬', ['잔다듬', '荔枝面', '荔枝']],
  ['샌딩', ['샌딩', '喷砂']],
  ['레더', ['레더', '皮革面', '皮革']],
  ['자연면', ['자연면', '自然面', '劈开面']],
  ['무광', ['무광']],
];
const ORIGINS: [string, string[]][] = [
  ['하문', ['하문', '샤먼', '厦门', 'xiamen']],
  ['위방', ['위방', '웨이팡', '潍坊', 'weifang']],
  ['청도', ['청도', '칭다오', '青岛', 'qingdao']],
  ['연태', ['연태', '옌타이', '烟台', 'yantai']],
  ['일조', ['일조', '르자오', '日照', 'rizhao']],
];
const DESTS: [string, string[]][] = [
  ['인천', ['인천', '仁川', 'incheon']],
  ['평택', ['평택', '平泽', 'pyeongtaek']],
  ['광주', ['광주', '光州']],
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasAny = (s: string, words: string[]) => words.find((w) => s.toLowerCase().includes(w.toLowerCase()));

function vendorAliases(v: string): string[] {
  const out = [v];
  const short = v.replace(/(타일앤석재|석재|무역|스톤|상사)$/, '');
  if (short.length >= 2 && short !== v) out.push(short);
  return out;
}

// ───── 날짜 ─────
function findDate(text: string): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  let best = '';
  const ok = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y < 2100;
  const take = (y: number, m: number, d: number) => {
    if (!ok(y, m, d)) return;
    const s = `${y}-${pad(m)}-${pad(d)}`;
    if (s > best && s <= todayISO()) best = s;
  };
  for (const m of text.matchAll(/(20\d{2})\s*(?:년|[./-])\s*(\d{1,2})\s*(?:월|[./-])\s*(\d{1,2})\s*일?/g)) take(+m[1], +m[2], +m[3]);
  if (best) return best;
  const y = Number(todayISO().slice(0, 4));
  for (const m of text.matchAll(/(\d{1,2})\s*(?:월|月)\s*(\d{1,2})\s*(?:일|日|号)/g)) take(y, +m[1], +m[2]);
  return best;
}

// ───── 채팅 머리말 제거 ─────
function stripChatPrefix(line: string): { text: string; speaker: string } {
  let s = line.trim();
  let speaker = '';
  // 카톡 PC/모바일 복사: [이름] [오후 2:31] 내용
  let m = s.match(/^\[([^\]]{1,30})\]\s*\[(?:오전|오후|AM|PM)?\s*\d{1,2}:\d{2}\]\s*(.*)$/i);
  if (m) return { text: m[2], speaker: m[1] };
  // 카톡 대화 내보내기: 2026년 12월 4일 오후 2:31, 이름 : 내용  /  2026. 12. 4. 오후 2:31, 이름 : 내용
  m = s.match(/^20\d{2}\s*[년.]\s*\d{1,2}\s*[월.]\s*\d{1,2}\s*[일.]?\s*(?:오전|오후)?\s*\d{1,2}:\d{2}\s*,\s*([^:]{1,30}?)\s*:\s*(.*)$/);
  if (m) return { text: m[2], speaker: m[1] };
  // 날짜 구분선 / 시각만 있는 줄 / 위챗 「이름 14:31」 줄
  if (/^-{2,}.*-{2,}$/.test(s) || /^(?:오전|오후|AM|PM)?\s*\d{1,2}:\d{2}(?::\d{2})?$/i.test(s)) return { text: '', speaker: '' };
  m = s.match(/^([^\d\s:：$]{1,20})\s+\d{1,2}:\d{2}(?::\d{2})?$/);
  if (m) return { text: '', speaker: m[1] };
  // 「이름: 내용」 (이름에 숫자·단가 낱말이 없을 때만)
  m = s.match(/^([^\d:：$]{1,15})[:：]\s*(.+)$/);
  if (m && !/단가|가격|두께|마감|규격|경로|price|厚|价/i.test(m[1])) {
    speaker = m[1].trim();
    s = m[2];
  }
  return { text: s, speaker };
}

// ───── 구간 하나에서 정보 찾기 ─────
interface Attrs {
  stoneNumber?: string;
  stoneName?: string;
  thickness?: string;
  finish?: string;
  width?: string;
  route?: string;
  workLocation?: string;
  priceUnit?: PriceUnit;
  currency?: Currency;
  prices?: number[];
}

interface Dict {
  names: string[]; // 긴 것부터
  numToName: Map<string, Set<string>>;
  nameToNum: Map<string, Set<string>>;
  numbers: Set<string>;
  finishes: [string, string[]][];
}

function buildDict(records: StonePriceRecord[]): Dict {
  const numToName = new Map<string, Set<string>>();
  const nameToNum = new Map<string, Set<string>>();
  for (const r of records) {
    const no = r.stoneNumber.trim();
    const name = r.stoneName.trim();
    if (no && name) {
      if (!numToName.has(no)) numToName.set(no, new Set());
      numToName.get(no)!.add(name);
      if (!nameToNum.has(name)) nameToNum.set(name, new Set());
      nameToNum.get(name)!.add(no);
    }
  }
  const names = [...new Set(records.map((r) => r.stoneName.trim()).filter((n) => n.length >= 2))].sort((a, b) => b.length - a.length);
  const numbers = new Set(records.map((r) => r.stoneNumber.trim()).filter(Boolean));
  const custom = allFinishes()
    .filter((f) => !FINISH_ALIASES.some(([k]) => k === f))
    .map((f) => [f, [f]] as [string, string[]]);
  const finishes = [...FINISH_ALIASES, ...custom];
  return { names, numToName, nameToNum, numbers, finishes };
}

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const CORRECTION = /写错|错了|更正|改为|改成|应该是|应为|정정|잘못|수정/;

function extract(seg: string, dict: Dict): Attrs {
  const a: Attrs = {};
  let s = ' ' + seg + ' ';
  const cut = (m: RegExpMatchArray | null) => {
    if (m) s = s.replace(m[0], ' ');
  };

  // 단가 (먼저 찾아서 지움: 숫자가 두께·석번으로 잘못 읽히지 않게)
  const prices: number[] = [];
  let currency: Currency | undefined;
  const usdRes = [
    new RegExp(String.raw`(?:\$|us\$|usd)\s*` + NUM + String.raw`((?:\s*\/\s*\$?\s*\d+(?:\.\d+)?)*)`, 'i'),
    new RegExp(NUM + String.raw`((?:\s*\/\s*\d+(?:\.\d+)?)*)\s*(?:\$|불|달러|usd|美金|美元|刀)`, 'i'),
  ];
  for (let guard = 0; guard < 6; guard++) {
    const m = usdRes.map((re) => s.match(re)).find(Boolean);
    if (!m) break;
    prices.push(Number(m[1]), ...(m[2] ? (m[2].match(/\d+(?:\.\d+)?/g) ?? []).map(Number) : []));
    currency = 'USD';
    cut(m);
  }
  if (!prices.length) {
    for (let guard = 0; guard < 6; guard++) {
      const man = s.match(new RegExp(NUM + String.raw`\s*만\s*원?`));
      const won = s.match(/(\d{3,})\s*(?:원|₩|krw)/i) || s.match(/(?:₩|krw)\s*(\d{3,})/i);
      if (man) {
        prices.push(Math.round(Number(man[1]) * 10000));
        cut(man);
      } else if (won) {
        prices.push(Number(won[1]));
        cut(won);
      } else break;
      currency = 'KRW';
    }
  }
  if (!prices.length) {
    // 「단가 13.5」 「13.5/헤베」처럼 통화 표시 없는 단가
    const m = s.match(new RegExp(String.raw`(?:단가|가격|价格|单价|price)\s*[:：=]?\s*` + NUM, 'i')) || s.match(new RegExp(NUM + String.raw`\s*\/\s*(?:헤베|m2|평방|平方|平米|㎡)`, 'i'));
    if (m) {
      const v = Number(m[1]);
      prices.push(v);
      currency = v >= 1000 ? 'KRW' : 'USD';
      cut(m);
    }
  }
  if (prices.length) {
    a.prices = prices;
    a.currency = currency;
  }

  // 단위
  if (/헤베|m2|㎡|평방|平方|平米|sqm/i.test(s)) a.priceUnit = 'M2';
  else if (/미터당|\/\s*m(?![a-z0-9])|m당|每米|延米|\/\s*米/i.test(s)) a.priceUnit = 'M';
  else if (/개당|\/\s*개|장당|\/\s*ea\b|片|块/i.test(s)) a.priceUnit = 'EA';
  else if (/파렛트|팔레트|pallet|plt|托/i.test(s)) a.priceUnit = 'PALLET';

  // 두께
  let m = s.match(new RegExp(NUM + String.raw`\s*[-~]\s*` + NUM + String.raw`\s*(?:t|mm|미리|㎜)(?![a-z])`, 'i'));
  if (m) {
    a.thickness = `${m[1]}-${m[2]}T`;
    cut(m);
  } else if ((m = s.match(new RegExp(String.raw`(?:厚|두께)?\s*` + NUM + String.raw`\s*(?:t|mm|㎜|미리|毫米|毫)(?![a-z])`, 'i')))) {
    if (+m[1] >= 5 && +m[1] <= 300) a.thickness = `${+m[1]}T`;
    cut(m);
  } else if ((m = s.match(new RegExp(String.raw`(?:厚|두께)?\s*` + NUM + String.raw`\s*(?:cm|㎝|公分|厘米|厘|센치|센티|센티미터)`, 'i')))) {
    const v = Math.round(Number(m[1]) * 10);
    if (v >= 5 && v <= 300) a.thickness = `${v}T`;
    cut(m);
  }

  // 폭 (W)
  if ((m = s.match(/(?:^|[^a-z])w\s*(\d{3,4})(?!\d)/i) || s.match(/(\d{3,4})\s*(?:w(?![a-z])|폭|宽)/i) || s.match(/宽\s*(\d{3,4})/))) {
    a.width = m[1] + 'W';
    cut(m);
  } else if ((m = s.match(/(\d{3,4})\s*(?:각|角)/))) {
    a.width = m[1] + '각';
    cut(m);
  }

  // 마감 (긴 이름부터, 여러 개면 「/」)
  const fin: string[] = [];
  for (const [name, words] of dict.finishes) {
    const w = [...words].sort((x, y) => y.length - x.length).find((x) => s.includes(x));
    if (w) {
      if (!fin.includes(name)) fin.push(name);
      s = s.split(w).join(' ');
    }
  }
  if (fin.length) a.finish = fin.join('/');

  // 운송 경로 / 작업지
  const o = ORIGINS.find(([, ws]) => hasAny(s, ws));
  const d = DESTS.find(([, ws]) => hasAny(s, ws));
  if (o && d) a.route = `${o[0]}-${d[0]}`;
  if (/내주/.test(s)) a.workLocation = '내주(청도)';
  else if (/산지/.test(s)) a.workLocation = '산지';
  else if (/국내\s*(?:가공|작업)/.test(s)) a.workLocation = '국내';
  else if (o && !d && /가공|작업|加工/.test(s)) a.workLocation = o[0] === '청도' ? '내주(청도)' : o[0] === '하문' ? '하문' : '';
  if (a.workLocation === '') delete a.workLocation;

  // 석종이름 (기존 기록에 있는 이름, 긴 것부터)
  const name = dict.names.find((n) => s.includes(n));
  if (name) {
    a.stoneName = name;
    s = s.split(name).join(' ');
  }
  // 석번: 기존 석번 / G654 / 구간 맨 앞 3~4자리 숫자
  const nums = [...s.matchAll(/(?:^|[^\d.$a-z])([gG]?)(\d{3,4})(?![\d.%]|\s*(?:t|mm|w|폭|원|만|개|장|m|cm|kg|톤|평|\$))/gi)];
  for (const n of nums) {
    const no = n[2];
    const atStart = s.trim().startsWith(n[1] + no);
    if (dict.numbers.has(no) || n[1] || atStart) {
      a.stoneNumber = no;
      s = s.replace(n[1] + no, ' ');
      break;
    }
  }
  // 새 석재: 석번 바로 뒤 한글 낱말을 이름으로
  if (a.stoneNumber && !a.stoneName) {
    const after = seg.split(a.stoneNumber)[1] ?? '';
    const w = after.match(/^\s*([가-힣]{2,8})/);
    if (w && !dict.finishes.some(([, ws]) => ws.some((x) => w[1].startsWith(x))) && !/^(단가|가격|두께|마감|헤베|미터|산지|내주|국내|하문|청도)/.test(w[1])) a.stoneName = w[1];
  }
  if (a.stoneNumber && !a.stoneName) {
    const set = dict.numToName.get(a.stoneNumber);
    if (set?.size === 1) a.stoneName = [...set][0];
  }
  if (a.stoneName && !a.stoneNumber) {
    const set = dict.nameToNum.get(a.stoneName);
    if (set?.size === 1) a.stoneNumber = [...set][0];
  }
  return a;
}

// ───── 전체 ─────
export function parsePaste(raw: string, records: StonePriceRecord[]): PasteResult {
  const text = raw.normalize('NFKC').replace(/\r/g, '');
  const dict = buildDict(records);
  const date = findDate(text);

  // 거래처: 본문·말한 사람 이름에서 가장 많이 나온 것
  const vendorNames = [...new Set([...VENDORS, ...records.map((r) => r.vendor.trim()).filter(Boolean)])];
  const score = new Map<string, number>();
  const lines = text.split('\n');
  const body: string[] = [];
  for (const line of lines) {
    const { text: t, speaker } = stripChatPrefix(line);
    for (const v of vendorNames) {
      const hit = vendorAliases(v).some((al) => (speaker && speaker.includes(al)) || t.includes(al));
      if (hit) score.set(v, (score.get(v) ?? 0) + (speaker ? 2 : 1));
    }
    if (t.trim()) body.push(t);
  }
  const vendor = [...score.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';

  // 구간 나누기: 줄 → 쉼표·세미콜론 (숫자 천 단위 쉼표는 먼저 없앰)
  const segs: string[] = [];
  for (let line of body) {
    let prev = '';
    while (prev !== line) {
      prev = line;
      line = line.replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
    }
    for (const vName of vendorNames) for (const al of vendorAliases(vName)) line = line.split(al).join(' ');
    // 정정 문장(「G602 写错了，应该是 $12.8」)은 쉼표로 나누지 않음
    const parts = CORRECTION.test(line) ? line.split(/[;；]|\s\|\s/) : line.split(/[,;，；]|\s\|\s/);
    segs.push(...parts.map((x) => x.trim()).filter(Boolean));
  }

  const rows: PasteRow[] = [];
  let ctx: Attrs = {};
  for (const seg of segs) {
    const a = extract(seg, dict);
    const newStone = (a.stoneNumber && a.stoneNumber !== ctx.stoneNumber) || (a.stoneName && a.stoneName !== ctx.stoneName);
    // 정정: 「写错了 G602 应该是 $12.8」 「602 단가 정정 12.8」 → 앞서 나온 같은 품목의 단가만 바꿈
    if (a.prices?.length && CORRECTION.test(seg)) {
      const hit = [...rows].reverse().find(
        (r) =>
          (a.stoneNumber ? r.stoneNumber === a.stoneNumber : a.stoneName ? r.stoneName === a.stoneName : true) &&
          (!a.thickness || r.thickness === a.thickness) &&
          (!a.finish || r.finish === a.finish),
      );
      if (hit) {
        const before = hit.prices.join('/');
        hit.prices = a.prices;
        if (a.currency) hit.currency = a.currency;
        hit.note.push(`단가 정정 ${before} → ${a.prices.join('/')}`);
        continue;
      }
    }
    // 단가·석재 없이 경로·작업지·단위만 있는 줄 (「厦门到仁川」 「전부 산지 가공」) → 앞서 나온 품목 중 빈 칸에도 적용
    if (!a.prices?.length && !a.stoneNumber && !a.stoneName && rows.length) {
      for (const r of rows) {
        if (a.route && !r.route) r.route = a.route;
        if (a.workLocation && !r.workLocation) r.workLocation = a.workLocation;
      }
    }
    if (newStone) ctx = { route: ctx.route, workLocation: ctx.workLocation, priceUnit: ctx.priceUnit, currency: ctx.currency };
    const { prices, ...rest } = a;
    ctx = { ...ctx, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v)) };
    if (!prices?.length) continue;
    const currency: Currency = a.currency ?? ctx.currency ?? 'USD';
    rows.push({
      key: 'p' + rows.length,
      stoneNumber: ctx.stoneNumber ?? '',
      stoneName: ctx.stoneName ?? '',
      thickness: a.thickness ?? ctx.thickness ?? '',
      finish: a.finish ?? ctx.finish ?? '',
      width: a.width ?? ctx.width ?? '',
      repair: '',
      // 반제 / 반제품 / 半成品 / 毛板 → 반제
      product: /반제|半成品|毛板/.test(seg) ? '반제' : '',
      workLocation: ctx.workLocation ?? '',
      route: ctx.route ?? '',
      currency,
      prices,
      priceUnit: a.priceUnit ?? ctx.priceUnit ?? 'M2',
      line: seg,
      filled: [],
      on: true,
      note: [],
      changed: [],
    });
  }

  // 같은 내용 중복 제거
  const seen = new Set<string>();
  const uniq = rows.filter((r) => {
    const k = [r.stoneNumber, r.stoneName, r.thickness, r.finish, r.width, r.product, r.route, r.prices.join('/')].join('|');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { vendor, date, rows: splitRepairRows(uniq).map((r) => withHamunRoute(fillFromExisting(r, vendor, records))) };
}

/** 작업지 하문인데 경로가 비면 하문-인천 */
export function withHamunRoute<T extends { workLocation: string; route: string }>(r: T): T {
  const route = routeOf(r);
  return route === r.route ? r : { ...r, route };
}

/**
 * 원문 줄의 「보수 / 보수x(무보수)」 → 한 행의 단가 이름(labels). 「보수 $17.5 / 보수x $18.5」 → 단가 [17.5, 18.5], 이름 [보수, 보수X].
 * 석종이름 끝에 붙은 「보수/보수x」 꼬리는 뗌.
 */
function splitRepairRows(rows: PasteRow[]): PasteRow[] {
  const out: PasteRow[] = [];
  for (const r of rows) {
    const tags = [...new Set([...r.line.matchAll(/무보수|보수\s*[xX×]|보수/g)].map((m) => repairTag(m[0])))];
    const name = r.stoneName.replace(/\s*(무보수|보수\s*[xX×]?)(\s*\/\s*(무보수|보수\s*[xX×]?))*\s*$/, '').trim() || r.stoneName;
    if (!tags.length) out.push(r);
    else out.push({ ...r, stoneName: name, repair: '', labels: tags.length === r.prices.length ? tags : r.prices.length === 1 ? [tags[0]] : undefined });
  }
  return out;
}

const FILL_FIELDS = ['thickness', 'finish', 'width', 'repair', 'workLocation', 'route'] as const;
const FILL_LABEL: Record<string, string> = { thickness: '두께', finish: '마감', width: 'W', repair: '보수', workLocation: '작업지', route: '경로' };

/** 같은 거래처·석재의 기존 최신 기록 중 조건이 맞는 게 하나뿐이면 빠진 칸을 채움 */
export function fillFromExisting(row: PasteRow, vendor: string, records: StonePriceRecord[]): PasteRow {
  const r = { ...row, filled: [] as string[], prev: undefined as StonePriceRecord | undefined };
  if (!vendor || (!r.stoneNumber && !r.stoneName)) return r;
  const latest = new Map<string, StonePriceRecord>();
  for (const rec of records) {
    const k = seriesKey(rec) + '|' + W6(rec); // 규격별 최신 (다른 규격 단가와 비교하지 않음)
    const cur = latest.get(k);
    if (!cur || rec.date > cur.date || (rec.date === cur.date && rec.updatedAt > cur.updatedAt)) latest.set(k, rec);
  }
  const cands = [...latest.values()].filter(
    (c) =>
      c.vendor.trim() === vendor &&
      (r.stoneNumber ? c.stoneNumber.trim() === r.stoneNumber : true) &&
      (r.stoneName ? NS(c.stoneName) === NS(r.stoneName) : true) &&
      c.currency === r.currency &&
      c.priceUnit === r.priceUnit &&
      productOf(c) === (r.product === '반제' ? '반제' : '') &&
      FILL_FIELDS.every((f) =>
        f === 'width' ? !r.width || W6(c) === normalizeWidth(r.width) : !r[f] || !c[f] || (f === 'finish' ? finKey(c.finish) === finKey(r.finish) : String(c[f]).trim() === r[f]),
      ),
  );
  // 규격을 안 썼으면 기본 규격(600W) 기록을 우선
  if (cands.length > 1 && !r.width) {
    const base = cands.filter((c) => W6(c) === '600W');
    if (base.length === 1) cands.splice(0, cands.length, ...base);
  }
  if (cands.length !== 1) return r;
  const c = cands[0];
  for (const f of FILL_FIELDS) {
    if (!r[f] && c[f]) {
      r[f] = String(c[f]).trim();
      r.filled.push(FILL_LABEL[f]);
    }
  }
  if (!r.stoneNumber && c.stoneNumber) r.stoneNumber = c.stoneNumber.trim();
  if (!r.stoneName && c.stoneName) r.stoneName = c.stoneName.trim();
  r.prev = c;
  return r;
}

export const PASTE_EXAMPLE = `[신영석재] [오후 2:31] 사장님 12월 단가 보내드립니다
[신영석재] [오후 2:31] 602 포천석 20T $8.9, 30T $10.2 (산지)
[신영석재] [오후 2:32] 303 후산 거창석 30T 내주 위방-평택 13.8불/헤베
[신영석재] [오후 2:33] 654 진주회 버너 3cm 600W 12.5$`;


// ───── 대화로 고치기 (AI 없이 규칙) ─────

export type Field = 'vendor' | 'stone' | 'thickness' | 'finish' | 'width' | 'workLocation' | 'route' | 'price';

export interface Draft {
  vendor: string;
  date: string;
  dateGuessed: boolean;
  rows: PasteRow[];
  /** 이미 물어봤거나 「모름」으로 넘긴 칸 */
  asked: Field[];
}

export interface Question {
  field: Field;
  text: string;
  keys: string[]; // 대상 품목
  chips: string[];
}

export const FIELD_LABEL: Record<Field, string> = {
  vendor: '거래처',
  stone: '석재',
  thickness: '두께',
  finish: '마감',
  width: 'W',
  workLocation: '작업지',
  route: '경로',
  price: '단가',
};

/** 품목 번호 (1부터) 목록을 「1·2번」으로 */
function numsLabel(draft: Draft, keys: string[]): string {
  const nums = keys.map((k) => draft.rows.findIndex((r) => r.key === k) + 1).filter((n) => n > 0);
  if (nums.length && nums.length === draft.rows.filter((r) => r.on).length && nums.length > 1) return '모든 품목';
  return nums.join('·') + '번';
}

function isMissing(r: PasteRow, f: Field): boolean {
  if (f === 'stone') return !r.stoneNumber && !r.stoneName;
  if (f === 'price') return !r.prices.length;
  if (f === 'vendor') return false;
  return !r[f];
}

export function newDraft(res: PasteResult): Draft {
  return { vendor: res.vendor, date: res.date || todayISO(), dateGuessed: !res.date, rows: res.rows, asked: [] };
}

/** 다음에 물어볼 것 (거래처 → 석재 → 두께 → 마감 → 경로). 없으면 null */
export function nextQuestion(draft: Draft, vendorChips: string[], finishChips: string[]): Question | null {
  const on = draft.rows.filter((r) => r.on);
  if (!on.length) return null;
  if (!draft.vendor && !draft.asked.includes('vendor')) return { field: 'vendor', text: '어느 거래처 단가예요?', keys: [], chips: vendorChips };
  const ask = (field: Field, text: (n: string) => string, chips: string[], rows = on): Question | null => {
    if (draft.asked.includes(field)) return null;
    const miss = rows.filter((r) => isMissing(r, field));
    if (!miss.length) return null;
    const keys = miss.map((r) => r.key);
    return { field, text: text(numsLabel(draft, keys)), keys, chips };
  };
  return (
    ask('stone', (n) => `${n} 품목은 석번·석종을 못 찾았어요. 알려주세요. (예: 「${n === '모든 품목' ? '1번' : n}은 654 진주회」)`, []) ??
    ask('thickness', (n) => `${n} 두께는요?`, [...THICKNESSES, '모름']) ??
    ask('finish', (n) => `${n} 마감은요?`, [...finishChips, '모름']) ??
    ask('route', (n) => `${n} 운송 경로는요? (수입 달러 단가)`, [...ROUTES, '모름'], on.filter((r) => r.currency === 'USD' && (!draft.vendor || isImportVendor(draft.vendor)))) ??
    ask('workLocation', (n) => `${n} 작업지(가공지)는요?`, [...WORK_LOCATIONS, '모름'])
  );
}

const KOR_ORD: [RegExp, number][] = [
  [/첫\s*번\s*째|첫째|첫\s*번/, 1],
  [/두\s*번\s*째|둘째/, 2],
  [/세\s*번\s*째|셋째/, 3],
  [/네\s*번\s*째|넷째/, 4],
  [/다섯\s*번\s*째|다섯째/, 5],
  [/여섯\s*번\s*째|여섯째/, 6],
];

interface Target {
  idx: number[] | null; // null = 지정 없음
  rest: boolean; // 「나머지」
  text: string; // 대상 낱말을 지운 나머지
}

function findTargets(clause: string, n: number): Target {
  let t = clause;
  let idx: number[] | null = null;
  const add = (i: number) => {
    if (i >= 1 && i <= n) (idx ??= []).includes(i - 1) || idx!.push(i - 1);
  };
  const all = t.match(/(둘\s*다|셋\s*다|넷\s*다|모두|전부|전체|모든\s*(?:품목|거|것)?|다들|(?:^|\s)다(?=\s|$))/);
  if (all) {
    idx = Array.from({ length: n }, (_, i) => i);
    t = t.replace(all[0], ' ');
  }
  // 「1번」 「1, 2번」 「1·3번」 「1~3번」 「2번째」
  for (const m of t.matchAll(/((?:\d{1,2}\s*(?:[·,~\-]|와|과|및|이랑|랑|하고)?\s*)+)번\s*(?:째)?/g)) {
    const body = m[1];
    const range = body.match(/(\d{1,2})\s*[~\-]\s*(\d{1,2})/);
    if (range) for (let i = +range[1]; i <= +range[2]; i++) add(i);
    for (const d of body.match(/\d{1,2}/g) ?? []) add(+d);
    t = t.replace(m[0], ' ');
  }
  for (const [re, i] of KOR_ORD) {
    const m = t.match(re);
    if (m) {
      add(i);
      t = t.replace(m[0], ' ');
    }
  }
  const last = t.match(/마지막(?:\s*(?:거|것|품목))?/);
  if (last) {
    add(n);
    t = t.replace(last[0], ' ');
  }
  const rest = /나머지/.test(t);
  t = t.replace(/나머지(?:\s*(?:는|은|도))?/, ' ');
  return { idx, rest, text: t };
}

/** 답 하나를 적용. 바뀐 내용을 한국어로 돌려줌 */
export function applyReply(raw: string, draft: Draft, focus: Question | null, records: StonePriceRecord[], vendorNames: string[]): { draft: Draft; reply: string } {
  const d: Draft = { ...draft, asked: [...draft.asked], rows: draft.rows.map((r) => ({ ...r, prices: [...r.prices], note: [...r.note], changed: [] })) };
  const dict = buildDict(records);
  const n = d.rows.length;
  const said: string[] = [];
  const info: string[] = [];
  let text = raw.normalize('NFKC').trim();
  let understood = false;

  // 거래처
  const vendorHit = vendorNames
    .flatMap((v) => vendorAliases(v).map((al) => [v, al] as const))
    .sort((a, b) => b[1].length - a[1].length)
    .find(([, al]) => text.includes(al));
  if (vendorHit) {
    const changed = d.vendor !== vendorHit[0];
    d.vendor = vendorHit[0];
    text = text.split(vendorHit[1]).join(' ');
    understood = true;
    if (changed) {
      said.push(`거래처 ${d.vendor}`);
      // 거래처를 알면 같은 석재의 기존 기록에서 빈 칸을 채움
      d.rows = d.rows.map((r) => {
        const f = fillFromExisting(r, d.vendor, records);
        if (f.filled.length) said.push(`${d.rows.indexOf(r) + 1}번 ${f.filled.join('·')}은 기존 기록에서 채움`);
        return { ...f, filled: [...new Set([...r.filled, ...f.filled])], changed: f.filled.length ? ['filled'] : [] };
      });
    }
  } else if (focus?.field === 'vendor' && !/모름|몰라|넘어|패스|건너/.test(text) && text.length <= 15 && !/\d/.test(text)) {
    // 목록에 없는 새 거래처
    d.vendor = text.replace(/(?:이에요|예요|이야|입니다|요|야)$/, '').trim();
    said.push(`거래처 ${d.vendor}`);
    text = '';
    understood = true;
  }

  // 날짜
  if (/오늘/.test(text)) {
    d.date = todayISO();
    d.dateGuessed = false;
    said.push(`날짜 ${d.date}`);
    text = text.replace(/오늘/, ' ');
    understood = true;
  } else if (/어제/.test(text)) {
    const y = new Date(todayISO() + 'T00:00:00');
    y.setDate(y.getDate() - 1);
    d.date = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
    d.dateGuessed = false;
    said.push(`날짜 ${d.date}`);
    text = text.replace(/어제/, ' ');
    understood = true;
  } else {
    const found = findDate(text);
    if (found) {
      d.date = found;
      d.dateGuessed = false;
      said.push(`날짜 ${found}`);
      text = text.replace(/(20\d{2}\s*(?:년|[./-])\s*)?\d{1,2}\s*(?:월|月|[./-])\s*\d{1,2}\s*(?:일|日|号)?/, ' ');
      understood = true;
    }
  }

  // 구간 나누기: 「~고 / ~이고 / ~며」, 쉼표(「1, 2번」은 유지), 마침표, 그리고
  const clauses = text
    .replace(/(\d)\.(\d)/g, '$1\u0000$2')
    // 「1, 2번」의 쉼표는 나누지 않게 「1·2번」으로
    .replace(/(\d{1,2})\s*,\s*(?=\d{1,2}\s*(?:[,·]\s*\d{1,2}\s*)*번)/g, '$1·')
    .replace(/(이고|하고|이며|고|며)(?=\s|$)/g, '\n')
    .split(/[\n;.!?,]|그리고|그리구/)
    .map((c) => c.replace(/\u0000/g, '.').trim())
    .filter(Boolean);

  const touched = new Set<number>();
  const changes = new Map<number, string[]>();
  const note = (i: number, s: string) => {
    if (!changes.has(i)) changes.set(i, []);
    changes.get(i)!.push(s);
  };

  for (const clause of clauses) {
    const tg = findTargets(clause, n);
    let body = tg.text;
    let idx = tg.idx;
    if (tg.rest) idx = d.rows.map((_, i) => i).filter((i) => !touched.has(i));

    // 석재로 품목 지정: 「602는 연마」 (번호로 지정했거나 석재를 묻는 중이면 석재는 값)
    let stoneVal: { stoneNumber?: string; stoneName?: string } | null = null;
    const ex0 = extract(body, dict);
    if (ex0.stoneNumber || ex0.stoneName) {
      const match = d.rows
        .map((r, i) => ((ex0.stoneNumber && r.stoneNumber === ex0.stoneNumber) || (!ex0.stoneNumber && ex0.stoneName && r.stoneName === ex0.stoneName) ? i : -1))
        .filter((i) => i >= 0);
      if (!idx && match.length && focus?.field !== 'stone') {
        idx = match;
        if (ex0.stoneNumber) body = body.replace(new RegExp(String.raw`[gG]?` + esc(ex0.stoneNumber)), ' ');
        if (ex0.stoneName) body = body.split(ex0.stoneName).join(' ');
      } else stoneVal = { stoneNumber: ex0.stoneNumber, stoneName: ex0.stoneName };
    }

    // 명령: 빼기 / 다시 넣기 / 모름
    if (/빼|제외|삭제|지워|필요\s*없|안\s*넣/.test(body)) {
      for (const i of idx ?? []) {
        d.rows[i].on = false;
        d.rows[i].changed.push('on');
        note(i, '저장에서 뺌');
        touched.add(i);
      }
      if (idx?.length) understood = true;
      continue;
    }
    if (/다시\s*넣|포함|살려|넣어/.test(body) && idx?.length) {
      for (const i of idx) {
        d.rows[i].on = true;
        d.rows[i].changed.push('on');
        note(i, '다시 넣음');
        touched.add(i);
      }
      understood = true;
      continue;
    }
    if (/모름|몰라|모르|없어|없음|넘어가|패스|건너|나중에/.test(body) && !focus) {
      info.push('지금은 물어본 게 없어요. 고칠 게 있으면 「2번은 연마」처럼 말해 주세요.');
      understood = true;
      continue;
    }
    if (/모름|몰라|모르|없어|없음|넘어가|패스|건너|나중에/.test(body) && focus) {
      if (!d.asked.includes(focus.field)) d.asked.push(focus.field);
      said.push(`${FIELD_LABEL[focus.field]}은 비워둠`);
      understood = true;
      continue;
    }

    // 값 읽기
    let prep = body
      .replace(/두께\s*(?:는|은|가)?\s*(\d{2,3})(?!\s*(?:t|mm|cm|\d))/i, '$1T')
      .replace(/(?:단가|가격)\s*(?:는|은|가)?\s*(\d+(?:\.\d+)?)(?!\s*(?:\$|불|달러|원|만))/, (_m, v) => (Number(v) >= 1000 ? `${v}원` : `$${v}`));
    if (focus?.field === 'thickness' && !/t|mm|cm|㎜|미리|센/i.test(prep)) prep = prep.replace(/(?:^|\s)(\d{2,3})(?=\s|$|[가-힣])/, ' $1T');
    if (focus?.field === 'price' && /^\s*\d+(?:\.\d+)?\s*$/.test(prep)) prep = (Number(prep) >= 1000 ? prep + '원' : '$' + prep.trim());
    const ex = extract(prep, dict);
    const set: Partial<Record<Field, string>> = {};
    if (ex.thickness) set.thickness = ex.thickness;
    if (ex.finish) set.finish = ex.finish;
    if (ex.width) set.width = ex.width;
    if (ex.route) set.route = ex.route;
    if (ex.workLocation) set.workLocation = ex.workLocation;
    if (stoneVal && (focus?.field === 'stone' || tg.idx)) set.stone = [stoneVal.stoneNumber, stoneVal.stoneName].filter(Boolean).join(' ');
    // 「위방-평택」처럼 목록의 경로를 그대로 말한 경우
    const routeWord = ROUTES.find((r) => prep.replace(/\s/g, '').includes(r));
    if (routeWord) set.route = routeWord;
    const hasPrice = !!ex.prices?.length;
    if (!Object.keys(set).length && !hasPrice && !ex.priceUnit) continue;

    // 대상 품목 정하기: 지정 > 질문 대상 > 그 칸이 빈 품목 > 품목이 하나면 그것
    if (!idx) {
      const f = (Object.keys(set)[0] as Field | undefined) ?? (hasPrice ? 'price' : undefined);
      if (focus && f === focus.field && focus.keys.length) idx = focus.keys.map((k) => d.rows.findIndex((r) => r.key === k)).filter((i) => i >= 0);
      else if (f) {
        const miss = d.rows.map((r, i) => (r.on && isMissing(r, f) ? i : -1)).filter((i) => i >= 0);
        idx = miss.length ? miss : d.rows.filter((r) => r.on).length === 1 ? [d.rows.findIndex((r) => r.on)] : null;
      }
    }
    if (!idx?.length) {
      info.push(`「${clause}」은 몇 번 품목인지 같이 알려주세요. (예: 「1번은 ${clause}」)`);
      understood = true;
      continue;
    }
    understood = true;
    for (const i of idx) {
      const r = d.rows[i];
      touched.add(i);
      for (const [f, v] of Object.entries(set) as [Field, string][]) {
        if (f === 'stone') {
          if (stoneVal?.stoneNumber) r.stoneNumber = stoneVal.stoneNumber;
          if (stoneVal?.stoneName) r.stoneName = stoneVal.stoneName;
          r.changed.push('stone');
          note(i, `석재 ${v}`);
        } else if (f !== 'vendor' && f !== 'price') {
          if (r[f] === v) continue;
          r[f] = v;
          r.changed.push(f);
          note(i, `${FIELD_LABEL[f]} ${v}`);
        }
      }
      if (hasPrice) {
        const before = r.prices.join('/');
        r.prices = ex.prices!;
        if (ex.currency) r.currency = ex.currency;
        if (before && before !== r.prices.join('/')) r.note.push(`단가 정정 ${before} → ${r.prices.join('/')}`);
        r.changed.push('price');
        note(i, `단가 ${r.prices.map((p) => (r.currency === 'USD' ? '$' + p : p.toLocaleString('ko-KR') + '원')).join('/')}`);
      }
      if (ex.priceUnit && ex.priceUnit !== r.priceUnit) {
        r.priceUnit = ex.priceUnit;
        r.changed.push('price');
      }
    }
  }

  for (const [i, list] of [...changes.entries()].sort((a, b) => a[0] - b[0])) said.push(`${i + 1}번 ${list.join(', ')}`);
  if (!understood) {
    return {
      draft,
      reply: '잘 못 알아들었어요. 이렇게 말해 주세요.\n· 「둘 다 30T」 「두 번째만 연마」\n· 「1번은 654 진주회」 「2번 빼줘」\n· 「거래처는 화암석재」 「경로 위방-평택」 · 모르면 「모름」',
    };
  }
  const lines = [...(said.length ? ['이렇게 정리했어요.', ...said.map((x) => '· ' + x)] : info.length ? [] : ['바뀐 건 없어요. (이미 같은 값이에요)']), ...info];
  d.rows = d.rows.map(withHamunRoute);
  return { draft: d, reply: lines.join('\n') };
}

/** 저장 가능한 품목인지 (거래처·석재·단가) */
export function rowProblem(draft: Draft, r: PasteRow): string {
  if (!draft.vendor) return '거래처 없음';
  if (!r.stoneNumber && !r.stoneName) return '석재 없음';
  if (!r.prices.length) return '단가 없음';
  return '';
}
