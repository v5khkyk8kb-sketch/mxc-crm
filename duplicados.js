/* Duplicados (7/12): pares de empresas que parecen el mismo lugar cargado dos veces.
   Se revisan de a uno: "Quedarse con este" fusiona en la base (fusionar_empresas: pasa mensajes, tareas, ventas,
   cotizaciones y datos; borra la otra y deja copia en la tabla fusiones) y "No son el mismo" lo oculta para siempre. */
let DUP_OCULTOS = null, DUP_PAG = 1, DUP_TRABAJANDO = false;
const normNombre = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const trabajado = e => e.etapa !== 'Prospecto' || e.no_contactar || e.cliente || (typeof contactado === 'function' && contactado(e));
const ORDEN_ETAPA = e => { if (e.etapa === 'Ganado') return 99; if (e.etapa === 'Perdido') return 0.5; if (e.etapa === 'Prospecto') return 1; const emb = embudoDeEtapa(e.etapa); return emb ? 2 + EMBUDOS[emb].etapas.indexOf(e.etapa) : 0; };   // para sugerir: una ficha activa gana a una perdida (la fusión igual conserva Perdido/No contactar)

function paresDuplicados() {
  const grupos = new Map(), add = (k, id) => { let g = grupos.get(k); if (!g) grupos.set(k, g = []); g.push(id); };
  for (const e of POR_ID.values()) {
    const n = normNombre(e.nombre); if (n.length >= 4) add('nombre:' + n, e.id);
    for (const k of clavesCanal(e)) add({ t: 'tel', m: 'mail', i: 'ig' }[k[0]] + ':' + k.slice(2), e.id);
  }
  const pares = new Map();
  for (const [k, ids] of grupos) {
    if (ids.length < 2 || ids.length > 6) continue;   // más de 6 con lo mismo = una central compartida, no duplicados
    const tipo = k.split(':')[0];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = Math.min(ids[i], ids[j]), b = Math.max(ids[i], ids[j]), clave = a + '-' + b;
      const p = pares.get(clave) || { a, b, en: new Set() }; p.en.add(tipo); pares.set(clave, p);
    }
  }
  const ocultos = DUP_OCULTOS || new Set();
  return [...pares.values()].map(p => {
    const A = POR_ID.get(p.a), B = POR_ID.get(p.b), canal = ['tel', 'mail', 'ig'].some(t => p.en.has(t));
    const sombra = canal && (!!trabajado(A) !== !!trabajado(B) || !!A.no_contactar !== !!B.no_contactar);   // uno trabajado/no contactar y el otro sin tocar (Prospecto)
    return { ...p, A, B, n: p.en.size, sombra, riesgo: sombra && (A.no_contactar || B.no_contactar) };
  }).filter(p => p.A && p.B && !ocultos.has(p.a + '-' + p.b) && (p.n >= 2 || p.sombra))
    .sort((x, y) => (y.riesgo - x.riesgo) || (y.sombra - x.sombra) || (y.n - x.n) || (x.a - y.a));
}

// cuál conviene que quede: la más avanzada, después la que tiene más historial, después la más vieja
function sugerida(A, B) {
  const pA = [ORDEN_ETAPA(A), msgsDe(A.id).length, -A.id], pB = [ORDEN_ETAPA(B), msgsDe(B.id).length, -B.id];
  for (let i = 0; i < 3; i++) if (pA[i] !== pB[i]) return pA[i] > pB[i] ? A : B;
  return A;
}

async function vDuplicados(app) {
  app.append(h('h2', {}, 'Duplicados'), h('small', { class: 'directo' }, 'Contactos que parecen el mismo cargado dos veces (mismo nombre, teléfono, mail o Instagram). Elegí con cuál quedarte: se le pasan los mensajes, tareas, ventas y datos de la otra, y la otra se borra (queda una copia en el registro). Si no son el mismo, tocá "No son el mismo" y no vuelve a aparecer.'));
  if (!db) return app.append(vacio('Necesita la base conectada.', 'users'));
  const zona = h('div', {}, esqueleto(3)); app.append(zona);
  if (!DUP_OCULTOS) {
    const { data, error } = await db.from('no_duplicados').select('a,b');
    if (error) return zona.replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, /does not exist|schema cache/i.test(error.message) ? 'Falta correr db/conexiones/19-fusionar-duplicados.sql.' : error.message));
    DUP_OCULTOS = new Set((data || []).map(x => x.a + '-' + x.b));
  }
  if (!document.body.contains(zona)) return;   // cambiaste de pantalla mientras cargaba
  pintarDuplicados(zona);
}

function pintarDuplicados(zona) {
  const pares = paresDuplicados(), LIM = 15;
  if (!pares.length) return zona.replaceChildren(vacio('No hay duplicados para revisar.', 'check', irA('#/contactos', 'Ir a Contactos')));
  const riesgo = pares.filter(p => p.riesgo).length;
  zona.replaceChildren(
    h('div', { class: 'kpis' }, kpi(pares.length, 'pares para revisar'), kpi(riesgo, 'con No contactar', riesgo ? 'bad' : 'ok'), kpi(pares.filter(p => p.sombra).length, 'uno ya trabajado y otro sin tocar')),
    botonFusionSegura(pares, zona),
    ...pares.slice(0, DUP_PAG * LIM).map(p => tarjetaDuplicado(p, zona)),
    pares.length > DUP_PAG * LIM ? h('button', { class: 'sec', style: 'width:100%', onclick: () => { DUP_PAG++; pintarDuplicados(zona); } }, 'Ver más (' + (pares.length - DUP_PAG * LIM) + ')') : '');
}

function tarjetaDuplicado(p, zona) {
  const sug = sugerida(p.A, p.B), EN = { nombre: 'nombre', tel: 'teléfono', mail: 'mail', ig: 'Instagram' };
  const lado = (e, otro) => {
    const pend = S.tareas.filter(t => t.empresa_id === e.id && !t.hecha).length, vts = S.ventas.filter(v => v.empresa_id === e.id).length, nm = msgsDe(e.id).length;
    const dato = (k, v) => v ? h('div', { class: 'dato' }, h('span', {}, k), h('span', {}, v)) : null;
    return h('div', { class: 'dup-lado' + (e === sug ? ' sug' : '') },
      h('div', { class: 'row' }, h('a', { class: 'sp item', href: '#/empresa/' + e.id }, h('b', {}, e.nombre)), e === sug && h('span', { class: 'chip cli' }, 'Sugerida')),
      h('div', {}, chips(e)),
      dato('Rubro', [e.rubro, lugar(e)].filter(Boolean).join(' · ')), dato('Teléfono', e.telefono), dato('Mail', e.email), dato('Instagram', e.instagram && '@' + String(e.instagram).replace(/^@/, '')),
      dato('Historial', nm + ' mensajes' + (pend ? ' · ' + pend + ' tareas' : '') + (vts ? ' · ' + vts + ' ventas' : '')), dato('Último contacto', fmtF(e.ultimo_contacto)),
      h('button', { class: e === sug ? '' : 'sec', type: 'button', onclick: ev => fusionarDup(e, otro, ev.currentTarget, zona) }, ico('check', 18), ' Quedarse con esta'));
  };
  return h('div', { class: 'card dup' + (p.riesgo ? ' riesgo' : '') },
    h('small', {}, 'Coinciden en: ' + [...p.en].map(x => EN[x]).join(', ') + (p.riesgo ? ' · ⚠️ una está en No contactar: la otra no debería recibir mensajes en frío' : p.sombra ? ' · una ya fue contactada' : '')),
    h('div', { class: 'dup-par' }, lado(p.A, p.B), lado(p.B, p.A)),
    h('div', { class: 'mas-fila' }, h('button', { class: 'sec', type: 'button', onclick: ev => noSonDup(p, ev.currentTarget, zona) }, 'No son el mismo')));
}

async function fusionarDup(queda, sale, boton, zona) {
  if (DUP_TRABAJANDO) return;
  const nm = msgsDe(sale.id).length, pend = S.tareas.filter(t => t.empresa_id === sale.id && !t.hecha).length, vts = S.ventas.filter(v => v.empresa_id === sale.id).length;
  const que = [nm && nm + ' mensajes', pend && pend + ' tareas', vts && vts + ' ventas'].filter(Boolean).join(', ') || 'sus datos';
  if (!confirm('Fusionar en «' + queda.nombre + '».\n\nSe le pasan ' + que + ' de «' + sale.nombre + '» y se completan los datos que le falten. ' +
    (sale.no_contactar && !queda.no_contactar ? 'Como «' + sale.nombre + '» está en No contactar, la fusionada también queda en No contactar. ' : '') +
    '«' + sale.nombre + '» se borra (queda una copia en el registro de fusiones).\n\n¿Seguir?')) return;
  DUP_TRABAJANDO = true; boton.disabled = true; boton.textContent = 'Fusionando…';
  let hecha = false;
  try {
    await sincronizando;   // lo que estaba por subirse, primero
    const { data, error } = await db.rpc('fusionar_empresas', { p_queda: queda.id, p_sale: sale.id });
    if (error) throw new Error(error.message);
    hecha = true;
    toast('Fusionadas en ' + queda.nombre + (data && data.etapa ? ' · ' + data.etapa : ''));
    const y = window.scrollY;
    await cargarDesdeBase(); armar();   // datos frescos (la otra ya no existe); esto vacía la pantalla…
    ruta(); if (location.hash.startsWith('#/duplicados')) window.scrollTo(0, y);   // siempre se redibuja (si cambiaste de pantalla, no queda cargando)   // …así que se vuelve a dibujar donde estabas
  } catch (err) {
    if (hecha) alert('Se fusionaron bien, pero no pude recargar los datos (' + err.message + '). Recargá la página.');
    else { alert('No se fusionaron:\n' + err.message); boton.disabled = false; boton.replaceChildren(ico('check', 18), ' Quedarse con esta'); }
  } finally { DUP_TRABAJANDO = false; }
}

// los "seguros": coinciden en 3 o 4 datos (nombre, teléfono, mail, Instagram). Se fusionan de una vez, quedándose con la sugerida.
function botonFusionSegura(pares, zona) {
  const seguros = pares.filter(p => p.n >= 3);
  if (!seguros.length) return '';
  return h('div', { class: 'card' }, h('small', {}, seguros.length + ' pares coinciden en 3 o 4 datos (casi seguro es el mismo lugar cargado dos veces).'),
    h('button', { type: 'button', onclick: async ev => {
      const b = ev.currentTarget; if (DUP_TRABAJANDO) return;
      if (!confirm('Fusionar ' + seguros.length + ' pares seguros, quedándose en cada uno con la "Sugerida" (la más avanzada o con más historial).\n\nSe juntan mensajes, tareas, ventas y datos; si alguna estaba en No contactar, la fusionada también queda así. Las otras se borran (queda una copia de cada una en el registro de fusiones).\n\n¿Seguir?')) return;
      DUP_TRABAJANDO = true; b.disabled = true; let ok = 0, fallos = 0; const borradas = new Set();
      try {
        await sincronizando;
        for (const p of seguros) {
          if (borradas.has(p.a) || borradas.has(p.b)) continue;   // ya se fusionó en otro par
          const q = sugerida(p.A, p.B), sale = q === p.A ? p.B : p.A;
          b.textContent = 'Fusionando ' + (ok + fallos + 1) + ' de ' + seguros.length + '…';
          const { error } = await db.rpc('fusionar_empresas', { p_queda: q.id, p_sale: sale.id });
          if (error) fallos++; else { ok++; borradas.add(sale.id); }
        }
        toast(ok + ' pares fusionados' + (fallos ? ' · ' + fallos + ' no se pudieron' : ''));
        await cargarDesdeBase(); armar(); if (location.hash.startsWith('#/duplicados')) ruta();
      } catch (err) { alert('Se cortó a mitad (' + ok + ' fusionados): ' + err.message + '\nRecargá la página.'); }
      finally { DUP_TRABAJANDO = false; }
    } }, ico('check', 18), ' Fusionar los ' + seguros.length + ' seguros'));
}

async function noSonDup(p, boton, zona) {
  boton.disabled = true;
  const { error } = await db.from('no_duplicados').insert({ a: p.a, b: p.b });
  if (error && !/duplicate|23505/.test(error.message)) { boton.disabled = false; return toast('No se guardó: ' + error.message); }
  DUP_OCULTOS.add(p.a + '-' + p.b); toast('Listo, no vuelve a aparecer'); pintarDuplicados(zona);
}

Object.assign(VISTAS, { duplicados: vDuplicados });
(MENU.find(([t]) => t === 'Sistema') || MENU[MENU.length - 1])[1].unshift(['duplicados', 'users', 'Duplicados']);
