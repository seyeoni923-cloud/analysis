const fs = require('fs');
const P = (pts) => pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ');
// 등각 석판: 윗면 중심 (cx, cy), 반폭 w, 반높이 h, 두께 t
function slab(id, cx, cy, w, h, t, kind) {
  const L = [cx - w, cy], T = [cx, cy - h], R = [cx + w, cy], B = [cx, cy + h];
  const Lb = [L[0], L[1] + t], Bb = [B[0], B[1] + t], Rb = [R[0], R[1] + t];
  const top = P([L, T, R, B]), left = P([L, B, Bb, Lb]), right = P([B, R, Rb, Bb]);
  const m = {
    black: { base: '#23262b', lf: '#17191c', rf: '#0e0f11', tex: 'url(#granDark)', gloss: 0.9, edge: 0.6 },
    grey: { base: '#9ea4ab', lf: '#7d838a', rf: '#5f656b', tex: 'url(#granGrey)', gloss: 0.18, edge: 0.7 },
    marble: { base: '#efebe4', lf: '#d6d0c6', rf: '#b9b2a7', tex: 'url(#marble)', gloss: 0.3, edge: 0.9 },
  }[kind];
  return `
  <g id="${id}">
    <clipPath id="${id}-top"><polygon points="${top}"/></clipPath>
    <clipPath id="${id}-l"><polygon points="${left}"/></clipPath>
    <clipPath id="${id}-r"><polygon points="${right}"/></clipPath>
    <!-- 옆면 (톱 자국 결) -->
    <g clip-path="url(#${id}-l)"><rect x="${cx - w - 2}" y="${cy - 2}" width="${w + 4}" height="${h + t + 4}" fill="${m.lf}" filter="${m.tex}"/>
      <rect x="${cx - w - 2}" y="${cy - 2}" width="${w + 4}" height="${h + t + 4}" fill="url(#sideL)"/>
      <rect x="${cx - w - 2}" y="${cy - 2}" width="${w + 4}" height="${h + t + 4}" fill="url(#saw)" opacity=".14" transform="skewY(26.57)" transform-origin="${cx - w} ${cy}"/></g>
    <g clip-path="url(#${id}-r)"><rect x="${cx - 2}" y="${cy - h - 2}" width="${w + 4}" height="${h * 2 + t + 4}" fill="${m.rf}" filter="${m.tex}"/>
      <rect x="${cx - 2}" y="${cy - h - 2}" width="${w + 4}" height="${h * 2 + t + 4}" fill="url(#sideR)"/></g>
    <!-- 윗면 -->
    <g clip-path="url(#${id}-top)">
      <rect x="${cx - w}" y="${cy - h}" width="${w * 2}" height="${h * 2}" fill="${m.base}" filter="${m.tex}"/>
      <rect x="${cx - w}" y="${cy - h}" width="${w * 2}" height="${h * 2}" fill="url(#topLight)"/>
      <polygon points="${P([[cx - w * 0.55, cy - h * 1.2], [cx - w * 0.25, cy - h * 1.2], [cx + w * 0.35, cy + h * 1.2], [cx + w * 0.05, cy + h * 1.2]])}" fill="#fff" opacity="${m.gloss * 0.55}" filter="url(#soft)"/>
      <polygon points="${P([[cx - w * 0.12, cy - h * 1.2], [cx - w * 0.04, cy - h * 1.2], [cx + w * 0.56, cy + h * 1.2], [cx + w * 0.48, cy + h * 1.2]])}" fill="#fff" opacity="${m.gloss * 0.4}" filter="url(#soft)"/>
    </g>
    <!-- 모서리 하이라이트(면取り) -->
    <polyline points="${P([L, T, R])}" fill="none" stroke="#fff" stroke-opacity="${m.edge * 0.55}" stroke-width="2.2" stroke-linejoin="round"/>
    <polyline points="${P([L, B, R])}" fill="none" stroke="#fff" stroke-opacity="${m.edge * 0.8}" stroke-width="2.6" stroke-linejoin="round"/>
    <line x1="${B[0]}" y1="${B[1]}" x2="${Bb[0]}" y2="${Bb[1]}" stroke="#fff" stroke-opacity="${m.edge * 0.35}" stroke-width="1.6"/>
    <polyline points="${P([Lb, Bb, Rb])}" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="1.5"/>
  </g>`;
}
// 아래에 깔리는 접촉 그림자
const contact = (cx, cy, w, h, op) => `<polygon points="${P([[cx - w, cy], [cx, cy - h], [cx + w, cy], [cx, cy + h]])}" fill="#000" opacity="${op}" filter="url(#blur8)"/>`;

const W = 512;
const s1 = { cx: 262, cy: 318, w: 178, h: 89, t: 44 }; // 아래 백색 대리석
const s2 = { cx: 244, cy: 260, w: 166, h: 83, t: 40 }; // 가운데 회색 화강석
const s3 = { cx: 266, cy: 202, w: 150, h: 75, t: 38 }; // 위 검정 연마

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${W}" width="${W}" height="${W}">
<defs>
  <radialGradient id="bg" cx="38%" cy="28%" r="85%"><stop offset="0" stop-color="#fbf7f0"/><stop offset=".55" stop-color="#e6ddcf"/><stop offset="1" stop-color="#b9ab97"/></radialGradient>
  <filter id="linen" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9 .05" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 .35  0 0 0 0 .28  0 0 0 0 .2  0 0 0 .09 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
  <filter id="granDark" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency=".06" numOctaves="3" seed="5" result="mot"/>
    <feColorMatrix in="mot" values="0 0 0 0 .3  0 0 0 0 .32  0 0 0 0 .36  1.4 0 0 0 -.74" result="m"/>
    <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="7" result="n"/>
    <feColorMatrix in="n" values="0 0 0 0 .8  0 0 0 0 .82  0 0 0 0 .86  18 0 0 0 -12.9" result="w"/>
    <feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="2" seed="21" result="n2"/>
    <feColorMatrix in="n2" values="0 0 0 0 .4  0 0 0 0 .34  0 0 0 0 .3  16 0 0 0 -11" result="b"/>
    <feMerge result="dots"><feMergeNode in="m"/><feMergeNode in="b"/><feMergeNode in="w"/></feMerge>
    <feComposite in="dots" in2="SourceGraphic" operator="in" result="d2"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="d2"/></feMerge></filter>
  <filter id="granGrey" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="3" seed="8" result="mot"/>
    <feColorMatrix in="mot" values="0 0 0 0 .5  0 0 0 0 .52  0 0 0 0 .56  2.4 0 0 0 -1.15" result="m"/>
    <feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="2" seed="3" result="n"/>
    <feColorMatrix in="n" values="0 0 0 0 .12  0 0 0 0 .13  0 0 0 0 .15  14 0 0 0 -8.9" result="k"/>
    <feTurbulence type="fractalNoise" baseFrequency=".6" numOctaves="2" seed="12" result="n2"/>
    <feColorMatrix in="n2" values="0 0 0 0 .97  0 0 0 0 .97  0 0 0 0 .98  14 0 0 0 -9.2" result="w"/>
    <feTurbulence type="fractalNoise" baseFrequency=".4" numOctaves="1" seed="30" result="n3"/>
    <feColorMatrix in="n3" values="0 0 0 0 .62  0 0 0 0 .52  0 0 0 0 .48  16 0 0 0 -11" result="p"/>
    <feMerge result="dots"><feMergeNode in="m"/><feMergeNode in="p"/><feMergeNode in="k"/><feMergeNode in="w"/></feMerge>
    <feComposite in="dots" in2="SourceGraphic" operator="in" result="d2"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="d2"/></feMerge></filter>
  <filter id="marble" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency=".006 .022" numOctaves="5" seed="9" result="n"/>
    <feComponentTransfer in="n" result="v"><feFuncA type="table" tableValues="0 0 0 0 0 .3 1 .3 0 0 0 .2 .7 .2 0 0 0 0"/></feComponentTransfer>
    <feColorMatrix in="v" values="0 0 0 0 .45  0 0 0 0 .44  0 0 0 0 .43  0 0 0 .85 0" result="vc"/>
    <feGaussianBlur in="vc" stdDeviation=".7" result="vb"/>
    <feTurbulence type="fractalNoise" baseFrequency=".015" numOctaves="3" seed="2" result="cl"/>
    <feColorMatrix in="cl" values="0 0 0 0 .8  0 0 0 0 .77  0 0 0 0 .72  2 0 0 0 -.95" result="cloud"/>
    <feMerge result="m"><feMergeNode in="cloud"/><feMergeNode in="vb"/></feMerge>
    <feComposite in="m" in2="SourceGraphic" operator="in" result="m2"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="m2"/></feMerge></filter>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter>
  <filter id="blur8" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="8"/></filter>
  <filter id="blur18" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18"/></filter>
  <linearGradient id="topLight" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
  <linearGradient id="sideL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></linearGradient>
  <linearGradient id="sideR" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity=".4"/></linearGradient>
  <pattern id="saw" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="1" fill="#fff" opacity=".4"/><rect y="3" width="6" height=".6" fill="#000" opacity=".5"/></pattern>
  <linearGradient id="brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6dc8e"/><stop offset=".35" stop-color="#d4a536"/><stop offset=".6" stop-color="#f3d27a"/><stop offset="1" stop-color="#9c6f17"/></linearGradient>
  <linearGradient id="vig" x1="0" y1="0" x2="0" y2="1"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#3a2a14" stop-opacity=".25"/></linearGradient>
</defs>
<rect width="${W}" height="${W}" fill="url(#bg)"/>
<rect width="${W}" height="${W}" fill="#fff" filter="url(#linen)"/>
<rect width="${W}" height="${W}" fill="url(#vig)"/>
<g transform="translate(256 290) scale(1.1) translate(-262 -290)">
<!-- 바닥 그림자 -->
<ellipse cx="${s1.cx + 14}" cy="${s1.cy + s1.h + s1.t - 6}" rx="${s1.w * 0.95}" ry="34" fill="#2a1d0c" opacity=".45" filter="url(#blur18)"/>
<polygon points="${P([[s1.cx - s1.w + 10, s1.cy + s1.t], [s1.cx, s1.cy + s1.h + s1.t + 8], [s1.cx + s1.w + 8, s1.cy + s1.t]])}" fill="#1a1208" opacity=".5" filter="url(#blur8)"/>
${slab('s1', s1.cx, s1.cy, s1.w, s1.h, s1.t, 'marble')}
<g clip-path="url(#s1-top)">${contact(s2.cx + 8, s2.cy + s2.t + 6, s2.w, s2.h, 0.55)}</g>
${slab('s2', s2.cx, s2.cy, s2.w, s2.h, s2.t, 'grey')}
<g clip-path="url(#s2-top)">${contact(s3.cx + 8, s3.cy + s3.t + 6, s3.w, s3.h, 0.6)}</g>
${slab('s3', s3.cx, s3.cy, s3.w, s3.h, s3.t, 'black')}
<!-- 황동 가격표 (글자 없음) -->
<path d="M 368 290 C 352 262, 380 236, 410 214" fill="none" stroke="#6b4b25" stroke-width="3.4" stroke-linecap="round"/>
<path d="M 368 290 C 352 262, 380 236, 410 214" fill="none" stroke="#d8b27a" stroke-width="1.3" stroke-linecap="round" stroke-dasharray="2.5 3"/>
<g transform="translate(352 300) rotate(-18)">
  <g filter="url(#tagShadow)">
    <path d="M0 -26 L 30 -40 H 112 a 12 12 0 0 1 12 12 V 28 a 12 12 0 0 1 -12 12 H 30 L 0 26 a 10 10 0 0 1 -6 -9 V -17 a 10 10 0 0 1 6 -9 Z" fill="#3b2a10" opacity=".45" transform="translate(6 10)" filter="url(#blur8)"/>
    <path d="M0 -26 L 30 -40 H 112 a 12 12 0 0 1 12 12 V 28 a 12 12 0 0 1 -12 12 H 30 L 0 26 a 10 10 0 0 1 -6 -9 V -17 a 10 10 0 0 1 6 -9 Z" fill="url(#brass)" stroke="#8a6214" stroke-width="1.5"/>
    <path d="M6 -21 L 32 -33 H 110 a 7 7 0 0 1 7 7 V 25 a 7 7 0 0 1 -7 7 H 32 L 6 21 Z" fill="none" stroke="#fff3c4" stroke-opacity=".7" stroke-width="1.4"/>
    <path d="M40 -26 H 104" stroke="#fff8dc" stroke-opacity=".55" stroke-width="5" stroke-linecap="round" filter="url(#soft)"/>
    <circle cx="16" cy="0" r="9" fill="#5e4310"/><circle cx="16" cy="0" r="9" fill="none" stroke="#ffe9a8" stroke-width="2.4"/><circle cx="14.5" cy="-1.5" r="5" fill="#2b1f08"/>
  </g>
</g>
</g>
</svg>`;
fs.writeFileSync('skeu.svg', svg);
