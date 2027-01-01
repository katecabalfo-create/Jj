# Voz + música + sonidos, todo sincronizado con window.EV. Uso: python audio.py <LEMO> <proyecto> <events.json> <mix.wav>
# La música se sintetiza acá (vibráfono, piano suave, pizzicato y cuerda): no usa muestras de terceros.
import sys, json, os
import numpy as np, soundfile as sf
from scipy.signal import resample_poly, fftconvolve
LEMO, P, EVF, OUT = sys.argv[1:5]; sys.path.insert(0, LEMO)
from core.audio.sfx import SR, lp, hp, bp, noise, brown, t_, norm, thump, whoosh, clack
EV = json.load(open(EVF)); EV = EV['ev'] if isinstance(EV, dict) else EV; DUR = 37.0; N = int(DUR * SR); ev = lambda k: [e for e in EV if e['type'] == k]
rng = np.random.default_rng(3)
def add(b, x, t, g=1.0):
    s = int(t * SR); e = min(N, s + len(x))
    if e > s: b[s:e] += x[:e - s] * g
vo = np.zeros(N); act = np.zeros(N)
for e in ev('voz'):
    x, sr = sf.read(f"{P}/voz/{e['id']}.wav"); x = resample_poly(x, SR, sr); x = x / np.sqrt(np.mean(x[np.abs(x) > .02] ** 2)) * .16
    add(vo, x, e['t']); act[int((e['t'] - .12) * SR):int((e['t'] + len(x) / SR + .05) * SR)] = 1
vo += .2 * hp(vo, 2500); vo = np.tanh(vo * 1.3) / 1.3
k = int(.4 * SR); duck = np.convolve(act, np.ones(k) / k, 'same').clip(0, 1)
M = [np.zeros(N), np.zeros(N)]; X = [np.zeros(N), np.zeros(N)]
def put(B, x, t, g, pan=0): add(B[0], x, t, g * np.sqrt((1 - pan) / 2)); add(B[1], x, t, g * np.sqrt((1 + pan) / 2))
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
def fade(x, a=.003, r=.03): n, q = int(a * SR), int(r * SR); x = x.copy(); x[:n] *= np.linspace(0, 1, n); x[-q:] *= np.linspace(1, 0, q); return x
def vibe(m, d=2.2):
    t = t_(d); f = hz(m); return fade((np.sin(2*np.pi*f*t)*np.exp(-t/.9) + .28*np.sin(2*np.pi*4*f*t)*np.exp(-t/.22) + .08*np.sin(2*np.pi*10*f*t)*np.exp(-t/.05)) * (1 + .12*np.sin(2*np.pi*5.2*t)))
def piano(m, d=3.0):
    t = t_(d); f = hz(m); x = sum(np.sin(2*np.pi*f*h*np.sqrt(1+.0004*h*h)*t + h) * np.exp(-t*(.55+.35*h)) / h**1.5 for h in range(1, 9)); return fade(lp(x, 2600) + .04*lp(noise(d), 900)*np.exp(-t/.02), .004)
def pizz(m, d=.5):
    t = t_(d); f = hz(m); return fade(sum(np.sin(2*np.pi*f*h*t) * np.exp(-t*(7+3*h)) / h for h in range(1, 7)), .002)
def pad(m, d):
    t = t_(d); f = hz(m); x = sum(np.sin(2*np.pi*f*h*(1+c)*t + 5*c*1e3) / h**1.8 for h in range(1, 6) for c in (-.0016, 0, .0019)); return fade(x, min(.8, d/3), min(1., d/3))
def bell(m, d=2.4):
    t = t_(d); f = hz(m); return fade(sum(a*np.sin(2*np.pi*f*r*t)*np.exp(-t/q) for r, a, q in [(1, 1, .8), (2.76, .5, .35), (5.4, .25, .15)]))
# acordes: casa sola (menor) → pasos (sube) → publicado (fa mayor, pleno)
C = {'Dm': (38, [57, 60, 65]), 'Bb': (34, [58, 62, 65]), 'F': (41, [57, 60, 65]), 'C': (36, [55, 60, 64]), 'Gm': (43, [58, 62, 67]), 'Am': (45, [57, 60, 64])}
SEQ = [(0.1, 'Dm', .8), (2.6, 'Bb', .8), (4.2, 'F', 1), (6.6, 'C', 1), (8.9, 'Bb', 1), (11.3, 'F', 1), (13.5, 'Gm', 1), (15.8, 'C', 1), (18.0, 'Am', 1), (20.4, 'Bb', 1), (22.4, 'C', .8),
       (25.75, 'F', 1.35), (27.8, 'Bb', 1.1), (29.6, 'C', 1.1), (31.1, 'Dm', 1), (32.5, 'Bb', 1), (33.5, 'C', 1.05), (34.5, 'F', 1.3)]
for i, (t, c, v) in enumerate(SEQ):
    b, u = C[c]; put(M, piano(b), t, .20*v, -.1); put(M, piano(b + 12), t, .12*v, -.1)
    for j, m in enumerate(u): put(M, piano(m), t + .03 + j*.045, .10*v, .1)
    end = SEQ[i+1][0] if i + 1 < len(SEQ) else DUR - .1
    if c and not (t == 22.4): put(M, pad(b + 12, max(1.2, end - t + .5)), t, .022*v, .2)
def at(t): return [s for s in SEQ if s[0] <= t + .01][-1][1]
# caminata: pizzicato + sacudidor a 100 bpm mientras alguien camina; se corta en cada parada
for a, b in [(4.3, 7.1), (9.0, 11.5), (13.6, 16.1), (18.1, 20.6), (22.5, 24.9), (28.7, 31.8)]:
    t = a; i = 0
    while t < b:
        r, u = C[at(t)]; put(M, pizz([u[0], u[1], u[2], u[1]][i % 4] + 12), t, .11 if i % 2 else .15, -.3)
        if i % 2 == 0: put(M, pizz(r + 12 if r < 40 else r), t, .22, 0)
        put(M, hp(noise(.05), 6000) * np.exp(-t_(.05)/.012), t + .15, .025, .35); t += .3; i += 1
# una nota de vibráfono por letra, sobre el acorde
for e in ev('palabra'):
    u = C[at(e['t'] + .05)][1]; lad = sorted({m + 12*o for m in u for o in (0, 1, 2)}); n = min(e['n'], 22)
    for i in range(n): put(M, vibe(lad[min(i, 8) if n < 12 else (i % 6) + (i // 9)] + (0 if n > 12 else 0)), e['t'] + i*(.1 if n < 12 else .085), .075, .25)
for i, m in enumerate([77, 81, 84, 89]): put(M, bell(m), 25.75 + i*.07, .09, .1)
put(M, bell(89), 34.6, .07, .1)
music = [m * 10 ** (-13 * duck / 20) for m in M]
# sonidos
paper = lambda: fade(bp(noise(.16), 1500, 7000) * np.exp(-((t_(.16) - .04)/.035)**2))
foot = lambda: fade(lp(noise(.08), 900) * np.exp(-t_(.08)/.016) + .3*bp(noise(.08), 1500, 4000)*np.exp(-t_(.08)/.008))
def ok(n): return fade(np.concatenate([bell(84 + n*2, .1)*.7, bell(89 + n*2, .9)]))
for i, e in enumerate(ev('paso')): put(X, norm(foot()), e['t'], .075 * e.get('v', 1) * (.85 + .3*rng.random()), .12 if i % 2 else -.12)
put(X, whoosh(1.2), .5, .13, -.2); put(X, whoosh(1.3), 27.75, .15, -.3); put(X, whoosh(.7), 21.0, .06, 0)
for e in ev('tecla'): put(X, norm(clack(1.5)), e['t'], .10, -.2)
for e in ev('ok'): put(X, norm(ok(e['n'])), e['t'], .10, -.1)
for e in ev('papel'): put(X, norm(paper()), e['t'] - .1, .10, -.2); put(X, thump(1, 140), e['t'], .07, -.2)
for e in ev('baldosa'): put(X, norm(clack(1.9 + .02*e['i'])), e['t'], .055, -.2)
for e in ev('sello'): put(X, thump(1, 85), e['t'], .28, 0); put(X, norm(clack(.7)), e['t'], .14, 0)
for e in ev('mueble'): put(X, thump(1, 95 + 12*e['i']), e['t'] + .12, .14, -.2)
sea = lp(hp(brown(DUR), 60), 900) * (.6 + .4*np.sin(2*np.pi*t_(DUR)/7.5))       # mar de fondo
gap = np.ones(N)                                                                  # casi silencio: justo antes de "publicado"
g0, g1 = int(24.95*SR), int(25.72*SR); gap[g0:g1] = .12; gap = np.convolve(gap, np.ones(2400)/2400, 'same'); gap[:2400] = 1; gap[-2400:] = 1
ir = rng.standard_normal((2, int(.9*SR))) * np.exp(-np.arange(int(.9*SR))/SR/.22); ir = [lp(r, 4500)/np.sqrt((r**2).sum()) for r in ir]
out = []
for c in range(2):
    wet = fftconvolve(music[c] + .6*X[c], ir[c])[:N] * .16
    y = (music[c] + wet) * gap + X[c] * 10 ** (-4*duck/20) + .012*norm(sea)*gap*.8 + vo
    y[-int(1.2*SR):] *= np.linspace(1, 0, int(1.2*SR)) ** 1.5; out.append(y)
Y = np.stack(out, 1); Y *= .85 / np.abs(Y).max(); sf.write(OUT, Y, SR)
rms = lambda z, m: 20*np.log10(np.sqrt(np.mean(z[m]**2)) + 1e-9); a = act > 0
print('voz sobre música y sonidos: %.1f dB' % (rms(vo, a) - rms(music[0] + X[0], a)))
