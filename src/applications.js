'use strict';

// Postulaciones a ofertas de empleo: la persona manda sus datos y su CV desde el aviso,
// y a la empresa le llega un email con el CV adjunto (al responder, le contesta al postulante).
// La empresa ve sus postulantes en su panel; los CV se guardan fuera de la carpeta pública.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const auth = require('./auth');
const { getCategory } = require('./categories');
const { getPublicListing } = require('./listings');
const { enqueueEmail } = require('./notify');
const { getSettings } = require('./db');

const CV_TYPES = {
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};
const CV_MAX_MB = 5;
const RETENTION_DAYS = 180;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Secciones donde se puede postular desde el sitio. */
function acceptsApplications(categoryId) {
  const c = getCategory(categoryId);
  return Boolean(c && c.id.startsWith('empleo') && !c.adminOnly);
}

/** A quién le llegan las postulaciones de un aviso: su email de contacto, o el de la cuenta que lo publicó, o el del sitio. */
function applicationRecipient(db, listing) {
  if (listing.contact_email && EMAIL_RE.test(listing.contact_email)) return listing.contact_email;
  if (listing.user_id) {
    const u = db.prepare('SELECT email FROM users WHERE id = ?').get(listing.user_id);
    if (u && u.email) return u.email;
  }
  const s = getSettings(db);
  return s.contact_email && EMAIL_RE.test(s.contact_email) ? s.contact_email : '';
}

function canApply(db, listing) {
  return acceptsApplications(listing.category) && Boolean(applicationRecipient(db, listing));
}

function publicApplication(a) {
  const { cv_file, ...rest } = a;
  return { ...rest, has_cv: Boolean(cv_file) };
}

function registerApplicationRoutes(app, db, { baseUrl, rateLimiter, dir }) {
  fs.mkdirSync(dir, { recursive: true });
  const upload = multer({
    storage: multer.diskStorage({
      destination: dir,
      filename: (req, file, cb) => cb(null, `cv-${req.params.id}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${CV_TYPES[file.mimetype]}`),
    }),
    limits: { fileSize: CV_MAX_MB * 1024 * 1024, files: 1, fields: 20 },
    fileFilter: (req, file, cb) => (CV_TYPES[file.mimetype] ? cb(null, true) : cb(new Error('El CV tiene que ser PDF, Word (DOC o DOCX) o una foto (JPG o PNG).'))),
  });
  const limiter = rateLimiter(Number(process.env.APPLY_LIMIT_PER_HOUR || 15), 60 * 60 * 1000);
  const discard = (req) => req.file && fs.rm(req.file.path, () => {});

  app.post('/api/listings/:id/apply', limiter, (req, res, next) => {
    upload.single('cv')(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `El CV supera los ${CV_MAX_MB} MB.` : err.message });
      try {
        const b = req.body || {};
        if (b.hp_field) {
          discard(req);
          return res.status(201).json({ ok: true });
        }
        const listing = getPublicListing(db, Number(req.params.id));
        if (!listing || !canApply(db, listing)) {
          discard(req);
          return res.status(404).json({ error: 'Este aviso no recibe postulaciones desde el sitio.' });
        }
        const name = String(b.name || '').trim().slice(0, 120);
        const email = String(b.email || '').trim().toLowerCase().slice(0, 160);
        const phone = String(b.phone || '').trim().slice(0, 40);
        const message = String(b.message || '').trim().slice(0, 3000);
        const fields = {};
        if (name.length < 2) fields.name = 'Escribí tu nombre.';
        if (!EMAIL_RE.test(email)) fields.email = 'Escribí un email válido.';
        const cand = auth.currentCandidate(req, db);
        let cvFile = req.file ? req.file.filename : '';
        if (!cvFile && cand && cand.cv_file && ['on', '1', 'true'].includes(String(b.use_saved_cv)) && fs.existsSync(path.join(dir, cand.cv_file))) {
          cvFile = `cv-${listing.id}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(cand.cv_file)}`;
          fs.copyFileSync(path.join(dir, cand.cv_file), path.join(dir, cvFile));
        }
        const dropCopy = () => !req.file && cvFile && fs.rm(path.join(dir, cvFile), () => {});
        if (!cvFile) fields.cv = 'Adjuntá tu CV.';
        if (!['on', '1', 'true', true].includes(b.accept)) fields.accept = 'Tenés que aceptar que tus datos se envíen a quien publicó el aviso.';
        if (Object.keys(fields).length) {
          discard(req);
          dropCopy();
          return res.status(400).json({ error: 'Revisá los campos marcados.', fields });
        }
        const dup = db
          .prepare("SELECT id FROM applications WHERE listing_id = ? AND email = ? AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')")
          .get(listing.id, email);
        if (dup) {
          discard(req);
          dropCopy();
          return res.status(409).json({ error: 'Ya te postulaste a este aviso. Si querés agregar algo, escribile directamente a la empresa.' });
        }
        const ext = path.extname(cvFile);
        const safeName = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'postulante';
        const cvName = `CV-${safeName}${ext}`;
        const id = Number(
          db
            .prepare('INSERT INTO applications (listing_id, owner_id, candidate_id, name, email, phone, message, cv_file, cv_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(listing.id, listing.user_id || null, cand ? cand.id : null, name, email, phone, message, cvFile, cvName).lastInsertRowid,
        );
        const to = applicationRecipient(db, listing);
        const base = baseUrl(req);
        const panel = listing.user_id ? `${base}/cuenta/#/postulantes` : `${base}/admin/#/postulantes`;
        enqueueEmail(
          db,
          to,
          `📄 Nuevo postulante: ${name} — ${listing.title}`,
          `${name} se postuló a tu aviso "${listing.title}" en Maldonado Oportunidades.\n\n` +
            `Nombre: ${name}\nEmail: ${email}${phone ? `\nTeléfono: ${phone}` : ''}\n` +
            (message ? `\nMensaje:\n${message}\n` : '') +
            `\nTe adjuntamos su CV. Si respondés este email, le llega directamente a ${name}.\n` +
            `Ver todos tus postulantes: ${panel}`,
          { attachments: [{ path: path.join(dir, cvFile), filename: cvName }], replyTo: email },
        );
        enqueueEmail(
          db,
          email,
          `Tu postulación fue enviada: ${listing.title}`,
          `Hola ${name}, enviamos tu postulación y tu CV a ${listing.company || 'quien publicó el aviso'} para "${listing.title}".\n` +
            `Si les interesa tu perfil, se van a comunicar con vos directamente.\n\nVer el aviso: ${base}/aviso/${listing.id}\n` +
            (cand ? `Seguí tus postulaciones: ${base}/postulante/#/postulaciones\n` : `¿Te postulás seguido? Creá tu perfil gratis, guardá tu CV y postulate con un toque: ${base}/postulante/\n`) +
            `\n¡Mucha suerte!`,
        );
        res.status(201).json({ ok: true, id });
      } catch (e) {
        discard(req);
        next(e);
      }
    });
  });

  // ---------- Panel de la empresa ----------
  const needUser = auth.requireUser(db);
  const LIST_SQL = `SELECT a.*, l.title AS listing_title FROM applications a JOIN listings l ON l.id = a.listing_id`;

  app.get('/api/account/applications', needUser, (req, res) => {
    const listingId = Number(req.query.listing) || null;
    const rows = db
      .prepare(`${LIST_SQL} WHERE a.owner_id = ? ${listingId ? 'AND a.listing_id = ?' : ''} ORDER BY a.id DESC LIMIT 500`)
      .all(...[req.user.id, listingId].filter((x) => x !== null));
    res.json(rows.map(publicApplication));
  });

  function sendCv(res, a) {
    if (!a || !a.cv_file) return res.status(404).json({ error: 'CV no encontrado' });
    const file = path.join(dir, a.cv_file);
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'CV no encontrado' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.download(file, a.cv_name || path.basename(file));
  }

  app.get('/api/account/applications/:id/cv', needUser, (req, res) => {
    const a = db.prepare('SELECT * FROM applications WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
    if (a && !a.seen_at) db.prepare("UPDATE applications SET seen_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(a.id);
    sendCv(res, a);
  });

  function remove(a, res) {
    if (!a) return res.status(404).json({ error: 'Postulación no encontrada' });
    if (a.cv_file) fs.rm(path.join(dir, a.cv_file), () => {});
    db.prepare('DELETE FROM applications WHERE id = ?').run(a.id);
    res.json({ ok: true });
  }

  app.delete('/api/account/applications/:id', needUser, (req, res) => {
    remove(db.prepare('SELECT * FROM applications WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id), res);
  });

  // ---------- Administración: todas las postulaciones ----------
  app.get('/api/admin/applications', auth.requireAdmin, (req, res) => {
    const rows = db.prepare(`${LIST_SQL} ORDER BY a.id DESC LIMIT 500`).all();
    res.json(rows.map(publicApplication));
  });
  app.get('/api/admin/applications/:id/cv', auth.requireAdmin, (req, res) => {
    sendCv(res, db.prepare('SELECT * FROM applications WHERE id = ?').get(Number(req.params.id)));
  });
  app.get('/api/admin/candidates', auth.requireAdmin, (req, res) => {
    const rows = db
      .prepare(
        `SELECT c.id, c.name, c.email, c.phone, c.location, c.wanted, c.availability, c.cv_file <> '' AS has_cv, c.created_at,
                (SELECT COUNT(*) FROM applications a WHERE a.candidate_id = c.id) AS applications
         FROM candidates c ORDER BY c.id DESC LIMIT 1000`,
      )
      .all();
    res.json(rows.map((x) => ({ ...x, has_cv: Boolean(x.has_cv) })));
  });
  app.delete('/api/admin/applications/:id', auth.requireAdmin, (req, res) => {
    remove(db.prepare('SELECT * FROM applications WHERE id = ?').get(Number(req.params.id)), res);
  });
}

/** Borra las postulaciones (y sus CV) con más de 180 días. */
function purgeOldApplications(db, dir) {
  const old = db.prepare(`SELECT id, cv_file FROM applications WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-${RETENTION_DAYS} days')`).all();
  for (const a of old) {
    if (a.cv_file) fs.rm(path.join(dir, a.cv_file), () => {});
    db.prepare('DELETE FROM applications WHERE id = ?').run(a.id);
  }
  return old.length;
}

function applicationsDir() {
  return process.env.APPLICATIONS_DIR || path.join(path.dirname(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'x.db')), 'applications');
}

module.exports = { CV_TYPES, registerApplicationRoutes, purgeOldApplications, acceptsApplications, canApply, applicationsDir, RETENTION_DAYS, CV_MAX_MB };
