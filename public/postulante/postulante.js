/* Maldonado Oportunidades — panel de postulantes (personas que buscan empleo) */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const view = $('#view');
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  let ME = null;
  let OPTS = null;

  async function api(url, opts = {}) {
    const init = { ...opts };
    if (init.json !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(init.json);
      delete init.json;
    }
    const res = await fetch(url, init);
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* vacío */
    }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Error ${res.status}`);
      err.fields = data && data.fields;
      if (res.status === 401 && ME) {
        ME = null;
        renderChrome();
        location.hash = '#/ingresar';
      }
      throw err;
    }
    return data;
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (t.hidden = true), 3500);
  }

  const fmtDate = (s) => (s ? new Date(s).toLocaleDateString('es-UY', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const nf = new Intl.NumberFormat('es-UY');

  function fieldError(form, fields) {
    $$('.field', form).forEach((f) => {
      f.classList.remove('invalid');
      const e = $('.error', f);
      if (e) e.remove();
    });
    let first = null;
    for (const [name, msg] of Object.entries(fields || {})) {
      const input = form.elements[name];
      const field = input && input.closest && input.closest('.field');
      if (!field) continue;
      field.classList.add('invalid');
      field.insertAdjacentHTML('beforeend', `<span class="error">${esc(msg)}</span>`);
      first = first || field;
    }
    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function parseHash() {
    const raw = location.hash.replace(/^#/, '') || '/';
    const [p, q = ''] = raw.split('?');
    return { parts: p.split('/').filter(Boolean), params: Object.fromEntries(new URLSearchParams(q)) };
  }

  // ---------- Encabezado ----------
  function renderChrome() {
    $('#panel-name').textContent = '· Mi perfil de empleo';
    $('#user-actions').innerHTML = ME
      ? `<a class="btn btn-ghost btn-sm" href="/#/s/empleo-maldonado" title="Ver empleos">💼 <span class="hide-sm">Ver empleos</span></a><button class="btn btn-sm" id="logout" type="button">Salir</button>`
      : `<a class="btn btn-ghost btn-sm" href="/">← Sitio</a><a class="btn btn-sm" href="#/ingresar">Ingresar</a>`;
    if ($('#logout'))
      $('#logout').addEventListener('click', async () => {
        await api('/api/candidato/logout', { method: 'POST' });
        ME = null;
        location.hash = '#/';
        renderChrome();
        route();
      });
    $('#account-tabs').hidden = !ME;
    if (ME) {
      const items = [
        ['#/', '📊 Resumen'],
        ['#/postulaciones', '📨 Mis postulaciones'],
        ['#/guardados', '⭐ Guardados'],
        ['#/perfil', '👤 Perfil y CV'],
      ];
      const h = location.hash.split('?')[0] || '#/';
      $('#account-nav').innerHTML = items.map(([href, label]) => `<a class="tab" href="${href}" aria-selected="${h === href}">${label}</a>`).join('');
    }
  }

  // ---------- Sin sesión ----------
  function landingView() {
    view.innerHTML = `
      <section class="panel" style="margin:20px 0;text-align:center">
        <div style="font-size:2.6rem">💼</div>
        <h1 style="margin:.2rem 0">¿Buscás trabajo en Maldonado?</h1>
        <p class="muted" style="max-width:34rem;margin:0 auto 14px">Creá tu perfil gratis, subí tu CV una sola vez y postulate a las ofertas con un toque. Tu CV le llega directo a la empresa.</p>
        <p style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><a class="btn btn-primary" href="#/registro">Crear mi perfil gratis</a><a class="btn" href="#/ingresar">Ya tengo perfil</a></p>
      </section>
      <div class="type-cards">
        <div class="type-card"><div class="big">📄</div><h2>Tu CV, siempre a mano</h2><p>Lo subís una vez y lo usás en todas tus postulaciones.</p></div>
        <div class="type-card"><div class="big">👀</div><h2>Sabé si lo vieron</h2><p>En tu panel ves a qué empleos te postulaste y si la empresa ya abrió tu CV.</p></div>
        <div class="type-card"><div class="big">⭐</div><h2>Guardá ofertas</h2><p>Marcá los empleos que te interesan y postulate cuando quieras.</p></div>
      </div>
      <p class="muted" style="text-align:center">Solo te pedimos nombre, email y, si querés, teléfono. Nada de cédula ni otros datos personales.</p>`;
  }

  const authForm = (id, title, inner, foot) => `<form class="panel auth-box" id="${id}" novalidate>
      <img class="auth-logo" src="/img/icon.svg" alt="Maldonado Oportunidades" width="56" height="56">
      <h1>${title}</h1>${inner}${foot ? `<p style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:.92rem">${foot}</p>` : ''}</form>`;

  function onSubmit(form, fn) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type=submit], button:not([type])', form);
      if (btn) btn.disabled = true;
      try {
        await fn(Object.fromEntries(new FormData(form)));
      } catch (err) {
        fieldError(form, err.fields);
        toast(err.message);
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  function loginView(params) {
    view.innerHTML = authForm(
      'login',
      'Ingresar a mi perfil',
      `<div class="field"><label for="l-email">Email</label><input id="l-email" name="email" type="email" autocomplete="email" required></div>
       <div class="field"><label for="l-pw">Contraseña</label><input id="l-pw" name="password" type="password" autocomplete="current-password" required></div>
       <button class="btn btn-primary" style="width:100%">Ingresar</button>`,
      '<a href="#/olvide">Olvidé mi contraseña</a><a href="#/registro">Crear perfil</a>',
    );
    onSubmit($('#login'), async (data) => {
      ME = (await api('/api/candidato/login', { method: 'POST', json: data })).candidate;
      goNext(params);
    });
  }

  function goNext(params) {
    if (params.next && /^\/(#\/aviso\/\d+)?$/.test(params.next)) return location.assign(params.next);
    location.hash = '#/';
    renderChrome();
    route();
  }

  function registerView(params) {
    view.innerHTML = authForm(
      'register',
      '💼 Crear mi perfil de empleo',
      `<p class="muted" style="margin-top:0">Es gratis. Después subís tu CV y listo.</p>
       <div class="field"><label for="r-name">Nombre y apellido *</label><input id="r-name" name="name" autocomplete="name" maxlength="120" required></div>
       <div class="field"><label for="r-email">Email *</label><input id="r-email" name="email" type="email" autocomplete="email" maxlength="160" required></div>
       <div class="field"><label for="r-phone">Celular <small>(opcional, para que te llamen)</small></label><input id="r-phone" name="phone" type="tel" autocomplete="tel" maxlength="40" placeholder="099 123 456"></div>
       <div class="field"><label for="r-pw">Contraseña * <small>(mínimo 8 caracteres)</small></label><input id="r-pw" name="password" type="password" autocomplete="new-password" required></div>
       <div class="field"><label class="check"><input type="checkbox" name="accept_terms" required> Acepto los <a href="/#/terminos" target="_blank">términos</a> y que mis datos se envíen a las empresas a las que me postule.</label></div>
       <button class="btn btn-primary" style="width:100%">Crear mi perfil</button>`,
      '<span></span><a href="#/ingresar">Ya tengo perfil</a>',
    );
    onSubmit($('#register'), async (data) => {
      ME = (await api('/api/candidato/register', { method: 'POST', json: data })).candidate;
      toast('¡Perfil creado! Ahora subí tu CV.');
      if (params.next) return goNext(params);
      location.hash = '#/perfil';
      renderChrome();
      route();
    });
  }

  function forgotView() {
    view.innerHTML = authForm(
      'forgot',
      'Recuperar contraseña',
      `<p class="muted" style="margin-top:0">Te mandamos un enlace a tu email para elegir una nueva.</p>
       <div class="field"><label for="f-email">Email</label><input id="f-email" name="email" type="email" autocomplete="email" required></div>
       <button class="btn btn-primary" style="width:100%">Enviar enlace</button>`,
      '<a href="#/ingresar">← Volver</a>',
    );
    onSubmit($('#forgot'), async (data) => {
      await api('/api/candidato/forgot', { method: 'POST', json: data });
      view.innerHTML = '<div class="panel auth-box empty"><div class="big">📬</div><h2>Revisá tu email</h2><p>Si hay un perfil con ese email, te llega el enlace en unos minutos.</p></div>';
    });
  }

  function resetView(params) {
    view.innerHTML = authForm(
      'reset',
      'Elegí una nueva contraseña',
      `<div class="field"><label for="n-pw">Nueva contraseña</label><input id="n-pw" name="password" type="password" autocomplete="new-password" required></div>
       <button class="btn btn-primary" style="width:100%">Guardar</button>`,
    );
    onSubmit($('#reset'), async (data) => {
      ME = (await api('/api/candidato/reset', { method: 'POST', json: { ...data, token: params.token } })).candidate;
      toast('Contraseña actualizada');
      location.hash = '#/';
      renderChrome();
      route();
    });
  }

  // ---------- Con sesión ----------
  const jobCard = (l, extra = '') => `<div class="my-item" style="grid-template-columns:1fr">
      <div><h3><a href="/#/aviso/${l.listing_id || l.id}">${esc(l.title)}</a></h3>
        <div class="muted" style="font-size:.9rem">${[l.company, l.location].filter(Boolean).map(esc).join(' · ')}</div></div>
      ${extra}</div>`;

  async function homeView() {
    const [apps, saved, jobs] = await Promise.all([
      api('/api/candidato/applications'),
      api('/api/candidato/saved'),
      api('/api/listings?category=empleo-maldonado&pageSize=6').catch(() => ({ items: [] })),
    ]);
    const seen = apps.filter((a) => a.seen_at).length;
    const missing = [!ME.has_cv && '<a href="#/perfil">subí tu CV</a>', !ME.phone && '<a href="#/perfil">agregá tu celular</a>', !ME.wanted && '<a href="#/perfil">contá qué trabajo buscás</a>'].filter(Boolean);
    view.innerHTML = `
      <h1>Hola, ${esc(ME.name.split(' ')[0])} 👋</h1>
      ${missing.length ? `<div class="notice warn">Para postularte más rápido: ${missing.join(', ')}.</div>` : '<div class="notice">✅ Tu perfil está completo. Ya podés postularte con un toque.</div>'}
      <div class="stats" style="grid-template-columns:repeat(3,1fr)">
        <a class="stat" href="#/postulaciones"><b>${apps.length}</b><span>Postulaciones</span></a>
        <a class="stat" href="#/postulaciones"><b>${seen}</b><span>CV vistos</span></a>
        <a class="stat" href="#/guardados"><b>${saved.length}</b><span>Guardados</span></a>
      </div>
      <div class="section-head"><h2>Empleos nuevos en Maldonado</h2><a href="/#/s/empleo-maldonado">Ver todos →</a></div>
      <div class="my-list">${
        jobs.items.length
          ? jobs.items
              .map((l) => jobCard(l, `<div class="actions"><span class="muted" style="font-size:.85rem">${esc(fmtDate(l.published_at))}${l.price ? ` · $ ${nf.format(l.price)}` : ''}</span><a class="btn btn-primary btn-sm" href="/#/aviso/${l.id}">Ver y postularme</a></div>`))
              .join('')
          : '<p class="muted">No hay ofertas nuevas en este momento.</p>'
      }</div>
      <p style="margin-top:16px"><a class="btn" href="/#/s/empleo-pais">🇺🇾 Empleos en todo el país</a> <a class="btn" href="/#/s/empleo-publico">🏛️ Empleos públicos</a> <a class="btn" href="/#/alertas">🔔 Recibir empleos por email</a></p>`;
  }

  async function applicationsView() {
    const rows = await api('/api/candidato/applications');
    view.innerHTML = `<h1>📨 Mis postulaciones</h1>
      <p class="muted" style="margin-top:0">Cuando la empresa abre tu CV, te marcamos «👀 Vieron tu CV». Si les interesa tu perfil, te contactan por email o teléfono.</p>
      <div class="my-list">${
        rows.length
          ? rows
              .map((a) =>
                jobCard(
                  a,
                  `<div class="actions">
                    <span class="badge ${a.seen_at ? 'badge-approved' : 'badge-pending'}">${a.seen_at ? `👀 Vieron tu CV · ${esc(fmtDate(a.seen_at))}` : '📤 Enviada'}</span>
                    <span class="muted" style="font-size:.85rem">Te postulaste el ${esc(fmtDate(a.created_at))}</span>
                    ${a.listing_active ? '' : '<span class="badge badge-paused">Aviso cerrado</span>'}
                  </div>`,
                ),
              )
              .join('')
          : '<div class="empty"><div class="big">📭</div><p>Todavía no te postulaste a ningún empleo.</p><a class="btn btn-primary" href="/#/s/empleo-maldonado">Ver empleos</a></div>'
      }</div>`;
  }

  async function savedView() {
    const rows = await api('/api/candidato/saved');
    view.innerHTML = `<h1>⭐ Empleos guardados</h1>
      <p class="muted" style="margin-top:0">Guardá ofertas con el botón «⭐ Guardar» en cada empleo.</p>
      <div class="my-list">${
        rows.length
          ? rows
              .map((l) =>
                jobCard(
                  l,
                  `<div class="actions">
                    ${!l.listing_active ? '<span class="badge badge-paused">Aviso cerrado</span>' : l.applied ? '<span class="badge badge-approved">✅ Ya te postulaste</span>' : `<a class="btn btn-primary btn-sm" href="/#/aviso/${l.id}">Postularme</a>`}
                    <button class="btn btn-sm" type="button" data-unsave="${l.id}">Quitar</button>
                  </div>`,
                ),
              )
              .join('')
          : '<div class="empty"><div class="big">⭐</div><p>No guardaste empleos todavía.</p><a class="btn btn-primary" href="/#/s/empleo-maldonado">Ver empleos</a></div>'
      }</div>`;
    $$('[data-unsave]').forEach((b) =>
      b.addEventListener('click', async () => {
        await api(`/api/candidato/saved/${b.dataset.unsave}`, { method: 'DELETE' });
        b.closest('.my-item').hidden = true;
        toast('Quitado de guardados');
      }),
    );
  }

  async function profileView() {
    OPTS = OPTS || (await api('/api/candidato/options'));
    const opt = (list, v) => `<option value="">— Elegí —</option>${list.map((x) => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('')}`;
    view.innerHTML = `
      <h1>👤 Perfil y CV</h1>
      <section class="panel" style="margin-bottom:16px" id="cv-box">
        <h2 style="margin-top:0">📄 Tu CV</h2>
        ${
          ME.has_cv
            ? `<p>✅ <strong>${esc(ME.cv_name)}</strong> <span class="muted">· actualizado ${esc(fmtDate(ME.cv_updated_at))}</span></p>
               <p style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn btn-sm" href="/api/candidato/cv" target="_blank">Ver mi CV</a><button class="btn btn-sm btn-danger" type="button" id="cv-del">Borrar</button></p>`
            : '<p class="muted">Todavía no subiste tu CV. Subilo una vez y usalo en todas tus postulaciones.</p>'
        }
        <form id="cv-form" novalidate>
          <div class="field"><label for="cv-file">${ME.has_cv ? 'Reemplazar por uno nuevo' : 'Elegí tu CV'} <small>(PDF, Word o foto · máx. ${OPTS.cvMaxMb} MB)</small></label>
            <input id="cv-file" name="cv" type="file" accept=".pdf,.doc,.docx,image/jpeg,image/png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required></div>
          <p class="muted" style="font-size:.88rem;margin-top:0">No hace falta que tu CV tenga cédula, fecha de nacimiento ni dirección: con tu nombre, contacto y experiencia alcanza.</p>
          <button class="btn btn-primary">Subir CV</button>
        </form>
      </section>
      <form class="panel" id="profile" novalidate style="margin-bottom:16px">
        <h2 style="margin-top:0">Tus datos</h2>
        <div class="row-2">
          <div class="field"><label for="p-name">Nombre y apellido *</label><input id="p-name" name="name" maxlength="120" value="${esc(ME.name)}" required></div>
          <div class="field"><label for="p-phone">Celular</label><input id="p-phone" name="phone" type="tel" maxlength="40" value="${esc(ME.phone)}" placeholder="099 123 456"></div>
        </div>
        <div class="field"><label>Email</label><input value="${esc(ME.email)}" disabled></div>
        <div class="field"><label for="p-wanted">¿Qué trabajo buscás?</label><input id="p-wanted" name="wanted" maxlength="160" value="${esc(ME.wanted)}" placeholder="Ej.: moza, recepcionista, ayudante de cocina, albañil…"></div>
        <div class="row-2">
          <div class="field"><label for="p-loc">¿Dónde vivís?</label><select id="p-loc" name="location">${opt(OPTS.locations, ME.location)}</select></div>
          <div class="field"><label for="p-av">Disponibilidad</label><select id="p-av" name="availability">${opt(OPTS.availability, ME.availability)}</select></div>
        </div>
        <div class="field"><label for="p-about">Presentación breve <small>(se usa como mensaje al postularte)</small></label><textarea id="p-about" name="about" maxlength="1500" rows="4" placeholder="Tengo experiencia en…">${esc(ME.about)}</textarea></div>
        <button class="btn btn-primary">Guardar datos</button>
      </form>
      <details class="panel" style="margin-bottom:16px"><summary><strong>🔑 Cambiar contraseña</strong></summary>
        <form id="pw" novalidate style="margin-top:12px">
          <div class="field"><label for="pw-c">Contraseña actual</label><input id="pw-c" name="current" type="password" autocomplete="current-password"></div>
          <div class="field"><label for="pw-n">Nueva contraseña</label><input id="pw-n" name="password" type="password" autocomplete="new-password"></div>
          <button class="btn">Cambiar contraseña</button>
        </form></details>
      <details class="panel"><summary><strong>🗑 Borrar mi perfil</strong></summary>
        <form id="del" novalidate style="margin-top:12px">
          <p class="muted">Se borran tus datos, tu CV guardado y tus empleos guardados.</p>
          <div class="field"><label for="del-pw">Tu contraseña</label><input id="del-pw" name="password" type="password" autocomplete="current-password"></div>
          <button class="btn btn-danger">Borrar mi perfil</button>
        </form></details>`;
    onSubmit($('#cv-form'), async () => {
      const fd = new FormData($('#cv-form'));
      if (!$('#cv-file').files.length) throw Object.assign(new Error('Elegí el archivo de tu CV.'), { fields: { cv: 'Elegí un archivo.' } });
      ME = (await api('/api/candidato/cv', { method: 'POST', body: fd })).candidate;
      toast('CV guardado ✅');
      profileView();
    });
    if ($('#cv-del'))
      $('#cv-del').addEventListener('click', async () => {
        if (!confirm('¿Borrar tu CV guardado?')) return;
        ME = (await api('/api/candidato/cv', { method: 'DELETE' })).candidate;
        toast('CV borrado');
        profileView();
      });
    onSubmit($('#profile'), async (data) => {
      ME = (await api('/api/candidato/me', { method: 'PUT', json: data })).candidate;
      toast('Datos guardados');
      renderChrome();
    });
    onSubmit($('#pw'), async (data) => {
      await api('/api/candidato/password', { method: 'PUT', json: data });
      $('#pw').reset();
      toast('Contraseña cambiada');
    });
    onSubmit($('#del'), async (data) => {
      if (!confirm('¿Seguro que querés borrar tu perfil? No se puede deshacer.')) return;
      await api('/api/candidato/me', { method: 'DELETE', json: data });
      ME = null;
      toast('Tu perfil fue borrado');
      location.hash = '#/';
      renderChrome();
      route();
    });
  }

  // ---------- Router ----------
  async function route() {
    const { parts, params } = parseHash();
    const a = parts[0];
    renderChrome();
    try {
      if (a === 'ingresar') loginView(params);
      else if (a === 'registro') registerView(params);
      else if (a === 'olvide') forgotView();
      else if (a === 'restablecer') resetView(params);
      else if (!ME) landingView();
      else if (a === 'postulaciones') await applicationsView();
      else if (a === 'guardados') await savedView();
      else if (a === 'perfil') await profileView();
      else await homeView();
    } catch (err) {
      view.innerHTML = `<div class="empty" style="margin:20px 0">Error: ${esc(err.message)}</div>`;
    }
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', route);
  api('/api/candidato/me')
    .then((r) => {
      ME = r.candidate;
    })
    .catch(() => {})
    .finally(route);
})();
