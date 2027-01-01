'use strict';
/* Ventas cerradas en el chat (11/12, pedido de Joaquín: "arreglá y medí las ventas").
   Las ventas de MXC se cierran en los mensajes de Instagram y nadie las cargaba en el CRM: al 11/12 había 0 cargadas y
   6 cerradas en los chats desde el 9/12. Siempre siguen la misma secuencia:
     le pasan la cuenta (BBVA/BROU) → "Sería $1580" → el cliente manda el comprobante → "Ya quedó agendado".
   El CRM la reconoce solo:
   - Venta: un mensaje NUESTRO que confirma el agendado ("quedó agendado", "ya lo agendo"). No cuenta si todavía lo está
     pidiendo ("le pido el comprobante y ya lo agendo").
   - Monto: el último "$" que le dijimos en los 7 días anteriores ("Sería $1580"). Si no figura, queda sin monto: no se inventa.
   - Esperando el comprobante: le pasamos la cuenta y todavía no se agendó nada.
   Se suman en Hoy, Ventas y Embudo como "cerradas en los chats" hasta que se cargan con un toque o se descartan ("No fue venta"). */
const VC = {
  confirma: /(qued[oó] agendad|ya (lo |se lo |te lo )?agend|lo agendo|ya est[aá] agendad)/i,
  todaviaNo: /(pido|comprobante|cuando|si me|apenas)/i,
  cuenta: /(n\.?º de cuenta|n[uú]mero de cuenta|banco: ?bbva|brou: ?n|transferencia, envianos)/i,
  llego: /(me lleg[oó]|me llegaron|ya lleg[oó])/i,
  diasMonto: 7, diasMismoPedido: 5, diasCargada: 3, diasEsperando: 14 };
const DIA_MS = 864e5;
// "$1.580", "$1580" o "$ 790" → 1580 / 790
const vcMonto = t => { const m = String(t || '').replace(/(\d)\.(\d{3})\b/g, '$1$2').match(/\$ ?(\d{3,6})/); return m ? +m[1] : null; };

let vcCache = null, vcFirma = '';
function ventasChat() {
  const msgs = todosMsgs();
  const firma = msgs.length + '|' + (S.ventas || []).map(v => v.estado + v.comprobante).join() + '|' + EMP.reduce((a, e) => a + ((e.campos || {}).vc_no || []).length, 0);
  if (vcCache && firma === vcFirma) return vcCache;
  const porEmp = new Map();
  for (const m of msgs) if (m.empresa_id && m.resumen && m.fecha) { const l = porEmp.get(m.empresa_id) || []; l.push(m); porEmp.set(m.empresa_id, l); }
  const pendientes = [], esperando = [], ahoraT = Date.now();
  for (const [id, l] of porEmp) {
    const e = POR_ID.get(id); if (!e) continue;
    l.sort((a, b) => rtT(a.fecha) - rtT(b.fecha) || (+a.id || 0) - (+b.id || 0));
    const no = ((e.campos || {}).vc_no || []).map(String), ventasE = (S.ventas || []).filter(x => x.empresa_id === id && x.estado !== 'Cancelado');
    const cargada = (key, t) => ventasE.some(x => x.comprobante === 'chat:' + key || Math.abs(rtT(x.fecha) - t) <= VC.diasCargada * DIA_MS);
    let ultVenta = -Infinity, ultCuenta = null;
    l.forEach((m, i) => {
      const d = dirEf(m), t = rtT(m.fecha);
      if (d === 'out' && VC.cuenta.test(m.resumen)) ultCuenta = m;
      if (d !== 'out' || !VC.confirma.test(m.resumen) || VC.todaviaNo.test(m.resumen)) return;
      if (t - ultVenta < VC.diasMismoPedido * DIA_MS) return;   // el mismo pedido confirmado dos veces ("ya lo agendo" … "quedó agendado")
      ultVenta = t;
      const key = String(m.id);
      if (no.includes(key) || cargada(key, t)) return;
      let monto = null, montoTxt = null;
      for (let j = i; j >= 0 && t - rtT(l[j].fecha) <= VC.diasMonto * DIA_MS; j--) {
        if (dirEf(l[j]) !== 'out') continue;
        const x = vcMonto(l[j].resumen); if (x) { monto = x; montoTxt = l[j].resumen; break; }
      }
      const pago = l.slice(0, i).some(x => dirEf(x) === 'out' && VC.cuenta.test(x.resumen)) ? 'Transferencia' : '';
      const llego = l.slice(i + 1).some(x => dirEf(x) === 'in' && VC.llego.test(x.resumen));
      pendientes.push({ e, key, fecha: rtDia(t), monto, montoTxt, confTxt: m.resumen, pago, llego, anuncio: !!(e.campos || {}).anuncio });
    });
    // esperando el comprobante: le pasamos la cuenta, después no se agendó nada y no hay una venta cargada
    if (ultCuenta) {
      const tc = rtT(ultCuenta.fecha);
      if (tc > ultVenta && ahoraT - tc <= VC.diasEsperando * DIA_MS && !ventasE.some(x => rtT(x.fecha) >= tc - DIA_MS) && !bloqueada(e))
        esperando.push({ e, fecha: ultCuenta.fecha });
    }
  }
  pendientes.sort((a, b) => b.fecha.localeCompare(a.fecha));
  esperando.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  vcFirma = firma; vcCache = { pendientes, esperando };
  return vcCache;
}
const vcSuma = l => l.reduce((a, v) => a + (v.monto || 0), 0);

// 21/12 (Joaquín: "Sí, agregala"): de dónde vino el cliente, para medir qué canal vende de verdad (43 de ~60 ventas no tenían origen)
const ORIGENES_CLIENTE = ['Anuncio de Instagram', 'Instagram sin anuncio', 'Recomendación', 'Google', 'WhatsApp', 'Otro'];

/* Cargar una venta en 2 toques: cuántos perfumes, el total y si ya pagó. Sin ventanas emergentes. */
function formVentaRapida(e, o = {}) {
  const fecha = o.fecha || hoy(), respeta = promoDic(e, fecha), pu = respeta === 'confirmo' ? PRECIO.promo : precioUnidad(fecha);
  let conPOS = false;   // con POS el envío se cobra siempre (Joaquín 23/12)
  const sugerido = u => (u >= PRECIO.mayoristaDesde ? u * PRECIO.mayorista : u * pu) + (conPOS ? ENVIO_CADETE : 0);   // solo precios confirmados (app.js → PRECIO)
  const uIni = o.monto && o.monto % pu === 0 ? o.monto / pu
    : o.monto && o.monto % PRECIO.mayorista === 0 && o.monto / PRECIO.mayorista >= PRECIO.mayoristaDesde ? o.monto / PRECIO.mayorista : 1;
  let totalTocado = !!o.monto;
  const uni = h('input', { type: 'number', min: 1, step: 1, inputmode: 'numeric', value: uIni, 'aria-label': 'Cantidad de perfumes' });
  const tot = h('input', { type: 'text', inputmode: 'numeric', value: o.monto || sugerido(uIni), 'aria-label': 'Total cobrado en pesos' });
  uni.addEventListener('input', () => { if (!totalTocado) tot.value = sugerido(Math.max(1, Math.round(+uni.value) || 1)); });
  // 22/12, Joaquín: "cuando Bruno ponga pagado… que pueda elegir los perfumes que son". Vienen marcados los que el cliente nombró en
  // el chat (7 días); así la venta descuenta el perfume justo del stock. Si no elige ninguno, queda "sin elegir" como antes.
  const elegidos = {}, perfChat = perfumesDelChat(e.id);
  if (perfChat.length && (!o.monto || perfChat.length === uIni)) perfChat.forEach(c => { elegidos[c] = 1; });
  const sumaEl = () => Object.values(elegidos).reduce((a, x) => a + x, 0);
  const filasPerf = PRODUCTOS.filter(p => p.cat === 'perfume').map(p => {
    const num = h('b', {}, String(elegidos[p.c] || 0)), fila = h('div', { class: 'vr-perf-fila' + (elegidos[p.c] ? ' si' : '') });
    const mover = d => { elegidos[p.c] = Math.max(0, (elegidos[p.c] || 0) + d); if (!elegidos[p.c]) delete elegidos[p.c];
      num.textContent = String(elegidos[p.c] || 0); fila.classList.toggle('si', !!elegidos[p.c]);
      const n = sumaEl(); if (n) { uni.value = n; if (!totalTocado) tot.value = sugerido(n); } };
    fila.dataset.c = p.c;
    fila.append(h('span', { class: 'sp' }, nombreCortoPerf(p.n)), h('button', { type: 'button', class: 'sec', 'aria-label': 'Uno menos de ' + p.n, onclick: () => mover(-1) }, '−'), num,
      h('button', { type: 'button', 'aria-label': 'Uno más de ' + p.n, onclick: () => mover(1) }, '+'));
    return fila;
  });
  const selPerf = dosGeneros(filasPerf, f => f.dataset.c, f => f, 'vr-perf');
  if (sumaEl()) { uni.value = sumaEl(); if (!totalTocado) tot.value = sugerido(sumaEl()); }
  const itemsVenta = u => { const l = Object.entries(elegidos).map(([c, q]) => ({ c, q, n: (PROD[c] || {}).n || c })), n = sumaEl();
    if (u > n) l.push({ c: null, q: u - n, n: 'Perfume (venta del chat, sin elegir)' }); return l; };
  const resumenEl = u => { const n = sumaEl(); return n ? Object.entries(elegidos).map(([c, q]) => q + ' ' + String((PROD[c] || {}).n || c).replace(/^MXC\s+/, '')).join(', ') + (u > n ? ' + ' + (u - n) + ' sin elegir' : '') : u + (u === 1 ? ' perfume' : ' perfumes'); };
  tot.addEventListener('input', () => { totalTocado = true; });
  // estado con botones grandes (en el celu se elige con el pulgar, sin abrir una lista). Con soloPagado (botón "Pagado" del
  // chat, 13/12) no se pregunta: ya pagó (o ya la recibió, si el chat lo dice)
  let estado = o.soloPagado ? (o.estado === 'Entregado' ? 'Entregado' : 'Para enviar') : (o.estado || 'Para enviar');
  const est = o.soloPagado ? null : h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Estado de la venta' }, [['Para enviar', 'Ya pagó'], ['Falta pago', 'Falta pagar'], ['Entregado', 'Ya la recibió']]
    .map(([v, t]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === estado), onclick: ev => {
      estado = v; [...est.children].forEach(b => b.setAttribute('aria-checked', String(b === ev.currentTarget)));
    } }, t)));
  const guardarB = h('button', { type: 'submit', class: o.soloPagado ? 'ok' : '' }, ico('check', 18), o.soloPagado ? ' Guardar como pagado' : ' Guardar venta');
  // Bruno (21/12): marcar el envío con POS (y el día) al registrar la venta, sin ir después a Ventas. Paga al recibir: queda "Falta pago".
  let posDia = null;
  const posZona = o.soloPagado ? null : h('div', { class: 'pv-fechas pos-dias', hidden: true }, (typeof diasDeReparto === 'function' ? diasDeReparto(5) : []).map(iso =>
    h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', onclick: ev => { posDia = iso; [...posZona.children].forEach(b => b.setAttribute('aria-checked', String(b === ev.currentTarget))); } },
      h('b', {}, iso === hoy() ? 'Hoy' : iso === sumar(hoy(), 1) ? 'Mañana' : DIAS_LARGO[new Date(iso + 'T12:00:00').getDay()]), h('small', {}, fmtF(iso).slice(0, 5)))));
  const posChk = o.soloPagado ? null : h('label', { class: 'pos-chk' }, h('input', { type: 'checkbox', onchange: ev => {
    posZona.hidden = !ev.target.checked; if (!ev.target.checked) posDia = null;
    conPOS = ev.target.checked; if (!totalTocado) tot.value = sugerido(Math.max(1, Math.round(+uni.value) || 1));
    if (ev.target.checked && est) { estado = 'Falta pago'; [...est.children].forEach(b => b.setAttribute('aria-checked', String(b.textContent === 'Falta pagar'))); }
  } }), ' Paga con POS al recibir: sumá ' + pesos(ENVIO_CADETE) + ' de envío, aunque lleve 2 o más (le avisamos a las 9:00 y a las 14:00)');
  // origen: se pregunta una sola vez por cliente (queda en campos.conocio). Si escribió desde un anuncio (el webhook guardó
  // campos.anuncio), ya viene marcado "Anuncio de Instagram" y basta con guardar.
  const ce = e.campos || {};
  let conocio = ce.conocio || (ce.anuncio ? ORIGENES_CLIENTE[0] : '');
  const orig = ce.conocio ? null : h('div', { class: 'seg', role: 'radiogroup', 'aria-label': '¿De dónde vino el cliente?' }, ORIGENES_CLIENTE.map(t =>
    h('button', { type: 'button', role: 'radio', 'aria-checked': String(t === conocio), onclick: ev => {
      conocio = t; [...orig.children].forEach(b => b.setAttribute('aria-checked', String(b === ev.currentTarget)));
    } }, t)));
  return h('form', { class: 'venta-rapida', onsubmit: ev => {
    ev.preventDefault();
    const u = Math.max(1, Math.round(+uni.value) || 1, sumaEl()), total = +String(tot.value).replace(/[^\d]/g, '');
    if (!total) { tot.focus(); return toast('Poné el total que cobraste'); }
    if (posChk && posChk.querySelector('input').checked && !posDia) return toast('Elegí qué día sale con el cadete');
    if (orig && !conocio) return toast('Elegí de dónde vino el cliente');
    guardarB.disabled = true;
    if (orig) cambiar(e.id, { campos: { ...(e.campos || {}), conocio } }, ['conocio']);
    const costo = u * PRODUCTOS[0].cu + COSTO_BRUNO;   // perfumes ($210,06 c/u, el mismo costo que usa Cotizar) + Bruno $50; la entrega no figura en el chat
    // Bruno (21/12): "quedan doble si los paso yo y también son automáticos". Si el CRM ya cargó sola una venta de este cliente
    // (pagado automático, comprobante "auto:…") en los últimos 5 días, se corrige esa con lo que pone Bruno en vez de crear otra.
    const auto = (S.ventas || []).find(x => x.empresa_id === e.id && x.estado !== 'Cancelado' && /^auto:/.test(String(x.comprobante || '')) && String(x.fecha || '') >= sumar(hoy(), -5));
    if (auto) {
      Object.assign(auto, { items: itemsVenta(u), total, costo: null, ganancia: null, estado, entregado_en: estado === 'Entregado' ? (auto.entregado_en || hoy()) : auto.entregado_en,
        ...(posDia ? { pago: PAGOS[3], entrega: ENTREGAS[0], envio_fecha: posDia } : {}) });
      guardar(); nota(e.id, 'nota', 'interno', 'Venta corregida a mano: ' + resumenEl(u) + ' · ' + pesos(total) + ' (la había cargado sola el CRM)');
      toast('Corregí la venta que ya estaba cargada: ' + pesos(total)); if (o.alGuardar) o.alGuardar(auto); else ruta(); return;
    }
    const venta = { id: 'v' + Date.now(), empresa_id: e.id, fecha, cliente: e.nombre, telefono: e.telefono || '', direccion: e.direccion || '', ciudad: e.localidad || e.departamento || '',
      items: itemsVenta(u), total, pago: o.pago || '', entrega: '', costo, ganancia: total - costo,
      comprobante: o.key ? 'chat:' + o.key : 'chat', estado, entregado_en: estado === 'Entregado' ? hoy() : null,
      ...(posDia ? { pago: PAGOS[3], entrega: ENTREGAS[0], envio_fecha: posDia } : {}) };
    S.ventas.push(venta); guardar();
    if (posDia) nota(e.id, 'nota', 'interno', 'Envío con POS el ' + fechaPedido(posDia) + ': le llegan avisos a las 9:00 y a las 14:00.');
    nota(e.id, 'nota', 'interno', 'Venta del chat: ' + resumenEl(u) + ' · ' + pesos(total));
    const ahoraE = POR_ID.get(e.id) || e;   // pagada → Ganado; si falta que pague, queda en "Falta pago" (y Claudio la sigue)
    if (COBRADA.includes(venta.estado)) { if (ahoraE.etapa !== 'Ganado') moverEtapa(ahoraE, 'Ganado'); }
    else if (ahoraE.etapa !== 'Falta pago') moverEtapa(ahoraE, 'Falta pago');
    if (COBRADA.includes(venta.estado) && typeof cerrarPedido === 'function') cerrarPedido(ahoraE);   // pagó: el pedido pendiente queda cumplido
    toast((COBRADA.includes(venta.estado) ? 'Pagado: ' : 'Venta guardada: ') + pesos(total));
    if (o.alGuardar) o.alGuardar(venta); else ruta();
  } }, h('div', { class: 'vr-perf-tit' }, h('span', {}, '¿Qué perfumes son?'), perfChat.length ? h('small', {}, 'marcados los que nombró en el chat') : null), selPerf, h('label', {}, 'Perfumes', uni), h('label', {}, 'Total $', tot), respeta ? h('div', { class: 'banner warn aviso-promo' }, AVISO_PROMO[respeta]) : null, est ? h('div', { class: 'campo-estado' }, h('span', {}, 'Estado'), est) : null,
    orig ? h('div', { class: 'campo-estado' }, h('span', {}, '¿De dónde vino?'), orig) : null, posChk, posZona, guardarB);
}

// lo que se le dijo en el chat, para prellenar la venta desde la conversación
function ventaSugerida(e) {
  const v = ventasChat().pendientes.find(x => x.e.id === e.id);
  if (v) return { monto: v.monto, fecha: v.fecha, key: v.key, estado: v.llego ? 'Entregado' : 'Para enviar', pago: v.pago };
  const l = todosMsgs().filter(m => m.empresa_id === e.id && m.resumen && dirEf(m) === 'out' && Date.now() - rtT(m.fecha) <= VC.diasMonto * DIA_MS)
    .sort((a, b) => rtT(b.fecha) - rtT(a.fecha));
  const conMonto = l.find(m => vcMonto(m.resumen));
  return { monto: conMonto ? vcMonto(conMonto.resumen) : null, estado: 'Falta pago', pago: l.some(m => VC.cuenta.test(m.resumen)) ? 'Transferencia' : '' };
}

function filaVentaChat(v, enConversacion) {
  const zona = h('div');
  const cita = (v.montoTxt ? '“' + v.montoTxt.slice(0, 60) + '” → ' : '') + '“' + v.confTxt.slice(0, 60) + '”';
  return h('div', { class: 'vc-fila' },
    h('div', { class: 'row' }, enConversacion ? h('b', { class: 'sp' }, 'Parece una venta cerrada') : h('a', { class: 'sp', href: '#/hilo/' + v.e.id }, h('b', {}, v.e.nombre)),
      h('b', {}, v.monto ? pesos(v.monto) : 'sin monto')),
    h('small', {}, [fmtF(v.fecha), v.anuncio && 'vino por un anuncio', v.llego && 'ya le llegó'].filter(Boolean).join(' · ')),
    h('small', { class: 'cita' }, cita),
    h('div', { class: 'row rt-acciones' },
      h('button', { type: 'button', onclick: () => zona.replaceChildren(formVentaRapida(v.e, { monto: v.monto, fecha: v.fecha, key: v.key, estado: v.llego ? 'Entregado' : 'Para enviar', pago: v.pago })) }, ico('check', 16), ' Cargar'),
      h('button', { class: 'sec', type: 'button', onclick: () => {
        cambiar(v.e.id, { campos: { ...(v.e.campos || {}), vc_no: [...((v.e.campos || {}).vc_no || []), v.key] } }, ['vc_no']);
        toast('Listo: no se cuenta como venta'); ruta();
      } }, 'No fue venta')),
    zona);
}

// Ventas → arriba: las cerradas en los chats que faltan cargar y a quién le falta mandar el comprobante
function bloqueVentasChat(app) {
  const { pendientes, esperando } = ventasChat();
  if (!pendientes.length && !esperando.length) return;
  const caja = h('section', { class: 'card vc-caja', 'aria-label': 'Ventas cerradas en los chats' });
  if (pendientes.length) caja.append(
    h('div', { class: 'row' }, h('h3', { class: 'sp' }, 'Cerradas en los chats, sin cargar'), h('b', {}, pendientes.length + (vcSuma(pendientes) ? ' · ' + pesos(vcSuma(pendientes)) : ''))),
    h('small', { class: 'intro' }, 'El CRM las encontró solo: en el chat se le pasó la cuenta, mandó el comprobante y se le dijo "quedó agendado". Ya cuentan en los números. Con "Cargar" quedan guardadas.'),
    ...pendientes.map(v => filaVentaChat(v)));
  if (esperando.length) caja.append(h('h3', {}, 'Esperando el comprobante (' + esperando.length + ')'),
    h('small', {}, 'Les pasaste la cuenta y todavía no se agendó.'),
    ...esperando.map(x => h('a', { class: 'card item', href: '#/hilo/' + x.e.id }, h('b', {}, x.e.nombre), h('small', {}, 'Le pasaste la cuenta ' + hace(x.fecha)))));
  app.append(caja);
}

// Conversación → si el chat ya parece una venta cerrada, se ofrece cargarla ahí mismo
function avisoVentaChat(e) {
  const v = ventasChat().pendientes.find(x => x.e.id === e.id);
  return v ? h('div', { class: 'card vc-caja' }, filaVentaChat(v, true)) : null;
}

/* Pedido y Pagado en cada chat (13/12). Joaquín: "lo cambies a pedido, que eso va a ser cuando la gente dice que va a comprar
   en unos días… que se pueda marcar cuándo te dijo que quería, tipo… a mitad de mes, en 15 días… después se le puede hacer
   retargeting… Y otro que sea pagado".
   - Pedido: quiere comprar más adelante. Se elige para cuándo (en unos días, 1 semana, 15 días, mitad o fin de mes, u otra
     fecha) y, si querés, qué quiere. Pasa a "Armando el pedido", queda una tarea para ese día (se ve en Hoy) y cuando llega
     la fecha aparece en Retargeting → "Pedidos para retomar".
   - Pagado: ya pagó. Perfumes y total; pasa a Ganado y el pedido que hubiera queda cumplido.
   Arriba de cada chat y en la Bandeja (mantener apretado o deslizar un chat). */
const VENTA_CHAT_DIAS = 45;   // una venta cuenta como "de este chat" si es de los últimos 45 días
const PED_TAREA = 'pedido', PED_DIAS_VIEJO = 30;   // un pedido vencido hace más de 30 días ya no se muestra
let vchFirma = '', vchMapa = new Map();
function ventaDelChat(empId) {
  const l = S.ventas || [], firma = l.length + ':' + l.map(v => v.estado).join('').length + ':' + ((l[l.length - 1] || {}).id || '');
  if (firma !== vchFirma) {   // un mapa por contacto con su última venta (se rehace solo si cambian las ventas)
    const desde = sumar(hoy(), -VENTA_CHAT_DIAS);
    vchMapa = new Map();
    for (const v of l) {
      if (v.estado === 'Cancelado' || String(v.fecha || '') < desde || !v.empresa_id) continue;
      const ya = vchMapa.get(v.empresa_id);
      if (!ya || String(v.fecha).localeCompare(String(ya.fecha)) > 0 || (String(v.fecha) === String(ya.fecha) && String(v.id) > String(ya.id))) vchMapa.set(v.empresa_id, v);
    }
    vchFirma = firma;
  }
  return vchMapa.get(empId) || null;
}
const ventaPagada = v => !!v && COBRADA.includes(v.estado);
// el pedido pendiente: el que marcaste y todavía no pagó (si pagó después de marcarlo, ya no cuenta)
function pedidoDe(e) {
  const p = e && e.campos && e.campos.pedido;
  if (!p || !p.para || String(p.para) < sumar(hoy(), -PED_DIAS_VIEJO)) return null;
  const v = ventaDelChat(e.id);
  if (v && ventaPagada(v)) {   // se compara la hora exacta: si pagó hoy y después le marcaste otro pedido, el pedido sigue
    const tVenta = /^v\d+$/.test(String(v.id)) ? +String(v.id).slice(1) : Date.parse(String(v.fecha).slice(0, 10) + 'T00:00:00');
    if (tVenta >= (p.marcado_ms || Date.parse(String(p.marcado || '').replace(' ', 'T')) || 0)) return null;
  }
  return p;
}
const DIA_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const fechaPedido = f => { if (!f) return ''; const d = new Date(String(f).slice(0, 10) + 'T12:00:00'); return DIA_CORTO[d.getDay()] + ' ' + fmtF(f).slice(0, 5); };
const pedidoCuando = p => p.para === hoy() ? 'hoy' : p.para < hoy() ? 'vencido' : fechaPedido(p.para);
// "en 15 días (lun 28/12)"; si eligió otra fecha, "el dom 13/12"
const cuandoPedido = p => /^El /.test(p.cuando || '') ? 'el ' + fechaPedido(p.para) : String(p.cuando || '').toLowerCase() + ' (' + fechaPedido(p.para) + ')';
function opcionesPedido() {
  const t = hoy(), d = new Date(t + 'T12:00:00'), a = d.getFullYear(), m = d.getMonth(), iso = x => x.toISOString().slice(0, 10);
  const mitad = d.getDate() < 15 ? iso(new Date(a, m, 15, 12)) : iso(new Date(a, m + 1, 15, 12));
  let fin = iso(new Date(a, m + 1, 0, 12)); if (fin <= t) fin = iso(new Date(a, m + 2, 0, 12));
  return [['En unos días', sumar(t, 3)], ['En 1 semana', sumar(t, 7)], ['En 15 días', sumar(t, 15)], ['A mitad de mes', mitad], ['A fin de mes', fin]];
}
function marcarPedido(e, para, cuando, que) {
  let ahoraE = POR_ID.get(e.id) || e;
  if (ahoraE.etapa !== 'Armando el pedido') { moverEtapa(ahoraE, 'Armando el pedido'); ahoraE = POR_ID.get(e.id) || ahoraE; }
  // un solo recordatorio, el del día que dijo (reemplaza el automático de la etapa y cualquier pedido anterior)
  S.tareas.forEach(t => { if (t.empresa_id === e.id && !t.hecha && (t.auto || t.detalle === PED_TAREA)) t.hecha = true; });
  tareaNueva({ empresa_id: e.id, titulo: 'Retomar pedido' + (que ? ' (' + que + ')' : '') + ' — ' + e.nombre, vence: para, tipo: 'seguimiento', detalle: PED_TAREA });
  cambiar(e.id, { campos: { ...(ahoraE.campos || {}), pedido: { para, cuando, que: que || null, marcado: ahora(), marcado_ms: Date.now() } } }, ['pedido']);
  nota(e.id, 'nota', 'interno', 'Pedido: dijo que compra ' + cuando.toLowerCase() + ' (' + fmtF(para) + ')' + (que ? ' · ' + que : ''));
  toast('Pedido para el ' + fechaPedido(para) + ': ese día te lo recuerdo');
}
function cerrarPedido(e) {
  S.tareas.forEach(t => { if (t.empresa_id === e.id && !t.hecha && t.detalle === PED_TAREA) t.hecha = true; });
  const ahoraE = POR_ID.get(e.id) || e;
  if ((ahoraE.campos || {}).pedido) cambiar(e.id, { campos: { ...(ahoraE.campos || {}), pedido: null } }, ['pedido']);
  guardar();
}
function chipVentaChat(empId) {
  const e = POR_ID.get(empId), p = pedidoDe(e), v = ventaDelChat(empId);
  if (p) return h('span', { class: 'chip ' + (p.para <= hoy() ? 'warn' : 'ped') }, 'Pedido · ' + pedidoCuando(p));
  return v ? h('span', { class: 'chip ' + (ventaPagada(v) ? 'ok' : 'warn') }, ventaPagada(v) ? 'Pagado' : 'Falta pago') : null;
}
// lo que se sugiere al cargar el pago: lo que se habló en el chat (monto, si ya le llegó)
const sugerenciaVenta = e => ventaSugerida(e);
// ¿Para cuándo dijo que compra? Botones con la fecha calculada, u otra fecha; y, si querés, qué quiere
function formPedido(e, p, fin) {
  let para = null, cuando = '';
  const chips = h('div', { class: 'pv-fechas', role: 'radiogroup', 'aria-label': '¿Para cuándo dijo que compra?' });
  const texto = h('span', {}, ' Elegí para cuándo');
  const guardarB = h('button', { type: 'submit', class: 'ok', disabled: true }, ico('check', 18), texto);
  const elegir = (b, f, txt) => {
    para = f; cuando = txt;
    chips.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', String(x === b)));
    guardarB.disabled = false; texto.textContent = ' Guardar pedido · ' + fechaPedido(f);
  };
  opcionesPedido().forEach(([txt, f]) => chips.append(h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', onclick: ev => elegir(ev.currentTarget, f, txt) },
    h('b', {}, txt), h('small', {}, fechaPedido(f)))));
  const otra = h('input', { type: 'date', min: hoy(), onchange: ev => { if (ev.target.value) elegir(null, ev.target.value, 'El ' + fmtF(ev.target.value).slice(0, 5)); } });
  chips.append(h('label', { class: 'pv-otra' }, h('span', {}, 'Otra fecha'), otra));
  const que = h('input', { type: 'text', maxlength: 80, placeholder: 'Ej: 2 Invictus (opcional)', value: (p && p.que) || '' });
  return h('form', { class: 'pv-form', onsubmit: ev => {
    ev.preventDefault();
    if (!para) return toast('Elegí para cuándo');
    guardarB.disabled = true; marcarPedido(e, para, cuando, que.value.trim()); fin();
  } }, h('b', { class: 'pv-tit' }, '¿Para cuándo dijo que compra?'), chips, h('label', { class: 'pv-que' }, h('span', {}, '¿Qué quiere?'), que), guardarB);
}
// El panel de venta de un chat: cómo está (pedido o pagado) y los dos botones grandes, Pedido y Pagado
function panelVenta(e, op = {}) {
  const fin = () => { if (op.alTerminar) op.alTerminar(); else ruta(); };
  const v = ventaDelChat(e.id), p = pedidoDe(e), pagada = ventaPagada(v), debe = v && !pagada;
  const u = v ? (v.items || []).reduce((a, i) => a + (+i.q || 0), 0) : 0;
  const estado = p ? h('div', { class: 'pv-estado ped' + (p.para <= hoy() ? ' vence' : ''), role: 'status' }, ico('calendar', 18),
      h('div', {}, h('b', {}, p.para < hoy() ? 'Pedido vencido · era para el ' + fechaPedido(p.para) : p.para === hoy() ? 'Pedido para hoy' : 'Pedido para el ' + fechaPedido(p.para)),
        h('small', {}, [p.cuando, p.que].filter(Boolean).join(' · '))))
    : v ? h('div', { class: 'pv-estado ' + (pagada ? 'ok' : 'warn'), role: 'status' }, ico(pagada ? 'check' : 'clock', 18),
      h('div', {}, h('b', {}, pagada ? 'Pagado' : 'Falta pagar'), h('small', {}, [u ? u + (u === 1 ? ' perfume' : ' perfumes') : '', pesos(v.total), fmtF(v.fecha)].filter(Boolean).join(' · '))))
    : null;
  const zona = h('div', { class: 'pv-zona' });
  let abierto = '';
  const abrir = (que, b) => {
    botones.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', 'false'));
    if (abierto === que) { abierto = ''; zona.replaceChildren(); return; }
    abierto = que; b.setAttribute('aria-pressed', 'true');
    zona.replaceChildren(que === 'pedido' ? formPedido(e, p, fin) : formVentaRapida(e, { ...sugerenciaVenta(e), soloPagado: true, alGuardar: fin }));
    const primero = zona.querySelector(que === 'pedido' ? '.pv-fechas button' : 'input'); if (primero) primero.focus({ preventScroll: true });
  };
  const botones = h('div', { class: 'pv-botones' },
    h('button', { type: 'button', class: 'pv-ped', 'aria-pressed': 'false', onclick: ev => abrir('pedido', ev.currentTarget) },
      ico('calendar', 22), h('span', {}, h('b', {}, p ? 'Cambiar fecha' : 'Pedido'), h('small', {}, 'Compra más adelante'))),
    h('button', { type: 'button', class: 'ok pv-pag', 'aria-pressed': 'false', onclick: ev => {
      if (!debe) return abrir('pagado', ev.currentTarget);
      ev.currentTarget.disabled = true;   // ya estaba la venta y faltaba pagar: un toque y queda pagada
      v.estado = 'Para enviar'; guardar(); etapaSegunVenta(v); cerrarPedido(e);
      nota(e.id, 'nota', 'interno', 'Pagó la venta del chat: ' + pesos(v.total));
      toast('Pagado: ' + pesos(v.total)); fin();
    } }, ico('check', 22), h('span', {}, h('b', {}, debe ? 'Pagado · ' + pesos(v.total) : 'Pagado'), h('small', {}, 'Ya te pagó'))));
  return h('div', { class: 'panel-venta' }, estado, botones, zona);
}
// hayAviso: el CRM ya detectó una venta en el chat y ofrece "Cargar" (entonces no se repiten los botones)
function estadoVentaChat(e, hayAviso) {
  if (hayAviso && !ventaDelChat(e.id) && !pedidoDe(e)) return null;
  return h('div', { class: 'venta-chat' }, panelVenta(e));
}

/* Bandeja: mantener apretado un chat, deslizarlo hacia la izquierda o (en la compu) clic derecho abre Pedido / Pagado
   (13/12, Joaquín: "deslizando para el costado… manteniéndolo apretado, me aparezca la opción"). Un toque normal sigue
   abriendo el chat; deslizar para arriba o abajo sigue siendo scroll. */
const GESTO = { mantener: 500, deslizar: 80, mover: 10 };
function gestosVenta(fila, e) {
  if (!fila || !e || bloqueada(e)) return fila;
  let x0 = 0, y0 = 0, t = null, dx = 0, modo = null, pid = null, gesto = false;
  const soltar = () => { clearTimeout(t); t = null; modo = null; pid = null; fila.style.transform = ''; fila.classList.remove('deslizando', 'listo'); };
  fila.addEventListener('pointerdown', ev => {
    if (ev.button > 0) return;   // dedo o clic izquierdo
    x0 = ev.clientX; y0 = ev.clientY; dx = 0; modo = 'espera'; pid = ev.pointerId; gesto = false;
    t = setTimeout(() => { if (modo !== 'espera') return; modo = null; gesto = true; if (navigator.vibrate) navigator.vibrate(15); hojaVenta(e); }, GESTO.mantener);
  });
  fila.addEventListener('pointermove', ev => {
    if (ev.pointerId !== pid || !modo) return;
    const mx = ev.clientX - x0, my = ev.clientY - y0;
    if (modo === 'espera') {
      if (Math.abs(mx) <= GESTO.mover && Math.abs(my) <= GESTO.mover) return;
      clearTimeout(t);
      if (mx < 0 && Math.abs(mx) > Math.abs(my)) { modo = 'desliza'; fila.classList.add('deslizando'); try { fila.setPointerCapture(pid); } catch (_) {} }
      else { modo = null; return; }   // para arriba o abajo: es scroll
    }
    dx = Math.min(0, mx);
    fila.style.transform = 'translateX(' + Math.max(dx, -140) + 'px)';
    fila.classList.toggle('listo', dx <= -GESTO.deslizar);
  });
  fila.addEventListener('pointerup', ev => {
    if (ev.pointerId !== pid) return;
    const abrir = modo === 'desliza' && dx <= -GESTO.deslizar;
    if (modo === 'desliza') gesto = true;   // deslizar nunca abre el chat
    soltar();
    if (abrir) hojaVenta(e);
  });
  fila.addEventListener('pointercancel', ev => { if (ev.pointerId === pid) soltar(); });
  fila.addEventListener('click', ev => { if (gesto) { ev.preventDefault(); ev.stopPropagation(); gesto = false; } }, true);
  fila.addEventListener('contextmenu', ev => { ev.preventDefault(); gesto = true; clearTimeout(t); hojaVenta(e); });   // clic derecho, o el apretado largo de Android
  return fila;
}
// La hoja de abajo con Pedido / Pagado de un chat (sin salir de la Bandeja ni de Retargeting)
function hojaVenta(e) {
  if (document.querySelector('.hoja-venta')) return;
  const previo = document.activeElement;
  const fondo = h('div', { class: 'modal-wa hoja-venta', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Pedido o pago de ' + e.nombre });
  const caja = h('div', { class: 'modal-wa-caja', tabindex: '-1' });
  const tecla = ev => { if (ev.key === 'Escape') { ev.preventDefault(); cerrar(); } };
  const cerrar = () => { document.removeEventListener('keydown', tecla, true); fondo.remove(); if (previo && previo.focus) previo.focus(); };
  fondo.addEventListener('click', ev => { if (ev.target === fondo) cerrar(); });
  document.addEventListener('keydown', tecla, true);
  caja.append(h('h3', {}, e.nombre), panelVenta(e, { alTerminar: () => { cerrar(); ruta(); } }),
    h('div', { class: 'row hoja-pie' }, location.hash === '#/hilo/' + e.id ? null : h('a', { class: 'btn sec', href: '#/hilo/' + e.id, onclick: () => cerrar() }, 'Abrir el chat'), h('button', { type: 'button', class: 'sec', onclick: cerrar }, 'Cerrar')));
  fondo.append(caja); document.body.append(fondo); caja.focus();
}

/* Retargeting → "Pedidos para retomar": los que dijeron que compraban y ya llegó la fecha (y los próximos, plegados) */
function bloquePedidos(app) {
  const l = EMP.map(e => ({ e, p: pedidoDe(e) })).filter(x => x.p).sort((a, b) => String(a.p.para).localeCompare(String(b.p.para)));
  if (!l.length) return;
  const ya = l.filter(x => x.p.para <= hoy()), prox = l.filter(x => x.p.para > hoy());
  const fila = ({ e, p }) => h('div', { class: 'card ped-fila' },
    h('div', { class: 'row' }, h('a', { class: 'sp', href: '#/hilo/' + e.id }, h('b', {}, e.nombre)), h('span', { class: 'chip ' + (p.para <= hoy() ? 'warn' : 'ped') }, pedidoCuando(p))),
    h('small', {}, 'Dijo que compraba ' + cuandoPedido(p) + (p.que ? ' · ' + p.que : '')),
    h('div', { class: 'row rt-acciones' }, h('a', { class: 'btn', href: '#/hilo/' + e.id }, ico('message', 16), ' Escribirle'),
      h('button', { class: 'sec', type: 'button', onclick: () => hojaVenta(e) }, 'Pagado o cambiar fecha')));
  app.append(h('section', { class: 'card ped-caja', 'aria-label': 'Pedidos para retomar' },
    h('div', { class: 'row' }, h('h3', { class: 'sp' }, 'Pedidos para retomar'), h('b', {}, String(ya.length))),
    h('small', {}, 'Te dijeron que compraban en una fecha. El día que llega aparecen acá y en Hoy, para escribirles.'),
    ...(ya.length ? ya.map(fila) : [h('small', { class: 'vacio-ped' }, 'Ninguno para hoy.')]),
    prox.length ? h('details', {}, h('summary', {}, 'Próximos (' + prox.length + ')'), ...prox.map(fila)) : null));
}

/* Hoy → "Pedidos de la web" (13/12): la página de venta crea la venta sola (función pedido-web). Acá se ve lo que hay que
   hacer con cada una, sin ir a buscarla: los pagados para coordinar la entrega, las transferencias a confirmar (con un botón
   para marcarlas pagadas cuando llega la plata) y los que esperan el pago (Mercado Pago, Abitab o RedPagos). Últimos 7 días. */
const esWeb = v => String(v.externo_id || '').startsWith('web:');
function bloqueWeb(app) {
  const desde = sumar(hoy(), -7);
  const l = (S.ventas || []).filter(v => esWeb(v) && String(v.fecha || '') >= desde && ['Falta pago', 'Para enviar'].includes(v.estado))
    .sort((a, b) => String(b.creada || b.fecha).localeCompare(String(a.creada || a.fecha)));
  if (!l.length) return;
  const items = v => (v.items || []).map(i => (i.q || 1) + '× ' + String(i.n || '').replace(/^MXC\s+/i, '')).join(', ');
  const fila = v => {
    const pagada = v.estado === 'Para enviar', transf = /Transferencia/i.test(v.pago || '');
    // Marito (21/12): "todos dicen pagos por web y no es así": se dice cómo pagó de verdad
    const estado = pagada ? ['ok', (v.mp_pago_id || /Mercado Pago/i.test(v.pago || '') ? 'Pagó con Mercado Pago' : 'Transferencia confirmada') + ': coordiná la entrega'] : transf ? ['warn', 'Transferencia a confirmar'] : ['', 'Esperando el pago (Mercado Pago, Abitab o RedPagos)'];
    return h('div', { class: 'card web-fila' },
      h('div', { class: 'row' }, h('a', { class: 'sp', href: v.empresa_id ? '#/empresa/' + v.empresa_id : '#/ventas' }, h('b', {}, v.cliente)), h('b', {}, pesos(v.total))),
      h('small', {}, [items(v), v.entrega, [v.direccion, v.ciudad].filter(Boolean).join(', '), v.telefono, vinoDe(v) && 'vino de ' + vinoDe(v)].filter(Boolean).join(' · ')),
      h('div', { class: 'row rt-acciones' }, h('span', { class: 'chip ' + estado[0] }, estado[1]),
        !pagada && transf ? h('button', { type: 'button', class: 'ok', onclick: ev => {
          if (!confirm('¿Ya viste los ' + pesos(v.total) + ' de ' + v.cliente + ' en la cuenta?')) return;
          ev.currentTarget.disabled = true; v.estado = 'Para enviar'; guardar(); etapaSegunVenta(v);
          if (v.empresa_id) nota(v.empresa_id, 'nota', 'interno', 'Llegó la transferencia del pedido web: ' + pesos(v.total));
          toast('Pagado: ' + pesos(v.total)); ruta();
        } }, ico('check', 16), ' Llegó la plata') : null),
      pagada ? null : recuperarWeb(v));
  };
  // un solo intento por celular (el más nuevo): si reintentó, los demás no se muestran
  const vistos = new Set();
  const l2 = l.filter(v => { if (v.estado !== 'Falta pago') return true; const k = celularUY(v.telefono) || v.id; if (vistos.has(k)) return false; vistos.add(k);
    return !l.some(o => o !== v && o.estado === 'Para enviar' && celularUY(o.telefono) === celularUY(v.telefono)); });
  l.splice(0, l.length, ...l2);
  app.append(h('section', { class: 'card web-caja', 'aria-label': 'Pedidos de la web' },
    h('div', { class: 'row' }, h('h3', { class: 'sp' }, 'Pedidos de la web'), h('b', {}, String(l.length))), ...l.map(fila)));
}

/* Pedidos web pagados (18/12, Joaquín: "una sección en el crm… pedidos web pero solo los que se pagan en la web y que se arme
   automáticamente el mensaje que se usa para los envíos con todo detallado como se pasa al grupo de logística para que el que
   coordina solo tenga que copiar"). Formato del grupo "Pedidos MXC Perfumería" (lo leyó la sesión de las páginas, memoria
   mxc-pedidos-web-al-grupo): una línea por dato y sin la ✅, que la pone el que despacha.
     envío:  nombre / perfumes / celular / dirección / "ya pago"      retiro:  "pickup - ya pago <nombre>" / perfumes / celular
     regalo: + "🎁 regalo para <nombre>: sin el precio a la vista"
   Pagado = la venta web está en "Para enviar" (Mercado Pago aprobado, o transferencia marcada "Llegó la plata"). Uno por pedido:
   los intentos repetidos del mismo celular con el mismo total y perfumes se muestran una sola vez. */
const celularUY = t => { const d = String(t || '').replace(/\D/g, '').slice(-8); return d.length === 8 ? '0' + d.slice(0, 2) + ' ' + d.slice(2, 5) + ' ' + d.slice(5) : String(t || ''); };
const perfumesTxt = v => (v.items || []).map(i => ((+i.q || 1) > 1 ? (+i.q) + ' ' : '') + String(i.n || (typeof PROD !== 'undefined' && PROD[i.c] && PROD[i.c].n) || i.c || 'perfume').replace(/^MXC\s+/i, '')).join(', ');
// zona del cadete: SOLO Montevideo, Ciudad de la Costa, Pando y Las Piedras (Joaquín, 22/12). Salinas, Atlántida, Toledo, etc. van por DAC: se marca en rojo antes de pasarlo al grupo
const FUERA_ZONA = /\b(salto|paysand[uú]|rivera|tacuaremb[oó]|artigas|durazno|florida|flores|lavalleja|minas|maldonado|punta del este|rocha|treinta y tres|cerro largo|melo|soriano|mercedes|r[ií]o negro|fray bentos|san jos[eé]|trinidad|colonia(?! nicolich)|toledo|barros blancos|neptunia|pinamar|salinas|marindia|atl[aá]ntida|parque del plata|costa de oro)(?![a-záéíóúñ])/i;
const fueraDeZona = v => /^Cadete/i.test(v.entrega || '') && FUERA_ZONA.test(String(v.ciudad || ''));
function mensajeGrupo(v) {
  const dir = String(v.direccion || ''), regalo = /^🎁 REGALO para (.+?): entregar sin el precio/.exec(dir);
  const lugar = (regalo ? dir.split(' · ').slice(1).join(' · ') : dir).trim();
  const retiro = /^Retiro/i.test(v.entrega || '');
  const lineas = retiro
    ? ['pickup - ya pago ' + v.cliente, perfumesTxt(v), celularUY(v.telefono)]
    : [v.cliente, perfumesTxt(v), celularUY(v.telefono), [lugar, v.ciudad].filter(Boolean).join(', '), 'ya pago'];
  if (regalo) lineas.push('🎁 regalo para ' + regalo[1] + ': sin el precio a la vista');
  return lineas.filter(Boolean).join('\n');
}
const COPIADOS_KEY = 'mxc-grupo-copiados';
const copiados = () => { try { return new Set(JSON.parse(localStorage.getItem(COPIADOS_KEY)) || []); } catch (_) { return new Set(); } };
const marcarCopiado = id => { const s = copiados(); s.add(String(id)); try { localStorage.setItem(COPIADOS_KEY, JSON.stringify([...s].slice(-300))); } catch (_) {} };
let PW_SOLO_MP = false;
function pedidosWebPagados() {
  const desde = sumar(hoy(), -14), vistos = new Map();
  const l = (S.ventas || []).filter(v => esWeb(v) && v.estado === 'Para enviar' && String(v.fecha || '') >= desde)
    .sort((a, b) => String(b.creada || b.fecha).localeCompare(String(a.creada || a.fecha)));
  for (const v of l) {   // uno por pedido: mismo celular, mismo total y mismos perfumes → el más nuevo
    const k = String(v.telefono || '').replace(/\D/g, '').slice(-8) + '|' + Math.round(+v.total || 0) + '|' + perfumesTxt(v);
    if (!vistos.has(k)) vistos.set(k, { v, repetidos: 0 }); else vistos.get(k).repetidos++;
  }
  return [...vistos.values()];
}
function vPedidosWeb(app) {
  app.append(volver('#/ventas', 'Ventas'), h('h2', {}, 'Pedidos web pagados'),
    h('p', { class: 'intro' }, 'Los pedidos de la página que ya se pagaron y falta despachar, con el mensaje armado como se pasa al grupo de logística. Tocá "Copiar para el grupo" y pegalo en el grupo.'));
  const filtro = h('div', { class: 'row emb-periodo' }, [[false, 'Todos los pagados'], [true, 'Solo Mercado Pago']].map(([k, n]) =>
    h('button', { type: 'button', class: PW_SOLO_MP === k ? '' : 'sec', 'aria-pressed': String(PW_SOLO_MP === k), onclick: () => { PW_SOLO_MP = k; ruta(); } }, n)));
  const lista = pedidosWebPagados().filter(x => !PW_SOLO_MP || x.v.mp_pago_id || /Mercado Pago/i.test(x.v.pago || ''));
  app.append(filtro);
  if (!lista.length) return app.append(vacio('No hay pedidos web pagados para despachar.', 'cart'));
  const ya = copiados();
  for (const { v, repetidos } of lista) {
    const msg = mensajeGrupo(v), mp = !!v.mp_pago_id || /Mercado Pago/i.test(v.pago || '');
    const estadoCopia = h('small', { class: 'pw-copiado' }, ya.has(String(v.id)) ? '✓ Ya lo copiaste' : '');
    app.append(h('div', { class: 'card pw-fila' + (fueraDeZona(v) ? ' pw-alerta' : '') },
      h('div', { class: 'row' }, h('a', { class: 'sp', href: v.empresa_id ? '#/hilo/' + v.empresa_id : '#/ventas' }, h('b', {}, v.cliente)), h('b', {}, pesos(v.total))),
      h('small', {}, ['Pedido web #' + v.id, fmtF(v.fecha), mp ? 'Pagó con Mercado Pago' : 'Transferencia confirmada', repetidos ? 'tenía ' + (repetidos + 1) + ' intentos: se muestra uno' : ''].filter(Boolean).join(' · ')),
      fueraDeZona(v) ? h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 18), h('div', {}, 'Ojo: eligió cadete (Montevideo, Costa, Pando y Las Piedras) pero la ciudad es "' + v.ciudad + '". Confirmá con el cliente antes de pasarlo.')) : null,
      h('pre', { class: 'pw-msg' }, msg),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { copiarTexto(msg, 'Copiado: pegalo en el grupo'); marcarCopiado(v.id); estadoCopia.textContent = '✓ Ya lo copiaste'; } }, ico('receipt', 18), ' Copiar para el grupo'), estadoCopia)));
  }
}
Object.assign(VISTAS, { pedidos: vPedidosWeb });

/* Envío con POS (20/12, Joaquín: "una opción para marcar envío con POS y el día que se manda"). Se marca el día y la base manda sola
   al cliente un WhatsApp ese día a las 9:00 (recordatorio con monto, sin recargo, sin efectivo) y a las 14:00 (salió el cadete).
   Los manda pedido-web (acción 'recordatorios', conexión 42). Nunca se puede elegir domingo, 24, 25 y 26/12 ni 1/1: no hay reparto. */
const SIN_REPARTO = ['12-25', '01-01'], SIN_REPARTO_FECHA = ['2026-12-24', '2026-12-26'];   // las sueltas: Joaquín 23/12, "no se reparte ni 24, ni 25 ni 26"
const DIAS_LARGO = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const esFeriado = iso => SIN_REPARTO.includes(iso.slice(5)) || SIN_REPARTO_FECHA.includes(iso);
const hayReparto = iso => new Date(iso + 'T12:00:00').getDay() !== 0 && !esFeriado(iso);
// próximo día de reparto después de d: "mañana" o "el lunes 28"
function proxRepartoTxt(d = hoy()) { let p = sumar(d, 1); while (!hayReparto(p)) p = sumar(p, 1);
  return p === sumar(d, 1) ? 'mañana' : 'el ' + DIAS_LARGO[new Date(p + 'T12:00:00').getDay()].toLowerCase() + ' ' + +p.slice(8); }
const llegaHoy = (d = hoy(), hora = new Date().getHours()) => hayReparto(d) && hora < 13;
// El Pinar no abre el 1/1 (Joaquín, 1/1/2027) y vuelve el sábado 2 con su horario de siempre, de 8 a 14. Después de esa hora, los textos vuelven solos a los de siempre.
// Para otro feriado, cambiar solo esta línea
const RETIRO_AVISO = { desde: '2027-01-01', abre: '2027-01-02', hasta: 14, txt: 'desde el sábado 2, de 8 a 14', hoy: 'hoy, de 8 a 14' };
const retiroDesde = (d = hoy(), hora = new Date().getHours()) => d >= RETIRO_AVISO.desde && (d < RETIRO_AVISO.abre || (d === RETIRO_AVISO.abre && hora < RETIRO_AVISO.hasta)) ? (d === RETIRO_AVISO.abre ? RETIRO_AVISO.hoy : RETIRO_AVISO.txt) : '';
// cambia el horario fijo de retiro por el real en respuestas rápidas y borradores
const RX_HORARIO_RETIRO = /(de )?lun(es)? a vie(rnes)?( de)? 8 a 20( ?hs?)?( ?,| y)( los)? s[aá]b(ados?)?( de)? 8 a 14( ?hs?\b)?/gi;
const conHorarioRetiro = (t, d, hora) => { const r = retiroDesde(d, hora); return r ? String(t).replace(RX_HORARIO_RETIRO, r) : t; };
function diasDeReparto(n = 5) {
  const out = []; let d = hoy();
  for (let i = 0; out.length < n && i < 14; i++, d = sumar(d, 1)) if (hayReparto(d)) out.push(d);
  return out;
}
const horaUYAhora = () => new Intl.DateTimeFormat('es-UY', { timeZone: 'America/Montevideo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
function envioPOS(v) {
  if (!v || !db) return null;
  const marcado = !!v.envio_fecha && /^POS/i.test(v.pago || ''), rec = (v.recordatorios && v.recordatorios.dia === v.envio_fecha) ? v.recordatorios : {};
  if (['Entregado', 'Cancelado'].includes(v.estado) && !marcado) return null;
  const caja = h('div', { class: 'envio-pos' });
  const nomDia = iso => iso === hoy() ? 'hoy' : iso === sumar(hoy(), 1) ? 'mañana' : fechaPedido(iso);
  const abrir = () => {
    const ahora = horaUYAhora();
    caja.replaceChildren(h('b', {}, '¿Qué día sale con el cadete?'),
      h('div', { class: 'pv-fechas' }, diasDeReparto(5).map(iso => h('button', { type: 'button', 'aria-checked': String(iso === v.envio_fecha), role: 'radio', onclick: () => {
        v.envio_fecha = iso; v.pago = PAGOS[3]; if (!/^Cadete/.test(v.entrega || '')) v.entrega = ENTREGAS[0];
        guardar(); if (v.empresa_id) nota(v.empresa_id, 'nota', 'interno', 'Envío con POS el ' + fechaPedido(iso) + ': le llegan avisos a las 9:00 y a las 14:00.');
        toast('Envío con POS ' + nomDia(iso) + ': avisos a las 9:00 y 14:00'); ruta();
      } }, h('b', {}, iso === hoy() ? 'Hoy' : iso === sumar(hoy(), 1) ? 'Mañana' : DIAS_LARGO[new Date(iso + 'T12:00:00').getDay()]), h('small', {}, fmtF(iso).slice(0, 5))))),
      ahora >= '09:00' && diasDeReparto(1)[0] === hoy() ? h('small', {}, 'Si elegís hoy: el aviso de las 9:00 ya no sale' + (ahora < '14:00' ? '; el de las 14:00 sí.' : ' y el de las 14:00 tampoco.')) : null,
      h('small', {}, 'Con POS el envío son ' + pesos(ENVIO_CADETE) + ' siempre. Esta venta está en ' + pesos(v.total || 0) + ' y ese es el monto que se le avisa: fijate que ya lo incluya.'),
      h('button', { type: 'button', class: 'sec', onclick: () => pintar() }, 'Cancelar'));
  };
  const pintar = () => {
    if (marcado) caja.replaceChildren(h('div', { class: 'row' }, h('span', { class: 'sp' }, '🚚 Sale con POS ' + nomDia(v.envio_fecha) + (v.envio_fecha === sumar(hoy(), 1) ? ' (' + fechaPedido(v.envio_fecha) + ')' : '')),
        h('button', { type: 'button', class: 'sec', onclick: abrir }, 'Cambiar día')),
      h('small', {}, 'Aviso 9:00: ' + (rec.manana || 'pendiente') + ' · Aviso 14:00: ' + (rec.cadete || 'pendiente')));
    else caja.replaceChildren(h('button', { type: 'button', class: 'sec', onclick: abrir }, '🚚 Envío con POS'));
  };
  pintar();
  return caja;
}

/* ---------- Para recuperar (21/12, Joaquín eligió "Lista para recuperar") ----------
   En la base: 152 contactos a los que se les pasó precio en 7 días y no compraron. Acá salen los que se quedaron callados:
   le pasamos un precio ("$…") en los últimos 7 días, lo último lo dijimos nosotros hace más de 12 h, no compró en 14 días,
   no está Ganado/Perdido ni en "no contactar". Primero los que todavía se pueden escribir desde el CRM (24 h desde su último mensaje).
   Botones: ir al chat (manda por la API, o plantilla si pasó la ventana), copiar el mensaje sugerido, o "No insistir"
   (vuelve a aparecer si se le pasa otro precio después). */
// 28/12 (Joaquín: "uno de 3 días, otro de 5 días y otro de 7 días… 4 seguimientos"): el primero sale solo a las horas (seguimiento-auto);
// los de 3, 5 y 7 días se mandan de a uno, porque pasadas las 24 h Meta no deja mandar texto libre desde un programa.
// Los días se cuentan desde lo último que dijo el cliente. Si contesta, se corta solo y la cuenta empieza de nuevo.
const REC = { diasPrecio: 12, dias: [3, 5, 7], entre: 2, diasSinCompra: 14 };
const REC_PERF = [[/sauvage/i, 'el Sauvage'], [/polo|blue/i, 'el Polo Blue'], [/my ?way/i, 'el My Way'], [/olymp/i, 'el Olympéa'],
  [/la vie|vida es bella|belle/i, 'el La Vie Est Belle'], [/invictus/i, 'el Invictus'], [/phantom/i, 'el Phantom'], [/(\ba(cq|q|g)ua\s*di\s*gi[oòó]|\b(di|de)\s+gi[oòó])(?!ia|r)/i, 'el Acqua di Giò'], [/\b212\b/i, 'el 212 VIP Rosé']];
// solo datos confirmados: promo $790 hasta el 31/1 y $990 desde el 1/2 (Joaquín 22/12), entrega en el día en la zona del cadete si confirma antes de las 13
// (lunes a sábado), DAC al interior en 1 o 2 días, Nochebuena si pide antes de las 13 del 23/12 (el 24 no hay reparto) (solo zona del cadete). Auditor 21/12.
const REC_CADETE = /(montevideo|\bmvd\b|costa|pinar|solymar|lagomar|shangril|las piedras|carrasco|pocitos|cord[oó]n|malv[ií]n|buceo|prado|la blanqueada|parque batlle|punta carretas|col[oó]n|sayago|piedras blancas|maro[ñn]as|la teja|tres cruces|parque rod[oó]|aguada|reducto|atahualpa|paso molino|manga|pando)/i;
const REC_INTERIOR = /(interior|\bdac\b|agencia)/i;
const zonaRecuperar = (e, txt) => { const z = [e.departamento, e.localidad, e.direccion, txt].join(' ');
  return REC_INTERIOR.test(z) || FUERA_ZONA.test(z) ? 'interior' : REC_CADETE.test(z) ? 'cadete' : 'sin dato'; };
function entregaRec(zona, d, ahoraH) {   // cuándo le llega, según la zona, la hora y los días sin reparto
  if (zona === 'interior') return ' Va por DAC: llega en 1 o 2 días y el envío sale entre $220 y $250.';
  const llega = hayReparto(d) && ahoraH < 13 ? 'pidiéndolo antes de las 13 te llega hoy' : 'si lo pedís hoy, te llega ' + proxRepartoTxt(d);
  return zona === 'cadete' ? ' ' + llega.charAt(0).toUpperCase() + llega.slice(1) + '.' : ' En Montevideo, Costa y Las Piedras, ' + llega + '.';
}
function textoRecuperar(r, d = hoy(), ahoraH = new Date().getHours()) {   // d y ahoraH: para probar otros días
  // auditor 21/12: con un usuario de IG pegado ("¡Hola Juliocastiglioni!") se nota la máquina. Nombre cargado → su primera palabra;
  // usuario (IG · …) → solo si la primera parte tiene hasta 8 letras ("diego.perez" → Diego). Si no, "¡Hola!"
  const crudo = String(r.e.nombre || ''), esUsuario = /^(IG|FB|WA|TikTok) · /.test(crudo);
  const nom = crudo.replace(/^(IG|FB|WA|TikTok) · /, '').split(/[\s._\d-]/)[0];
  const saludo = nom && /^[a-záéíóúñ]{3,}$/i.test(nom) && (!esUsuario || nom.length <= 8) ? '¡Hola ' + nom.charAt(0).toUpperCase() + nom.slice(1).toLowerCase() + '!' : '¡Hola!';
  // auditor 25/12: corto, según lo último que dijo, sin prometer una reserva y terminando en una pregunta fácil
  const dijo = String((r.ultIn || {}).resumen || '').replace(/\s+/g, ' '), promo = d <= PRECIO.promoHasta, u = precioUnidad(d);
  const n = [2, 3].find(k => r.monto === k * PRECIO.promo || r.monto === k * PRECIO.lista) || 1;
  const abreR = retiroDesde(d, ahoraH);   // El Pinar sin abrir: se dice desde cuándo (nunca "cerrado")
  if (REC_LUGAR.test(dijo) && r.zona !== 'interior' && abreR) return saludo + ' Podés retirar ' + abreR + ', en Animal Club El Pinar, Av. Giannattasio 5288, o te lo llevamos ' + proxRepartoTxt(d) + (r.zona === 'cadete' ? '' : ' si estás en Montevideo, Costa o Las Piedras') + '. ¿Qué te queda mejor?';
  if (REC_LUGAR.test(dijo) && r.zona !== 'interior') return saludo + ' Podés retirar en Animal Club El Pinar, Av. Giannattasio 5288, o te lo llevamos. ¿Qué te queda mejor?';
  if (!r.perfume && n === 1 && promo && QC_SI.test(dijo)) return saludo + ' ¿Seguís queriendo el perfume? 💙 Decime cuál y tu ' + (r.zona === 'interior' ? 'ciudad' : 'barrio') + ', y te paso el total.';
  const abre = n > 1 ? ' ¿Seguís queriendo los ' + n + '? 💙' : r.perfume ? ' ¿Seguís queriendo ' + r.perfume + '? 💙' : ' ¿Seguís buscando perfume? 💙';
  const total = n > 1 ? 'Te quedan en ' + pesos(n * u) : r.perfume ? 'Está ' + pesos(u) : 'Están ' + pesos(u);
  // si ya terminó la promo se le avisa el precio nuevo (Ley 17.250)
  const precio = !promo ? ' Terminó la promo: cada perfume vuelve a ' + pesos(PRECIO.lista) + (n > 1 ? ' (los ' + n + ', ' + pesos(n * u) + ').' : '.')
    : d === PRECIO.promoHasta ? ' ' + total + ' solo hasta hoy: mañana vuelve a ' + pesos(PRECIO.lista) + '.' : ' ' + total + ' hasta el 31/1.';
  const entrega = entregaRec(r.zona, d, ahoraH);
  const gratis = r.zona === 'interior' || n === 1 ? '' : (r.zona === 'cadete' ? ' El' : ' Ahí el') + ' envío es gratis con transferencia o Mercado Pago.';   // auditor 28/12: con 1 se cuenta cuando conteste
  const cierre = !r.perfume && n === 1 ? ' ¿Cuál te gustó? Si querés, te ayudo a elegir.' : r.zona === 'sin dato' ? ' ¿De qué barrio sos?' : n > 1 ? ' ¿Te los mando?' : ' ¿Te lo mando?';
  return saludo + abre + precio + entrega + gratis + cierre;
}
const REC_NOTA = /^Tanda de recuperación/;
const REC_LUGAR = /d[oó]nde (est[aá]|queda|se encuentra|los encuentro|tienen|retir)|ubicad|ubicaci[oó]n|\blocal\b/i;
// nuestro mensaje de recuperación (el texto de textoRecuperar): uno solo por cotización, y no cuenta como "le pasamos precio" aunque diga $790
const REC_NUESTRO = /¿Pudiste pensarlo\?|último día de la promo a \$790|¿Seguís (queriendo|buscando)|o te lo llevamos[^.]*\. ¿Qué te queda mejor|¿Te quedó alguna duda con|Te escribo por última vez por/i;
// el cliente ya cerró el tema: no se le insiste
const REC_NO = /no,? (muchas )?gracias|no (lo |la |los |las )?quiero|no me interesa|ya (lo |la |los |las )?compr[eé]|me lleg[oó]|sin efecto|cancel(o|a|ar|ad[oa]|alo|emos)\b/i;
/* los días en que se le hizo un seguimiento a mano (el mensaje que se ve en el chat y la nota de la tanda son el mismo: cuenta el día) */
const recToques = (l, desde) => [...new Set(l.filter(m => rtT(m.fecha) > desde && ((m.canal === 'nota' && REC_NOTA.test(m.resumen || '')) || (m.canal !== 'nota' && dirEf(m) === 'out' && REC_NUESTRO.test(m.resumen || '')))).map(m => String(m.fecha).slice(0, 10)))].sort();
/* el texto de cada seguimiento: el de 3 días retoma lo que dijo; el de 5 saca la duda; el de 7 avisa que es el último. Solo datos confirmados. */
function textoRonda(r, d = hoy(), ahoraH = new Date().getHours()) {
  const base = textoRecuperar(r, d, ahoraH); if (!r.ronda) return base;
  const saludo = base.match(/^¡Hola[^!]*!/)[0], perf = r.perfume ? r.perfume : 'los perfumes', u = precioUnidad(d), promo = d <= PRECIO.promoHasta;
  // auditor 28/12: "inspiración" y no "originales"; pregunta fácil; el último no pide disculpas ni ofrece el no
  if (r.ronda === 1) return saludo + ' ¿Te quedó alguna duda con ' + perf + '? 💙 ' + (r.perfume ? 'Es una inspiración' : 'Son inspiraciones') + ', Eau de Parfum de 100 ml, y dura' + (r.perfume ? '' : 'n') + ' más de 8 horas en la piel. Tenemos 5,0 en Google con más de 90 opiniones. ¿Es para vos o para regalar?';
  return saludo + ' Te escribo por última vez por ' + perf + ' 💙 ' + (promo ? (r.perfume ? 'Sigue a ' : 'Siguen a ') + pesos(u) + (d === PRECIO.promoHasta ? ' solo hasta hoy.' : ' hasta el 31/1.') : 'Cada uno está ' + pesos(u) + '.') + entregaRec(r.zona, d, ahoraH) + (r.perfume ? ' ¿Te lo mando?' : ' ¿Cuál te mando?');
}
let recCache = null, recFirma = '';
function paraRecuperar() {
  const msgs = todosMsgs(), firma = hoy() + new Date().getHours() + '|' + msgs.length + '|' + (S.ventas || []).length + '|' + EMP.reduce((a, e) => a + ((e.campos || {}).rec_no ? 1 : 0) + (e.etapa || '').length, 0);
  if (recCache && firma === recFirma) return recCache;
  const ahoraT = Date.now(), porEmp = new Map();
  for (const m of msgs) if (m.empresa_id && m.fecha && ahoraT - rtT(m.fecha) <= 30 * DIA_MS) { const l = porEmp.get(m.empresa_id) || []; l.push(m); porEmp.set(m.empresa_id, l); }
  const out = [];
  for (const [id, l] of porEmp) {
    const e = POR_ID.get(id); if (!e || bloqueada(e) || ['Ganado', 'Perdido'].includes(e.etapa) || esRevendedor(e)) continue;
    if ((S.ventas || []).some(v => v.empresa_id === id && v.estado !== 'Cancelado' && ahoraT - rtT(v.fecha) <= REC.diasSinCompra * DIA_MS)) continue;
    const hab = l.filter(m => m.canal !== 'nota' && dirEf(m) !== 'int').sort((a, b) => rtT(a.fecha) - rtT(b.fecha));
    const ult = hab[hab.length - 1]; if (!ult || dirEf(ult) !== 'out') continue;
    const precioM = [...hab].reverse().find(m => dirEf(m) === 'out' && !REC_NUESTRO.test(m.resumen || '') && vcMonto(m.resumen) && ahoraT - rtT(m.fecha) <= REC.diasPrecio * DIA_MS); if (!precioM) continue;
    const no = (e.campos || {}).rec_no; if (no && rtT(precioM.fecha) <= rtT(no)) continue;
    const ultIn = [...hab].reverse().find(m => dirEf(m) === 'in'), desde = rtT((ultIn || precioM).fecha), callado = Math.floor((ahoraT - desde) / DIA_MS);
    // cuántos seguimientos a mano ya tuvo desde que se calló, y si toca el que sigue
    const toques = recToques(l, desde), ronda = toques.length; if (ronda >= REC.dias.length || callado < REC.dias[ronda]) continue;
    if (ronda && rtT(hoy()) - rtT(toques[ronda - 1]) < REC.entre * DIA_MS) continue;
    if (ultIn && REC_NO.test(String(ultIn.resumen || '').replace(/\s+/g, ' '))) continue;
    // el perfume: el mensaje más nuevo del cliente que nombra uno solo
    let perfume = '';
    for (const m of [...hab].reverse()) { if (dirEf(m) !== 'in') continue; const hits = REC_PERF.filter(([re]) => re.test(m.resumen || '')); if (hits.length === 1) { perfume = hits[0][1]; break; } if (hits.length > 1) break; }
    const ventanaH = ultIn && ['whatsapp', 'instagram', 'facebook'].includes(ultIn.canal) ? 24 - (ahoraT - rtT(ultIn.fecha)) / 36e5 : -1;
    const auto = l.filter(m => m.canal === 'nota' && /^Seguimiento automático/.test(m.resumen || '')).length;
    const zona = zonaRecuperar(e, hab.filter(m => dirEf(m) === 'in').map(m => m.resumen || '').join(' '));   // solo lo que dijo el cliente (22/12: nuestro texto mencionaba "interior")
    out.push({ e, ronda, callado, zona, monto: vcMonto(precioM.resumen), precioF: precioM.fecha, ultIn, canal: (ultIn || ult).canal, ventanaH, perfume, auto });
  }
  out.sort((a, b) => a.ronda - b.ronda || rtT(b.precioF) - rtT(a.precioF));   // primero el de 3 días, que es el más fresco
  recFirma = firma; recCache = out; return out;
}
/* Tanda para recuperar (25/12, Joaquín: "Sí, armala"). Elegís cuántos y salen de a uno: copiar usuario, copiar mensaje, "Ya lo mandé, siguiente".
   Si todavía está dentro de las 24 h, se manda desde acá con un toque. Tope por día: muchos mensajes iguales seguidos pueden bloquear la cuenta.
   Queda anotado como nota interna (no como mensaje): lo mandado desde el celu ya entra solo al chat y se duplicaría. */
const REC_TOPE = 40;
let REC_COLA = null;   // { ids, i, hechos }: sigue viva si se redibuja la pantalla
const recHoy = () => new Set(todosMsgs().filter(m => String(m.fecha || '').slice(0, 10) === hoy()
  && ((m.canal === 'nota' && REC_NOTA.test(m.resumen || '')) || (m.canal !== 'nota' && dirEf(m) === 'out' && REC_NUESTRO.test(m.resumen || '')))).map(m => m.empresa_id)).size;
const REC_ORDEN = { instagram: 1, facebook: 2, whatsapp: 3 };
function candidatosRecuperar(n) {   // los primeros n de la lista, juntos por canal para no saltar de una app a otra
  return paraRecuperar().filter(r => REC_ORDEN[r.canal]).slice(0, n).map((r, i) => ({ r, i, o: r.ventanaH > 0 ? 0 : REC_ORDEN[r.canal] })).sort((a, b) => a.o - b.o || a.i - b.i).map(x => x.r);
}
function recDato(r) {   // con qué buscarlo en la app
  const nom = String(r.e.nombre || '').replace(/^(IG|FB|WA|TikTok) · /, '');
  if (r.canal === 'whatsapp') return r.e.telefono ? ['celular', celularUY(r.e.telefono)] : ['nombre', nom];
  if (r.canal === 'instagram') return r.e.instagram ? ['usuario', String(r.e.instagram).replace(/^@/, '')] : ['nombre', nom];
  return ['nombre', nom];
}
function bloqueTandaRec() {
  const zona = h('section', { class: 'card tanda-rec', 'aria-label': 'Tanda para recuperar' });
  const cerrar = () => { REC_COLA = null; recCache = null; ruta(); };
  const hecho = (r, nt) => { if (nt) nota(r.e.id, 'nota', 'interno', nt); recCache = null; };   // el próximo seguimiento sale solo a la lista cuando toca
  const noInsistir = r => {
    const e = POR_ID.get(r.e.id) || r.e; cambiar(e.id, { campos: { ...(e.campos || {}), rec_no: new Date().toISOString() } }, ['rec_no']); recCache = null; };
  const paso = () => {
    const T = REC_COLA, l = paraRecuperar(); let r = null;
    while (T.i < T.ids.length && !(r = l.find(x => x.e.id === T.ids[T.i]))) T.i++;   // contestó, compró o ya se le mandó: se pasa solo
    if (!r) { zona.replaceChildren(h('b', {}, '✓ Terminaste la tanda'), h('small', {}, 'Hoy van ' + recHoy() + '. Si contestan, aparecen en la Bandeja.'), h('button', { type: 'button', class: 'sec', onclick: cerrar }, 'Volver')); return; }
    const texto = textoRonda(r), [que, dato] = recDato(r), nom = NOM_CANAL[r.canal], app = r.canal === 'whatsapp' ? 'el WhatsApp Business' : r.canal === 'facebook' ? 'Messenger' : 'Instagram';
    const abierto = r.ventanaH > 0 && (r.canal === 'whatsapp' || hayMeta(r.e, r.canal));
    const mandar = h('button', { type: 'button', class: 'ok', onclick: () => {
      const ta = { value: texto, focus() {}, _despues() { hecho(r); T.i++; } };
      return r.canal === 'whatsapp' ? enviarWA(r.e, ta, null, mandar) : enviarMeta(r.e, r.canal, ta, null, mandar);
    } }, ico('message', 16), ' Mandar ahora por ' + nom);
    zona.replaceChildren(...[
      h('div', { class: 'row' }, h('b', { class: 'sp' }, nom + ' · ' + (T.i + 1) + ' de ' + T.ids.length + ' · día ' + REC.dias[r.ronda]), h('button', { type: 'button', class: 'sec', onclick: cerrar }, 'Cortar')),
      h('div', { class: 'row' }, h('b', { class: 'sp' }, r.e.nombre || 'Sin nombre'), h('a', { href: '#/hilo/' + r.e.id }, 'Ver chat')),
      r.ultIn ? h('small', { class: 'rec-dijo' }, 'Lo último que dijo: “' + String(r.ultIn.resumen || '').slice(0, 110) + '”') : null,
      h('div', { class: 'pw-msg' }, texto),
      abierto ? h('small', {}, 'Todavía se le puede escribir desde acá.') : h('small', {}, 'Buscalo en ' + app + ' del celu y pegale el mensaje.'),
      abierto ? mandar : h('div', { class: 'row rec-acc' },
        h('button', { type: 'button', onclick: () => copiarTexto(dato, 'Copiado: ' + dato) }, ico(que === 'celular' ? 'phone' : 'search', 16), ' 1. Copiar ' + que),
        h('button', { type: 'button', onclick: () => copiarTexto(texto, 'Mensaje copiado') }, ico('link', 16), ' 2. Copiar mensaje')),
      h('div', { class: 'row rec-acc' },
        abierto ? null : h('button', { type: 'button', class: 'ok', onclick: () => { hecho(r, 'Tanda de recuperación: seguimiento de ' + REC.dias[r.ronda] + ' días mandado por ' + nom + ' desde el celu'); toast('Anotado: ' + r.e.nombre); T.i++; paso(); } }, ico('check', 16), ' Ya lo mandé, siguiente'),
        h('button', { type: 'button', class: 'sec', onclick: () => { T.i++; paso(); } }, 'Saltear'),
        h('button', { type: 'button', class: 'sec', onclick: () => { noInsistir(r); T.i++; paso(); } }, 'No insistir'))].filter(Boolean));
  };
  if (REC_COLA) { paso(); return zona; }
  const van = recHoy(), hay = paraRecuperar().filter(r => REC_ORDEN[r.canal]).length, max = Math.min(hay, Math.max(0, REC_TOPE - van));
  if (!max) { zona.append(h('b', {}, 'Tanda de hoy'), h('small', {}, hay ? 'Hoy ya van ' + van + ': seguí mañana, así la cuenta no parece spam.' : 'No queda nadie para escribirle.')); return zona; }
  let g = 0; try { g = parseInt(localStorage.getItem('mxc-rec-tanda'), 10) || 0; } catch (_) {}
  let n = Math.min(max, g > 0 ? g : 20);
  const num = h('b', { 'aria-live': 'polite' }), det = h('small', {}), ir = h('button', { type: 'button', class: 'enviar tanda-ir', onclick: () => { REC_COLA = { ids: candidatosRecuperar(n).map(r => r.e.id), i: 0 }; ruta(); } });
  const pinta = () => { const c = candidatosRecuperar(n), q = k => c.filter(r => r.canal === k).length;
    num.textContent = String(n); ir.textContent = 'Arrancar: ' + n + (n === 1 ? ' cliente' : ' clientes');
    det.textContent = ['instagram', 'facebook', 'whatsapp'].filter(q).map(k => NOM_CANAL[k] + ' ' + q(k)).join(' · ') + (van ? ' · hoy ya van ' + van : ''); };
  const mover = d => { n = Math.max(1, Math.min(max, d < 0 ? (Math.ceil(n / 5) - 1) * 5 : (Math.floor(n / 5) + 1) * 5)); try { localStorage.setItem('mxc-rec-tanda', String(n)); } catch (_) {} pinta(); };
  pinta();
  zona.append(h('h3', {}, 'Tanda de hoy'),
    h('div', { class: 'vr-perf-fila' }, h('span', { class: 'sp' }, 'Clientes'), h('button', { type: 'button', class: 'sec', 'aria-label': 'Menos clientes', onclick: () => mover(-1) }, '−'), num, h('button', { type: 'button', 'aria-label': 'Más clientes', onclick: () => mover(1) }, '+')),
    det, ir);
  return zona;
}
/* Cada cuánto se recontacta y cuánto rinde cada seguimiento (28/12, Joaquín: "que podamos ver cada cuánto se hacen los recontactos…
   así podemos optimizar el costo por resultado"). El automático sale de seguimiento_auto; los de 3, 5 y 7 días, de los mensajes. */
// Cada respuesta y cada venta se le anota a UN solo paso: el último que recibió antes (la venta, hasta 7 días después).
function recRinde(autos = []) {   // claves: a1, a2 (automáticos) y 0, 1, 2 (los de REC.dias)
  const out = {}, porEmp = new Map(), limite = Date.now() - 30 * DIA_MS, de = k => out[k] || (out[k] = { n: 0, c: 0, v: 0, plata: 0 });
  const meter = (id, x) => { const l = porEmp.get(id) || []; l.push(x); porEmp.set(id, l); };
  for (const m of todosMsgs()) if (m.empresa_id && m.fecha && rtT(m.fecha) > limite) {
    const toque = (m.canal === 'nota' && REC_NOTA.test(m.resumen || '')) || (m.canal !== 'nota' && dirEf(m) === 'out' && REC_NUESTRO.test(m.resumen || ''));
    if (toque) meter(m.empresa_id, { t: rtT(m.fecha), mano: String(m.fecha).slice(0, 10) }); else if (m.canal !== 'nota' && dirEf(m) === 'in') meter(m.empresa_id, { t: rtT(m.fecha), en: true });
  }
  for (const a of autos) meter(a.empresa_id, { t: new Date(a.creada).getTime(), auto: 'a' + a.paso });
  for (const [id, l] of porEmp) {
    l.sort((a, b) => a.t - b.t); let k = 0, dia = '', ult = null; const pasos = [];
    for (const x of l) {
      if (x.en) { if (ult != null) de(ult).c++; ult = null; k = 0; dia = ''; continue; }
      if (x.mano) { if (x.mano === dia || k >= REC.dias.length) continue; dia = x.mano; ult = k++; } else ult = x.auto;
      de(ult).n++; pasos.push({ k: ult, t: x.t });
    }
    if (pasos.length) for (const v of S.ventas || []) { if (v.empresa_id !== id || v.estado === 'Cancelado' || !v.fecha) continue;
      const fin = rtT(String(v.fecha).slice(0, 10)) + DIA_MS, p = [...pasos].reverse().find(y => y.t < fin); if (p && fin - p.t <= 8 * DIA_MS) { const o = de(p.k); o.v++; o.plata += +v.total || 0; } }
  }
  return out;
}
function bloqueCadencia(l) {
  const pct = o => o && o.n ? o.n + (o.n === 1 ? ' mandado · ' : ' mandados · ') + o.c + (o.c === 1 ? ' contestó · ' : ' contestaron · ') + o.v + (o.v === 1 ? ' compró' : ' compraron') + (o.v ? ' · ' + pesos(o.plata) : '') : 'todavía sin datos';
  const fila = (cuando, como, dato, hoyN) => h('div', { class: 'row plata-fila' }, h('div', { class: 'sp' }, h('span', {}, cuando, h('em', { class: 'plata-solo' }, como)), h('small', {}, dato)), hoyN == null ? null : h('b', {}, hoyN + ' hoy'));
  const autos = h('div', {}, fila('Primer seguimiento', 'solo', 'Buscando…')), manos = h('div', {});
  const pintarManos = R => manos.replaceChildren(...REC.dias.map((d, i) => fila('A los ' + d + ' días', 'a mano', pct(R[i]), l.filter(r => r.ronda === i).length))); pintarManos(recRinde());
  const caja = h('section', { class: 'card cadencia', 'aria-label': 'Cada cuánto se recontacta' }, h('h3', {}, 'Cada cuánto se recontacta'), autos,
    manos,
    h('small', {}, 'Últimos 30 días. La venta cuenta para el último mensaje que recibió, hasta 7 días después. Si responde o compra, se corta solo.'));
  if (!db) { autos.replaceChildren(fila('Primer seguimiento', 'solo', 'Necesita la base conectada')); return caja; }
  Promise.all([db.from('config').select('valor').eq('clave', 'seguimiento_auto_horas').maybeSingle(),
    db.from('seguimiento_auto').select('empresa_id,paso,creada').eq('estado', 'enviado').gte('creada', new Date(Date.now() - 30 * DIA_MS).toISOString()).order('creada', { ascending: false }).limit(1000)]).then(([c, s]) => {
    if (s.error) throw new Error(s.error.message);
    const H = { paso1: 12, paso2: 23, ...((c.data && c.data.valor) || {}) }, R = recRinde(s.data || []), de = p => pct(R['a' + p]); pintarManos(R);
    autos.replaceChildren(...[fila('A las ' + H.paso1 + ' horas', 'solo', de(1)), +H.paso2 ? fila('A las ' + H.paso2 + ' horas', 'solo', de(2)) : null].filter(Boolean));
  }).catch(() => autos.replaceChildren(fila('Primer seguimiento', 'solo', 'No se pudo leer cuánto rinde')));
  return caja;
}
function vRecuperar(app) {
  if (REC_COLA) { app.append(h('h2', {}, 'Para recuperar'), bloqueTandaRec()); return; }
  const l = paraRecuperar(), abiertos = l.filter(r => r.ventanaH > 0).length, plata = l.reduce((a, r) => a + (r.monto || 0), 0);
  app.append(h('h2', {}, 'Para recuperar'),
    h('p', { class: 'intro' }, 'Les pasaste precio, no contestaron más y no compraron. Cada uno aparece cuando le toca.'),
    h('p', { class: 'rec-total' }, l.length ? h('b', {}, l.length + (l.length === 1 ? ' cliente' : ' clientes') + ' · ' + pesos(plata) + ' cotizados') : 'Hoy no hay nadie para recuperar ✓',
      abiertos ? h('small', {}, ' · ' + abiertos + (abiertos === 1 ? ' se puede' : ' se pueden') + ' escribir desde acá') : null));
  if (l.length) app.append(bloqueTandaRec());
  app.append(bloqueCadencia(l));
  for (const r of l) {
    const dias = Math.floor((Date.now() - rtT(r.precioF)) / DIA_MS), texto = textoRonda(r);
    const estado = r.ventanaH > 0 ? ['ok', 'Se puede escribir: quedan ' + Math.max(1, Math.floor(r.ventanaH)) + ' h']
      // auditor 21/12: no hay plantilla de recuperación aprobada (ni medio de pago en Meta); con Coexistence se escribe desde el celu
      : r.canal === 'whatsapp' ? ['warn', 'Pasaron las 24 h: copiá el mensaje y mandalo desde el WhatsApp Business del celu'] : ['', 'Pasaron las 24 h: copiá el mensaje y mandalo desde la app de Instagram'];
    const fila = h('div', { class: 'card rec-fila' },
      h('div', { class: 'row' }, h('a', { class: 'sp', href: '#/hilo/' + r.e.id }, h('b', {}, r.e.nombre || 'Sin nombre')), r.monto ? h('b', {}, pesos(r.monto)) : null),
      h('small', {}, 'Seguimiento de ' + REC.dias[r.ronda] + ' días · callado hace ' + r.callado + ' · ' + (NOM_CANAL[r.canal] || r.canal || '') + (r.zona !== 'sin dato' ? ' · ' + (r.zona === 'cadete' ? 'zona cadete' : 'interior') : '') + ' · precio ' + (dias === 0 ? 'hoy' : dias === 1 ? 'ayer' : 'hace ' + dias + ' días') + (r.perfume ? ' · quería ' + r.perfume.replace(/^el /, '') : '') + (r.auto ? ' · ' + r.auto + ' seguimiento' + (r.auto > 1 ? 's' : '') + ' automático' + (r.auto > 1 ? 's' : '') : '')),
      r.ultIn ? h('small', { class: 'rec-dijo' }, 'Último del cliente: “' + String(r.ultIn.resumen || '').slice(0, 90) + '”') : null,
      h('span', { class: 'chip ' + estado[0] }, estado[1]),
      h('div', { class: 'pw-msg' }, texto),
      h('div', { class: 'row rec-acc' },
        h('a', { class: 'btn ok', href: '#/hilo/' + r.e.id }, ico('message', 18), ' Ir al chat'),
        h('button', { type: 'button', onclick: () => copiarTexto(texto, 'Mensaje copiado') }, ico('link', 18), ' Copiar mensaje'),
        h('button', { type: 'button', class: 'sec', onclick: () => {
          cambiar(r.e.id, { campos: { ...(r.e.campos || {}), rec_no: new Date().toISOString() } }, ['rec_no']); recCache = null; toast('Listo: no lo vuelvo a mostrar'); fila.remove();
        } }, 'No insistir')));
    app.append(fila);
  }
}
Object.assign(VISTAS, { recuperar: vRecuperar });


/* Pedidos web sin pagar (22/12, Joaquín: "Sí, sumalo"). Eligieron el perfume y dejaron el celular, pero no pagaron: es la venta más
   caliente que hay. Mensaje listo para Bruno (solo datos confirmados), copiar el celular para escribirle desde el WhatsApp Business del
   celu (nunca escribió: el CRM no puede mandarle texto libre), y "No compró" para sacarlo de Falta pago (se cancela, no se borra). */
function textoRecuperarWeb(v, d = hoy(), ahoraH = new Date().getHours()) {
  const crudo = String(v.cliente || '').replace(/^\[PRUEBA\]\s*/, ''), nom = crudo.split(/\s+/)[0];
  const saludo = nom && /^[a-záéíóúñ]{3,12}$/i.test(nom) ? '¡Hola ' + nom.charAt(0).toUpperCase() + nom.slice(1).toLowerCase() + '!' : '¡Hola!';
  const perf = (v.items || []).map(i => String(i.n || '').replace(/^MXC\s+/i, '')).filter(Boolean);
  const de = perf.length === 1 ? 'del ' + perf[0] : perf.length ? 'de tus ' + perf.length + ' perfumes' : 'de tu perfume';
  const proxTxt = proxRepartoTxt(d);
  const entrega = /^Cadete/i.test(v.entrega || '') ? (hayReparto(d) && ahoraH < 13 ? ' Si lo pagás antes de las 13, te llega hoy 🚚' : ' Si lo pagás hoy, te llega ' + proxTxt + ' 🚚')
    : /retiro|pinar/i.test(v.entrega || '') ? ' Lo retirás en El Pinar (Animal Club).' : /dac|agencia|interior/i.test(v.entrega || '') ? ' Va por DAC y llega en 1 o 2 días.' : '';
  return /Transferencia/i.test(v.pago || '')
    ? saludo + ' Te escribo por tu pedido ' + de + ' de MXC 💙 ¿Pudiste hacer la transferencia? Apenas la vemos, te lo mandamos.' + entrega
    : saludo + ' Vi que armaste el pedido ' + de + ' en la página de MXC y no se llegó a pagar. ¿Te ayudo a terminarlo? 💙' + entrega;
}
function recuperarWeb(v) {
  const texto = textoRecuperarWeb(v), cel = celularUY(v.telefono);
  return h('div', { class: 'web-recuperar' },
    h('small', {}, 'No terminó de pagar. Escribile desde el WhatsApp Business del celu:'),
    h('div', { class: 'pw-msg' }, texto),
    h('div', { class: 'row rec-acc' },
      h('button', { type: 'button', class: 'ok', onclick: () => copiarTexto(texto, 'Mensaje copiado') }, ico('link', 16), ' Copiar mensaje'),
      cel ? h('button', { type: 'button', onclick: () => copiarTexto(cel, 'Celular copiado: ' + cel) }, ico('phone', 16), ' Copiar celular') : null,
      h('button', { type: 'button', class: 'sec', onclick: () => {
        if (!confirm('¿' + v.cliente + ' no compró? La venta pasa a Cancelado (no se borra).')) return;
        const mismas = (S.ventas || []).filter(o => o.estado === 'Falta pago' && esWeb(o) && (o === v || (cel && celularUY(o.telefono) === cel)));
        mismas.forEach(o => { o.estado = 'Cancelado'; });
        guardar(); if (v.empresa_id) nota(v.empresa_id, 'nota', 'interno', 'Pedido web sin pagar: no compró (cancelado ' + mismas.map(o => '#' + o.id).join(', ') + ')');
        toast('Listo: lo saqué de Falta pago'); ruta();
      } }, 'No compró')));
}


// perfumes que el cliente nombró en el chat (últimos 7 días), en el orden en que los nombró, sin repetir
const PERF_COD = [[/sauvage/i, 'MXC-SAU'], [/polo|blue/i, 'MXC-POL'], [/my ?way/i, 'MXC-MYW'], [/olymp/i, 'MXC-OLY'], [/la vie|vida es bella|belle/i, 'MXC-LVB'],
  [/invictus/i, 'MXC-INV'], [/phantom/i, 'MXC-PHA'], [/(\ba(cq|q|g)ua\s*di\s*gi[oòó]|\b(di|de)\s+gi[oòó])(?!ia|r)/i, 'MXC-ADG'], [/\b212\b|vip ?ros/i, 'MXC-212']];
function perfumesDelChat(empId) {
  const desde = Date.now() - 7 * DIA_MS, out = [];
  const l = todosMsgs().filter(m => m.empresa_id === empId && m.resumen && dirEf(m) === 'in' && rtT(m.fecha) >= desde).sort((a, b) => rtT(a.fecha) - rtT(b.fecha));
  for (const m of l) for (const [re, c] of PERF_COD) if (re.test(m.resumen) && !out.includes(c) && PROD[c]) out.push(c);
  return out;
}

/* "Quieren comprar" (25/12, Joaquín: "Sí, armala"). Arriba de todo en Hoy: clientes que pidieron comprar, pagar o reservar y lo último
   lo escribieron ellos. Quedan afuera los que ya tienen la venta cargada, los revendedores, los resueltos y los que dijeron que no.
   La misma regla está en la base (conexión 62, quiere_comprar) para el aviso de Telegram: si se cambia una, cambiar la otra. */
const QC_SI = /(quiero|quisiera|quer[ií]a|me gustar[ií]a|voy a|vamos a|puedo) (comprar|pedir|encargar|reservar|llevar|hacer (el|un) pedido)|(c[oó]mo|d[oó]nde) (hago|compro|pago|pido|puedo (comprar|pagar|pedir)|(lo|la|los|las) (compro|pago|pido))|comprobante|transfer|dep[oó]sit|n[uú]mero de cuenta|pagu[eé]|pagar|si (lo |la )?(pago|compro|pido)|reserv[aeoé]|(^|[^a-záéíóúñ])(lo|la|los|las) (quiero|llevo|compro)|me llevo|quiero (uno|una|dos|tres|ese|esa|esos|\d|(el|la|los|las) (?!cat|precio|info|n[uú]mero|foto))|te confirmo|lo confirmo|confirmo el pedido/i;
const QC_NO = /no,? (muchas )?gracias|no (lo |la )?quiero|decid[ií] esperar|por ahora no|te aviso|le aviso|les aviso|no puedo|m[aá]s adelante|ya (lo |la )?(compr[eé]|arreglamos|recib[ií])|me lleg[oó]/i;
const QC_BOTON = /^(Mensaje:\s*)?Quiero (2 por|2 o más|comprar, ¿cómo)/i;
const QC_DIAS = 7;
function quierenComprar() {
  const out = [];
  for (const x of hilos()) {
    const e = x.e; if (x.ultDir !== 'in' || bloqueada(e) || esRevendedor(e)) continue;
    const reales = x.msgs.filter(m => m.canal !== 'nota' && dirEf(m) !== 'int').sort((a, b) => rtT(b.fecha) - rtT(a.fecha));
    const sin = []; for (const m of reales) { if (dirEf(m) !== 'in') break; sin.push(m); }   // lo que escribió desde nuestra última respuesta
    if (!sin.length || !['whatsapp', 'instagram', 'facebook'].includes(sin[0].canal) || Date.now() - rtT(sin[0].fecha) > QC_DIAS * DIA_MS) continue;
    const pide = sin.find(m => QC_SI.test(m.resumen || '')); if (!pide || sin.some(m => QC_NO.test(m.resumen || ''))) continue;
    // botón de un anuncio: la respuesta automática sale en el mismo minuto (la base guarda sin segundos), así que ya está contestado
    if (QC_BOTON.test(pide.resumen || '') && reales.some(m => dirEf(m) === 'out' && String(m.fecha).slice(0, 16) === String(pide.fecha).slice(0, 16))) continue;
    const desde = sin[sin.length - 1].fecha;
    if ((S.ventas || []).some(v => v.empresa_id === e.id && v.estado !== 'Cancelado' && rtT(v.fecha) >= rtT(String(desde).slice(0, 10)) - 3 * DIA_MS)) continue;
    let perfume = ''; for (const m of reales) { if (dirEf(m) !== 'in') continue; const hits = REC_PERF.filter(([re]) => re.test(m.resumen || '')); if (hits.length) { if (hits.length === 1) perfume = hits[0][1]; break; } }
    out.push({ e, u: sin[0], pide, perfume, espera: Date.now() - rtT(desde), ventanaH: 24 - (Date.now() - rtT(sin[0].fecha)) / 36e5 });
  }
  // primero los que todavía se pueden contestar desde el CRM, y entre esos el que está por vencer; después, el más nuevo
  return out.sort((a, b) => (b.ventanaH > 0) - (a.ventanaH > 0) || (a.ventanaH > 0 ? a.ventanaH - b.ventanaH : b.ventanaH - a.ventanaH));
}
const qcHace = ms => { const m = Math.max(0, Math.floor(ms / 6e4)); return m < 60 ? m + ' min' : m < 1440 ? Math.floor(m / 60) + ' h' : Math.floor(m / 1440) + (m < 2880 ? ' día' : ' días'); };
const textoQuiere = r => (r.espera > 36e5 ? '¡Hola! Perdón la demora 💙 ' : '¡Hola! 💙 ') + (r.perfume ? '¿Te anoto ' + r.perfume + '? Decime de qué zona sos' : 'Lo pedís por acá: decime qué perfume querés y de qué zona sos') + ', y te paso el total y cuándo te llega.';
function bloqueQuieren(app) {
  const l = quierenComprar(); if (!l.length) return;
  const caja = h('section', { class: 'card qc', 'aria-label': 'Quieren comprar' }, h('h3', {}, 'Quieren comprar: ' + l.length));
  const fila = r => {
    const texto = textoQuiere(r), abierto = r.ventanaH > 0, tarde = r.espera > 15 * 6e4;
    return h('div', { class: 'qc-fila' },
      h('div', { class: 'row' }, h('b', { class: 'sp' }, r.e.nombre || 'Sin nombre'), h('span', { class: 'chip ' + (tarde ? 'bad' : 'ok') }, 'espera hace ' + qcHace(r.espera))),
      h('small', { class: 'rec-dijo' }, '“' + String(r.pide.resumen || '').replace(/^Mensaje:\s*/, '').slice(0, 110) + '”'),
      abierto ? null : h('small', {}, 'Pasaron las 24 h: copiá el mensaje y mandalo desde ' + (r.u.canal === 'whatsapp' ? 'el WhatsApp Business' : r.u.canal === 'facebook' ? 'Messenger' : 'Instagram') + ' en el celu.'),
      h('div', { class: 'row rec-acc' },
        h('a', { class: 'btn ok', href: '#/hilo/' + r.e.id }, ico('message', 18), abierto ? ' Contestar' : ' Ver chat'),
        h('button', { type: 'button', onclick: () => copiarTexto(texto, 'Mensaje copiado') }, ico('link', 18), ' Copiar mensaje'),
        h('button', { type: 'button', class: 'sec', onclick: () => { resolver(claveHilo(r.e.id, hilos().find(x => x.e.id === r.e.id).ult), 'hecho'); toast('Listo: ' + r.e.nombre); ruta(); } }, 'Ya está')));
  };
  l.slice(0, 5).forEach(r => caja.append(fila(r)));
  if (l.length > 5) { const mas = h('button', { type: 'button', class: 'sec', onclick: () => { mas.remove(); l.slice(5).forEach(r => caja.append(fila(r))); } }, 'Ver los otros ' + (l.length - 5)); caja.append(mas); }
  app.append(caja);
}

/* Seguir gente (25/12, Joaquín: "un botón y que la gente que está dentro del CRM pueda hacer eso", personas y no perfumerías).
   Instagram no deja seguir desde un programa: el CRM elige al azar gente que ya nos escribió por Instagram, se copia el usuario y se sigue
   desde el celu. Queda en campos.seguido (fecha) para no repetir. El tope es de la cuenta, sumando a todos los que usan el CRM. */
const SEG_TOPE = 50;
let SEG_COLA = null;   // { ids, i }: sigue viva si se redibuja la pantalla
const segUsuario = e => String(e.instagram || '').trim().replace(/^@/, '');
const paraSeguir = () => EMP.filter(e => segUsuario(e) && (e.campos || {}).meta_instagram_id && !e.campos.seguido && !bloqueada(e) && !esRevendedor(e));
const seguidosHoy = () => EMP.filter(e => String((e.campos || {}).seguido || '').slice(0, 10) === hoy()).length;
function alAzar(l, n) { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); }
/* 28/12 (Joaquín): seguir 50 personas y mandarles a los prospectos, en la misma pantalla. */
const pestanasAlcance = activa => { const van = alcanceHoy(), v = van.mail + van.instagram + van.whatsapp, tot = Object.values(ALCANCE_META).reduce((a, x) => a + x, 0);
  return h('div', { class: 'row alc-tabs', role: 'group', 'aria-label': 'Qué hacer' }, [['prospeccion', 'Escribir a prospectos', v + ' de ' + tot], ['seguir', 'Seguir gente', seguidosHoy() + ' de ' + SEG_TOPE]].map(([k, n, s]) =>
    h('a', { class: 'btn' + (k === activa ? '' : ' sec'), href: '#/' + k, 'aria-current': k === activa ? 'page' : null }, h('span', {}, n), h('small', {}, s + ' hoy')))); };
function vSeguir(app) {
  const zona = h('section', { class: 'card tanda-rec', 'aria-label': 'Seguir gente' });
  const cerrar = () => { SEG_COLA = null; ruta(); };
  const paso = () => {
    const T = SEG_COLA, van = seguidosHoy(); let e = null;
    while (T.i < T.ids.length && !((e = POR_ID.get(T.ids[T.i])) && !(e.campos || {}).seguido && !bloqueada(e))) { e = null; T.i++; }   // otro del equipo ya la siguió
    if (!e || van >= SEG_TOPE) { zona.replaceChildren(h('b', {}, '✓ Listo por ahora'), h('small', {}, 'Hoy van ' + van + ' de ' + SEG_TOPE + '.'), h('button', { type: 'button', class: 'sec', onclick: cerrar }, 'Volver')); return; }
    const u = segUsuario(e), marcar = v => { cambiar(e.id, { campos: { ...(e.campos || {}), seguido: v } }, ['seguido']); T.i++; paso(); };
    zona.replaceChildren(
      h('div', { class: 'row' }, h('b', { class: 'sp' }, (T.i + 1) + ' de ' + T.ids.length), h('button', { type: 'button', class: 'sec', onclick: cerrar }, 'Cortar')),
      h('div', { class: 'row' }, h('b', { class: 'sp' }, '@' + u), h('a', { href: '#/hilo/' + e.id }, 'Ver chat')),
      h('small', {}, 'Pegalo en el buscador de Instagram del celu, con la cuenta de MXC, y tocá Seguir.'),
      h('button', { type: 'button', onclick: () => copiarTexto(u, 'Copiado: ' + u) }, ico('search', 16), ' 1. Copiar usuario'),
      h('button', { type: 'button', class: 'ok', onclick: () => marcar(ahora()) }, ico('check', 16), ' 2. Ya lo seguí, siguiente'),
      h('div', { class: 'row rec-acc' },
        h('button', { type: 'button', class: 'sec', onclick: () => { T.i++; paso(); } }, 'Saltear'),
        h('button', { type: 'button', class: 'sec', onclick: () => marcar('no') }, 'No mostrar más')));
  };
  app.append(h('h2', {}, 'Alcance'), pestanasAlcance('seguir'));
  if (SEG_COLA) { paso(); app.append(zona); return; }
  const hay = paraSeguir().length, van = seguidosHoy(), max = Math.min(hay, Math.max(0, SEG_TOPE - van));
  app.append(h('p', { class: 'intro' }, 'Personas al azar que ya le escribieron a MXC por Instagram. Las seguís vos desde el celu, de a una.'));
  if (!max) { zona.append(h('b', {}, hay ? 'Hoy ya siguieron a ' + van + ': seguí mañana.' : 'No queda nadie para seguir.')); app.append(zona); return; }
  let g = 0; try { g = parseInt(localStorage.getItem('mxc-seguir'), 10) || 0; } catch (_) {}
  let n = Math.min(max, g > 0 ? g : SEG_TOPE);
  const num = h('b', { 'aria-live': 'polite' }), ir = h('button', { type: 'button', class: 'enviar tanda-ir', onclick: () => { SEG_COLA = { ids: alAzar(paraSeguir(), n).map(e => e.id), i: 0 }; ruta(); } });
  const pinta = () => { num.textContent = String(n); ir.textContent = 'Arrancar: ' + n + (n === 1 ? ' persona' : ' personas'); };
  const mover = d => { n = Math.max(1, Math.min(max, d < 0 ? (Math.ceil(n / 5) - 1) * 5 : (Math.floor(n / 5) + 1) * 5)); try { localStorage.setItem('mxc-seguir', String(n)); } catch (_) {} pinta(); };
  pinta();
  zona.append(h('div', { class: 'vr-perf-fila' }, h('span', { class: 'sp' }, 'Personas'), h('button', { type: 'button', class: 'sec', 'aria-label': 'Menos personas', onclick: () => mover(-1) }, '−'), num, h('button', { type: 'button', 'aria-label': 'Más personas', onclick: () => mover(1) }, '+')),
    h('small', {}, 'Hoy van ' + van + ' de ' + SEG_TOPE + ' · quedan ' + hay + ' sin seguir'), ir);
  app.append(zona);
}
Object.assign(VISTAS, { seguir: vSeguir });
