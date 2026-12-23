/* Service worker mínimo: hace instalable la app y guarda la "carcasa" (HTML, JS, CSS, logo) para abrir rápido.
   NUNCA guarda datos: todo lo que no sea de esta misma página (Supabase, Google, CDN) va directo a la red.
   Estrategia: primero la red (así siempre ves la última versión); si no hay conexión, usa lo guardado. */
const VERSION = 'mxc-crm-v61';   // subir en cada publicación (mxc-crm-v2, v3…)
const CARCASA = ['./', 'index.html', 'app.js', 'ui.js', 'secciones.js', 'seguimiento.js', 'embajadores.js','importar.js','rendimiento.js','cotizacion-pdf.js','duplicados.js','cobros.js','finanzas.js','mercadolibre.js','rapidas.js','embudo.js','ventas-chat.js', 'estado-embudo.js','interfaz.js','interfaz.css','celular.css','chat.css','config.js','styles.css','futuro.css', 'logo.png', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(CARCASA)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('mxc-crm-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/data/')) return;
  // no-cache: revalida con el servidor (respuesta 304 si no cambió) para no servir una versión vieja guardada por el navegador
  const pedido = e.request.mode === 'navigate' ? new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }) : new Request(e.request, { cache: 'no-cache' });
  e.respondWith(fetch(pedido).then(r => { if (r.ok) { const copia = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copia)); } return r; })
    .catch(() => caches.match(e.request).then(r => r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});

/* Avisos push: llegan aunque la app esté cerrada. El servidor manda { titulo, cuerpo, url }. */
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { d = { cuerpo: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'MXC CRM', { body: d.cuerpo || 'Mensaje nuevo', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'mensaje-nuevo', renotify: true, data: { url: d.url || './#/bandeja' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const destino = new URL((e.notification.data && e.notification.data.url) || './#/bandeja', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    for (const w of ws) if (w.url.startsWith(self.registration.scope) && 'focus' in w) { w.navigate(destino).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(destino);
  }));
});
