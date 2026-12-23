/* Presupuesto en PDF real (sin librerías), solo para pedidos por mayor (desde 8 perfumes): se arma en el navegador, se sube a
   Supabase Storage (carpeta pública "cotizaciones", nombre al azar) y se manda por WhatsApp como documento. */

// PDF mínimo A4 con Helvetica (WinAnsi: acentos y ñ andan; lo que no entra en Latin-1 se cambia por '?')
function pdfCotizacion(e, c) {
  const r = calcular(c.items, c.desc, c.entrega, e, c.pago), W = 595, H = 842, ops = [];
  const lat = s => String(s ?? '').replace(/[•·]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
  const esc = s => lat(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const ANCHO = { '0': 556, '1': 556, '2': 556, '3': 556, '4': 556, '5': 556, '6': 556, '7': 556, '8': 556, '9': 556, '$': 556, '.': 278, ',': 278, '-': 333, ' ': 278, '%': 889 };
  const ancho = (s, t, negrita) => [...lat(s)].reduce((a, ch) => a + (ANCHO[ch] || (negrita ? 611 : 556)), 0) * t / 1000;
  const color = hex => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const txt = (x, y, s, t = 10, negrita = false, col = '#14212b') => ops.push(`BT ${color(col)} rg /${negrita ? 'F2' : 'F1'} ${t} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${esc(s)}) Tj ET`);
  const der = (x, y, s, t = 10, negrita, col) => txt(x - ancho(s, t, negrita), y, s, t, negrita, col);
  const linea = (x1, y1, x2, y2, col = '#dbe4ec') => ops.push(`${color(col)} RG 0.8 w ${x1} ${y1} m ${x2} ${y2} l S`);
  const caja = (x, y, w, h, col) => ops.push(`${color(col)} rg ${x} ${y} ${w} ${h} re f`);
  const partir = (s, max) => { const out = []; String(s || '').split('\n').forEach(p => { let l = ''; p.split(/\s+/).forEach(w => { if ((l + ' ' + w).trim().length > max) { if (l) out.push(l); l = w; } else l = (l + ' ' + w).trim(); }); out.push(l); }); return out; };

  caja(0, H - 110, W, 110, '#0A1428');   // colores de la marca (marca/estetica.md): azul noche + azul eléctrico
  caja(0, H - 113, W, 3, '#1E90FF');
  txt(48, H - 62, 'MXC', 30, true, '#ffffff');
  txt(48, H - 84, 'PERFUMERÍA', 11, false, '#C9D3E0');
  der(W - 48, H - 62, 'PRESUPUESTO', 14, true, '#ffffff');
  der(W - 48, H - 84, fmtF(c.fecha || hoy()), 11, false, '#C9D3E0');

  let y = H - 150;
  txt(48, y, 'Para', 9, false, '#64748b'); txt(48, y - 18, e.nombre, 14, true);
  y -= 60;
  const cols = [48, 90, 400, W - 48];   // cant · producto · precio (der) · subtotal (der)
  caja(40, y - 6, W - 80, 22, '#eef4f8');
  txt(cols[0], y, 'Cant.', 9, true, '#475569'); txt(cols[1], y, 'Producto', 9, true, '#475569');
  der(cols[2] + 50, y, 'Precio', 9, true, '#475569'); der(cols[3], y, 'Subtotal', 9, true, '#475569');
  y -= 26;
  r.lineas.forEach(l => {
    txt(cols[0], y, String(l.q), 10); txt(cols[1], y, l.prod.n.length > 52 ? l.prod.n.slice(0, 50) + '...' : l.prod.n, 10);
    der(cols[2] + 50, y, pesos(l.pu), 10); der(cols[3], y, pesos(l.sub), 10);
    linea(40, y - 9, W - 40, y - 9); y -= 24;
  });
  y -= 6;
  if (r.desc || r.envio) {
    der(cols[2] + 50, y, 'Subtotal', 10, false, '#475569'); der(cols[3], y, pesos(r.bruto), 10); y -= 18;
    if (r.desc) { der(cols[2] + 50, y, 'Descuento ' + r.desc + '%', 10, false, '#475569'); der(cols[3], y, '-' + pesos(r.descMonto), 10); y -= 18; }
    if (r.envio) { der(cols[2] + 50, y, 'Envío por cadete', 10, false, '#475569'); der(cols[3], y, pesos(r.envio), 10); y -= 18; }
    y -= 4;
  }
  caja(300, y - 10, W - 340, 30, '#0A1428');
  txt(314, y, 'TOTAL', 12, true, '#ffffff'); der(cols[3] - 6, y, pesos(r.total), 14, true, '#ffffff');
  y -= 50;
  [['Entrega', c.entrega], ['Forma de pago', c.pago]].filter(x => x[1]).forEach(([k, v]) => { txt(48, y, k, 9, false, '#64748b'); txt(140, y, v, 10); y -= 18; });
  if (c.nota) { y -= 4; partir(c.nota, 90).forEach(l => { txt(48, y, l, 10); y -= 14; }); }

  linea(48, 70, W - 48, 70);
  txt(48, 54, 'Precios en pesos uruguayos, sujetos a stock.' + (r.mayorista ? ' Precio por mayor: ' + pesos(PRECIO.mayorista) + ' c/u desde ' + PRECIO.mayoristaDesde + ' perfumes.' : ''), 8.5, false, '#64748b');
  txt(48, 40, 'MXC Perfumería · @mxc.perfumes · mxcperfumeriauy.com', 8.5, false, '#64748b');

  const cont = ops.join('\n'), objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${cont.length} >>\nstream\n${cont}\nendstream`];
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const xref = [];
  objs.forEach((o, i) => { xref.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const ini = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + xref.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${ini}\n%%EOF`;
  const bytes = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
  return new Blob([bytes], { type: 'application/pdf' });
}

// sube el PDF y devuelve el link público (nombre al azar: no se puede adivinar)
async function subirPdfCotizacion(e, c) {
  if (!db) throw new Error('Sin conexión a la base (modo local)');
  const blob = pdfCotizacion(e, c), base = (e.nombre || 'cliente').normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'cliente';
  const ruta = hoy().slice(0, 7) + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)) + '.pdf';
  const { error } = await db.storage.from('cotizaciones').upload(ruta, blob, { contentType: 'application/pdf', upsert: false });
  if (error) throw new Error('No pude subir el PDF: ' + error.message);
  return { link: db.storage.from('cotizaciones').getPublicUrl(ruta).data.publicUrl, nombre: 'Presupuesto-MXC-' + base + '.pdf' };
}

// guarda la cotización (si no estaba guardada) y avanza el contacto: clientes → "Armando el pedido", revendedores → "Precios enviados"
function registrarCotizacion(e, C, r) {
  const ya = C.id && S.cotizaciones.find(c => String(c.id) === String(C.id));   // "Usar" una cotización guardada: se actualiza, no se duplica
  if (ya) { Object.assign(ya, JSON.parse(JSON.stringify(C)), { fecha: hoy(), desc: r.desc, total: r.total }); guardar(); cambiar(e.id, { valor_estimado: r.total }); return; }
  S.cotizaciones.push({ ...JSON.parse(JSON.stringify(C)), id: 'c' + Date.now(), empresa_id: e.id, fecha: hoy(), desc: r.desc, total: r.total }); guardar();
  cambiar(e.id, { valor_estimado: r.total }); nota(e.id, 'nota', 'interno', 'Cotización: ' + resumenItems(C.items) + ' — ' + pesos(r.total));
  const ahoraE = POR_ID.get(e.id) || e, destino = esRevendedor(ahoraE) ? 'Precios enviados' : 'Armando el pedido';
  if (antesDe(ahoraE.etapa, destino)) moverEtapa(ahoraE, destino);
}

let ENVIANDO_COT = false;
async function mandarCotizacionWA(e, C, r, boton) {
  if (!r.lineas.length) return toast('Agregá al menos un producto');
  if (ENVIANDO_COT) return toast('Ya se está mandando el presupuesto…');
  const pie = `Hola! Te paso el presupuesto 🙌 Total: ${pesos(r.total)}${r.desc ? ' (con ' + r.desc + '% de descuento)' : ''}. ¿Te lo confirmo así?`;
  if (!confirm('¿Mandar el presupuesto en PDF por WhatsApp a ' + e.nombre + '?\n\n' + pie)) return;
  ENVIANDO_COT = true; boton.disabled = true; const antes = boton.textContent; boton.textContent = 'Armando PDF…';
  try {
    const doc = await subirPdfCotizacion(e, { ...C, fecha: hoy() });
    boton.textContent = 'Enviando…';
    const j = await llamarWA({ empresa_id: e.id, texto: pie, documento: doc });
    if (!j.ok) {
      if (j.codigo === 'fuera_de_ventana') {   // WhatsApp no deja mandar documentos fuera de las 24 h: se reabre la charla con una plantilla, todo desde acá
        registrarCotizacion(e, C, r);
        await navigator.clipboard.writeText(doc.link).catch(() => {});
        if (!confirm('Pasaron más de 24 h desde el último mensaje de ' + e.nombre + ': WhatsApp no deja mandarle el PDF todavía.\n\nLa cotización quedó guardada y te copié el link del PDF.\n\n¿Le mandás una plantilla aprobada para retomar la conversación? Cuando conteste, le mandás el PDF desde acá.')) { toast('Cotización guardada'); location.hash = '#/empresa/' + e.id; return; }
        const p = await dialogoPlantillaWA(e); if (!p) { toast('Cotización guardada'); location.hash = '#/empresa/' + e.id; return; }
        boton.textContent = 'Enviando plantilla…';
        const jp = await llamarWA({ empresa_id: e.id, plantilla: { nombre: p.nombre, idioma: p.idioma, variables: p.variables, texto: p.texto } });
        if (!jp.ok) throw new Error(jp.error || 'WhatsApp no aceptó la plantilla');
        const fp = jp.fila || {};
        if (!fp.id || !S.mensajes.some(m => String(m.id) === String(fp.id)))
          agregarEnviado({ id: fp.id || 'n' + Date.now(), empresa_id: e.id, canal: 'whatsapp', direccion: 'out', fecha: fp.fecha || ahora(), resumen: fp.resumen || p.texto.slice(0, 300), externo_id: fp.externo_id || null }, jp.aviso);
        cambiar(e.id, { ultimo_contacto: ahora() });
        toast('Plantilla enviada. Cuando conteste, mandale el PDF.'); location.hash = '#/empresa/' + e.id;
        return;
      }
      throw new Error(j.error || 'WhatsApp no aceptó el PDF');
    }
    const f = j.fila || {};
    if (!f.id || !S.mensajes.some(m => String(m.id) === String(f.id)))
      agregarEnviado({ id: f.id || 'n' + Date.now(), empresa_id: e.id, canal: 'whatsapp', direccion: 'out', fecha: f.fecha || ahora(), resumen: f.resumen || pie.slice(0, 300), externo_id: f.externo_id || null }, j.aviso);
    cambiar(e.id, { ultimo_contacto: ahora() });
    registrarCotizacion(e, C, r);
    toast('Presupuesto enviado por WhatsApp' + (j.aviso ? ' (' + j.aviso + ')' : '')); location.hash = '#/empresa/' + e.id;
  } catch (err) { alert('No se envió el presupuesto:\n' + err.message); }
  finally { ENVIANDO_COT = false; boton.disabled = false; boton.textContent = antes; }
}

// para Instagram / Facebook / mail: sube el PDF y copia el link
async function copiarLinkCotizacion(e, C, r, boton) {
  if (!r.lineas.length) return toast('Agregá al menos un producto');
  boton.disabled = true;
  try {
    const doc = await subirPdfCotizacion(e, { ...C, fecha: hoy() });
    try { await navigator.clipboard.writeText(doc.link); toast('Link del PDF copiado'); } catch (_) { prompt('Copiá el link del PDF:', doc.link); }
  } catch (err) { alert(err.message); } finally { boton.disabled = false; }
}
