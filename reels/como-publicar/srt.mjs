// subtitulos_es.srt a partir de las líneas del film (VO en film.js)
import { readFileSync, writeFileSync } from 'node:fs';
const src = readFileSync(new URL('film.js', import.meta.url), 'utf8').match(/export const VO = \[[\s\S]*?\n\];/)[0].replace('export const VO =', 'return');
const VO = new Function(src)(), f = t => new Date(t * 1000).toISOString().slice(11, 23).replace('.', ',');
writeFileSync(new URL('subtitulos_es.srt', import.meta.url), VO.map((v, i) => `${i + 1}\n${f(v.t)} --> ${f(Math.min(v.t + v.d + 1.6, VO[i + 1] ? VO[i + 1].t - .1 : 37))}\n${v.text || 'Maldonado Oportunidades. Publicá hoy.'}\n`).join('\n'));
