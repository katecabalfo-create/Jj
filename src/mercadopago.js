'use strict';

// Mercado Pago — pagos únicos con Checkout Bricks (Payment Brick).
// El navegador tokeniza la tarjeta con la clave pública; el servidor crea el pago con el
// Access Token y confirma el estado consultando la API (nunca confía en lo que manda el navegador).
// Variables: MP_ACCESS_TOKEN, MP_PUBLIC_KEY y, opcional, MP_WEBHOOK_SECRET (firma de notificaciones).

const crypto = require('node:crypto');

const API = process.env.MP_API_URL || 'https://api.mercadopago.com';

const config = () => ({
  accessToken: process.env.MP_ACCESS_TOKEN || '',
  publicKey: process.env.MP_PUBLIC_KEY || '',
  webhookSecret: process.env.MP_WEBHOOK_SECRET || '',
});

const mpConfigured = () => Boolean(config().accessToken && config().publicKey);

/** Mensajes en español para los rechazos más comunes. */
const STATUS_DETAIL = {
  accredited: 'Pago acreditado.',
  pending_contingency: 'Estamos procesando el pago. Te avisamos por email en unos minutos.',
  pending_review_manual: 'El pago está en revisión. Te avisamos por email cuando se acredite.',
  pending_waiting_payment: 'Pagá el cupón en Abitab o Redpagos y tu aviso se publica cuando se acredite.',
  pending_waiting_transfer: 'Esperando que se complete el pago.',
  cc_rejected_bad_filled_card_number: 'Revisá el número de la tarjeta.',
  cc_rejected_bad_filled_date: 'Revisá la fecha de vencimiento.',
  cc_rejected_bad_filled_security_code: 'Revisá el código de seguridad.',
  cc_rejected_bad_filled_other: 'Revisá los datos de la tarjeta.',
  cc_rejected_insufficient_amount: 'La tarjeta no tiene saldo suficiente.',
  cc_rejected_call_for_authorize: 'Tenés que autorizar el pago con el emisor de tu tarjeta.',
  cc_rejected_card_disabled: 'La tarjeta no está activa. Llamá al emisor para activarla.',
  cc_rejected_duplicated_payment: 'Ya hiciste un pago por este monto. Si necesitás volver a pagar, usá otra tarjeta u otro medio.',
  cc_rejected_high_risk: 'El pago fue rechazado. Probá con otra tarjeta u otro medio de pago.',
  cc_rejected_max_attempts: 'Llegaste al límite de intentos. Probá con otra tarjeta.',
  cc_rejected_other_reason: 'La tarjeta rechazó el pago. Probá con otra tarjeta u otro medio.',
};
const detailText = (d) => STATUS_DETAIL[d] || (d ? `El pago no se completó (${d}).` : '');

async function call(method, url, body, idempotencyKey) {
  const headers = { Authorization: `Bearer ${config().accessToken}`, 'Content-Type': 'application/json' };
  if (idempotencyKey) headers['X-Idempotency-Key'] = idempotencyKey;
  const res = await fetch(`${API}${url}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(25000) });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* sin cuerpo */
  }
  if (!res.ok) {
    const msg = (data && (data.message || (data.cause && data.cause[0] && data.cause[0].description))) || `Error ${res.status}`;
    throw Object.assign(new Error(`Mercado Pago: ${msg}`), { status: 502, mp: data });
  }
  return data;
}

/**
 * Crea el pago en Mercado Pago con los datos del Payment Brick. El monto y la moneda salen
 * del pago guardado en el sitio, nunca del navegador.
 */
function createPayment(pay, formData, { notificationUrl, payerEmail }) {
  const f = formData || {};
  const payer = f.payer || {};
  const body = {
    transaction_amount: Number(pay.amount),
    description: String(pay.description).slice(0, 250),
    external_reference: `pago-${pay.id}`,
    statement_descriptor: 'MALDONADO OPORT',
    payment_method_id: f.payment_method_id,
    payer: {
      email: payer.email || payerEmail,
      ...(payer.identification && payer.identification.number ? { identification: { type: payer.identification.type, number: String(payer.identification.number) } } : {}),
      ...(payer.first_name ? { first_name: payer.first_name } : {}),
      ...(payer.last_name ? { last_name: payer.last_name } : {}),
    },
    metadata: { pago_id: pay.id },
  };
  if (f.token) body.token = f.token;
  if (f.installments) body.installments = Number(f.installments);
  if (f.issuer_id) body.issuer_id = String(f.issuer_id);
  if (notificationUrl && /^https:\/\//.test(notificationUrl)) body.notification_url = notificationUrl;
  // La misma tarjeta tokenizada no genera dos cobros si el navegador reintenta.
  const key = `mo-${pay.id}-${crypto.createHash('sha256').update(String(f.token || f.payment_method_id || '')).digest('hex').slice(0, 24)}`;
  return call('POST', '/v1/payments', body, key);
}

const getPayment = (id) => call('GET', `/v1/payments/${encodeURIComponent(id)}`);

/**
 * Verifica la firma x-signature de las notificaciones (si hay MP_WEBHOOK_SECRET).
 * Plantilla: id:<data.id>;request-id:<x-request-id>;ts:<ts>;
 */
function validSignature(req, dataId) {
  const secret = config().webhookSecret;
  if (!secret) return true;
  const sig = String(req.get('x-signature') || '');
  const parts = Object.fromEntries(sig.split(',').map((p) => p.trim().split('=').map((x) => x.trim())));
  if (!parts.ts || !parts.v1) return false;
  let manifest = '';
  if (dataId) manifest += `id:${String(dataId).toLowerCase()};`;
  if (req.get('x-request-id')) manifest += `request-id:${req.get('x-request-id')};`;
  manifest += `ts:${parts.ts};`;
  const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(parts.v1));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Aplica el estado de un pago de Mercado Pago a nuestro pago. Confirma solo si coinciden
 * la referencia, el monto y la moneda. Devuelve el pago actualizado.
 */
function syncFromMp(db, mp, { applyPayment, baseUrl }) {
  const m = /^pago-(\d+)$/.exec(String(mp.external_reference || ''));
  if (!m) return null;
  const pay = db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(m[1]));
  if (!pay || pay.method !== 'mercadopago') return null;
  const ticket = (mp.transaction_details && mp.transaction_details.external_resource_url) || '';
  db.prepare("UPDATE payments SET provider_payment_id = ?, provider_status = ?, ticket_url = CASE WHEN ? <> '' THEN ? ELSE ticket_url END WHERE id = ?").run(
    String(mp.id), `${mp.status}${mp.status_detail ? `:${mp.status_detail}` : ''}`, ticket, ticket, pay.id,
  );
  const amountOk = Math.abs(Number(mp.transaction_amount) - Number(pay.amount)) < 0.01 && String(mp.currency_id || pay.currency) === pay.currency;
  if (mp.status === 'approved') {
    if (amountOk) applyPayment(db, pay.id, { providerPaymentId: String(mp.id), note: `Mercado Pago #${mp.id}` }, baseUrl);
    else db.prepare('UPDATE payments SET note = ? WHERE id = ?').run(`Mercado Pago #${mp.id}: el monto pagado no coincide, revisar.`, pay.id);
  } else if (['refunded', 'charged_back'].includes(mp.status)) {
    db.prepare('UPDATE payments SET note = ? WHERE id = ?').run(`Mercado Pago #${mp.id}: ${mp.status === 'refunded' ? 'pago devuelto' : 'contracargo'}. Revisar el aviso.`, pay.id);
  }
  // rejected / cancelled: el pago sigue pendiente para que pueda reintentar con otra tarjeta.
  return db.prepare('SELECT * FROM payments WHERE id = ?').get(pay.id);
}

module.exports = { config, mpConfigured, createPayment, getPayment, validSignature, syncFromMp, detailText };
