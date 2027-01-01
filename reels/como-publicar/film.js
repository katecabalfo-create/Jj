// Cómo publicar un aviso en Maldonado Oportunidades. Una vereda, una casa vacía y cinco paradas.
// Metros: x va abajo-derecha, y abajo-izquierda, z arriba. Ana camina hacia -y (arriba-derecha).
import { iso, C, tri, onPlane, facet, fillPoly, quad, rect, phraseLayout, floorType, phraseBox, drawPerson, mix, hex, clamp, lerp, seg, ss, eo, eio, hash, C30 } from './kit.js';
export const DUR = 37, W = 1080, H = 1920;
iso.W = W; iso.H = H;
const TEAL = '#1F7A8C', TEAL_LT = '#A9CDD0', SAND = '#EBD9B4', YEL = '#E2AE3A', PAPER = C.paper, INK = C.ink, ACC = C.accent;
const F = 'Newsreader';
const back = (t, s = 1.5) => { t = clamp(t) - 1; return 1 + t * t * ((s + 1) * t + s); };

// ---------- narración (inicio, duración medida de cada línea) ----------
export const VO = [
  { id: 'a', t: .55, d: 2.08, text: '¿Tenés un apartamento para alquilar?' },
  { id: 'b', t: 3.2, d: 2.40, text: 'Publicalo en Maldonado Oportunidades.' },
  { id: 'c', t: 6.7, d: 1.59, text: 'Primero, creá tu cuenta.' },
  { id: 'd', t: 10.3, d: 2.09, text: 'Cargá el aviso, con fotos y mapa.' },
  { id: 'e', t: 14.7, d: 2.34, text: 'Elegí tu plan: desde un día hasta un mes.' },
  { id: 'f', t: 19.0, d: 2.62, text: 'Hacé la transferencia y subí el comprobante.' },
  { id: 'g', t: 23.4, d: 2.98, text: 'Confirmamos el pago, y tu aviso queda publicado.' },
  { id: 'h', t: 29.3, d: 1.64, text: 'Y quien busca, te encuentra.' },
  { id: 'i', t: 32.6, d: 2.32, text: null },
];
const CUES = VO.filter(v => v.text).map((v, i, A) => ({ t0: v.t - .08, t1: Math.min(v.t + v.d + 1.7, A[i + 1] ? A[i + 1].t - .1 : 99), text: v.text }));

// ---------- paradas y caminata ----------
const S = [-9, -17, -25, -33, -41];              // centro (y) de cada parada
const LEGS_T = [[4.2, 7.2, -.6, S[0]], [8.9, 11.6, S[0], S[1]], [13.5, 16.2, S[1], S[2]], [18.0, 20.7, S[2], S[3]], [22.4, 25.1, S[3], S[4]]];
const trap = (u, r) => { u = clamp(u); const v = 1 / (1 - r); return u < r ? v * u * u / (2 * r) : u > 1 - r ? 1 - v * (1 - u) * (1 - u) / (2 * r) : v * (u - r / 2); };
function along(legs, t) { let y = legs[0][2], w = false; for (const [a, b, p, q] of legs) { if (t >= a) y = lerp(p, q, trap(seg(t, a, b), .16)); if (t > a && t < b) w = true; } return [y, w]; }
const STRIDE = 4.4;                              // radianes de paso por metro
const PUB = 25.75, HOME = 29.3;

// ---------- palabras del piso ----------
const word = (id, i, lines, t0, t1, o = {}) => ({ id, x: 2.75, y: S[i] + 5.9, t0, t1, step: .1, scale: .95, lines, ...o });
const PH = [
  { id: 'alq', x: 2.9, y: 6.6, t0: .75, t1: 4.8, lines: [[['¿alquilás?', 'e']]], scale: 1.3 },
  word('cta', 0, [[['1', 'na'], [' ', 'n'], ['cuenta', 'n']]], 6.9, 9.5),
  word('avi', 1, [[['2', 'na'], [' ', 'n'], ['aviso', 'n']]], 11.0, 14.1),
  word('pln', 2, [[['3', 'na'], [' ', 'n'], ['plan', 'n']]], 15.4, 18.6),
  word('pag', 3, [[['4', 'na'], [' ', 'n'], ['pago', 'n']]], 19.9, 23.0),
  word('pub', 4, [[['publicado', 'na']]], PUB, 27.7, { y: S[4] + 6.7 }),
  { id: 'fin', x: 2.75, y: 8.5, t0: 32.5, t1: 99, step: .26, lineGap: .1, dv: 1.45, indent: 0, lines: [[['Maldonado', 'e']], [['Oportunidades', 'e']], [['publicá hoy', 'nsa']]], scale: 1.0 },
].map(P => ({ P, L: null }));
const layout = p => (p.L ||= phraseLayout(p.P));

// ---------- cámara: centro en el mundo + escala (px por metro) ----------
const anaY = t => along(LEGS_T, t)[0];
function cam(t) {
  const K = [[0, 104], [2.6, 92], [4.4, 92], [6.8, 104], [8.6, 110], [11.4, 106], [13.4, 114], [16.0, 104], [17.8, 104], [20.4, 112], [22.2, 122], [25.0, 100], [25.7, 100], [27.7, 90], [HOME + .4, 92], [32, 98], [33.6, 94], [DUR, 90]];
  let k = K[0][1]; for (let i = 1; i < K.length; i++) if (t >= K[i - 1][0]) k = lerp(K[i - 1][1], K[i][1], ss(seg(t, K[i - 1][0], K[i][0])));
  const go = ss(seg(t, 3.9, 6.4)), home = eio(seg(t, 27.6, HOME + .3)), end = ss(seg(t, 31.8, 33.2));
  k *= .92; let x = lerp(-3.4, -1.75, go), y = lerp(.6, Math.min(.9, anaY(t) + .6), go);
  x = lerp(x, -3.2, home); y = lerp(y, 1.1, home);
  x = lerp(x, -1.3, end); y = lerp(y, 1.9, end);
  const d = 120 / k;                              // sube el sujeto: la franja de abajo la tapa Instagram
  return { x: x + d, y: y + d, z: 0, k };
}

// ---------- piso, playa y mar ----------
function ground(g, t) {
  g.fillStyle = '#EFE6D6'; g.fillRect(0, 0, W, H);
  const Y0 = -62, Y1 = 32;
  fillPoly(g, quad(rect(-40, -11.2, Y0, Y1), 0), SAND);
  fillPoly(g, quad(rect(-60, -14.6, Y0, Y1), 0), TEAL_LT);
  for (let j = 0; j < 3; j++) {                   // tres orillas que respiran
    const x = -14.6 - j * 1.5 + Math.sin(t * .9 + j * 1.3) * .22;
    g.beginPath(); for (let y = Y0; y <= Y1; y += .8) { const p = iso.P(x + Math.sin(y * .7 + j) * .16, y, 0); y === Y0 ? g.moveTo(...p) : g.lineTo(...p); }
    g.strokeStyle = PAPER; g.globalAlpha = .85 - j * .25; g.lineWidth = .1 * iso.cam.k; g.stroke(); g.globalAlpha = 1;
  }
  g.strokeStyle = '#E3D8C5'; g.lineWidth = 1.6; g.beginPath();      // losas
  for (let y = Y0; y <= Y1; y += 2) { g.moveTo(...iso.P(-11.2, y, 0)); g.lineTo(...iso.P(22, y, 0)); }
  for (let x = -10; x <= 22; x += 2) { g.moveTo(...iso.P(x, Y0, 0)); g.lineTo(...iso.P(x, Y1, 0)); }
  g.stroke();
  fillPoly(g, quad(rect(-.85, .85, Y0, Y1), 0), '#F7F0E2');         // la vereda
  for (const x of [-.95, .85]) fillPoly(g, quad(rect(x, x + .1, Y0, Y1), 0), YEL);
}
const standHere = (g, y, a, x = 0) => { if (a <= 0) return; g.save(); g.globalAlpha = a; onPlane(g, x, y, 0, 'xy', q => { q.strokeStyle = ACC; q.lineWidth = .09; q.strokeRect(-.55, -.55, 1.1, 1.1); }); g.restore(); };
// un tramo de flecha que crece delante de Ana y se borra detrás
function arrow(g, t) {
  for (const [a, b, p, q] of LEGS_T) {
    const h = eo(seg(t, a - .35, a + .9)), fade = 1 - ss(seg(t, b - .2, b + .1)); if (h <= 0 || fade <= 0) continue;
    const from = Math.min(p - .9, along([[a, b, p, q]], t)[0] - .8), to = lerp(p - .9, q + 1.0, h); if (from - to < .3) continue;
    g.save(); g.globalAlpha = fade; fillPoly(g, quad(rect(-.07, .07, to + .3, from), 0), ACC, fade);
    fillPoly(g, [[-.26, to + .32], [.26, to + .32], [0, to]].map(v => iso.P(v[0], v[1], 0)), ACC, fade); g.restore();
  }
}
function tree(x, y, s = 1) {
  iso.box(x - .09, y - .09, 0, .18, .18, 1.1 * s, tri('#8A6A4C'), { bias: -.55 * s });
  iso.bill(x, y, 0, g => { const c = tri('#6E9886'); for (const [dx, dy, r, i] of [[0, -1.9, .85, 1], [-.12, -2.1, .62, 0]]) { g.beginPath(); g.arc(dx * s, dy * s, r * s, 0, 7); g.fillStyle = c[i]; g.fill(); } }, { bias: .05 });
}
const wtxt = (q, s, u, v, px, col = INK, w = 600, al = 'left') => { q.save(); q.translate(u, v); q.scale(px / 100, px / 100); q.font = `${w} 100px ${F}`; q.fillStyle = col; q.textAlign = al; q.fillText(s, 0, 0); q.restore(); };

// ---------- la casa: x -8..-2.4, y -2.9..2.9; puerta en y .6...1.8 ----------
const HX0 = -8, HX1 = -2.4, HY0 = -2.9, HY1 = 2.9, HZ = 2.7;
function house(g, t) {
  const low = lerp(HZ, .42, ss(seg(t, .55, 1.6))), wall = tri('#F3EADB'), th = .16;
  const full = seg(t, HOME + .2, HOME + 2.2);
  iso.add(-1e3, () => {
    fillPoly(g, quad(rect(HX0, HX1, HY0, HY1), .02), '#E6CFA6');
    g.strokeStyle = '#D9BE90'; g.lineWidth = 1.5; g.beginPath(); for (let y = HY0 + .58; y < HY1; y += .58) { g.moveTo(...iso.P(HX0, y, .02)); g.lineTo(...iso.P(HX1, y, .02)); } g.stroke();
    iso.boxNow(HX0 - th, HY0 - th, 0, th, HY1 - HY0 + 2 * th, HZ, wall);         // pared del fondo (mira a +x)
    iso.boxNow(HX0, HY0 - th, 0, HX1 - HX0 + th, th, HZ, wall);                  // pared derecha (mira a +y)
    const lit = ss(seg(t, HOME + 1.6, HOME + 2.2)), glass = hex(mix(TEAL_LT, '#F6D58A', lit));
    onPlane(g, HX0, 1.6, 2.15, 'yz', q => { q.fillStyle = PAPER; q.fillRect(-.08, -.08, 2.16, 1.36); q.fillStyle = glass; q.fillRect(0, 0, .96, 1.2); q.fillRect(1.04, 0, .96, 1.2); });
    onPlane(g, -6.4, HY0, 2.15, 'xz', q => { q.fillStyle = PAPER; q.fillRect(-.08, -.08, 1.96, 1.36); q.fillStyle = glass; q.fillRect(0, 0, .86, 1.2); q.fillRect(.94, 0, .86, 1.2); });
  });
  if (full > 0) {                                                                // muebles: la casa se llena
    const it = (i, x, y, w, d, h, c, z = 0) => { const p = back(seg(full, i * .13, i * .13 + .34)); if (p > 0) iso.box(x, y, z * p + .02, w, d, h * p, tri(c), { bias: -(z * p + h * p / 2) }); };
    it(0, -7.6, -.4, .3, 2.2, .85, TEAL); it(0, -7.3, -.4, .75, 2.2, .42, TEAL_LT);
    it(1, -6.0, .2, .9, .9, .4, '#B9824F');
    it(2, -5.3, -2.7, 1.9, 1.5, .4, '#F6F2EA'); it(3, -5.3, -2.7, .5, 1.5, .52, TEAL_LT);
    it(3, -7.5, -2.5, .7, .7, 1.5, '#D3C29E');
  }
  // paredes de adelante: bajan hasta un zócalo
  iso.box(HX0, HY1, 0, HX1 - HX0 + th, th, low, wall, { bias: -low / 2 });
  iso.box(HX1, 1.8, 0, th, HY1 - 1.8, low, wall, { bias: -low / 2 });
  iso.box(HX1, HY0, 0, th, .6 - HY0, low, wall, { bias: -low / 2 });
  // el techo se levanta y sale por arriba
  const up = seg(t, .5, 1.9); if (up >= 1) return;
  const dz = up * up * (3 - 2 * up) * 13;
  iso.box(HX0 - .35, HY0 - .35, HZ + dz, HX1 - HX0 + .7, HY1 - HY0 + .7, .22, tri(TEAL), { bias: 1e3, cull: false });
}

// ---------- parada 1: un celular de pie donde se arma la cuenta ----------
function phone(g, t) {
  const y = S[0], x = -3.4, w = 2.7, h = 4.4;
  iso.box(x - .3, y - w / 2, .12, .3, w, h, tri('#3A3E3B'), { bias: -h / 2 });
  iso.add(x + y + .4, () => onPlane(g, x, y + w / 2, h + .12, 'yz', q => {
    q.fillStyle = PAPER; q.beginPath(); q.roundRect(.14, .16, w - .28, h - .32, .16); q.fill();
    const a = back(seg(t, 6.9, 7.3)); q.fillStyle = TEAL_LT; q.beginPath(); q.arc(w / 2, 1.05, .52, 0, 7); q.fill();
    if (a > 0) { q.save(); q.translate(w / 2, 1.05); q.scale(a, a); q.fillStyle = TEAL; q.beginPath(); q.arc(0, -.13, .17, 0, 7); q.fill(); q.beginPath(); q.arc(0, .36, .3, Math.PI, 0); q.fill(); q.restore(); }
    ['nombre', 'email', 'teléfono'].forEach((s, i) => { const v = 2.0 + i * .56, p = ss(seg(t, 7.2 + i * .28, 7.5 + i * .28)); q.fillStyle = '#EADFCB'; q.fillRect(.4, v - .3, w - .8, .42); q.fillStyle = TEAL; q.fillRect(.4, v - .3, (w - .8) * p, .42); wtxt(q, s, .5, v, .28, p > .5 ? PAPER : C.soft, 500); });
    const ok = back(seg(t, 8.1, 8.45)); if (ok > 0) { q.save(); q.translate(w / 2, 3.78); q.scale(ok, ok); q.fillStyle = ACC; q.beginPath(); q.arc(0, 0, .3, 0, 7); q.fill(); q.strokeStyle = PAPER; q.lineWidth = .08; q.beginPath(); q.moveTo(-.13, 0); q.lineTo(-.03, .11); q.lineTo(.15, -.11); q.stroke(); q.restore(); }
  }));
}
// ---------- el aviso: el mismo cartel en la parada 2 (se arma) y en la 5 (se enciende) ----------
const TILE_T = [11.3, 11.65, 12.0, 12.4];
function advert(q, w, h, p, live) {
  q.fillStyle = PAPER; q.fillRect(0, 0, w, h);
  q.fillStyle = live > 0 ? hex(mix('#D6CCBA', TEAL, live)) : '#D6CCBA'; q.fillRect(0, 0, w, .52);
  wtxt(q, 'Alquileres', .2, .37, .34, PAPER, 600);
  const slot = [[.2, .72, 2.5, 1.75], [2.85, .72, 1.0, .8], [2.85, 1.67, 1.0, .8], [4.0, .72, 1.4, 1.75]];
  slot.forEach(([x, y, a, b], i) => {
    q.fillStyle = '#EADFCB'; q.fillRect(x, y, a, b); const s = back(p[i]); if (p[i] <= 0) return;
    q.save(); q.translate(x + a / 2, y + b / 2 - (1 - eo(p[i])) * .9); q.scale(s, s); q.translate(-a / 2, -b / 2); q.beginPath(); q.rect(0, 0, a, b); q.clip();
    if (i === 0) { q.fillStyle = TEAL_LT; q.fillRect(0, 0, a, b); q.fillStyle = SAND; q.fillRect(0, b * .78, a, b); q.fillStyle = '#F6F2EA'; q.fillRect(.6, .72, 1.3, .8); q.fillStyle = TEAL; q.beginPath(); q.moveTo(.42, .74); q.lineTo(1.25, .26); q.lineTo(2.08, .74); q.fill(); q.fillStyle = '#B9824F'; q.fillRect(1.1, 1.05, .3, .47); q.fillStyle = YEL; q.fillRect(.75, .95, .24, .24); q.fillRect(1.55, .95, .24, .24); }
    if (i === 1) { q.fillStyle = '#E6CFA6'; q.fillRect(0, 0, a, b); q.fillStyle = TEAL; q.fillRect(.15, .35, .7, .28); q.fillStyle = '#F6F2EA'; q.fillRect(.2, .26, .25, .16); }
    if (i === 2) { q.fillStyle = '#DDE5DA'; q.fillRect(0, 0, a, b); q.fillStyle = '#8A6A4C'; q.fillRect(.18, .42, .64, .08); q.fillRect(.25, .5, .06, .22); q.fillRect(.69, .5, .06, .22); q.fillStyle = YEL; q.beginPath(); q.arc(.5, .16, .1, 0, 7); q.fill(); }
    if (i === 3) { q.fillStyle = '#E7E3D3'; q.fillRect(0, 0, a, b); q.fillStyle = TEAL_LT; q.beginPath(); q.moveTo(0, 1.3); q.lineTo(a, .95); q.lineTo(a, b); q.lineTo(0, b); q.fill(); q.strokeStyle = PAPER; q.lineWidth = .09; q.beginPath(); q.moveTo(0, .45); q.lineTo(a, .3); q.moveTo(.45, 0); q.lineTo(.6, 1.2); q.moveTo(0, .95); q.lineTo(a, .7); q.stroke(); q.fillStyle = ACC; q.beginPath(); q.arc(.76, .55, .17, 0, 7); q.fill(); q.beginPath(); q.moveTo(.61, .63); q.lineTo(.91, .63); q.lineTo(.76, .95); q.fill(); q.fillStyle = PAPER; q.beginPath(); q.arc(.76, .55, .07, 0, 7); q.fill(); }
    q.restore();
  });
}
function board(g, y, p, live, z = .7) {
  const w = 5.6, h = 2.7, x = -3.6;
  for (const yy of [y - 2.2, y + 2.0]) iso.box(x - .3, yy, 0, .18, .18, z, tri('#8A6A4C'), { bias: -z / 2 });
  iso.box(x - .3, y - w / 2 - .1, z - .1, .3, w + .2, h + .2, tri(live > 0 ? hex(mix('#8A6A4C', TEAL, live)) : '#8A6A4C'), { bias: -(z + h / 2) });
  iso.add(x + y + .4, () => onPlane(g, x, y + w / 2, z + h, 'yz', q => advert(q, w, h, p, live)));
}
// ---------- parada 3: 1, 7 y 30 días pintados como baldosas ----------
const PLANS = [{ n: 1, c: 1, y: S[2] + 4.3, ly: 0, s: '1 día', t: 15.0 }, { n: 7, c: 1, y: S[2] + 2.5, ly: 0, s: '1 semana', t: 15.35 }, { n: 30, c: 5, y: S[2] - .1, ly: -1.6, s: '1 mes', t: 15.9 }];
const PICK = 17.15;
function plans(g, t) {
  PLANS.forEach((P, k) => { for (let i = 0; i < P.n; i++) {
    const a = eo(seg(t, P.t + i * .028, P.t + i * .028 + .22)); const c = i % P.c, r = (i / P.c) | 0, x = -2.55 - r * .66, y = P.y - c * .66, s = .28 * lerp(.4, 1, a);
    fillPoly(g, quad(rect(x - .28, x + .28, y - .56, y), 0), '#E3D8C5');
    if (a > 0) fillPoly(g, quad(rect(x - s, x + s, y - .28 - s, y - .28 + s), 0), k === 2 ? hex(mix(TEAL, ACC, ss(seg(t, PICK + r * .05, PICK + r * .05 + .25)))) : TEAL, a);
  }
    const a = ss(seg(t, P.t, P.t + .3)); if (a > 0) { g.save(); g.globalAlpha = a; onPlane(g, -1.45, P.y + P.ly, 0, 'xy', q => wtxt(q, P.s, 0, -.12, .5, INK, 600)); g.restore(); }
  });
}
// ---------- parada 4: la ventanilla recibe el comprobante ----------
const SLIP = 21.0, OK = 22.0;
function desk(g, t) {
  const y = S[3], x = -2.9, w = 4.2, h = 2.9;
  iso.box(x - 1.5, y - w / 2, 0, 1.5, w, h, tri('#F3EADB'), { bias: -h / 2 });
  iso.box(x - 1.6, y - w / 2 - .12, h, 1.75, w + .24, .22, tri(TEAL), { bias: -h - .1 });
  iso.add(x + y + .5, () => onPlane(g, x, y + w / 2, h, 'yz', q => {
    q.fillStyle = TEAL; q.fillRect(.3, .3, w - .6, .55); wtxt(q, 'transferencia', w / 2, .69, .4, PAPER, 600, 'center');
    q.fillStyle = C.screen; q.fillRect(1.0, 1.9, 2.2, .16);
    const p = seg(t, SLIP, SLIP + .8), inn = ss(p);
    if (p > 0) { q.save(); q.beginPath(); q.rect(0, 1.98, w, 2); q.clip(); q.translate(1.3, lerp(2.0, .5, inn)); q.globalAlpha = seg(t, SLIP, SLIP + .15); q.fillStyle = '#FFFDF6'; q.fillRect(0, 0, 1.6, 1.4); q.fillStyle = TEAL; q.fillRect(.16, .18, .8, .14); q.fillStyle = '#CDBFA6'; for (const v of [.5, .72, .94]) q.fillRect(.16, v, 1.28, .08); q.restore(); }
    const ok = back(seg(t, OK, OK + .3)); if (ok > 0) { q.save(); q.translate(w / 2, 1.38); q.scale(ok, ok); q.fillStyle = ACC; q.beginPath(); q.arc(0, 0, .36, 0, 7); q.fill(); q.strokeStyle = PAPER; q.lineWidth = .1; q.beginPath(); q.moveTo(-.16, 0); q.lineTo(-.04, .13); q.lineTo(.18, -.13); q.stroke(); q.restore(); }
  }));
}

// ---------- gente ----------
const ANA = { h: 1.72, top: ACC, legs: '#3E4450', hairLong: true };
const who = (id, x, y, p, walk, phase, o = {}) => { iso.bill(x, y, 0, g => drawPerson(g, p, { walking: walk, phase, ...o })); globalThis.__POS?.push({ i: id, k: 'w', x, y, a: 1 }); };
// los que llegan: caminan por la vereda; la primera entra a la casa por la puerta y dos esperan afuera
const VIS = [
  { p: { h: 1.7, top: '#7F98AE', legs: '#59534A', hairLong: true, bagc: TEAL }, bag: 1, t: 28.6, y0: 9.4, y1: 1.2, enter: 1 },
  { p: { h: 1.8, top: '#B9824F', legs: '#3A3D42' }, t: 28.6, y0: 11.0, y1: 1.7 },
  { p: { h: 1.66, top: '#8C8199', legs: '#4B4F5A', hairLong: true }, t: 28.6, y0: 12.6, y1: 3.0 },
];
function visitors(t) {
  if (t < 28) return;
  VIS.forEach((v, i) => {
    const D = (v.y0 - v.y1) / 2.9, b = v.t + D + .4; let [y, w] = along([[v.t, b, v.y0, v.y1]], t), x = 0, d = v.y0 - y;
    if (v.enter) { const [q, w2] = along([[b, b + 1.75, 0, 1]], t); x = -3.6 * q; d -= x; w = w || w2; }
    who('v' + i, x, y, v.p, w, d * STRIDE, { bag: v.bag });
  });
}

// ---------- sucesos para el sonido ----------
export const SHOTS = [[0, 'casa'], [4.2, 'cuenta'], [8.9, 'aviso'], [13.5, 'plan'], [18, 'pago'], [22.4, 'publicado'], [27.6, 'vuelta'], [32, 'cierre']];
export const EV = [];
const ev = (t, type, o = {}) => EV.push({ t: +t.toFixed(3), type, ...o });
VO.forEach(v => ev(v.t, 'voz', { id: v.id, d: v.d }));
ev(.5, 'techo'); ev(7.2, 'pop'); [0, 1, 2].forEach(i => ev(7.2 + i * .28, 'tecla', { i })); ev(8.1, 'ok', { n: 0 });
TILE_T.forEach((x, i) => ev(x + .16, 'papel', { i })); PLANS.forEach((P, k) => { for (let i = 0; i < P.n; i += k === 2 ? 3 : 1) ev(P.t + i * .028 + .05, 'baldosa', { i, k }); }); ev(PICK, 'ok', { n: 1 });
ev(SLIP, 'desliza'); ev(OK, 'sello'); ev(PUB, 'publicado'); ev(27.6, 'vuelta');
for (const [a, b, p, q] of LEGS_T) { let last = -1; for (let x = a; x < b; x += 1 / 120) { const n = Math.floor(Math.abs(along([[a, b, p, q]], x)[0] - p) * STRIDE / Math.PI); if (n > last && last >= 0) ev(x, 'paso'); last = Math.max(last, n); } }
for (let i = 0; i < 9; i++) ev(29.0 + i * .27, 'paso', { v: .7 });
for (let i = 0; i < 5; i++) ev(HOME + .3 + i * .26, 'mueble', { i });
for (const { P } of PH) ev(P.t0, 'palabra', { id: P.id, n: P.lines.flat().reduce((s, l) => s + l[0].trim().length, 0) });
EV.sort((a, b) => a.t - b.t);

// ---------- subtítulos ----------
const SUBY = 1470, SUBPX = 43;
function cueBox(g, s) { g.font = `500 ${SUBPX}px ${F}`; const w = g.measureText(s.text).width + 56; return { x0: W / 2 - w / 2, x1: W / 2 + w / 2, y0: SUBY - 50, y1: SUBY + 22 }; }
function subs(g, t) { for (const s of CUES) if (t >= s.t0 && t < s.t1) { const b = cueBox(g, s); g.fillStyle = 'rgba(252,247,238,.94)'; g.beginPath(); g.roundRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, 8); g.fill(); g.fillStyle = INK; g.textAlign = 'center'; g.fillText(s.text, W / 2, SUBY); g.textAlign = 'left'; } }
export const cues = CUES;

let G = null;
export function render(g, t) {
  G = g; iso.g = g; iso.cam = cam(t); iso.items = [];
  ground(g, t); plans(g, t); arrow(g, t);
  S.forEach((y, i) => { const a = LEGS_T[i][1]; standHere(g, y, ss(seg(t, a - 1.2, a - .8)) * (1 - ss(seg(t, a + 1.7, a + 2)))); });
  for (const p of PH) if (t >= p.P.t0 && t < p.P.t1 + .3) floorType(g, t, p.P, layout(p));
  house(g, t); phone(g, t);
  board(g, S[1], TILE_T.map(a => seg(t, a, a + .3)), 0);
  desk(g, t);
  const live = ss(seg(t, PUB, PUB + .3)); board(g, S[4], [1, 1, 1, 1].map(() => ss(seg(t, 24.2, 24.7))), live, .9 + .0);
  for (const [x, y] of [[-8.6, -5.2], [-8, -13], [-8.8, -21.4], [-8.2, -29], [-8.6, -37], [-8, -46.5], [-9, -52], [-9.4, 5.6], [-8.8, 9.6]]) tree(x, y, 1 + hash(y) * .25);
  if (t < 28.6) { const [y, w] = along(LEGS_T, t); who('ana', 0, y, ANA, w, (-.6 - y) * STRIDE); } else who('ana', -1.35, -1.2, ANA, false, 0);
  visitors(t);
  iso.flush(); subs(g, t);
}
export function texts(t) {
  if (!G) return []; iso.cam = cam(t); const out = [];
  for (const p of PH) if (t >= p.P.t0 && t < p.P.t1) out.push({ id: p.P.id, text: p.P.lines.flat().map(l => l[0]).join(''), ...phraseBox(p.P, layout(p)) });
  for (const s of CUES) if (t >= s.t0 && t < s.t1) out.push({ id: 'sub' + s.t0, text: s.text, ...cueBox(G, s) });
  return out;
}
