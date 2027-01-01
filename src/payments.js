'use strict';

const { getSettings, EXCLUSIVITY_SURCHARGE } = require('./db');
const mercadopago = require('./mercadopago');
const { updateListing } = require('./listings');
const { notifyNewListing, enqueueEmail, formatExpiry } = require('./notify');

const demoEnabled = () => process.env.PAYMENTS_DEMO === '1';

function availableMethods(db) {
  const s = getSettings(db);
  const m = [];
  if (mercadopago.mpConfigured() && s.payments_mp_enabled !== '0') m.push('mercadopago');
  if (s.payments_transfer_enabled === '1' && (s.transfer_account_uyu || s.transfer_account_usd)) m.push('transfer');
  if (demoEnabled()) m.push('demo');
  return m;
}

const DAY_MS = 86400000;

/** Vencimiento en milisegundos; una fecha sin hora vale hasta el final de ese día. 0 si no hay. */
function expiryMs(value) {
  if (!value) return 0;
  const ms = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59.999Z` : value);
  return Number.isNaN(ms) ? 0 : ms;
}

function addDays(fromYmd, days) {
  const d = new Date(`${fromYmd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Marca un pago como aprobado y publica/extiende el aviso. Es idempotente:
 * si el pago ya estaba aprobado no vuelve a sumar días.
 */
function applyPayment(db, paymentId, { providerPaymentId = '', note = '' } = {}, baseUrl = '') {
  const res = db
    .prepare(
      `UPDATE payments SET status = 'approved', paid_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
       provider_payment_id = CASE WHEN ? <> '' THEN ? ELSE provider_payment_id END,
       note = CASE WHEN ? <> '' THEN ? ELSE note END
       WHERE id = ? AND status <> 'approved'`,
    )
    .run(providerPaymentId, providerPaymentId, note, note, paymentId);
  if (!res.changes) return false;

  const pay = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  const listing = pay.listing_id ? db.prepare('SELECT * FROM listings WHERE id = ?').get(pay.listing_id) : null;
  if (listing) {
    // El tiempo pagado corre desde ahora, o desde el vencimiento actual si el aviso sigue vigente (renovación).
    const now = Date.now();
    const current = expiryMs(listing.expires_at);
    const expiresAt = new Date(Math.max(now, current || 0) + pay.duration_days * DAY_MS).toISOString();
    const s = getSettings(db);
    const patch = {
      payment_status: 'paid',
      plan_id: pay.plan_id,
      expires_at: expiresAt,
    };
    // El destacado dura lo que se pagó: si el aviso ya estaba destacado se extiende; si no, empieza ahora.
    // Exclusividad de rubro: dura lo mismo que la campaña pagada.
    if (pay.exclusive) {
      const exFrom = listing.exclusive_until ? Math.max(now, expiryMs(listing.exclusive_until)) : now;
      patch.exclusive_until = new Date(exFrom + pay.duration_days * DAY_MS).toISOString();
    }
    if (pay.featured) {
      const featuredFrom = listing.featured && listing.featured_until ? Math.max(now, expiryMs(listing.featured_until)) : now;
      patch.featured = 1;
      patch.featured_until = new Date(featuredFrom + pay.duration_days * DAY_MS).toISOString();
    }
    if (listing.status !== 'rejected') {
      patch.status = s.moderation_accounts === '1' && listing.status !== 'approved' ? 'pending' : 'approved';
      if (patch.status === 'approved' && !listing.published_at) patch.published_at = new Date().toISOString();
    }
    updateListing(db, listing.id, patch);
    if (patch.status === 'approved') notifyNewListing(db, db.prepare('SELECT * FROM listings WHERE id = ?').get(listing.id), baseUrl);
  }
  const user = db.prepare('SELECT email, name, business_name FROM users WHERE id = ?').get(pay.user_id);
  const adminTo = getSettings(db).contact_email;
  if (pay.method === 'mercadopago' && adminTo) {
    enqueueEmail(
      db,
      adminTo,
      `💳 Pago con Mercado Pago: ${(user && (user.business_name || user.name)) || 'anunciante'} — $ ${pay.amount} (pago #${pay.id})`,
      `Mercado Pago acreditó el pago #${pay.id}: ${pay.description}.\n` +
        (pay.exclusive ? 'Incluye EXCLUSIVIDAD DE RUBRO durante la campaña.\n' : '') +
        (listing ? `El aviso "${listing.title}" ya está publicado.\n` : '') +
        `Ver pagos: ${baseUrl}/admin/#/pagos`,
    );
  } else if (pay.exclusive && adminTo) {
    enqueueEmail(db, adminTo, `Exclusividad de rubro confirmada (pago #${pay.id})`, `${pay.description}\nIncluye exclusividad de rubro durante la campaña.\nVer pagos: ${baseUrl}/admin/#/pagos`);
  }
  if (user) {
    enqueueEmail(
      db,
      user.email,
      `Pago confirmado #${pay.id}`,
      `Hola ${user.name}, confirmamos tu pago de ${pay.currency === 'USD' ? 'US$' : '$'} ${pay.amount} (${pay.description}).\n` +
        (listing ? `Tu aviso "${listing.title}" está activo hasta el ${formatExpiry(db.prepare('SELECT expires_at FROM listings WHERE id = ?').get(listing.id).expires_at)}.\n` : '') +
        `Comprobante de pago: ${baseUrl}/cuenta/#/pagos/${pay.id}\nVer tu panel: ${baseUrl}/cuenta/`,
    );
  }
  return true;
}

/** Datos de la cuenta bancaria para transferir en una moneda (null si no hay cuenta en esa moneda). */
function transferDetails(db, currency) {
  const s = getSettings(db);
  const account = currency === 'USD' ? s.transfer_account_usd : s.transfer_account_uyu;
  if (!account) return null;
  return {
    bank: s.transfer_bank || 'Itaú',
    accountType: s.transfer_account_type,
    currency,
    account,
    branch: s.transfer_branch,
    holder: s.transfer_holder,
    holderDoc: s.transfer_holder_doc,
    instructions: s.bank_transfer_info,
  };
}

/** Crea el pago. La transferencia queda pendiente hasta que el administrador la confirma. */
/** Avisa al administrador (email de contacto) que un anunciante eligió renovar un aviso. */
function notifyRenewal(db, { user, listing, plan, method, paymentId, baseUrl }) {
  const to = getSettings(db).contact_email;
  if (!to) return;
  const current = expiryMs(listing.expires_at);
  const state = current > Date.now() ? `vigente hasta el ${formatExpiry(listing.expires_at)}` : listing.expires_at ? `vencido el ${formatExpiry(listing.expires_at)}` : 'sin vencimiento';
  const money = `${plan.currency === 'USD' ? 'US$' : '$'} ${Number(plan.price).toLocaleString('es-UY')}`;
  const next = method === 'transfer' ? `Cuando llegue la transferencia, confirmala en Pagos: ${baseUrl}/admin/#/pagos?status=pending&method=transfer` : `Pago #${paymentId}: ${baseUrl}/admin/#/pagos`;
  enqueueEmail(
    db,
    to,
    `Renovación: ${listing.title}`,
    `${user.business_name || user.name} (${user.email}) eligió renovar su aviso "${listing.title}".
` +
      `Plan: ${plan.name} — ${money}
El aviso está ${state}.
${next}`,
  );
}

/** Precio final de un plan con o sin exclusividad de rubro (+30 %), redondeado al peso. */
function checkoutAmount(plan, exclusive) {
  return exclusive ? Math.round(Number(plan.price) * (1 + EXCLUSIVITY_SURCHARGE)) : Number(plan.price);
}

async function createCheckout(db, { user, listing, plan, method, exclusive = false, baseUrl }) {
  // Empresas, Servicios y Alquileres publican solo pagando: no hay planes gratis.
  if (!(Number(plan.price) > 0)) throw Object.assign(new Error('Este plan no está disponible. Elegí un plan pago para publicar.'), { status: 400 });
  const m = method;
  if (!availableMethods(db).includes(m)) throw Object.assign(new Error('Medio de pago no disponible'), { status: 400 });
  if (m === 'transfer' && !transferDetails(db, plan.currency)) {
    throw Object.assign(new Error(`No hay una cuenta para transferencias en ${plan.currency === 'USD' ? 'dólares' : 'pesos'}.`), { status: 400 });
  }

  const ex = exclusive ? 1 : 0;
  const amount = checkoutAmount(plan, ex);
  const description = `${plan.name}${ex ? ' + exclusividad de rubro' : ''} — ${listing.title}`.slice(0, 250);
  // Es una renovación si el aviso ya estaba pago (vigente o vencido).
  const renewal = listing.payment_status === 'paid' ? 1 : 0;
  const id = Number(
    db
      .prepare(
        `INSERT INTO payments (user_id, listing_id, plan_id, description, amount, base_amount, exclusive, currency, duration_days, featured, method, renewal, invoice_name, invoice_rut, invoice_address)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user.id, listing.id, plan.id, description, amount, plan.price, ex, plan.currency, plan.duration_days, plan.featured, m, renewal,
        user.business_name || user.name, user.rut || '', user.billing_address || '',
      ).lastInsertRowid,
  );
  if (listing.payment_status !== 'paid') updateListing(db, listing.id, { payment_status: 'unpaid' });
  if (renewal) notifyRenewal(db, { user, listing, plan: { ...plan, price: amount, name: description.split(' — ')[0] }, method: m, paymentId: id, baseUrl });

  if (m === 'demo') {
    applyPayment(db, id, { note: 'Pago de prueba (modo demo)' }, baseUrl);
    return db.prepare('SELECT * FROM payments WHERE id = ?').get(id);
  }

  // Transferencia: queda pendiente hasta que el administrador la confirme.
  // Mercado Pago: queda pendiente hasta que el anunciante paga con el Payment Brick y Mercado Pago lo acredita.
  return db.prepare('SELECT * FROM payments WHERE id = ?').get(id);
}

module.exports = { demoEnabled, availableMethods, transferDetails, applyPayment, createCheckout, checkoutAmount, addDays };
