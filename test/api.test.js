'use strict';

const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.ADMIN_PASSWORD = 'secreto';
process.env.SESSION_SECRET = 'test-secret';
const { openDb, setSettings } = require('../src/db');
const { createApp } = require('../src/app');
const { seedIfEmpty } = require('../src/seed');

let server;
let base;
let cookie = '';

async function req(method, url, body, headers = {}) {
  const opts = { method, headers: { ...headers } };
  if (cookie) opts.headers.cookie = cookie;
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) {
    opts.headers['content-type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(base + url, opts);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* no json */
  }
  return { status: res.status, json, text, headers: res.headers };
}

let DB;
let CV_DIR;
test.before(async () => {
  const db = openDb(':memory:');
  DB = db;
  CV_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-cv-'));
  seedIfEmpty(db);
  setSettings(db, { public_free_posting: '1' });
  const app = createApp(db, { uploadDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mo-up-')), applicationsDir: CV_DIR });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test('lista, filtra, ordena y pagina', async () => {
  const all = await req('GET', '/api/listings?category=alquileres');
  assert.equal(all.status, 200);
  assert.equal(all.json.total, 3);
  const cheap = await req('GET', '/api/listings?category=alquileres&currency=UYU&sort=price_asc');
  assert.deepEqual(cheap.json.items.map((i) => i.price), [14000, 22000]);
  const q = await req('GET', '/api/listings?q=parrillero');
  assert.equal(q.json.total, 1);
  const loc = await req('GET', '/api/listings?location=San%20Carlos');
  assert.ok(loc.json.items.every((i) => i.location === 'San Carlos'));
  const page2 = await req('GET', '/api/listings?pageSize=4&page=2');
  assert.equal(page2.json.page, 2);
  assert.equal(page2.json.items.length, 4);
  assert.ok(!('status' in page2.json.items[0]), 'no expone columnas internas');
});

test('publicación del público queda pendiente y valida campos', async () => {
  const bad = new FormData();
  bad.set('category', 'empleo-maldonado');
  bad.set('title', 'x');
  const r1 = await req('POST', '/api/listings', bad);
  assert.equal(r1.status, 400);
  assert.ok(r1.json.fields.title && r1.json.fields.accept_terms);

  const fd = new FormData();
  fd.set('category', 'empleo-maldonado');
  fd.set('title', 'Cocinero para parador');
  fd.set('description', 'Parador en Playa Brava busca cocinero con experiencia.');
  fd.set('contact_phone', '099111222');
  fd.set('accept_terms', 'on');
  const r2 = await req('POST', '/api/listings', fd);
  assert.equal(r2.status, 201);
  assert.equal(r2.json.status, 'pending');
  const pub = await req('GET', `/api/listings/${r2.json.id}`);
  assert.equal(pub.status, 404, 'no visible hasta aprobar');
});

test('admin requiere login, aprueba y dispara alertas', async () => {
  assert.equal((await req('GET', '/api/admin/stats')).status, 401);
  assert.equal((await req('POST', '/api/admin/login', { password: 'mal' })).status, 401);
  const login = await req('POST', '/api/admin/login', { password: 'secreto' });
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie').split(';')[0];

  const sub = await req('POST', '/api/subscriptions', { email: 'Ana@Example.com', categories: ['empleo-maldonado'], keywords: 'cocinero', frequency: 'instant' });
  assert.equal(sub.status, 201);

  const pending = await req('GET', '/api/admin/listings?status=pending');
  assert.equal(pending.json.total, 1);
  const id = pending.json.items[0].id;
  const upd = await req('PUT', `/api/admin/listings/${id}`, { status: 'approved' });
  assert.equal(upd.json.status, 'approved');
  assert.ok(upd.json.published_at);
  assert.equal((await req('GET', `/api/listings/${id}`)).status, 200);

  const outbox = await req('GET', '/api/admin/outbox');
  assert.ok(outbox.json.some((m) => m.to_email === 'ana@example.com' && m.subject.includes('Cocinero')));

  const bulk = await req('POST', '/api/admin/listings/bulk', { ids: [id], action: 'feature' });
  assert.equal(bulk.json.affected, 1);
  cookie = '';
});

test('suscripción existente no se sobrescribe ni se expone', async () => {
  const r = await req('POST', '/api/subscriptions', { email: 'ana@example.com', categories: [], frequency: 'weekly' });
  assert.equal(r.status, 200);
  assert.equal(r.json.existing, true);
  assert.equal(r.json.subscription, undefined);
});

test('AdSense: ads.txt e inyección del script', async () => {
  assert.equal((await req('GET', '/ads.txt')).status, 404);
  const login = await req('POST', '/api/admin/login', { password: 'secreto' });
  cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await req('PUT', '/api/admin/settings', { adsense_client: 'pub-123' })).status, 400);
  await req('PUT', '/api/admin/settings', { adsense_enabled: '1', adsense_client: 'ca-pub-1234567890123456' });
  cookie = '';
  const ads = await req('GET', '/ads.txt');
  assert.match(ads.text, /google\.com, pub-1234567890123456, DIRECT/);
  const home = await req('GET', '/');
  assert.match(home.text, /adsbygoogle\.js\?client=ca-pub-1234567890123456/);
});

test('páginas para buscadores: sitemap, secciones y avisos con contenido y datos estructurados', async () => {
  const sm = await req('GET', '/sitemap.xml');
  assert.equal(sm.status, 200);
  assert.match(sm.text, /\/empleo-maldonado<\/loc>/);
  const id = sm.text.match(/\/aviso\/(\d+)</)[1];
  const page = await req('GET', `/aviso/${id}`);
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, /http-equiv="refresh"/, 'no redirige: Google indexa la página');
  assert.match(page.text, /<link rel="canonical" href="[^"]+\/aviso\/\d+"/);
  assert.match(page.text, /application\/ld\+json/);
  const sec = await req('GET', '/empleo-maldonado');
  assert.equal(sec.status, 200);
  assert.match(sec.text, /<h1>[^<]*Empleo Maldonado<\/h1>/);
  assert.match(sec.text, /JobPosting|ItemList/);
  assert.equal((await req('GET', '/aviso/999999')).status, 200, 'aviso inexistente lleva al inicio');
  const home = await req('GET', '/');
  assert.match(home.text, /"@type":"WebSite"/);
  assert.match(home.text, /href="\/alquileres"/);
});

test('Empleos públicos: solo publica el administrador', async () => {
  const { ACCOUNT_TYPES } = require('../src/categories');
  assert.ok(ACCOUNT_TYPES.every((t) => !t.categories.includes('empleo-publico')));
  const fd = new FormData();
  fd.set('category', 'empleo-publico');
  fd.set('title', 'Llamado de prueba');
  fd.set('description', 'Descripción suficientemente larga para el llamado de prueba.');
  fd.set('accept_terms', 'on');
  const r = await req('POST', '/api/listings', fd);
  assert.equal(r.status, 400);
  assert.ok(r.json.fields.category);
});

test('postularse a un empleo: el CV le llega por email a la empresa, con respuesta al postulante', async () => {
  const job = DB.prepare("SELECT id, contact_email FROM listings WHERE category = 'empleo-maldonado' AND contact_email <> '' LIMIT 1").get();
  const detail = await req('GET', `/api/listings/${job.id}`);
  assert.equal(detail.json.can_apply, true);
  const rental = DB.prepare("SELECT id FROM listings WHERE category = 'alquileres' LIMIT 1").get();
  assert.equal((await req('GET', `/api/listings/${rental.id}`)).json.can_apply, false);

  const form = (extra = {}) => {
    const fd = new FormData();
    fd.set('name', 'Lucía Fernández');
    fd.set('email', 'lucia@example.com');
    fd.set('phone', '099 111 222');
    fd.set('message', 'Tengo experiencia en temporada.');
    fd.set('accept', 'on');
    fd.set('cv', new Blob(['%PDF-1.4 cv'], { type: 'application/pdf' }), 'mi cv.pdf');
    for (const [k, v] of Object.entries(extra)) v === null ? fd.delete(k) : fd.set(k, v);
    return fd;
  };
  const noCv = await req('POST', `/api/listings/${job.id}/apply`, form({ cv: null }));
  assert.equal(noCv.status, 400);
  assert.ok(noCv.json.fields.cv);
  const bad = new FormData();
  bad.set('name', 'X Y');
  bad.set('email', 'x@example.com');
  bad.set('accept', 'on');
  bad.set('cv', new Blob(['hola'], { type: 'text/plain' }), 'cv.txt');
  assert.equal((await req('POST', `/api/listings/${job.id}/apply`, bad)).status, 400);

  const ok = await req('POST', `/api/listings/${job.id}/apply`, form());
  assert.equal(ok.status, 201);
  const mail = DB.prepare("SELECT * FROM outbox WHERE subject LIKE '%Nuevo postulante%' ORDER BY id DESC").get();
  assert.equal(mail.to_email, job.contact_email);
  assert.equal(mail.reply_to, 'lucia@example.com');
  const att = JSON.parse(mail.attachments);
  assert.equal(att[0].filename, 'CV-Lucia-Fernandez.pdf');
  assert.ok(fs.existsSync(att[0].path));
  assert.ok(att[0].path.startsWith(CV_DIR), 'el CV se guarda fuera de la carpeta pública');
  assert.ok(DB.prepare("SELECT 1 FROM outbox WHERE to_email = 'lucia@example.com' AND subject LIKE 'Tu postulación%'").get());

  assert.equal((await req('POST', `/api/listings/${job.id}/apply`, form())).status, 409, 'no se duplica');
  assert.equal((await req('POST', `/api/listings/${rental.id}/apply`, form({ email: 'otra@example.com' }))).status, 404);
  assert.equal((await req('GET', '/api/admin/applications')).status, 401);
});

test('panel de postulantes: perfil sin datos sensibles, CV guardado, postular con un toque y ver si lo vieron', async () => {
  const saved = cookie;
  cookie = '';
  try {
    const bad = await req('POST', '/api/candidato/register', { name: 'A', email: 'x', password: '1', accept_terms: false });
    assert.equal(bad.status, 400);
    assert.ok(bad.json.fields.email && bad.json.fields.password && bad.json.fields.accept_terms && bad.json.fields.name);
    const reg = await req('POST', '/api/candidato/register', { name: 'Martín Pérez', email: 'martin@example.com', password: 'clave1234', phone: '099 222 333', accept_terms: true, cedula: '1.234.567-8' });
    assert.equal(reg.status, 201);
    const cols = DB.prepare('PRAGMA table_info(candidates)').all().map((c) => c.name);
    assert.ok(!cols.some((c) => /cedula|documento|birth|nacimiento|address|direccion/i.test(c)), 'no se guardan datos sensibles');
    cookie = reg.headers.get('set-cookie').split(';')[0];
    assert.equal((await req('GET', '/api/candidato/me')).json.candidate.email, 'martin@example.com');
    assert.equal((await req('PUT', '/api/candidato/me', { location: 'Marte' })).status, 400);
    const upd = await req('PUT', '/api/candidato/me', { wanted: 'Cocinero', location: 'Maldonado', availability: 'Inmediata', about: 'Experiencia en cocina.' });
    assert.equal(upd.json.candidate.wanted, 'Cocinero');

    const fd = new FormData();
    fd.set('cv', new Blob(['%PDF-1.4 perfil'], { type: 'application/pdf' }), 'Martin CV.pdf');
    const cv = await req('POST', '/api/candidato/cv', fd);
    assert.equal(cv.status, 200);
    assert.equal(cv.json.candidate.has_cv, true);
    assert.equal((await req('GET', '/api/candidato/cv')).status, 200);

    const job = DB.prepare("SELECT l.id FROM listings l WHERE category = 'empleo-pais' AND contact_email <> '' LIMIT 1").get();
    assert.equal((await req('PUT', `/api/candidato/saved/${job.id}`)).json.saved, true);
    assert.equal((await req('GET', '/api/candidato/saved')).json.length, 1);
    assert.equal((await req('GET', `/api/candidato/listing/${job.id}`)).json.saved, true);

    const ap = new FormData();
    ap.set('name', 'Martín Pérez');
    ap.set('email', 'martin@example.com');
    ap.set('accept', 'on');
    ap.set('use_saved_cv', 'on');
    const res = await req('POST', `/api/listings/${job.id}/apply`, ap);
    assert.equal(res.status, 201, res.text);
    const row = DB.prepare('SELECT * FROM applications WHERE id = ?').get(res.json.id);
    assert.ok(row.candidate_id, 'queda vinculada al perfil');
    assert.ok(fs.existsSync(path.join(CV_DIR, row.cv_file)));
    const mail = DB.prepare("SELECT attachments FROM outbox WHERE subject LIKE '%Nuevo postulante: Martín%'").get();
    assert.equal(JSON.parse(mail.attachments)[0].filename, 'CV-Martin-Perez.pdf');

    let mine = (await req('GET', '/api/candidato/applications')).json;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].seen_at, null);
    DB.prepare("UPDATE applications SET seen_at = '2027-01-01T10:00:00Z' WHERE id = ?").run(row.id);
    mine = (await req('GET', '/api/candidato/applications')).json;
    assert.ok(mine[0].seen_at, 've que la empresa abrió su CV');
    assert.equal((await req('GET', `/api/candidato/listing/${job.id}`)).json.applied, true);

    assert.equal((await req('DELETE', '/api/candidato/me', { password: 'mala' })).status, 400);
    const perfilCv = DB.prepare("SELECT cv_file FROM candidates WHERE email = 'martin@example.com'").get().cv_file;
    assert.equal((await req('DELETE', '/api/candidato/me', { password: 'clave1234' })).status, 200);
    assert.equal(DB.prepare("SELECT COUNT(*) n FROM candidates WHERE email = 'martin@example.com'").get().n, 0);
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(!fs.existsSync(path.join(CV_DIR, perfilCv)), 'se borra su CV guardado');
    assert.ok(fs.existsSync(path.join(CV_DIR, row.cv_file)), 'la copia enviada a la empresa sigue disponible para ella');
  } finally {
    cookie = saved;
  }
});

test('los postulantes no pueden publicar ni crear cuentas de anunciante', async () => {
  const saved = cookie;
  cookie = '';
  try {
    const reg = await req('POST', '/api/candidato/register', { name: 'Ana Gómez', email: 'ana.postula@example.com', password: 'clave1234', accept_terms: true });
    cookie = reg.headers.get('set-cookie').split(';')[0];
    const fd = new FormData();
    fd.set('category', 'avisos-maldonado');
    fd.set('title', 'Vendo bicicleta en buen estado');
    fd.set('description', 'Bicicleta rodado 26 en muy buen estado, poco uso.');
    fd.set('contact_phone', '099123456');
    fd.set('accept_terms', 'on');
    const pub = await req('POST', '/api/listings', fd);
    assert.equal(pub.status, 403);
    assert.match(pub.json.error, /postulante/);
    const adv = await req('POST', '/api/account/register', { type: 'empresa', name: 'Ana', business_name: 'X', rut: '211003420017', email: 'ana.emp@example.com', password: 'clave1234', accept_terms: true });
    assert.equal(adv.status, 403);
    assert.equal((await req('GET', '/api/listings?category=empleo-maldonado')).status, 200, 'sí puede ver ofertas');
  } finally {
    cookie = saved;
  }
});
