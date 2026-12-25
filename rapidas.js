/* Respuestas rápidas (8/12): textos guardados que se insertan con un toque al responder (precios, envíos, pagos…).
   Se guardan en la base (config 'respuestas_rapidas') y se ven en la PC y en el celular. Cada una es para clientes, para revendedores o para todos.
   {nombre} se reemplaza por el nombre del cliente. */
let RAPIDAS = null;
async function cargarRapidas(forzar) {
  if (RAPIDAS && !forzar) return RAPIDAS;
  if (!db) return (RAPIDAS = []);
  const { data } = await db.from('config').select('valor').eq('clave', 'respuestas_rapidas').maybeSingle();
  RAPIDAS = Array.isArray(data && data.valor) ? data.valor : [];
  return RAPIDAS;
}
async function guardarRapidas() {
  const { error } = await db.from('config').upsert({ clave: 'respuestas_rapidas', valor: RAPIDAS });
  if (error) { toast('No se guardó: ' + error.message); return false; }
  return true;
}
// chips arriba de la caja de texto: tocar uno lo agrega (o reemplaza si la caja está vacía)
function chipsRapidas(e, ta) {
  const caja = h('div', { class: 'rapidas', role: 'group', 'aria-label': 'Respuestas rápidas' });
  const emb = embudoDe(e);
  const pintar = () => {
    const l = (RAPIDAS || []).filter(r => !r.n || r.n === emb);
    if (!l.length) return caja.replaceChildren();
    caja.replaceChildren(...l.map(r => h('button', { type: 'button', class: 'chip', title: r.x, onclick: () => {
      const t = conHorarioRetiro(String(r.x).replace(/\{nombre\}/g, nomCorto(e) || ''));
      ta.value = ta.value.trim() ? ta.value.replace(/\s*$/, '') + '\n\n' + t : t; ta.dataset.editado = '1';
      ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus();
    } }, r.t)));
  };
  if (RAPIDAS) pintar(); else cargarRapidas().then(pintar).catch(() => {});
  return caja;
}
// Más → Respuestas rápidas: crear, editar, borrar
function seccionRapidas(app) {
  if (!db) return;
  const zona = h('div', {}, esqueleto(1));
  app.append(h('h2', {}, 'Respuestas rápidas'), h('small', { class: 'directo' }, 'Textos que usás seguido (precios, envíos, pagos…). Aparecen como botones arriba de la caja de respuesta: un toque y se agregan. Escribí {nombre} para poner el nombre del cliente.'), zona);
  const pintar = () => {
    if (!document.body.contains(zona)) return;
    const NEG = [['', 'Para todos'], ['clientes', 'Solo clientes'], ['revendedores', 'Solo revendedores']];
    const fila = (r, i) => {
      const t = h('input', { value: r.t, 'aria-label': 'Nombre del botón', maxlength: 30 }), x = h('textarea', { rows: 3, 'aria-label': 'Texto' }, r.x);
      const n = h('select', { 'aria-label': 'Para' }, NEG.map(([k, v]) => h('option', { value: k, selected: (r.n || '') === k }, v)));
      return h('div', { class: 'card rapida' }, h('div', { class: 'row' }, t, n), x, h('div', { class: 'row' },
        h('button', { class: 'sec', type: 'button', onclick: async () => { if (!t.value.trim() || !x.value.trim()) return toast('Poné nombre y texto'); RAPIDAS[i] = { t: t.value.trim(), x: x.value.trim(), n: n.value || undefined }; if (await guardarRapidas()) toast('Guardada'); } }, 'Guardar'),
        h('button', { class: 'sec', type: 'button', onclick: async () => { if (!confirm('¿Borrar "' + r.t + '"?')) return; RAPIDAS.splice(i, 1); if (await guardarRapidas()) { toast('Borrada'); pintar(); } } }, 'Borrar')));
    };
    const nt = h('input', { placeholder: 'Nombre del botón (ej: Envíos)', 'aria-label': 'Nombre de la nueva', maxlength: 30 }), nx = h('textarea', { rows: 3, placeholder: 'Texto que se agrega', 'aria-label': 'Texto de la nueva' });
    const nn = h('select', { 'aria-label': 'Para' }, NEG.map(([k, v]) => h('option', { value: k }, v)));
    zona.replaceChildren(...RAPIDAS.map(fila), h('div', { class: 'card' }, h('b', {}, 'Nueva respuesta rápida'), h('div', { class: 'row' }, nt, nn), nx,
      h('button', { type: 'button', onclick: async () => { if (!nt.value.trim() || !nx.value.trim()) return toast('Poné nombre y texto'); RAPIDAS.push({ t: nt.value.trim(), x: nx.value.trim(), n: nn.value || undefined }); if (await guardarRapidas()) { toast('Agregada'); pintar(); } else RAPIDAS.pop(); } }, 'Agregar')));
  };
  cargarRapidas(true).then(pintar).catch(err => zona.replaceChildren(h('div', { class: 'banner bad' }, err.message)));
}
