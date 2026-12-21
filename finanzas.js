/* Finanzas (7/12): gastos y resultado neto, de qué canal vienen las ventas y lo que puede entrar (pipeline).
   Todo con datos reales del CRM: no se inventan probabilidades. */

/* ---- Gastos y resultado neto (tabla gastos, conexión 29) ---- */
const CAT_GASTO = ['Publicidad', 'Envíos y fletes', 'Sueldos y comisiones', 'Herramientas y apps', 'Impuestos', 'Otros'];
let GASTOS = null, GASTOS_MES = hoy().slice(0, 7);
async function cargarGastos(forzar) {
  if (GASTOS && !forzar) return GASTOS;
  const { data, error } = await db.from('gastos').select('id,fecha,categoria,monto,detalle').order('fecha', { ascending: false }).limit(1000);
  if (error) throw new Error(/does not exist|schema cache/i.test(error.message) ? 'Falta correr db/conexiones/29-gastos.sql' : error.message);
  GASTOS = (data || []).map(g => ({ ...g, monto: +g.monto }));
  return GASTOS;
}
const mesNombre = ym => ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'][+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);
const mesMover = (ym, d) => { const x = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + d, 1); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); };

function seccionGastos(app) {
  if (!db) return;
  const zona = h('div', {}, esqueleto(2));
  app.append(h('h3', {}, 'Gastos y resultado neto'), zona);
  const pintar = () => {
    if (!document.body.contains(zona)) return;
    const ym = GASTOS_MES, del = GASTOS.filter(g => String(g.fecha).startsWith(ym));
    const ventas = S.ventas.filter(v => v.estado !== 'Cancelado' && String(v.fecha || '').startsWith(ym));
    const conG = ventas.filter(v => v.ganancia != null), gan = conG.reduce((a, v) => a + (+v.ganancia || 0), 0), gasto = del.reduce((a, g) => a + g.monto, 0);
    const neto = gan - gasto, sinCosto = ventas.length - conG.length;
    const porCat = CAT_GASTO.concat([...new Set(del.map(g => g.categoria))].filter(c => !CAT_GASTO.includes(c)))
      .map(c => [c, del.filter(g => g.categoria === c).reduce((a, g) => a + g.monto, 0)]).filter(([, t]) => t);
    // formulario
    const fFecha = h('input', { type: 'date', value: ym === hoy().slice(0, 7) ? hoy() : ym + '-01', 'aria-label': 'Fecha del gasto' });
    const fCat = h('select', { 'aria-label': 'Categoría' }, CAT_GASTO.map(c => h('option', {}, c)));
    const fMonto = h('input', { type: 'number', min: 1, inputmode: 'decimal', placeholder: 'Monto $', 'aria-label': 'Monto en pesos' });
    const fDet = h('input', { placeholder: 'Detalle (ej: anuncio Instagram)', 'aria-label': 'Detalle', maxlength: 200 });
    const bAdd = h('button', { type: 'submit' }, 'Agregar gasto');
    const form = h('form', { class: 'gasto-form', onsubmit: async ev => {
      ev.preventDefault();
      const monto = Math.round(+fMonto.value * 100) / 100;
      if (!(monto > 0)) return toast('Poné el monto');
      if (!fFecha.value) return toast('Poné la fecha');
      bAdd.disabled = true;
      const { data, error } = await db.from('gastos').insert({ fecha: fFecha.value, categoria: fCat.value, monto, detalle: fDet.value.trim() || null }).select('id,fecha,categoria,monto,detalle').single();
      bAdd.disabled = false;
      if (error) return alert('No se guardó el gasto: ' + error.message);
      GASTOS.unshift({ ...data, monto: +data.monto }); GASTOS_MES = data.fecha.slice(0, 7); toast('Gasto guardado'); pintar();
    } }, fFecha, fCat, fMonto, fDet, bAdd);
    const nav = h('div', { class: 'row' },
      h('button', { class: 'sec', type: 'button', 'aria-label': 'Mes anterior', onclick: () => { GASTOS_MES = mesMover(GASTOS_MES, -1); pintar(); } }, '‹'),
      h('b', { class: 'sp', style: 'text-align:center' }, mesNombre(ym)),
      h('button', { class: 'sec', type: 'button', 'aria-label': 'Mes siguiente', disabled: ym >= hoy().slice(0, 7), onclick: () => { GASTOS_MES = mesMover(GASTOS_MES, 1); pintar(); } }, '›'));
    const bCont = h('button', { class: 'sec', type: 'button', onclick: () => exportarMesContador(ym) }, ico('download', 18), ' Planilla del mes para el contador');
    zona.replaceChildren(h('div', { class: 'card gastos-card' }, nav,
      h('div', { class: 'kpis' }, kpi(pesos(gan), 'ganancia de las ventas'), kpi(pesos(gasto), 'gastos'), kpi(pesos(neto), 'resultado neto', neto >= 0 ? 'ok' : 'bad')),
      sinCosto ? h('small', {}, sinCosto + (sinCosto === 1 ? ' venta' : ' ventas') + ' sin costo cargado no suman a la ganancia.') : null,
      porCat.length ? h('small', {}, porCat.map(([c, t]) => c + ' ' + pesos(t)).join(' · ')) : null,
      form,
      del.length ? h('div', { class: 'gastos-lista' }, del.map(g => h('div', { class: 'row gasto' },
        h('div', { class: 'sp' }, h('b', {}, pesos(g.monto) + ' · ' + g.categoria), h('small', {}, [fmtF(g.fecha), g.detalle].filter(Boolean).join(' · '))),
        h('button', { class: 'sec', type: 'button', 'aria-label': 'Borrar gasto', onclick: async ev => {
          if (!confirm('¿Borrar el gasto de ' + pesos(g.monto) + ' (' + g.categoria + ')?')) return;
          ev.currentTarget.disabled = true;
          const { error } = await db.from('gastos').delete().eq('id', g.id);
          if (error) { ev.currentTarget.disabled = false; return alert('No se borró: ' + error.message); }
          GASTOS = GASTOS.filter(x => x.id !== g.id); toast('Gasto borrado'); pintar();
        } }, 'Borrar')))) : h('small', {}, 'Sin gastos cargados en ' + mesNombre(ym) + '.'), h('div', { class: 'row' }, bCont)));
  };
  cargarGastos().then(pintar).catch(err => zona.replaceChildren(h('div', { class: 'banner bad' }, err.message)));
}

/* ---- De dónde vienen las ventas: el canal por el que el cliente escribió primero (o el origen de la ficha) ---- */
const NOM_CANAL = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook', mail: 'Mail', mercadolibre: 'Mercado Libre', telefono: 'Teléfono', web: 'Web', referido: 'Recomendación', embajador: 'Embajador' };
function canalDeVenta(v) {
  if (v.externo_id && /^ml|mercadolibre/i.test(String(v.externo_id)) || /mercado ?libre/i.test(v.pago || '')) return 'mercadolibre';
  const e = POR_ID.get(v.empresa_id); if (!e) return 'sin dato';
  let pri = null;
  for (const m of todosMsgs()) if (m.empresa_id === e.id && m.canal !== 'nota' && dirEf(m) === 'in' && (!pri || String(m.fecha) < String(pri.fecha))) pri = m;
  if (pri) return pri.canal;
  if ((e.etiquetas || []).includes('embajador')) return 'embajador';
  return (e.origen || [])[0] || 'sin dato';
}
let CANAL_PERIODO = '12';
function seccionCanalesVenta(app) {
  const mes = hoy().slice(0, 7), desde = mesMover(mes, -11) + '-01';
  const l = S.ventas.filter(v => v.estado !== 'Cancelado' && (CANAL_PERIODO === 'todo' || (CANAL_PERIODO === 'mes' ? String(v.fecha || '').startsWith(mes) : String(v.fecha || '') >= desde)));
  const sel = h('select', { 'aria-label': 'Período', onchange: ev => { CANAL_PERIODO = ev.target.value; ruta(); } },
    [['mes', 'Este mes'], ['12', 'Últimos 12 meses'], ['todo', 'Todo']].map(([k, n]) => h('option', { value: k, selected: k === CANAL_PERIODO }, n)));
  app.append(h('h3', {}, 'De dónde vienen las ventas'), h('div', { class: 'row' }, sel));
  if (!l.length) return app.append(vacio('No hay ventas en este período.', 'chart'));
  const g = {};
  for (const v of l) { const c = canalDeVenta(v), f = g[c] || (g[c] = { n: 0, t: 0, gan: 0 }); f.n++; f.t += +v.total || 0; f.gan += +v.ganancia || 0; }
  const tot = l.reduce((a, v) => a + (+v.total || 0), 0), filas = Object.entries(g).sort((a, b) => b[1].t - a[1].t);
  app.append(h('div', { class: 'card gpp' }, h('table', {}, h('thead', {}, h('tr', {}, ['Canal', 'Ventas', 'Vendido', '% del total', 'Ganancia'].map(t => h('th', {}, t)))),
    h('tbody', {}, filas.map(([c, f]) => h('tr', {}, h('td', {}, NOM_CANAL[c] || c.replace(/_/g, ' ')), h('td', {}, f.n), h('td', {}, pesos(f.t)), h('td', {}, tot ? Math.round(f.t / tot * 100) + '%' : '—'), h('td', {}, pesos(f.gan)))))),
    h('small', {}, 'Canal = por donde el cliente te escribió por primera vez (si no hay mensajes, el origen de su ficha).')));
  // 21/12: cómo nos conoció (lo que se marca al cargar la venta; si escribió desde un anuncio y no se marcó, cuenta como anuncio)
  const cn = {};
  for (const v of l) {
    const ce = ((POR_ID.get(v.empresa_id) || {}).campos) || {}, k = ce.conocio || (ce.anuncio ? 'Anuncio de Instagram' : 'Sin dato');
    const f = cn[k] || (cn[k] = { n: 0, t: 0 }); f.n++; f.t += +v.total || 0;
  }
  const filasC = Object.entries(cn).sort((a, b) => (a[0] === 'Sin dato') - (b[0] === 'Sin dato') || b[1].t - a[1].t);
  app.append(h('h3', {}, 'Cómo nos conocieron'), h('div', { class: 'card web-origen' },
    ...filasC.map(([k, f]) => h('div', { class: 'row web-origen-fila' }, h('b', { class: 'sp' }, k),
      h('span', {}, f.n + (f.n === 1 ? ' venta · ' : ' ventas · ') + pesos(f.t) + (tot ? ' · ' + Math.round(f.t / tot * 100) + '%' : '')))),
    h('small', {}, 'Se marca al cargar la venta (una vez por cliente). "Sin dato": ventas de antes del 21/12 o cargadas solas por el CRM.')));
  // las de la página (16/12): de dónde llegó cada una (Instagram, una historia, Google…), según el link por el que entró
  const web = l.filter(v => String(v.externo_id || '').startsWith('web:'));
  if (!web.length) return;
  const w = {};
  for (const v of web) { const k = vinoDe(v) || '', f = w[k] || (w[k] = { n: 0, t: 0 }); f.n++; f.t += +v.total || 0; }
  const totW = web.reduce((a, v) => a + (+v.total || 0), 0), filasW = Object.entries(w).sort((a, b) => (a[0] === '') - (b[0] === '') || b[1].t - a[1].t);
  // en renglones y no en tabla: en el celular se lee entero sin deslizar de costado
  app.append(h('h3', {}, 'Ventas de la página: de dónde llegaron'), h('div', { class: 'card web-origen' },
    ...filasW.map(([k, f]) => h('div', { class: 'row web-origen-fila' }, h('b', { class: 'sp' }, k || 'Sin dato'),
      h('span', {}, f.n + (f.n === 1 ? ' venta · ' : ' ventas · ') + pesos(f.t) + (totW ? ' · ' + Math.round(f.t / totW * 100) + '%' : '')))),
    h('small', {}, 'Sale del link por el que entraron a la página (por ejemplo, el de una historia de Instagram). "Sin dato": entraron directo o compraron antes del 16/12.')));
}

/* ---- Lo que puede entrar: pedidos y presupuestos abiertos, y la tasa REAL de cierre de las cotizaciones ---- */
const ETAPAS_ABIERTAS = ['Armando el pedido', 'Falta pago', 'Precios enviados'];
function seccionPronostico(app) {
  const abiertos = EMP.filter(e => ETAPAS_ABIERTAS.includes(e.etapa) && !e.cliente && !e.no_contactar && +e.valor_estimado > 0);
  const enJuego = abiertos.reduce((a, e) => a + +e.valor_estimado, 0);
  // tasa real: de las empresas cotizadas hace más de 30 días, cuántas compraron después
  const limite = sumar(hoy(), -30), primeraCot = new Map();
  for (const c of S.cotizaciones || []) { const f = String(c.fecha || ''); if (f && (!primeraCot.has(c.empresa_id) || f < primeraCot.get(c.empresa_id))) primeraCot.set(c.empresa_id, f); }
  const viejas = [...primeraCot].filter(([, f]) => f <= limite);
  const compraron = viejas.filter(([id, f]) => S.ventas.some(v => v.empresa_id === id && v.estado !== 'Cancelado' && String(v.fecha || '') >= f)).length;
  const tasa = viejas.length >= 5 ? compraron / viejas.length : null;
  app.append(h('h3', {}, 'Lo que puede entrar'));
  if (!abiertos.length) return app.append(vacio('No hay pedidos ni presupuestos abiertos con valor cargado.', 'chart'));
  const top = abiertos.slice().sort((a, b) => +b.valor_estimado - +a.valor_estimado).slice(0, 8);
  const dias = e => { const u = String(e.ultimo_contacto || e.primer_contacto || '').slice(0, 10); return u ? Math.round((new Date(hoy()) - new Date(u)) / 864e5) : null; };
  app.append(h('div', { class: 'card' },
    h('div', { class: 'kpis' }, kpi(pesos(enJuego), 'en juego (' + abiertos.length + (abiertos.length === 1 ? ' contacto' : ' contactos') + ')'),
      kpi(tasa == null ? '—' : Math.round(tasa * 100) + '%', 'de las cotizaciones terminan en venta'),
      kpi(tasa == null ? '—' : pesos(enJuego * tasa), 'esperable, según tu tasa real')),
    tasa == null ? h('small', {}, 'La tasa de cierre aparece cuando haya al menos 5 cotizaciones de hace más de 30 días (hoy: ' + viejas.length + ').') : h('small', {}, 'Tasa real: ' + compraron + ' de ' + viejas.length + ' cotizaciones de hace más de 30 días terminaron en venta.'),
    h('div', { class: 'pron-lista' }, top.map(e => { const d = dias(e);
      return h('a', { class: 'row pron', href: '#/empresa/' + e.id }, h('div', { class: 'sp' }, h('b', {}, e.nombre), h('small', {}, e.etapa + (d != null ? ' · último contacto hace ' + d + (d === 1 ? ' día' : ' días') : ''))),
        h('b', { class: d != null && d > 7 ? 'tarde' : '' }, pesos(+e.valor_estimado))); }))));
}

/* ---- Hoy: pedidos pagados que esperan envío (2 días o más en rojo) ---- */
function bloqueEnvios() {
  const l = S.ventas.filter(v => v.estado === 'Para enviar').sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')));
  if (!l.length) return null;
  const dias = v => Math.max(0, Math.round((Date.parse(hoy() + 'T12:00') - Date.parse(String(v.fecha).slice(0, 10) + 'T12:00')) / 864e5));
  return h('div', {}, h('h2', {}, 'Pedidos pagados para enviar (' + l.length + ')'), ...l.slice(0, 10).map(v => { const d = dias(v);
    return h('div', { class: 'card' + (d >= 2 ? ' venc' : '') }, h('div', { class: 'row' },
      h('div', { class: 'sp' }, h('b', {}, v.cliente), h('small', {}, [typeof esVentaML === 'function' && esVentaML(v) ? 'Mercado Libre' : null, resumenItems(v.items), v.ciudad, v.entrega, d ? 'vendida hace ' + d + (d === 1 ? ' día' : ' días') : 'vendida hoy'].filter(Boolean).join(' · '))),
      h('button', { class: 'sec', type: 'button', onclick: ev => { if (!confirm('¿Marcar como Enviado el pedido de ' + v.cliente + '?')) return; ev.currentTarget.disabled = true; const antes = v.estado; v.estado = 'Enviado'; guardar(); toast('Marcado como Enviado'); if (typeof avisarEstadoVenta === 'function') avisarEstadoVenta(v, antes); ruta(); } }, 'Ya lo envié')),
      v.empresa_id != null ? h('a', { href: '#/empresa/' + v.empresa_id }, 'Ver ficha') : null); }),
    l.length > 10 ? h('a', { href: '#/ventas/enviar' }, 'Ver los ' + l.length + ' en Ventas') : '');
}

/* ---- Ficha: lo que compró este cliente y "Repetir compra" ---- */
function resumenCompras(e) {
  const l = S.ventas.filter(v => v.empresa_id === e.id && v.estado !== 'Cancelado').sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
  if (!l.length) return null;
  const tot = l.reduce((a, v) => a + (+v.total || 0), 0), gan = l.filter(v => v.ganancia != null).reduce((a, v) => a + +v.ganancia, 0), ult = l[0];
  const repetir = !e.no_contactar && (ult.items || []).some(i => i.c && PROD[i.c]) ? h('button', { class: 'sec', type: 'button', onclick: () => {
    window.REPETIR = { empresa: e.id, items: ult.items.filter(i => i.c && PROD[i.c]).map(i => ({ c: i.c, q: +i.q || 1 })), entrega: ult.entrega, pago: ult.pago }; location.hash = '#/cotizar/' + e.id; } }, ico('receipt', 18), ' Repetir última compra') : null;
  return h('div', { class: 'card compras' }, h('div', { class: 'kpis' }, kpi(pesos(tot), l.length === 1 ? 'compró (1 vez)' : 'compró (' + l.length + ' veces)'), kpi(gan ? pesos(gan) : '—', 'ganancia que dejó'), kpi(fmtF(ult.fecha).slice(0, 6) + fmtF(ult.fecha).slice(8), 'última compra')),
    h('small', {}, 'Última: ' + resumenItems(ult.items) + ' · ' + pesos(ult.total) + ' · ' + ult.estado), repetir);
}

/* ---- Para el contador: un CSV del mes con ventas y gastos (y totales) ---- */
function exportarMesContador(ym) {
  const esc = x => { let t = String(x ?? ''); if (typeof x === 'string' && /^(=|@|\t|\r|[+-](?![\d\s]))/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  const num = n => n == null || n === '' ? '' : String(Math.round(+n * 100) / 100).replace('.', ',');
  const vs = S.ventas.filter(v => v.estado !== 'Cancelado' && String(v.fecha || '').startsWith(ym)).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const gs = (GASTOS || []).filter(g => String(g.fecha).startsWith(ym)).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const filas = [['VENTAS DE ' + mesNombre(ym).toUpperCase()], ['Fecha', 'Cliente', 'Productos', 'Total cobrado', 'Comisión', 'Costo', 'Ganancia', 'Forma de pago', 'Comprobante', 'Estado']];
  vs.forEach(v => filas.push([fmtF(v.fecha), v.cliente, resumenItems(v.items), num(v.total), num(v.comision), num(v.costo), num(v.ganancia), v.pago, /^archivo:/.test(v.comprobante || '') ? 'Comprobante cargado en el CRM' : (v.mp_pago_id ? 'Mercado Pago ' + v.mp_pago_id : v.comprobante), v.estado]));
  const sv = k => vs.reduce((a, v) => a + (+v[k] || 0), 0), tg = gs.reduce((a, g) => a + g.monto, 0), gan = sv('ganancia');
  filas.push(['Total', '', vs.length + ' ventas', num(sv('total')), num(sv('comision')), num(sv('costo')), num(gan)], [], ['GASTOS'], ['Fecha', 'Categoría', 'Detalle', 'Monto']);
  gs.forEach(g => filas.push([fmtF(g.fecha), g.categoria, g.detalle, num(g.monto)]));
  filas.push(['Total', '', gs.length + ' gastos', num(tg)], [], ['RESULTADO'], ['Ganancia de las ventas', num(gan)], ['Gastos', num(tg)], ['Resultado neto', num(gan - tg)]);
  if (vs.some(v => v.ganancia == null)) filas.push(['Ojo: ' + vs.filter(v => v.ganancia == null).length + ' ventas no tienen costo cargado y no suman a la ganancia.']);
  const csv = 'sep=;\n' + filas.map(f => f.map(esc).join(';')).join('\n');
  h('a', { href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })), download: 'mxc-' + ym + '-contador.csv' }).click();
}

/* Gastos como sección propia del menú (17/12, Joaquín: "quiero que haya una sección en el crm que sea para anotar gastos, una sección
   solo para eso"). Es la misma pieza de antes (anotar, ver el mes, borrar, planilla para el contador), ahora con su lugar. */
function vGastos(app) {
  app.append(volver('#/ventas', 'Ventas'), h('h2', {}, 'Gastos'),
    h('p', { class: 'intro' }, 'Anotá acá todo lo que gastás: publicidad, envíos, sueldos, apps… Abajo ves cuánto ganaste en el mes con las ventas, cuánto gastaste y lo que te queda.'));
  if (!db) return app.append(vacio('Los gastos se anotan cuando el CRM está conectado a la base.', 'receipt'));
  bloqueBruno(app);
  seccionGastos(app);
}
Object.assign(VISTAS, { gastos: vGastos });

/* Lo que se le debe a Bruno (21/12). Joaquín a Bruno: "voy a dejar una sección de pendientes de pago, así podemos ver y da avisos".
   Bruno cobra $50 por cada venta cerrada por chat (las de la web y Mercado Libre no: esVentaChat, igual que la base). Se cuenta desde el
   último pago (config 'bruno_pagado_hasta'). "Ya le pagué" solo mueve esa fecha: NO se anota como gasto, porque los $50 ya están
   restados en el costo de cada venta (si se anotara, el resultado neto los descontaría dos veces). Los lunes, Hoy avisa si hay algo. */
let BRUNO_HASTA;   // undefined = sin leer · null = nunca se le pagó desde el CRM
async function leerBrunoHasta() {
  if (BRUNO_HASTA !== undefined || !db) return BRUNO_HASTA || null;
  const { data } = await db.from('config').select('valor').eq('clave', 'bruno_pagado_hasta').maybeSingle();
  BRUNO_HASTA = data && data.valor ? String(data.valor) : null; return BRUNO_HASTA;
}
const ventasBruno = hasta => (S.ventas || []).filter(v => v.estado !== 'Cancelado' && esVentaChat(v) && String(v.fecha || '') <= hoy() && (!hasta || String(v.fecha || '') > hasta))
  .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
function bloqueBruno(app) {
  if (!db) return;
  const caja = h('div', { class: 'card bruno-caja' }, esqueleto(1));
  app.append(h('h3', {}, 'Lo que se le debe a Bruno'), caja);
  const pintar = hasta => {
    const l = ventasBruno(hasta), total = l.length * COSTO_BRUNO;
    const detalle = h('details', {}, h('summary', {}, 'Ver las ' + l.length + ' ventas'), ...l.map(v => h('small', { class: 'bruno-fila' }, fmtF(v.fecha).slice(0, 5) + ' · ' + v.cliente + ' · ' + pesos(v.total))));
    caja.replaceChildren(
      h('div', { class: 'row' }, h('div', { class: 'sp' }, h('b', {}, l.length ? pesos(total) : 'Al día ✓'),
        h('small', {}, l.length ? l.length + (l.length === 1 ? ' venta' : ' ventas') + ' por chat × ' + pesos(COSTO_BRUNO) + (hasta ? ' desde el ' + fmtF(sumar(hasta, 1)).slice(0, 5) : '') : (hasta ? 'Pagado hasta el ' + fmtF(hasta).slice(0, 5) : 'No hay ventas por chat'))),
        l.length ? h('button', { type: 'button', class: 'ok', onclick: async ev => {
          if (!confirm('¿Ya le pagaste a Bruno ' + pesos(total) + ' (' + l.length + ' ventas hasta hoy)?')) return;
          ev.currentTarget.disabled = true;
          const { error } = await db.from('config').upsert({ clave: 'bruno_pagado_hasta', valor: hoy() });
          if (error) { ev.currentTarget.disabled = false; return alert('No se guardó: ' + error.message); }
          BRUNO_HASTA = hoy(); toast('Anotado: Bruno al día'); pintar(BRUNO_HASTA);
        } }, ico('check', 18), ' Ya le pagué') : null),
      l.length ? detalle : null,
      h('small', { class: 'directo' }, 'Se cuenta solo: $50 por cada venta cerrada por chat (no las de la web ni las de Mercado Libre). No va como gasto porque ya está descontado en la ganancia de cada venta.'));
  };
  leerBrunoHasta().then(pintar).catch(err => caja.replaceChildren(h('div', { class: 'banner bad' }, err.message)));
}
// Hoy, los lunes: aviso si hay algo para pagarle a Bruno
function avisoBrunoHoy(app) {
  if (!db || new Date(hoy() + 'T12:00:00').getDay() !== 1) return;
  const lugar = h('div'); app.append(lugar);
  leerBrunoHasta().then(hasta => { const n = ventasBruno(hasta).length; if (!n || !document.body.contains(lugar)) return;
    lugar.replaceChildren(h('a', { class: 'card item', href: '#/gastos' }, h('b', {}, '💸 Es lunes: pagale a Bruno ' + pesos(n * COSTO_BRUNO)), h('small', {}, n + (n === 1 ? ' venta' : ' ventas') + ' por chat desde el último pago. Tocá para verlas y marcarlo pagado.'))); }).catch(() => {});
}
