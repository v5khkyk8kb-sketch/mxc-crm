// Conexión a Supabase del CRM de MXC (proyecto mxc-crm, organización MXC, São Paulo). NO es el de Recover.
//   url = "Project URL"   ·   key = la clave PÚBLICA ("publishable": se puede compartir, va en la página). NUNCA la "secret".
//   Las funciones (WhatsApp, Instagram, Meta, Mercado Libre) se completan cuando se despliegan (fases 3 y 4): vacías = la app
//   no intenta mandar directo y ofrece copiar el texto.
window.MXC_CFG = {
  url: 'https://wmaxtlgqpvwgoyhpbzsn.supabase.co',
  mlUrl: 'https://script.google.com/macros/s/AKfycbwhdEfv3M3oUWA2z2GZ31lS4smjqkNOXHi5WPiz92BTWEorPxLr2DsUDA4mvKK83Aw/exec',   // web app "MXC CRM" (WebAppMXC) de ventas.mxcperfumeria: SOLO manda mails (Mercado Libre: camino A, no responde) · no es una clave: sin sesión del CRM no hace nada
  waUrl: 'https://wmaxtlgqpvwgoyhpbzsn.supabase.co/functions/v1/whatsapp-enviar',   // WhatsApp del 099 por Kapso (13/12): responder desde el CRM
  adsUrl: 'https://wmaxtlgqpvwgoyhpbzsn.supabase.co/functions/v1/meta-ads-metricas',  // gasto y resultados de Meta Ads (solo lectura, 9/12)
  igUrl: 'https://wmaxtlgqpvwgoyhpbzsn.supabase.co/functions/v1/instagram-metricas',   // métricas de @mxc.perfumes (9/12)
  metaUrl: 'https://wmaxtlgqpvwgoyhpbzsn.supabase.co/functions/v1/meta-enviar', // responder por Instagram desde el CRM (9/12; Messenger no está conectado)
  archivos: false,   // mandar fotos y escuchar audios: pasar a true después de subir la conexión 66, whatsapp-enviar y meta-enviar
  vapid: '',   // clave pública VAPID (avisos push) · fase 4
  key: 'sb_publishable_P0frEwzJMyjTYEs_V5DBjA_T1lslo_U'
};
