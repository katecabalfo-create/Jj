# Maldonado Oportunidades

Sitio de clasificados para Maldonado y todo Uruguay, pensado para el celular y listo para Google AdSense.

**Secciones (pestañas, en este orden):**

1. 💼 Empleo Maldonado
2. 🧳 Empleo resto del país
3. 🏛️ Empleos públicos (llamados y concursos del Estado, en todo el país; publica solo el administrador)
4. 🏠 Alquileres
5. 📣 Avisos Maldonado
6. 📢 Avisos resto del país
7. 📰 Noticias
8. 🎉 Eventos

## Funciones

- **Panel de postulantes** (`/postulante/`): quien busca empleo crea un perfil gratis (nombre, email, celular opcional, qué busca, zona, disponibilidad; sin cédula ni datos sensibles), guarda su CV una vez, se postula con un toque, guarda ofertas y ve si la empresa abrió su CV. Puede borrar su perfil cuando quiera. El admin ve los perfiles en *Postulantes*.

- **Postularse a empleos**: en los avisos de empleo, el botón "📄 Postularme con mi CV" envía nombre, email, teléfono, mensaje y CV (PDF, Word o foto, máx. 5 MB). A la empresa le llega un email con el CV adjunto (al responder, le contesta al postulante) y los ve en *Panel → Postulantes*. El admin ve todas en *Postulantes*. Los CV se guardan fuera de la carpeta pública (`data/applications`, o `APPLICATIONS_DIR`) y se borran a los 180 días.

- **Diseño mobile-first**: pestañas deslizables, filtros en panel inferior, botón flotante "Publicar", botones de llamar/WhatsApp, modo oscuro automático e instalable como app (PWA).
- **Búsqueda y filtros**: texto libre, ubicación (localidades de Maldonado o departamentos), tipo (tiempo completo, temporada, anual…), rango de precio/sueldo, moneda, fecha de publicación, solo con foto, solo destacados, próximos eventos.
- **Orden y paginación**: destacados primero, más recientes, más antiguos, precio ↑/↓, más vistos, fecha del evento, título.
- **Formulario de carga** (`#/publicar`): con foto (hasta 5 MB), validación, anti-spam (honeypot + límite por IP) y moderación previa.
- **Notificaciones** (`#/alertas`): el público elige secciones, palabras clave, zona y frecuencia (al instante, diario o semanal). Cada email trae enlace para modificar o darse de baja.
- **Panel de administración** (`/admin/`): resumen con estadísticas, cola de pendientes, aprobar/rechazar/destacar/eliminar (uno por uno o en lote), crear y editar avisos, fecha de vencimiento, suscriptores, historial de emails y ajustes.
- **Google AdSense**: se configura desde el panel (sin tocar código). Bloque superior, anuncios entre avisos cada N publicaciones y en el detalle; `ads.txt` automático; compatible con anuncios automáticos. Incluye páginas de privacidad/cookies y condiciones, que AdSense exige.
- **SEO**: `sitemap.xml`, `robots.txt`, enlaces compartibles `/aviso/123` con Open Graph.

## Paneles para anunciantes y cobros

Además del panel de administración hay un **panel para anunciantes** en `/cuenta/`, con tres tipos de cuenta. Cada uno ve su propio panel y solo puede publicar en sus secciones:

| Cuenta | Panel | Puede publicar en |
|---|---|---|
| 🏢 Empresas | Panel de Empresas | Empleo Maldonado, Empleo resto del país, Avisos Maldonado, Avisos resto del país, Eventos |
| 🛠️ Servicios | Panel de Servicios | Avisos Maldonado, Avisos resto del país |
| 🏠 Alquileres (propietarios e inmobiliarias) | Panel de Alquileres | Alquileres |

Desde su panel cada anunciante puede:

- Registrarse, ingresar y recuperar la contraseña por email.
- Cargar avisos con foto (paso 1) y elegir plan y medio de pago (paso 2). El aviso se publica apenas se confirma el pago.
- Ver sus avisos con su estado (falta pagar, en revisión, publicado, pausado, vencido, rechazado), visitas y fecha de vencimiento.
- Editar, pausar/reactivar, renovar (los días se suman al vencimiento actual) y eliminar.
- Ver el historial de pagos y editar su perfil, que se muestra en su página pública (`/#/anunciante/ID`) con todos sus avisos.

**Medios de pago:**

- **Mercado Pago (Checkout Bricks, pago único)**: el anunciante paga dentro del panel con el *Payment Brick* (tarjeta de crédito, débito, o cupón de Abitab/Redpagos). El servidor crea el pago con el monto guardado en el sitio, nunca con el que manda el navegador, y el aviso **se publica solo** cuando Mercado Pago lo acredita. Los cupones se confirman por la notificación (webhook) o con el botón «Ya lo pagué». Solo se publica si Mercado Pago informa el pago **aprobado** con el **mismo monto y la misma moneda** (la moneda tiene que venir informada). En **Admin → Pagos** el botón **Confirmar** es solo para transferencias: los pagos de Mercado Pago no se pueden aprobar a mano. Si la tarjeta se rechaza, el anunciante puede reintentar con otra. Para activarlo definí en el servidor:

  | Variable | Qué es |
  |---|---|
  | `MP_ACCESS_TOKEN` | Access Token de producción de tu aplicación en Mercado Pago Developers (*Tus integraciones → Credenciales*). Nunca se envía al navegador. |
  | `MP_PUBLIC_KEY` | Public Key de la misma aplicación (la usa el Brick en el navegador). |
  | `MP_WEBHOOK_SECRET` | **Obligatoria para el webhook**: la clave secreta de *Webhooks*. Se verifica la firma `x-signature` de cada notificación; sin esta variable el webhook responde 503 y no procesa nada. |
  | `MP_WEBHOOK_TOLERANCE_SECONDS` | Opcional: antigüedad máxima de la firma (`ts`), 300 segundos por defecto. Las notificaciones más viejas se rechazan. |

  En *Tus integraciones → Webhooks* configurá la URL `https://TU-DOMINIO/api/mercadopago/webhook` con el evento **Pagos**. Cada pago también manda esa URL como `notification_url`. Se puede apagar desde **Admin → Ajustes** sin borrar las variables. Para probar, usá las credenciales y tarjetas de prueba de Mercado Pago.
- **Transferencia bancaria a Itaú**: en **Admin → Ajustes** cargás tu cuenta Itaú en pesos y/o dólares, el tipo de cuenta (caja de ahorro o cuenta corriente), el titular y su RUT o CI. El anunciante ve una ficha con esos datos, el monto exacto y la referencia "Pago N", cada uno con botón **Copiar**. Transfiere desde Itaú o desde cualquier otro banco y **sube el comprobante** (imagen o PDF) desde su panel. Te llega un email, ves el comprobante en **Admin → Pagos**, tocás **Confirmar** y el aviso se publica solo. Los comprobantes se guardan fuera de la carpeta pública (`data/receipts/`) y solo los ven el anunciante y el administrador. La transferencia se ofrece únicamente para los planes cuya moneda tenga una cuenta cargada.

**En el panel de administración** se suman: **Anunciantes** (buscar, verificar con ✔️, suspender o eliminar cuentas), **Pagos** (ingresos, confirmar o rechazar transferencias) y **Planes y precios** (crear o editar planes por tipo de cuenta: precio, moneda, días y si es destacado).

Planes iniciales, iguales para empresas, servicios y alquileres (en pesos uruguayos):

| Plan | Qué incluye | Vence | Precio | Destacado (+20%) |
|---|---|---|---|---|
| Solo historias | Publicación en historias | 24 horas | $ 1.250 | $ 1.500 |
| Completa | Feed + historias + canal de difusión | 5 días | $ 1.900 | $ 2.280 |
| Impulso | 3 publicaciones por semana | 1 semana | $ 3.900 | $ 4.680 |
| Impulso | 3 publicaciones por semana | 2 semanas | $ 6.900 | $ 8.280 |
| Alcance | 5 publicaciones por semana | 1 semana | $ 5.900 | $ 7.080 |
| Alcance | 5 publicaciones por semana | 2 semanas | $ 10.500 | $ 12.600 |
| Presencia Total | Publicación diaria | 2 semanas | $ 13.900 | $ 16.680 |
| Presencia Total | Publicación diaria | 1 mes | $ 24.900 | $ 29.880 |

**Exclusividad de rubro** (opcional, al pagar): suma un **30 %** al precio del plan elegido (por ejemplo, Completa: $ 1.900 → $ 2.470) y dura lo mismo que la campaña. En **Admin → Pagos** se marca con 🔒 y te llega un email cuando se confirma, para que no publiques a la competencia de ese rubro mientras dure.

Los planes del catálogo anterior se renombran solos al actualizar (por ejemplo «Individual completa» pasa a «Completa» con 5 días), conservando el historial.

El aviso queda visible exactamente el tiempo pagado, contado desde que se confirma el pago (o desde el vencimiento actual si se renueva antes). Al terminar se da de baja solo, y el destacado también vence con su plan. Cuando un anunciante renueva un aviso, te llega un email al **Email de contacto / administración** (Admin → Configuración) y el pago aparece marcado con 🔁 Renovación en **Pagos**. Los planes se cambian en **Admin → Planes y precios**.

La publicación gratuita sin cuenta queda desactivada. Si la querés, activala en **Admin → Ajustes**.

Para probar todo el recorrido sin cobrar, arrancá con `PAYMENTS_DEMO=1`: aparece un "pago de prueba" que aprueba al instante. No lo dejes activo en producción.

## Mejoras incluidas

- **Varias fotos por aviso**: hasta 8 por aviso. El anunciante elige cuál es la portada y puede quitar fotos. En el sitio se ven en una galería que se desliza con el dedo, con miniaturas debajo.
- **Mapa en alquileres y eventos**: al cargar el aviso se toca el mapa para marcar la ubicación, que puede ser aproximada y tiene que estar dentro de Uruguay. En el aviso se muestra el mapa con enlaces a Google Maps y OpenStreetMap. Los mapas usan OpenStreetMap con Leaflet, que se sirve desde el propio sitio.
- **Confirmación de email**: al registrarse, el anunciante recibe un enlace para confirmar su email y no puede pagar ni publicar hasta hacerlo. Se exige solo si está activado en Ajustes **y** hay un servidor de correo configurado. Desde **Admin → Anunciantes** podés marcar un email como confirmado a mano.
- **Aviso de vencimiento**: el anunciante recibe un email unos días antes de que venza su aviso (3 por defecto, configurable) con el enlace para renovarlo. Se envía una sola vez por cada fecha de vencimiento.
- **Comprobantes de pago**:
  - En Ajustes cargás tu razón social, RUT y dirección.
  - Cada pago guarda los datos de facturación del cliente: nombre o razón social, RUT y dirección.
  - El anunciante descarga un **comprobante de pago** imprimible.
  - En **Admin → Pagos** podés **exportar un CSV por mes** con los pagos, para tu contador.
- **Aviso de cookies**: el visitante elige entre "Aceptar todas" y "Solo necesarias". Si no acepta, los anuncios de AdSense se muestran sin personalizar. Puede cambiar su elección desde la página de privacidad.
- **Visitas por día**: el panel del anunciante muestra un gráfico de los últimos 30 días, con el total de sus avisos y el detalle de cada uno (botón 📈). Los datos también se pueden ver como tabla.
- **Compartir en redes**: botones de WhatsApp, Facebook, X, Telegram y LinkedIn (este último solo en empleos), más uno para copiar el enlace.
- **Empleos destacados en la portada**: una sección al inicio con los últimos empleos destacados de Maldonado y del resto del país.

## CRM de anunciantes

En **Admin → 📇 CRM** tenés todos los anunciantes y las herramientas para enviarles promociones por email.

- **Contactos**: cada anunciante con su tipo de cuenta, avisos publicados, cuánto pagó, último pago y si acepta promociones. Se puede buscar y filtrar por tipo de cuenta, actividad (con avisos publicados, sin avisos, con avisos vencidos, con avisos sin pagar, que nunca pagaron o que pagaron alguna vez), etiqueta, días sin entrar y fecha de alta. La lista se exporta a CSV.
- **Ficha de cada contacto**: datos, **etiquetas** (por ejemplo "inmobiliaria" o "cliente VIP"), **notas internas**, sus avisos, pagos y las campañas que recibió (y si las abrió).
- **Campañas de email**:
  - Se arman con **plantillas** (promoción de destacados, volvé a publicar, temporada) o desde cero.
  - Se personalizan con `{nombre}`, `{empresa}`, `{panel}` y `{publicar}`, y pueden llevar un botón con enlace.
  - Tienen **vista previa**, **envío de prueba** a tu email y un contador de cuántos la van a recibir antes de enviar.
  - Se ven los entregados y las **aperturas** de cada campaña.
- **Bajas**: las promociones llegan solo a los anunciantes activos que las aceptan. Al registrarse eligen si quieren recibirlas (viene marcado) y pueden cambiarlo en su perfil. Cada email trae un enlace para darse de baja con un clic, que también aparece como botón de baja en Gmail y otros correos.

Los emails salen por el mismo servidor de correo (SMTP) que el resto del sitio, en tandas de 200 cada 5 minutos.

## Cómo ejecutarlo

Requiere **Node.js 22.13 o superior** (usa la base SQLite incluida en Node; no hace falta instalar una base de datos).

```bash
npm install
cp .env.example .env        # editá los valores
ADMIN_PASSWORD=tu-clave npm start
```

- Sitio: http://localhost:3000
- Panel de administración: http://localhost:3000/admin/ (contraseña = `ADMIN_PASSWORD`; si no la definís es `admin`)
- Panel de anunciantes: http://localhost:3000/cuenta/

La primera vez se cargan unos avisos de ejemplo para ver el sitio funcionando; borralos desde el panel o arrancá con `SEED=0`.

### Publicarlo en Railway (recomendado)

1. Creá una cuenta en https://railway.com entrando con tu usuario de GitHub.
2. **New Project → Deploy from GitHub repo** → elegí este repositorio. Railway usa el `Dockerfile` automáticamente.
3. En el servicio, entrá a **Settings → Volumes → New Volume** y montalo en `/app/data`. Ahí quedan la base de datos, las fotos y los comprobantes.
4. En **Variables** cargá:

   | Variable | Valor |
   |---|---|
   | `ADMIN_PASSWORD` | la contraseña del panel |
   | `SESSION_SECRET` | un texto largo inventado (40 letras y números al azar) |
   | `NODE_ENV` | `production` |
   | `UPLOADS_DIR` | `/app/data/uploads` |
   | `SEED` | `0` (así arranca sin avisos de ejemplo) |
   | `BASE_URL` | `https://tu-dominio` (ver el paso 5) |
   | `BREVO_API_KEY`, `SMTP_FROM` | envío de emails por la API de Brevo (recomendado en Railway) |
   | `MP_ACCESS_TOKEN`, `MP_PUBLIC_KEY`, `MP_WEBHOOK_SECRET` | pagos con Mercado Pago (Checkout Bricks) |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | o bien los datos de un servidor SMTP |

5. En **Settings → Networking**, tocá **Generate Domain** para tener una dirección `*.up.railway.app`, o **Custom Domain** para usar tu dominio. Si usás tu dominio, Railway te indica el registro CNAME que tenés que cargar donde lo compraste. Poné esa dirección en `BASE_URL`.
6. Cada vez que se une un cambio a `main`, Railway vuelve a publicar el sitio solo.



```bash
docker build -t maldonado-oportunidades .
docker run -d -p 3000:3000 -e ADMIN_PASSWORD=tu-clave -e BASE_URL=https://tudominio.com \
  -v mo-data:/app/data -v mo-uploads:/app/uploads maldonado-oportunidades
```

Sirve en cualquier hosting con Node o Docker (Railway, Render, Fly.io, un VPS…). Asegurate de que las carpetas `data/` y `uploads/` sean persistentes.

## Activar Google AdSense

1. Publicá el sitio en tu dominio (AdSense no aprueba `localhost` ni subdominios gratuitos de algunos hostings).
2. Creá la cuenta en https://adsense.google.com y agregá el sitio.
3. En el panel → **Ajustes y AdSense**: marcá "Activar anuncios" y pegá tu ID `ca-pub-XXXXXXXXXXXXXXXX`. Con eso se carga el script de verificación y se genera `/ads.txt`.
4. Cuando Google apruebe el sitio, creá bloques de anuncios **Display** y pegá sus IDs (`data-ad-slot`) en los campos de bloque superior, entre avisos y detalle. También podés activar los "Anuncios automáticos" desde AdSense.

## Configurar el envío de emails (alertas)

**Opción recomendada (Railway y otros hostings que bloquean SMTP): Brevo por API.** Creá una cuenta gratis en brevo.com, verificá el remitente (o el dominio) en *Senders, Domains & Dedicated IPs*, generá una clave en *SMTP & API → API Keys* y definí `BREVO_API_KEY` y `SMTP_FROM` (por ejemplo `Maldonado Oportunidades <contacto@tudominio.com>`). Si `BREVO_API_KEY` está definida, se usa en lugar de SMTP.

**Opción SMTP:** definí `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` y `SMTP_FROM` (sirve Gmail con contraseña de aplicación, Namecheap Private Email, Mailgun, Amazon SES, etc.). El servidor envía la cola cada 5 minutos; desde **Panel → Notificaciones** podés mandar un email de prueba o procesar la cola al momento. Sin SMTP, los emails quedan guardados en cola y visibles en el panel.

## Estructura

```
server.js            arranque, tareas periódicas de envío
src/app.js           rutas web y API (pública y de administración)
src/listings.js      búsqueda, filtros, orden, paginación y validación
src/notify.js        alertas por email y resúmenes
src/account.js       API de cuentas de anunciantes (registro, avisos propios, pagos)
src/payments.js      Transferencias y aplicación de pagos
src/crm.js           CRM: contactos, segmentos, notas, etiquetas y campañas de email
src/db.js            esquema SQLite y ajustes
src/categories.js    secciones, localidades y departamentos
public/              sitio público (HTML/CSS/JS sin frameworks)
public/admin/        panel de administración
public/cuenta/       panel de anunciantes (Empresas, Servicios, Alquileres)
test/                pruebas (npm test)
```

Para agregar o cambiar secciones, localidades o tipos, editá `src/categories.js`.
