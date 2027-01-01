/* Maldonado Oportunidades — aplicación pública (SPA sin dependencias) */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const view = $('#view');
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  let META = null;
  let CANDIDATE = null;
  let COUNTS = {};

  const SORT_OPTIONS = [
    ['relevance', 'Destacados primero'],
    ['recent', 'Más recientes'],
    ['oldest', 'Más antiguos'],
    ['price_asc', 'Precio: menor a mayor'],
    ['price_desc', 'Precio: mayor a menor'],
    ['popular', 'Más vistos'],
    ['event_date', 'Fecha del evento'],
    ['title', 'Título (A-Z)'],
  ];
  const DAYS_OPTIONS = [['', 'Cualquier fecha'], ['1', 'Últimas 24 horas'], ['7', 'Última semana'], ['30', 'Último mes']];

  // ---------- Utilidades ----------
  async function api(url, opts = {}) {
    const res = await fetch(url, opts);
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* sin cuerpo */
    }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Error ${res.status}`);
      err.fields = data && data.fields;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (t.hidden = true), 3500);
  }

  const cat = (id) => META.categories.find((c) => c.id === id);
  const nf = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 0 });

  function formatPrice(l) {
    if (l.price === null || l.price === undefined) return '';
    if (Number(l.price) === 0) return l.category === 'eventos' ? 'Entrada libre' : 'Gratis';
    return `${l.currency === 'USD' ? 'US$' : '$'} ${nf.format(l.price)}`;
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60) return 'recién';
    if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
    const d = Math.floor(diff / 86400);
    if (d < 30) return `hace ${d} día${d === 1 ? '' : 's'}`;
    return new Date(iso).toLocaleDateString('es-UY');
  }

  function formatDate(ymd) {
    if (!ymd) return '';
    const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('es-UY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

  function parseHash() {
    const raw = location.hash.replace(/^#/, '') || '/';
    const [path, query = ''] = raw.split('?');
    return { parts: path.split('/').filter(Boolean), params: Object.fromEntries(new URLSearchParams(query)) };
  }

  function buildHash(path, params) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return `#${path}${qs ? `?${qs}` : ''}`;
  }

  function setTitle(t) {
    document.title = t ? `${t} | ${META.siteName}` : `${META.siteName} — Empleos, alquileres y avisos en Maldonado`;
  }

  // ---------- AdSense ----------
  function adHtml(slot, cls = '') {
    const a = META.adsense;
    if (!a || !slot) return '';
    return `<div class="ad-slot ${cls}"><span class="ad-label">Publicidad</span>
      <ins class="adsbygoogle" style="display:block" data-ad-client="${esc(a.client)}" data-ad-slot="${esc(slot)}"
        data-ad-format="auto" data-full-width-responsive="true"></ins></div>`;
  }

  // ---------- Consentimiento de cookies ----------
  function getConsent() {
    try {
      return localStorage.getItem('mo_cookies');
    } catch {
      return null;
    }
  }

  function renderCookieBar() {
    if (!META.cookieBanner || getConsent()) return;
    const bar = document.createElement('div');
    bar.className = 'cookie-bar';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'Aviso de cookies');
    bar.innerHTML = `<p>Usamos cookies para que el sitio funcione y, si aceptás, para mostrarte anuncios personalizados de Google. <a href="#/privacidad">Más información</a>.</p>
      <div class="actions"><button type="button" class="btn btn-sm" data-c="essential">Solo necesarias</button><button type="button" class="btn btn-sm btn-primary" data-c="all">Aceptar todas</button></div>`;
    bar.querySelectorAll('[data-c]').forEach((b) =>
      b.addEventListener('click', () => {
        try {
          localStorage.setItem('mo_cookies', b.dataset.c);
        } catch {
          /* sin almacenamiento: se vuelve a preguntar la próxima vez */
        }
        bar.remove();
        if (b.dataset.c === 'all' && window.adsbygoogle) window.adsbygoogle.requestNonPersonalizedAds = 0;
      }),
    );
    document.body.appendChild(bar);
  }

  function activateAds(root = document) {
    if (!META.adsense) return;
    // Sin consentimiento explícito, los anuncios se piden sin personalizar.
    window.adsbygoogle = window.adsbygoogle || [];
    window.adsbygoogle.requestNonPersonalizedAds = getConsent() === 'all' ? 0 : 1;
    $$('ins.adsbygoogle:not([data-adsbygoogle-status])', root).forEach((ins) => {
      if (ins.dataset.pushed) return;
      ins.dataset.pushed = '1';
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        /* bloqueador de anuncios o aún cargando */
      }
    });
  }

  function renderTopAd() {
    const box = $('#ad-top');
    if (META.adsense && META.adsense.slotTop && !box.dataset.ready) {
      box.innerHTML = adHtml(META.adsense.slotTop);
      box.hidden = false;
      box.dataset.ready = '1';
      activateAds(box);
    }
  }

  // ---------- Pestañas ----------
  function renderTabs(active) {
    let html = `<a class="tab" role="tab" href="#/" aria-selected="${active === 'home'}">🏖️ Inicio</a>`;
    let group = null;
    for (const c of META.categories) {
      if (group && c.group !== group) html += '<span class="tab-sep" aria-hidden="true"></span>';
      group = c.group;
      const n = COUNTS[c.id];
      html += `<a class="tab" role="tab" href="#/s/${c.id}" aria-selected="${active === c.id}">${c.icon} ${esc(c.label)}${n ? ` <span class="count">${n}</span>` : ''}</a>`;
    }
    $('#tabs').innerHTML = html;
    const sel = $('#tabs .tab[aria-selected="true"]');
    if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  // ---------- Tarjetas ----------
  function cardHtml(l) {
    const c = cat(l.category);
    const price = formatPrice(l);
    const img = l.image
      ? `<img class="card-img" src="${esc(l.image)}" alt="" loading="lazy">`
      : `<div class="card-img placeholder" aria-hidden="true">${c ? c.icon : '📌'}</div>`;
    const photos = window.MO ? MO.parseImages(l).length : 0;
    return `<a class="card" href="#/aviso/${l.id}">
      ${l.featured ? '<span class="badge badge-featured">★ Destacado</span>' : ''}
      ${photos > 1 ? `<span class="photo-count">📷 ${photos}</span>` : ''}
      ${img}
      <div class="card-body">
        <div class="card-meta">
          ${l.subtype ? `<span class="badge">${esc(l.subtype)}</span>` : ''}
          ${l.event_date ? `<span class="badge badge-date">📅 ${esc(formatDate(l.event_date))}</span>` : ''}
        </div>
        <h3 class="card-title">${esc(l.title)}</h3>
        ${l.company ? `<div class="muted" style="font-size:.88rem">${esc(l.company)}</div>` : ''}
        <p class="card-desc">${esc(l.description)}</p>
        <div class="card-meta">
          ${price ? `<span class="price">${esc(price)}</span>` : ''}
          ${l.location ? `<span>📍 ${esc(l.location)}</span>` : ''}
          <span>🕒 ${esc(timeAgo(l.published_at || l.created_at))}</span>
        </div>
      </div>
    </a>`;
  }

  function gridHtml(items) {
    const a = META.adsense;
    const every = a && a.slotFeed ? a.feedEvery : 0;
    let html = '';
    items.forEach((l, i) => {
      html += cardHtml(l);
      if (every && (i + 1) % every === 0 && i < items.length - 1) html += adHtml(a.slotFeed);
    });
    return `<div class="grid">${html}</div>`;
  }

  function paginationHtml(page, pages, hrefFor) {
    if (pages <= 1) return '';
    const nums = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
    const sorted = [...nums].sort((a, b) => a - b);
    let html = `<nav class="pagination" aria-label="Paginación">`;
    html += page > 1 ? `<a class="btn" href="${hrefFor(page - 1)}" aria-label="Anterior">‹</a>` : `<span class="btn" aria-disabled="true" style="opacity:.4">‹</span>`;
    let prev = 0;
    for (const n of sorted) {
      if (n - prev > 1) html += '<span class="dots">…</span>';
      html += `<a class="btn" href="${hrefFor(n)}" ${n === page ? 'aria-current="page"' : ''}>${n}</a>`;
      prev = n;
    }
    html += page < pages ? `<a class="btn" href="${hrefFor(page + 1)}" aria-label="Siguiente">›</a>` : `<span class="btn" aria-disabled="true" style="opacity:.4">›</span>`;
    return `${html}</nav>`;
  }

  // ---------- Vistas ----------
  async function homeView() {
    setTitle('');
    renderTabs('home');
    const quick = META.categories
      .map((c) => `<a href="#/s/${c.id}">${c.icon} ${esc(c.label)}<small>${COUNTS[c.id] || 0} publicaciones</small></a>`)
      .join('');
    view.innerHTML = `
      <section class="hero">
        <h1>Oportunidades en Maldonado y todo Uruguay</h1>
        <p>Trabajo, alquileres, avisos, noticias y eventos en un solo lugar.</p>
        <form class="search-bar" id="home-search" role="search">
          <div class="search-input"><input name="q" type="search" placeholder="¿Qué estás buscando?" aria-label="Buscar" /></div>
          <button class="btn btn-accent" type="submit">Buscar</button>
        </form>
      </section>
      <div class="quick">${quick}</div>
      <section class="featured-jobs" id="featured-jobs" hidden></section>
      <div id="home-sections">${['empleo-maldonado', 'alquileres', 'eventos', 'noticias'].map(() => '<div class="skeleton" style="margin:16px 0"></div>').join('')}</div>`;
    $('#home-search').addEventListener('submit', (e) => {
      e.preventDefault();
      location.hash = buildHash('/buscar', { q: new FormData(e.target).get('q').trim() });
    });

    api('/api/listings?categories=empleo-maldonado,empleo-pais,empleo-publico&featured=1&sort=recent&pageSize=6')
      .then((d) => {
        if (!d.items.length) return;
        const box = $('#featured-jobs');
        if (!box) return;
        box.innerHTML = `<div class="section-head"><h2>⭐ Empleos destacados</h2><a href="#/s/empleo-maldonado?featured=1">Ver más →</a></div>${gridHtml(d.items)}`;
        box.hidden = false;
      })
      .catch(() => {});

    const sections = ['empleo-maldonado', 'empleo-pais', 'empleo-publico', 'alquileres', 'avisos-maldonado', 'eventos', 'noticias'];
    const results = await Promise.all(
      sections.map((id) => api(`/api/listings?category=${id}&pageSize=3${id === 'eventos' ? '&upcoming=1' : ''}`).catch(() => ({ items: [] }))),
    );
    let html = '';
    sections.forEach((id, i) => {
      const c = cat(id);
      if (!results[i].items.length) return;
      html += `<section class="home-section">
        <div class="section-head"><h2>${c.icon} ${esc(c.label)}</h2><a href="#/s/${id}">Ver todo (${results[i].total}) →</a></div>
        ${gridHtml(results[i].items)}
      </section>`;
      if (i === 1) html += adHtml(META.adsense && META.adsense.slotFeed);
    });
    const box = $('#home-sections');
    if (!box) return; // el usuario ya navegó a otra vista
    box.innerHTML =
      html || `<div class="empty"><div class="big">🌊</div><p>Todavía no hay publicaciones.</p><a class="btn btn-primary" href="#/publicar">Publicar el primero</a></div>`;
    activateAds(view);
  }

  async function listView(categoryId, params) {
    const c = categoryId ? cat(categoryId) : null;
    if (categoryId && !c) return notFound();
    const base = c ? `/s/${c.id}` : '/buscar';
    setTitle(c ? c.label : `Búsqueda${params.q ? `: ${params.q}` : ''}`);
    renderTabs(c ? c.id : 'search');

    const effectiveCat = c || (params.category ? cat(params.category) : null);
    const locations = effectiveCat ? effectiveCat.locations : [...META.localities, ...META.departments.filter((d) => d !== 'Maldonado')];
    const subtypes = effectiveCat ? effectiveCat.subtypes : [];
    const priceLabel = effectiveCat && effectiveCat.priceLabel ? effectiveCat.priceLabel : 'Precio';
    const showPrice = !effectiveCat || effectiveCat.hasPrice;
    const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(cur ?? '') === String(v) ? 'selected' : ''}>${esc(label)}</option>`;

    view.innerHTML = `
      <div class="section-head">
        <div>
          <h1>${c ? `${c.icon} ${esc(c.label)}` : '🔎 Buscar en todo el sitio'}</h1>
          <p class="muted" id="result-count">Cargando…</p>
        </div>
        ${c && c.id !== 'noticias' ? `<a class="btn btn-sm" href="#/alertas?cat=${c.id}">🔔 Avisarme de nuevos</a>` : ''}
      </div>
      ${c && c.id.startsWith('empleo') ? '<a class="notice job-profile-cta" href="/postulante/" style="display:block;text-decoration:none;color:inherit">💼 <strong>¿Buscás trabajo?</strong> Creá tu perfil gratis, guardá tu CV y postulate con un toque. <span style="white-space:nowrap">Crear perfil →</span></a>' : ''}
      <form class="search-bar" id="search-form" role="search">
        <div class="search-input"><input name="q" type="search" value="${esc(params.q || '')}" placeholder="Buscar ${c ? `en ${esc(c.label.toLowerCase())}` : 'por palabra clave'}…" aria-label="Buscar" /></div>
        <button class="btn btn-primary" type="submit">Buscar</button>
      </form>
      <div class="layout" style="margin-top:12px">
        <aside class="filters" id="filters" aria-label="Filtros">
          <div class="section-head" style="margin:0 0 10px"><h2>Filtros</h2><button type="button" class="btn btn-ghost btn-sm only-mobile" data-close-filters aria-label="Cerrar">✕</button></div>
          <form id="filter-form">
            ${!c ? `<div class="field"><label for="f-category">Sección</label><select id="f-category" name="category">${opt('', 'Todas')}${META.categories.map((x) => opt(x.id, x.label, params.category)).join('')}</select></div>` : ''}
            <div class="field"><label for="f-location">Ubicación</label>
              <select id="f-location" name="location">${opt('', 'Todas')}${locations.map((x) => opt(x, x, params.location)).join('')}</select></div>
            ${subtypes && subtypes.length ? `<div class="field"><label for="f-subtype">Tipo</label><select id="f-subtype" name="subtype">${opt('', 'Todos')}${subtypes.map((x) => opt(x, x, params.subtype)).join('')}</select></div>` : ''}
            ${showPrice ? `<div class="field"><label>${esc(priceLabel)}</label>
              <div class="row-2" style="grid-template-columns:1fr 1fr">
                <input name="minPrice" inputmode="numeric" placeholder="Mín." value="${esc(params.minPrice || '')}" aria-label="${esc(priceLabel)} mínimo">
                <input name="maxPrice" inputmode="numeric" placeholder="Máx." value="${esc(params.maxPrice || '')}" aria-label="${esc(priceLabel)} máximo">
              </div>
              <select name="currency" aria-label="Moneda">${opt('', 'Cualquier moneda')}${opt('UYU', 'Pesos ($)', params.currency)}${opt('USD', 'Dólares (US$)', params.currency)}</select></div>` : ''}
            <div class="field"><label for="f-days">Publicado</label><select id="f-days" name="days">${DAYS_OPTIONS.map(([v, l]) => opt(v, l, params.days)).join('')}</select></div>
            ${effectiveCat && effectiveCat.hasEventDate ? `<label class="check" style="margin-bottom:10px"><input type="checkbox" name="upcoming" value="1" ${params.upcoming === '1' ? 'checked' : ''}> Solo próximos eventos</label>` : ''}
            <label class="check" style="margin-bottom:10px"><input type="checkbox" name="withImage" value="1" ${params.withImage === '1' ? 'checked' : ''}> Solo con foto</label>
            <label class="check" style="margin-bottom:16px"><input type="checkbox" name="featured" value="1" ${params.featured === '1' ? 'checked' : ''}> Solo destacados</label>
            <div class="filters-actions">
              <button type="button" class="btn" id="clear-filters">Limpiar</button>
              <button type="submit" class="btn btn-primary">Aplicar</button>
            </div>
          </form>
        </aside>
        <div>
          <div class="toolbar">
            <button type="button" class="btn btn-sm only-mobile" id="open-filters">⚙️ Filtros<span id="filter-count"></span></button>
            <div class="chips" id="chips"></div>
            <label style="display:flex;align-items:center;gap:6px;margin-left:auto">
              <span class="muted" style="font-weight:500">Ordenar</span>
              <select id="sort">${SORT_OPTIONS.filter(([v]) => v !== 'event_date' || (effectiveCat && effectiveCat.hasEventDate))
                .filter(([v]) => showPrice || !v.startsWith('price'))
                .map(([v, l]) => opt(v, l, params.sort || (c && c.id === 'eventos' ? 'event_date' : 'relevance')))
                .join('')}</select>
            </label>
          </div>
          <div id="results"><div class="grid">${'<div class="skeleton"></div>'.repeat(6)}</div></div>
        </div>
      </div>
      <a class="btn btn-primary fab" href="#/publicar${c ? `?cat=${c.id}` : ''}">＋ Publicar</a>`;

    const go = (patch) => {
      location.hash = buildHash(base, { ...params, page: '', ...patch });
    };
    $('#search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      go({ q: new FormData(e.target).get('q').trim() });
    });
    $('#filter-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const patch = { location: '', subtype: '', minPrice: '', maxPrice: '', currency: '', days: '', upcoming: '', withImage: '', featured: '', category: params.category || '' };
      for (const [k, v] of fd.entries()) patch[k] = String(v).trim();
      closeFilters();
      go(patch);
    });
    $('#clear-filters').addEventListener('click', () => {
      closeFilters();
      location.hash = buildHash(base, { q: params.q || '' });
    });
    $('#sort').addEventListener('change', (e) => go({ sort: e.target.value }));

    const filters = $('#filters');
    let backdrop = null;
    function closeFilters() {
      filters.classList.remove('open');
      if (backdrop) backdrop.remove();
      backdrop = null;
    }
    $('#open-filters').addEventListener('click', () => {
      filters.classList.add('open');
      backdrop = document.createElement('div');
      backdrop.className = 'backdrop';
      backdrop.addEventListener('click', closeFilters);
      document.body.appendChild(backdrop);
    });
    $('[data-close-filters]').addEventListener('click', closeFilters);

    // Chips de filtros activos
    const labels = {
      category: (v) => (cat(v) ? cat(v).label : v),
      location: (v) => `📍 ${v}`,
      subtype: (v) => v,
      minPrice: (v) => `Desde ${nf.format(v)}`,
      maxPrice: (v) => `Hasta ${nf.format(v)}`,
      currency: (v) => (v === 'USD' ? 'US$' : 'Pesos'),
      days: (v) => (DAYS_OPTIONS.find(([d]) => d === v) || [, v])[1],
      upcoming: () => 'Próximos',
      withImage: () => 'Con foto',
      featured: () => 'Destacados',
      q: (v) => `“${v}”`,
    };
    const active = Object.keys(labels).filter((k) => params[k]);
    $('#chips').innerHTML = active.map((k) => `<button type="button" class="chip" data-remove="${k}" aria-label="Quitar filtro">${esc(labels[k](params[k]))} ✕</button>`).join('');
    $$('#chips [data-remove]').forEach((b) => b.addEventListener('click', () => go({ [b.dataset.remove]: '' })));
    const nFilters = active.filter((k) => k !== 'q').length;
    $('#filter-count').textContent = nFilters ? ` (${nFilters})` : '';

    // Resultados
    const query = new URLSearchParams({ ...params, ...(c ? { category: c.id } : {}) });
    try {
      const data = await api(`/api/listings?${query}`);
      $('#result-count').textContent = `${data.total} resultado${data.total === 1 ? '' : 's'}${data.pages > 1 ? ` · página ${data.page} de ${data.pages}` : ''}`;
      if (!data.items.length) {
        $('#results').innerHTML = `<div class="empty"><div class="big">🔍</div><p>No encontramos publicaciones con esos criterios.</p>
          <p><a href="${buildHash(base, {})}">Ver todo</a> · <a href="#/alertas${c ? `?cat=${c.id}` : ''}">Crear una alerta</a></p></div>`;
        return;
      }
      $('#results').innerHTML =
        gridHtml(data.items) + paginationHtml(data.page, data.pages, (p) => buildHash(base, { ...params, page: p === 1 ? '' : p }));
      activateAds($('#results'));
    } catch (err) {
      $('#results').innerHTML = `<div class="empty"><p>No se pudieron cargar los resultados. ${esc(err.message)}</p></div>`;
    }
  }

  async function detailView(id) {
    view.innerHTML = '<div class="skeleton" style="margin:16px 0;min-height:360px"></div>';
    let l;
    try {
      l = await api(`/api/listings/${Number(id)}`);
    } catch {
      return notFound('Este aviso no existe o ya no está disponible.');
    }
    const c = cat(l.category);
    setTitle(l.title);
    renderTabs(l.category);
    const price = formatPrice(l);
    const tel = l.contact_phone.replace(/[^\d+]/g, '');
    const wa = tel ? tel.replace(/^\+/, '').replace(/^0/, '598') : '';
    const shareUrl = `${location.origin}/aviso/${l.id}`;
    view.innerHTML = `
      <div class="breadcrumb"><a href="#/">Inicio</a> › <a href="#/s/${c.id}">${esc(c.label)}</a></div>
      <div class="detail">
        <article class="panel">
          ${galleryHtml(MO.parseImages(l), l.title)}
          <div class="card-meta" style="margin-bottom:8px">
            ${l.featured ? '<span class="badge" style="background:var(--accent);color:var(--accent-ink)">★ Destacado</span>' : ''}
            ${l.subtype ? `<span class="badge">${esc(l.subtype)}</span>` : ''}
            <span>🕒 Publicado ${esc(timeAgo(l.published_at || l.created_at))}</span>
            <span>👁️ ${l.views + 1} visita${l.views ? 's' : ''}</span>
          </div>
          <h1>${esc(l.title)}</h1>
          ${l.company ? `<p class="muted" style="margin-top:0">${esc(l.company)}</p>` : ''}
          ${price ? `<p class="price" style="font-size:1.4rem;margin:.2rem 0 1rem">${esc(price)}</p>` : ''}
          <div class="detail-desc">${esc(l.description)}</div>
          ${l.lat != null && l.lng != null ? `<div class="detail-map"><h2 style="font-size:1rem;margin-top:16px">📍 Ubicación${l.location ? `: ${esc(l.location)}` : ''}</h2><div class="mo-map" id="detail-map" aria-label="Mapa de la ubicación"></div>
            <a href="https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}" target="_blank" rel="noopener">Abrir en Google Maps</a> · <a href="https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lng}#map=16/${l.lat}/${l.lng}" target="_blank" rel="noopener">OpenStreetMap</a></div>` : ''}
          ${adHtml(META.adsense && META.adsense.slotDetail)}
        </article>
        <aside class="panel">
          <dl class="facts">
            <dt>Sección</dt><dd>${c.icon} ${esc(c.label)}</dd>
            ${l.location ? `<dt>Ubicación</dt><dd>${esc(l.location)}</dd>` : ''}
            ${l.event_date ? `<dt>Fecha</dt><dd>${esc(formatDate(l.event_date))}</dd>` : ''}
            ${l.contact_name ? `<dt>Contacto</dt><dd>${esc(l.contact_name)}</dd>` : ''}
            <dt>Referencia</dt><dd>#${l.id}</dd>
          </dl>
          ${l.advertiser ? `<a class="advertiser" href="#/anunciante/${l.advertiser.id}"><span>Publicado por</span><strong>${esc(l.advertiser.name)}${l.advertiser.verified ? ' <span title="Anunciante verificado">✔️</span>' : ''}</strong><small>Ver todos sus avisos →</small></a>` : ''}
          ${l.can_apply ? `<a class="btn btn-primary apply-cta" href="#apply" id="apply-open" style="width:100%;justify-content:center;margin-bottom:10px;font-size:1.05rem;padding:13px">📄 Postularme con mi CV</a>` : ''}
          ${l.category.startsWith('empleo') ? '<button class="btn" type="button" id="save-job" style="width:100%;justify-content:center;margin-bottom:10px">⭐ Guardar empleo</button>' : ''}
          <div class="contact-actions">
            ${tel ? `<a class="btn btn-primary" href="tel:${esc(tel)}">📞 Llamar ${esc(l.contact_phone)}</a>` : ''}
            ${wa ? `<a class="btn" href="https://wa.me/${esc(wa)}?text=${encodeURIComponent(`Hola, vi tu aviso "${l.title}" en Maldonado Oportunidades`)}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ''}
            ${l.contact_email ? `<a class="btn" href="mailto:${esc(l.contact_email)}?subject=${encodeURIComponent(l.title)}">✉️ ${esc(l.contact_email)}</a>` : ''}
            ${l.website ? `<a class="btn" href="${esc(l.website)}" target="_blank" rel="noopener nofollow">🔗 Sitio web</a>` : ''}
          </div>
          <div class="share"><span class="muted" style="font-size:.88rem;font-weight:600">Compartir este aviso</span>
            <div class="share-row">${shareLinks(shareUrl, l).map(([label, href, title]) => `<a class="btn btn-sm" href="${esc(href)}" target="_blank" rel="noopener" title="${esc(title)}">${label}</a>`).join('')}
              <button class="btn btn-sm" id="share" type="button" title="Copiar enlace">🔗 Copiar</button></div></div>
        </aside>
      </div>
      ${l.can_apply ? applyFormHtml(l) : ''}
      ${l.related && l.related.length ? `<section class="related"><div class="section-head"><h2>Más en ${esc(c.label)}</h2><a href="#/s/${c.id}">Ver todo →</a></div>${gridHtml(l.related.map((r) => ({ ...r, description: '', subtype: '' })))}</section>` : ''}`;
    $('#share').addEventListener('click', async () => {
      try {
        if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: l.title, url: shareUrl });
        else {
          await navigator.clipboard.writeText(shareUrl);
          toast('Enlace copiado');
        }
      } catch {
        /* cancelado */
      }
    });
    if (l.category.startsWith('empleo')) bindCandidate(l);
    else if (l.can_apply) bindApply(l);
    bindGallery(view);
    if ($('#detail-map')) MO.mapView($('#detail-map'), l.lat, l.lng);
    activateAds(view);
    window.scrollTo(0, 0);
  }

  // ---------- Postularse a un empleo ----------
  function applyFormHtml(l) {
    return `<section class="panel apply-box" id="apply" style="margin-top:16px" hidden>
      <h2>📄 Postulate a «${esc(l.title)}»</h2>
      <p class="muted" style="margin-top:0">Tus datos y tu CV le llegan directo por email a ${esc(l.company || 'quien publicó el aviso')}. Si les interesa tu perfil, te contactan.</p>
      <p class="notice" id="apply-profile" style="font-size:.92rem">💼 <a href="/postulante/#/registro?next=${encodeURIComponent(`/#/aviso/${l.id}`)}">Creá tu perfil gratis</a> para guardar tu CV y postularte con un toque la próxima vez. ¿Ya tenés? <a href="/postulante/#/ingresar?next=${encodeURIComponent(`/#/aviso/${l.id}`)}">Ingresá</a>.</p>
      <form id="apply-form" novalidate>
        <div class="row-2">
          <div class="field"><label for="ap-name">Nombre y apellido *</label><input id="ap-name" name="name" maxlength="120" required autocomplete="name"></div>
          <div class="field"><label for="ap-email">Email *</label><input id="ap-email" name="email" type="email" maxlength="160" required autocomplete="email"></div>
        </div>
        <div class="field"><label for="ap-phone">Teléfono / celular</label><input id="ap-phone" name="phone" type="tel" maxlength="40" autocomplete="tel" placeholder="099 123 456"></div>
        <div class="field" id="ap-saved" hidden><label class="check"><input type="checkbox" name="use_saved_cv" value="on" checked> Usar mi CV guardado: <strong id="ap-saved-name"></strong></label></div>
        <div class="field" id="ap-cv-field"><label for="ap-cv">Tu CV * <small>(PDF, Word o foto · máx. 5 MB)</small></label><input id="ap-cv" name="cv" type="file" accept=".pdf,.doc,.docx,image/jpeg,image/png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required></div>
        <div class="field"><label for="ap-msg">Mensaje <small>(opcional: presentate en pocas líneas)</small></label><textarea id="ap-msg" name="message" maxlength="3000" rows="4" placeholder="Hola, me interesa el puesto porque…"></textarea></div>
        <div class="field"><label class="check"><input type="checkbox" name="accept" value="on" required> Acepto que mis datos y mi CV se envíen a quien publicó este aviso.</label></div>
        <input type="text" name="hp_field" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
        <button class="btn btn-primary" style="width:100%">Enviar postulación</button>
      </form>
    </section>`;
  }

  // Si la persona tiene perfil de postulante: completa el formulario, usa su CV guardado y permite guardar el empleo.
  async function bindCandidate(l) {
    if (l.can_apply) bindApply(l);
    let st = { candidate: null };
    try {
      st = await api(`/api/candidato/listing/${l.id}`);
    } catch {
      /* sin perfil */
    }
    const save = $('#save-job');
    const cand = st.candidate;
    const paintSave = () => {
      save.textContent = st.saved ? '⭐ Guardado' : '☆ Guardar empleo';
      save.setAttribute('aria-pressed', String(Boolean(st.saved)));
    };
    if (save) {
      paintSave();
      save.addEventListener('click', async () => {
        if (!cand) return location.assign(`/postulante/#/registro?next=${encodeURIComponent(`/#/aviso/${l.id}`)}`);
        try {
          st.saved = (await api(`/api/candidato/saved/${l.id}`, { method: st.saved ? 'DELETE' : 'PUT' })).saved;
          paintSave();
          toast(st.saved ? 'Guardado en tu perfil' : 'Quitado de guardados');
        } catch (err) {
          toast(err.message);
        }
      });
    }
    if (!cand || !$('#apply-form')) return;
    const form = $('#apply-form');
    $('#apply-profile').innerHTML = `👤 Te postulás como <strong>${esc(cand.name)}</strong>. <a href="/postulante/#/perfil">Editar mi perfil</a>`;
    if (!form.elements.name.value) form.elements.name.value = cand.name;
    if (!form.elements.email.value) form.elements.email.value = cand.email;
    if (!form.elements.phone.value) form.elements.phone.value = cand.phone || '';
    if (!form.elements.message.value) form.elements.message.value = cand.about || '';
    if (cand.has_cv) {
      $('#ap-saved').hidden = false;
      $('#ap-saved-name').textContent = cand.cv_name;
      const toggle = () => {
        const useSaved = form.elements.use_saved_cv.checked;
        $('#ap-cv-field').hidden = useSaved;
        form.elements.cv.required = !useSaved;
      };
      form.elements.use_saved_cv.addEventListener('change', toggle);
      toggle();
    }
    if (st.applied) {
      const open = $('#apply-open');
      open.textContent = '✅ Ya te postulaste · postularme de nuevo';
      open.classList.remove('btn-primary');
    }
  }

  function bindApply(l) {
    const box = $('#apply');
    const open = $('#apply-open');
    open.addEventListener('click', (e) => {
      e.preventDefault();
      box.hidden = false;
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(() => $('#ap-name').focus({ preventScroll: true }), 400);
    });
    const form = $('#apply-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button', form);
      btn.disabled = true;
      btn.textContent = 'Enviando…';
      try {
        const fd = new FormData(form);
        if (fd.get('use_saved_cv') && !$('#ap-saved').hidden) fd.delete('cv');
        else fd.delete('use_saved_cv');
        await api(`/api/listings/${l.id}/apply`, { method: 'POST', body: fd });
        box.innerHTML = `<div class="empty"><div class="big">✅</div><h2>¡Postulación enviada!</h2>
          <p>Tu CV le llegó a ${esc(l.company || 'quien publicó el aviso')}. Te mandamos una copia por email. ¡Mucha suerte!</p>
          <p style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><a class="btn" href="#/s/${esc(l.category)}">Ver más empleos</a><a class="btn" href="/postulante/#/postulaciones">📨 Mis postulaciones</a></p></div>`;
        open.textContent = '✅ Ya te postulaste';
        open.classList.remove('btn-primary');
        toast('¡Postulación enviada!');
      } catch (err) {
        fieldError(form, err.fields);
        toast(err.message);
        btn.disabled = false;
        btn.textContent = 'Enviar postulación';
      }
    });
  }

  function galleryHtml(images, title) {
    if (!images.length) return '';
    if (images.length === 1) return `<img class="detail-img" src="${esc(images[0])}" alt="${esc(title)}">`;
    return `<div class="gallery">
      <div class="gallery-track" tabindex="0" aria-label="Fotos del aviso">${images.map((u, i) => `<img src="${esc(u)}" alt="${esc(title)} — foto ${i + 1} de ${images.length}" loading="${i ? 'lazy' : 'eager'}">`).join('')}</div>
      <div class="gallery-thumbs">${images.map((u, i) => `<button type="button" data-i="${i}" aria-label="Ver foto ${i + 1}" aria-current="${i === 0}"><img src="${esc(u)}" alt=""></button>`).join('')}</div>
    </div>`;
  }

  function bindGallery(root) {
    const track = $('.gallery-track', root);
    if (!track) return;
    const thumbs = $$('.gallery-thumbs button', root);
    thumbs.forEach((b) => b.addEventListener('click', () => track.scrollTo({ left: track.clientWidth * Number(b.dataset.i), behavior: 'smooth' })));
    track.addEventListener('scroll', () => {
      const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      thumbs.forEach((b, j) => b.setAttribute('aria-current', String(i === j)));
    }, { passive: true });
  }

  function shareLinks(url, l) {
    const u = encodeURIComponent(url);
    const text = encodeURIComponent(`${l.title} — Maldonado Oportunidades`);
    const links = [
      ['💬 WhatsApp', `https://wa.me/?text=${text}%20${u}`, 'Compartir por WhatsApp'],
      ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`, 'Compartir en Facebook'],
      ['X', `https://twitter.com/intent/tweet?url=${u}&text=${text}`, 'Compartir en X'],
      ['Telegram', `https://t.me/share/url?url=${u}&text=${text}`, 'Compartir por Telegram'],
    ];
    if (l.category.startsWith('empleo')) links.push(['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${u}`, 'Compartir en LinkedIn']);
    return links;
  }

  function fieldError(form, fields) {
    $$('.field', form).forEach((f) => {
      f.classList.remove('invalid');
      const e = $('.error', f);
      if (e) e.remove();
    });
    let first = null;
    for (const [name, msg] of Object.entries(fields || {})) {
      const input = form.elements[name] || (name === 'contact' ? form.elements.contact_phone : null) || (name === 'image' ? form.querySelector('.pm-add') : null) || (name === 'map' ? form.querySelector('.mo-map') : null);
      const field = input && (input.closest ? input.closest('.field') : input[0] && input[0].closest('.field'));
      if (!field) continue;
      field.classList.add('invalid');
      field.insertAdjacentHTML('beforeend', `<span class="error">${esc(msg)}</span>`);
      first = first || field;
    }
    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function accountOptionsHtml(selectedCat) {
    const types = META.accountTypes.slice().sort((a, b) => b.categories.includes(selectedCat) - a.categories.includes(selectedCat));
    return `<div class="account-options">${types
      .map(
        (t) => `<a class="type-option" href="/cuenta/#/registro?tipo=${t.id}">
          <span class="big">${t.icon}</span><span><strong>${esc(t.label)}</strong><small>${esc(t.pitch)}</small></span><span aria-hidden="true">→</span></a>`,
      )
      .join('')}</div>
      <p style="text-align:center">¿Ya tenés cuenta? <a href="/cuenta/#/ingresar"><strong>Ingresá a tu panel</strong></a></p>`;
  }

  function publishView(params) {
    setTitle('Publicar un aviso');
    renderTabs('publish');
    if (CANDIDATE) {
      view.innerHTML = `<div class="empty panel" style="margin:20px 0"><div class="big">💼</div><h2>Tu perfil es de postulante</h2>
        <p>Con tu perfil podés ver ofertas y postularte, pero no publicar avisos.</p>
        <p style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><a class="btn btn-primary" href="#/s/empleo-maldonado">Ver empleos</a><a class="btn" href="/postulante/">Mi perfil</a></p></div>`;
      return;
    }
    const selected = cat(params.cat) ? params.cat : 'empleo-maldonado';
    if (!META.freePosting) {
      view.innerHTML = `<div class="form-page">
        <h1>＋ Publicar en ${esc(META.siteName)}</h1>
        <div class="steps-note">Creá tu cuenta gratis y gestioná tus avisos desde tu panel: editalos, pausalos, renovalos y mirá cuántas visitas tienen. Pagás por transferencia bancaria solo cuando publicás.</div>
        ${accountOptionsHtml(selected)}</div>`;
      return;
    }
    view.innerHTML = `
      <div class="form-page">
        <h1>＋ Publicar un aviso</h1>
        <details class="panel" style="margin-bottom:16px"><summary><strong>¿Sos empresa, ofrecés servicios o alquilás seguido?</strong> Creá una cuenta con tu propio panel.</summary>${accountOptionsHtml(selected)}</details>
        <div class="steps-note">Completá el formulario. Tu publicación será revisada antes de aparecer en el sitio. Publicar es gratis.</div>
        <form id="publish-form" class="panel" novalidate>
          <div class="field"><label>Sección *</label>
            <div class="cat-picker" role="radiogroup">
              ${META.categories.filter((c) => !c.adminOnly).map((c) => `<label class="cat-option"><input type="radio" name="category" value="${c.id}" ${c.id === selected ? 'checked' : ''}><span>${c.icon} ${esc(c.label)}</span></label>`).join('')}
            </div>
          </div>
          <div class="field"><label for="p-title">Título *</label><input id="p-title" name="title" maxlength="140" required placeholder="Ej: Se busca cocinero/a para temporada"></div>
          <div class="row-2">
            <div class="field"><label for="p-subtype">Tipo</label><select id="p-subtype" name="subtype"></select></div>
            <div class="field"><label for="p-location">Ubicación</label><select id="p-location" name="location"></select></div>
          </div>
          <div class="field" id="company-field"><label for="p-company">Empresa / organizador <small>(opcional)</small></label><input id="p-company" name="company" maxlength="120"></div>
          <div class="field"><label for="p-description">Descripción *</label><textarea id="p-description" name="description" maxlength="6000" required placeholder="Contá todos los detalles: requisitos, horarios, características, etc."></textarea><small><span id="desc-count">0</span>/6000</small></div>
          <div class="row-2" id="price-row">
            <div class="field"><label for="p-price" id="price-label">Precio</label><input id="p-price" name="price" inputmode="decimal" placeholder="Opcional"></div>
            <div class="field"><label for="p-currency">Moneda</label><select id="p-currency" name="currency"><option value="UYU">Pesos uruguayos ($)</option><option value="USD">Dólares (US$)</option></select></div>
          </div>
          <div class="field" id="event-field" hidden><label for="p-event">Fecha del evento *</label><input id="p-event" type="date" name="event_date"></div>
          <div class="field"><label>Fotos <small>(opcional)</small></label><div id="p-photos"></div></div>
          <div class="field" id="map-field" hidden><label>Ubicación en el mapa <small>(opcional)</small></label><div id="p-map"></div>
            <input type="hidden" name="lat"><input type="hidden" name="lng"></div>
          <h2 style="margin-top:8px">Datos de contacto</h2>
          <div class="field"><label for="p-cname">Nombre</label><input id="p-cname" name="contact_name" maxlength="120" autocomplete="name"></div>
          <div class="row-2">
            <div class="field"><label for="p-phone">Teléfono / WhatsApp</label><input id="p-phone" name="contact_phone" type="tel" maxlength="40" autocomplete="tel" placeholder="09X XXX XXX"></div>
            <div class="field"><label for="p-email">Email</label><input id="p-email" name="contact_email" type="email" maxlength="160" autocomplete="email"></div>
          </div>
          <div class="field"><label for="p-web">Sitio web <small>(opcional)</small></label><input id="p-web" name="website" maxlength="300" placeholder="https://"></div>
          <input class="hp" name="hp_field" tabindex="-1" autocomplete="off" aria-hidden="true">
          <div class="field"><label class="check"><input type="checkbox" name="accept_terms" value="on"> Acepto las <a href="#/terminos" target="_blank">condiciones de uso</a> y confirmo que la información es real.</label></div>
          <button class="btn btn-primary" type="submit" style="width:100%">Enviar publicación</button>
        </form>
      </div>`;

    const form = $('#publish-form');
    function syncCategory() {
      const c = cat(form.elements.category.value);
      $('#p-subtype').innerHTML = `<option value="">—</option>${(c.subtypes || []).map((s) => `<option>${esc(s)}</option>`).join('')}`;
      $('#p-location').innerHTML = `<option value="">—</option>${c.locations.map((s) => `<option>${esc(s)}</option>`).join('')}`;
      $('#price-row').hidden = !c.hasPrice;
      $('#price-label').textContent = c.priceLabel || 'Precio';
      $('#event-field').hidden = !c.hasEventDate;
      $('#company-field').hidden = c.id === 'noticias';
      $('#map-field').hidden = !c.hasMap;
      if (c.hasMap && !mapReady) {
        mapReady = true;
        MO.mapPicker($('#p-map'), { bounds: META.uyBounds, latInput: form.elements.lat, lngInput: form.elements.lng });
      }
    }
    let mapReady = false;
    const photos = MO.photoManager($('#p-photos'), { max: META.maxImages, onMessage: toast });
    $$('input[name="category"]', form).forEach((r) => r.addEventListener('change', syncCategory));
    syncCategory();
    $('#p-description').addEventListener('input', (e) => ($('#desc-count').textContent = e.target.value.length));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type="submit"]', form);
      btn.disabled = true;
      btn.textContent = 'Enviando…';
      try {
        const fd = new FormData(form);
        photos.apply(fd);
        if ($('#map-field').hidden) {
          fd.delete('lat');
          fd.delete('lng');
        }
        const res = await api('/api/listings', { method: 'POST', body: fd });
        view.innerHTML = `<div class="form-page"><div class="empty"><div class="big">✅</div>
          <h1>¡Gracias por publicar!</h1>
          <p>${res.status === 'approved' ? 'Tu aviso ya está publicado.' : 'Tu aviso quedó pendiente de revisión y aparecerá en el sitio una vez aprobado.'}</p>
          <p style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
            ${res.status === 'approved' ? `<a class="btn btn-primary" href="#/aviso/${res.id}">Ver aviso</a>` : ''}
            <a class="btn" href="#/publicar">Publicar otro</a><a class="btn" href="#/">Ir al inicio</a></p></div></div>`;
        window.scrollTo(0, 0);
      } catch (err) {
        toast(err.message);
        fieldError(form, err.fields);
        btn.disabled = false;
        btn.textContent = 'Enviar publicación';
      }
    });
  }

  async function alertsView(params) {
    setTitle('Alertas por email');
    renderTabs('alerts');
    let sub = null;
    if (params.token) {
      try {
        sub = await api(`/api/subscriptions/${encodeURIComponent(params.token)}`);
      } catch {
        toast('No encontramos esa alerta');
      }
    }
    const selectedCats = sub ? sub.categories : params.cat ? [params.cat] : [];
    const allLocations = [...new Set([...META.localities, ...META.departments])];
    view.innerHTML = `
      <div class="form-page">
        <h1>🔔 ${sub ? 'Tus alertas' : 'Configurar alertas'}</h1>
        <div class="steps-note">${sub ? `Alertas de <strong>${esc(sub.email)}</strong>. ${sub.active ? '' : '<strong>Actualmente pausadas.</strong>'}` : 'Recibí por email los nuevos avisos que te interesan: elegí secciones, palabras clave, zona y frecuencia.'}</div>
        <form id="alert-form" class="panel" novalidate>
          ${sub ? '' : '<div class="field"><label for="a-email">Tu email *</label><input id="a-email" name="email" type="email" required autocomplete="email"></div>'}
          <div class="field"><label>Secciones <small>(si no marcás ninguna, recibís de todas)</small></label>
            <div class="cat-picker">${META.categories.map((c) => `<label class="cat-option"><input type="checkbox" name="categories" value="${c.id}" ${selectedCats.includes(c.id) ? 'checked' : ''}><span>${c.icon} ${esc(c.label)}</span></label>`).join('')}</div>
          </div>
          <div class="field"><label for="a-kw">Palabras clave <small>(separadas por coma, opcional)</small></label><input id="a-kw" name="keywords" value="${esc(sub ? sub.keywords : '')}" placeholder="Ej: cocina, recepción, 2 dormitorios"></div>
          <div class="field"><label for="a-loc">Zona</label><select id="a-loc" name="location"><option value="">Todas</option>${allLocations.map((l) => `<option ${sub && sub.location === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
          <div class="field"><label>Frecuencia</label>
            ${[['instant', 'Al instante (un email por aviso)'], ['daily', 'Resumen diario'], ['weekly', 'Resumen semanal']]
              .map(([v, l]) => `<label class="check"><input type="radio" name="frequency" value="${v}" ${(sub ? sub.frequency : 'daily') === v ? 'checked' : ''}> ${l}</label>`)
              .join('')}
          </div>
          ${sub ? `<label class="check" style="margin-bottom:14px"><input type="checkbox" name="active" ${sub.active ? 'checked' : ''}> Alertas activas</label>` : ''}
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-primary" type="submit" style="flex:1">${sub ? 'Guardar cambios' : 'Activar alertas'}</button>
            ${sub ? '<button class="btn btn-danger" type="button" id="delete-sub">Eliminar alertas</button>' : ''}
          </div>
        </form>
      </div>`;

    const form = $('#alert-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const body = {
        email: fd.get('email'),
        categories: fd.getAll('categories'),
        keywords: fd.get('keywords'),
        location: fd.get('location'),
        frequency: fd.get('frequency'),
      };
      try {
        if (sub) {
          body.active = form.elements.active.checked;
          await api(`/api/subscriptions/${encodeURIComponent(sub.token)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          toast('Alertas actualizadas');
        } else {
          const res = await api('/api/subscriptions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          view.innerHTML = `<div class="form-page"><div class="empty"><div class="big">📬</div>
            <h1>${res.existing ? 'Revisá tu correo' : '¡Alertas activadas!'}</h1>
            <p>${res.existing ? 'Ese email ya tenía alertas. Te enviamos un enlace para modificarlas.' : 'Te enviamos un email con el enlace para modificar o cancelar tus alertas cuando quieras.'}</p>
            <a class="btn btn-primary" href="#/">Volver al inicio</a></div></div>`;
        }
      } catch (err) {
        toast(err.message);
        fieldError(form, err.fields);
      }
    });
    const del = $('#delete-sub');
    if (del)
      del.addEventListener('click', async () => {
        if (!confirm('¿Eliminar tus alertas? No vas a recibir más correos.')) return;
        await api(`/api/subscriptions/${encodeURIComponent(sub.token)}`, { method: 'DELETE' });
        toast('Alertas eliminadas');
        location.hash = '#/';
      });
  }

  async function advertiserView(id, params) {
    view.innerHTML = '<div class="skeleton" style="margin:16px 0"></div>';
    let a;
    try {
      a = await api(`/api/advertisers/${Number(id)}?${new URLSearchParams(params)}`);
    } catch {
      return notFound('Este anunciante no existe.');
    }
    setTitle(a.name);
    renderTabs('advertiser');
    const d = a.listings;
    view.innerHTML = `
      <section class="panel" style="margin:16px 0">
        <h1>${esc(a.name)} ${a.verified ? '<span title="Anunciante verificado">✔️</span>' : ''}</h1>
        <div class="card-meta"><span class="badge">${esc(a.typeLabel)}</span>${a.location ? `<span>📍 ${esc(a.location)}</span>` : ''}<span>En el sitio desde ${new Date(a.since).toLocaleDateString('es-UY', { month: 'long', year: 'numeric' })}</span></div>
        ${a.about ? `<p class="detail-desc">${esc(a.about)}</p>` : ''}
        ${a.website ? `<a href="${esc(a.website)}" target="_blank" rel="noopener nofollow">🔗 ${esc(a.website.replace(/^https?:\/\//, ''))}</a>` : ''}
      </section>
      <div class="section-head"><h2>Avisos publicados (${d.total})</h2></div>
      ${d.items.length ? gridHtml(d.items) + paginationHtml(d.page, d.pages, (p) => buildHash(`/anunciante/${a.id}`, { page: p === 1 ? '' : p })) : '<div class="empty"><p>No tiene avisos vigentes.</p></div>'}`;
    activateAds(view);
  }

  function privacyView() {
    setTitle('Privacidad y cookies');
    renderTabs('privacy');
    view.innerHTML = `<article class="prose panel">
      <h1>Política de privacidad y cookies</h1>
      <p>En ${esc(META.siteName)} respetamos tu privacidad. Esta página explica qué datos recopilamos y cómo los usamos, conforme a la Ley N.º 18.331 de Protección de Datos Personales de Uruguay.</p>
      <h2>Datos que recopilamos</h2>
      <ul><li>Los datos que ingresás al publicar un aviso (nombre, teléfono, email), que se muestran públicamente junto al aviso.</li>
      <li>El email y las preferencias que indicás al configurar alertas, usados solo para enviarte esas notificaciones.</li></ul>
      <h2>Publicidad y cookies</h2>
      <p>Este sitio utiliza Google AdSense para mostrar anuncios. Google y sus socios utilizan cookies para mostrar anuncios basados en tus visitas anteriores a este y otros sitios web. Podés desactivar la publicidad personalizada en <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener">Configuración de anuncios de Google</a> o en <a href="https://www.aboutads.info" target="_blank" rel="noopener">www.aboutads.info</a>.</p>
      <p>Más información sobre cómo Google usa los datos: <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener">policies.google.com/technologies/partner-sites</a>.</p>
      <p>Si no aceptás las cookies de publicidad, los anuncios se muestran sin personalizar. <button type="button" class="btn btn-sm" id="reset-cookies">Cambiar mi elección de cookies</button></p>
      <h2>Mapas</h2>
      <p>Los mapas de ubicación usan OpenStreetMap. Al verlos, tu navegador descarga los mapas desde sus servidores.</p>
      <h2>Tus derechos</h2>
      <p>Podés solicitar el acceso, rectificación o eliminación de tus datos${META.contactEmail ? ` escribiendo a <a href="mailto:${esc(META.contactEmail)}">${esc(META.contactEmail)}</a>` : ' contactándonos'}. Las alertas se pueden cancelar en cualquier momento desde el enlace incluido en cada email.</p>
    </article>`;
    $('#reset-cookies').addEventListener('click', () => {
      try {
        localStorage.removeItem('mo_cookies');
      } catch {
        /* sin almacenamiento */
      }
      renderCookieBar();
    });
  }

  function termsView() {
    setTitle('Condiciones de uso');
    renderTabs('terms');
    view.innerHTML = `<article class="prose panel">
      <h1>Condiciones de uso</h1>
      <p>Al publicar en ${esc(META.siteName)} aceptás estas condiciones:</p>
      <ul>
        <li>La información publicada debe ser verdadera y estar relacionada con la sección elegida.</li>
        <li>No se permiten avisos engañosos, discriminatorios, ilegales, ni ofertas de empleo que soliciten pagos a los postulantes.</li>
        <li>Nos reservamos el derecho de editar, rechazar o eliminar cualquier publicación.</li>
        <li>${esc(META.siteName)} no es parte de las transacciones entre usuarios; cada anunciante es responsable de su aviso.</li>
      </ul>
      <p>Si ves un aviso sospechoso${META.contactEmail ? `, avisanos a <a href="mailto:${esc(META.contactEmail)}">${esc(META.contactEmail)}</a>` : ''} indicando su número de referencia.</p>
    </article>`;
  }

  function notFound(msg) {
    setTitle('No encontrado');
    view.innerHTML = `<div class="empty" style="margin:24px 0"><div class="big">🧭</div><p>${esc(msg || 'Página no encontrada.')}</p><a class="btn btn-primary" href="#/">Ir al inicio</a></div>`;
  }

  // ---------- Router ----------
  async function route() {
    const { parts, params } = parseHash();
    const [a, b] = parts;
    if (!a || a === '') await homeView();
    else if (a === 's' && b) await listView(b, params);
    else if (a === 'buscar') await listView(null, params);
    else if (a === 'aviso' && b) await detailView(b);
    else if (a === 'publicar') publishView(params);
    else if (a === 'anunciante' && b) await advertiserView(b, params);
    else if (a === 'alertas') await alertsView(params);
    else if (a === 'privacidad') privacyView();
    else if (a === 'terminos') termsView();
    else notFound();
  }

  let lastPath = null;
  window.addEventListener('hashchange', () => {
    const path = location.hash.split('?')[0];
    route().then(() => {
      if (path !== lastPath) window.scrollTo(0, 0);
      lastPath = path;
    });
  });

  async function init() {
    try {
      [META, COUNTS] = await Promise.all([api('/api/meta'), api('/api/counts').catch(() => ({}))]);
    } catch {
      view.innerHTML = '<div class="empty" style="margin:24px 0"><p>No se pudo conectar con el servidor. Recargá la página.</p></div>';
      return;
    }
    try {
      CANDIDATE = (await api('/api/candidato/me')).candidate;
    } catch {
      CANDIDATE = null;
    }
    if (CANDIDATE) {
      $('#hdr-publish').hidden = true;
      const acc = $('#hdr-account');
      acc.href = '/postulante/';
      acc.title = 'Mi perfil de postulante';
      acc.innerHTML = '💼 <span class="hide-sm">Mi perfil</span>';
    }
    renderCookieBar();
    renderTopAd();
    lastPath = location.hash.split('?')[0];
    route();
  }

  init();
})();
