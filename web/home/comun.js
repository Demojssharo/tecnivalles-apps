/* TECNI-VALLÈS · páginas públicas de prueba (home*): envío de solicitudes al ERP y asistente de chat.
   Las solicitudes entran en ERPNext como «TV Solicitud» (formulario web solicitud-tecni-vallès), con su origen (utm, gclid…).
   El asistente nunca da precios: orienta, recomienda la familia de producto y pide los datos para el estudio gratuito. */
(function () {
  var Q = new URLSearchParams(location.search);
  var TEL = '900 18 28 38', TEL_HREF = 'tel:+34900182838';
  window.tvEnviar = function (d) {
    var datos = Object.assign({
      doctype: 'TV Solicitud', estado: 'Nueva', tipo: 'Llamada',
      utm_source: Q.get('utm_source') || '', utm_medium: Q.get('utm_medium') || '', utm_campaign: Q.get('utm_campaign') || '',
      utm_content: Q.get('utm_content') || '', gclid: Q.get('gclid') || '', fbclid: Q.get('fbclid') || '',
      referrer: (document.referrer || '').slice(0, 140), landing_page: (location.pathname + location.search).slice(0, 140)
    }, d);
    Object.keys(datos).forEach(function (k) { if (datos[k] === '' || datos[k] == null) delete datos[k]; });
    var body = new URLSearchParams({ web_form: 'solicitud-tecni-vallès', data: JSON.stringify(datos) });
    return fetch('/api/method/frappe.website.doctype.web_form.web_form.accept', {
      method: 'POST', credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'X-Frappe-CSRF-Token': (window.frappe && frappe.csrf_token && frappe.csrf_token !== 'None') ? frappe.csrf_token : (window.__tvcsrf || '') },
      body: body
    }).then(function (r) { if (!r.ok) throw new Error('No se pudo enviar'); return r.json(); });
  };

  // Formularios marcados con data-tv-form: nombre, telefono, email, poblacion, notas (+ data-tipo).
  document.addEventListener('submit', function (e) {
    var f = e.target.closest && e.target.closest('form[data-tv-form]'); if (!f) return;
    e.preventDefault();
    var acepta = f.querySelector('[name=acepto]'); if (acepta && !acepta.checked) { aviso(f, 'Para enviar, acepta la política de privacidad.', true); return; }
    var g = function (n) { var x = f.querySelector('[name=' + n + ']'); return x ? String(x.value || '').trim() : ''; };
    if (!g('nombre') || !(g('telefono') || g('email'))) { aviso(f, 'Déjanos tu nombre y un teléfono o email.', true); return; }
    var extra = [].slice.call(f.querySelectorAll('[data-extra]')).map(function (x) { return x.value ? x.getAttribute('data-extra') + ': ' + x.value : ''; }).filter(Boolean);
    var b = f.querySelector('[type=submit]'); if (b) { b.disabled = true; b.dataset.t = b.textContent; b.textContent = 'Enviando…'; }
    tvEnviar({ tipo: f.getAttribute('data-tipo') || 'Llamada', nombre: g('nombre'), telefono: g('telefono'), email: g('email'), poblacion: g('poblacion'),
      notas: [g('notas')].concat(extra).filter(Boolean).join('\n') })
      .then(function () {
        // Medición: el mismo evento que lanzaba Contact Form 7 (para los activadores de Google Tag Manager / Ads que ya existan) y un generate_lead estándar
        try { var fid = f.getAttribute('data-cf7-id') || ''; f.dispatchEvent(new CustomEvent('wpcf7mailsent', { bubbles: true, detail: { contactFormId: fid, unitTag: f.getAttribute('data-cf7-unit') || '' } }));
          window.dataLayer = window.dataLayer || []; window.dataLayer.push({ event: 'wpcf7mailsent', formId: fid }, { event: 'generate_lead', form_id: fid, form_tipo: f.getAttribute('data-tipo') || 'Llamada' }); } catch (err) {}
        f.reset(); aviso(f, /^ca/.test(document.documentElement.lang) ? 'Gràcies! Et trucarem molt aviat per preparar el teu estudi gratuït.' : '¡Gracias! Te llamamos muy pronto para preparar tu estudio gratuito.'); if (window.tvGracias) window.tvGracias(f); })
      .catch(function () { aviso(f, (/^ca/.test(document.documentElement.lang) ? "No s'ha pogut enviar. Truca'ns gratis al " : 'No se ha podido enviar. Llámanos gratis al ') + TEL + '.', true); })
      .then(function () { if (b) { b.disabled = false; b.textContent = b.dataset.t; } });
  });
  function aviso(f, t, mal) { var o = f.querySelector('.tv-msg'); if (!o) { o = document.createElement('p'); o.className = 'tv-msg'; f.appendChild(o); } o.textContent = t; o.style.cssText = 'margin:10px 0 0;padding:10px 12px;border-radius:8px;font-weight:600;' + (mal ? 'background:#fde8e8;color:#8a1118' : 'background:#e6f6ec;color:#14532d'); }

  // ---------- Asistente de chat ----------
  if (!document.documentElement.hasAttribute('data-tv-bot')) return;
  var FAM = {
    asc: { t: 'Ascensor unifamiliar', d: 'Para viviendas de varias plantas: se adapta al hueco disponible y cuida el diseño.', img: 'https://tecnivalles.com/wp-content/uploads/2023/06/ascensores-unifamiliares.jpg', url: 'https://tecnivalles.com/ascensores-domesticos/' },
    elev: { t: 'Elevador vertical', d: 'Ideal para salvar un tramo corto (hasta unos 3–4 m) en casa, portales o comercios, en silla de ruedas o de pie.', img: 'https://tecnivalles.com/wp-content/uploads/2023/06/Elevadores-verticales.jpg', url: 'https://tecnivalles.com/elevadores-verticales/' },
    silla: { t: 'Silla salvaescaleras', d: 'Para quien camina pero le cuesta subir: se instala en la propia escalera, recta o curva, sin obras.', img: 'https://tecnivalles.com/wp-content/uploads/2023/06/sillas-salvaescaleras.jpg', url: 'https://tecnivalles.com/sillas-salvaescaleras/' },
    plat: { t: 'Plataforma salvaescaleras', d: 'Para subir en silla de ruedas por la escalera existente, recta o curva, plegable cuando no se usa.', img: 'https://tecnivalles.com/wp-content/uploads/2023/06/plataformas-salvaescaleras.jpg', url: 'https://tecnivalles.com/plataformas-salvaescaleras/' },
    carga: { t: 'Montacargas', d: 'Para subir mercancías entre plantas: a medida, hasta 3.000 kg.', img: 'https://tecnivalles.com/wp-content/uploads/2023/06/montacargas.jpg', url: 'https://tecnivalles.com/montacargas/' }
  };
  var css = '#tvb-btn{position:fixed;right:20px;bottom:20px;z-index:99990;display:flex;align-items:center;gap:10px;background:#A0141D;color:#fff;border:0;border-radius:999px;padding:14px 20px;font:700 16px/1 "Hanken Grotesk",system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.25);cursor:pointer}' +
    '#tvb-btn .pt{width:10px;height:10px;border-radius:50%;background:#4ade80;box-shadow:0 0 0 3px rgba(74,222,128,.3)}' +
    '#tvb{position:fixed;right:20px;bottom:86px;z-index:99991;width:min(380px,calc(100vw - 24px));height:min(560px,calc(100vh - 110px));background:#fff;border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.3);display:none;flex-direction:column;overflow:hidden;font:15px/1.45 "Hanken Grotesk",system-ui,sans-serif;color:#1f1f1f}' +
    '#tvb.on{display:flex}#tvb header{background:#A0141D;color:#fff;padding:14px 16px;display:flex;align-items:center;gap:10px}#tvb header b{font-size:16px}#tvb header small{display:block;opacity:.85;font-size:12px}#tvb header button{margin-left:auto;background:none;border:0;color:#fff;font-size:24px;cursor:pointer}' +
    '#tvb .ms{flex:1;overflow:auto;padding:14px;background:#f7f4f4}#tvb .m{max-width:86%;margin:6px 0;padding:10px 12px;border-radius:14px;white-space:pre-line}#tvb .b{background:#fff;border:1px solid #eee;border-bottom-left-radius:4px}#tvb .u{background:#A0141D;color:#fff;margin-left:auto;border-bottom-right-radius:4px}' +
    '#tvb .ops{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}#tvb .ops button{background:#fff;border:1.5px solid #A0141D;color:#A0141D;border-radius:999px;padding:7px 12px;font-weight:600;font-size:14px;font-family:inherit;cursor:pointer}#tvb .ops button:hover{background:#A0141D;color:#fff}' +
    '#tvb .card{background:#fff;border-radius:12px;overflow:hidden;border:1px solid #eee;margin:6px 0;max-width:86%}#tvb .card img{width:100%;height:120px;object-fit:cover;display:block}#tvb .card div{padding:10px 12px}#tvb .card a{color:#A0141D;font-weight:700}' +
    '#tvb form{display:flex;gap:8px;padding:10px;border-top:1px solid #eee}#tvb input{flex:1;border:1px solid #ddd;border-radius:10px;padding:10px;font:inherit}#tvb form button{background:#A0141D;color:#fff;border:0;border-radius:10px;padding:0 14px;font-weight:700;cursor:pointer}' +
    '@media(max-width:600px){#tvb-btn span.tx{display:none}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  var btn = document.createElement('button'); btn.id = 'tvb-btn'; btn.type = 'button'; btn.innerHTML = '<span class="pt"></span><span class="tx">¿Te ayudo a elegir?</span><span aria-hidden="true">💬</span>';
  var box = document.createElement('div'); box.id = 'tvb'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Asistente de Tecnivalles');
  box.innerHTML = '<header><span style="font-size:26px">🛗</span><div><b>Asistente Tecnivalles</b><small>Te orientamos en 1 minuto · estudio gratuito</small></div><button type="button" aria-label="Cerrar">×</button></header><div class="ms"></div><form><input placeholder="Escribe tu pregunta…" aria-label="Tu mensaje"><button>Enviar</button></form>';
  document.body.appendChild(btn); document.body.appendChild(box);
  var ms = box.querySelector('.ms'), inp = box.querySelector('input');
  var S = { paso: 'inicio', datos: {}, resumen: [] };
  function msg(t, quien) { var d = document.createElement('div'); d.className = 'm ' + (quien || 'b'); d.textContent = t; ms.appendChild(d); ms.scrollTop = ms.scrollHeight; }
  function ops(lista) { var d = document.createElement('div'); d.className = 'ops'; lista.forEach(function (o) { var b = document.createElement('button'); b.type = 'button'; b.textContent = o[0]; b.onclick = function () { d.remove(); msg(o[0], 'u'); setTimeout(function () { o[1](); }, 250); }; d.appendChild(b); }); ms.appendChild(d); ms.scrollTop = ms.scrollHeight; }
  function tarjeta(k) { var f = FAM[k], d = document.createElement('div'); d.className = 'card'; d.innerHTML = '<img alt="" src="' + f.img + '"><div><b>' + f.t + '</b><br>' + f.d + '<br><a href="' + f.url + '" target="_blank" rel="noopener">Ver modelos →</a></div>'; ms.appendChild(d); ms.scrollTop = ms.scrollHeight; }
  function inicio() {
    msg('¡Hola! 👋 Soy el asistente de Tecnivalles. Te ayudo a encontrar la mejor solución para salvar escaleras y desniveles. ¿Para dónde es?');
    ops([['🏠 Mi casa', casa], ['🏢 Comunidad o portal', function () { S.resumen.push('Comunidad / portal'); recomendar('elev', 'En portales y comunidades lo más habitual es un elevador vertical o una plataforma salvaescaleras, según el espacio.'); }],
      ['🏪 Negocio o mercancías', function () { S.resumen.push('Negocio / mercancías'); ops([['Subir personas', function () { recomendar('elev'); }], ['Subir mercancías', function () { recomendar('carga'); }]]); msg('¿Qué necesitas subir?'); }],
      ['🔧 Servicio técnico', function () { S.resumen.push('Servicio técnico / mantenimiento'); msg('Tenemos servicio técnico propio y de proximidad. Déjame tu nombre y teléfono y te llama un técnico.'); pedirDatos('Servicio técnico'); }],
      ['❓ Tengo una pregunta', function () { msg('Claro, escríbela abajo. Puedo contarte cómo trabajamos, la financiación, la garantía o qué equipo encaja contigo.'); }]]);
  }
  function casa() {
    S.resumen.push('Vivienda'); msg('¿Quién lo va a usar?');
    ops([['Camina, pero le cuesta subir', function () { S.resumen.push('Usuario camina con dificultad'); escalera(true); }], ['Va en silla de ruedas', function () { S.resumen.push('Usuario en silla de ruedas'); escalera(false); }], ['Queremos comodidad para toda la familia', function () { S.resumen.push('Comodidad familiar'); recomendar('asc'); }]]);
  }
  function escalera(camina) {
    msg('¿Cómo es la escalera o el desnivel?');
    ops([['Un tramo recto', function () { S.resumen.push('Escalera recta'); recomendar(camina ? 'silla' : 'plat'); }], ['Curva o con rellanos', function () { S.resumen.push('Escalera curva'); recomendar(camina ? 'silla' : 'plat'); }],
      ['Pocos escalones / un desnivel', function () { S.resumen.push('Desnivel corto'); recomendar('elev'); }], ['Varias plantas', function () { S.resumen.push('Varias plantas'); recomendar('asc'); }]]);
  }
  function recomendar(k, txt) {
    S.datos.familia = FAM[k].t; msg(txt || 'Por lo que me cuentas, la opción que mejor encaja es:'); tarjeta(k);
    msg('Cada casa es distinta, así que un técnico estudia tu caso gratis y sin compromiso, y te da la solución exacta. ¿Quieres que te llamemos?');
    ops([['📞 Sí, llamadme', function () { pedirDatos('Recomendado: ' + FAM[k].t); }], ['Prefiero llamar yo', function () { msg('Perfecto: llámanos gratis al ' + TEL + '. Lunes a jueves de 8:00 a 16:30 y viernes de 8:00 a 15:30.'); ops([['Llamar ahora', function () { location.href = TEL_HREF; }], ['Volver a empezar', reiniciar]]); }], ['Ver otras opciones', reiniciar]]);
  }
  function pedirDatos(motivo) { S.motivo = motivo; S.paso = 'nombre'; msg('¿Cómo te llamas?'); inp.focus(); }
  function reiniciar() { S = { paso: 'inicio', datos: {}, resumen: [] }; inicio(); }
  var FAQ = [
    [/obra|instal|tarda|plazo|d[ií]as/i, 'Somos instaladores propios: trabajamos rápido y limpio. El técnico te concreta en la visita si hace falta obra y cuánto se tarda en tu caso.', true],
    [/precio|cu[aá]nto|cuesta|vale|coste|caro|barato|presupuesto|tarifa/i, 'Cada instalación es a medida (escalera, espacio, acabados), así que el presupuesto lo hacemos tras un estudio técnico gratuito y sin compromiso. Y tienes financiación hasta 5 años. ¿Quieres que te llamemos para preparar el tuyo?', true],
    [/financ|plazos|mensual|pagar/i, 'Sí: puedes pagar en cómodos plazos, con financiación a medida de hasta 5 años. Te lo explicamos en el estudio gratuito. ¿Te llamamos?', true],
    [/garant/i, 'Nuestros equipos tienen la garantía del fabricante de 3 años, y servicio post-venta y mantenimiento rápido y eficaz.'],
    [/mantenim|aver[ií]a|t[eé]cnico|revisi/i, 'Tenemos servicio técnico propio y de proximidad, con mantenimiento urgente y garantizado. ¿Te llama un técnico?', true],
    [/silla|salvaescalera/i, 'Las sillas salvaescaleras son ideales si la persona camina pero le cuesta subir. Las hay para escaleras rectas, curvas e incluso de exterior.'],
    [/ruedas|plataforma/i, 'Si se va en silla de ruedas, una plataforma salvaescaleras o un elevador vertical son la solución, según la escalera y el espacio.'],
    [/ascensor|unifamiliar|dom[eé]stico|plantas/i, 'Nuestros ascensores unifamiliares se adaptan al espacio disponible y cuidan el diseño (acero, inox, melamina o panorámicos).'],
    [/montacarg|mercanc|carga/i, 'Los montacargas se hacen a medida y elevan cargas de hasta 3.000 kg entre plantas.'],
    [/zona|d[oó]nde|catalu|barcelona|provincia/i, 'Trabajamos en Cataluña con instaladores y servicio técnico propios. Dinos tu población y lo confirmamos.'],
    [/tel[eé]fono|llamar|horario|hablar/i, 'Llámanos gratis al ' + TEL + '. Lunes a jueves de 8:00 a 16:30 y viernes de 8:00 a 15:30. O déjame tu número y te llamamos.', true],
    [/hola|buenas|buenos/i, '¡Hola! ¿En qué te puedo ayudar?']
  ];
  function libre(t) {
    if (S.paso === 'nombre') { S.datos.nombre = t; S.paso = 'tel'; msg('Gracias, ' + t.split(' ')[0] + '. ¿A qué teléfono te llamamos?'); return; }
    if (S.paso === 'tel') { if (!/\d{6,}/.test(t.replace(/\D/g, ''))) { msg('¿Me lo escribes con los números? Ej.: 600 123 456'); return; } S.datos.telefono = t; S.paso = 'pob'; msg('¿En qué población está la vivienda o el edificio?'); return; }
    if (S.paso === 'pob') { S.datos.poblacion = t; S.paso = 'enviando'; enviar(); return; }
    for (var i = 0; i < FAQ.length; i++) if (FAQ[i][0].test(t)) { msg(FAQ[i][1]); if (FAQ[i][2]) ops([['📞 Sí, llamadme', function () { pedirDatos('Pregunta: ' + t); }], ['Ayúdame a elegir', reiniciar]]); return; }
    msg('Te lo resuelve mejor un técnico en una llamada corta y gratuita. ¿Te llamamos?'); ops([['📞 Sí, llamadme', function () { pedirDatos('Pregunta: ' + t); }], ['Ayúdame a elegir', reiniciar]]);
  }
  function enviar() {
    msg('Un segundo, lo estoy enviando…');
    tvEnviar({ tipo: 'Llamada', nombre: S.datos.nombre, telefono: S.datos.telefono, poblacion: S.datos.poblacion, notas: ['Asistente web', S.motivo].concat(S.resumen).filter(Boolean).join(' · ') })
      .then(function () { msg('¡Listo! ✅ Te llamamos muy pronto para preparar tu estudio gratuito. Si es urgente: ' + TEL + '.'); S.paso = 'hecho'; })
      .catch(function () { msg('No he podido enviarlo. Llámanos gratis al ' + TEL + ' y te atendemos enseguida.'); S.paso = 'inicio'; });
  }
  box.querySelector('form').addEventListener('submit', function (e) { e.preventDefault(); var t = inp.value.trim(); if (!t) return; inp.value = ''; msg(t, 'u'); setTimeout(function () { libre(t); }, 300); });
  function abrir() { box.classList.add('on'); if (!ms.childNodes.length) inicio(); setTimeout(function () { inp.focus(); }, 50); }
  btn.onclick = function () { box.classList.contains('on') ? box.classList.remove('on') : abrir(); };
  box.querySelector('header button').onclick = function () { box.classList.remove('on'); };
  window.tvAbrirBot = abrir;
  [].slice.call(document.querySelectorAll('[data-abrir-bot]')).forEach(function (x) { x.addEventListener('click', function (e) { e.preventDefault(); abrir(); }); });
})();
