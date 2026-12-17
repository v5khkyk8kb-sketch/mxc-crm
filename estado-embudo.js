'use strict';
/* Estado del embudo (16/12/2026). Joaquín: "poné esa sección de embudo en el CRM al final de la barra".
   Las 11 secciones del embudo con su semáforo, calculado en vivo con los números de la base (rpc estado_embudo, conexión 47).
   Los cortes de cada color son los de la auditoría del 15/12. Se carga DESPUÉS de secciones.js. */

function semaforo(c) { return h('span', { class: 'ee-luz ' + c, 'aria-label': c === 'ok' ? 'Bien' : c === 'warn' ? 'Para mejorar' : 'Falla' }); }

function filasEstado(d) {
  const N = n => Number(n || 0).toLocaleString('es-UY');
  const hoyF = (d.franjas || {})[String(d.actualizado).slice(0, 10)] || {};
  const ayer = Object.entries(d.franjas || {}).filter(([k]) => k !== String(d.actualizado).slice(0, 10)).map(([, v]) => v)[0] || {};
  const tarde = (hoyF['13-19'] && hoyF['13-19'].chats >= 5) ? hoyF['13-19'] : (ayer['13-19'] || hoyF['13-19'] || {});
  const man = hoyF['0-9'] || {};
  const seg = d.seg || {}, pctSeg = seg.enviados ? Math.round(seg.contestaron / seg.enviados * 100) : 0;
  const v30 = d.ventas_30d || {}, ticket = v30.n ? v30.perfumes / v30.n : 0;
  const pv = d.posventa_7d || {}, pvN = (pv.resena || 0) + (pv.recompra || 0);
  const capi = d.capi || {};
  return [
    [1, 'Atracción', 'ok', 'Anuncios andando. El costo por chat y lo que gasta cada campaña están en Meta Ads.', '#/meta'],
    [2, 'Inicio del chat', 'ok', 'Los anuncios saludan pidiendo perfume y zona.', '#/meta'],
    [3, 'Conversación real', d.conv_dia >= 25 ? 'ok' : 'warn', N(d.conv_dia) + ' conversaciones nuevas por día (últimos 7 días).', '#/bandeja'],
    [4, 'Primera respuesta', tarde.mediana == null ? 'warn' : tarde.mediana <= 15 ? 'ok' : tarde.mediana <= 45 ? 'warn' : 'bad',
      'Tarde (13 a 19): la mitad se contesta en ' + (tarde.mediana == null ? '—' : tarde.mediana + ' min') + '. Mañana (0 a 9): ' + (man.mediana == null ? '—' : man.mediana + ' min') + '. Avisos de espera hoy: ' + N(d.espera_hoy) + '.', '#/bandeja'],
    [5, 'Descubrimiento', d.rapidas >= 15 ? 'ok' : 'warn', N(d.rapidas) + ' respuestas rápidas en los chats (hola, elegir, original, interior, envío, regalo…).', '#/mas'],
    [6, 'Propuesta', d.rapidas >= 15 ? 'ok' : 'warn', 'Botones cierre, cierre13, total, dos y pago (POS primero).', '#/mas'],
    [7, 'Cierre', d.falta_pago <= 3 ? 'ok' : 'warn', N(d.falta_pago) + ' pedidos parados en "Falta pago". ' + N(d.pagado_auto_7d) + ' pagos detectados solos por comprobante (7 días).', '#/ventas'],
    [8, 'Seguimiento', !seg.enviados ? 'bad' : pctSeg >= 10 ? 'ok' : 'warn', 'Automático a las 12 y 24 h: ' + N(seg.enviados) + ' enviados en 7 días, contestó el ' + pctSeg + '%.', '#/claudio'],
    [9, 'Ticket', ticket >= 1.8 ? 'ok' : 'warn', (ticket ? ticket.toFixed(2).replace('.', ',') : '—') + ' perfumes por pedido (30 días, ' + N(v30.n) + ' ventas).', '#/ventas'],
    [10, 'Posventa', pvN ? 'ok' : 'warn', N(pv.resena || 0) + ' pedidos de reseña y ' + N(pv.recompra || 0) + ' de recompra en 7 días (15% por 30 días).', '#/ventas'],
    [11, 'Medición', capi.enviado ? (capi.error ? 'warn' : 'ok') : d.pagado_auto_7d ? 'warn' : 'bad',
      capi.enviado ? N(capi.enviado) + ' ventas mandadas a Meta' + (capi.error ? ' · ' + N(capi.error) + ' con error' : '') + '.'
        : 'El CRM ya carga los pagos solo (' + N(d.ventas_7d) + ' ventas en 7 días). Meta todavía no recibe ninguna: falta el token META_CAPI_TOKEN.', '#/ventas']];
}

async function vEstadoEmbudo(app) {
  app.append(h('h2', {}, 'Estado del embudo'), h('small', { class: 'intro' }, 'Las 11 secciones del embudo con su semáforo, en vivo. Verde: bien. Amarillo: para mejorar. Rojo: falla.'));
  const zona = h('div', {}, h('p', {}, 'Cargando…')); app.append(zona);
  try {
    const { data, error } = await db.rpc('estado_embudo');
    if (error) throw error;
    const filas = filasEstado(data), cuenta = c => filas.filter(f => f[2] === c).length;
    zona.replaceChildren(
      h('div', { class: 'row ee-resumen' }, ...[['ok', 'bien'], ['warn', 'para mejorar'], ['bad', 'fallan']].map(([c, t]) => h('div', { class: 'card ee-cuenta' }, semaforo(c), h('b', {}, cuenta(c)), h('small', {}, t)))),
      ...filas.map(([n, t, c, txt, link]) => h('a', { class: 'card item ee-fila', href: link },
        h('div', { class: 'row' }, h('small', { class: 'ee-n' }, n), semaforo(c), h('b', { class: 'sp' }, t)), h('small', {}, txt))),
      h('small', {}, 'Actualizado ' + String(data.actualizado).slice(11, 16) + '. Tocá una sección para ir a donde se trabaja.'));
  } catch (err) { zona.replaceChildren(vacio('No se pudo cargar el estado: ' + (err.message || err), 'funnel')); }
}
Object.assign(VISTAS, { estado: vEstadoEmbudo });
