'use strict';

// Panel de postulantes: personas que buscan empleo crean su perfil, guardan su CV una vez,
// se postulan con un toque, guardan ofertas y ven si la empresa ya miró su CV.
// Solo se piden datos de contacto y laborales: nada de cédula, fecha de nacimiento ni dirección.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const auth = require('./auth');
const { enqueueEmail } = require('./notify');
const { CV_TYPES, CV_MAX_MB } = require('./applications');
const { MALDONADO_LOCALITIES, DEPARTMENTS } = require('./categories');
const { PUBLIC_WHERE } = require('./listings');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AVAILABILITY = ['Inmediata', 'Tiempo completo', 'Medio tiempo', 'Solo temporada', 'Fines de semana', 'Por horas / changas'];
const LOCATIONS = [...new Set([...MALDONADO_LOCALITIES, ...DEPARTMENTS])];

function publicCandidate(c) {
  return {
    id: c.id,
    email: c.email,
    name: c.name,
    phone: c.phone,
    location: c.location,
    wanted: c.wanted,
    availability: c.availability,
    about: c.about,
    has_cv: Boolean(c.cv_file),
    cv_name: c.cv_name,
    cv_updated_at: c.cv_updated_at,
    created_at: c.created_at,
  };
}

function validateProfile(body, { partial = false } = {}) {
  const data = {};
  const errors = {};
  const str = (k, max) => String(body[k] ?? '').trim().slice(0, max);
  if (!partial || body.name !== undefined) {
    data.name = str('name', 120);
    if (data.name.length < 2) errors.name = 'Escribí tu nombre.';
  }
  if (body.phone !== undefined) {
    data.phone = str('phone', 40);
    if (data.phone && !/^[\d\s()+-]{6,}$/.test(data.phone)) errors.phone = 'Teléfono no válido.';
  }
  if (body.location !== undefined) {
    data.location = str('location', 80);
    if (data.location && !LOCATIONS.includes(data.location)) errors.location = 'Elegí una localidad de la lista.';
  }
  if (body.availability !== undefined) {
    data.availability = str('availability', 40);
    if (data.availability && !AVAILABILITY.includes(data.availability)) errors.availability = 'Elegí una opción.';
  }
  if (body.wanted !== undefined) data.wanted = str('wanted', 160);
  if (body.about !== undefined) data.about = str('about', 1500);
  return { data, errors };
}

function createCandidateRouter(db, { baseUrl, rateLimiter, dir }) {
  const r = express.Router();
  fs.mkdirSync(dir, { recursive: true });
  const needCand = auth.requireCandidate(db);
  const cvUpload = multer({
    storage: multer.diskStorage({
      destination: dir,
      filename: (req, file, cb) => cb(null, `perfil-${req.candidate.id}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${CV_TYPES[file.mimetype]}`),
    }),
    limits: { fileSize: CV_MAX_MB * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => (CV_TYPES[file.mimetype] ? cb(null, true) : cb(new Error('El CV tiene que ser PDF, Word (DOC o DOCX) o una foto (JPG o PNG).'))),
  });
  const rmFile = (f) => f && fs.rm(path.join(dir, f), () => {});
  const me = (id) => db.prepare('SELECT * FROM candidates WHERE id = ?').get(id);

  r.get('/options', (req, res) => res.json({ locations: LOCATIONS, availability: AVAILABILITY, cvMaxMb: CV_MAX_MB }));

  // ---------- Registro y sesión ----------
  r.post('/register', rateLimiter(10, 60 * 60 * 1000), (req, res) => {
    const body = req.body || {};
    const errors = {};
    const email = String(body.email || '').trim().toLowerCase().slice(0, 160);
    if (!EMAIL_RE.test(email)) errors.email = 'Email no válido.';
    if (String(body.password || '').length < 8) errors.password = 'La contraseña debe tener al menos 8 caracteres.';
    if (body.accept_terms !== true && body.accept_terms !== 'on') errors.accept_terms = 'Tenés que aceptar las condiciones.';
    const { data, errors: pErr } = validateProfile(body);
    Object.assign(errors, pErr);
    if (!errors.email && db.prepare('SELECT 1 FROM candidates WHERE email = ?').get(email)) errors.email = 'Ya existe un perfil con ese email. Iniciá sesión.';
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Revisá los campos marcados.', fields: errors });
    const keys = Object.keys(data);
    const id = Number(
      db
        .prepare(`INSERT INTO candidates (email, password_hash, ${keys.join(', ')}) VALUES (?, ?, ${keys.map(() => '?').join(', ')})`)
        .run(email, auth.hashPassword(body.password), ...keys.map((k) => data[k])).lastInsertRowid,
    );
    const cand = me(id);
    auth.issueCandidateSession(res, cand, req.secure);
    enqueueEmail(
      db,
      email,
      'Tu perfil de empleo en Maldonado Oportunidades está listo',
      `Hola ${cand.name}, ya creaste tu perfil.\n\n1) Subí tu CV una sola vez.\n2) Postulate a cualquier oferta con un toque.\n3) Mirá en tu panel si la empresa ya vio tu CV.\n\nTu panel: ${baseUrl(req)}/postulante/\nVer empleos: ${baseUrl(req)}/#/s/empleo-maldonado`,
    );
    res.status(201).json({ candidate: publicCandidate(cand) });
  });

  r.post('/login', rateLimiter(15, 15 * 60 * 1000), (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const cand = db.prepare('SELECT * FROM candidates WHERE email = ?').get(email);
    if (!cand || !auth.verifyPassword(req.body?.password || '', cand.password_hash)) return res.status(401).json({ error: 'Email o contraseña incorrectos' });
    db.prepare("UPDATE candidates SET last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(cand.id);
    auth.issueCandidateSession(res, cand, req.secure);
    res.json({ candidate: publicCandidate(cand) });
  });

  r.post('/logout', (req, res) => {
    auth.clearCandidateSession(res);
    res.json({ ok: true });
  });

  r.post('/forgot', rateLimiter(5, 60 * 60 * 1000), (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const cand = db.prepare('SELECT * FROM candidates WHERE email = ?').get(email);
    if (cand) {
      const token = crypto.randomBytes(24).toString('base64url');
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      db.prepare("INSERT INTO candidate_resets (token_hash, candidate_id, expires_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now','+2 hours'))").run(hash, cand.id);
      enqueueEmail(db, cand.email, 'Recuperar contraseña de tu perfil de empleo', `Para elegir una nueva contraseña entrá a este enlace (vale 2 horas):\n${baseUrl(req)}/postulante/#/restablecer?token=${token}\n\nSi no lo pediste, ignorá este correo.`);
    }
    res.json({ ok: true });
  });

  r.post('/reset', rateLimiter(10, 60 * 60 * 1000), (req, res) => {
    const hash = crypto.createHash('sha256').update(String(req.body?.token || '')).digest('hex');
    const row = db.prepare("SELECT * FROM candidate_resets WHERE token_hash = ? AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')").get(hash);
    if (!row) return res.status(400).json({ error: 'El enlace venció o no es válido. Pedí uno nuevo.' });
    if (String(req.body?.password || '').length < 8) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres.', fields: { password: 'Mínimo 8 caracteres.' } });
    db.prepare('UPDATE candidates SET password_hash = ? WHERE id = ?').run(auth.hashPassword(req.body.password), row.candidate_id);
    db.prepare('DELETE FROM candidate_resets WHERE candidate_id = ?').run(row.candidate_id);
    const cand = me(row.candidate_id);
    auth.issueCandidateSession(res, cand, req.secure);
    res.json({ candidate: publicCandidate(cand) });
  });

  // ---------- Perfil ----------
  r.get('/me', (req, res) => {
    const cand = auth.currentCandidate(req, db);
    res.json({ candidate: cand ? publicCandidate(cand) : null });
  });

  r.put('/me', needCand, (req, res) => {
    const { data, errors } = validateProfile(req.body || {}, { partial: true });
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Revisá los campos marcados.', fields: errors });
    const keys = Object.keys(data);
    if (keys.length) db.prepare(`UPDATE candidates SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => data[k]), req.candidate.id);
    res.json({ candidate: publicCandidate(me(req.candidate.id)) });
  });

  r.put('/password', needCand, (req, res) => {
    if (!auth.verifyPassword(req.body?.current || '', req.candidate.password_hash)) return res.status(400).json({ error: 'La contraseña actual no es correcta.', fields: { current: 'No coincide.' } });
    if (String(req.body?.password || '').length < 8) return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 8 caracteres.', fields: { password: 'Mínimo 8 caracteres.' } });
    db.prepare('UPDATE candidates SET password_hash = ? WHERE id = ?').run(auth.hashPassword(req.body.password), req.candidate.id);
    auth.issueCandidateSession(res, me(req.candidate.id), req.secure);
    res.json({ ok: true });
  });

  // Borrar el perfil: se eliminan sus datos y su CV guardado.
  r.delete('/me', needCand, (req, res) => {
    if (!auth.verifyPassword(req.body?.password || '', req.candidate.password_hash)) return res.status(400).json({ error: 'La contraseña no es correcta.', fields: { password: 'No coincide.' } });
    rmFile(req.candidate.cv_file);
    db.prepare('DELETE FROM candidates WHERE id = ?').run(req.candidate.id);
    auth.clearCandidateSession(res);
    res.json({ ok: true });
  });

  // ---------- CV guardado ----------
  r.post('/cv', needCand, (req, res) => {
    cvUpload.single('cv')(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `El CV supera los ${CV_MAX_MB} MB.` : err.message });
      if (!req.file) return res.status(400).json({ error: 'Elegí el archivo de tu CV.' });
      const original = path.basename(req.file.originalname || '').replace(/[^\w.\- ]+/g, '').slice(0, 80) || `CV${path.extname(req.file.filename)}`;
      rmFile(req.candidate.cv_file);
      db.prepare("UPDATE candidates SET cv_file = ?, cv_name = ?, cv_updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(req.file.filename, original, req.candidate.id);
      res.json({ candidate: publicCandidate(me(req.candidate.id)) });
    });
  });

  r.get('/cv', needCand, (req, res) => {
    const f = req.candidate.cv_file && path.join(dir, req.candidate.cv_file);
    if (!f || !fs.existsSync(f)) return res.status(404).json({ error: 'Todavía no subiste tu CV.' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.download(f, req.candidate.cv_name || path.basename(f));
  });

  r.delete('/cv', needCand, (req, res) => {
    rmFile(req.candidate.cv_file);
    db.prepare("UPDATE candidates SET cv_file = '', cv_name = '', cv_updated_at = NULL WHERE id = ?").run(req.candidate.id);
    res.json({ candidate: publicCandidate(me(req.candidate.id)) });
  });

  // ---------- Mis postulaciones ----------
  r.get('/applications', needCand, (req, res) => {
    const rows = db
      .prepare(
        `SELECT a.id, a.listing_id, a.message, a.seen_at, a.created_at, l.title, l.company, l.location, l.category,
                EXISTS (SELECT 1 FROM listings l2 WHERE l2.id = l.id AND ${PUBLIC_WHERE.replace(/\bl\./g, 'l2.')}) AS listing_active
         FROM applications a JOIN listings l ON l.id = a.listing_id
         WHERE a.candidate_id = ? ORDER BY a.id DESC LIMIT 300`,
      )
      .all(req.candidate.id);
    res.json(rows.map((x) => ({ ...x, listing_active: Boolean(x.listing_active) })));
  });

  // ---------- Empleos guardados ----------
  r.get('/saved', needCand, (req, res) => {
    const rows = db
      .prepare(
        `SELECT l.id, l.title, l.company, l.location, l.category, l.price, l.currency, l.published_at,
                EXISTS (SELECT 1 FROM listings l2 WHERE l2.id = l.id AND ${PUBLIC_WHERE.replace(/\bl\./g, 'l2.')}) AS listing_active,
                EXISTS (SELECT 1 FROM applications a WHERE a.listing_id = l.id AND a.candidate_id = s.candidate_id) AS applied
         FROM candidate_saved s JOIN listings l ON l.id = s.listing_id
         WHERE s.candidate_id = ? ORDER BY s.created_at DESC LIMIT 300`,
      )
      .all(req.candidate.id);
    res.json(rows.map((x) => ({ ...x, listing_active: Boolean(x.listing_active), applied: Boolean(x.applied) })));
  });

  r.put('/saved/:id', needCand, (req, res) => {
    const l = db.prepare("SELECT id FROM listings WHERE id = ? AND category LIKE 'empleo%'").get(Number(req.params.id));
    if (!l) return res.status(404).json({ error: 'Empleo no encontrado' });
    db.prepare('INSERT OR IGNORE INTO candidate_saved (candidate_id, listing_id) VALUES (?, ?)').run(req.candidate.id, l.id);
    res.json({ ok: true, saved: true });
  });

  r.delete('/saved/:id', needCand, (req, res) => {
    db.prepare('DELETE FROM candidate_saved WHERE candidate_id = ? AND listing_id = ?').run(req.candidate.id, Number(req.params.id));
    res.json({ ok: true, saved: false });
  });

  // Estado de un aviso para el postulante (guardado / ya postulado), usado en la página del empleo.
  r.get('/listing/:id', (req, res) => {
    const cand = auth.currentCandidate(req, db);
    if (!cand) return res.json({ candidate: null });
    const id = Number(req.params.id);
    res.json({
      candidate: publicCandidate(cand),
      saved: Boolean(db.prepare('SELECT 1 FROM candidate_saved WHERE candidate_id = ? AND listing_id = ?').get(cand.id, id)),
      applied: Boolean(db.prepare('SELECT 1 FROM applications WHERE candidate_id = ? AND listing_id = ?').get(cand.id, id)),
    });
  });

  return r;
}

module.exports = { createCandidateRouter, publicCandidate, AVAILABILITY, LOCATIONS };
