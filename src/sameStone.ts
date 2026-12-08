// 같은 돌 확인 (2026-12-08 사용자 확정)
// 저장할 때 입력한 석종이름(띄어쓰기 무시)이 기존 기록에 없으면, 비슷한 기존 이름을 최대 3개까지 하나씩 물어봄.
// 「같은 돌」 → 기존 이름(석번이 비었으면 석번도)으로 바꿔 저장해서 한 카드로 묶임. 「다른 돌」 → 입력한 그대로.
import type { StonePriceRecord } from './types';
import { NS } from './utils';
import { confirmDialog } from './components/Dialog';

/** 비교용 이름: 띄어쓰기·맨 앞 「(구)」 같은 괄호 접두어·괄호·점·쉼표·하이픈·슬래시 제거 */
function cleanName(x: string): string {
  return NS(x)
    .replace(/^[(（[][^)）\]]*[)）\]]/, '')
    .replace(/[()（）[\]·.,\-_/]/g, '');
}
/** 앞 두 글자가 같거나, 한쪽이 다른 쪽을 포함 */
function similar(a: string, b: string): boolean {
  const x = cleanName(a);
  const y = cleanName(b);
  return x.length >= 2 && y.length >= 2 && (x.slice(0, 2) === y.slice(0, 2) || x.includes(y) || y.includes(x));
}

/** list의 stoneName/stoneNumber를 확인 결과대로 바꿈. 같은 이름은 한 번만 물어봄 */
export async function confirmSameStone(list: { stoneName: string; stoneNumber: string }[], existing: StonePriceRecord[]): Promise<void> {
  const asked = new Map<string, StonePriceRecord | null>();
  for (const r of list) {
    const nm = NS(r.stoneName);
    if (!nm) continue;
    let hit: StonePriceRecord | null | undefined = asked.get(nm);
    if (hit === undefined) {
      hit = null;
      if (!existing.some((x) => NS(x.stoneName) === nm)) {
        // 이름(띄어쓰기 무시)별로 가장 최근 기록 하나씩, 최근 견적일 순 최대 3개
        const byName = new Map<string, StonePriceRecord>();
        for (const x of [...existing].filter((x) => similar(x.stoneName, r.stoneName)).sort((a, b) => b.date.localeCompare(a.date))) {
          const k = NS(x.stoneName);
          if (!byName.has(k)) byName.set(k, x);
        }
        for (const c of [...byName.values()].slice(0, 3)) {
          const label = [c.stoneNumber, c.stoneName].map((v) => String(v ?? '').trim()).filter(Boolean).join(' ');
          const same = await confirmDialog(`입력한 「${r.stoneName.trim()}」 과(와) 기존 「${label}」 가 같은 돌인가요?\n같은 돌이면 기존 이름으로 저장해서 한 카드로 묶어요.`, {
            title: '같은 돌인지 확인',
            okText: '같은 돌',
            cancelText: '다른 돌',
          });
          if (same) {
            hit = c;
            break;
          }
        }
      }
      asked.set(nm, hit);
    }
    if (hit) {
      r.stoneName = hit.stoneName.trim();
      if (!r.stoneNumber.trim() && hit.stoneNumber.trim()) r.stoneNumber = hit.stoneNumber.trim();
    }
  }
}
