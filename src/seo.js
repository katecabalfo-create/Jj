'use strict';

// Páginas que arma el servidor para que Google, Bing y los asistentes de IA puedan leer el sitio:
// una por cada aviso (/aviso/:id) y una por cada sección (/empleo-maldonado, /alquileres, …).
// La aplicación del sitio funciona con rutas "#/…", que los buscadores no indexan por separado.

const { CATEGORIES, getCategory } = require('./categories');
const { PUBLIC_WHERE, getPublicListing, publicColumns } = require('./listings');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** JSON dentro de <script type="application/ld+json"> sin posibilidad de cerrar la etiqueta. */
function jsonLd(obj) {
  return `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
}

function clip(text, max) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

function money(price, currency) {
  if (price === null || price === undefined || price === '') return '';
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${currency === 'USD' ? 'US$' : '$'} ${n.toLocaleString('es-UY')}`;
}

function absolute(base, url) {
  if (!url) return '';
  return url.startsWith('/') ? base + url : url;
}

const EMPLOYMENT_TYPE = {
  'Tiempo completo': 'FULL_TIME',
  'Medio horario': 'PART_TIME',
  'Zafral / temporada': 'TEMPORARY',
  'Por horas': 'PART_TIME',
  Pasantía: 'INTERN',
};

function sectionLinks() {
  return CATEGORIES.map((c) => `<a href="/${c.id}">${c.icon} ${esc(c.label)}</a>`).join('\n          ');
}

function page({ s, base, title, description, canonical, image, body, ld = [] }) {
  const img = image || `${base}/img/og-image.png`;
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${esc(canonical)}" />
    <meta name="theme-color" content="#ffffff" />
    <meta name="color-scheme" content="light only" />
    <meta property="og:site_name" content="${esc(s.site_name)}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${esc(canonical)}" />
    <meta property="og:image" content="${esc(img)}" />
    <meta property="og:locale" content="es_UY" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" href="/img/icon.svg" type="image/svg+xml" />
    <link rel="icon" href="/img/favicon-32.png" type="image/png" sizes="32x32" />
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png" />
    <link rel="stylesheet" href="/css/styles.css" />
    ${ld.map(jsonLd).join('\n    ')}
  </head>
  <body>
    <header class="site-header">
      <div class="wrap header-row">
        <a class="brand" href="/" aria-label="Inicio">
          <img src="/img/icon.svg" alt="Logo de ${esc(s.site_name)}" width="36" height="36" />
          <span class="brand-text"><strong>Maldonado</strong> Oportunidades</span>
        </a>
        <nav class="header-actions" aria-label="Acciones">
          <a class="btn btn-primary" href="/#/publicar">＋ <span>Publicar</span></a>
        </nav>
      </div>
    </header>
    <main class="wrap seo-page" style="padding-top:18px;padding-bottom:32px">
${body}
    </main>
    <footer class="site-footer">
      <div class="wrap footer-row">
        <div>
          <strong>${esc(s.site_name)}</strong>
          <p class="muted">${esc(s.site_tagline)}</p>
        </div>
        <nav aria-label="Secciones">
          ${sectionLinks()}
        </nav>
      </div>
    </footer>
  </body>
</html>`;
}

function listingCard(l) {
  const cat = getCategory(l.category);
  const price = cat && cat.hasPrice ? money(l.price, l.currency) : '';
  const meta = [l.subtype, l.location, price].filter(Boolean).map(esc).join(' · ');
  return `<li class="panel" style="margin-bottom:10px;list-style:none">
        <h3 style="margin:0 0 4px;font-size:1.05rem"><a href="/aviso/${l.id}">${esc(l.title)}</a></h3>
        ${meta ? `<div class="muted" style="font-size:.9rem">${meta}</div>` : ''}
        <p style="margin:6px 0 0">${esc(clip(l.description, 180))}</p>
      </li>`;
}

function listingLd(l, cat, base, s, expiresAt) {
  const url = `${base}/aviso/${l.id}`;
  const images = (() => {
    try {
      return JSON.parse(l.images || '[]');
    } catch {
      return [];
    }
  })();
  const image = absolute(base, l.image || images[0] || '');
  const place = {
    '@type': 'Place',
    name: l.location || (cat.region === 'maldonado' ? 'Maldonado' : 'Uruguay'),
    address: { '@type': 'PostalAddress', addressLocality: l.location || undefined, addressRegion: cat.region === 'maldonado' ? 'Maldonado' : undefined, addressCountry: 'UY' },
  };
  if (cat.id.startsWith('empleo')) {
    const ld = {
      '@context': 'https://schema.org',
      '@type': 'JobPosting',
      title: l.title,
      description: l.description,
      datePosted: (l.published_at || l.created_at || '').slice(0, 10),
      hiringOrganization: { '@type': 'Organization', name: l.company || l.contact_name || s.site_name },
      jobLocation: { '@type': 'Place', address: place.address },
      url,
    };
    if (expiresAt) ld.validThrough = expiresAt.length === 10 ? `${expiresAt}T23:59:59Z` : expiresAt;
    if (EMPLOYMENT_TYPE[l.subtype]) ld.employmentType = EMPLOYMENT_TYPE[l.subtype];
    if (Number(l.price) > 0) {
      ld.baseSalary = { '@type': 'MonetaryAmount', currency: l.currency === 'USD' ? 'USD' : 'UYU', value: { '@type': 'QuantitativeValue', value: Number(l.price), unitText: 'MONTH' } };
    }
    return ld;
  }
  if (cat.id === 'eventos' && l.event_date) {
    return {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: l.title,
      description: l.description,
      startDate: l.event_date,
      location: place,
      image: image || undefined,
      url,
    };
  }
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: l.title,
    description: clip(l.description, 300),
    url,
    image: image || undefined,
  };
}

function breadcrumbs(base, items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url })),
  };
}

function registerSeoRoutes(app, db, { settings, baseUrl }) {
  // Página de cada aviso, con el contenido completo (ya no redirige al instante: así Google la indexa).
  app.get('/aviso/:id', (req, res) => {
    const id = Number(req.params.id);
    const l = Number.isInteger(id) ? getPublicListing(db, id) : null;
    if (!l) return res.redirect(301, '/');
    const s = settings();
    const base = baseUrl(req);
    const cat = getCategory(l.category);
    const exp = db.prepare('SELECT expires_at FROM listings WHERE id = ?').get(id);
    const price = cat.hasPrice ? money(l.price, l.currency) : '';
    const image = absolute(base, l.image || '');
    const facts = [
      ['Sección', `<a href="/${cat.id}">${esc(cat.label)}</a>`],
      l.subtype && ['Tipo', esc(l.subtype)],
      l.location && ['Zona', esc(l.location)],
      price && [cat.priceLabel || 'Precio', esc(price)],
      l.event_date && ['Fecha', esc(l.event_date)],
      l.company && ['Empresa', esc(l.company)],
      ['Publicado', esc((l.published_at || l.created_at || '').slice(0, 10).split('-').reverse().join('/'))],
    ].filter(Boolean);
    const inTitle = l.location && !l.title.toLowerCase().includes(l.location.toLowerCase());
    const title = `${l.title}${inTitle ? ` en ${l.location}` : ''} | ${s.site_name}`;
    const body = `      <nav class="muted" style="font-size:.9rem;margin-bottom:10px"><a href="/">Inicio</a> › <a href="/${cat.id}">${esc(cat.label)}</a></nav>
      <article class="panel">
        ${image ? `<img src="${esc(image)}" alt="${esc(l.title)}" style="width:100%;max-height:420px;object-fit:cover;border-radius:12px;margin-bottom:14px" />` : ''}
        <h1>${esc(l.title)}</h1>
        <dl style="display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:10px 0 16px">
          ${facts.map(([k, v]) => `<dt class="muted">${k}</dt><dd style="margin:0">${v}</dd>`).join('\n          ')}
        </dl>
        <div style="white-space:pre-wrap">${esc(l.description)}</div>
        <p style="margin-top:20px"><a class="btn btn-primary" href="/#/aviso/${l.id}" style="width:100%;justify-content:center">${cat.id.startsWith('empleo') && !cat.adminOnly ? '📄 Postularme / ver contacto' : 'Ver contacto y más detalles'}</a></p>
      </article>
      <p style="margin-top:16px"><a href="/${cat.id}">← Más avisos de ${esc(cat.label)}</a></p>`;
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.type('html').send(
      page({
        s,
        base,
        title,
        description: clip(l.description, 160),
        canonical: `${base}/aviso/${l.id}`,
        image,
        body,
        ld: [listingLd(l, cat, base, s, exp && exp.expires_at), breadcrumbs(base, [['Inicio', `${base}/`], [cat.label, `${base}/${cat.id}`], [l.title, `${base}/aviso/${l.id}`]])],
      }),
    );
  });

  // Página de cada sección: lista de avisos vigentes con enlaces a cada uno.
  for (const cat of CATEGORIES) {
    app.get(`/${cat.id}`, (req, res) => {
      const s = settings();
      const base = baseUrl(req);
      const rows = db
        .prepare(`SELECT ${publicColumns('l')} FROM listings l WHERE l.category = ? AND ${PUBLIC_WHERE} ORDER BY l.featured DESC, l.published_at DESC, l.id DESC LIMIT 100`)
        .all(cat.id);
      const where = cat.region === 'maldonado' ? 'Maldonado, Punta del Este, San Carlos, Piriápolis y alrededores' : 'todo Uruguay';
      const intro = {
        'empleo-maldonado': `Ofertas de trabajo en ${where}: empleos de tiempo completo, medio horario, zafrales y de temporada.`,
        'empleo-pais': 'Ofertas de trabajo en Montevideo, Canelones, Rocha y el resto de Uruguay.',
        'empleo-publico': 'Llamados y concursos para trabajar en el Estado: intendencias, ministerios, entes públicos y pasantías en Maldonado y todo Uruguay.',
        alquileres: `Alquileres anuales y de temporada, habitaciones y locales en ${where}.`,
        'avisos-maldonado': `Servicios, ventas, vehículos y oportunidades en ${where}.`,
        'avisos-pais': 'Servicios, ventas, vehículos y oportunidades en todo Uruguay.',
        noticias: 'Noticias locales de Maldonado: turismo, economía, deportes y cultura.',
        eventos: `Agenda de eventos en ${where}: música, gastronomía, ferias, deportes y cultura.`,
      }[cat.id];
      const body = `      <nav class="muted" style="font-size:.9rem;margin-bottom:10px"><a href="/">Inicio</a> › ${esc(cat.label)}</nav>
      <h1>${cat.icon} ${esc(cat.label)}</h1>
      <p class="muted">${esc(intro)} ${rows.length ? `Hay ${rows.length} ${rows.length === 1 ? 'publicación vigente' : 'publicaciones vigentes'}.` : ''}</p>
      <p><a class="btn btn-primary" href="/#/s/${cat.id}">Buscar y filtrar en ${esc(cat.label)}</a></p>
      ${rows.length ? `<ul style="padding:0;margin:16px 0">\n      ${rows.map(listingCard).join('\n      ')}\n      </ul>` : '<p class="muted">Todavía no hay publicaciones en esta sección. <a href="/#/publicar">¡Publicá la primera!</a></p>'}`;
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.type('html').send(
        page({
          s,
          base,
          title: `${cat.label} — ${cat.region === 'maldonado' && !cat.label.includes('Maldonado') ? 'Maldonado | ' : ''}${s.site_name}`,
          description: intro,
          canonical: `${base}/${cat.id}`,
          body,
          ld: [
            breadcrumbs(base, [['Inicio', `${base}/`], [cat.label, `${base}/${cat.id}`]]),
            {
              '@context': 'https://schema.org',
              '@type': 'ItemList',
              name: cat.label,
              itemListElement: rows.slice(0, 50).map((l, i) => ({ '@type': 'ListItem', position: i + 1, url: `${base}/aviso/${l.id}`, name: l.title })),
            },
          ],
        }),
      );
    });
  }
}

/** Datos estructurados de la portada: quién es el sitio y cómo buscar en él. */
function homeLd(s, base) {
  return [
    jsonLd({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: s.site_name,
      url: `${base}/`,
      description: s.site_tagline,
      inLanguage: 'es-UY',
      potentialAction: { '@type': 'SearchAction', target: `${base}/#/buscar?q={search_term_string}`, 'query-input': 'required name=search_term_string' },
    }),
    jsonLd({
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: s.site_name,
      url: `${base}/`,
      logo: `${base}/img/apple-touch-icon.png`,
      areaServed: 'Maldonado, Uruguay',
      ...(s.contact_email ? { email: s.contact_email } : {}),
    }),
  ].join('\n    ');
}

module.exports = { registerSeoRoutes, homeLd, sectionLinks };
