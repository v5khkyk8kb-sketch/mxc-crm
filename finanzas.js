/* Finanzas (7/12): gastos y resultado neto, de qué canal vienen las ventas y lo que puede entrar (pipeline).
   Todo con datos reales del CRM: no se inventan probabilidades. */

/* ---- Gastos y resultado neto (tabla gastos, conexión 29) ---- */
const CAT_GASTO = ['Insumos', 'Embalaje', 'Envíos y fletes', 'Publicidad', 'Sueldos y comisiones', 'Herramientas y apps', 'Impuestos', 'Otros'];
// 28/12: lo que se muestra y la ayuda de cada categoría. 'Insumos' NO se resta: cada venta ya descuenta $210 por perfume (conexión 41 y 64)
const CAT_NOMBRE = { Insumos: 'Insumos (frascos y perfume)', Embalaje: 'Bolsas, cajas y embalaje', Publicidad: 'Otra publicidad (no Meta)' };
const CAT_AYUDA = { Insumos: 'Queda anotado, pero no se resta: cada venta ya descuenta el costo de su perfume.', Publicidad: 'Lo de Instagram y Facebook se carga solo. Anotá acá solo lo que pagues por otro lado.',
  'Envíos y fletes': 'El cadete, la agencia y el retiro de cada venta ya se descuentan solos. Anotá acá solo un flete extra.', 'Sueldos y comisiones': 'Los $50 de Bruno por venta ya se descuentan solos.' };
const seResta = g => g.categoria !== 'Insumos';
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

/* 28/12 (Joaquín): cuánto quedó en el día o en el mes. Las cuentas las hace la base (resumen_plata, conexión 64): son las mismas que
   salen en el resumen de Telegram. Lo automático (perfumes, logística, Bruno, comisiones, publicidad de Meta) lleva la marca "solo". */
let GASTOS_VER = 'dia', GASTOS_DIA = hoy();
const pesosS = n => (n < 0 ? '-' : '') + pesos(Math.abs(n));
const diaNombre = f => (f === hoy() ? 'Hoy' : f === sumar(hoy(), -1) ? 'Ayer' : ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][new Date(f + 'T12:00:00').getDay()]) + ' ' + fmtF(f).slice(0, 5);
const finDeMes = ym => sumar(mesMover(ym, 1) + '-01', -1);
function tablaPlata(r) {
  const fila = (nom, monto, nota, solo) => h('div', { class: 'row plata-fila' }, h('div', { class: 'sp' }, h('span', {}, nom, solo ? h('em', { class: 'plata-solo' }, 'solo') : null), nota ? h('small', {}, nota) : null), h('b', {}, monto));
  const menos = n => +n ? '−' + pesos(+n) : pesos(0), usd = r.meta_moneda && r.meta_moneda !== 'UYU' && +r.meta_monto;
  const sinMeta = !r.meta_hoy;
  return [
    h('div', { class: 'plata-total ' + (r.queda >= 0 ? 'ok' : 'bad') }, h('small', {}, r.queda >= 0 ? 'Te quedó' : 'Diste pérdida'), h('b', {}, pesosS(+r.queda))),
    fila(r.ventas + (r.ventas === 1 ? ' venta' : ' ventas'), pesos(+r.vendido), r.sin_cobrar ? r.sin_cobrar + ' sin cobrar todavía' : null, true),
    fila('Costo de los perfumes', menos(r.perfumes), null, true),
    fila('Logística', menos(r.logistica), 'Cadete, agencia y retiro', true),
    fila('Bruno', menos(r.bruno), '$50 por venta por chat', true),
    +r.comisiones ? fila('Comisiones de cobro', menos(r.comisiones), null, true) : null,
    fila('Publicidad', sinMeta && !+r.publicidad ? 'Sin dato' : menos(r.publicidad), [usd ? (r.meta_moneda === 'USD' ? 'US$' : r.meta_moneda + ' ') + (+r.meta_monto).toFixed(2).replace('.', ',') + ' en Meta' : null, +r.publicidad_mano ? pesos(+r.publicidad_mano) + ' a mano' : null, +r.publicidad && r.ventas ? pesos(+r.publicidad / r.ventas) + ' por venta' : null, sinMeta ? 'falta lo último de Meta' : null].filter(Boolean).join(' · ') || null, true),
    +r.otros ? fila('Otros gastos', menos(r.otros), 'Los que cargaste a mano') : null,
    fila('Insumos comprados', pesos(+r.insumos), 'Aparte: no se restan, el costo ya está en cada perfume'),
    r.sin_costo ? h('div', { class: 'banner warn' }, r.sin_costo + (r.sin_costo === 1 ? ' venta' : ' ventas') + ' por ' + pesos(+r.vendido_sin_costo) + ' sin costo cargado: no suma a lo que te quedó.') : null,
  ].filter(Boolean);
}

function seccionGastos(app) {
  if (!db) return;
  const zona = h('div', {}, esqueleto(2));
  app.append(h('h3', {}, 'Cuánto quedó'), zona);
  let pedido = 0;
  const pintar = () => {
    if (!document.body.contains(zona)) return;
    const dia = GASTOS_VER === 'dia', ym = dia ? GASTOS_DIA.slice(0, 7) : GASTOS_MES, clave = dia ? GASTOS_DIA : ym;
    const del = GASTOS.filter(g => String(g.fecha).startsWith(clave));
    const plata = h('div', { class: 'plata', 'aria-live': 'polite' }, esqueleto(1)), n = ++pedido;
    db.rpc('resumen_plata', { p_desde: dia ? GASTOS_DIA : ym + '-01', p_hasta: dia ? GASTOS_DIA : finDeMes(ym) }).then(({ data, error }) => {
      if (n !== pedido || !plata.isConnected) return;   // ya se cambió de día: esta respuesta es vieja
      plata.replaceChildren(...(error ? [h('div', { class: 'banner bad' }, /does not exist|schema cache|could not find/i.test(error.message) ? 'Las cuentas automáticas se activan en la próxima actualización. Los gastos ya los podés anotar.' : 'No se pudo calcular: ' + error.message)] : tablaPlata(data)));
    }, err => { if (n === pedido) plata.replaceChildren(h('div', { class: 'banner bad' }, 'No se pudo calcular: ' + err.message)); });
    // formulario
    const fFecha = h('input', { type: 'date', max: hoy(), value: dia ? GASTOS_DIA : ym === hoy().slice(0, 7) ? hoy() : ym + '-01', 'aria-label': 'Fecha del gasto' });
    const ayuda = h('small', { class: 'gasto-ayuda' });
    const fCat = h('select', { 'aria-label': 'Categoría', onchange: () => ayudar() }, CAT_GASTO.map(c => h('option', { value: c }, CAT_NOMBRE[c] || c)));
    const ayudar = () => { ayuda.textContent = CAT_AYUDA[fCat.value] || ''; }; ayudar();
    const fMonto = h('input', { type: 'number', min: 1, step: 'any', inputmode: 'decimal', placeholder: 'Monto $', 'aria-label': 'Monto en pesos' });
    const fDet = h('input', { placeholder: 'Detalle (ej: 100 frascos)', 'aria-label': 'Detalle', maxlength: 200 });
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
      GASTOS.unshift({ ...data, monto: +data.monto }); GASTOS_MES = data.fecha.slice(0, 7); GASTOS_DIA = data.fecha; toast('Gasto guardado'); pintar();
    } }, fFecha, fCat, fMonto, fDet, ayuda, bAdd);
    const tope = dia ? GASTOS_DIA >= hoy() : ym >= hoy().slice(0, 7), mover = d => { if (dia) GASTOS_DIA = sumar(GASTOS_DIA, d); else GASTOS_MES = mesMover(GASTOS_MES, d); pintar(); };
    const ver = h('div', { class: 'chips-filtro', role: 'group', 'aria-label': 'Ver por día o por mes' }, [['dia', 'Por día'], ['mes', 'Por mes']].map(([k, t]) =>
      h('button', { type: 'button', class: 'chip' + (GASTOS_VER === k ? ' activo' : ''), 'aria-pressed': String(GASTOS_VER === k), onclick: () => { GASTOS_VER = k; pintar(); } }, t)));
    const nav = h('div', { class: 'row' },
      h('button', { class: 'sec', type: 'button', 'aria-label': dia ? 'Día anterior' : 'Mes anterior', onclick: () => mover(-1) }, '‹'),
      h('b', { class: 'sp', style: 'text-align:center' }, dia ? diaNombre(GASTOS_DIA) : mesNombre(ym)),
      h('button', { class: 'sec', type: 'button', 'aria-label': dia ? 'Día siguiente' : 'Mes siguiente', disabled: tope, onclick: () => mover(1) }, '›'));
    const bCont = h('button', { class: 'sec', type: 'button', onclick: async ev => { const b = ev.currentTarget; b.disabled = true; try { await exportarMesContador(ym); } finally { b.disabled = false; } } }, ico('download', 18), ' Planilla del mes para el contador');
    zona.replaceChildren(h('div', { class: 'card gastos-card' }, ver, nav, plata),
      h('h3', {}, 'Cargar un gasto'), h('div', { class: 'card gastos-card' }, form,
      del.length ? h('div', { class: 'gastos-lista' }, del.map(g => h('div', { class: 'row gasto' },
        h('div', { class: 'sp' }, h('b', {}, pesos(g.monto) + ' · ' + g.categoria), h('small', {}, [fmtF(g.fecha), g.detalle].filter(Boolean).join(' · '))),
        h('button', { class: 'sec', type: 'button', 'aria-label': 'Borrar gasto', onclick: async ev => {
          const b = ev.currentTarget;
          if (!confirm('¿Borrar el gasto de ' + pesos(g.monto) + ' (' + g.categoria + ')?')) return;
          b.disabled = true;
          const { error } = await db.from('gastos').delete().eq('id', g.id);
          if (error) { b.disabled = false; return alert('No se borró: ' + error.message); }
          GASTOS = GASTOS.filter(x => x.id !== g.id); toast('Gasto borrado'); pintar();
        } }, 'Borrar')))) : h('small', {}, 'Sin gastos cargados a mano ' + (dia ? 'ese día.' : 'en ' + mesNombre(ym) + '.')), h('div', { class: 'row' }, bCont)));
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
async function exportarMesContador(ym) {
  const esc = x => { let t = String(x ?? ''); if (typeof x === 'string' && /^(=|@|\t|\r|[+-](?![\d\s]))/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  const num = n => n == null || n === '' ? '' : String(Math.round(+n * 100) / 100).replace('.', ',');
  const vs = S.ventas.filter(v => v.estado !== 'Cancelado' && String(v.fecha || '').startsWith(ym)).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const gs = (GASTOS || []).filter(g => String(g.fecha).startsWith(ym)).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const filas = [['VENTAS DE ' + mesNombre(ym).toUpperCase()], ['Fecha', 'Cliente', 'Productos', 'Total cobrado', 'Comisión', 'Costo', 'Ganancia', 'Forma de pago', 'Comprobante', 'Estado']];
  vs.forEach(v => filas.push([fmtF(v.fecha), v.cliente, resumenItems(v.items), num(v.total), num(v.comision), num(v.costo), num(v.ganancia), v.pago, /^archivo:/.test(v.comprobante || '') ? 'Comprobante cargado en el CRM' : (v.mp_pago_id ? 'Mercado Pago ' + v.mp_pago_id : v.comprobante), v.estado]));
  const sv = k => vs.reduce((a, v) => a + (+v[k] || 0), 0), gan = sv('ganancia');
  // 28/12: la publicidad de Meta se carga sola (tabla aparte) y los insumos no se restan: ya están en el costo de cada perfume
  const { data: ads, error: eAds } = await db.from('publicidad_dia').select('fecha,monto,moneda,monto_uyu').gte('fecha', ym + '-01').lte('fecha', finDeMes(ym)).gt('monto', 0).order('fecha');
  if (eAds) return alert('No se pudo leer la publicidad, así que no armé la planilla: ' + eAds.message);
  const tAds = ads.reduce((a, x) => a + +x.monto_uyu, 0), tg = gs.reduce((a, g) => a + g.monto, 0) + tAds, tIns = gs.filter(g => !seResta(g)).reduce((a, g) => a + g.monto, 0);
  filas.push(['Total', '', vs.length + ' ventas', num(sv('total')), num(sv('comision')), num(sv('costo')), num(gan)], [], ['GASTOS'], ['Fecha', 'Categoría', 'Detalle', 'Monto']);
  gs.forEach(g => filas.push([fmtF(g.fecha), g.categoria, g.detalle, num(g.monto)]));
  ads.forEach(x => filas.push([fmtF(x.fecha), 'Publicidad (Meta)', x.moneda + ' ' + num(x.monto), num(x.monto_uyu)]));
  filas.push(['Total', '', (gs.length + ads.length) + ' gastos', num(tg)], [], ['RESULTADO'], ['Ganancia de las ventas', num(gan)], ['Gastos (sin insumos)', num(tg - tIns)], ['Resultado neto', num(gan - tg + tIns)]);
  if (tIns) filas.push(['Insumos por ' + pesos(tIns) + ': no se restan porque el costo de cada perfume ya está en las ventas.']);
  if (vs.some(v => v.ganancia == null)) filas.push(['Ojo: ' + vs.filter(v => v.ganancia == null).length + ' ventas no tienen costo cargado y no suman a la ganancia.']);
  const csv = 'sep=;\n' + filas.map(f => f.map(esc).join(';')).join('\n');
  h('a', { href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })), download: 'mxc-' + ym + '-contador.csv' }).click();
}

/* Gastos como sección propia del menú (17/12, Joaquín: "quiero que haya una sección en el crm que sea para anotar gastos, una sección
   solo para eso"). Es la misma pieza de antes (anotar, ver el mes, borrar, planilla para el contador), ahora con su lugar. */
function vGastos(app) {
  app.append(volver('#/ventas', 'Ventas'), h('h2', {}, 'Gastos'),
    h('p', { class: 'intro' }, 'Lo que dice “solo” se carga sin que hagas nada. El resto lo anotás vos.'));
  if (!db) return app.append(vacio('Los gastos se anotan cuando el CRM está conectado a la base.', 'receipt'));
  seccionGastos(app);
  bloqueBruno(app);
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
