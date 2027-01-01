'use strict';

const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.ADMIN_PASSWORD = 'secreto';
process.env.SESSION_SECRET = 'test-secret';
process.env.PAYMENTS_DEMO = '1';

let server;

/** El vencimiento guardado cae dentro del minuto esperado. */
function assertNear(iso, expectedMs) {
  assert.ok(Math.abs(Date.parse(iso) - expectedMs) < 60000, `${iso} debería ser ${new Date(expectedMs).toISOString()}`);
}
let base;

function client(ip) {
  const jar = new Map();
  return async function req(method, url, body) {
    const opts = { method, headers: ip ? { 'x-forwarded-for': ip } : {} };
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookie) opts.headers.cookie = cookie;
    if (body instanceof FormData) opts.body = body;
    else if (body !== undefined) {
      opts.headers['content-type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(base + url, opts);
    const set = res.headers.getSetCookie();
    for (const c of set) {
      const [k, v] = c.split(';')[0].split(/=(.*)/s);
      if (v) jar.set(k, v);
      else jar.delete(k);
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* no json */
    }
    return { status: res.status, json };
  };
}

const listingForm = (extra = {}) => {
  const fd = new FormData();
  const data = {
    category: 'empleo-maldonado',
    title: 'Encargado de depósito',
    description: 'Empresa de logística busca encargado de depósito con experiencia.',
    contact_phone: '099123456',
    ...extra,
  };
  for (const [k, v] of Object.entries(data)) fd.set(k, v);
  return fd;
};

let db;
test.before(async () => {
  const { openDb, setSettings } = require('../src/db');
  const { createApp } = require('../src/app');
  db = openDb(':memory:');
  const app = createApp(db, { uploadDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mo-up-')), receiptDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mo-rc-')) });
  setSettings(db, { transfer_account_uyu: '1234567', transfer_holder: 'Maldonado Oportunidades', transfer_holder_doc: '210000000011' });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  server.close();
});

test('registro, login y permisos por tipo de cuenta', async () => {
  const req = client();
  const bad = await req('POST', '/api/account/register', { type: 'empresa', email: 'x', password: '1' });
  assert.equal(bad.status, 400);
  assert.ok(bad.json.fields.email && bad.json.fields.password && bad.json.fields.business_name);

  const r = await req('POST', '/api/account/register', {
    type: 'servicios', name: 'Juan Pérez', business_name: 'Plomería Juan', email: 'juan@example.com', password: 'clave1234', accept_terms: true,
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.user.type, 'servicios');
  assert.equal((await req('GET', '/api/account/me')).json.user.email, 'juan@example.com');

  // Servicios no puede publicar empleos ni alquileres
  const wrong = await req('POST', '/api/account/listings', listingForm());
  assert.equal(wrong.status, 400);
  assert.ok(wrong.json.fields.category);

  await req('POST', '/api/account/logout');
  assert.equal((await req('GET', '/api/account/me')).json.user, null);
  assert.equal((await req('POST', '/api/account/login', { email: 'juan@example.com', password: 'mala' })).status, 401);
  assert.equal((await req('POST', '/api/account/login', { email: 'JUAN@example.com', password: 'clave1234' })).status, 200);

  const plans = await req('GET', '/api/account/plans');
  assert.ok(plans.json.plans.length >= 1);
  assert.ok(plans.json.plans.every((p) => p.account_type === 'servicios'));
});

test('empresa: aviso sin pagar no se publica; transferencia confirmada por admin lo publica', async () => {
  const req = client();
  await req('POST', '/api/account/register', {
    type: 'empresa', name: 'Ana', business_name: 'Logística del Este', rut: '21.123456.001-9', email: 'ana@empresa.com', password: 'clave1234', accept_terms: 'on',
  });
  const created = await req('POST', '/api/account/listings', listingForm());
  assert.equal(created.status, 201);
  assert.equal(created.json.payment_status, 'unpaid');
  assert.equal(created.json.company, 'Logística del Este');
  const id = created.json.id;
  assert.equal((await client()('GET', `/api/listings/${id}`)).status, 404);

  const plan = (await req('GET', '/api/account/plans')).json.plans[0];
  const pay = await req('POST', `/api/account/listings/${id}/checkout`, { plan_id: plan.id, method: 'transfer' });
  assert.equal(pay.status, 201);
  assert.equal(pay.json.status, 'pending');

  // Datos de Itaú y comprobante
  const detail = await req('GET', `/api/account/payments/${pay.json.id}`);
  assert.equal(detail.json.transfer.bank, 'Itaú');
  assert.equal(detail.json.transfer.account, '1234567');
  assert.equal(detail.json.has_receipt, false);
  const badFile = new FormData();
  badFile.set('receipt', new Blob(['hola'], { type: 'text/plain' }), 'x.txt');
  assert.equal((await req('POST', `/api/account/payments/${pay.json.id}/receipt`, badFile)).status, 400);
  const rc = new FormData();
  rc.set('receipt', new Blob(['%PDF-1.4 comprobante'], { type: 'application/pdf' }), 'comprobante.pdf');
  rc.set('payer_note', 'Operación 998877');
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('contact_email', 'admin@maldonado.example')").run();
  const up = await req('POST', `/api/account/payments/${pay.json.id}/receipt`, rc);
  assert.equal(up.status, 200);
  assert.equal(up.json.has_receipt, true);
  assert.equal(up.json.receipt_file, undefined, 'no expone el nombre del archivo');
  assert.equal((await req('GET', `/api/account/payments/${pay.json.id}/receipt`)).status, 200);
  assert.equal((await client()('GET', `/api/admin/payments/${pay.json.id}/receipt`)).status, 401);

  // Al subir el comprobante: el anunciante recibe la confirmación y, si hay email de contacto, el admin recibe el aviso con el comprobante adjunto
  const conf = db.prepare("SELECT * FROM outbox WHERE subject LIKE 'Recibimos tu comprobante%' ORDER BY id DESC").get();
  assert.ok(conf, 'confirmación al anunciante');
  const adminMail = db.prepare("SELECT * FROM outbox WHERE subject LIKE '%Ya transfirió%' ORDER BY id DESC").get();
  {
    assert.ok(adminMail, 'aviso al admin');
    assert.match(adminMail.body, /Operación 998877/);
    const att = JSON.parse(adminMail.attachments);
    assert.equal(att.length, 1);
    assert.ok(fs.existsSync(att[0].path));
    assert.match(att[0].filename, /^comprobante-pago-\d+\.pdf$/);
  }

  // Otra empresa no puede ver ni pagar ese aviso
  const other = client();
  await other('POST', '/api/account/register', { type: 'empresa', name: 'Otro', business_name: 'Otra SA', rut: '211003420017', email: 'otro@empresa.com', password: 'clave1234', accept_terms: true });
  assert.equal((await other('GET', `/api/account/listings/${id}`)).status, 404);
  assert.equal((await other('GET', `/api/account/payments/${pay.json.id}`)).status, 404);
  assert.equal((await other('GET', `/api/account/payments/${pay.json.id}/receipt`)).status, 404);

  const admin = client();
  await admin('POST', '/api/admin/login', { password: 'secreto' });
  assert.equal((await admin('GET', `/api/admin/payments/${pay.json.id}/receipt`)).status, 200);
  const ok = await admin('POST', `/api/admin/payments/${pay.json.id}/approve`, {});
  assert.equal(ok.json.ok, true);
  const again = await admin('POST', `/api/admin/payments/${pay.json.id}/approve`, {});
  assert.equal(again.json.ok, false, 'no se aplica dos veces');

  const pub = await client()('GET', `/api/listings/${id}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.json.advertiser.name, 'Logística del Este');
  const l = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
  assert.equal(l.payment_status, 'paid');
  assertNear(l.expires_at, Date.now() + plan.duration_days * 86400000);

  // Pausar lo oculta
  await req('POST', `/api/account/listings/${id}/pause`, { paused: true });
  assert.equal((await client()('GET', `/api/listings/${id}`)).status, 404);
  await req('POST', `/api/account/listings/${id}/pause`, { paused: false });
  assert.equal((await client()('GET', `/api/listings/${id}`)).status, 200);

  // Suspender la cuenta lo oculta
  const uid = db.prepare("SELECT id FROM users WHERE email = 'ana@empresa.com'").get().id;
  await admin('PUT', `/api/admin/users/${uid}`, { active: false });
  assert.equal((await client()('GET', `/api/listings/${id}`)).status, 404);
  assert.equal((await req('GET', '/api/account/me')).json.user, null);
});

test('alquileres: plan destacado por transferencia y medios de pago disponibles', async () => {
  const req = client();
  await req('POST', '/api/account/register', { type: 'alquileres', name: 'Laura', email: 'laura@example.com', password: 'clave1234', accept_terms: true });
  const created = await req('POST', '/api/account/listings', listingForm({ category: 'alquileres', title: 'Casa en Punta Ballena', price: '1200', currency: 'USD' }));
  assert.equal(created.status, 201);
  const plans = await req('GET', '/api/account/plans');
  assert.ok(!plans.json.methods.includes('mercadopago'), 'no se ofrece Mercado Pago');
  assert.ok(plans.json.methods.includes('transfer'));
  const featured = plans.json.plans.find((p) => p.featured);
  assert.equal((await req('POST', `/api/account/listings/${created.json.id}/checkout`, { plan_id: featured.id, method: 'mercadopago' })).status, 400);
  const pay = await req('POST', `/api/account/listings/${created.json.id}/checkout`, { plan_id: featured.id, method: 'transfer' });
  assert.equal(pay.status, 201);
  const admin = client();
  await admin('POST', '/api/admin/login', { password: 'secreto' });
  await admin('POST', `/api/admin/payments/${pay.json.id}/approve`, {});
  const p = await req('GET', `/api/account/payments/${pay.json.id}`);
  assert.equal(p.json.status, 'approved');
  assert.equal(p.json.listing.status, 'approved');
  const pub = await client()('GET', `/api/listings/${created.json.id}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.json.featured, 1);
  assert.equal((await fetch(`${base}/api/payments/mercadopago/webhook`, { method: 'POST' })).status, 404, 'ya no existe el webhook');
});

test('modo demo y renovación suman días', async () => {
  const req = client();
  await req('POST', '/api/account/register', { type: 'servicios', name: 'Pepe', email: 'pepe@example.com', password: 'clave1234', accept_terms: true });
  const created = await req('POST', '/api/account/listings', listingForm({ category: 'avisos-maldonado', title: 'Clases de guitarra' }));
  const plan = (await req('GET', '/api/account/plans')).json.plans[0];
  const p1 = await req('POST', `/api/account/listings/${created.json.id}/checkout`, { plan_id: plan.id, method: 'demo' });
  assert.equal(p1.json.status, 'approved');
  await req('POST', `/api/account/listings/${created.json.id}/checkout`, { plan_id: plan.id, method: 'demo' });
  const l = db.prepare('SELECT expires_at FROM listings WHERE id = ?').get(created.json.id);
  assertNear(l.expires_at, Date.now() + 2 * plan.duration_days * 86400000);
  const adv = await client()('GET', `/api/advertisers/${created.json.user_id}`);
  assert.equal(adv.json.listings.total, 1);
});

test('transferencia no disponible en una moneda sin cuenta cargada', async () => {
  const req = client();
  await req('POST', '/api/account/register', { type: 'alquileres', name: 'Mario', email: 'mario@example.com', password: 'clave1234', accept_terms: true });
  const created = await req('POST', '/api/account/listings', listingForm({ category: 'alquileres', title: 'Apartamento en Piriápolis' }));
  const admin = client();
  await admin('POST', '/api/admin/login', { password: 'secreto' });
  const plan = await admin('POST', '/api/admin/plans', { account_type: 'alquileres', name: 'Plan en dólares', price: 20, currency: 'USD', duration_days: 30 });
  const r = await req('POST', `/api/account/listings/${created.json.id}/checkout`, { plan_id: plan.json.id, method: 'transfer' });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /dólares/);
});

test('publicar sin cuenta está desactivado por defecto', async () => {
  const fd = listingForm();
  fd.set('accept_terms', 'on');
  assert.equal((await client()('POST', '/api/listings', fd)).status, 403);
});

test('planes por semanas con destacado +20% y baja automática al terminar el tiempo pagado', async () => {
  const { expireFeatured } = require('../src/listings');
  const req = client();
  const reg = await req('POST', '/api/account/register', { type: 'empresa', name: 'Sofía', business_name: 'Parador del Este', rut: '211003420017', email: 'sofia@example.com', password: 'clave1234', accept_terms: true });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
  const plansRes = await req('GET', '/api/account/plans');
  assert.equal(plansRes.status, 200, JSON.stringify(plansRes.json));
  const plans = plansRes.json.plans;
  const byName = Object.fromEntries(plans.map((p) => [p.name, p]));
  assert.equal(byName['Impulso – 1 semana'].price, 3900);
  assert.equal(byName['Impulso – 1 semana'].duration_days, 7);
  assert.equal(byName['Impulso – 1 semana (destacado)'].price, 4680);
  assert.equal(byName['Presencia Total – 1 mes'].price, 24900);
  assert.equal(byName['Presencia Total – 1 mes (destacado)'].price, 29880);
  assert.equal(byName['Solo historias'].price, 1250);
  assert.equal(byName['Solo historias'].duration_days, 1);
  assert.equal(byName['Completa'].price, 1900);
  assert.equal(byName['Completa'].duration_days, 5);
  assert.equal(byName['Impulso – 2 semanas'].price, 6900);
  assert.equal(byName['Alcance – 1 semana'].price, 5900);
  assert.equal(byName['Alcance – 2 semanas'].price, 10500);
  assert.equal(byName['Presencia Total – 2 semanas'].price, 13900);
  for (const p of plans.filter((x) => x.featured)) {
    const base = byName[p.name.replace(' (destacado)', '')];
    assert.equal(p.price, Math.round(base.price * 1.2), p.name);
    assert.equal(p.duration_days, base.duration_days);
  }

  const created = await req('POST', '/api/account/listings', listingForm({ category: 'empleo-maldonado', title: 'Cocinero para temporada' }));
  const id = created.json.id;
  const plan = byName['Alcance – 1 semana (destacado)'];
  const pay = await req('POST', `/api/account/listings/${id}/checkout`, { plan_id: plan.id, method: 'demo' });
  assert.equal(pay.json.status, 'approved');
  let l = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
  assertNear(l.expires_at, Date.now() + 7 * 86400000);
  assert.equal(l.featured, 1);
  assertNear(l.featured_until, Date.now() + 7 * 86400000);
  assert.equal((await client()('GET', `/api/listings/${id}`)).status, 200);

  // Un minuto después del vencimiento el aviso ya no se muestra y pierde el destacado
  const past = new Date(Date.now() - 60000).toISOString();
  db.prepare('UPDATE listings SET expires_at = ?, featured_until = ? WHERE id = ?').run(past, past, id);
  assert.equal((await client()('GET', `/api/listings/${id}`)).status, 404);
  assert.equal(expireFeatured(db) >= 1, true);
  l = db.prepare('SELECT featured, featured_until FROM listings WHERE id = ?').get(id);
  assert.equal(l.featured, 0);
  assert.equal(l.featured_until, null);
  const stats = (await req('GET', '/api/account/stats')).json;
  assert.equal(stats.expired, 1);
  assert.equal(stats.active, 0);

  // Renovar con un plan común lo vuelve a publicar desde ahora, sin destacado
  await req('POST', `/api/account/listings/${id}/checkout`, { plan_id: byName['Impulso – 2 semanas'].id, method: 'demo' });
  l = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
  assertNear(l.expires_at, Date.now() + 14 * 86400000);
  assert.equal(l.featured, 0);
  assert.equal((await client()('GET', `/api/listings/${id}`)).status, 200);
});

test('renovar un aviso le avisa al administrador por email y se marca en Pagos', async () => {
  const admin = client();
  await admin('POST', '/api/admin/login', { password: 'secreto' });
  await admin('PUT', '/api/admin/settings', { contact_email: 'dueña@maldonado.example' });
  const req = client();
  await req('POST', '/api/account/register', { type: 'servicios', name: 'Rita', email: 'rita@example.com', password: 'clave1234', accept_terms: true });
  const created = await req('POST', '/api/account/listings', listingForm({ category: 'avisos-maldonado', title: 'Limpieza de piscinas' }));
  const id = created.json.id;
  const plans = (await req('GET', '/api/account/plans')).json.plans;
  const plan = plans.find((p) => p.name === 'Impulso – 1 semana');
  const mails = () => db.prepare("SELECT subject, body FROM outbox WHERE to_email = 'dueña@maldonado.example' AND subject LIKE 'Renovación%'").all();

  // Primera compra: no es renovación
  const first = await req('POST', `/api/account/listings/${id}/checkout`, { plan_id: plan.id, method: 'demo' });
  assert.equal(first.json.renewal, 0);
  assert.equal(mails().length, 0);

  // Renovar: avisa al admin con el plan, el monto y el vencimiento actual
  const again = await req('POST', `/api/account/listings/${id}/checkout`, { plan_id: plan.id, method: 'transfer' });
  assert.equal(again.status, 201);
  assert.equal(again.json.renewal, 1);
  const sent = mails();
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /Limpieza de piscinas/);
  assert.match(sent[0].body, /Rita \(rita@example\.com\) eligió renovar/);
  assert.match(sent[0].body, /Impulso – 1 semana — \$ 3\.900/);
  assert.match(sent[0].body, /vigente hasta el/);
  const pays = (await admin('GET', '/api/admin/payments?status=pending')).json;
  assert.equal(pays.find((p) => p.id === again.json.id).renewal, 1);
});

test('envío de emails por la API de Brevo', async () => {
  const notify = require('../src/notify');
  assert.deepEqual(notify.parseFrom('Maldonado Oportunidades <contacto@ejemplo.com>'), { name: 'Maldonado Oportunidades', email: 'contacto@ejemplo.com' });
  assert.deepEqual(notify.parseFrom('contacto@ejemplo.com'), { email: 'contacto@ejemplo.com' });
});

test('empresas, servicios y alquileres solo publican pagando: no hay planes gratis', async () => {
  const req = client();
  await req('POST', '/api/account/register', {
    type: 'servicios', name: 'Pablo', email: 'pablo@gratis.com', password: 'clave1234', accept_terms: 'on',
  });
  const created = await req('POST', '/api/account/listings', listingForm({ category: 'avisos-maldonado' }));
  assert.equal(created.status, 201);
  const free = Number(db.prepare("INSERT INTO plans (account_type, name, price, duration_days) VALUES ('servicios', 'Gratis', 0, 7)").run().lastInsertRowid);
  const plans = (await req('GET', '/api/account/plans')).json.plans;
  assert.ok(plans.length && plans.every((p) => p.price > 0), 'no se ofrecen planes gratis');
  const pay = await req('POST', `/api/account/listings/${created.json.id}/checkout`, { plan_id: free, method: 'transfer' });
  assert.equal(pay.status, 400);
  assert.equal(db.prepare('SELECT payment_status FROM listings WHERE id = ?').get(created.json.id).payment_status, 'unpaid');
  assert.equal((await client()('GET', `/api/listings/${created.json.id}`)).status, 404, 'no se ve sin pagar');
});

test('Mercado Pago (Checkout Bricks): pago único con exclusividad de rubro, rechazo, aprobación y webhook firmado', async () => {
  const crypto = require('node:crypto');
  const realFetch = globalThis.fetch;
  const calls = [];
  let reply = null;
  globalThis.fetch = async (url, opts = {}) => {
    if (!String(url).startsWith('https://api.mercadopago.com')) return realFetch(url, opts);
    calls.push({ url: String(url), method: opts.method, headers: opts.headers, body: opts.body ? JSON.parse(opts.body) : null });
    return new Response(JSON.stringify(reply(calls.at(-1))), { status: 201, headers: { 'content-type': 'application/json' } });
  };
  process.env.MP_ACCESS_TOKEN = 'TEST-token';
  process.env.MP_PUBLIC_KEY = 'TEST-public';
  try {
    const req = client();
    // Se crea directo en la base: el registro tiene un límite de 10 por hora por IP y las otras pruebas ya lo usan.
    db.prepare("INSERT INTO users (type, email, password_hash, name, business_name, rut, email_verified) VALUES ('empresa', 'laura@mp.example', ?, 'Laura', 'Inmobiliaria Sol', '211003420017', 1)").run(require('../src/auth').hashPassword('clave1234'));
    const login = await req('POST', '/api/account/login', { email: 'laura@mp.example', password: 'clave1234' });
    assert.equal(login.status, 200, JSON.stringify(login.json));
    const created = await req('POST', '/api/account/listings', listingForm({ category: 'empleo-maldonado', title: 'Vendedora para local' }));
    const id = created.json.id;
    const p = (await req('GET', '/api/account/plans')).json;
    assert.ok(p.methods.includes('mercadopago'));
    assert.equal(p.exclusivityPercent, 30);
    const completa = p.plans.find((x) => x.name === 'Completa');

    const pay = await req('POST', `/api/account/listings/${id}/checkout`, { plan_id: completa.id, method: 'mercadopago', exclusive: true });
    assert.equal(pay.status, 201);
    assert.equal(pay.json.status, 'pending');
    assert.equal(pay.json.amount, 2470, '1.900 + 30 % de exclusividad');
    assert.equal(pay.json.exclusive, 1);
    assert.equal((await client()('GET', `/api/listings/${id}`)).status, 404, 'no se publica antes de pagar');
    const detail = (await req('GET', `/api/account/payments/${pay.json.id}`)).json;
    assert.equal(detail.mercadopago.publicKey, 'TEST-public');
    assert.equal(detail.mercadopago.amount, 2470);
    assert.ok(!JSON.stringify(detail).includes('TEST-token'), 'el Access Token nunca llega al navegador');

    const ref = `pago-${pay.json.id}`;
    const formData = { token: 'card-tok', payment_method_id: 'visa', installments: 1, issuer_id: '1', transaction_amount: 1, payer: { email: 'laura@mp.example' } };
    reply = () => ({ id: 111, status: 'rejected', status_detail: 'cc_rejected_insufficient_amount', external_reference: ref, transaction_amount: 2470, currency_id: 'UYU' });
    const rej = await req('POST', `/api/account/payments/${pay.json.id}/mercadopago`, { formData });
    assert.equal(rej.json.status, 'rejected');
    assert.match(rej.json.message, /saldo/);
    assert.equal(rej.json.payment.status, 'pending', 'puede reintentar');
    assert.equal(calls[0].body.transaction_amount, 2470, 'el monto sale del servidor, no del navegador');
    assert.equal(calls[0].body.external_reference, ref);
    assert.ok(calls[0].headers['X-Idempotency-Key']);
    assert.equal(calls[0].headers.Authorization, 'Bearer TEST-token');

    reply = () => ({ id: 222, status: 'approved', status_detail: 'accredited', external_reference: ref, transaction_amount: 2470, currency_id: 'UYU' });
    const ok = await req('POST', `/api/account/payments/${pay.json.id}/mercadopago`, { formData: { ...formData, token: 'card-tok-2' } });
    assert.equal(ok.json.status, 'approved');
    assert.equal(ok.json.payment.status, 'approved');
    assert.notEqual(calls[0].headers['X-Idempotency-Key'], calls[1].headers['X-Idempotency-Key']);
    const l = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
    assertNear(l.expires_at, Date.now() + 5 * 86400000);
    assertNear(l.exclusive_until, Date.now() + 5 * 86400000);
    assert.equal((await client()('GET', `/api/listings/${id}`)).status, 200, 'publicado al acreditarse');
    assert.equal((await req('POST', `/api/account/payments/${pay.json.id}/mercadopago`, { formData })).status, 400, 'no se cobra dos veces');

    // Webhook firmado (p. ej. cupón de Abitab/Redpagos pagado después)
    const created2 = await req('POST', '/api/account/listings', listingForm({ category: 'empleo-maldonado', title: 'Cajero para supermercado' }));
    const solo = p.plans.find((x) => x.name === 'Solo historias');
    const pay2 = (await req('POST', `/api/account/listings/${created2.json.id}/checkout`, { plan_id: solo.id, method: 'mercadopago' })).json;
    assert.equal(pay2.amount, 1250);
    process.env.MP_WEBHOOK_SECRET = 'secreto-webhook';
    reply = () => ({ id: 333, status: 'approved', external_reference: `pago-${pay2.id}`, transaction_amount: 1250, currency_id: 'UYU' });
    const hook = (headers) => realFetch(`${base}/api/mercadopago/webhook?data.id=333&type=payment`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ type: 'payment', data: { id: '333' } }) });
    assert.equal((await hook({})).status, 401, 'sin firma no se acepta');
    const ts = String(Date.now());
    const v1 = crypto.createHmac('sha256', 'secreto-webhook').update(`id:333;request-id:req-1;ts:${ts};`).digest('hex');
    assert.equal((await hook({ 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': 'req-1' })).status, 200);
    assert.equal(db.prepare('SELECT status FROM payments WHERE id = ?').get(pay2.id).status, 'approved');
    assert.equal(calls.at(-1).url, 'https://api.mercadopago.com/v1/payments/333', 'se consulta el pago a la API');

    // Monto que no coincide: no se publica
    const created3 = await req('POST', '/api/account/listings', listingForm({ category: 'empleo-maldonado', title: 'Chofer con libreta' }));
    const pay3 = (await req('POST', `/api/account/listings/${created3.json.id}/checkout`, { plan_id: solo.id, method: 'mercadopago' })).json;
    reply = () => ({ id: 444, status: 'approved', external_reference: `pago-${pay3.id}`, transaction_amount: 10, currency_id: 'UYU' });
    await req('POST', `/api/account/payments/${pay3.id}/mercadopago`, { formData });
    assert.equal(db.prepare('SELECT status FROM payments WHERE id = ?').get(pay3.id).status, 'pending');
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.MP_ACCESS_TOKEN;
    delete process.env.MP_PUBLIC_KEY;
    delete process.env.MP_WEBHOOK_SECRET;
  }
});

test('Mercado Pago: webhook exige secreto y firma vigente, moneda obligatoria, notificaciones repetidas y Confirmar solo para transferencias', async () => {
  const crypto = require('node:crypto');
  const realFetch = globalThis.fetch;
  const mpPayments = new Map(); // respuestas simuladas de GET /v1/payments/:id
  let createReply = null;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (!u.startsWith('https://api.mercadopago.com')) return realFetch(url, opts);
    const m = /\/v1\/payments\/(\w+)$/.exec(u);
    const body = m ? mpPayments.get(m[1]) : createReply();
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  process.env.MP_ACCESS_TOKEN = 'TEST-token';
  process.env.MP_PUBLIC_KEY = 'TEST-public';
  delete process.env.MP_WEBHOOK_SECRET;
  const SECRET = 'clave-de-prueba';
  const sign = (dataId, reqId, ts) => crypto.createHmac('sha256', SECRET).update(`id:${dataId};request-id:${reqId};ts:${ts};`).digest('hex');
  const hook = (dataId, headers = {}) =>
    realFetch(`${base}/api/mercadopago/webhook?data.id=${dataId}&type=payment`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ type: 'payment', action: 'payment.updated', data: { id: String(dataId) } }),
    });
  const signed = (dataId, reqId, ts) => hook(dataId, { 'x-signature': `ts=${ts},v1=${sign(dataId, reqId, ts)}`, 'x-request-id': reqId });
  const nowSec = () => String(Math.floor(Date.now() / 1000));
  const status = (id) => db.prepare('SELECT status FROM payments WHERE id = ?').get(id).status;
  try {
    db.prepare("INSERT INTO users (type, email, password_hash, name, business_name, rut, email_verified) VALUES ('empresa', 'marta@mp.example', ?, 'Marta', 'Parador Sur', '211003420017', 1)").run(require('../src/auth').hashPassword('clave1234'));
    const req = client();
    assert.equal((await req('POST', '/api/account/login', { email: 'marta@mp.example', password: 'clave1234' })).status, 200);
    const plans = (await req('GET', '/api/account/plans')).json.plans;
    const impulso = plans.find((x) => x.name === 'Impulso – 1 semana');
    const newMpPayment = async (title) => {
      const l = await req('POST', '/api/account/listings', listingForm({ category: 'empleo-maldonado', title }));
      const pay = (await req('POST', `/api/account/listings/${l.json.id}/checkout`, { plan_id: impulso.id, method: 'mercadopago' })).json;
      assert.equal(pay.status, 'pending');
      return { listingId: l.json.id, pay };
    };

    // 1) Sin MP_WEBHOOK_SECRET el webhook se rechaza y no activa nada
    const a = await newMpPayment('Mozo para parador');
    mpPayments.set('9001', { id: 9001, status: 'approved', external_reference: `pago-${a.pay.id}`, transaction_amount: 3900, currency_id: 'UYU' });
    assert.equal((await hook('9001')).status, 503);
    assert.equal((await signed('9001', 'r-1', nowSec())).status, 503, 'aunque venga firmada, sin secreto no se procesa');
    assert.equal(status(a.pay.id), 'pending');
    assert.equal((await client()('GET', `/api/listings/${a.listingId}`)).status, 404);

    process.env.MP_WEBHOOK_SECRET = SECRET;
    // 2) Firma inválida, ausente, vieja o del futuro: 401
    assert.equal((await hook('9001')).status, 401, 'sin firma');
    assert.equal((await hook('9001', { 'x-signature': `ts=${nowSec()},v1=${'0'.repeat(64)}`, 'x-request-id': 'r-2' })).status, 401, 'firma inválida');
    assert.equal((await signed('9001', 'r-3', String(Math.floor(Date.now() / 1000) - 600))).status, 401, 'ts de hace 10 minutos');
    assert.equal((await signed('9001', 'r-4', String(Math.floor(Date.now() / 1000) + 600))).status, 401, 'ts 10 minutos en el futuro');
    assert.equal(status(a.pay.id), 'pending');

    // 3) Pago legítimo aprobado con firma vigente (ts en segundos): se publica
    assert.equal((await signed('9001', 'r-5', nowSec())).status, 200);
    assert.equal(status(a.pay.id), 'approved');
    assert.equal((await client()('GET', `/api/listings/${a.listingId}`)).status, 200);
    const exp1 = db.prepare('SELECT expires_at FROM listings WHERE id = ?').get(a.listingId).expires_at;
    assertNear(exp1, Date.now() + 7 * 86400000);
    const mails = () => db.prepare("SELECT COUNT(*) n FROM outbox WHERE to_email = 'marta@mp.example' AND subject LIKE 'Pago confirmado%'").get().n;
    assert.equal(mails(), 1);

    // 4) Notificaciones repetidas (reintentos de Mercado Pago, ts en milisegundos): 200, sin sumar días ni duplicar emails
    assert.equal((await signed('9001', 'r-6', String(Date.now()))).status, 200);
    assert.equal((await signed('9001', 'r-7', nowSec())).status, 200);
    assert.equal(db.prepare('SELECT expires_at FROM listings WHERE id = ?').get(a.listingId).expires_at, exp1);
    assert.equal(mails(), 1);

    // 4b) El data.id firmado y procesado es el de la URL: si solo viene en el cuerpo, no se procesa
    const c = await newMpPayment('Ayudante de cocina para parador');
    mpPayments.set('9004', { id: 9004, status: 'approved', external_reference: `pago-${c.pay.id}`, transaction_amount: 3900, currency_id: 'UYU' });
    const tsC = nowSec();
    const sigNoId = crypto.createHmac('sha256', SECRET).update(`request-id:r-10;ts:${tsC};`).digest('hex');
    const bodyOnly = await realFetch(`${base}/api/mercadopago/webhook?type=payment`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-signature': `ts=${tsC},v1=${sigNoId}`, 'x-request-id': 'r-10' },
      body: JSON.stringify({ type: 'payment', data: { id: '9004' } }),
    });
    assert.equal(bodyOnly.status, 200);
    assert.equal(status(c.pay.id), 'pending', 'un id que no está en la URL no se procesa');
    const otherIdInBody = await realFetch(`${base}/api/mercadopago/webhook?data.id=9004&type=payment`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-signature': `ts=${tsC},v1=${sign('9004', 'r-11', tsC)}`, 'x-request-id': 'r-11' },
      body: JSON.stringify({ type: 'payment', data: { id: '9001' } }),
    });
    assert.equal(otherIdInBody.status, 200);
    assert.equal(status(c.pay.id), 'approved', 'se usa el id de la URL, que es el firmado');

    // 5) Moneda ausente o distinta: no se activa
    const b = await newMpPayment('Bachero para parador');
    mpPayments.set('9002', { id: 9002, status: 'approved', external_reference: `pago-${b.pay.id}`, transaction_amount: 3900 });
    assert.equal((await signed('9002', 'r-8', nowSec())).status, 200);
    assert.equal(status(b.pay.id), 'pending', 'sin currency_id no se publica');
    mpPayments.set('9002', { id: 9002, status: 'approved', external_reference: `pago-${b.pay.id}`, transaction_amount: 3900, currency_id: 'USD' });
    assert.equal((await signed('9002', 'r-9', nowSec())).status, 200);
    assert.equal(status(b.pay.id), 'pending', 'moneda distinta no se publica');
    createReply = () => ({ id: 9003, status: 'approved', status_detail: 'accredited', external_reference: `pago-${b.pay.id}`, transaction_amount: 3900, currency_id: '' });
    await req('POST', `/api/account/payments/${b.pay.id}/mercadopago`, { formData: { token: 't', payment_method_id: 'visa', installments: 1, payer: { email: 'marta@mp.example' } } });
    assert.equal(status(b.pay.id), 'pending', 'moneda vacía en la respuesta del Brick tampoco');
    assert.equal((await client()('GET', `/api/listings/${b.listingId}`)).status, 404);

    // 6) Admin → Pagos: Confirmar no aprueba pagos de Mercado Pago pendientes
    const admin = client();
    await admin('POST', '/api/admin/login', { password: 'secreto' });
    const manual = await admin('POST', `/api/admin/payments/${b.pay.id}/approve`, {});
    assert.equal(manual.status, 400);
    assert.match(manual.json.error, /transferencias/);
    assert.equal(status(b.pay.id), 'pending');
    assert.equal((await client()('GET', `/api/listings/${b.listingId}`)).status, 404);

    // …y sí confirma transferencias
    const t = await req('POST', '/api/account/listings', listingForm({ category: 'empleo-maldonado', title: 'Cajera para parador' }));
    const tp = (await req('POST', `/api/account/listings/${t.json.id}/checkout`, { plan_id: impulso.id, method: 'transfer' })).json;
    assert.equal((await admin('POST', `/api/admin/payments/${tp.id}/approve`, {})).status, 200);
    assert.equal(status(tp.id), 'approved');
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.MP_ACCESS_TOKEN;
    delete process.env.MP_PUBLIC_KEY;
    delete process.env.MP_WEBHOOK_SECRET;
  }
});

test('empresas: el RUT es obligatorio y válido al registrarse, en el perfil y para pagar', async () => {
  const { validRut } = require('../src/account');
  assert.equal(validRut('211003420017'), true);
  assert.equal(validRut('21.100342.001-7'), true, 'acepta puntos y guiones');
  assert.equal(validRut('211003420018'), false, 'dígito verificador incorrecto');
  assert.equal(validRut('2110034200'), false, 'menos de 12 dígitos');
  assert.equal(validRut(''), false);

  const req = client('203.0.113.70');
  const base = { type: 'empresa', name: 'Rosa', business_name: 'Rosa SRL', email: 'rosa@rut.example', password: 'clave1234', accept_terms: true };
  const sin = await req('POST', '/api/account/register', base);
  assert.equal(sin.status, 400);
  assert.ok(sin.json.fields.rut, 'sin RUT no se registra');
  const mal = await req('POST', '/api/account/register', { ...base, rut: '123' });
  assert.equal(mal.status, 400);
  assert.ok(mal.json.fields.rut);
  const ok = await req('POST', '/api/account/register', { ...base, rut: '21.100342.001-7' });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.user.rut, '211003420017', 'se guarda solo con dígitos');

  // No se puede borrar ni cambiar por uno inválido desde el perfil
  assert.equal((await req('PUT', '/api/account/me', { rut: '' })).status, 400);
  assert.equal((await req('PUT', '/api/account/me', { rut: '211003420018' })).status, 400);
  assert.equal((await req('PUT', '/api/account/me', { phone: '099 123 456' })).status, 200, 'editar otros datos no exige reenviar el RUT');

  // Otros tipos de cuenta no lo necesitan
  const alq = await client('203.0.113.71')('POST', '/api/account/register', { ...base, type: 'alquileres', email: 'alq@rut.example' });
  assert.equal(alq.status, 201);

  // Una empresa vieja sin RUT no puede pagar hasta cargarlo
  db.prepare("UPDATE users SET rut = '', email_verified = 1 WHERE email = 'rosa@rut.example'").run();
  const l = await req('POST', '/api/account/listings', listingForm({ category: 'empleo-maldonado', title: 'Recepcionista' }));
  const plan = (await req('GET', '/api/account/plans')).json.plans[0];
  const blocked = await req('POST', `/api/account/listings/${l.json.id}/checkout`, { plan_id: plan.id, method: 'transfer' });
  assert.equal(blocked.status, 400);
  assert.equal(blocked.json.code, 'rut_required');
  assert.equal((await req('PUT', '/api/account/me', { rut: '211003420017' })).status, 200);
  assert.equal((await req('POST', `/api/account/listings/${l.json.id}/checkout`, { plan_id: plan.id, method: 'transfer' })).status, 201);
});
