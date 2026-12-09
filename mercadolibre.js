/* Mercado Libre (8/12): solo el estado de cada venta de ML. Se actualiza solo: la sincronización consulta a Mercado Libre
   cada 30 minutos (base: ml_actualizar_envios) y esta pantalla trae los cambios cada minuto mientras está abierta. */
const ML_EST = { pending: 'Pendiente', handling: 'Preparando el envío', ready_to_ship: 'Listo para despachar', shipped: 'En camino', delivered: 'Entregado', not_delivered: 'No entregado', cancelled: 'Cancelado' };
const ML_SUB = { ready_to_print: 'etiqueta lista para imprimir', printed: 'etiqueta impresa', in_hub: 'en el centro de distribución', out_for_delivery: 'en reparto (llega hoy)',
  waiting_for_withdrawal: 'esperando que lo retire', soon_deliver: 'llega pronto', in_packing_list: 'en preparación', picked_up: 'retirado por el correo', delayed: 'demorado',
  receiver_absent: 'no había nadie', returning_to_sender: 'volviendo al vendedor', returned: 'devuelto', stolen: 'robado', lost: 'perdido', damaged: 'dañado', claimed_me: 'el comprador reclamó', bad_address: 'dirección incorrecta' };
const ML_GRUPOS = [['despachar', 'Para despachar', 'warn'], ['camino', 'En camino', ''], ['problema', 'Con problemas', 'bad'], ['entregadas', 'Entregadas (últimos 30 días)', 'ok'], ['canceladas', 'Canceladas', '']];
let ML_TIMER = null;
const sinMEestado = (v, m) => (m.tags || []).includes('no_shipping') ? ((m.tags || []).includes('delivered') || v.estado === 'Entregado' ? 'Entregado' : 'A coordinar con el comprador') : null;

const esVentaML = v => /^o:/.test(String(v.externo_id || '')) || v.pago === 'Mercado Libre';
function grupoML(v) {
  const s = (v.ml_envio || {}).estado;
  if (v.estado === 'Cancelado') return 'canceladas';
  if (s === 'not_delivered' || ['returning_to_sender', 'returned', 'lost', 'stolen', 'damaged', 'bad_address', 'claimed_me', 'delayed'].includes((v.ml_envio || {}).subestado)) return 'problema';
  if (v.estado === 'Entregado') return 'entregadas';
  if (v.estado === 'Enviado' || s === 'shipped') return 'camino';
  return 'despachar';
}
const haceRato = iso => { if (!iso) return ''; const m = Math.round((Date.now() - Date.parse(iso)) / 6e4); return m < 1 ? 'recién' : m < 60 ? 'hace ' + m + ' min' : m < 1440 ? 'hace ' + Math.round(m / 60) + ' h' : 'hace ' + Math.round(m / 1440) + ' d'; };
const fechaML = iso => iso ? fmtF(String(fechaLocalML(iso)).slice(0, 10)) : '';
const fechaLocalML = iso => { const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleString('sv-SE', { timeZone: 'America/Montevideo' }); };

function tarjetaML(v) {
  const m = v.ml_envio || {}, g = grupoML(v);
  const estado = v.estado === 'Cancelado' ? 'Cancelada' : ML_EST[m.estado] || (sinMEestado(v, m)) || (v.estado === 'Entregado' ? 'Entregado' : v.estado === 'Enviado' ? 'En camino' : 'Esperando datos de Mercado Libre');
  const sinME = (m.tags || []).includes('no_shipping');   // sin Mercado Envíos: la entrega se acuerda con el comprador
  const sub = sinME ? 'entrega acordada con el comprador (sin Mercado Envíos)' + ((m.tags || []).includes('delivered') ? ' · ML la tiene como entregada' : v.estado === 'Entregado' ? ' · en ML todavía figura sin confirmar' : '') : ML_SUB[m.subestado] || '';
  const linea = [
    'Vendida el ' + fmtF(v.fecha),
    g === 'entregadas' && (m.entregado || v.entregado_en) ? 'entregada el ' + (m.entregado ? fechaML(m.entregado) : fmtF(v.entregado_en)) : null,
    g === 'camino' && m.despachado ? 'despachada el ' + fechaML(m.despachado) : null,
    (g === 'despachar' || g === 'camino') && m.entrega_estimada ? 'llega aprox. el ' + fechaML(m.entrega_estimada) : null,
  ].filter(Boolean).join(' · ');
  return h('div', { class: 'card ml-venta ml-' + g },
    h('div', { class: 'row' }, h('div', { class: 'sp' }, h('b', {}, v.cliente), h('small', {}, resumenItems(v.items))), h('b', {}, pesos(v.total))),
    h('div', { class: 'ml-estado' }, h('span', { class: 'chip ml-chip-' + g }, estado), sub ? h('small', {}, sub) : null),
    h('small', {}, linea),
    h('small', { class: 'ml-meta' }, ['Orden ' + String(v.externo_id || '').replace(/^o:/, ''), m.seguimiento && 'seguimiento ' + m.seguimiento, m.actualizado && 'actualizado ' + haceRato(m.actualizado)].filter(Boolean).join(' · ')),
    v.empresa_id != null ? h('a', { href: '#/empresa/' + v.empresa_id }, 'Ver comprador') : null);
}

function vMercadoLibre(app) {
  app.append(volver('#/ventas', 'Ventas'), h('h2', {}, 'Mercado Libre'),
    h('small', { class: 'directo' }, 'Estado de cada venta de Mercado Libre. Se actualiza solo: el CRM consulta a Mercado Libre cada 30 minutos y esta pantalla se refresca cada minuto. Cuando ML marca una venta como entregada o cancelada, también cambia en Ventas.'));
  const l = S.ventas.filter(esVentaML), hace30 = sumar(hoy(), -30);
  if (!l.length) return app.append(vacio('Todavía no hay ventas de Mercado Libre.', 'cart'));
  const grupos = {}; for (const v of l) (grupos[grupoML(v)] = grupos[grupoML(v)] || []).push(v);
  if (grupos.entregadas) grupos.entregadas = grupos.entregadas.filter(v => String(v.entregado_en || v.fecha) >= hace30);
  const ult = l.map(v => (v.ml_envio || {}).actualizado).filter(Boolean).sort().pop();
  app.append(h('div', { class: 'kpis' }, ...ML_GRUPOS.filter(([k]) => k !== 'canceladas').map(([k, n, tono]) => kpi((grupos[k] || []).length, n.replace(' (últimos 30 días)', ' (30 días)').toLowerCase(), (grupos[k] || []).length ? tono : ''))),
    h('small', {}, ult ? 'Última consulta a Mercado Libre: ' + haceRato(ult) + '.' : 'Todavía no se consultó el estado a Mercado Libre: aparece después de la próxima sincronización (cada 30 min).'));
  for (const [k, n] of ML_GRUPOS) {
    const g = (grupos[k] || []).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) * (k === 'despachar' ? 1 : -1));
    if (!g.length) continue;
    app.append(h('h3', {}, n + ' (' + g.length + ')'), ...g.slice(0, k === 'canceladas' ? 5 : 30).map(tarjetaML));
  }
  // se refresca sola cada minuto mientras esta pantalla esté abierta
  clearInterval(ML_TIMER);
  ML_TIMER = setInterval(() => { if (!location.hash.startsWith('#/mercadolibre')) return clearInterval(ML_TIMER); if (document.visibilityState === 'visible' && typeof refrescarVentas === 'function') refrescarVentas(true, true); }, 60000);
  if (typeof refrescarVentas === 'function') refrescarVentas(false, true);
}
VISTAS.mercadolibre = vMercadoLibre;
