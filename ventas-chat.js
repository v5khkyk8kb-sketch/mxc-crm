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

/* Cargar una venta en 2 toques: cuántos perfumes, el total y si ya pagó. Sin ventanas emergentes. */
function formVentaRapida(e, o = {}) {
  const fecha = o.fecha || hoy(), pu = precioUnidad(fecha);
  const sugerido = u => u >= PRECIO.mayoristaDesde ? u * PRECIO.mayorista : u * pu;   // solo precios confirmados (app.js → PRECIO)
  const uIni = o.monto && o.monto % pu === 0 ? o.monto / pu
    : o.monto && o.monto % PRECIO.mayorista === 0 && o.monto / PRECIO.mayorista >= PRECIO.mayoristaDesde ? o.monto / PRECIO.mayorista : 1;
  let totalTocado = !!o.monto;
  const uni = h('input', { type: 'number', min: 1, step: 1, inputmode: 'numeric', value: uIni, 'aria-label': 'Cantidad de perfumes' });
  const tot = h('input', { type: 'text', inputmode: 'numeric', value: o.monto || sugerido(uIni), 'aria-label': 'Total cobrado en pesos' });
  uni.addEventListener('input', () => { if (!totalTocado) tot.value = sugerido(Math.max(1, Math.round(+uni.value) || 1)); });
  tot.addEventListener('input', () => { totalTocado = true; });
  // estado con botones grandes (en el celu se elige con el pulgar, sin abrir una lista)
  let estado = o.estado || 'Para enviar';
  const est = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Estado de la venta' }, [['Para enviar', 'Ya pagó'], ['Falta pago', 'Falta pagar'], ['Entregado', 'Ya la recibió']]
    .map(([v, t]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === estado), onclick: ev => {
      estado = v; [...est.children].forEach(b => b.setAttribute('aria-checked', String(b === ev.currentTarget)));
    } }, t)));
  const guardarB = h('button', { type: 'submit' }, ico('check', 18), ' Guardar venta');
  return h('form', { class: 'venta-rapida', onsubmit: ev => {
    ev.preventDefault();
    const u = Math.max(1, Math.round(+uni.value) || 1), total = +String(tot.value).replace(/[^\d]/g, '');
    if (!total) { tot.focus(); return toast('Poné el total que cobraste'); }
    guardarB.disabled = true;
    const costo = u * PRODUCTOS[0].cu;   // $140 por perfume (el mismo costo que usa Cotizar); la entrega no figura en el chat
    const venta = { id: 'v' + Date.now(), empresa_id: e.id, fecha, cliente: e.nombre, telefono: e.telefono || '', direccion: e.direccion || '', ciudad: e.localidad || e.departamento || '',
      items: [{ c: null, q: u, n: 'Perfume (venta del chat, sin elegir)' }], total, pago: o.pago || '', entrega: '', costo, ganancia: total - costo,
      comprobante: o.key ? 'chat:' + o.key : 'chat', estado, entregado_en: estado === 'Entregado' ? hoy() : null };
    S.ventas.push(venta); guardar();
    nota(e.id, 'nota', 'interno', 'Venta del chat: ' + u + (u === 1 ? ' perfume' : ' perfumes') + ' · ' + pesos(total));
    const ahoraE = POR_ID.get(e.id) || e;   // pagada → Ganado; si falta que pague, queda en "Falta pago" (y Claudio la sigue)
    if (COBRADA.includes(venta.estado)) { if (ahoraE.etapa !== 'Ganado') moverEtapa(ahoraE, 'Ganado'); }
    else if (ahoraE.etapa !== 'Falta pago') moverEtapa(ahoraE, 'Falta pago');
    toast('Venta guardada: ' + pesos(total));
    if (o.alGuardar) o.alGuardar(venta); else ruta();
  } }, h('label', {}, 'Perfumes', uni), h('label', {}, 'Total $', tot), h('div', { class: 'campo-estado' }, h('span', {}, 'Estado'), est), guardarB);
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

/* "Vendido / Pagado" en cada chat (13/12, Joaquín: "en los chats tener una opción que parezca vendido o pagado, así podemos
   ir llevando el control"). Arriba de la conversación, en el celu y en la compu:
   - sin venta reciente → botón grande "Marcar vendido", que carga la venta ahí mismo (perfumes, total y si ya pagó);
   - con venta reciente → se ve "Vendido y pagado" o "Vendido · falta pagar", y con un toque se marca pagada.
   En la Bandeja, cada chat con venta reciente lleva su etiqueta ("Vendido" o "Falta pago"). */
const VENTA_CHAT_DIAS = 45;   // una venta cuenta como "de este chat" si es de los últimos 45 días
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
function chipVentaChat(empId) {
  const v = ventaDelChat(empId);
  return v ? h('span', { class: 'chip ' + (ventaPagada(v) ? 'ok' : 'warn') }, ventaPagada(v) ? 'Vendido' : 'Falta pago') : null;
}
// hayAviso: el CRM ya detectó una venta en el chat y ofrece "Cargar" (entonces no se repite el botón)
function estadoVentaChat(e, hayAviso) {
  const v = ventaDelChat(e.id);
  if (!v) {
    if (hayAviso) return null;
    const caja = h('div', { class: 'venta-chat' });
    caja.append(h('button', { type: 'button', class: 'ok vender', 'aria-expanded': 'false', onclick: ev => {
      ev.currentTarget.setAttribute('aria-expanded', 'true');
      caja.replaceChildren(formVentaRapida(e, sugerenciaVenta(e)));
    } }, ico('cash', 20), ' Marcar vendido'));
    return caja;
  }
  const pagada = ventaPagada(v), u = (v.items || []).reduce((a, i) => a + (+i.q || 0), 0);
  const detalle = [u ? u + (u === 1 ? ' perfume' : ' perfumes') : '', pesos(v.total), fmtF(v.fecha)].filter(Boolean).join(' · ');
  return h('div', { class: 'venta-chat' }, h('div', { class: 'venta-estado ' + (pagada ? 'ok' : 'warn'), role: 'status' },
    h('div', { class: 'sp' }, h('b', {}, ico(pagada ? 'check' : 'clock', 18), pagada ? ' Vendido y pagado' : ' Vendido · falta pagar'), h('small', {}, detalle)),
    pagada ? null : h('button', { type: 'button', class: 'ok', onclick: ev => {
      ev.currentTarget.disabled = true;
      v.estado = 'Para enviar'; guardar(); etapaSegunVenta(v);
      nota(e.id, 'nota', 'interno', 'Pagó la venta del chat: ' + pesos(v.total));
      toast('Marcada como pagada: ' + pesos(v.total)); ruta();
    } }, ico('check', 16), ' Marcar pagado'),
    h('a', { class: 'btn sec', href: '#/ventas' }, 'Ver')));
}

/* Bandeja: mantener apretado un chat, deslizarlo hacia la izquierda o (en la compu) clic derecho abre sus opciones de venta
   (13/12, Joaquín: "deslizando para el costado … manteniéndolo apretado, me aparezca la opción … marcar como vendido").
   Un toque normal sigue abriendo el chat; deslizar para arriba o abajo sigue siendo scroll. */
const GESTO = { mantener: 500, deslizar: 80, mover: 10 };
// lo que se sugiere al cargar la venta: lo detectado en el chat; si no hay nada, arranca en "Ya pagó"
const sugerenciaVenta = e => { const s = ventaSugerida(e); return { ...s, estado: s.estado === 'Falta pago' ? 'Para enviar' : s.estado }; };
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
// La hoja de abajo con las opciones de venta de un chat (sin salir de la Bandeja)
function hojaVenta(e) {
  if (document.querySelector('.hoja-venta')) return;
  const previo = document.activeElement;
  const fondo = h('div', { class: 'modal-wa hoja-venta', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Venta de ' + e.nombre });
  const caja = h('div', { class: 'modal-wa-caja', tabindex: '-1' });
  const tecla = ev => { if (ev.key === 'Escape') { ev.preventDefault(); cerrar(); } };
  const cerrar = () => { document.removeEventListener('keydown', tecla, true); fondo.remove(); if (previo && previo.focus) previo.focus(); };
  fondo.addEventListener('click', ev => { if (ev.target === fondo) cerrar(); });
  document.addEventListener('keydown', tecla, true);
  const v = ventaDelChat(e.id), pagada = ventaPagada(v), zona = h('div');
  const opciones = h('div', { class: 'hoja-opciones' },
    v && !pagada ? h('button', { type: 'button', class: 'ok', onclick: () => {
      v.estado = 'Para enviar'; guardar(); etapaSegunVenta(v);
      nota(e.id, 'nota', 'interno', 'Pagó la venta del chat: ' + pesos(v.total));
      toast('Marcada como pagada: ' + pesos(v.total)); cerrar(); ruta();
    } }, ico('check', 18), ' Marcar pagado · ' + pesos(v.total)) : null,
    h('button', { type: 'button', class: v ? 'sec' : 'ok', onclick: () => {
      opciones.remove();
      zona.replaceChildren(formVentaRapida(e, { ...sugerenciaVenta(e), alGuardar: () => { cerrar(); ruta(); } }));
      const p = zona.querySelector('input'); if (p) p.focus();
    } }, ico('cash', 18), v ? ' Cargar otra venta' : ' Marcar vendido'),
    h('a', { class: 'btn sec', href: '#/hilo/' + e.id, onclick: () => cerrar() }, 'Abrir el chat'),
    h('button', { type: 'button', class: 'sec', onclick: cerrar }, 'Cancelar'));
  caja.append(h('h3', {}, e.nombre),
    h('small', {}, v ? (pagada ? 'Vendido y pagado' : 'Vendido · falta pagar') + ' · ' + pesos(v.total) + ' · ' + fmtF(v.fecha) : 'Todavía no tiene una venta cargada'),
    opciones, zona);
  fondo.append(caja); document.body.append(fondo); caja.focus();
}
