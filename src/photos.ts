// 석재 사진첩 (2026-12-09): 이 기기 IndexedDB에만 저장. 서버 없음.
import { db } from './db';
import type { StonePhoto } from './types';
import { uuid } from './utils';

/** 사진을 줄여서 JPEG로. 긴 변 max px */
async function shrink(file: Blob, max: number, quality: number): Promise<{ blob: Blob; w: number; h: number }> {
  let src: CanvasImageSource & { width: number; height: number };
  let close = () => {};
  try {
    const bmp = await createImageBitmap(file);
    src = bmp;
    close = () => bmp.close();
  } catch {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    src = img;
    close = () => URL.revokeObjectURL(url);
  }
  const scale = Math.min(1, max / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(src, 0, 0, w, h);
  close();
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('사진을 변환하지 못했습니다'))), 'image/jpeg', quality));
  return { blob, w, h };
}

export async function addPhotos(files: File[], stoneKey: string, stoneTitle: string, label: string): Promise<number> {
  let n = 0;
  for (const f of files) {
    const big = await shrink(f, 1600, 0.82);
    const small = await shrink(big.blob, 360, 0.75);
    const p: StonePhoto = { id: uuid(), stoneKey, stoneTitle, label: label.trim(), data: await big.blob.arrayBuffer(), thumbData: await small.blob.arrayBuffer(), w: big.w, h: big.h, createdAt: new Date().toISOString() };
    await db.photos.add(p);
    n++;
  }
  // 사파리가 오래 안 쓴 데이터를 지우지 않게 요청 (홈 화면 앱은 대부분 허용)
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* 무시 */
  }
  return n;
}

const JPG = { type: 'image/jpeg' };
const EMPTY = new Blob([], JPG);

/** 목록용 작은 사진 */
export function thumbOf(p: StonePhoto): Blob {
  return p.thumbData ? new Blob([p.thumbData], JPG) : (p.thumb ?? EMPTY);
}

/** 큰 사진. 예전 방식(Blob)으로 저장된 사진은 읽어서 ArrayBuffer로 바꿔 둠.
 *  아이폰에서 원본을 못 읽으면 null (그때는 작은 사진으로 대신) */
export async function loadBig(p: StonePhoto): Promise<Blob | null> {
  if (p.data) return new Blob([p.data], JPG);
  if (!p.blob) return null;
  try {
    const buf = await p.blob.arrayBuffer();
    if (!buf.byteLength) return null;
    await db.photos.update(p.id, { data: buf, blob: undefined });
    return new Blob([buf], JPG);
  } catch {
    return null;
  }
}

/** 사진첩을 열 때 예전 방식 사진을 조용히 새 방식으로 바꿈 (작은 사진 포함) */
export async function upgradePhotos(list: StonePhoto[]): Promise<void> {
  for (const p of list) {
    if (!p.data && p.blob) await loadBig(p);
    if (!p.thumbData && p.thumb) {
      try {
        const buf = await p.thumb.arrayBuffer();
        if (buf.byteLength) await db.photos.update(p.id, { thumbData: buf, thumb: undefined });
      } catch {
        /* 무시 */
      }
    }
  }
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '');

/** 아이폰 공유 창으로 보내기 (카톡·위챗 등). 못 하면 false */
export async function sharePhotos(list: StonePhoto[]): Promise<'ok' | 'cancel' | 'unsupported'> {
  const blobs = await Promise.all(list.map(async (p) => (await loadBig(p)) ?? thumbOf(p)));
  const files = list.map((p, i) => new File([blobs[i]], `${safe(p.stoneTitle) || '석재'}${p.label ? '_' + safe(p.label) : ''}_${i + 1}.jpg`, { type: 'image/jpeg' }));
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!nav.share || !nav.canShare?.({ files })) return 'unsupported';
  try {
    await nav.share({ files });
    return 'ok';
  } catch (e) {
    return (e as Error).name === 'AbortError' ? 'cancel' : 'unsupported';
  }
}

// ───── 사진 백업 (단가 백업과 따로: 파일이 커서) ─────

function blobToDataURL(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}
async function dataURLToBlob(u: string): Promise<Blob> {
  return (await fetch(u)).blob();
}

/** 사진 백업 파일 (JSON). 큰 문자열 하나로 만들지 않고 조각으로 */
export async function photoBackupBlob(): Promise<{ blob: Blob; count: number }> {
  const parts: string[] = ['{"app":"stone-photos","version":1,"photos":['];
  let first = true;
  let count = 0;
  for (const p of await db.photos.toArray()) {
    const { blob, thumb, data, thumbData, ...meta } = p;
    const big = (await loadBig(p)) ?? thumbOf(p);
    if (!big.size) continue;
    parts.push((first ? '' : ',') + JSON.stringify({ ...meta, data: await blobToDataURL(big) }));
    void blob;
    void data;
    void thumbData;
    first = false;
    count++;
    void thumb;
  }
  parts.push(']}');
  return { blob: new Blob(parts, { type: 'application/json' }), count };
}

/** 사진 백업 가져오기: 같은 id는 건너뜀. 가져온 장수 */
export async function importPhotoBackup(text: string): Promise<number> {
  const j = JSON.parse(text);
  if (j?.app !== 'stone-photos' || !Array.isArray(j.photos)) throw new Error('사진 백업 파일이 아닙니다.');
  const have = new Set((await db.photos.toCollection().primaryKeys()) as string[]);
  let n = 0;
  for (const x of j.photos) {
    if (!x?.id || have.has(x.id) || typeof x.data !== 'string') continue;
    const blob = await dataURLToBlob(x.data);
    const small = await shrink(blob, 360, 0.75);
    await db.photos.add({ id: x.id, stoneKey: String(x.stoneKey ?? ''), stoneTitle: String(x.stoneTitle ?? ''), label: String(x.label ?? ''), data: await blob.arrayBuffer(), thumbData: await small.blob.arrayBuffer(), w: Number(x.w) || 0, h: Number(x.h) || 0, createdAt: String(x.createdAt ?? new Date().toISOString()) });
    n++;
  }
  return n;
}
