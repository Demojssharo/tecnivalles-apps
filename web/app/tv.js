/* TECNI-VALLÈS · Operativa en una página.
 * Se ejecuta dentro de ERPNext (página web /tv): usa la sesión del usuario conectado,
 * lee y escribe directamente en ERPNext por su API. No guarda claves.
 * Código fuente: github.com/Demojssharo/tecnivalles-apps (web/app/tv.js).
 */
(function () {
'use strict';
if (window.__TV_APP__) return; window.__TV_APP__ = true;

// ---------------------------------------------------------------- configuración
const CFG = {
  empresa: 'TECNI-VALLES ASCENSORES, SL',
  grupoCatalogo: 'Catálogo TECNI-VALLÈS',
  tarifa: 'Tarifa TECNI-VALLÈS 2026',
  tarifaCostes: 'Costes TECNI-VALLÈS 2026',
  plantillaPagos: 'TECNI-VALLÈS 50-40-10',
  plantillaProyecto: 'TECNI-VALLÈS · Ascensor con montaje',
  impuestos: 'Spain Tax - TV',
  proveedorFabrica: 'On Level Quality SL',
  formatoOferta: 'Quotation Classic',
  formatoProforma: 'Factura proforma TECNI-VALLÈS',
  preciosDemo: true,
  cuentaSueldos: '5213 - Salario. - TV', costeHoraDefecto: 30, cuentaClientes: '1310 - DEUDORES VARIOS - TV', cuentaAnticipos: '2130 - Anticipos de clientes - TV', cuentaCoste: '5111 - Costo sobre ventas - TV',
  margenObjetivo: 25, umbralHoras: 15, umbralRetraso: 7,
  olq: { empresa: 'On Level Quality SL', tarifa: 'Tarifa On Level 2026', impuestos: 'IVA 21% repercutido - OLQ', fg: 'Finished Goods - OLQ', wip: 'Work In Progress - OLQ', src: 'Stores - OLQ', cliente: 'TECNI-VALLES ASCENSORES, SL' },
  compraFamilia: { 'Ascensores domésticos': 'OLQ-ASC-FAB', 'Elevadores verticales': 'OLQ-PLAT-VERT', 'Sillas salvaescaleras': 'OLQ-SILLA-REC', 'Plataformas salvaescaleras': 'OLQ-PLAT-VERT', 'Montacargas': 'OLQ-ASC-FAB' },
  cuentasCobro: { 'Transferencia bancaria': '1210 - Banco - TV', 'Bizum': '1210 - Banco - TV', 'Credit Card': '1210 - Banco - TV', 'Cash': '1110 - Efectivo - TV' },
  cuentaBanco: 'Cuenta principal TECNI-VALLÈS - Banco principal (pendiente)', cuentaBancoContable: '1210 - Banco - TV',
  familiasProducto: ['Ascensores domésticos', 'Elevadores verticales', 'Sillas salvaescaleras', 'Plataformas salvaescaleras', 'Montacargas', 'Ascensores unifamiliares', 'Plataformas elevadoras', 'Salvaescaleras'],
  posthogKey: '', // clave pública del proyecto de PostHog (empieza por phc_); vacía = sin PostHog
  prefijos: { 'Ascensores unifamiliares': 'ASC', 'Plataformas elevadoras': 'PLA', 'Salvaescaleras': 'SAL', 'Montacargas': 'MON', 'Mantenimiento y servicios': 'SER' },
};
const IVA = 0.21;

// ---------------------------------------------------------------- utilidades
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = n => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always', maximumFractionDigits: (n || 0) % 1 ? 2 : 0 }).format(n || 0).replace(/^(-?\d{1,3})(\d{3})(?=[,\s])/, '$1.$2');
const pc = v => (Math.round(v * 10) / 10).toLocaleString('es-ES') + ' %';
const eurS = v => (v > 0.5 ? '+' : '') + eur(v);
const pd = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addD = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const fmt = (s, o = { day: 'numeric', month: 'short' }) => s ? pd(s).toLocaleDateString('es-ES', o) : '—';
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
const sinDemo = s => String(s || '').replace(/ \((Demo|Ejemplo)\)/, '');
const sinNum = s => String(s || '').replace(/^\d+[a-z]? · /, '').replace(/ · factura .*/, '');
const HOY = new Date(); HOY.setHours(0, 0, 0, 0);
const hoy = iso(HOY);
let toastT;
function toast(t, err) { let e = $('#tv-toast'); if (!e) { e = document.createElement('div'); e.id = 'tv-toast'; $('#tv').append(e); } e.textContent = t; e.className = err ? 'err show' : 'show'; clearTimeout(toastT); toastT = setTimeout(() => e.className = '', err ? 6000 : 2600); }

// ---------------------------------------------------------------- API de ERPNext (misma sesión)
// Remitente de los emails que salen de la app: el del ERP (autorizado a enviar) mientras no haya cuenta de la empresa.
const remitente = () => (D.ajustes && D.ajustes.email_remitente) || `TECNI-VALLÈS <notifications@${location.hostname}>`;
function csrf() { return (window.frappe && frappe.csrf_token && frappe.csrf_token !== 'None') ? frappe.csrf_token : ''; }
function errorTexto(j, t) {
  try { if (j && j._server_messages) return JSON.parse(j._server_messages).map(m => { try { return JSON.parse(m).message; } catch { return m; } }).join(' ').replace(/<[^>]+>/g, ''); } catch {}
  return (j && (j.exception || j.message)) || String(t || '').slice(0, 200);
}
async function req(url, opts = {}) {
  const r = await fetch(url, { credentials: 'same-origin', ...opts, headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-Frappe-CSRF-Token': csrf(), ...(opts.headers || {}) } });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  if (!r.ok) throw new Error(errorTexto(j, t) || ('Error ' + r.status));
  return j;
}
const call = (method, args = {}) => req('/api/method/' + method, { method: 'POST', body: JSON.stringify(args) }).then(j => j.message);
const metodoDoc = (method, doc, args) => req('/api/method/run_doc_method', { method: 'POST', body: JSON.stringify({ method, docs: JSON.stringify(doc), args: args ? JSON.stringify(args) : undefined }) }).then(j => j.docs?.[0] || doc);
// Aplica los anticipos cobrados (cuenta 2130) a las facturas confirmadas pendientes del cliente: lo mismo que «Conciliación de pagos» en ERPNext.
async function conciliarCliente(cliente) {
  const base = await leer('Payment Reconciliation', 'Payment Reconciliation');
  let d = { ...base, company: CFG.empresa, party_type: 'Customer', party: cliente, receivable_payable_account: CFG.cuentaClientes, default_advance_account: CFG.cuentaAnticipos, invoices: [], payments: [], allocation: [] };
  d = await metodoDoc('get_unreconciled_entries', d);
  if (!(d.invoices || []).length || !(d.payments || []).length) return 0;
  d = await metodoDoc('allocate_entries', d, { invoices: d.invoices, payments: d.payments });
  if (!(d.allocation || []).length) return 0;
  await metodoDoc('reconcile', d); return d.allocation.length;
}
// Listas grandes: se leen por páginas hasta el final (sin tope silencioso). Límites pequeños (búsquedas de 1 registro) van en una sola llamada.
const PAGINA = 2000;
async function lista(doctype, fields, filters = [], order_by = 'modified desc', limit = 500, parent) {
  const base = { doctype, fields, filters, order_by: order_by || 'modified desc', ...(parent ? { parent } : {}) };
  if (limit && limit <= 100) return call('frappe.client.get_list', { ...base, limit_page_length: limit });
  const out = [];
  for (let start = 0; start < 500000; start += PAGINA) {
    const pg = await call('frappe.client.get_list', { ...base, limit_start: start, limit_page_length: PAGINA });
    out.push(...pg); if (pg.length < PAGINA) break;
  }
  return out;
}
const leer = (doctype, name) => call('frappe.client.get', { doctype, name });
const crear = doc => call('frappe.client.insert', { doc });
const ES_EQUIPO = /^OLQ-(ASC|PLAT|SILLA)/; // equipo de fábrica comprado para una obra
const validar = doc => call('frappe.client.submit', { doc });
const fijar = (doctype, name, campos) => req(`/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`, { method: 'PUT', body: JSON.stringify(campos) }).then(j => j.data);
// Los PDF de facturas, justificantes, albaranes y ofertas firmadas se guardan ordenados: Facturas/AAAA/Ventas|Compras|Cobros|Pagos|Albaranes.
async function carpetaArchivo(doctype, docname) {
  let raiz = 'Facturas', sub = { 'Sales Invoice': 'Ventas', 'Purchase Invoice': 'Compras', 'Purchase Receipt': 'Albaranes' }[doctype];
  if (doctype === 'Payment Entry') sub = (await call('frappe.client.get_value', { doctype, filters: { name: docname }, fieldname: 'payment_type' }))?.payment_type === 'Receive' ? 'Cobros' : 'Pagos';
  if (doctype === 'Quotation') { raiz = 'Ofertas firmadas'; sub = ''; }
  if (!sub && raiz === 'Facturas') return null;
  const y = String(HOY.getFullYear()), ruta = ['Home', raiz, y, sub].filter(Boolean);
  for (let i = 1; i < ruta.length; i++) { const n = ruta.slice(0, i + 1).join('/'); if (!(await call('frappe.client.get_count', { doctype: 'File', filters: { name: n, is_folder: 1 } }))) await call('frappe.core.api.file.create_new_folder', { file_name: ruta[i], folder: ruta.slice(0, i).join('/') }); }
  return ruta.join('/');
}
async function subirArchivo(file, doctype, docname, fieldname, privado = false) {
  // Solo PDF, imágenes y hojas o documentos de oficina, hasta 15 MB; el nombre se limpia para que no lleve rutas ni caracteres raros.
  if (!file) throw new Error('Falta el archivo');
  // Las versiones de la propia app (tv-vAAAAMMDD-hash.js) se suben por Versiones, solo dirección: no pasan por el filtro de adjuntos.
  const esVersion = doctype === 'Web Page' && /^tv-v\d{8}-[0-9a-f]{8}\.js$/.test(file.name) && puede('ajustes');
  if (!esVersion) {
  if (file.size > 15 * 1024 * 1024) throw new Error('El archivo pasa de 15 MB: redúcelo o haz una foto');
  const ext = (file.name.match(/\.([a-z0-9]{1,5})$/i) || [])[1]?.toLowerCase() || '';
  if (!/^(pdf|jpe?g|png|webp|heic|heif|gif|xlsx?|csv|docx?)$/.test(ext) || (file.type && !/^(application\/pdf|image\/|application\/vnd|text\/csv|application\/msword)/.test(file.type))) throw new Error('Solo se admiten PDF, fotos, Excel, CSV o Word');
  file = new File([file], (file.name.replace(/\.[^.]+$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 60) || 'adjunto') + '.' + ext, { type: file.type });
  }
  const fd = new FormData(); fd.append('file', file, file.name); fd.append('doctype', doctype); fd.append('docname', docname); if (fieldname) fd.append('fieldname', fieldname); fd.append('is_private', privado ? '1' : '0');
  const carpeta = await carpetaArchivo(doctype, docname).catch(() => null); if (carpeta) fd.append('folder', carpeta);
  const r = await fetch('/api/method/upload_file', { method: 'POST', body: fd, credentials: 'same-origin', headers: { 'X-Frappe-CSRF-Token': csrf(), 'Accept': 'application/json' } });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(errorTexto(j) || 'No se pudo subir la foto');
  return j.message.file_url;
}

const nomLinea = l => l.item_code === 'TV-OPC' && l.description ? String(l.description).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : l.item_name;
// ---------------------------------------------------------------- datos
const D = { cargado: false };
async function cargar() {
  const seguro = (...x) => lista(...x).catch(() => []);
  const E = CFG.empresa;
  const [fams, items, precios, clientes, ofertas, pedidos, cobros, facturas, leads, opps, proyectos, compras, tecnicosCampo] = await Promise.all([
    seguro('Item Group', ['name'], [['parent_item_group', '=', CFG.grupoCatalogo]], 'lft asc', 50),
    seguro('Item', ['name', 'item_code', 'item_name', 'description', 'item_group', 'image', 'url_video', 'url_render', 'url_ficha', 'zona_catalogo', 'descuento_catalogo', 'disabled', 'is_sales_item', 'mostrar_en_home', 'requiere_mantenedora', 'dias_montaje_f1', 'dias_montaje_f2'], [['item_group', 'in', CFG.familiasProducto.concat(['Mantenimiento y servicios'])]], 'item_name asc', 500),
    seguro('Item Price', ['name', 'item_code', 'price_list_rate'], [['price_list', '=', CFG.tarifa]], 'modified desc', 1000),
    seguro('Customer', ['name', 'customer_name', 'customer_type', 'email_id', 'mobile_no'], [['disabled', '=', 0]], 'customer_name asc', 1000),
    seguro('Quotation', ['name', 'owner', 'quotation_to', 'party_name', 'customer_name', 'transaction_date', 'valid_till', 'status', 'docstatus', 'net_total', 'grand_total', 'modified', 'utm_source', 'utm_medium', 'utm_campaign', 'modalidad_oferta', 'direccion_obra', 'poblacion_obra', 'plazo_semanas', 'inicio_previsto', 'estado_firma', 'metodo_firma', 'firmante_nombre', 'firmante_dni', 'fecha_firma', 'firma_imagen', 'pdf_firmado', 'firma_huella', 'firma_token', 'configuracion'], [['company', '=', E], ['docstatus', '<', 2]], 'transaction_date desc', 300),
    seguro('Sales Order', ['name', 'customer', 'transaction_date', 'delivery_date', 'net_total', 'grand_total', 'advance_paid', 'per_billed', 'status', 'docstatus', 'utm_source', 'utm_medium', 'utm_campaign', 'owner', 'reserva'], [['company', '=', E], ['docstatus', '=', 1]], 'transaction_date desc', 300),
    seguro('Payment Entry', ['name', 'party', 'paid_amount', 'docstatus', 'posting_date', 'reference_no', 'justificante', 'tv_hito', 'movimiento_banco', 'payment_type', 'mode_of_payment'], [['company', '=', E], ['payment_type', '=', 'Receive'], ['docstatus', '<', 2]], 'posting_date desc', 500),
    seguro('Sales Invoice', ['name', 'customer', 'net_total', 'grand_total', 'outstanding_amount', 'docstatus', 'posting_date', 'tv_hito', 'project', 'status', 'due_date', 'reclamacion_nivel', 'reclamacion_fecha', 'reclamacion_nota'], [['company', '=', E], ['docstatus', '<', 2]], 'posting_date desc', 500),
    seguro('Lead', ['name', 'lead_name', 'company_name', 'city', 'status', 'utm_source', 'utm_medium', 'utm_campaign', 'email_id', 'mobile_no', 'creation'], [['company', '=', E]], 'creation desc', 300),
    seguro('Opportunity', ['name', 'party_name', 'customer_name', 'opportunity_from', 'sales_stage', 'status', 'opportunity_amount', 'probability', 'expected_closing', 'transaction_date', 'utm_source', 'utm_medium', 'utm_campaign'], [['company', '=', E]], 'transaction_date desc', 300),
    seguro('Project', ['name', 'project_name', 'customer', 'km_obra', 'expected_start_date', 'expected_end_date', 'status', 'percent_complete', 'sales_order', 'actual_end_date', 'fases_montaje', 'sin_montaje', 'motivo_sin_montaje', 'reserva', 'mantenedora', 'entrega_mantenedora', 'montador_entrega', 'nota_montaje', 'espera_acordada'], [['company', '=', E]], 'expected_start_date asc', 200),
    seguro('Purchase Order', ['name', 'supplier', 'project', 'status', 'docstatus', 'destino_compra', 'tv_reparacion', 'per_received', 'per_billed', 'schedule_date', 'net_total', 'grand_total', 'orden_fabricacion', 'pedido_fabrica', 'fecha_prevista', 'fecha_prevista_original', 'disponible_fecha', 'disponible_por', 'transaction_date', 'creation', 'fuera_presupuesto'], [['company', '=', E], ['docstatus', '<', 2]], 'transaction_date desc', 300),
    Promise.resolve(null),
  ]);
  const nombresQ = ofertas.map(q => q.name), nombresSO = pedidos.map(s => s.name), nombresP = proyectos.map(p => p.name);
  const [docsQ, firmas] = await Promise.all([
    nombresQ.length ? seguro('TV Documento Oferta', ['name', 'parent', 'idx', 'tipo', 'titulo', 'archivo', 'obligatorio'], [['parent', 'in', nombresQ]], 'idx asc', 3000, 'Quotation') : [],
    seguro('TV Firma', ['name', 'token', 'oferta', 'nombre', 'dni', 'email', 'acepta_oferta', 'acepta_contrato', 'acepta_docs', 'huella', 'navegador', 'creation', 'procesada'], [['procesada', '=', 0]], 'creation asc', 100),
  ]);
  D.firmasPendientes = firmas;
  [D.montadores, D.mantenedoras, D.ajustes, D.recibos, D.plantillaPagos] = await Promise.all([seguro('TV Montador', ['name', 'nombre', 'tipo', 'activo', 'email', 'usuario', 'empleado', 'proveedor', 'token'], [], 'nombre asc', 200), seguro('Supplier', ['name'], [['supplier_group', '=', 'Mantenedoras']], 'name asc', 50), leer('TV Ajustes', 'TV Ajustes').catch(() => ({})), seguro('Purchase Receipt', ['name', 'posting_date'], [['company', '=', E], ['docstatus', '=', 1]], 'posting_date asc', 2000), leer('Payment Terms Template', CFG.plantillaPagos).catch(() => null)]);
  D.festivos = new Set(D.ajustes?.festivos ? (await seguro('Holiday', ['holiday_date'], [['parent', '=', D.ajustes.festivos]], 'holiday_date asc', 2000, 'Holiday List')).map(h => h.holiday_date) : []);
  D.opciones = await seguro('TV Opcion', ['name', 'familia', 'modelos', 'grupo', 'eleccion', 'nombre', 'codigo', 'color', 'imagen', 'defecto', 'activo', 'precio', 'parametro', 'incluido', 'maximo', 'articulo', 'editable', 'orden', 'coste', 'proveedor', 'articulo_compra'], [], 'orden asc', 1000);
  D.visitas = await seguro('TV Visita', ['name', 'owner', 'comercial', 'estado', 'origen', 'fecha', 'tecnico', 'nombre', 'telefono', 'email', 'direccion', 'poblacion', 'producto', 'producto_nombre', 'notas', 'resultado', 'motivo_cancelacion', 'lead', 'solicitud', 'cliente', 'oferta', 'utm_source', 'utm_campaign', 'creation', 'modified'], [], 'creation desc', 2000);
  D.reparaciones = await seguro('TV Reparacion', ['name', 'tipo', 'estado', 'fecha_cita', 'tecnico', 'cliente', 'nombre', 'telefono', 'email', 'direccion', 'poblacion', 'equipo', 'ticket', 'averia', 'trabajo', 'horas', 'materiales', 'salida_stock', 'compra', 'factura', 'cobrar', 'creation', 'modified'], [], 'modified desc', 500);
  const [lineasQ, lineasSO, plazos, tareas, refsPago] = await Promise.all([
    nombresQ.length ? seguro('Quotation Item', ['parent', 'item_code', 'item_name', 'qty', 'rate', 'amount', 'discount_percentage', 'price_list_rate', 'description'], [['parent', 'in', nombresQ]], 'idx asc', 3000, 'Quotation') : [],
    nombresSO.length ? seguro('Sales Order Item', ['name', 'parent', 'prevdoc_docname', 'item_code', 'item_name', 'item_group', 'qty', 'rate'], [['parent', 'in', nombresSO]], 'idx asc', 3000, 'Sales Order') : [],
    nombresSO.length ? seguro('Payment Schedule', ['name', 'idx', 'parent', 'payment_term', 'description', 'invoice_portion', 'payment_amount', 'due_date', 'paid_amount'], [['parent', 'in', nombresSO]], 'idx asc', 3000, 'Sales Order') : [],
    nombresP.length ? seguro('Task', ['name', 'subject', 'project', 'exp_start_date', 'exp_end_date', 'status', 'progress', 'type', 'tecnico', 'expected_time', 'horas_reales', 'coste_previsto', 'coste_real', 'template_task', 'orden_fabricacion', 'act_start_date', 'act_end_date', 'aviso_email', 'causa_retraso', 'nota_retraso'], [['project', 'in', nombresP]], 'exp_start_date asc', 3000) : [],
    seguro('Payment Entry Reference', ['parent', 'reference_doctype', 'reference_name', 'allocated_amount'], [['reference_doctype', '=', 'Sales Order']], 'modified desc', 3000, 'Payment Entry').catch(() => []),
  ]);
  const fNoCat = CFG.familiasProducto.concat(['Mantenimiento y servicios']);
  const [gastos, canales] = await Promise.all([
    seguro('TV Gasto Marketing', ['name', 'fecha', 'canal', 'campana', 'importe', 'notas'], [], 'fecha desc', 2000).catch(() => []),
    seguro('UTM Source', ['name'], [], 'name asc', 500).catch(() => []),
  ]);
  D.gastos = gastos; D.canales = canales.map(x => x.name);
  const [home, solicitudes, boms, costes, comprables, proveedores] = await Promise.all([
    seguro('TV Producto Home', CAMPOS_HOME, [], 'orden asc', 500).catch(() => []),
    seguro('TV Solicitud', CAMPOS_SOL, [], 'creation desc', 500).catch(() => []),
    seguro('BOM', ['name', 'item', 'total_cost', 'is_default'], [['is_active', '=', 1], ['is_default', '=', 1], ['docstatus', '=', 1], ['company', '=', E]], 'modified desc', 500),
    seguro('Item Price', ['name', 'item_code', 'price_list_rate'], [['price_list', '=', CFG.tarifaCostes]], 'modified desc', 2000),
    seguro('Item', ['item_code', 'item_name', 'item_group'], [['is_purchase_item', '=', 1], ['disabled', '=', 0], ['item_group', 'not in', fNoCat]], 'item_name asc', 2000),
    seguro('Supplier', ['name'], [['disabled', '=', 0]], 'name asc', 500),
  ]);
  const lineasBom = boms.length ? await seguro('BOM Item', ['parent', 'item_code', 'item_name', 'qty', 'rate', 'amount', 'proveedor'], [['parent', 'in', boms.map(b => b.name)]], 'idx asc', 5000, 'BOM') : [];
  const coste = {}; costes.forEach(c => { if (!(c.item_code in coste)) coste[c.item_code] = c; });
  Object.assign(D, { home, solicitudes, costes: coste, comprables, proveedores: proveedores.map(x => x.name) });
  const precio = {}; precios.forEach(p => { if (!(p.item_code in precio)) precio[p.item_code] = p; });
  Object.assign(D, {
    familias: fams.map(f => f.name), clientes, leads, opps, compras, facturas,
    productos: items.filter(i => !i.disabled).map(i => { const b = boms.find(x => x.item === i.item_code); return { ...i, precio: precio[i.item_code]?.price_list_rate || 0, precioId: precio[i.item_code]?.name,
      bom: b ? { name: b.name, coste: b.total_cost, lineas: lineasBom.filter(l => l.parent === b.name) } : null }; }),
    ofertas: ofertas.map(q => ({ ...q, documentos: docsQ.filter(d => d.parent === q.name), lineas: lineasQ.filter(l => l.parent === q.name), pedido: (lineasSO.find(l => l.prevdoc_docname === q.name) || {}).parent || null })),
    pedidos: pedidos.map(s => {
      // Un cobro es del pedido si lo referencia o si es de uno de sus hitos: al confirmar la factura, ERPNext pasa la referencia del pedido a la factura.
      const hitos = new Set(plazos.filter(p => p.parent === s.name).map(p => p.name));
      const cob = cobros.filter(c => (c.tv_hito && hitos.has(c.tv_hito)) || refsPago.some(r => r.parent === c.name && r.reference_name === s.name));
      return { ...s, lineas: lineasSO.filter(l => l.parent === s.name), plazos: plazos.filter(p => p.parent === s.name),
        cobros: cob, cobrado: cob.filter(c => c.docstatus === 1).reduce((a, c) => a + c.paid_amount, 0),
        cobroBorrador: cob.find(c => c.docstatus === 0) || null };
    }),
    proyectos: proyectos.map(p => ({ ...p, tareas: tareas.filter(t => t.project === p.name && t.exp_start_date), compras: compras.filter(c => c.project === p.name) })), comprasSinObra: compras.filter(c => !c.project),
    tareas,
    actualizado: new Date(),
  });
  const [facLin, pagos, refsPagos, facProv, facProvLin, movs, recLin, poLin, partes, ordenes, salidas, empleados, horasTS, hojas, seLin, cobrosRec, cobrosAnul, tickets] = await Promise.all([
    D.facturas.length ? seguro('Sales Invoice Item', ['parent', 'sales_order'], [['parent', 'in', D.facturas.map(f => f.name)]], 'idx asc', 3000, 'Sales Invoice') : [],
    seguro('Payment Entry', ['name', 'party', 'paid_amount', 'docstatus', 'posting_date', 'reference_no', 'justificante', 'movimiento_banco', 'payment_type'], [['company', '=', CFG.empresa], ['payment_type', '=', 'Pay'], ['docstatus', '<', 2]], 'posting_date desc', 500),
    seguro('Payment Entry Reference', ['parent', 'reference_doctype', 'reference_name', 'allocated_amount'], [['reference_doctype', 'in', ['Purchase Invoice', 'Purchase Order']]], 'modified desc', 3000, 'Payment Entry'),
    seguro('Purchase Invoice', ['name', 'supplier', 'bill_no', 'bill_date', 'grand_total', 'net_total', 'outstanding_amount', 'due_date', 'docstatus', 'factura_pdf', 'posting_date', 'extra_concepto', 'extra_horas', 'extra_importe', 'extra_repercutido', 'is_return', 'return_against'], [['company', '=', CFG.empresa], ['docstatus', '<', 2]], 'posting_date desc', 500),
    seguro('Purchase Invoice Item', ['parent', 'purchase_order', 'item_code', 'item_name', 'amount', 'project', 'description'], [['docstatus', '<', 2]], 'idx asc', 3000, 'Purchase Invoice'),
    seguro('Bank Transaction', ['name', 'date', 'deposit', 'withdrawal', 'description', 'reference_number', 'status', 'unallocated_amount', 'docstatus'], [['bank_account', '=', CFG.cuentaBanco]], 'date desc', 500),
    seguro('Purchase Receipt Item', ['parent', 'purchase_order', 'amount', 'docstatus', 'item_code', 'item_name', 'project', 'warehouse', 'qty', 'valuation_rate'], [['docstatus', '=', 1]], 'idx asc', 3000, 'Purchase Receipt'),
    seguro('Purchase Order Item', ['parent', 'item_code', 'item_name', 'amount', 'project', 'description', 'qty', 'uom'], [['docstatus', '<', 2]], 'idx asc', 3000, 'Purchase Order'),
    seguro('TV Parte', ['name', 'empresa', 'proveedor', 'orden_fabricacion', 'proyecto', 'tarea', 'fecha', 'operario', 'horas', 'avance', 'hito', 'descripcion', 'adjunto', 'montador', 'actividad', 'causa', 'origen', 'km', 'viaje_horas', 'dietas', 'peajes'], [], 'fecha desc', 2000),
    seguro('Work Order', ['name', 'status', 'actual_start_date', 'actual_end_date', 'produced_qty', 'qty', 'planned_start_date', 'expected_delivery_date', 'production_item'], [['company', '=', CFG.olq.empresa]], 'creation desc', 500),
    seguro('Stock Entry', ['name', 'project', 'posting_date', 'total_outgoing_value', 'docstatus'], [['company', '=', CFG.empresa], ['purpose', '=', 'Material Issue'], ['docstatus', '=', 1]], 'posting_date desc', 500),
    seguro('Employee', ['name', 'employee_name', 'coste_hora', 'status'], [['company', '=', CFG.empresa], ['status', '=', 'Active']], 'employee_name asc', 500),
    seguro('Timesheet Detail', ['parent', 'project', 'task', 'hours', 'from_time'], [['docstatus', '=', 1], ['project', 'is', 'set']], 'from_time asc', 5000, 'Timesheet'),
    seguro('Timesheet', ['name', 'employee'], [['company', '=', CFG.empresa], ['docstatus', '=', 1]], 'modified desc', 5000),
    seguro('Stock Entry Detail', ['parent', 'item_code', 'item_name', 'amount', 'qty', 'uom'], [['docstatus', '=', 1]], 'idx asc', 5000, 'Stock Entry'),
    seguro('Payment Entry', ['name', 'party', 'paid_amount', 'docstatus', 'posting_date', 'reference_no', 'movimiento_banco', 'unallocated_amount'], [['company', '=', CFG.empresa], ['payment_type', '=', 'Receive'], ['docstatus', '<', 2]], 'posting_date desc', 1000),
    seguro('Payment Entry', ['name', 'tv_hito', 'paid_amount'], [['company', '=', CFG.empresa], ['docstatus', '=', 2], ['tv_hito', 'is', 'set']], 'modified desc', 500),
    seguro('HD Ticket', ['name', 'subject', 'status', 'priority', 'customer', 'opening_date', 'response_by', 'resolution_by', 'agreement_status'], [['status_category', '!=', 'Resolved']], 'opening_date asc', 500)]);
  D.facturas.forEach(f => { f.pedido = (facLin.find(l => l.parent === f.name && l.sales_order) || {}).sales_order || null; f.proyecto = f.project; });
  D.facturasProv = facProv.map(f => ({ ...f, pedidoCompra: (facProvLin.find(l => l.parent === f.name && l.purchase_order) || {}).purchase_order || null, proyecto: (facProvLin.find(l => l.parent === f.name && l.project) || {}).project || null,
    pagos: pagos.filter(pg => refsPagos.some(r => r.parent === pg.name && r.reference_name === f.name)) }));
  // Un abono sin pedido en sus líneas pertenece al pedido y a la obra de la factura que corrige.
  D.facturasProv.forEach(f => { if (f.is_return && f.return_against && (!f.pedidoCompra || !f.proyecto)) { const o = D.facturasProv.find(x => x.name === f.return_against); if (o) { f.pedidoCompra = f.pedidoCompra || o.pedidoCompra; f.proyecto = f.proyecto || o.proyecto; } } });
  D.pagos = pagos; D.cobrosRec = cobrosRec; D.cobrosAnul = cobrosAnul; D.tickets = tickets; D.movimientos = movs; D.partes = partes; D.ordenes = ordenes; D.empleados = empleados;
  // El importe se valora con el coste/hora vigente del técnico (el campo de coste de ERPNext no se expone por la API a todos los perfiles).
  const empDe = Object.fromEntries(hojas.map(h => [h.name, h.employee]));
  D.horas = horasTS.map(h => { const e = empleados.find(x => x.name === empDe[h.parent]); return { ...h, employee: empDe[h.parent], costing_amount: h.hours * (e?.coste_hora || CFG.costeHoraDefecto) }; });
  // Salidas de almacén a la obra: la del equipo comprado para ella es la «entrega»; el resto es material de almacén (coste de la obra en «Otros»).
  salidas.forEach(x => { x.lineas = seLin.filter(l => l.parent === x.name); });
  D.proyectos.forEach(pr => { const ss = salidas.filter(x => x.project === pr.name); pr.entrega = ss.find(x => x.lineas.some(l => ES_EQUIPO.test(l.item_code))) || (ss.length && !seLin.length ? ss[0] : null); pr.salidasMaterial = ss.filter(x => x !== pr.entrega); });
  // Facturas de gasto directo (sin pedido de compra) imputadas a la obra.
  D.facturasProv.forEach(f => { if (!f.pedidoCompra) f.lineas = facProvLin.filter(l => l.parent === f.name); });
  D.proyectos.forEach(pr => pr.compras.forEach(po => { po.facturas = D.facturasProv.filter(f => f.pedidoCompra === po.name); po.recepciones = [...new Set(recLin.filter(l => l.purchase_order === po.name).map(l => l.parent))]; po.lineas = poLin.filter(l => l.parent === po.name); po.lineasRec = recLin.filter(l => l.purchase_order === po.name);
    po.facturas.forEach(f => { f.lineas = facProvLin.filter(l => l.parent === f.name); }); }));
  st.pyg = null; st.pygObra = {}; st.saldos = null; st.cuadro = null; D.balance = null;
  D.tecnicos = [...new Set(tareas.filter(t => t.type === 'Montaje' && t.tecnico).map(t => t.tecnico))].sort();
  D.cargado = true;
}

const CAMPOS_HOME = ['name', 'item', 'item_name', 'familia', 'zona', 'precio', 'descuento', 'imagen', 'render', 'video', 'ficha', 'descripcion', 'orden', 'publicado'];
const CAMPOS_SOL = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'gclid', 'fbclid', 'referrer', 'landing_page', 'name', 'tipo', 'producto', 'producto_nombre', 'cantidad', 'estado', 'nombre', 'telefono', 'email', 'direccion', 'poblacion', 'fecha_preferida', 'notas', 'cliente', 'oportunidad', 'oferta', 'pedido', 'owner', 'creation'];
function homeIncrustada() { try { const e = document.getElementById('tv-home-data'); return e ? JSON.parse(e.textContent) : null; } catch { return null; } }
async function homeDesdeServidor() {
  // La página /productos lleva los productos publicados incrustados (así los ve también quien no ha entrado).
  try { const t = await (await fetch(RUTA_CAT, { credentials: 'omit', headers: { Accept: 'text/html' } })).text(); const m = t.match(/<script type="application\/json" id="tv-home-data">([\s\S]*?)<\/script>/); return m ? JSON.parse(m[1]) : null; } catch { return null; }
}
async function cargarComprador() {
  const invitado = !USUARIO.id || USUARIO.id === 'Guest';
  const [home, sol] = await Promise.all([
    invitado ? (homeIncrustada() || homeDesdeServidor().then(x => x || [])) : lista('TV Producto Home', CAMPOS_HOME, [['publicado', '=', 1]], 'orden asc', 500).catch(() => homeIncrustada() || []),
    invitado ? [] : lista('TV Solicitud', CAMPOS_SOL, [['owner', '=', USUARIO.id]], 'creation desc', 200).catch(() => []),
  ]);
  Object.assign(D, { home, solicitudes: sol, actualizado: new Date(), cargado: true });
}
// La home de compradores es un espejo (TV Producto Home) de los productos marcados: así el comprador
// solo puede leer lo publicado y nunca costes ni productos internos.
function datosHome(p) { return { item: p.item_code, item_name: p.item_name, familia: p.item_group, zona: p.zona_catalogo || '', precio: p.precio || 0, descuento: p.descuento_catalogo || 0, imagen: p.image || '', render: p.url_render || '', video: p.url_video || '', ficha: p.url_ficha || '', descripcion: p.description || '', publicado: p.mostrar_en_home && p.is_sales_item ? 1 : 0 }; }
async function sincronizarHome() {
  let cambios = 0;
  for (const p of D.productos) {
    const h = D.home.find(x => x.item === p.item_code), d = datosHome(p);
    if (!h) { if (d.publicado) { await crear({ doctype: 'TV Producto Home', ...d, orden: D.home.length + 1 }); cambios++; } continue; }
    if (Object.keys(d).some(k => String(h[k] ?? '') !== String(d[k] ?? ''))) { await fijar('TV Producto Home', h.name, d); cambios++; }
  }
  if (cambios) D.home = await lista('TV Producto Home', CAMPOS_HOME, [], 'orden asc', 500);
  await publicarHome().catch(e => console.warn('Publicar home', e));
  return cambios;
}
const PAGINA_HOME = 'tecni-vallès-·-home';
// ---------------------------------------------------------------- versiones: producción fija en el ERP, pruebas desde GitHub
// Rutas públicas de la app (la antigua /tv redirige a /operativa; /home y /home-* son las páginas web públicas).
const RUTA_APP = '/operativa', RUTA_CAT = '/productos', esCatalogo = () => ['/productos'].includes(location.pathname.replace(/\/$/, ''));
const SRC_PRUEBAS = 'https://demojssharo.github.io/tecnivalles-apps/app/tv.js';
const SRC_ACTUAL = (document.currentScript && document.currentScript.src) || [...document.scripts].map(x => x.src).find(x => /\/tv(-v[^/]*)?\.js/.test(x)) || '';
const CANAL = (window.__tvCanal === 'pruebas' || /github\.io/.test(SRC_ACTUAL)) ? 'pruebas' : 'produccion';
const VERSION = (SRC_ACTUAL.match(/tv-(v[\w.-]+)\.js/) || [])[1] || (/github\.io/.test(SRC_ACTUAL) ? 'última de GitHub' : '—');
// El cargador de cada página: producción usa el archivo fijado; quien activa ?canal=pruebas usa la última de GitHub hasta que vuelve con ?canal=produccion.
// p = versión de producción, t = versión de pruebas (ambas guardadas en ERPNext; si no hay t, pruebas usa GitHub mientras el repositorio sea público).
const cargador = (url, tst = '') => `(function(){var p='${url}',t='${tst}',c='';try{c=localStorage.getItem('tv-canal')||''}catch(e){}var q=location.search;if(/[?&]canal=pruebas/.test(q)){c='pruebas';try{localStorage.setItem('tv-canal',c)}catch(e){}}if(/[?&]canal=produccion/.test(q)){c='';try{localStorage.removeItem('tv-canal')}catch(e){}}window.__tvCanal=c;var s=document.createElement('script');s.src=c==='pruebas'?(t||'${SRC_PRUEBAS}?v='+Date.now()):(p||t||'${SRC_PRUEBAS}?v='+Date.now());s.onerror=function(){document.body.insertAdjacentHTML('beforeend','<p style="padding:40px;font:16px sans-serif">No se pudo cargar la aplicación. Recarga la página.</p>')};document.body.appendChild(s);})();`;
const fijadaDe = js => ((js || '').match(/var p='([^']*)'/) || [])[1] || '';
const pruebasDe = js => ((js || '').match(/[,\s]t='([^']*)'/) || [])[1] || '';
async function publicarHome() {
  // Incrusta en la página web /productos los productos publicados (solo datos de escaparate) para visitantes sin cuenta.
  const datos = D.home.filter(h => h.publicado).map(h => Object.fromEntries(CAMPOS_HOME.map(k => [k, h[k]])));
  const json = JSON.stringify(datos).replace(/</g, '\\u003c').replace(/\{\{/g, '{ {').replace(/\{%/g, '{ %');
  const html = `<div style="padding:40px;font:16px sans-serif">Cargando…</div><script type="application/json" id="tv-home-data">${json}</script>`;
  const pg = await leer('Web Page', PAGINA_HOME).catch(() => null);
  if (pg && pg.main_section_html !== html) await fijar('Web Page', PAGINA_HOME, { main_section_html: html });
}

// ---------------------------------------------------------------- estado y navegación
const VISTAS = [
  ['hoy', 'Bandeja de hoy', ''],
  ['pedidos', 'Pedidos', ''],
  ['balance', 'Balance', ''],
  ['panel', 'Cuadro de mando', 'M3 13h8V3H3v10Zm0 8h8v-6H3v6Zm10 0h8V11h-8v10Zm0-18v6h8V3h-8Z'],
  ['empresa', 'Resumen de empresa', 'M4 19V9M10 19V5M16 19v-8M22 19H2'],
  ['clientes', 'Expedientes', ''],
  ['configurador', 'Configurador', ''],
  ['opciones', 'Opciones del configurador', ''],
  ['expediente', 'Expediente', '', true],
  ['dossier', 'Dossier de la oferta', '', true],
  ['facturacion', 'Cobros y facturas', ''],
  ['impagados', 'Impagados', ''],
  ['impuestos', 'IVA y modelos', ''],
  ['compras', 'Pedidos a proveedor', ''],
  ['facturasprov', 'Facturas de proveedor', ''],
  ['pagos', 'Pagos', ''],
  ['pyg', 'Cuenta de resultados', ''],
  ['caja', 'Caja', ''],
  ['proyectos', 'Proyectos', ''],
  ['rentabilidad', 'Rentabilidad', ''],
  ['banco', 'Banco', ''],
  ['captacion', 'Captación y CAC', ''],
  ['equipo', 'Equipo y coste/hora', ''],
  ['versiones', 'Versiones', ''],
  ['comprobaciones', 'Comprobaciones', ''],
  ['home', 'Home (compradores)', 'M3 11l9-7 9 7M5 9v11h5v-6h4v6h5V9'],
  ['catalogo', 'Catálogo', 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'],
  ['solicitudes', 'Solicitudes', 'M4 4h16v12H8l-4 4zM8 9h8M8 12h5'],
  ['visitas', 'Visitas técnicas', 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z'],
  ['leads', 'Leads y oportunidades', 'M3 4h18l-7 8v6l-4 2v-8z'],
  ['ofertas', 'Ofertas', 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h8M9 17h8'],
  ['gantt', 'Gantt de compañía', 'M3 5h10M3 5v14M7 10h11M10 15h8M3 19h18'],
  ['entregas', 'Entregas', 'M3 7h11v9H3zM14 10h4l3 3v3h-7zM7 19a2 2 0 1 0 0-.01M18 19a2 2 0 1 0 0-.01'],
  ['montajes', 'Tablero de montajes', ''],
  ['mismontajes', 'Mis montajes', ''],
  ['circuito', 'Circuito (pizarra)', ''],
  ['costes', 'Costes teóricos vs reales', ''],
  ['margenes', 'Margen por producto', ''],
  ['pruebas', 'Plan de pruebas y arranque', ''],
  ['catalogos', 'Montadores y parámetros', ''],
  ['montaje', 'Montaje', 'M14 7l3-3 3 3-3 3M4 20l9-9M12 4l8 8'],
  ['control', 'Previsto vs real', 'M4 19V9M10 19V5M16 19v-8M22 19H2'],
  ['usuarios', 'Usuarios', 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM22 19v-1a4 4 0 0 0-3-3.9M16 4.1a4 4 0 0 1 0 7.8'],
  ['calendario', 'Calendario de montadores', ''],
  ['reparaciones', 'Reparaciones y mantenimiento', ''],
  ['posventa', 'Tickets de posventa', 'M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z'],
  ['stock', 'Stock', ''],
  ['mensajes', 'Mensajes y avisos', 'M4 4h16v12H5.2L4 17.2zM8 9h8M8 12h5'],
  ['plantilla', 'Plantilla de obra', 'M4 6h16M4 12h10M4 18h6'],
  ['ayuda', 'Ayuda', 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01'],
];
// Menú por el recorrido del cliente: cada grupo agrupa varias vistas en pestañas.
const GRUPOS = [
  ['hoy', 'Hoy', 'M3 13h8V3H3v10Zm0 8h8v-6H3v6Zm10 0h8V11h-8v10Zm0-18v6h8V3h-8Z', ['hoy', 'empresa', 'panel']],
  ['clientes', 'Clientes y ventas', 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM22 19v-1a4 4 0 0 0-3-3.9M16 4.1a4 4 0 0 1 0 7.8', ['clientes', 'configurador', 'solicitudes', 'visitas', 'ofertas', 'leads', 'captacion', 'catalogo', 'home'], ['expediente']],
  ['pedidos', 'Pedidos', 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h8M9 17h8', ['pedidos']],
  ['obras', 'Obras y montajes', 'M3 5h10M3 5v14M7 10h11M10 15h8M3 19h18', ['montajes', 'calendario', 'mismontajes', 'reparaciones', 'proyectos', 'gantt', 'entregas', 'montaje', 'control', 'rentabilidad', 'costes', 'margenes']],
  ['compras', 'Compras', 'M3 4h2l2.4 11h11.2L21 7H6.2M9 20a1 1 0 1 0 0-.01M18 20a1 1 0 1 0 0-.01', ['compras', 'facturasprov', 'pagos', 'stock']],
  ['finanzas', 'Finanzas', 'M4 19V9M10 19V5M16 19v-8M22 19H2', ['facturacion', 'impagados', 'balance', 'pyg', 'caja', 'banco', 'impuestos']],
  ['posventa', 'Posventa', 'M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z', ['posventa']],
  ['ajustes', 'Ajustes', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.9-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z', ['equipo', 'catalogos', 'comprobaciones', 'circuito', 'pruebas', 'versiones', 'opciones', 'usuarios', 'mensajes', 'plantilla', 'ayuda']],
];
// Perfiles: salen de los roles de ERPNext del usuario. La app oculta lo que no toca; la seguridad real la ponen los permisos de ERPNext.
// Tipos de usuario: pantallas que ve, capacidades y roles de ERPNext que necesita. Son los de por defecto;
// dirección los cambia en Ajustes → Usuarios (se guardan en TV Ajustes.tipos_usuario) y asigna el tipo de cada persona (usuarios_tipo).
const ROLES_ERP = ['System Manager', 'Accounts Manager', 'Accounts User', 'Sales Manager', 'Sales User', 'Purchase Manager', 'Purchase User', 'Stock Manager', 'Stock User', 'Projects Manager', 'Projects User', 'Manufacturing Manager', 'Manufacturing User', 'HR User', 'Website Manager', 'TV Consulta'];
const CAPACIDADES = [['costes', 'Ver costes y márgenes'], ['finanzas', 'Finanzas: cobros, pagos, banco y contabilidad'], ['ajustes', 'Ajustes: usuarios, versiones y configuración']];
const PERFILES_BASE = {
  direccion: { nombre: 'Dirección', vistas: '*', capac: ['costes', 'finanzas', 'ajustes'], roles: ['Sales Manager', 'Accounts Manager', 'Projects Manager', 'Purchase Manager', 'Sales User', 'Accounts User', 'Projects User', 'Purchase User', 'Stock User', 'Manufacturing Manager', 'HR User', 'Website Manager'] },
  administrador: { nombre: 'Administrador', vistas: '*', capac: ['costes', 'finanzas'], roles: ['Accounts Manager', 'Accounts User', 'Sales User', 'Purchase User', 'Stock User', 'Projects Manager', 'Projects User'] },
  administracion: { nombre: 'Contabilidad', vistas: ['posventa', 'hoy', 'empresa', 'pedidos', 'balance', 'costes', 'margenes', 'montajes', 'catalogos', 'panel', 'facturacion', 'impagados', 'impuestos', 'compras', 'facturasprov', 'pagos', 'banco', 'pyg', 'caja', 'proyectos', 'equipo', 'comprobaciones', 'reparaciones', 'stock', 'ayuda'], capac: ['costes', 'finanzas'], roles: ['Accounts User', 'Purchase User'] },
  comercial: { nombre: 'Comercial', vistas: ['posventa', 'hoy', 'pedidos', 'montajes', 'calendario', 'panel', 'clientes', 'expediente', 'configurador', 'solicitudes', 'visitas', 'ofertas', 'leads', 'catalogo', 'home', 'captacion', 'reparaciones', 'ayuda'], capac: [], roles: ['Sales User', 'Projects User'], soloLoSuyo: true },
  proyectos: { nombre: 'Jefe de proyectos', vistas: ['posventa', 'hoy', 'empresa', 'pedidos', 'costes', 'margenes', 'montajes', 'calendario', 'mismontajes', 'catalogos', 'panel', 'clientes', 'expediente', 'proyectos', 'gantt', 'entregas', 'montaje', 'control', 'rentabilidad', 'compras', 'facturasprov', 'pagos', 'reparaciones', 'stock', 'ayuda'], capac: ['costes'], roles: ['Projects Manager', 'Projects User', 'Purchase User', 'Stock User'] },
  tecnico: { nombre: 'Operario', vistas: ['posventa', 'mismontajes', 'montajes', 'calendario', 'montaje', 'gantt', 'entregas', 'reparaciones', 'stock', 'ayuda'], capac: [], roles: ['Projects User'] },
  consulta: { nombre: 'Consejo / asesor (solo lectura)', vistas: ['empresa', 'pedidos', 'balance', 'costes', 'margenes', 'panel', 'clientes', 'expediente', 'proyectos', 'gantt', 'control', 'rentabilidad', 'facturacion', 'impagados', 'impuestos', 'pyg', 'caja', 'ayuda'], capac: ['costes', 'finanzas'], roles: ['TV Consulta'] },
};
// Plan contable de 9 dígitos (PGC) aprobado el 18-dic-2026: número antiguo de ERPNext → [cuenta nueva, nombre]. Sirve para renumerar
// las cuentas, para que la app funcione antes y después del cambio, y para el fichero de la gestoría.
const MAPA_PGC = {
  '1110': ['570000000', 'Caja, euros'], '1210': ['572000001', 'Bancos c/c'], '1310': ['430000000', 'Clientes'], '2130': ['438000000', 'Anticipos de clientes'],
  '1420': ['300000000', 'Mercaderías'], '2110': ['400000000', 'Proveedores'], '2210': ['400900000', 'Proveedores, albaranes pendientes de factura'], '2115': ['400900001', 'Proveedores, facturas pendientes de recibir'],
  'VAT': ['477000022', 'IVA repercutido 21%'], '4110': ['700000000', 'Ventas de mercaderías'], '4120': ['705000000', 'Prestaciones de servicios'], '5111': ['600000000', 'Compras de mercaderías (coste de lo vendido)'],
  '5119': ['610000000', 'Variación de existencias de mercaderías'], '5120': ['607000000', 'Trabajos realizados por otras empresas'], '1410': ['300000001', 'Mercaderías (sin uso)'], '1610': ['460000000', 'Anticipos de remuneraciones'],
  '1651': ['548000000', 'Imposiciones a corto plazo'], '1660': ['480000000', 'Gastos anticipados'], '1670': ['540000000', 'Inversiones financieras a corto plazo'], '1710': ['219000000', 'Otro inmovilizado material'],
  '1720': ['217000000', 'Equipos para procesos de información'], '1730': ['216000000', 'Mobiliario'], '1740': ['216000001', 'Mobiliario y equipos de oficina'], '1750': ['213000000', 'Maquinaria'],
  '1760': ['211000000', 'Construcciones'], '1770': ['206000000', 'Aplicaciones informáticas'], '1780': ['281000000', 'Amortización acumulada del inmovilizado material'], '1790': ['231000000', 'Construcciones en curso'],
  '1910': ['555000000', 'Partidas pendientes de aplicación'], '2120': ['465000000', 'Remuneraciones pendientes de pago'], '2150': ['410000000', 'Acreedores por prestaciones de servicios'], '2160': ['438000001', 'Anticipos de clientes (sin uso)'],
  '2211': ['523000000', 'Proveedores de inmovilizado a corto plazo'], '2310': ['475100000', 'H.P. acreedora por retenciones practicadas'], '2350': ['529000000', 'Provisiones a corto plazo'], '2410': ['520000000', 'Deudas a corto plazo con entidades de crédito'],
  '2420': ['520000001', 'Deudas a corto plazo con entidades de crédito (2)'], '2430': ['520100000', 'Deudas a corto plazo por crédito dispuesto'], '2510': ['142000000', 'Provisión para otras responsabilidades'], '2520': ['140000000', 'Provisión para retribuciones a largo plazo al personal'],
  '3100': ['100000000', 'Capital social'], '3200': ['557000000', 'Dividendo activo a cuenta'], '3300': ['120000000', 'Remanente'], '3400': ['129000000', 'Resultado del ejercicio'],
  '3500': ['133000000', 'Ajustes por valoración'], '4210': ['769000000', 'Otros ingresos financieros'], '4220': ['769000001', 'Otros ingresos financieros (depósitos)'], '5112': ['600000001', 'Compras (gastos activados)'],
  '5118': ['601000000', 'Compras (gastos en la valoración)'], '5201': ['629000004', 'Otros servicios: administración'], '5202': ['623000001', 'Servicios de profesionales: comisiones'], '5203': ['681000000', 'Amortización del inmovilizado material'],
  '5204': ['627000001', 'Relaciones públicas'], '5205': ['624000000', 'Transportes'], '5206': ['623000000', 'Servicios de profesionales independientes'], '5207': ['627000000', 'Publicidad, propaganda y relaciones públicas'],
  '5208': ['622000000', 'Reparaciones y conservación'], '5209': ['621000000', 'Arrendamientos y cánones'], '5210': ['629000002', 'Otros servicios: correos'], '5211': ['629000003', 'Otros servicios: material de oficina'],
  '5212': ['669000000', 'Otros gastos financieros (redondeos)'], '5213': ['640000000', 'Sueldos y salarios'], '5214': ['627000002', 'Publicidad: gastos comerciales'], '5215': ['628000001', 'Suministros: teléfono e internet'],
  '5216': ['629000000', 'Otros servicios: viajes'], '5217': ['628000000', 'Suministros'], '5218': ['659000000', 'Otras pérdidas en gestión corriente'], '5219': ['668000000', 'Diferencias negativas de cambio'],
  '5220': ['662000000', 'Intereses de deudas'], '5221': ['626000000', 'Servicios bancarios y similares'], '5222': ['671000000', 'Pérdidas procedentes del inmovilizado material'], '5223': ['629000009', 'Otros servicios: varios'],
  '5224': ['693000000', 'Pérdidas por deterioro de existencias'], '5225': ['631000000', 'Otros tributos'], 'Reembolsos': ['629000008', 'Otros servicios: gastos de empleados']
};
const numCuenta = n => String(n || '').split(' - ')[0].trim(), pgcDe = n => { const k = numCuenta(n); return /^\d{9}$/.test(k) ? k : (MAPA_PGC[k] || MAPA_PGC[k.split(' ')[0]] || [''])[0]; };
// Las cuentas que la app usa por nombre se buscan al entrar: si ya están renumeradas, se toma la nueva.
async function resolverCuentas() {
  const cs = await lista('Account', ['name', 'account_number'], [['company', '=', CFG.empresa], ['is_group', '=', 0]], null, 3000), nombres = new Set(cs.map(c => c.name));
  const busca = n => { if (!n || nombres.has(n)) return n; const nueva = pgcDe(n); return (cs.find(c => c.account_number === nueva || numCuenta(c.name) === nueva) || {}).name || n; };
  ['cuentaSueldos', 'cuentaClientes', 'cuentaAnticipos', 'cuentaBancoContable', 'cuentaCoste'].forEach(k => { CFG[k] = busca(CFG[k]); });
  Object.keys(CFG.cuentasCobro).forEach(k => { CFG.cuentasCobro[k] = busca(CFG.cuentasCobro[k]); });
}
let PERFILES = JSON.parse(JSON.stringify(PERFILES_BASE)), TIPOS_ASIGNADOS = {};
const jsonDe = t => { try { return JSON.parse(t || '{}') || {}; } catch { return {}; } };
// Aplica los tipos guardados en TV Ajustes sobre los de por defecto (pueden cambiarse y añadirse; dirección siempre lo ve todo).
function aplicarTipos(aj) {
  const g = jsonDe(aj?.tipos_usuario); PERFILES = JSON.parse(JSON.stringify(PERFILES_BASE));
  Object.entries(g).forEach(([id, t]) => { if (id === 'direccion' || !t || !t.nombre) return; PERFILES[id] = { ...(PERFILES[id] || { vistas: [], capac: [], roles: [] }), ...t }; });
  TIPOS_ASIGNADOS = jsonDe(aj?.usuarios_tipo);
}
// El montador del usuario; dirección, al «ver como Operario», elige a qué montador suplanta (solo vista, sus datos reales).
let SIM_MONTADOR = null; try { SIM_MONTADOR = sessionStorage.getItem('tv-vercomo-montador'); } catch {}
const yoMontador = () => (D.montadores || []).find(a => a.usuario === USUARIO.id) || (USUARIO.simulado && SIM_MONTADOR ? (D.montadores || []).find(a => a.nombre === SIM_MONTADOR) : null);
const soloLoSuyo = () => (USUARIO.perfiles || []).length && USUARIO.perfiles.every(p => PERFILES[p]?.soloLoSuyo);
// Comercial que lleva un expediente: el de la visita; si no, quien hizo la visita, la oferta o el pedido.
const comercialExp = e => e.v?.comercial || e.v?.owner || e.q?.owner || e.so?.owner || '';
function perfilesDe(roles) {
  const R = r => roles.includes(r), p = [];
  if (R('System Manager') || R('Accounts Manager') || R('Administrator')) p.push('direccion');
  if (R('Accounts User')) p.push('administracion');
  if (R('Sales User') || R('Sales Manager')) p.push('comercial');
  if (R('Projects Manager')) p.push('proyectos');
  if (R('TV Consulta')) p.push('consulta');
  if (R('Projects User') || R('Manufacturing User') || R('Stock User')) p.push('tecnico');
  return p.length ? p : ['tecnico'];
}
const puedeVer = v => (USUARIO.perfiles || ['direccion']).some(p => PERFILES[p].vistas === '*' || PERFILES[p].vistas.includes(v === 'dossier' ? 'expediente' : v));
const puede = c => (USUARIO.perfiles || ['direccion']).some(p => PERFILES[p].capac.includes(c));
// Comerciales y técnicos entran al tablero de montajes; dirección y administración, al panel.
const vistaInicial = () => ((USUARIO.perfiles || []).some(p => ['direccion', 'administrador', 'administracion'].includes(p)) ? ['hoy', 'panel'] : (USUARIO.perfiles || []).every(p => p === 'tecnico') ? ['mismontajes', 'montajes'] : ['hoy', 'montajes', 'panel', 'montaje', 'gantt']).find(puedeVer) || VISTAS.map(v => v[0]).find(puedeVer);
const grupoDe = v => (GRUPOS.find(g => g[3].includes(v) || (g[4] || []).includes(v)) || GRUPOS[0]);
const USUARIO = { id: '', nombre: '', empleado: false };
const st = { filtroSol: 'abiertas', sol: null, filtroCat: 'todos', vista: 'panel', periodo: 'ytd', familia: 'todas', buscar: '', oferta: null, tipo: 'Todo', mes: null, tecnico: '' };
try { st.periodo = localStorage.getItem('tv-periodo') || 'ytd'; } catch {}
function ir(v, extra) { cerrarCajon(); if (!VISTAS.some(x => x[0] === v)) v = 'panel'; Object.assign(st, extra || {}); if (location.hash !== '#' + v) history.replaceState(null, '', '#' + v); st.vista = v; pintar(); $('#tv-main').scrollTop = 0; document.body.classList.remove('tv-menu-open'); }

// ---------------------------------------------------------------- estilos
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..800&display=swap');
html.tv-on, html.tv-on body{overflow:hidden!important}
#tv{--ink:#111;--mut:#666;--rule:#e2e2e2;--soft:#f4f4f2;--red:#e4002b;--ok:#0a7d3e;position:fixed;inset:0;z-index:2147483000;display:grid;grid-template-columns:232px 1fr;background:#fff;color:var(--ink);font:15px/1.45 Archivo,system-ui,sans-serif}
#tv *{box-sizing:border-box}
#tv a{color:inherit}
#tv button,#tv input,#tv select,#tv textarea{font:inherit;color:inherit}
#tv aside{border-right:1px solid var(--ink);display:flex;flex-direction:column;padding:22px 0 14px;overflow:auto;background:#fff}
#tv .marca{padding:0 22px 18px;border-bottom:4px solid var(--ink);margin-bottom:10px}
#tv .marca b{display:block;font-size:22px;font-weight:800;font-stretch:112%;letter-spacing:-.01em;line-height:1}
#tv .marca small{color:var(--mut);font-size:12px}
#tv nav a{display:flex;gap:12px;align-items:center;padding:10px 22px;text-decoration:none;font-weight:500;border-left:4px solid transparent}
#tv nav a:hover{background:var(--soft)}
#tv nav a.on{border-left-color:var(--red);font-weight:700;background:var(--soft)}
#tv nav svg,#tv-bot-btn svg{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8}
#tv aside .pie{margin-top:auto;padding:14px 22px 0;border-top:1px solid var(--rule);font-size:12px;color:var(--mut);display:grid;gap:8px}
#tv aside .pie a{font-weight:600;color:var(--ink)}
#tv-main{overflow:auto;padding:30px 40px 120px;position:relative}
#tv h1{font-size:34px;font-weight:800;font-stretch:108%;letter-spacing:-.02em;margin:0 0 4px;line-height:1.05}
#tv h2{font-size:19px;font-weight:700;margin:28px 0 10px}
#tv h3{font-size:16px;margin:0 0 6px}
#tv .lead{color:var(--mut);margin:0 0 18px;max-width:70ch}
#tv .bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 16px}
#tv .btn,#tv button{border:1.5px solid var(--ink);background:#fff;border-radius:999px;padding:7px 15px;cursor:pointer;text-decoration:none;font-weight:600;font-size:14px;display:inline-flex;align-items:center;gap:6px;line-height:1.2}
#tv .btn:hover,#tv button:hover{background:var(--soft)}
#tv .btn.pri,#tv button.pri{background:var(--red);border-color:var(--red);color:#fff}
#tv .btn.neg,#tv button.neg{background:var(--ink);color:#fff}
#tv button.on{background:var(--ink);color:#fff}
#tv button:disabled{opacity:.4;cursor:default}
#tv button.lnk{border:0;padding:0;background:none;text-decoration:underline;font-weight:500}
#tv .kpis{display:grid;grid-template-columns:repeat(4,1fr);border-top:4px solid var(--ink)}
#tv .mtj-cols{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-top:8px}
#tv .mtj-col{background:#f6f6f4;border-radius:10px;padding:10px;min-height:120px}
#tv .mtj-col h3{margin:0 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.04em;display:flex;justify-content:space-between}
#tv .mtj{display:block;width:100%;text-align:left;background:#fff;border:1px solid var(--rule);border-radius:8px;padding:9px 10px;margin:0 0 8px;cursor:pointer;font:inherit;max-width:280px}
#tv .mtj-col .mtj{max-width:none}
#tv .mtj b{display:block;font-size:13px}#tv .mtj small{display:block;color:var(--mut);font-size:12px}#tv .mtj span{display:block;font-size:12.5px;margin-top:3px}
#tv .mtj em{display:block;font-style:normal;color:var(--red);font-size:12px;border-top:1px solid #f1c7c7;margin-top:6px;padding-top:5px}
@media (max-width:900px){#tv .mtj-cols{grid-template-columns:1fr 1fr}}
#tv .kpi{padding:16px 18px 18px 0;border-right:1px solid var(--rule)}
#tv .kpi+.kpi{padding-left:18px}
#tv .kpi:last-child{border-right:0}
#tv .kpi small{display:block;color:var(--mut);font-size:13px}
#tv .kpi b{display:block;font-size:30px;font-weight:800;font-stretch:108%;letter-spacing:-.02em;margin:4px 0}
#tv .d{font-size:13px;font-weight:600}
#tv .d.up{color:var(--ok)} #tv .d.down{color:var(--red)} #tv .d.na{color:var(--mut);font-weight:400}
#tv .cols{display:grid;grid-template-columns:1fr 1fr;gap:28px}
#tv table{border-collapse:collapse;width:100%}
#tv th{text-align:left;font-size:12px;color:var(--mut);font-weight:600;border-bottom:1.5px solid var(--ink);padding:6px 8px 6px 0}
#tv td{border-bottom:1px solid var(--rule);padding:9px 8px 9px 0;vertical-align:top}
#tv .sk-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:16px 0}
#tv .sk-b,#tv .sk-l{border-radius:6px;background:linear-gradient(90deg,var(--soft) 25%,#ece7df 50%,var(--soft) 75%);background-size:200% 100%;animation:sk 1.2s ease-in-out infinite}
#tv .sk-b{height:84px}#tv .sk-l{height:34px;margin:8px 0}
@keyframes sk{from{background-position:200% 0}to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){#tv .sk-b,#tv .sk-l{animation:none}}
#tv .kpi b{font-variant-numeric:tabular-nums}
#tv td.n,#tv th.n{text-align:right;font-variant-numeric:tabular-nums}
#tv .tag{display:inline-block;font-size:12px;border:1px solid var(--ink);border-radius:4px;padding:0 6px;white-space:nowrap}
#tv .tag.red{border-color:var(--red);color:var(--red)} #tv .tag.ok{border-color:var(--ok);color:var(--ok)} #tv .tag.mut{border-color:var(--rule);color:var(--mut)} #tv .tag.amb{border-color:#b26a00;color:#b26a00}
#tv .topb{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin:0 0 18px}
#tv .bq{position:relative;flex:1 1 320px;max-width:560px}#tv .bq input{width:100%;box-sizing:border-box;padding:10px 54px 10px 14px;border:1px solid var(--rule);border-radius:10px;font:inherit;background:#fff}
#tv .bq input:focus{border-color:var(--ink);outline:none;box-shadow:0 0 0 3px rgba(0,0,0,.06)}#tv .bq .kbd{position:absolute;right:10px;top:9px;font-size:11px;color:var(--mut);border:1px solid var(--rule);border-radius:5px;padding:2px 6px;pointer-events:none}
#tv .bq-res{position:absolute;left:0;right:0;top:46px;z-index:20;background:#fff;border:1px solid var(--rule);border-radius:12px;box-shadow:0 14px 36px rgba(0,0,0,.14);padding:6px;max-height:60vh;overflow:auto}
#tv .bq-g{font-size:11px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.04em;padding:8px 10px 4px}
#tv .bq-i{display:flex;justify-content:space-between;gap:12px;width:100%;text-align:left;border:0;background:none;padding:9px 10px;border-radius:8px;font:inherit;font-size:14px;cursor:pointer}#tv .bq-i:hover,#tv .bq-i:focus{background:var(--soft)}#tv .bq-i small{color:var(--mut);white-space:nowrap}
#tv .fresco{margin-left:auto;font-size:13px;color:var(--mut);display:flex;align-items:center;gap:6px}#tv .fresco i{width:8px;height:8px;border-radius:50%;background:var(--ok);display:inline-block}
#tv .vh{position:absolute;left:-9999px}
@media (max-width:700px){#tv .tabs{flex-wrap:nowrap!important;overflow-x:auto;white-space:nowrap;-webkit-overflow-scrolling:touch}#tv .tabs button{flex:none}}
#tv .aviso-pruebas{background:#fff3cd;border:1px solid #e0b400;color:#5c4500;border-radius:10px;padding:8px 14px;margin:0 0 12px;font-size:14px}
#tv button.kpi{text-align:left;font:inherit;cursor:pointer;background:#fff}#tv button.kpi.sel{outline:2px solid var(--ink)}
#tv .tabla{background:#fff;border:1px solid var(--rule);border-radius:12px;overflow-x:auto}#tv .tabla table{margin:0}#tv .tabla tr.tot td{font-weight:700;border-top:2px solid var(--ink)}
#tv .chip{border:1px solid var(--rule);background:#fff;border-radius:16px;padding:6px 12px;font:inherit;font-size:13px}#tv .chip.on{background:var(--ink);color:#fff;border-color:var(--ink)}
#tv .ped-lay{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}#tv tr.clic{cursor:pointer}#tv tr.clic:hover td{background:#fafaf8}#tv tr.sel td{background:#fff5f6}#tv tr.sel td:first-child{box-shadow:inset 3px 0 0 var(--red)}
#tv .pbar{height:6px;background:#eee;border-radius:3px;margin-top:4px}#tv .pbar i{display:block;height:6px;background:var(--ok);border-radius:3px}
#tv .ped-panel{flex:1 1 360px;max-width:440px;box-sizing:border-box;background:#fff;border:1px solid var(--rule);border-radius:12px;padding:18px;display:grid;gap:12px;position:sticky;top:0}
#tv .mini3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;text-align:center}#tv .mini3>div{background:var(--soft);border-radius:8px;padding:8px;display:grid}#tv .mini3 small{font-size:11px;color:var(--mut)}#tv .mini3 .mal{background:#fdecee}#tv .mini3 .mal b{color:var(--red)}
#tv .hist-t{font-size:12px;font-weight:700;color:var(--mut);letter-spacing:.04em;text-transform:uppercase}#tv ol.hist{list-style:none;margin:0;padding:0 0 0 14px;border-left:2px solid var(--rule);display:grid;gap:8px;font-size:13px}#tv ol.hist li.rojo{color:var(--red)}
#tv table.cal{font-size:12px} #tv table.cal th,#tv table.cal td{text-align:center;padding:3px;min-width:64px;vertical-align:top} #tv table.cal td:first-child,#tv table.cal th:first-child{text-align:left;min-width:110px}
#tv table.cal .nolab{background:var(--soft)} #tv table.cal .hoy{box-shadow:inset 0 0 0 2px var(--ink)} #tv table.cal td.doble{background:#fde8ec}
#tv .ocu{display:block;width:100%;margin:1px 0;padding:2px 4px;font-size:11px;border:0;border-radius:3px;background:#e8eefc;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:90px}
#tv .mm{display:grid;gap:10px;max-width:560px} #tv .mmc{border:1px solid var(--rule);border-left:5px solid var(--rule);border-radius:8px;padding:12px;display:grid;gap:4px}
#tv .mmc.toca{border-left-color:var(--red)} #tv .mmc.en{border-left-color:#b26a00} #tv .mmc.ok{border-left-color:var(--ok);opacity:.75} #tv .mmc small{color:var(--mut)} #tv .mmc em{font-size:13px}
#tv .mmc button{font-size:16px;padding:10px 16px;margin-top:6px}
#tv .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:18px}
#tv .card{border-top:3px solid var(--ink);background:var(--soft);padding:12px;display:flex;flex-direction:column;gap:6px;cursor:pointer}
#tv .card:hover{outline:2px solid var(--ink)}
#tv .card .img{aspect-ratio:4/3;background:#fff;display:grid;place-items:center;overflow:hidden}
#tv .card .img img{width:100%;height:100%;object-fit:cover}
#tv .card .img svg{width:70%;height:70%}
#tv .card .meta{font-size:12px;color:var(--mut);display:flex;gap:8px;flex-wrap:wrap}
#tv .card .pr b{font-size:20px;font-weight:800}
#tv .card .pr s{color:var(--mut);margin-left:6px;font-size:13px}
#tv .split{display:grid;grid-template-columns:320px 1fr;gap:26px;align-items:start}
#tv .list{border-top:3px solid var(--ink)}
#tv .row{display:flex;justify-content:space-between;gap:10px;width:100%;border:0;border-bottom:1px solid var(--rule);border-radius:0;padding:11px 8px;text-align:left;background:#fff;font-weight:400}
#tv .row:hover{background:var(--soft)} #tv .row.sel{background:var(--soft);box-shadow:inset 4px 0 var(--red)}
#tv .row small{color:var(--mut)}
#tv .box{border:1px solid var(--rule);padding:16px 18px;border-radius:4px}
#tv .pasos{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin:14px 0}
#tv .pasos.seis{grid-template-columns:repeat(6,1fr)}
#tv .kpis.cinco{grid-template-columns:repeat(5,1fr)}
#tv .cfg{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:28px;align-items:start}
#tv .cfg-res{position:sticky;top:0;border:1px solid var(--rule);border-radius:12px;padding:18px;background:#fff;box-shadow:0 6px 24px rgba(0,0,0,.06)}
#tv .cfg-res img{width:100%;height:170px;object-fit:contain;background:var(--soft);border-radius:8px}
#tv .cfg-res table td{padding:5px 0;font-size:14px;vertical-align:top}
#tv .cfg-tot{font-size:30px;font-weight:800;margin:6px 0 2px}
#tv .mods{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px}
#tv button.mod{display:block;text-align:left;background:#fff;color:var(--ink);border:1px solid var(--rule);border-radius:10px;padding:8px;font-weight:500}
#tv button.mod img{width:100%;height:110px;object-fit:contain;background:var(--soft);border-radius:6px;margin-bottom:6px}
#tv button.mod.on{border:2px solid var(--red);padding:7px}
#tv button.mod small{display:block;color:var(--mut)}
#tv .opcs{display:flex;flex-wrap:wrap;gap:8px}
#tv button.opc{background:#fff;color:var(--ink);border:1px solid var(--rule);border-radius:999px;padding:7px 14px;font-weight:500;font-size:14px}
#tv button.opc.on{border:2px solid var(--ink);padding:6px 13px;background:var(--soft);font-weight:700}
#tv button.opc small{color:var(--mut);font-weight:500;margin-left:4px}
#tv .sw{width:16px;height:16px;border-radius:50%;display:inline-block;border:1px solid rgba(0,0,0,.2);vertical-align:-3px;margin-right:7px}
#tv .bala{position:relative;background:transparent;border-radius:4px;overflow:visible;margin:2px 0}#tv .bala-p{position:absolute;left:0;top:0;bottom:0;background:#d5dbe3;border-radius:4px}#tv .bala-r{position:absolute;left:0;top:22%;bottom:22%;border-radius:3px}#tv .bala-m{position:absolute;top:-3px;bottom:-3px;width:2px;background:var(--ink)}
#tv .ctl-lista{display:grid;gap:2px;margin-top:10px}#tv .ctl-fila{display:grid;grid-template-columns:minmax(150px,1.3fr) 3fr minmax(110px,auto) auto;gap:12px;align-items:center;padding:8px 4px;border-bottom:1px solid var(--rule)}#tv .ctl-nom{display:flex;flex-direction:column}#tv .ctl-nom small,#tv .ctl-bar small{color:var(--mut)}#tv .ctl-val{text-align:right;white-space:nowrap}
#tv .ctl-per{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px;margin-top:10px}#tv .ctl-pcard{display:flex;flex-direction:column;gap:6px}#tv .ctl-kp{display:flex;gap:18px}#tv .ctl-kp span{display:flex;flex-direction:column}#tv .ctl-kp b{font-size:20px}#tv .ctl-kp small{color:var(--mut);font-size:11px}
#tv .ctl-stack{display:flex;height:12px;border-radius:4px;overflow:hidden}#tv .ctl-ley{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:11px;color:var(--mut)}#tv .ctl-ley i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:4px}
#tv .ctl-dias{display:flex;align-items:flex-end;gap:3px;height:40px}#tv .ctl-dias span{flex:1;border-radius:2px 2px 0 0}#tv .ctl-prev{background:var(--soft,#f6f7f9);border-radius:8px;padding:10px 12px;margin:10px 0;display:flex;flex-direction:column;gap:4px}#tv .ctl-prev:empty{display:none}
#tv .chips{display:flex;flex-wrap:wrap;gap:6px}#tv .chips.grandes .chip{min-width:56px;min-height:44px;font-size:16px}
@media (max-width:700px){#tv .ctl-fila{grid-template-columns:1fr auto;}#tv .ctl-bar{grid-column:1/-1;order:3}#tv .ctl-fila>div:last-child{order:4;grid-column:1/-1}#tv .ctl-fila>div:last-child button{width:100%}}
#tv .cal table{table-layout:fixed;min-width:760px}#tv .cal th{font-size:12px}#tv .cal-m{width:110px;text-align:left}#tv .cal-c{vertical-align:top;padding:4px;height:64px}#tv .cal-f{background:repeating-linear-gradient(45deg,#f3f4f6,#f3f4f6 6px,#fafafa 6px,#fafafa 12px)}#tv .cal-hoy{background:#fff8e6}#tv .cal-x{outline:2px solid var(--red);outline-offset:-2px}
#tv .cal-b{display:block;width:100%;text-align:left;color:#fff;border:0;border-radius:6px;padding:4px 6px;margin:0 0 3px;font-size:12px;font-weight:600;line-height:1.2;cursor:pointer}#tv .cal-b small{display:block;font-weight:400;opacity:.9}#tv .cal-r{background:#495057}#tv .cal-v{background:#fff;color:var(--ink);border:1px dashed var(--ink)}#tv .cal-h{display:block;font-size:11px;color:var(--mut)}#tv .cal-libre{font-size:11px;color:#2e7d32}
#tv .galeria{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0}#tv .galeria img{width:84px;height:63px;object-fit:cover;border-radius:6px;border:1px solid var(--rule)}
#tv button.opc:has(.opc-img){width:150px;text-align:left;vertical-align:top}#tv .opc-img{display:block;width:100%;height:64px;object-fit:cover;border-radius:6px;margin:0 0 6px}
#tv .dossier{max-width:820px;background:#fff;color:#111;padding:28px 32px;border:1px solid var(--rule);border-radius:10px}#tv .dossier h2{margin:22px 0 8px;font-size:17px;border-bottom:1px solid #ddd;padding-bottom:4px}
#tv .dos-cab{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:10px}#tv .dos-hero{width:100%;max-height:320px;object-fit:contain;background:#f6f6f6;border-radius:8px}
#tv .dos-ops{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}#tv .dos-op{border:1px solid #ddd;border-radius:8px;padding:8px;display:flex;flex-direction:column;gap:2px;break-inside:avoid}#tv .dos-op img{width:100%;height:96px;object-fit:cover;border-radius:6px}#tv .dos-op small{color:#666}
#tv .dos-sw{display:block;height:40px;border-radius:6px;border:1px solid rgba(0,0,0,.15)}#tv .dos-fotos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}#tv .dos-fotos img{width:100%;height:150px;object-fit:cover;border-radius:6px;break-inside:avoid}
#tv .dos-plano{margin:0 0 12px;break-inside:avoid}#tv .dos-plano img{width:100%;border:1px solid #ddd}#tv .dos-plano figcaption{font-size:12px;color:#666}#tv .dos-firma{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:40px}#tv .dos-firma div{border-top:1px solid #111;padding-top:6px;font-size:13px}
@media print{body *{visibility:hidden}#tv .dossier,#tv .dossier *{visibility:visible}#tv .dossier{position:absolute;left:0;top:0;width:100%;max-width:none;border:0;padding:0}#tv .noimp{display:none}@page{margin:14mm}}
#tv .cfg-g{border-top:1px solid var(--rule);padding:14px 0}
#tv .cfg-g h3{margin:0 0 10px;font-size:15px;display:flex;justify-content:space-between}
#tv .medida{display:grid;grid-template-columns:200px 1fr 70px;gap:12px;align-items:center;margin:6px 0}
#tv .medida input[type=range]{width:100%;accent-color:var(--red)}
#tv button.lnk{text-align:left}
#tv .guia-i{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;margin-left:6px;border-radius:50%;background:var(--ink);color:#fff;font:700 11px/1 Georgia,serif;font-style:italic;cursor:pointer;vertical-align:1px;border:0;padding:0}
#tv .guia-i:hover,#tv .guia-i:focus-visible{background:var(--red);outline:none}
#tv .guia-sola{display:flex;justify-content:flex-end;align-items:center;gap:6px;font-size:13px;margin:-6px 0 6px}
#tv .guia-para{font-size:15px;margin:0 0 14px}
#tv .guia-pasos{list-style:none;margin:0;padding:0;position:relative}
#tv .guia-pasos li{display:grid;grid-template-columns:30px 34px 1fr;gap:10px;align-items:start;padding:0 0 16px;position:relative}
#tv .guia-pasos li:not(:last-child)::after{content:'';position:absolute;left:14px;top:30px;bottom:0;border-left:2px dashed var(--rule)}
#tv .guia-n{width:30px;height:30px;border-radius:50%;background:var(--red);color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center}
#tv .guia-ic{font-size:24px;line-height:30px;text-align:center}
#tv .guia-pasos b{display:block;margin-top:4px}#tv .guia-pasos p{margin:2px 0 0;font-size:14px;color:#444}
#tv .guia-ojo{background:var(--soft);border-left:3px solid var(--red);padding:10px 12px;font-size:13px;margin:4px 0 0}
#tv .guia-video{position:relative;padding-top:56.25%;margin:14px 0 0;background:#000}#tv .guia-video iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
#tv .vgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px;margin:0 0 10px}
#tv .vcard{border:1px solid var(--rule);background:#fff;display:flex;flex-direction:column}
#tv .vthumb{position:relative;display:block;width:100%;aspect-ratio:16/9;padding:0;border:0;border-radius:0;background:var(--soft);cursor:pointer;overflow:hidden}
#tv .vthumb img{width:100%;height:100%;object-fit:cover;display:block}
#tv .vplay{position:absolute;inset:0;margin:auto;width:56px;height:56px;border-radius:50%;background:rgba(200,30,30,.92);color:#fff;font-size:22px;display:flex;align-items:center;justify-content:center}
#tv .vpend{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;font-size:34px;gap:6px}#tv .vpend small{font-size:13px;color:#555}
#tv .vtxt{padding:12px 14px}#tv .vtxt h3{margin:0 0 6px;font-size:16px}#tv .vtxt p{margin:0 0 8px;font-size:13px;color:#444}
#tv .tabs{display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--rule);margin:0 0 18px}
#tv .tabs button{border:0;border-bottom:3px solid transparent;border-radius:0;background:none;color:var(--ink);padding:8px 12px;font-weight:500}
#tv .tabs button.on{border-bottom-color:var(--red);font-weight:700;background:none;color:var(--ink)}
#tv .bdg{background:var(--red);color:#fff;border-radius:999px;font-size:11px;padding:1px 6px;margin-left:4px}
#tv .kan{display:grid;grid-template-columns:repeat(6,minmax(190px,1fr));gap:10px;overflow-x:auto;padding-bottom:8px}
#tv .kcol{background:var(--soft);border-radius:8px;padding:8px;min-height:120px}
#tv .kcol h3{font-size:13px;margin:2px 4px 8px;display:flex;justify-content:space-between}
#tv button.kcard{display:block;width:100%;text-align:left;background:#fff;color:var(--ink);border:1px solid var(--rule);border-radius:6px;padding:8px 10px;margin:0 0 6px;font-weight:400}
#tv button.kcard:hover{border-color:var(--ink)}
#tv button.kcard.alerta{border-left:4px solid var(--red)}
#tv .kcard small{display:block;color:var(--mut);margin-top:2px}
#tv .sig{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:var(--soft);border-radius:8px;padding:12px 14px;margin:6px 0 16px}
#tv details.sec{border-top:1px solid var(--rule);padding:10px 0}
#tv details.sec>summary{cursor:pointer;font-weight:700;font-size:16px}
#tv .paso{border-top:4px solid var(--rule);padding-top:6px;font-size:12px;color:var(--mut)}
#tv .paso.ok{border-color:var(--ink);color:var(--ink)} #tv .paso.act{border-color:var(--red);color:var(--ink);font-weight:700}
#tv .kanban{display:grid;grid-template-columns:repeat(6,minmax(170px,1fr));gap:10px;overflow:auto}
#tv .col{background:var(--soft);padding:8px;min-height:120px}
#tv .col h4{margin:0 0 8px;font-size:13px;display:flex;justify-content:space-between}
#tv .kc{background:#fff;border-left:3px solid var(--ink);padding:8px;margin-bottom:8px;font-size:13px}
#tv .kc b{display:block}
#tv .gantt{min-width:760px}
#tv .grow{display:grid;grid-template-columns:230px 1fr;border-bottom:1px solid var(--rule);min-height:52px;align-items:center}
#tv .glab{font-size:14px;padding:6px 10px 6px 0}
#tv .glab small{display:block;color:var(--mut);font-size:12px}
#tv .gtr{position:relative;height:52px}
#tv .gtick{position:absolute;top:0;font-size:11px;color:var(--mut);border-left:1px solid var(--rule);height:100%;padding-left:3px}
#tv .gbar{position:absolute;top:15px;height:22px;border-radius:3px;cursor:pointer;border:0;padding:0}
#tv .gbar:hover{outline:2px solid var(--red)}
#tv .gbar{touch-action:none;user-select:none} #tv .gbar.arrastrando{outline:2px dashed var(--red);opacity:.8;z-index:3}
#tv .gbar::after{content:'';position:absolute;right:0;top:0;bottom:0;width:6px;border-radius:0 3px 3px 0;background:rgba(255,255,255,.35)}
#tv-drag{position:fixed;z-index:10;background:var(--ink);color:#fff;font-size:12px;padding:4px 8px;border-radius:4px;pointer-events:none;display:none;white-space:nowrap}
#tv .t-prod{background:var(--ink)} #tv .t-ent{background:var(--red)} #tv .t-mon{background:#8a8a8a} #tv .t-ges{background:#fff;box-shadow:inset 0 0 0 2px var(--ink)}
#tv .gbar.done{background-image:repeating-linear-gradient(45deg,transparent 0 4px,rgba(255,255,255,.5) 4px 7px)}
#tv .ghoy{position:absolute;top:0;bottom:0;width:2px;background:var(--red);pointer-events:none}
#tv .sw{display:inline-block;width:14px;height:10px;border-radius:2px;vertical-align:middle;margin-right:5px}
#tv .cal{display:grid;grid-template-columns:repeat(7,1fr);border-top:1.5px solid var(--ink);border-left:1px solid var(--rule)}
#tv .cal>div{border-right:1px solid var(--rule);border-bottom:1px solid var(--rule);min-height:86px;padding:5px;font-size:12px}
#tv .cal .h{min-height:0;font-weight:700;color:var(--mut)}
#tv .cal .out{background:var(--soft);color:var(--mut)} #tv .cal .hoy{outline:2px solid var(--red);outline-offset:-2px}
#tv .ev{display:block;margin-top:4px;background:var(--ink);color:#fff;border-radius:3px;padding:2px 5px;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border:0;width:100%;text-align:left;cursor:pointer}
#tv .ev.done{background:#bbb;text-decoration:line-through}
#tv .wa{white-space:pre-wrap;background:var(--soft);border-left:4px solid var(--ok);padding:12px 14px;font-size:14px;margin:10px 0}
#tv .scroll{overflow:auto}
#tv .vacio{color:var(--mut);padding:18px 0}
/* panel lateral de formularios */
#tv .velo{position:fixed;inset:0;background:rgba(0,0,0,.25);z-index:5}
#tv .cajon{position:fixed;top:0;right:0;bottom:0;width:min(520px,100%);background:#fff;z-index:6;border-left:2px solid var(--ink);display:flex;flex-direction:column}
#tv .cajon header{padding:18px 22px;border-bottom:1px solid var(--rule);display:flex;justify-content:space-between;align-items:center}
#tv .cajon header h2{margin:0}
#tv .cajon form{padding:18px 22px;overflow:auto;display:grid;gap:12px;flex:1;align-content:start}
#tv .cajon footer{padding:14px 22px;border-top:1px solid var(--rule);display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
#tv label{display:grid;gap:4px;font-size:13px;font-weight:600}
#tv label small{font-weight:400;color:var(--mut)}
#tv input,#tv select,#tv textarea{border:1.5px solid var(--rule);border-radius:6px;padding:8px 10px;background:#fff;width:100%;font-weight:400}
#tv input:focus,#tv select:focus,#tv textarea:focus{outline:none;border-color:var(--ink)}
#tv .dos{display:grid;grid-template-columns:1fr 1fr;gap:10px}
#tv .lin{display:grid;grid-template-columns:1fr 64px 70px 30px;gap:6px;align-items:center}
#tv .lin button{padding:4px 8px}
#tv .tot{display:grid;grid-template-columns:1fr auto;gap:2px 16px;justify-content:end;text-align:right;font-variant-numeric:tabular-nums}
#tv .tot b{font-size:18px}
/* asistente */
#tv-bot-btn{margin:6px 0 0;display:flex;gap:12px;align-items:center;justify-content:flex-start;width:100%;border:0!important;border-left:4px solid transparent!important;border-radius:0!important;padding:10px 22px!important;background:none!important;color:var(--ink)!important;font-weight:500;text-align:left}
#tv-bot-btn:hover{background:var(--soft)!important}
#tv-bot-btn.on{background:var(--soft)!important;border-left-color:var(--red)!important;font-weight:700}
#tv.con-bot{grid-template-columns:232px 360px 1fr}
#tv.con-bot #tv-bot{order:1;border-left:0;border-right:1px solid var(--rule);background:#fafaf8}
#tv.con-bot #tv-main{order:2}
#tv-bot{position:relative;background:#fff;border-left:1px solid var(--ink);display:flex;flex-direction:column;min-height:0;height:100%;overflow:hidden}
#tv-bot header{padding:10px 14px;border-bottom:1px solid var(--rule);display:flex;justify-content:space-between;align-items:center}
#tv-bot .msgs{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px}
#tv-bot .m{max-width:88%;padding:8px 11px;border-radius:10px;font-size:14px;white-space:pre-wrap}
#tv-bot .m.u{align-self:flex-end;background:#fff;color:var(--ink);border:1px solid var(--rule)}
#tv-bot .m.b{align-self:flex-start;background:var(--soft);border:1px solid var(--rule)}
#tv-bot form{display:flex;gap:6px;padding:10px;border-top:1px solid var(--rule)}
#tv-bot form input{flex:1}
#tv-bot .mic.rec{background:var(--red);color:#fff;border-color:var(--red)}
#tv-bot .sug{display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 8px}
#tv-bot .sug button{font-size:12px;padding:4px 10px;font-weight:500}
#tv-toast{position:fixed;left:50%;bottom:26px;transform:translate(-50%,20px);background:var(--ink);color:#fff;padding:10px 16px;border-radius:8px;opacity:0;transition:.2s;z-index:9;max-width:80vw;pointer-events:none}
#tv-toast.show{opacity:1;transform:translate(-50%,0)} #tv-toast.err{background:var(--red)}
#tv .hamb{display:none}
#tv button.peligro{border-color:var(--red);color:var(--red);margin-right:auto}
#tv .tl{margin-top:18px;border-top:1px solid var(--rule)} #tv .tl-f{display:grid;grid-template-columns:260px 1fr;align-items:center;border-bottom:1px solid var(--rule);padding:4px 0;font-size:13px}
#tv .tl-b{display:block;height:14px;border-radius:3px}
#tv input.pl,#tv select.pl{padding:4px 6px}
#tv canvas.pad{width:100%;height:180px;border:1.5px dashed var(--ink);border-radius:6px;background:#fff;touch-action:none;cursor:crosshair}
#tv .cajon.ancho{width:min(720px,100%)}
#tv .resumen-firma{border:1px solid var(--rule);border-radius:6px;padding:12px 14px;background:var(--soft)}
#tv .firmada{display:grid;grid-template-columns:180px 1fr;gap:14px;align-items:center;border:1.5px solid var(--ok);border-radius:6px;padding:10px 12px;margin-top:10px}
#tv .firmada img{width:100%;background:#fff;border:1px solid var(--rule);border-radius:4px}
#tv #tv-firma{display:grid;gap:12px;max-width:720px}
#tv input.ctl{width:84px;text-align:right;padding:4px 6px}
#tv td.desv-mal{color:var(--red);font-weight:700} #tv td.desv-bien{color:var(--ok);font-weight:700}
#tv tr.tot{display:table-row;text-align:inherit}
#tv tr.tot td{border-top:1.5px solid var(--ink);font-weight:700}
#tv button.grande{font-size:17px;padding:12px 22px}
#tv .tv-fab{position:fixed;right:20px;bottom:20px;z-index:7;background:var(--red)!important;color:#fff!important;border-color:var(--red)!important;padding:13px 20px!important;font-size:16px!important;box-shadow:0 8px 24px rgba(228,0,43,.35)}
#tv.comprador{grid-template-columns:1fr;grid-template-rows:auto 1fr}
#tv.comprador header.top{display:flex;justify-content:space-between;align-items:center;padding:14px 40px;border-bottom:4px solid var(--ink);gap:12px;flex-wrap:wrap}
#tv.comprador header.top b{font-size:22px;font-weight:800;font-stretch:112%}
#tv.comprador header.top .u{color:var(--mut);font-size:13px}
#tv .hero{border-bottom:1px solid var(--rule);margin-bottom:8px;padding-bottom:6px}
#tv .aviso{background:#fff4f5;border-left:4px solid var(--red);padding:10px 14px;margin-bottom:18px;font-size:14px}
#tv nav a[data-badge]:not([data-badge=""])::after{content:attr(data-badge);margin-left:auto;background:var(--red);color:#fff;border-radius:999px;font-size:11px;padding:1px 7px;font-weight:700}
#tv .lb{display:grid;grid-template-columns:1.6fr 52px 1.2fr 78px 28px;gap:6px;align-items:start;margin-bottom:6px}
#tv .lb small{display:block;color:var(--mut);font-size:11px;font-weight:400;margin-top:2px}
#tv .lb.cab{font-size:11px;color:var(--mut);font-weight:600}
#tv .lb button{padding:5px 8px}
#tv fieldset.bomset{border:1px solid var(--rule);border-radius:6px;padding:10px 12px}
#tv fieldset.bomset legend{font-weight:700;font-size:13px;padding:0 4px}
#tv label.chk{display:flex;gap:8px;align-items:center;font-weight:600}
#tv input[type=checkbox]{-webkit-appearance:checkbox!important;appearance:auto!important;width:18px!important;height:18px!important;min-width:18px;padding:0!important;margin:0;border:0!important;background:none!important;box-shadow:none!important;accent-color:var(--red);cursor:pointer}
#tv input[type=checkbox]::before,#tv input[type=checkbox]::after{display:none!important;content:none!important}
#tv .chkbox{border:1.5px solid var(--rule);border-radius:6px;padding:10px 12px;display:grid;gap:4px;cursor:pointer}
#tv .chkbox:has(input:checked){border-color:var(--ink);background:var(--soft)}
#tv .chkbox small{font-weight:400;color:var(--mut);font-size:12px;line-height:1.35}
#tv details.ayuda{border:1px solid var(--rule);border-left:4px solid var(--ink);border-radius:4px;padding:10px 14px;margin:0 0 18px;background:#fff}
#tv details.ayuda summary{cursor:pointer;font-weight:700}
#tv details.ayuda ul{margin:8px 0 0 18px;padding:0} #tv details.ayuda li{margin:4px 0}
#tv .ayuda-pag section{border-top:3px solid var(--ink);padding:14px 0 6px;margin-top:18px}
#tv .ayuda-pag dt{font-weight:700;margin-top:10px} #tv .ayuda-pag dd{margin:2px 0 0;color:#333}
#tv .img.ficha{aspect-ratio:4/3;background:var(--soft);display:grid;place-items:center;overflow:hidden}
#tv .img.ficha img{width:100%;height:100%;object-fit:cover} #tv .img.ficha svg{width:60%}
@media (max-width:900px){
 #tv.comprador header.top{padding:12px 16px}
 #tv .lb{grid-template-columns:1fr 50px;}
 #tv .lb select,#tv .lb input[data-b=coste]{grid-column:span 1}
 #tv{grid-template-columns:1fr}
 #tv aside{position:fixed;inset:0 30% 0 0;z-index:8;transform:translateX(-105%);transition:.2s}
 #tv.con-bot{grid-template-columns:1fr}
 #tv-bot{position:fixed;inset:auto 0 0 0;height:60%;border-left:0;border-top:2px solid var(--ink);z-index:9}
 body.tv-menu-open #tv aside{transform:none}
 #tv .hamb{display:inline-flex;margin-bottom:12px}
 #tv-main{padding:18px 16px 110px}
 #tv .kpis,#tv .kpis.cinco{grid-template-columns:1fr 1fr} #tv .kpi{padding:12px 10px!important;border-bottom:1px solid var(--rule)}
 #tv .cols,#tv .split,#tv .cfg{grid-template-columns:1fr}
 #tv .cfg-res{position:static}
 #tv .medida{grid-template-columns:1fr 1fr 60px}
 #tv h1{font-size:28px}
}
`;

// ---------------------------------------------------------------- dibujos por familia (cuando no hay foto)
const DIBUJO = {
  'Ascensores unifamiliares': '<rect x="70" y="20" width="100" height="130" rx="4" fill="none" stroke="#111" stroke-width="4"/><rect x="82" y="34" width="76" height="104" fill="#f4f4f2"/><line x1="120" y1="34" x2="120" y2="138" stroke="#111" stroke-width="3"/><rect x="176" y="70" width="10" height="20" rx="2" fill="#e4002b"/><line x1="40" y1="160" x2="200" y2="160" stroke="#111" stroke-width="4"/>',
  'Plataformas elevadoras': '<line x1="60" y1="20" x2="60" y2="160" stroke="#111" stroke-width="5"/><rect x="60" y="88" width="110" height="10" fill="#111"/><path d="M90 88v-34h60v34" fill="none" stroke="#111" stroke-width="3"/><circle cx="120" cy="70" r="10" fill="#e4002b"/><line x1="30" y1="160" x2="210" y2="160" stroke="#111" stroke-width="4"/>',
  'Salvaescaleras': '<path d="M30 160h40v-28h40v-28h40v-28h40v-28h20" fill="none" stroke="#111" stroke-width="5"/><line x1="40" y1="140" x2="200" y2="40" stroke="#111" stroke-width="3"/><rect x="104" y="72" width="30" height="34" rx="4" fill="#e4002b"/>',
  'Montacargas': '<rect x="60" y="30" width="120" height="120" fill="none" stroke="#111" stroke-width="4"/><path d="M60 30l120 120M180 30L60 150" stroke="#ddd" stroke-width="2"/><rect x="90" y="100" width="60" height="40" fill="#e4002b"/><line x1="30" y1="160" x2="210" y2="160" stroke="#111" stroke-width="4"/>',
  'Mantenimiento y servicios': '<rect x="70" y="30" width="100" height="125" rx="6" fill="none" stroke="#111" stroke-width="4"/><rect x="100" y="22" width="40" height="16" rx="3" fill="#111"/><path d="M88 70l10 10 20-22M88 105l10 10 20-22" fill="none" stroke="#e4002b" stroke-width="4"/>',
};
const imgProducto = p => p.image ? `<img src="${esc(p.image)}" alt="${esc(p.item_name)}" loading="lazy">` : `<svg viewBox="0 0 240 180" aria-hidden="true">${DIBUJO[p.item_group] || DIBUJO['Mantenimiento y servicios']}</svg>`;
const precioFinal = p => Math.round((p.precio || 0) * (1 - (p.descuento_catalogo || 0) / 100) * 100) / 100;
const erp = ruta => `/desk/${ruta}`;
const enlaceErp = (ruta, txt) => `<a href="${erp(ruta)}" target="_blank" rel="noopener">${esc(txt)} ↗</a>`;
const slugDT = dt => dt.toLowerCase().replace(/ /g, '-');
const erpDoc = (dt, n, txt) => enlaceErp(slugDT(dt) + '/' + encodeURIComponent(n), txt || n);
const ESTADO_LEAD = { 'Lead': 'Nuevo', 'Open': 'Abierto', 'Replied': 'Respondido', 'Opportunity': 'Oportunidad', 'Quotation': 'Presupuesto', 'Lost Quotation': 'Presupuesto perdido', 'Interested': 'Interesado', 'Converted': 'Convertido en cliente', 'Do Not Contact': 'No contactar' };
const ESTADO_FAC = { 'Draft': 'Borrador', 'Unpaid': 'Confirmada · pendiente de cobro', 'Overdue': 'Confirmada · vencida', 'Partly Paid': 'Confirmada · cobro parcial', 'Paid': 'Confirmada · cobrada', 'Return': 'Rectificativa', 'Credit Note Issued': 'Rectificada', 'Cancelled': 'Anulada', 'Unpaid and Discounted': 'Confirmada · descontada', 'Internal Transfer': 'Traspaso interno' };
const ESTADO_PRJ = { 'Open': 'Abierto', 'Completed': 'Terminado', 'Cancelled': 'Cancelado' };
const ESTADO_PO = { 'Draft': 'Borrador', 'To Receive and Bill': 'Confirmado · pendiente de recibir y facturar', 'To Bill': 'Recibido · pendiente de factura', 'To Receive': 'Facturado · pendiente de recibir', 'Completed': 'Completado', 'Cancelled': 'Anulado', 'Closed': 'Cerrado', 'On Hold': 'En espera', 'Delivered': 'Entregado' };
const tagDoc = (txt, docstatus) => `<span class="tag ${docstatus === 0 ? 'mut' : docstatus === 2 ? 'red' : /vencid|perdid|No contactar/i.test(txt) ? 'red' : /cobrada|Pagad|Complet|Terminad|Convertido/i.test(txt) ? 'ok' : ''}">${esc(txt)}</span>`;
const estadoFactura = f => ESTADO_FAC[f.docstatus === 0 ? 'Draft' : f.status] || (f.docstatus === 0 ? 'Borrador' : f.outstanding_amount > 0.5 ? 'Confirmada · pendiente de cobro' : 'Confirmada · cobrada');
const pdfFactura = f => `<a class="btn" href="/printview?doctype=Sales%20Invoice&name=${encodeURIComponent(f.name)}&trigger_print=1" target="_blank" rel="noopener">PDF</a>`;
// Cambio de estado de una factura de venta: Borrador → Confirmada (siempre con revisión previa; una vez confirmada solo se anula con rectificativa).
const selEstadoFac = f => `<select data-estfac="${esc(f.name)}" style="max-width:150px"><option value="0" selected>Borrador</option><option value="1">→ Confirmada</option></select>`;
function formConfirmarVarias(names) {
  const fs = names.map(n => D.facturas.find(x => x.name === n)).filter(f => f && f.docstatus === 0); if (!fs.length) return toast('No hay facturas en borrador seleccionadas', true);
  if (fs.length === 1) return formConfirmarFactura(fs[0].name);
  abrirCajon(`Confirmar ${fs.length} facturas`, `
   <table><tr><th>Factura</th><th>Cliente</th><th>Fecha</th><th class="n">Base</th><th class="n">Total</th></tr>${fs.map(f => `<tr><td>${erpDoc('Sales Invoice', f.name)} ${pdfFactura(f)}</td><td>${esc(sinDemo(f.customer))}</td><td>${fmt(f.posting_date)}</td><td class="n">${eur(f.net_total)}</td><td class="n">${eur(f.grand_total)}</td></tr>`).join('')}
   <tr class="tot"><td colspan="3"><b>Total</b></td><td class="n"><b>${eur(fs.reduce((t, f) => t + f.net_total, 0))}</b></td><td class="n"><b>${eur(fs.reduce((t, f) => t + f.grand_total, 0))}</b></td></tr></table>
   <p class="aviso" style="margin:0">Al confirmarlas quedan emitidas con su número y contabilizadas (ingresos en el grupo 7, IVA repercutido y cliente; aplican los anticipos cobrados). Ya no se pueden borrar: solo anular con una factura rectificativa.</p>
   <label class="chk"><input type="checkbox" name="ok" required> He revisado estas ${fs.length} facturas y quiero emitirlas</label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Confirmar y contabilizar ${fs.length}</button>`,
  async () => { const mal = []; let ok = 0;
    for (const f of fs) { try { await validar(await leer('Sales Invoice', f.name)); ok++; } catch (e) { mal.push(`${f.name}: ${e.message}`); } }
    for (const c of new Set(fs.map(f => f.customer))) await conciliarCliente(c).catch(e => console.warn('Conciliar', e));
    st.selFac = []; st.pyg = null; st.pygObra = {}; st.cuadro = null; await recargar();
    toast(`${ok} factura(s) confirmadas y contabilizadas${mal.length ? ` · ${mal.length} con error: ${mal.join(' | ')}` : ''}`, !!mal.length); });
}
function filaFactura(f, conCliente) {
  return `<tr><td>${erpDoc('Sales Invoice', f.name)}${f.tv_hito ? '' : '<br><small>adicional / manual</small>'}</td>${conCliente ? `<td>${esc(sinDemo(f.customer))}</td>` : ''}<td>${fmt(f.posting_date)}</td><td class="n">${eur(f.grand_total)}</td>
   <td>${f.docstatus === 0 && puede('finanzas') ? selEstadoFac(f) : tagDoc(estadoFactura(f), f.docstatus)}${f.docstatus === 1 && f.outstanding_amount > 0.5 ? `<br><small>pendiente ${eur(f.outstanding_amount)}</small>` : ''}</td><td class="n" style="white-space:nowrap">${pdfFactura(f)}${f.docstatus === 0 && puede('finanzas') && conCliente ? ` <label class="chk" style="display:inline-flex;margin:0" title="Seleccionar para confirmar varias"><input type="checkbox" data-selfac="${esc(f.name)}" ${(st.selFac || []).includes(f.name) ? 'checked' : ''} style="width:auto"></label>` : ''}</td></tr>`;
}

// ---------------------------------------------------------------- PANEL
function rango(per, anyo) {
  const h = new Date(anyo, HOY.getMonth(), HOY.getDate());
  if (per === 'dia') return [h, h];
  if (per === 'mes') return [new Date(anyo, HOY.getMonth(), 1), h];
  return [new Date(anyo, 0, 1), h];
}
function kpis(per, anyo) {
  const [a, b] = rango(per, anyo), en = s => { if (!s) return false; const d = pd(s); return d >= a && d <= b; };
  const of = D.ofertas.filter(q => en(q.transaction_date));
  const ped = D.pedidos.filter(s => en(s.transaction_date));
  const ventas = ped.reduce((s, x) => s + (x.net_total || 0), 0);
  let conCoste = 0, coste = 0;
  ped.forEach(s => { const pr = D.proyectos.find(p => p.sales_order === s.name); const c = (pr?.compras || []).reduce((a, x) => a + (x.net_total || 0), 0); if (c > 0) { conCoste += s.net_total; coste += c; } });
  return { ofertas: of.length, ofertasImp: of.reduce((s, q) => s + (q.net_total || 0), 0), pedidos: ped.length, ventas, margen: conCoste ? (conCoste - coste) / conCoste * 100 : null };
}
function delta(act, ant, pts) {
  if (ant == null || (!ant && !pts)) return '<span class="d na">sin datos del año anterior</span>';
  const d = pts ? act - ant : (act - ant) / ant * 100, up = d >= 0;
  return `<span class="d ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${Math.abs(d).toFixed(1)}${pts ? ' pt' : ' %'} vs año anterior</span>`;
}
const pendientesCobro = () => D.pedidos.filter(s => !['Completed', 'Closed'].includes(s.status)).map(s => ({ ...s, pendiente: Math.max(0, s.grand_total - s.cobrado) })).filter(s => s.pendiente > 0.5);
function resumenDia() {
  const enCurso = [];
  D.proyectos.forEach(p => p.tareas.forEach(t => { if (t.exp_start_date.slice(0, 10) <= hoy && hoy <= (t.exp_end_date || t.exp_start_date).slice(0, 10) && t.status !== 'Completed') enCurso.push(`• ${sinDemo(p.customer)}: ${sinNum(t.subject)}${t.tecnico ? ' (' + t.tecnico + ')' : ''}`); }));
  const ent = entregas().filter(e => e.fecha >= hoy && e.fecha <= iso(addD(HOY, 7)) && e.estado !== 'Completed');
  return `TECNI-VALLÈS · ${fmt(hoy, { weekday: 'long', day: 'numeric', month: 'long' })}\n\nHoy en curso:\n${enCurso.join('\n') || '• nada planificado'}\n\nEntregas próximos 7 días:\n${ent.map(e => `• ${fmt(e.fecha, { weekday: 'short', day: 'numeric' })}: ${sinDemo(e.cliente)} · ${e.producto}`).join('\n') || '• ninguna'}`;
}
function vPanel() {
  const a = kpis(st.periodo, HOY.getFullYear()), b = kpis(st.periodo, HOY.getFullYear() - 1);
  const pend = pendientesCobro(), totPend = pend.reduce((s, x) => s + x.pendiente, 0);
  const nombre = { dia: 'Hoy', mes: 'Este mes', ytd: 'Este año (YTD)' }[st.periodo];
  const abiertas = D.ofertas.filter(q => q.docstatus === 0 || q.status === 'Open');
  const ent = entregas().filter(e => e.fecha >= hoy && e.estado !== 'Completed').slice(0, 5);
  return `<h1>Cuadro de mando</h1><p class="lead">Lo que toca hacer y cómo va el negocio. Datos en directo de ERPNext · ${D.actualizado.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}.</p>
  ${bloqueHoy()}
  ${puede('finanzas') ? `<h2 style="margin-top:22px">Negocio · ${nombre} frente al año anterior</h2>
  <div class="bar">${[['dia', 'Día'], ['mes', 'Mes'], ['ytd', 'YTD']].map(([k, t]) => `<button data-per="${k}" class="${st.periodo === k ? 'on' : ''}">${t}</button>`).join('')}<button data-act="recargar">↻ Actualizar</button></div>
  <div class="kpis">
   <div class="kpi"><small>Ofertas</small><b>${a.ofertas}</b><span>${eur(a.ofertasImp)}</span><br>${delta(a.ofertas, b.ofertas)}</div>
   <div class="kpi"><small>Pedidos firmados no cobrados</small><b>${pend.length}</b><span>${eur(totPend)} pendientes</span><br><span class="d na">situación actual</span></div>
   <div class="kpi"><small>Ventas firmadas (sin IVA)</small><b>${eur(a.ventas)}</b><span>${a.pedidos} pedido(s)</span><br>${delta(a.ventas, b.ventas)}</div>
   ${puede('costes') ? `<div class="kpi"><small>Rentabilidad</small><b>${a.margen == null ? '—' : a.margen.toFixed(1) + ' %'}</b><span>${a.margen == null ? 'falta el coste de compra a fábrica' : 'margen sobre venta'}</span><br>${a.margen == null || b.margen == null ? '<span class="d na">sin comparativa</span>' : delta(a.margen, b.margen, true)}</div>` : ''}
  </div>` : ''}
  ${bloqueVisitas()}
  <div class="cols">
   <div>${(() => { const nv = (D.solicitudes || []).filter(x => x.estado === 'Nueva'); return `<h2>Solicitudes nuevas desde la home</h2>${nv.length ? `<table>${nv.slice(0, 6).map(x => `<tr><td><button class="lnk" data-v="solicitudes" data-solir="${esc(x.name)}">${esc(TIPO_SOL[x.tipo])}</button></td><td>${esc(x.nombre)}<br><small>${esc(x.producto_nombre || '')}</small></td><td>${fmt(x.creation)}</td></tr>`).join('')}</table>` : '<p class="vacio">Ninguna pendiente.</p>'}`; })()}
   <h2>Pendiente de cobro</h2>${pend.length ? `<table><tr><th>Pedido</th><th>Cliente</th><th class="n">Pendiente</th></tr>${pend.map(s => `<tr><td>${enlaceErp('sales-order/' + encodeURIComponent(s.name), s.name)}</td><td>${esc(sinDemo(s.customer))}</td><td class="n">${eur(s.pendiente)}</td></tr>`).join('')}</table>` : '<p class="vacio">Nada pendiente.</p>'}
   <h2>Ofertas abiertas</h2>${abiertas.length ? `<table>${abiertas.slice(0, 6).map(q => `<tr><td><button class="lnk" data-ofe="${esc(q.name)}">${esc(q.name)}</button></td><td>${esc(sinDemo(q.customer_name || q.party_name))}</td><td class="n">${eur(q.net_total)}</td></tr>`).join('')}</table>` : '<p class="vacio">No hay ofertas abiertas.</p>'}</div>
   <div><h2>Próximas entregas</h2>${ent.length ? `<table>${ent.map(e => `<tr><td style="white-space:nowrap">${fmt(e.fecha, { weekday: 'short', day: 'numeric', month: 'short' })}</td><td>${esc(sinDemo(e.cliente))}<br><small>${esc(e.producto)}</small></td></tr>`).join('')}</table>` : '<p class="vacio">Ninguna.</p>'}
   <h2>Resumen del día para WhatsApp</h2><div class="wa">${esc(resumenDia())}</div><div class="bar"><button data-copiar="dia">Copiar</button><a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(resumenDia())}">Abrir en WhatsApp</a></div></div>
  </div>`;
}

// ---------------------------------------------------------------- RESUMEN DE EMPRESA
// Una sola pantalla para dirección y consejo: ventas, producción, montaje, rentabilidad y caja del periodo, frente al mismo periodo del año anterior.
// Todo sale de ERPNext (pedidos, fases, partes y libro mayor); cada bloque enlaza a su pantalla de detalle.
function barrasMes(act, ant, fmtV = eur) {
  const max = Math.max(1, ...act, ...ant), W = 560, H = 120, bw = W / 12, m = HOY.getMonth();
  return `<svg viewBox="0 0 ${W} ${H + 18}" style="width:100%;max-width:${W}px;display:block" role="img" aria-label="Por mes: este año frente al anterior">${act.map((v, i) => { const x = i * bw, ha = Math.round(ant[i] / max * H), hv = Math.round(v / max * H);
    return `<g><title>${new Date(2000, i, 1).toLocaleDateString('es-ES', { month: 'long' })}: ${fmtV(v)} (año anterior ${fmtV(ant[i])})</title><rect x="${x + bw * .14}" y="${H - ha}" width="${bw * .34}" height="${ha}" fill="#c9cdd3"/><rect x="${x + bw * .5}" y="${H - hv}" width="${bw * .34}" height="${hv}" fill="${i > m ? '#e5e7eb' : '#A0141D'}"/>
     <text x="${x + bw / 2}" y="${H + 13}" font-size="10" text-anchor="middle" fill="#6b7280">${new Date(2000, i, 1).toLocaleDateString('es-ES', { month: 'narrow' })}</text></g>`; }).join('')}</svg>
   <small style="color:var(--mut)"><span style="display:inline-block;width:9px;height:9px;background:#A0141D"></span> ${HOY.getFullYear()} · <span style="display:inline-block;width:9px;height:9px;background:#c9cdd3"></span> ${HOY.getFullYear() - 1}</small>`;
}
const pct1 = v => v.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %';
function vEmpresa() {
  const K = cuadro(), per = K.per, a = HOY.getFullYear();
  const desplaza = s => s.replace(/^\d{4}/, String(a - 1)), perAnt = { ini: desplaza(per.ini), fin: desplaza(per.fin) };
  const en = (s, p = per) => s && f10(s) >= p.ini && f10(s) <= p.fin, suma = (xs, k) => xs.reduce((t, x) => t + (x[k] || 0), 0);
  const kpi = (t, v, sub = '', d = '') => `<div class="kpi"><small>${t}</small><b>${v}</b><span>${sub}</span>${d ? '<br>' + d : ''}</div>`;
  const cab = (t, vista, txt = 'Ver detalle') => `<h2 style="margin-top:26px;display:flex;align-items:baseline;gap:10px">${t}${puedeVer(vista) ? `<button class="lnk" data-v="${vista}" style="font-size:13px;font-weight:400">${txt} →</button>` : ''}</h2>`;
  // Ventas: pedidos firmados (sin IVA) y ofertas
  const ped = D.pedidos.filter(s => en(s.transaction_date)), pedA = D.pedidos.filter(s => en(s.transaction_date, perAnt));
  const ofe = D.ofertas.filter(q => q.docstatus < 2 && en(q.transaction_date)), abiertas = D.ofertas.filter(q => q.docstatus === 0 || q.status === 'Open');
  const porMes = y => Array.from({ length: 12 }, (_, m) => D.pedidos.filter(s => { const d = pd(s.transaction_date); return d.getFullYear() === y && d.getMonth() === m; }).reduce((t, s) => t + (s.net_total || 0), 0));
  // Producción y entregas: fases de tipo Producción y Entrega del Gantt
  const tareas = D.proyectos.filter(p => p.status !== 'Cancelled').flatMap(p => p.tareas.map(t => ({ p, t }))), fin = t => f10(t.exp_end_date || t.exp_start_date);
  const prod = tareas.filter(({ t }) => t.type === 'Producción' && t.status !== 'Completed' && t.status !== 'Cancelled');
  const prodHoy = prod.filter(({ t }) => f10(t.exp_start_date) <= hoy), prodTarde = prod.filter(({ t }) => fin(t) < hoy);
  const ents = entregas(), entProx = ents.filter(e => e.estado !== 'Completed' && e.fecha >= hoy && e.fecha <= masDias(hoy, 30)), entHechas = ents.filter(e => e.real && en(e.real)), entPlazo = entHechas.filter(e => e.desvio <= 0);
  const comprasTarde = D.proyectos.flatMap(p => p.compras).filter(po => po.docstatus === 1 && (po.per_received || 0) < 100 && (po.fecha_prevista || po.schedule_date) && f10(po.fecha_prevista || po.schedule_date) < hoy);
  // Montaje
  const mont = D.proyectos.filter(p => p.status !== 'Cancelled' && !p.sin_montaje).flatMap(p => { const { f1, f2 } = fasesDe(p); return [f1, f2].filter(t => t && t.exp_start_date).map(t => ({ p, t })); });
  const montHoy = mont.filter(({ t }) => !t.act_end_date && t.status !== 'Completed' && f10(t.exp_start_date) <= hoy && fin(t) >= hoy);
  const montSemana = mont.filter(({ t }) => !t.act_end_date && f10(t.exp_start_date) > hoy && f10(t.exp_start_date) <= masDias(hoy, 7));
  const reales = D.proyectos.filter(p => p.sales_order && !p.sin_montaje && p.status !== 'Cancelled').map(montajeReal).filter(x => x && x.acabado && en(x.fin)), conEst = reales.filter(x => x.est);
  const partes = (D.partes || []).filter(x => en(x.fecha)), horas = suma(partes, 'horas'), incid = partes.filter(x => x.causa).length;
  const sinParte = mont.filter(({ t }) => f10(t.exp_start_date) <= masDias(hoy, -1) && fin(t) >= masDias(hoy, -1) && t.tecnico && montadorDe(t.tecnico)?.tipo !== 'Externo' && !(D.partes || []).some(x => x.tarea === t.name && f10(x.fecha) === masDias(hoy, -1)) && laborable(masDias(hoy, -1)));
  const tabla = (filas, vacio) => filas.length ? `<table style="font-size:13px">${filas.join('')}</table>` : `<p class="vacio">${vacio}</p>`;
  const html = [`<h1>Resumen de empresa</h1><p class="lead">Cómo va TECNI-VALLÈS en una pantalla: ventas, producción, montaje, rentabilidad y caja. Datos en directo de ERPNext; las flechas comparan con el mismo periodo del año anterior.</p>
  <div class="bar">${[['mes', 'Mes'], ['trimestre', 'Trimestre'], ['año', 'Año']].map(([k, t]) => `<button data-rper="${k}" class="${per.k === k ? 'on' : ''}">${t}</button>`).join('')}<span class="lead" style="margin:0">${esc(per.txt)} · ${fmt(per.ini)} → ${fmt(per.fin)}</span><button data-act="recargar" style="margin-left:auto">↻ Actualizar</button></div>`];
  html.push(cab('1 · Ventas', 'pedidos'), `<div class="kpis">
   ${kpi('Ventas firmadas (sin IVA)', eur(suma(ped, 'net_total')), `${ped.length} pedido(s)`, delta(suma(ped, 'net_total'), pedA.length ? suma(pedA, 'net_total') : null))}
   ${kpi('Ofertas hechas', ofe.length, eur(suma(ofe, 'net_total')))}
   ${kpi('Conversión', ofe.length ? Math.round(ofe.filter(q => q.status === 'Ordered' || q.estado_firma === 'Firmada').length / ofe.length * 100) + ' %' : '—', 'ofertas del periodo ya firmadas')}
   ${kpi('Ofertas abiertas', eur(suma(abiertas, 'net_total')), `${abiertas.length} pendientes de firma`)}</div>
   <div style="margin-top:10px">${barrasMes(porMes(a), porMes(a - 1))}</div>`);
  html.push(cab('2 · Producción y entregas', 'gantt', 'Ver Gantt'), `<div class="kpis">
   ${kpi('Obras en fabricación', new Set(prodHoy.map(x => x.p.name)).size, `${new Set(prod.map(x => x.p.name)).size} con producción pendiente`)}
   ${kpi('Obras con fabricación retrasada', `<span style="color:${prodTarde.length ? 'var(--red)' : 'inherit'}">${new Set(prodTarde.map(x => x.p.name)).size}</span>`, 'alguna fase pasada de fecha')}
   ${kpi('Entregas próximos 30 días', entProx.length, entProx[0] ? `la primera el ${fmt(entProx[0].fecha)}` : 'ninguna')}
   ${kpi('Entregas en plazo', entHechas.length ? Math.round(entPlazo.length / entHechas.length * 100) + ' %' : '—', `${entHechas.length} entregada(s) en el periodo`)}</div>
   ${prodTarde.length || comprasTarde.length ? tabla([...prodTarde.slice(0, 5).map(({ p, t }) => `<tr><td><span class="tag red">Retraso</span></td><td>${esc(sinDemo(p.customer || p.name))}</td><td>${esc(sinNum(t.subject))}</td><td class="n">debía acabar el ${fmt(fin(t))}</td></tr>`),
     ...comprasTarde.slice(0, 5).map(po => `<tr><td><span class="tag red">Proveedor</span></td><td>${esc(po.supplier)}</td><td>${erpDoc('Purchase Order', po.name)}</td><td class="n">prevista el ${fmt(po.fecha_prevista || po.schedule_date)}</td></tr>`)], '') : ''}`);
  html.push(cab('3 · Montaje', 'montajes', 'Ver tablero'), `<div class="kpis">
   ${kpi('Montajes en curso hoy', montHoy.length, `${montSemana.length} empiezan en 7 días`)}
   ${kpi('Acabados en el periodo', reales.length, conEst.length ? `${Math.round(conEst.filter(x => x.desv <= 0).length / conEst.length * 100)} % en plazo` : 'sin estándar de días')}
   ${kpi('Horas apuntadas', fmtN(horas) + ' h', `${partes.length} parte(s) · ${incid} con incidencia`)}
   ${kpi('Partes que faltan de ayer', `<span style="color:${sinParte.length ? 'var(--red)' : 'inherit'}">${sinParte.length}</span>`, sinParte.length ? [...new Set(sinParte.map(({ t }) => t.tecnico))].join(', ') : 'todos al día')}</div>
   ${tabla(montHoy.slice(0, 8).map(({ p, t }) => `<tr><td>${esc(t.tecnico || 'Sin montador')}</td><td>${esc(sinDemo(p.customer || p.name))}<br><small>${esc(poblacionDe(p) || '')}</small></td><td>${esc(sinNum(t.subject).replace('Montaje · ', ''))}</td><td class="n">hasta ${fmt(fin(t))}</td></tr>`), 'Hoy no hay montajes en curso.')}`);
  if (puede('costes') || puede('finanzas')) {
    if (K.C.cargando) html.push(cab('4 · Rentabilidad', 'rentabilidad'), '<p class="vacio">Cargando la contabilidad del año…</p>');
    else if (K.C.error) html.push(cab('4 · Rentabilidad', 'rentabilidad'), `<p class="aviso">${esc(K.C.error)}</p>`);
    else {
      const { res } = K, resultado = res.ing - res.gas, mObras = res.ingP ? (res.ingP - res.gasP) / res.ingP * 100 : null, abiertasO = K.obras.filter(o => o.p.status === 'Open'), criticas = abiertasO.filter(o => o.critica);
      const peores = abiertasO.filter(o => !o.sinPres && o.r.T.venta).sort((x, y) => x.pctProy - y.pctProy).slice(0, 5);
      html.push(cab('4 · Rentabilidad', 'rentabilidad'), `<div class="kpis">
       ${kpi('Ingresos contables', eur(res.ing), 'facturas confirmadas, sin IVA')}
       ${kpi('Resultado', `<span style="color:${resultado < 0 ? 'var(--red)' : 'inherit'}">${eur(resultado)}</span>`, res.ing ? `${pct1(resultado / res.ing * 100)} sobre ingresos` : 'ingresos − gastos')}
       ${kpi('Margen de las obras', mObras == null ? '—' : pct1(mObras), `objetivo ${CFG.margenObjetivo} %`)}
       ${kpi('Obras en rojo', `<span style="color:${criticas.length ? 'var(--red)' : 'inherit'}">${criticas.length}</span>`, `de ${abiertasO.length} abiertas`)}</div>
       ${peores.length ? `<p class="lead" style="margin:10px 0 4px;font-size:13px">Obras abiertas con menos margen previsto al cierre:</p>` + tabla(peores.map(o => `<tr><td><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${o.sem === 'red' ? '#c62828' : o.sem === 'amb' ? '#e0a100' : '#2e7d32'}"></span> ${esc(sinDemo(o.p.customer || o.p.name))}</td><td class="n">${eur(o.r.T.venta)}</td><td class="n" style="color:${o.pctProy < CFG.margenObjetivo ? 'var(--red)' : 'inherit'}">${pct1(o.pctProy)}</td><td><small>${esc(o.motivo || '')}</small></td></tr>`), '') : ''}`);
      if (puede('finanzas')) {
        const P30 = prevision(30), P90 = prevision(90), caja = K.C.saldoCaja, pend = pendientesCobro();
        const vencidas = (D.facturas || []).filter(f => f.docstatus === 1 && f.outstanding_amount > 0.5 && f.due_date && f.due_date < hoy);
        const porPagar = (D.facturasProv || []).filter(f => f.docstatus === 1 && f.outstanding_amount > 0.5);
        const cajaMes = y => Array.from({ length: 12 }, (_, m) => K.C.gl.filter(e => (K.C.caja || []).includes(e.account) && pd(e.posting_date).getMonth() === m).reduce((t, e) => t + e.debit - e.credit, 0));
        const netos = cajaMes(a);
        html.push(cab('5 · Caja', 'caja'), `<div class="kpis">
         ${kpi('Bancos y caja hoy', eur(caja), 'saldo contable')}
         ${kpi('Por cobrar', eur(suma(pend, 'pendiente')), `${pend.length} pedido(s) · <span style="color:${vencidas.length ? 'var(--red)' : 'inherit'}">${eur(suma(vencidas, 'outstanding_amount'))} vencido</span>`)}
         ${kpi('Por pagar a proveedores', eur(suma(porPagar, 'outstanding_amount')), `${porPagar.length} factura(s)`)}
         ${kpi('Caja prevista', eur(caja + P30.cob - P30.pag), `a 30 días · a 90: ${eur(caja + P90.cob - P90.pag)}`)}</div>
         <p class="lead" style="margin:10px 0 4px;font-size:13px">Entradas menos salidas de bancos y caja por mes, ${a}:</p>
         <div style="display:flex;gap:3px;align-items:flex-end;height:70px;max-width:560px">${netos.map((v, i) => { const mx = Math.max(1, ...netos.map(Math.abs)); return `<div title="${new Date(2000, i, 1).toLocaleDateString('es-ES', { month: 'long' })}: ${eur(v)}" style="flex:1;height:${Math.max(2, Math.round(Math.abs(v) / mx * 66))}px;background:${v < 0 ? '#9ca3af' : '#A0141D'}"></div>`; }).join('')}</div>
         <small style="color:var(--mut)">rojo: entra más de lo que sale · gris: sale más</small>`);
      }
    }
  }
  return html.join('');
}

// ---------------------------------------------------------------- ORIGEN Y CAC
// Se guarda de dónde llega cada visitante (UTM, gclid, fbclid o procedencia) durante 90 días y se adjunta a su solicitud.
// Desde ahí viaja a la oportunidad, la oferta y el pedido (campos UTM estándar de ERPNext) para calcular el CAC por canal.
const ORIGEN_KEY = 'tv-origen', NOVENTA_DIAS = 90 * 864e5;
function capturarOrigen() {
  try {
    const q = new URLSearchParams(location.search), o = {};
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'gclid', 'fbclid'].forEach(k => { const v = q.get(k); if (v) o[k] = v.slice(0, 140); });
    const ref = document.referrer && !document.referrer.startsWith(location.origin) ? document.referrer : '';
    if (!o.utm_source) {
      if (o.gclid) Object.assign(o, { utm_source: 'google', utm_medium: 'cpc' });
      else if (o.fbclid) Object.assign(o, { utm_source: 'meta', utm_medium: 'paid_social' });
      else if (ref) { const h = new URL(ref).hostname; Object.assign(o, /google\./.test(h) ? { utm_source: 'google', utm_medium: 'organic' } : /bing\./.test(h) ? { utm_source: 'bing', utm_medium: 'organic' } : /(facebook|instagram)\./.test(h) ? { utm_source: h.includes('instagram') ? 'instagram' : 'facebook', utm_medium: 'social' } : { utm_source: h.replace(/^www\./, ''), utm_medium: 'referral' }); }
    }
    const previo = JSON.parse(localStorage.getItem(ORIGEN_KEY) || 'null');
    if (o.utm_source) localStorage.setItem(ORIGEN_KEY, JSON.stringify({ ...o, referrer: ref.slice(0, 140), landing_page: (location.pathname + location.search).slice(0, 140), t: Date.now() }));
    else if (previo && Date.now() - previo.t > NOVENTA_DIAS) localStorage.removeItem(ORIGEN_KEY);
  } catch {}
}
function origenGuardado() { try { const o = JSON.parse(localStorage.getItem(ORIGEN_KEY) || 'null'); return o && Date.now() - o.t < NOVENTA_DIAS ? o : { utm_source: 'directo', utm_medium: 'directo' }; } catch { return { utm_source: 'directo' }; } }
const norm_canal = v => String(v || '').trim().toLowerCase() || 'directo';
async function asegurarUTM(o) {
  // Crea en ERPNext los valores UTM que aún no existan y devuelve los campos listos para Lead/Oportunidad/Oferta/Pedido.
  const r = {};
  for (const [campo, dt] of [['utm_source', 'UTM Source'], ['utm_medium', 'UTM Medium'], ['utm_campaign', 'UTM Campaign']]) {
    const v = o && o[campo] ? String(o[campo]).trim() : ''; if (!v) continue;
    const ex = await lista(dt, ['name'], [['name', '=', v]], 'name asc', 1).catch(() => []);
    if (!ex.length) { try { await crear({ doctype: dt, name: v, __newname: v, ...(dt === 'UTM Campaign' ? { campaign_description: 'Creada desde la operativa' } : {}) }); } catch (e) { continue; } }
    r[campo] = v; if (campo === 'utm_source' && D.canales && !D.canales.includes(v)) D.canales.push(v);
  }
  if (o && o.utm_content) r.utm_content = String(o.utm_content).slice(0, 140);
  return r;
}
function canalDePedido(so) {
  if (so.utm_source) return norm_canal(so.utm_source);
  const sol = (D.solicitudes || []).find(x => x.pedido === so.name); if (sol) return norm_canal(sol.utm_source);
  const q = D.ofertas.find(x => x.pedido === so.name); return norm_canal(q?.utm_source);
}
function cac(per, anyo) {
  const [a, b] = rango(per, anyo), en = s => { if (!s) return false; const d = pd(s); return d >= a && d <= b; };
  const filas = {};
  const f = k => (filas[k] = filas[k] || { canal: k, solicitudes: 0, leads: 0, pedidos: 0, ventas: 0, gasto: 0 });
  (D.solicitudes || []).filter(x => en(x.creation)).forEach(x => f(norm_canal(x.utm_source)).solicitudes++);
  const clave = v => String(v || '').replace(/\D/g, '').slice(-9) || String(v || '').toLowerCase();
  const yaContados = new Set((D.solicitudes || []).flatMap(x => [x.telefono, x.email].filter(Boolean).map(clave)));
  D.leads.filter(l => en(l.creation) && ![l.mobile_no, l.email_id].filter(Boolean).some(v => yaContados.has(clave(v)))).forEach(l => f(norm_canal(l.utm_source)).leads++);
  D.pedidos.filter(s => en(s.transaction_date)).forEach(s => { const r = f(canalDePedido(s)); r.pedidos++; r.ventas += s.net_total || 0; });
  (D.gastos || []).filter(g => en(g.fecha)).forEach(g => f(norm_canal(g.canal)).gasto += g.importe || 0);
  return Object.values(filas).sort((x, y) => y.gasto - x.gasto || y.ventas - x.ventas);
}
function bloqueVisitas() {
  const V = D.visitas || [], [a, b] = rango(st.periodo, HOY.getFullYear()), en = s => { if (!s) return false; const d = pd(s); return d >= a && d <= b; };
  const filas = ORIGENES.map(o => { const vs = V.filter(v => v.origen === o); const nuevas = vs.filter(v => en(v.creation) && !/^Registrada a posteriori/.test(v.resultado || '')); const real = vs.filter(v => v.estado === 'Realizada' && en(v.fecha || v.creation)); const conOf = real.filter(v => v.oferta);
    return { o, nuevas: nuevas.length, realizadas: real.length, ofertas: conOf.length }; }).filter(r => r.nuevas || r.realizadas);
  const tot = filas.reduce((s, r) => ({ nuevas: s.nuevas + r.nuevas, realizadas: s.realizadas + r.realizadas, ofertas: s.ofertas + r.ofertas }), { nuevas: 0, realizadas: 0, ofertas: 0 });
  const proximas = V.filter(v => v.estado === 'Agendada' && v.fecha && v.fecha.slice(0, 10) >= hoy).sort((x, y) => x.fecha.localeCompare(y.fecha)).slice(0, 6);
  const porAgendar = V.filter(v => v.estado === 'Pendiente de agendar'), sinOferta = V.filter(v => v.estado === 'Realizada' && !v.oferta);
  const leadsSin = D.leads.filter(l => !['Do Not Contact', 'Converted'].includes(l.status) && !V.some(v => v.lead === l.name)).length;
  return `<h2>Visitas técnicas</h2>
  <div class="kpis"><div class="kpi"><small>Visitas solicitadas</small><b>${tot.nuevas}</b><span>${filas.map(r => `${esc(r.o)} ${r.nuevas}`).join(' · ') || 'en el periodo'}</span></div>
   <div class="kpi"><small>Por agendar</small><b>${porAgendar.length}</b><span>${porAgendar.filter(v => v.origen === 'Web').length} de la web</span></div>
   <div class="kpi"><small>Realizadas</small><b>${tot.realizadas}</b><span>${proximas.length} próximas agendadas</span></div>
   <div class="kpi"><small>Visita → oferta</small><b>${tot.realizadas ? Math.round(tot.ofertas / tot.realizadas * 100) + ' %' : '—'}</b><span>${sinOferta.length} realizadas sin oferta</span></div></div>
  ${leadsSin ? `<p class="aviso">${leadsSin} lead(s) sin visita: se crean al abrir la sección Visitas.</p>` : ''}
  <div class="cols"><div><h3 style="margin-top:14px">Próximas visitas</h3>${proximas.length ? `<table>${proximas.map(v => `<tr><td style="white-space:nowrap">${fmtHora(v.fecha)}</td><td><button class="lnk" data-v="visitas" data-visita="${esc(v.name)}">${esc(sinDemo(v.nombre))}</button><br><small>${esc(v.origen)}${v.tecnico ? ' · ' + esc(v.tecnico) : ''}</small></td></tr>`).join('')}</table>` : '<p class="vacio">Ninguna agendada.</p>'}</div>
   <div><h3 style="margin-top:14px">Pendientes de acción</h3>${porAgendar.length || sinOferta.length ? `<table>${porAgendar.slice(0, 4).map(v => `<tr><td><span class="tag red">Por agendar</span></td><td><button class="lnk" data-v="visitas" data-visita="${esc(v.name)}">${esc(sinDemo(v.nombre))}</button> <small>${esc(v.origen)}</small></td></tr>`).join('')}${sinOferta.slice(0, 4).map(v => `<tr><td><span class="tag red">Sin oferta</span></td><td><button class="lnk" data-v="visitas" data-visita="${esc(v.name)}">${esc(sinDemo(v.nombre))}</button> <small>${fmt(v.fecha)}</small></td></tr>`).join('')}</table>` : '<p class="vacio">Todo al día.</p>'}</div></div>`;
}
function bloqueCAC() {
  const filas = cac(st.periodo, HOY.getFullYear());
  const t = filas.filter(r => r.gasto > 0).reduce((s, r) => ({ solicitudes: s.solicitudes + r.solicitudes, leads: s.leads + r.leads, pedidos: s.pedidos + r.pedidos, ventas: s.ventas + r.ventas, gasto: s.gasto + r.gasto }), { solicitudes: 0, leads: 0, pedidos: 0, ventas: 0, gasto: 0 });
  const fila = (r, tot) => `<tr${tot ? ' style="font-weight:700"' : ''}><td>${tot ? 'Total canales de pago' : esc(r.canal)}</td><td class="n">${r.solicitudes + r.leads}</td><td class="n">${r.pedidos}</td><td class="n">${eur(r.ventas)}</td><td class="n">${r.gasto ? eur(r.gasto) : '—'}</td>
    <td class="n">${r.gasto && (r.solicitudes + r.leads) ? eur(r.gasto / (r.solicitudes + r.leads)) : '—'}</td><td class="n"><b>${r.gasto ? (r.pedidos ? eur(r.gasto / r.pedidos) : 'sin ventas') : '—'}</b></td><td class="n">${r.gasto && r.ventas ? (r.ventas / r.gasto).toFixed(1) + '×' : '—'}</td></tr>`;
  return `<h2>Captación y CAC por canal</h2>
  <p class="lead" style="font-size:13px">Periodo elegido arriba. <b>CAC</b> = gasto del canal ÷ pedidos firmados de ese canal. El canal sale de los UTM con los que llegó el comprador a la home (o del origen del lead) y viaja hasta el pedido.</p>
  ${filas.length ? `<div class="scroll"><table><tr><th>Canal</th><th class="n">Contactos</th><th class="n">Pedidos</th><th class="n">Ventas</th><th class="n">Gasto</th><th class="n">Coste por contacto</th><th class="n">CAC</th><th class="n">Ventas / gasto</th></tr>${filas.map(r => fila(r)).join('')}${t.gasto ? fila(t, true) : ''}</table></div>` : '<p class="vacio">Sin datos en este periodo.</p>'}
  <div class="bar" style="margin-top:8px"><button data-act="gasto">+ Registrar gasto de marketing</button><button data-act="enlace-campana">Crear enlace de campaña</button><a class="btn" href="${erp('tv-gasto-marketing')}" target="_blank" rel="noopener">Gastos en ERPNext ↗</a></div>`;
}
function formGasto() {
  abrirCajon('Registrar gasto de marketing', `
   <p class="lead" style="margin:0">Lo que se paga a Google Ads, Meta, etc. Con el gasto y los pedidos de cada canal se calcula el CAC.</p>
   <div class="dos"><label>Canal<input name="canal" required list="tv-canales" placeholder="google, meta…"><datalist id="tv-canales">${(D.canales || []).map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
   <label>Fecha <small>o primer día del mes</small><input name="fecha" type="date" required value="${hoy}"></label></div>
   <div class="dos"><label>Campaña <small>opcional</small><input name="campana" placeholder="salvaescaleras-bcn"></label><label>Importe (€ sin IVA)<input name="importe" type="number" min="0" step="0.01" required></label></div>
   <label>Notas<textarea name="notas" rows="2"></textarea></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar gasto</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f));
    const u = await asegurarUTM({ utm_source: norm_canal(d.canal), utm_campaign: d.campana });
    await crear({ doctype: 'TV Gasto Marketing', fecha: d.fecha, canal: u.utm_source, campana: u.utm_campaign || null, importe: +d.importe, notas: d.notas });
    await recargar(); toast('Gasto registrado');
  });
}
function formEnlace() {
  const base = location.origin + RUTA_CAT;
  abrirCajon('Enlace de campaña', `
   <p class="lead" style="margin:0">Usa este enlace en el anuncio para saber qué canal y campaña trae cada solicitud. Google Ads añade además su gclid automáticamente.</p>
   <div class="dos"><label>Canal<input name="s" value="google" list="tv-canales2"><datalist id="tv-canales2">${['google', 'meta', 'instagram', 'linkedin', 'email', ...(D.canales || [])].map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
   <label>Medio<select name="m"><option>cpc</option><option>paid_social</option><option>social</option><option>email</option><option>referral</option></select></label></div>
   <label>Campaña<input name="c" placeholder="salvaescaleras-bcn-dic"></label>
   <label>Anuncio <small>opcional</small><input name="a" placeholder="video-silla-recta"></label>
   <label>Enlace<textarea name="url" rows="3" readonly></textarea></label>`,
  `<button type="button" data-cerrar>Cerrar</button><button class="pri" type="submit">Copiar enlace</button>`,
  async f => { try { await navigator.clipboard.writeText(f.url.value); toast('Enlace copiado: pégalo como URL final del anuncio'); } catch { toast('Copia el enlace a mano: ' + f.url.value, true); } },
  cajon => { const f = $('form', cajon); const upd = () => { const q = new URLSearchParams({ utm_source: f.s.value.trim().toLowerCase(), utm_medium: f.m.value, utm_campaign: f.c.value.trim().toLowerCase().replace(/\s+/g, '-') }); if (f.a.value) q.set('utm_content', f.a.value.trim().toLowerCase().replace(/\s+/g, '-')); f.url.value = base + '?' + q; }; cajon.addEventListener('input', upd); upd(); });
}

// ---------------------------------------------------------------- USUARIOS
const PUESTOS = {
  'Comercial': ['Sales User', 'Projects User'],
  'Administración': ['Accounts User', 'Sales User', 'Purchase User'],
  'Técnico / producción': ['Projects User', 'Stock User'],
  'Jefe de proyectos': ['Projects Manager', 'Projects User', 'Purchase User', 'Stock User'],
  'Consejo / asesor (solo lectura)': ['TV Consulta'],
  'Dirección': ['Sales Manager', 'Accounts Manager', 'Projects Manager', 'Purchase Manager', 'Sales User', 'Accounts User', 'Projects User', 'Purchase User', 'Stock User', 'Manufacturing Manager', 'HR User', 'Website Manager'],
};
const puestoDe = roles => roles.includes('System Manager') ? 'Administrador del sistema' : roles.includes('Sales Manager') && roles.includes('Accounts Manager') ? 'Dirección' : roles.includes('Accounts User') ? 'Administración' : roles.includes('TV Consulta') ? 'Consejo / asesor (solo lectura)' : roles.includes('Projects Manager') ? 'Jefe de proyectos' : roles.includes('Sales User') ? 'Comercial' : roles.includes('Projects User') ? 'Técnico / producción' : roles.length ? 'Otro' : '—';
const nombreTipos = ids => ids.map(t => PERFILES[t]?.nombre || t).join(' + ');
function tiposDeUsuario(u) {
  const a = (TIPOS_ASIGNADOS[u.name] || []).filter(t => PERFILES[t]);
  if (a.length) { const faltan = [...new Set(a.flatMap(t => PERFILES[t].roles || []))].filter(r => !u.roles.includes(r));
    return esc(nombreTipos(a)) + (faltan.length ? `<br><small class="tag amb" title="${esc(faltan.join(', '))}">le faltan ${faltan.length} rol(es) del ERP</small>` : ''); }
  return `${esc(nombreTipos(perfilesDe(u.roles)))}<br><small style="color:#666">según sus roles</small>`;
}
async function guardarAsignacion(email, ids) {
  const aj = await leer('TV Ajustes', 'TV Ajustes'), m = jsonDe(aj.usuarios_tipo);
  if (ids.length) m[email] = ids; else delete m[email];
  await call('frappe.client.set_value', { doctype: 'TV Ajustes', name: 'TV Ajustes', fieldname: 'usuarios_tipo', value: JSON.stringify(m) });
  TIPOS_ASIGNADOS = m; D.ajustes = { ...(D.ajustes || {}), usuarios_tipo: JSON.stringify(m) };
}
// Asignar tipo: la app le muestra esas pantallas y se le AÑADEN en ERPNext los roles que le falten (nunca se quitan: así nadie se queda sin acceso).
function formTipoUsuario(email) {
  const u = (D.usuarios || []).find(x => x.name === email); if (!u) return;
  const a = (TIPOS_ASIGNADOS[email] || perfilesDe(u.roles)).filter(t => PERFILES[t]);
  abrirCajon(`Tipo de usuario · ${u.full_name || email}`, `<p class="lead" style="font-size:14px">Puede tener más de uno (por ejemplo Comercial + Jefe de proyectos). Ve la suma de sus pantallas.</p>
   ${Object.entries(PERFILES).map(([id, t]) => `<label class="chk"><input type="checkbox" name="t_${id}"${a.includes(id) ? ' checked' : ''}${id === 'direccion' && email === USUARIO.id ? ' disabled' : ''}> <b>${esc(t.nombre)}</b> <small>${t.vistas === '*' ? 'todas las pantallas' : t.vistas.length + ' pantallas'} · roles: ${esc((t.roles || []).join(', ') || '—')}</small></label>`).join('')}
   <label class="chk" style="margin-top:12px"><input type="checkbox" name="fichar" ${u.roles.includes('Employee') ? 'checked' : ''}> Puede fichar en las obras <small>(crea su ficha de empleado en RR. HH.)</small></label>
   <label class="chk"><input type="checkbox" name="roles" checked> Añadir en ERPNext los roles que le falten</label>
   <p class="lead" style="font-size:12px;margin:0">Los roles que ya tiene no se quitan. Para quitarle uno, hazlo en ERPNext (Contraseña y detalle).</p>`,
   `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar</button>`,
   async f => {
     const ids = Object.keys(PERFILES).filter(id => f['t_' + id]?.checked || (id === 'direccion' && email === USUARIO.id && a.includes('direccion')));
     if (!ids.length) throw new Error('Elige al menos un tipo');
     await guardarAsignacion(email, ids);
     if (f.fichar.checked) await asegurarEmpleado(u);
     let n = 0; if (f.roles.checked || f.fichar.checked) { const faltan = [...new Set([...(f.roles.checked ? ids.flatMap(t => PERFILES[t].roles || []) : []), ...(f.fichar.checked ? ['Employee'] : [])])].filter(r => !u.roles.includes(r));
       if (faltan.length) { const doc = await leer('User', email); doc.roles = [...(doc.roles || []), ...faltan.map(role => ({ role }))]; await call('frappe.client.save', { doc }); n = faltan.length; } }
     D.usuarios = null; pintar(); toast(`Tipo guardado${n ? ` · ${n} rol(es) añadidos en ERPNext` : ''}. Lo verá la próxima vez que abra la app.`);
   });
}
function bloqueTipos() {
  return `<h2>Tipos de usuario</h2><p class="lead" style="font-size:14px">Qué ve cada tipo en la app y qué roles necesita en ERPNext. Cámbialos aquí; la asignación de cada persona está en la columna «Tipo».</p>
  <div class="scroll"><table><tr><th>Tipo</th><th>Pantallas</th><th>Puede</th><th>Roles en ERPNext</th><th></th></tr>${Object.entries(PERFILES).map(([id, t]) => `<tr><td><b>${esc(t.nombre)}</b>${t.soloLoSuyo ? '<br><small style="color:#666">ve solo lo suyo en Hoy</small>' : ''}</td><td>${t.vistas === '*' ? 'Todas' : t.vistas.length}</td><td>${(t.capac || []).map(c => (CAPACIDADES.find(x => x[0] === c) || [c, c])[1].split(':')[0]).join(', ') || '—'}</td><td><small>${esc((t.roles || []).join(', ') || '—')}</small></td><td>${id === 'direccion' ? '<small>fijo</small>' : `<button class="lnk" data-tipoedit="${id}">Editar</button>`}</td></tr>`).join('')}</table></div>
  <div class="bar"><button data-tipoedit="+">+ Nuevo tipo</button></div>`;
}
function formTipo(id) {
  const nuevo = id === '+', t = nuevo ? { nombre: '', vistas: ['hoy', 'ayuda'], capac: [], roles: [] } : PERFILES[id], todas = t.vistas === '*';
  const grupos = GRUPOS.map(([g, tit, d, vs]) => `<fieldset style="border:1px solid var(--rule);padding:8px 10px;margin:0 0 8px"><legend style="font-weight:600">${esc(tit)}</legend>${vs.map(v => `<label class="chk" style="display:inline-flex;margin:2px 12px 2px 0"><input type="checkbox" name="v_${v}"${todas || t.vistas.includes(v) ? ' checked' : ''}> ${esc((VISTAS.find(x => x[0] === v) || [v, v])[1])}</label>`).join('')}</fieldset>`).join('');
  abrirCajon(nuevo ? 'Nuevo tipo de usuario' : `Tipo · ${t.nombre}`, `<label>Nombre<input name="nombre" value="${esc(t.nombre)}" required></label>
   <label class="chk"><input type="checkbox" name="todas"${todas ? ' checked' : ''}> Todas las pantallas</label>
   <h3 style="margin:12px 0 6px">Pantallas</h3>${grupos}
   <h3 style="margin:12px 0 6px">Puede</h3>${CAPACIDADES.filter(([c]) => c !== 'ajustes').map(([c, txt]) => `<label class="chk"><input type="checkbox" name="c_${c}"${(t.capac || []).includes(c) ? ' checked' : ''}> ${esc(txt)}</label>`).join('')}
   <label class="chk"><input type="checkbox" name="solo"${t.soloLoSuyo ? ' checked' : ''}> En Hoy ve solo sus expedientes (los que lleva como comercial)</label>
   <h3 style="margin:12px 0 6px">Roles en ERPNext</h3><p class="lead" style="font-size:12px;margin:0 0 6px">Lo que el ERP le deja hacer: Accounts User = cobros, pagos y facturas; Purchase User = compras; Sales User = presupuestos y pedidos; Projects User = obras y partes.</p>
   ${ROLES_ERP.filter(r => r !== 'System Manager').map(r => `<label class="chk" style="display:inline-flex;margin:2px 12px 2px 0"><input type="checkbox" name="r_${r.replace(/ /g, '_')}"${(t.roles || []).includes(r) ? ' checked' : ''}> ${esc(r)}</label>`).join('')}`,
   `${!nuevo && !PERFILES_BASE[id] ? `<button type="button" data-tipoborrar="${id}">Borrar tipo</button>` : ''}<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar</button>`,
   async f => {
     const vistas = f.todas.checked ? '*' : VISTAS.map(v => v[0]).filter(v => f['v_' + v]?.checked);
     if (vistas !== '*' && !vistas.length) throw new Error('Marca al menos una pantalla');
     const x = { nombre: f.nombre.value.trim(), vistas, capac: CAPACIDADES.map(c => c[0]).filter(c => f['c_' + c]?.checked), roles: ROLES_ERP.filter(r => f['r_' + r.replace(/ /g, '_')]?.checked), soloLoSuyo: f.solo.checked };
     const nid = nuevo ? norm(x.nombre).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'tipo' : id; if (nuevo && PERFILES[nid]) throw new Error('Ya hay un tipo con ese nombre');
     const aj = await leer('TV Ajustes', 'TV Ajustes'), g = jsonDe(aj.tipos_usuario); g[nid] = x;
     await call('frappe.client.set_value', { doctype: 'TV Ajustes', name: 'TV Ajustes', fieldname: 'tipos_usuario', value: JSON.stringify(g) });
     aplicarTipos({ ...aj, tipos_usuario: JSON.stringify(g) }); pintar(); toast('Tipo guardado. Los usuarios lo verán al abrir la app.');
   });
}
async function cargarUsuarios() {
  const us = await lista('User', ['name', 'full_name', 'user_type', 'enabled', 'last_login', 'creation'], [['name', 'not in', ['Administrator', 'Guest']]], 'creation desc', 500);
  const roles = await lista('Has Role', ['parent', 'role'], [['parenttype', '=', 'User']], 'parent asc', 5000, 'User').catch(() => []);
  const ss = await leer('System Settings', 'System Settings').catch(() => null);
  D.usuarios = us.map(u => ({ ...u, roles: roles.filter(r => r.parent === u.name).map(r => r.role) }));
  D.seguridad = ss ? { dosPasos: !!ss.enable_two_factor_auth, metodo: ss.two_factor_method, sesion: ss.session_expiry, social: null } : null;
  D.loginGoogle = await lista('Social Login Key', ['name', 'enable_social_login', 'provider_name'], [], 'name asc', 20).catch(() => null);
}
function vUsuarios() {
  if (!D.usuarios) { cargarUsuarios().then(pintar).catch(e => { D.usuarios = []; D.errUsuarios = e.message; pintar(); }); return '<h1>Usuarios</h1><p class="vacio">Cargando usuarios…</p>'; }
  const emp = D.usuarios.filter(u => u.user_type === 'System User'), com = D.usuarios.filter(u => u.user_type !== 'System User' && u.roles.includes('Comprador TV'));
  const g = (D.loginGoogle || []).find(x => /google/i.test(x.name || x.provider_name) && x.enable_social_login);
  const fila = (u, tipo) => `<tr><td><b>${esc(u.full_name || u.name)}</b><br><small style="color:#666">${esc(u.name)}</small></td><td>${tipo === 'e' ? tiposDeUsuario(u) : 'Comprador'}</td><td>${u.last_login ? fmt(u.last_login, { day: 'numeric', month: 'short', year: 'numeric' }) : '<span class="tag mut">nunca</span>'}</td>
    <td>${u.enabled ? '<span class="tag ok">Activo</span>' : '<span class="tag mut">Desactivado</span>'}</td><td style="white-space:nowrap">${tipo === 'e' && puede('ajustes') ? `<button class="lnk" data-tipou="${esc(u.name)}">Tipo</button> · ` : ''}<button class="lnk" data-uact="${u.enabled ? 'off' : 'on'}" data-u="${esc(u.name)}">${u.enabled ? 'Desactivar' : 'Activar'}</button> · <a href="${erp('user/' + encodeURIComponent(u.name))}" target="_blank" rel="noopener">Contraseña y detalle ↗</a></td></tr>`;
  return `<h1>Usuarios</h1><p class="lead">Quién entra y qué ve. Los empleados entran por <b>/operativa</b> con su usuario; los compradores registrados por <b>/productos</b>. Cualquier visitante puede pedir visita, oferta, comprar o «Te llamamos» desde /home sin registrarse.</p>
  ${D.errUsuarios ? `<p class="aviso">No tienes permiso para gestionar usuarios (${esc(D.errUsuarios)}). Pídeselo a un administrador.</p>` : ''}
  <details class="ayuda"><summary>ⓘ Acceso seguro de los empleados</summary><ul>
   <li><b>Verificación en dos pasos</b> (código del móvil al entrar): ${D.seguridad ? (D.seguridad.dosPasos ? '<span class="tag ok">activada</span>' : '<span class="tag red">desactivada</span>') : 'sin datos'}. Se activa en ERPNext → Ajustes del sistema; aplica a todos los empleados.</li>
   <li><b>Entrar con Google</b> (y con ello Face ID o huella mediante las llaves de acceso de Google): ${g ? '<span class="tag ok">activado</span>' : '<span class="tag mut">no configurado</span>'}. ERPNext no admite Face ID directamente; se consigue entrando con una cuenta de Google o Microsoft que lo tenga activado.</li>
   <li>Los compradores no necesitan cuenta; si se registran, solo ven la home y sus solicitudes.</li></ul></details>
  <div class="bar"><button class="pri" data-act="nuevo-empleado">+ Empleado</button><button data-act="invitar">+ Comprador</button><button data-act="recargar-usuarios">↻</button></div>
  <h2>Empleados (${emp.length})</h2>${emp.length ? `<div class="scroll"><table><tr><th>Nombre</th><th>Tipo</th><th>Último acceso</th><th>Estado</th><th></th></tr>${emp.map(u => fila(u, 'e')).join('')}</table></div>` : '<p class="vacio">—</p>'}
  ${puede('ajustes') ? bloqueTipos() + `<p class="lead" style="font-size:13px">Los fichajes de entrada y salida en obra (con su ubicación) están en ${enlaceErp('employee-checkin?order_by=time%20desc', 'RR. HH. → Fichajes')}.</p>` : ''}
  <h2>Compradores registrados (${com.length})</h2>${com.length ? `<div class="scroll"><table><tr><th>Nombre</th><th>Perfil</th><th>Último acceso</th><th>Estado</th><th></th></tr>${com.map(u => fila(u, 'c')).join('')}</table></div>` : '<p class="vacio">Ninguno. No es necesario: pueden comprar sin cuenta.</p>'}`;
}
function formEmpleado() {
  abrirCajon('Nuevo empleado', `
   <div class="dos"><label>Nombre<input name="first_name" required></label><label>Apellidos<input name="last_name"></label></div>
   <label>Email<input name="email" type="email" required></label>
   <label>Tipo de usuario <small>qué pantallas ve y qué roles tiene en ERPNext</small><select name="tipo">${Object.entries(PERFILES).filter(([id]) => id !== 'direccion' || puede('ajustes')).map(([id, t]) => `<option value="${id}"${id === 'comercial' ? ' selected' : ''}>${esc(t.nombre)}</option>`).join('')}</select></label>
   <p class="lead" style="margin:0;font-size:12px">Comercial: CRM, ofertas y pedidos · Administración: cobros, facturas y compras · Técnico: proyectos, entregas y montaje · Dirección: todo lo anterior con permisos de responsable.</p>
   <label class="chk"><input type="checkbox" name="bienvenida" checked> Enviar email para que elija su contraseña</label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Crear empleado</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f));
    await crear({ doctype: 'User', email: d.email.trim().toLowerCase(), first_name: d.first_name, last_name: d.last_name, user_type: 'System User', send_welcome_email: f.bienvenida.checked ? 1 : 0, enabled: 1, roles: (PERFILES[d.tipo]?.roles || []).map(role => ({ role })) });
    await guardarAsignacion(d.email.trim().toLowerCase(), [d.tipo]);
    D.usuarios = null; pintar(); toast('Empleado creado. Si el email no llega, pon la contraseña desde «Contraseña y detalle».');
  });
}

// ---------------------------------------------------------------- AYUDA
const AYUDA_CAMPOS = {
  vende: 'Marcado: el producto se puede poner en ofertas y pedidos, y publicar en la home. Desmarcado: es un material o servicio interno (por ejemplo, un componente de una lista de materiales) que se compra o se usa pero no se ofrece al cliente.',
  home: 'Marcado: aparece en la home de compradores (/productos) con foto, render, vídeo y precio, y el comprador puede pedir visita, oferta o comprarlo. Solo es posible si también «Se vende».',
  bom: 'Déjala vacía para un producto sencillo: al venderlo se pide el equipo completo a ON LEVEL con precio a confirmar. Si la rellenas, cada línea es lo que hay que comprar para instalarlo (equipo de ON LEVEL, albañil, pintor, montaje…) con su proveedor y coste: al aceptar una venta se crea un pedido de compra por proveedor y el margen se calcula solo.',
  zona: 'dónde se instala: interior, exterior o zona de servicio',
};
const AYUDA_BLOQUES = {
  catalogo: ['Cómo funciona el catálogo', [
    '<b>Es la base maestra</b>: cada producto es un artículo de ERPNext. Lo que cambias aquí cambia en ERPNext.',
    '<b>Se vende</b>: el producto se puede ofertar y vender. Si no, es un material o servicio interno.',
    '<b>Mostrar en la home</b>: lo publica en la home de compradores. Requiere «Se vende».',
    '<b>Lista de materiales</b> (opcional): qué hay que comprar para instalarlo, con proveedor por línea (ON LEVEL, albañil, pintor, montaje). Al aceptar una venta genera un pedido de compra por proveedor.',
    '<b>Producto sencillo</b>: sin lista de materiales; al venderlo se pide el equipo completo a ON LEVEL.']],
  solicitudes: ['Cómo funcionan las solicitudes', [
    'Llegan desde la home cuando un comprador pide <b>visita</b>, <b>oferta</b> o <b>compra</b>.',
    '<b>Visita</b> → «Crear oportunidad»: entra en el embudo en la etapa «Visita técnica».',
    '<b>Oferta</b> → «Preparar oferta»: abre la oferta con el cliente y el producto ya puestos.',
    '<b>Compra</b> → «Crear pedido y plan»: oferta validada → pedido 50/40/10 → proyecto → pedidos de compra por proveedor.',
    '«Invitar comprador» crea un usuario con perfil Comprador: solo verá la home y sus solicitudes.']],
};
const cajaAyuda = k => { const [t, ls] = AYUDA_BLOQUES[k]; return `<details class="ayuda"><summary>ⓘ ${t}</summary><ul>${ls.map(l => `<li>${l}</li>`).join('')}</ul></details>`; };
function vAyudaBase() {
  return `<p class="lead">Cómo está organizada la operativa de TECNI-VALLÈS. Todo se guarda en ERPNext.</p><div class="ayuda-pag">
  <section><h2>1. El catálogo es la base maestra</h2><dl>
   <dt>Se vende</dt><dd>${AYUDA_CAMPOS.vende}</dd>
   <dt>Mostrar en la home</dt><dd>${AYUDA_CAMPOS.home}</dd>
   <dt>Lista de materiales (opcional)</dt><dd>${AYUDA_CAMPOS.bom}</dd>
   <dt>Precio de tarifa y descuento</dt><dd>El precio va a la tarifa «${CFG.tarifa}». El descuento se aplica en las ofertas y en la home. Los costes de compra van a la tarifa «${CFG.tarifaCostes}».</dd>
   <dt>Foto, render y vídeo</dt><dd>Los ve el comprador en la home y salen en la ficha del producto.</dd></dl></section>
  <section><h2>2. Perfiles</h2><dl>
   <dt>Comprador</dt><dd>Usuario web con el perfil «Comprador TV». Entra por <b>${location.origin}/productos</b> y solo ve los productos publicados y sus propias solicitudes. Desde la home puede <b>pedir visita</b>, <b>pedir oferta</b> o <b>comprar</b>. No ve costes, clientes ni ofertas de otros.</dd>
   <dt>Empleado</dt><dd>Usuario de sistema de ERPNext. Entra por <b>${location.origin}/operativa</b> y lo ve todo: Panel, Home, Catálogo, Solicitudes, Leads, Ofertas, Gantt, Entregas y Montaje.</dd>
   <dt>Dar de alta un comprador</dt><dd>Solicitudes → «Invitar comprador». Recibe un email para elegir su contraseña; si no llega, se la pone un administrador en ERPNext → Usuarios.</dd></dl></section>
  <section><h2>3. De la venta a la compra</h2><dl>
   <dt>Aceptar una oferta</dt><dd>Crea el pedido de venta con cobros 50 % · 40 % · 10 %, el proyecto con sus fases (Gantt, entregas, montaje) y <b>un pedido de compra por proveedor</b> a partir de la lista de materiales. Sin lista de materiales, el equipo se pide a ON LEVEL.</dd>
   <dt>Rentabilidad</dt><dd>El Panel calcula el margen con el coste de esos pedidos de compra.</dd></dl></section>
  <section><h2>Asistente</h2><p>${esc(AYUDA).replace(/\n/g, '<br>')}</p></section></div>`;
}

// ---------------------------------------------------------------- GUÍAS: la «i» de cada pantalla y el centro de ayuda con vídeos
// Cada guía es una infografía corta: para qué sirve, los pasos (icono, título, qué hacer) y lo que hay que tener en cuenta.
// Los vídeos viven en YouTube; dirección pega el enlace de cada uno en Ayuda y se guarda en TV Ajustes (videos_ayuda).
const GUIAS = {
  hoy: { t: 'Bandeja de hoy', para: 'Lo que te toca hacer hoy, ordenado por urgencia. Empieza aquí cada mañana.', pasos: [['☀️', 'Abre Hoy', 'Arriba ves los contadores: facturas por confirmar, hitos por facturar, montajes por programar.'], ['🔎', 'Filtra', 'Pulsa un contador para ver solo ese tipo de tarea.'], ['✅', 'Resuelve desde aquí', 'Cada fila tiene su botón: confirmar, facturar, programar, validar…'], ['🟢', 'Mira el cuadre', 'Abajo ves si la app y el ERP cuadran; si no, sale en rojo.']], ojo: 'Lo rojo es urgente. Lo que haces aquí se guarda en ERPNext al momento.', video: 'hoy' },
  clientes: { t: 'Expedientes de cliente', para: 'Cada cliente es un expediente que avanza: lead → visita → oferta → pedido → obra.', pasos: [['➕', 'Nuevo cliente', 'Pulsa «+ Nuevo cliente (lead y visita)» y rellena nombre, teléfono, email y dirección.'], ['📅', 'Agenda la visita', 'Elige fecha y técnico. El cliente queda en «Visita agendada».'], ['📝', 'Haz la oferta', 'Desde el expediente, «Hacer oferta» abre el configurador con sus datos.'], ['📂', 'Sigue el expediente', 'Pulsa el cliente para ver todo su historial: visitas, ofertas, pedidos, cobros y documentos.']], ojo: 'Si un expediente lleva días parado sale en Hoy para que no se olvide.', video: 'cliente' },
  configurador: { t: 'Hacer un presupuesto', para: 'Configura el ascensor por opciones y la app calcula el precio, el coste y el margen.', pasos: [['🧩', 'Elige el modelo', 'Selecciona el producto (p. ej. C25-S) y el cliente.'], ['⚙️', 'Marca las opciones', 'Paradas, acabados, puertas… El precio se recalcula al momento.'], ['💶', 'Revisa el margen', 'Ves venta, coste y margen. Si baja del objetivo sale en rojo.'], ['📤', 'Crea la oferta', 'Guarda la oferta, revísala y envíala al cliente para que la firme.']], ojo: 'Los precios salen de la tarifa y los costes de la tarifa de costes de ajustes.', video: 'presupuesto' },
  ofertas: { t: 'Ofertas', para: 'Todas las ofertas con su estado: borrador, enviada, firmada, aceptada o perdida.', pasos: [['📝', 'Revisa', 'Abre la oferta y comprueba líneas, descuento y forma de pago (50-40-10).'], ['✉️', 'Envía', 'Mándala al cliente con su enlace de firma.'], ['✍️', 'Firma', 'Cuando el cliente firma, la oferta pasa a «Firmada».'], ['🚀', 'Acepta', '«Aceptar» crea el pedido, la obra con sus fases y los pedidos a proveedores.']], ojo: 'Para cambiar una oferta enviada se anula y se crea una versión nueva.', video: 'presupuesto' },
  pedidos: { t: 'Pedidos', para: 'Una fila por pedido de venta con su estado y el siguiente paso.', pasos: [['📋', 'Mira el estado', 'Cada pedido indica dónde está: proveedor, montaje, facturación…'], ['👉', 'Pulsa el pedido', 'Se abre el panel lateral con todo su historial.'], ['▶️', 'Siguiente paso', 'El botón del panel hace lo que toca: cobrar, facturar, programar…']], ojo: 'El % de cada hito solo lo cambian dirección o el jefe de proyectos.', video: 'factura' },
  facturacion: { t: 'Cobros y facturas', para: 'Cobrar cada hito (50 %, 40 %, 10 %) y emitir su factura.', pasos: [['💳', 'Registra el cobro', 'Pulsa «Registrar cobro», adjunta el justificante de la transferencia y guarda.'], ['🔍', 'Valida', 'Administración comprueba el justificante (o el banco) y valida el cobro.'], ['🧾', 'Factura en borrador', 'Al validar, la app crea sola la factura del hito en borrador.'], ['✅', 'Confirma', 'Revisa y pulsa «Confirmar»: la factura cuenta en ingresos y en el IVA.']], ojo: 'Una factura en borrador no cuenta en ingresos ni en el IVA. Si se anula el cobro, su borrador sale en rojo en Hoy para borrarlo.', video: 'factura' },
  compras: { t: 'Pedidos a proveedor', para: 'Lo que se compra para cada obra: equipo, montaje, albañilería…', pasos: [['📦', 'Revisa el pedido', 'Se crean solos al aceptar la oferta. Confírmalos al cobrar el anticipo.'], ['🚚', 'Recibido / hecho', 'Cuando llega el equipo o se acaba el trabajo, pulsa «Recibido». El equipo entra en el almacén de su obra.'], ['🧾', 'Factura del proveedor', 'Pulsa «Factura» y sube el PDF. Comprueba que el total coincide.'], ['➕', 'Fuera de presupuesto', 'Un trabajo extra márcalo como «fuera de presupuesto» para que cuente como sobrecoste.']], ojo: 'Varias facturas y abonos por pedido están permitidos: la app los suma.', video: 'compras' },
  facturasprov: { t: 'Facturas de proveedor', para: 'Todas las facturas recibidas, pendientes de validar o de pagar.', pasos: [['📥', 'Revisa', 'Comprueba el PDF contra el pedido.'], ['✅', 'Valida', 'Validada, pasa a deuda con el proveedor.'], ['💸', 'Paga', 'Registra el pago con su justificante.']], ojo: 'Los abonos salen en negativo y se compensan con la siguiente factura.', video: 'compras' },
  pagos: { t: 'Pagos a proveedores', para: 'Pagos registrados y pendientes de validar.', pasos: [['💸', 'Registra', 'Importe, fecha y justificante.'], ['🔍', 'Valida', 'Administración lo valida.'], ['🏦', 'Casa con el banco', 'Al importar el extracto se casa solo.']], ojo: 'Un pago repetido (misma referencia e importe) lo detecta el cuadre semanal.', video: 'compras' },
  mismontajes: { t: 'Mis montajes y partes', para: 'El montador ve sus obras y hace el parte del día.', pasos: [['📱', 'Abre tu enlace', 'Cada montador propio tiene un enlace personal (sin usuario). Guárdalo en el móvil.'], ['⏱️', 'Haz el parte', 'Obra, horas, actividad y avance. Si hay incidencia, elige la causa.'], ['📸', 'Externos con foto', 'Para externos, administración sube la foto del parte firmado.'], ['📊', 'Cuenta en la obra', 'Las horas de los propios suman al coste de la obra (horas × coste/hora).']], ojo: 'Un día programado sin parte sale en Control y en Hoy.', video: 'partes' },
  montajes: { t: 'Tablero de montajes', para: 'Todas las obras por estado: proveedor, por programar, programado, montando, acabado.', pasos: [['🗓️', 'Programa', 'En «Por programar» pulsa «Programar» y elige fecha y montador.'], ['🚧', 'Sigue', 'Las tarjetas avisan si el proveedor va tarde o el montador está ocupado.'], ['🏁', 'Cierra', 'Cuando acaba, el parte «Fin» la pasa a acabado.']], ojo: 'Si el proveedor retrasa la fecha, la obra avisa sola.', video: 'montajes' },
  rentabilidad: { t: 'Rentabilidad de una obra', para: 'Cuánto se gana en cada obra: venta, coste previsto, coste real y margen.', pasos: [['🏗️', 'Elige la obra', 'Selecciona la obra en la lista.'], ['📊', 'Compara', 'Venta frente a coste previsto (presupuesto) y real (compras, partes, material).'], ['🚨', 'Sobrecoste', 'Si el real supera lo previsto sale «CRÍTICA» con el importe.'], ['🔎', 'Baja al detalle', 'Cada partida enlaza a sus pedidos, facturas y partes en ERPNext.']], ojo: 'El coste real cuadra con el libro mayor: lo vigila Comprobaciones.', video: 'rentabilidad' },
  costes: { t: 'Costes teóricos vs reales', para: 'Por pedido: presupuesto frente a real y previsión al cierre.', pasos: [['📋', 'Mira la tabla', 'Primero los pedidos que más se desvían.'], ['▸', 'Despliega', 'Pulsa un pedido para ver sus partidas y documentos.'], ['📈', 'Previsión', '«Al cierre» suma lo real y lo que falta por recibir.']], ojo: 'Las facturas en borrador solo cuentan para la previsión, no para el real.', video: 'rentabilidad' },
  banco: { t: 'Banco', para: 'Importar el extracto y casar cada movimiento con su cobro o pago.', pasos: [['⬇️', 'Descarga el extracto', 'De la banca online, en Norma 43 o CSV.'], ['📤', 'Importa', 'Pulsa «Importar extracto» y elige el archivo.'], ['🔗', 'Casa', 'La app casa sola por importe, fecha y referencia. Lo que quede, cásalo a mano.']], ojo: 'Un mes no se puede cerrar con movimientos sin casar.', video: 'banco' },
  comprobaciones: { t: 'Comprobaciones y cuadre', para: 'Confirma que la app y el ERP cuadran al céntimo.', pasos: [['🔁', 'Comprobaciones', '19 cifras de la app comparadas con el libro mayor.'], ['🧮', 'Cuadre independiente', '«Pasar el cuadre» revisa el ERP solo: partida doble, bancos, clientes, stock…'], ['📧', 'Cada semana', 'El cuadre llega por email a dirección.'], ['🔒', 'Cierre de mes', 'Solo se cierra con todo en verde, el banco casado y sin borradores.']], ojo: 'Si algo no cuadra, sale en rojo con el documento que lo causa.', video: 'cierre' },
  caja: { t: 'Caja', para: 'Entradas y salidas de dinero y la previsión de caja.', pasos: [['💶', 'Saldo', 'Lo que hay hoy en el banco.'], ['📅', 'Previsión', 'Cobros y pagos pendientes por fecha.']], ojo: 'Cuadra con el saldo del banco del ERP.', video: 'cierre' },
  pyg: { t: 'Cuenta de resultados', para: 'Ingresos, gastos y resultado del periodo, igual que el ERP.', pasos: [['📆', 'Elige el periodo', 'Mes, trimestre o año.'], ['📊', 'Lee', 'Ventas, costes de obra, gastos y resultado.']], ojo: 'Solo cuentan las facturas confirmadas.', video: 'cierre' },
  balance: { t: 'Balance', para: 'Lo que tiene y lo que debe la empresa.', pasos: [['🏦', 'Activo', 'Bancos, clientes, existencias.'], ['📄', 'Pasivo', 'Proveedores, anticipos de clientes, impuestos.']], ojo: 'Activo = pasivo + patrimonio + resultado: lo comprueba el cuadre.', video: 'cierre' },
  proyectos: { t: 'Proyectos (obras)', para: 'Cada obra con sus fases, fechas y documentos.', pasos: [['🏗️', 'Abre la obra', 'Fases, compras, entregas y partes.'], ['📦', 'Entrega en obra', 'Cuando el equipo llega a la obra pulsa «Material entregado en obra».']], ojo: 'El equipo sale del almacén de su obra a su propio coste.', video: 'montajes' },
  catalogos: { t: 'Montadores y parámetros', para: 'Alta de montadores, mantenedoras y avisos de la app.', pasos: [['👷', 'Montadores', 'Alta, enlace personal para el parte y coste/hora.'], ['⚙️', 'Parámetros', 'Días de aviso, sobrecoste crítico, festivos…']], ojo: 'Solo dirección y administración pueden cambiar los parámetros.', video: 'partes' },
};
const VIDEOS_AYUDA = [
  ['Empezar', [['hoy', 'Tu día en la app: la bandeja de Hoy', 'hoy']]],
  ['Clientes y ventas', [['cliente', 'Crear un cliente y agendar la visita', 'clientes'], ['presupuesto', 'Hacer un presupuesto y enviarlo a firmar', 'configurador']]],
  ['Obras y montajes', [['montajes', 'Programar y seguir los montajes', 'montajes'], ['partes', 'Partes de trabajo: propios con enlace y externos con foto', 'mismontajes'], ['rentabilidad', 'Analizar la rentabilidad de una obra', 'rentabilidad']]],
  ['Compras', [['compras', 'Del pedido al pago: recibir, factura y pago del proveedor', 'compras']]],
  ['Finanzas', [['factura', 'Cobrar un hito y emitir la factura', 'facturacion'], ['banco', 'Importar el extracto y casar el banco', 'banco'], ['cierre', 'Comprobaciones, cuadre y cierre de mes', 'comprobaciones']]],
];
const videosAyuda = () => { try { return JSON.parse(D.ajustes?.videos_ayuda || '{}') || {}; } catch { return {}; } };
const idYoutube = u => (String(u || '').match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/) || [])[1] || (/^[\w-]{11}$/.test(String(u || '').trim()) ? String(u).trim() : null);
function infografia(g) {
  return `<div class="guia"><p class="guia-para">${esc(g.para)}</p><ol class="guia-pasos">${g.pasos.map(([ic, t, d], i) => `<li><span class="guia-n">${i + 1}</span><span class="guia-ic" aria-hidden="true">${ic}</span><div><b>${esc(t)}</b><p>${esc(d)}</p></div></li>`).join('')}</ol>${g.ojo ? `<p class="guia-ojo"><b>Ten en cuenta:</b> ${esc(g.ojo)}</p>` : ''}</div>`;
}
function abrirGuia(v) {
  const g = GUIAS[v]; if (!g) return; const id = idYoutube(videosAyuda()[g.video]);
  abrirCajon(`Cómo se usa · ${g.t}`, infografia(g) + (id ? `<div class="guia-video"><iframe src="https://www.youtube-nocookie.com/embed/${id}?rel=0" title="Vídeo: ${esc(g.t)}" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>` : `<p class="lead" style="font-size:13px;margin:12px 0 0">🎬 El vídeo de esta guía aún no está publicado.</p>`) + `<p style="margin:14px 0 0"><button type="button" class="lnk" data-irayuda>Ver todas las guías y vídeos</button></p>`, `<button type="button" class="pri" data-cerrar>Entendido</button>`, null);
}
const botonGuia = v => GUIAS[v] ? `<button type="button" class="guia-i" data-guia="${esc(v)}" aria-label="Cómo se usa ${esc(GUIAS[v].t)}" title="Cómo se usa">i</button>` : '';
function vAyuda() {
  const V = videosAyuda(), edita = puede('ajustes');
  const tarjeta = ([k, titulo, guia]) => { const id = idYoutube(V[k]), g = GUIAS[guia];
    return `<article class="vcard"><button type="button" class="vthumb" data-vervideo="${esc(k)}" aria-label="Ver: ${esc(titulo)}">${id ? `<img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="" loading="lazy"><span class="vplay">▶</span>` : `<span class="vpend">🎬<small>Vídeo en preparación</small></span>`}</button>
     <div class="vtxt"><h3>${esc(titulo)}</h3>${g ? `<p>${esc(g.para)}</p>` : ''}<div class="bar" style="margin:0">${g ? `<button type="button" class="lnk" data-guia="${esc(guia)}">Guía paso a paso</button>` : ''}${edita ? `<button type="button" class="lnk" data-videoedit="${esc(k)}">${id ? 'Cambiar vídeo' : 'Poner enlace de YouTube'}</button>` : ''}</div></div></article>`; };
  return `<h1>Ayuda</h1><p class="lead">Un vídeo corto por cada tarea, de principio a fin, y su guía paso a paso. En cada pantalla tienes además la <span class="guia-i" style="cursor:default">i</span> con la infografía de esa pantalla.</p>
  ${VIDEOS_AYUDA.map(([sec, xs]) => `<h2>${esc(sec)}</h2><div class="vgrid">${xs.map(tarjeta).join('')}</div>`).join('')}
  <details style="margin-top:22px"><summary style="cursor:pointer;font-weight:600">Cómo está organizada la operativa</summary>${vAyudaBase()}</details>`;
}
function verVideo(k) {
  const fila = VIDEOS_AYUDA.flatMap(x => x[1]).find(x => x[0] === k); if (!fila) return; const id = idYoutube(videosAyuda()[k]), g = GUIAS[fila[2]];
  abrirCajon(fila[1], (id ? `<div class="guia-video"><iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0" title="${esc(fila[1])}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>` : `<p class="lead">🎬 Este vídeo aún no está publicado. Mientras tanto, la guía:</p>`) + (g ? infografia(g) : ''), `<button type="button" class="pri" data-cerrar>Cerrar</button>`, null);
}
function formVideo(k) {
  const fila = VIDEOS_AYUDA.flatMap(x => x[1]).find(x => x[0] === k); if (!fila) return;
  abrirCajon(`Vídeo · ${fila[1]}`, `<label>Enlace de YouTube <small>p. ej. https://youtu.be/… (vacío para quitarlo)</small><input name="url" value="${esc(videosAyuda()[k] || '')}" placeholder="https://www.youtube.com/watch?v=…"></label>`,
    `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar</button>`,
    async f => { const u = f.url.value.trim(); if (u && !idYoutube(u)) throw new Error('No reconozco el enlace de YouTube'); const V = videosAyuda(); if (u) V[k] = u; else delete V[k];
      await call('frappe.client.set_value', { doctype: 'TV Ajustes', name: 'TV Ajustes', fieldname: 'videos_ayuda', value: JSON.stringify(V) }); D.ajustes = { ...(D.ajustes || {}), videos_ayuda: JSON.stringify(V) }; pintar(); toast('Vídeo guardado'); });
}

// ---------------------------------------------------------------- CATÁLOGO (base maestra)
const FILTROS_CAT = [['todos', 'Todos'], ['home', 'En la home'], ['bom', 'Con lista de materiales'], ['simple', 'Sencillos'], ['novende', 'No se venden']];
const pasaFiltro = p => ({ todos: true, home: p.mostrar_en_home && p.is_sales_item, bom: !!p.bom, simple: !p.bom, novende: !p.is_sales_item })[st.filtroCat];
function vCatalogo() {
  const q = norm(st.buscar);
  const ps = D.productos.filter(p => (st.familia === 'todas' || p.item_group === st.familia) && pasaFiltro(p) && (!q || norm(p.item_name + ' ' + p.item_code + ' ' + p.description).includes(q)));
  return `<h1>Catálogo</h1><p class="lead">Base maestra de productos en ERPNext. Cada producto puede venderse o no, aparecer o no en la home de compradores y llevar una lista de materiales (compra a ON LEVEL, albañil, pintor, montaje) que genera los pedidos de compra al aceptar una venta.</p>
  ${cajaAyuda('catalogo')}
  <div class="bar"><button class="pri" data-act="nuevo-producto">+ Nuevo producto</button><input type="search" placeholder="Buscar producto" value="${esc(st.buscar)}" data-buscar style="max-width:240px"></div>
  <div class="bar">${FILTROS_CAT.map(([k, t]) => `<button data-fcat="${k}" class="${st.filtroCat === k ? 'on' : ''}">${t} (${D.productos.filter(p => (st.familia === 'todas' || p.item_group === st.familia) && ({ todos: true, home: p.mostrar_en_home && p.is_sales_item, bom: !!p.bom, simple: !p.bom, novende: !p.is_sales_item })[k]).length})</button>`).join('')}</div>
  <div class="bar"><button data-fam="todas" class="${st.familia === 'todas' ? 'on' : ''}">Todas las familias</button>${D.familias.map(f => `<button data-fam="${esc(f)}" class="${st.familia === f ? 'on' : ''}">${esc(f)}</button>`).join('')}</div>
  ${ps.length ? `<div class="grid">${ps.map(p => { const m = p.bom && precioFinal(p) ? Math.round((precioFinal(p) - p.bom.coste) / precioFinal(p) * 100) : null; return `<article class="card" data-prod="${esc(p.item_code)}" tabindex="0" role="button" aria-label="Editar ${esc(p.item_name)}">
    <div class="img">${imgProducto(p)}</div>
    <div class="meta">${p.mostrar_en_home && p.is_sales_item ? '<span class="tag red">Home</span>' : ''}${p.bom ? `<span class="tag">Lista de materiales · ${p.bom.lineas.length}</span>` : '<span class="tag mut">Sencillo</span>'}${p.is_sales_item ? '' : '<span class="tag mut">No se vende</span>'}</div>
    <div class="meta"><span>${esc(p.item_group)}</span><span>${esc(p.item_code)}</span></div>
    <h3>${esc(p.item_name)}</h3>
    <div class="meta"><span>Zona: <b>${esc(p.zona_catalogo || '—')}</b></span>${p.url_render ? `<a href="${esc(p.url_render)}" target="_blank" rel="noopener">Render</a>` : ''}${p.url_video ? `<a href="${esc(p.url_video)}" target="_blank" rel="noopener">Vídeo</a>` : ''}</div>
    <div class="pr"><b>${eur(precioFinal(p))}</b>${p.descuento_catalogo ? `<s>${eur(p.precio)}</s> <span class="tag red">−${p.descuento_catalogo}%</span>` : ''} <small>sin IVA</small></div>
    ${p.bom ? `<div class="meta"><span>Coste ${eur(p.bom.coste)}</span>${m != null ? `<span class="${m < 10 ? 'tag red' : ''}">Margen ${m} %</span>` : ''}</div>` : ''}
    ${p.is_sales_item ? `<button data-ofertar="${esc(p.item_code)}">Añadir a oferta nueva</button>` : ''}</article>`; }).join('')}</div>` : '<p class="vacio">No hay productos con ese filtro.</p>'}`;
}
function formProducto(codigo, previo = {}) {
  const p = codigo ? D.productos.find(x => x.item_code === codigo) : null;
  const v = (k, d = '') => esc(p ? (p[k] ?? d) : (previo[k] ?? d));
  const nombreDe = c => (D.comprables.find(x => x.item_code === c) || D.productos.find(x => x.item_code === c) || {}).item_name || '';
  let bom = p?.bom ? p.bom.lineas.map(l => ({ comp: l.item_code, qty: l.qty, prov: l.proveedor || '', coste: l.rate })) : [];
  const filasBom = () => bom.map((l, i) => `<div class="lb" data-i="${i}"><div><input data-b="comp" list="tv-comps" value="${esc(l.comp)}" placeholder="Código o nombre nuevo" aria-label="Componente"><small>${esc(nombreDe(l.comp) || (l.comp ? 'nuevo: se creará como servicio/material de compra' : ''))}</small></div>
    <input data-b="qty" type="number" min="1" step="1" value="${l.qty}" aria-label="Cantidad"><select data-b="prov" aria-label="Proveedor"><option value="">Proveedor…</option>${D.proveedores.map(x => `<option ${x === l.prov ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    <input data-b="coste" type="number" min="0" step="1" value="${l.coste}" aria-label="Coste unitario"><button type="button" data-qb="${i}" aria-label="Quitar">×</button></div>`).join('');
  const resumen = f => { const c = bom.reduce((a, l) => a + (+l.coste || 0) * (+l.qty || 0), 0), pv = (+(f?.precio?.value ?? p?.precio ?? 0)) * (1 - (+(f?.descuento_catalogo?.value ?? p?.descuento_catalogo ?? 0)) / 100); return bom.length ? `Coste ${eur(c)} · precio final ${eur(pv)} · margen ${pv ? Math.round((pv - c) / pv * 100) + ' %' : '—'}` : 'Producto sencillo: sin lista de materiales. Al venderlo se pide el equipo completo a ON LEVEL.'; };
  abrirCajon(p ? 'Editar producto' : 'Nuevo producto', `
   <label>Nombre<input name="item_name" required value="${v('item_name')}" placeholder="Ascensor unifamiliar 2 paradas"></label>
   <div class="dos"><label>Familia<select name="item_group" required>${D.familias.map(f => `<option ${((p?.item_group) || previo.item_group || (st.familia !== 'todas' ? st.familia : '')) === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></label>
   <label>Zona <small>${AYUDA_CAMPOS.zona}</small><input name="zona_catalogo" value="${v('zona_catalogo', 'Interior')}" list="tv-zonas"><datalist id="tv-zonas"><option>Interior<option>Exterior<option>Barcelona y Vallès</datalist></label></div>
   <div class="dos"><label class="chkbox"><span class="chk" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="is_sales_item" ${p ? (p.is_sales_item ? 'checked' : '') : 'checked'}> Se vende</span>
     <small>${AYUDA_CAMPOS.vende}</small></label>
   <label class="chkbox"><span class="chk" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="mostrar_en_home" ${p?.mostrar_en_home ? 'checked' : ''}> Mostrar en la home</span>
     <small>${AYUDA_CAMPOS.home}</small></label></div>
   <div class="dos"><label>Precio de tarifa (€ sin IVA)<input name="precio" type="number" min="0" step="0.01" required value="${v('precio')}"></label>
   <label>Descuento (%) <small>se aplica solo en ofertas y en la home</small><input name="descuento_catalogo" type="number" min="0" max="100" step="0.5" value="${v('descuento_catalogo', 0)}"></label></div>
   <label>Descripción<textarea name="description" rows="3">${v('description')}</textarea></label>
   <label>Foto <small>${p?.image ? 'ya tiene foto; sube otra para cambiarla' : 'JPG o PNG'}</small><input name="foto" type="file" accept="image/*"></label>
   <div class="dos"><label>Enlace al render 3D <small>visor 3D o imagen; lo ve el comprador</small><input name="url_render" type="url" value="${v('url_render')}" placeholder="https://"></label>
   <label>Enlace al vídeo <small>YouTube, Vimeo…; lo ve el comprador</small><input name="url_video" type="url" value="${v('url_video')}" placeholder="https://"></label></div>
   <label>Ficha técnica (PDF) <small>enlace al catálogo del modelo; lo ve el comprador</small><input name="url_ficha" type="url" value="${v('url_ficha')}" placeholder="https://"></label>
   <fieldset class="bomset"><legend>Lista de materiales <small>opcional</small></legend>
    <p class="lead" style="margin:0 0 8px;font-size:12px">${AYUDA_CAMPOS.bom}</p>
    <div class="lb cab"><span>Componente o servicio</span><span>Ud.</span><span>Proveedor</span><span>Coste €</span><span></span></div>
    <div id="tv-bom">${filasBom()}</div>
    <datalist id="tv-comps">${D.comprables.map(c => `<option value="${esc(c.item_code)}">${esc(c.item_name)}</option>`).join('')}</datalist>
    <div class="bar" style="margin:8px 0 0"><button type="button" data-addb>+ Componente</button>${['ON LEVEL (equipo)', 'Albañil', 'Pintor', 'Montaje'].map(t => `<button type="button" data-rapido="${t}">+ ${t}</button>`).join('')}</div>
    <p class="lead" id="tv-bomres" style="margin:8px 0 0;font-size:13px">${resumen()}</p></fieldset>
   ${p ? `<p class="lead" style="margin:0">Código ${esc(p.item_code)} · ${enlaceErp('item/' + encodeURIComponent(p.item_code), 'artículo en ERPNext')}${p.bom ? ' · ' + enlaceErp('bom/' + encodeURIComponent(p.bom.name), p.bom.name) : ''}</p>` : ''}`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">${p ? 'Guardar cambios' : 'Crear producto'}</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f)); const foto = f.foto.files[0];
    const campos = { item_name: d.item_name.trim(), item_group: d.item_group, description: d.description || d.item_name, zona_catalogo: d.zona_catalogo, descuento_catalogo: +d.descuento_catalogo || 0,
      url_render: d.url_render || null, url_video: d.url_video || null, url_ficha: d.url_ficha || null, standard_rate: +d.precio, is_sales_item: f.is_sales_item.checked ? 1 : 0, mostrar_en_home: f.mostrar_en_home.checked ? 1 : 0 };
    let codigo = p?.item_code;
    if (p) await fijar('Item', codigo, campos);
    else {
      const pref = 'TV-' + (CFG.prefijos[d.item_group] || norm(d.item_group).slice(0, 3).toUpperCase());
      let n = D.productos.filter(x => x.item_code.startsWith(pref)).length + 1;
      while (D.productos.some(x => x.item_code === `${pref}-${String(n).padStart(2, '0')}`)) n++;
      codigo = `${pref}-${String(n).padStart(2, '0')}`;
      await crear({ doctype: 'Item', item_code: codigo, ...campos, stock_uom: 'Nos', is_stock_item: 0, is_purchase_item: 1, include_item_in_manufacturing: 0 });
    }
    if (p?.precioId) await fijar('Item Price', p.precioId, { price_list_rate: +d.precio });
    else await crear({ doctype: 'Item Price', item_code: codigo, price_list: CFG.tarifa, price_list_rate: +d.precio, currency: 'EUR' });
    if (foto) { const url = await subirArchivo(foto, 'Item', codigo, 'image'); await fijar('Item', codigo, { image: url }); }
    await guardarBom(codigo, p?.bom, bom.filter(l => l.comp && +l.qty > 0));
    await recargar();
    const n = await sincronizarHome().catch(e => { toast('Producto guardado, pero la home no se actualizó: ' + e.message, true); return 0; });
    if (n) pintar();
    toast(p ? 'Producto actualizado en ERPNext' : `Producto ${codigo} creado en ERPNext`);
  }, cajon => {
    const repintar = () => { $('#tv-bom', cajon).innerHTML = filasBom(); $('#tv-bomres', cajon).textContent = resumen($('form', cajon)); };
    cajon.addEventListener('input', e => {
      const fila = e.target.closest('.lb[data-i]');
      if (fila && e.target.dataset.b) { const l = bom[+fila.dataset.i], k = e.target.dataset.b; l[k] = e.target.value;
        if (k === 'comp' && D.costes[l.comp]) { l.coste = D.costes[l.comp].price_list_rate; const prevProv = (D.productos.flatMap(x => x.bom?.lineas || []).find(x => x.item_code === l.comp) || {}).proveedor; if (prevProv && !l.prov) l.prov = prevProv; repintar(); } }
      $('#tv-bomres', cajon).textContent = resumen($('form', cajon));
    });
    cajon.addEventListener('change', e => {
      if (e.target.dataset.b === 'comp') repintar();
      const f = $('form', cajon);
      if (e.target.name === 'mostrar_en_home' && e.target.checked && !f.is_sales_item.checked) { f.is_sales_item.checked = true; toast('Para mostrarlo en la home tiene que venderse: he marcado también «Se vende».'); }
      if (e.target.name === 'is_sales_item' && !e.target.checked && f.mostrar_en_home.checked) { f.mostrar_en_home.checked = false; toast('Si no se vende, no puede estar en la home: lo he quitado de la home.'); }
    });
    cajon.addEventListener('click', e => {
      if (e.target.matches('[data-addb]')) { bom.push({ comp: '', qty: 1, prov: '', coste: 0 }); repintar(); }
      else if (e.target.dataset.qb) { bom.splice(+e.target.dataset.qb, 1); repintar(); }
      else if (e.target.dataset.rapido) {
        const R = { 'ON LEVEL (equipo)': ['', CFG.proveedorFabrica], 'Albañil': ['OLQ-ALB', 'Albañilería Demo SL'], 'Pintor': ['TV-SRV-PINT', 'Pinturas Demo SL'], 'Montaje': ['OLQ-MONT', 'Montajes Demo SL'] }[e.target.dataset.rapido];
        bom.push({ comp: R[0], qty: 1, prov: R[1], coste: D.costes[R[0]]?.price_list_rate || 0 }); repintar();
      }
    });
  });
}
async function guardarBom(codigo, actual, lineas) {
  const firma = ls => JSON.stringify(ls.map(l => [l.comp ?? l.item_code, +(l.qty), l.prov ?? l.proveedor ?? '', +(l.coste ?? l.rate)]));
  if (firma(lineas) === firma(actual?.lineas || [])) return;
  // componentes nuevos y costes en la tarifa de compras
  for (const l of lineas) {
    let item = D.comprables.find(x => x.item_code === l.comp) || D.productos.find(x => x.item_code === l.comp);
    if (!item) {
      const n = (D.comprables.filter(x => x.item_code.startsWith('TV-CMP-')).length + 1);
      const nuevo = await crear({ doctype: 'Item', item_code: `TV-CMP-${String(n).padStart(3, '0')}`, item_name: l.comp.slice(0, 140), item_group: 'Services', stock_uom: 'Nos', is_stock_item: 0, is_sales_item: 0, is_purchase_item: 1 });
      D.comprables.push(nuevo); l.comp = nuevo.item_code;
    }
    if (!D.comprables.some(x => x.item_code === l.comp)) await fijar('Item', l.comp, { is_purchase_item: 1 }).catch(() => {});
    const c = D.costes[l.comp];
    if (c && +c.price_list_rate !== +l.coste) await fijar('Item Price', c.name, { price_list_rate: +l.coste });
    else if (!c) D.costes[l.comp] = await crear({ doctype: 'Item Price', item_code: l.comp, price_list: CFG.tarifaCostes, price_list_rate: +l.coste || 0, currency: 'EUR' });
  }
  if (!lineas.length) { if (actual) await fijar('BOM', actual.name, { is_active: 0, is_default: 0 }); return; }
  const b = await crear({ doctype: 'BOM', item: codigo, company: CFG.empresa, quantity: 1, is_active: 1, is_default: 1, currency: 'EUR', rm_cost_as_per: 'Price List', buying_price_list: CFG.tarifaCostes,
    set_rate_of_sub_assembly_item_based_on_bom: 0, with_operations: 0, items: lineas.map(l => ({ item_code: l.comp, qty: +l.qty, proveedor: l.prov || CFG.proveedorFabrica })) });
  await validar(b);
}

// ---------------------------------------------------------------- LEADS Y OPORTUNIDADES
const ETAPAS = ['Nuevo lead', 'Contactado', 'Visita técnica', 'Presupuesto enviado', 'Negociación', 'Ganado'];
function embudo() {
  const r = [], EL = { Lead: 'Nuevo lead', Open: 'Contactado', Replied: 'Contactado', Interested: 'Contactado' };
  const V = D.visitas || [];
  D.leads.forEach(l => { if (EL[l.status] && !V.some(v => v.lead === l.name)) r.push({ id: l.name, tipo: 'Lead', ruta: 'lead', cliente: l.company_name || l.lead_name, contacto: l.lead_name, etapa: EL[l.status], importe: 0, origen: l.utm_source }); });
  V.filter(v => v.estado !== 'Cancelada' && !v.oferta).forEach(v => r.push({ id: v.name, tipo: 'Visita · ' + estadoVisita(v).toLowerCase(), ruta: 'tv-visita', cliente: v.nombre, etapa: 'Visita técnica', importe: 0, origen: v.origen, visita: true }));
  D.opps.forEach(o => { if (['Open', 'Replied', 'Quotation'].includes(o.status)) r.push({ id: o.name, tipo: 'Oportunidad', ruta: 'opportunity', cliente: o.customer_name || o.party_name, etapa: o.sales_stage || 'Contactado', importe: o.opportunity_amount || 0, prob: o.probability }); });
  D.ofertas.forEach(q => { const e = q.docstatus === 0 || q.status === 'Open' ? 'Presupuesto enviado' : q.status === 'Ordered' ? 'Ganado' : null; if (e) r.push({ id: q.name, tipo: 'Oferta', ruta: 'quotation', cliente: q.customer_name || q.party_name, etapa: e, importe: q.net_total }); });
  return r;
}
function vLeads() {
  const E = embudo(), abiertos = E.filter(x => x.etapa !== 'Ganado');
  return `<h1>Leads y oportunidades</h1><p class="lead">${abiertos.length} abiertos · ${eur(abiertos.reduce((s, x) => s + x.importe, 0))} en juego. Los leads y oportunidades viven en el CRM de ERPNext.</p>
  <div class="bar"><button class="pri" data-act="nuevo-lead">+ Nuevo lead</button><a class="btn" href="${erp('lead')}" target="_blank" rel="noopener">Leads en ERPNext ↗</a><a class="btn" href="${erp('opportunity')}" target="_blank" rel="noopener">Oportunidades ↗</a></div>
  ${''}<div class="kanban">${ETAPAS.map(et => { const c = E.filter(x => x.etapa === et); return `<div class="col"><h4><span>${et}</span><span>${c.length}</span></h4>${c.map(x => `<div class="kc"><b>${esc(sinDemo(x.cliente))}</b><small>${x.tipo} · ${enlaceErp(x.ruta + '/' + encodeURIComponent(x.id), x.id)}</small>${x.importe ? `<div>${eur(x.importe)}${x.prob ? ' · ' + x.prob + ' %' : ''}</div>` : ''}${x.origen ? `<small>Origen: ${esc(x.origen)}</small>` : ''}${x.visita ? `<div style="margin-top:6px"><button class="lnk" data-visita="${esc(x.id)}" data-v="visitas">Ver visita</button></div>` : ''}</div>`).join('') || '<small class="vacio">—</small>'}</div>`; }).join('')}</div>
  ${tablaLeads()}`;
}
function formLead(previo = {}) { formVisita({ ...previo, titulo: 'Nuevo lead y su visita' }); }
function tablaLeads() {
  const X = expedientes();
  return `<h2 style="margin-top:22px">Todos los leads</h2><table><tr><th>Lead</th><th>Origen</th><th>Fase del expediente</th><th>Estado en ERPNext</th><th>Visita / oferta / pedido</th></tr>${D.leads.map(l => { const e = X.find(x => x.v.lead === l.name);
    return `<tr><td><b>${esc(sinDemo(l.company_name || l.lead_name))}</b>${l.company_name && l.lead_name ? `<br><small>${esc(sinDemo(l.lead_name))}</small>` : ''}<br><small>${erpDoc('Lead', l.name)}</small></td><td>${esc(l.utm_source || '—')}</td>
     <td>${e ? `<button class="lnk" data-exp="${esc(e.v.name)}">${esc(e.etapa)}</button>` : '—'}</td>
     <td><select data-leadst="${esc(l.name)}" style="max-width:190px">${Object.entries(ESTADO_LEAD).map(([k, v]) => `<option value="${k}" ${l.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
     <td><small>${e ? [erpDoc('TV Visita', e.v.name), e.q ? erpDoc('Quotation', e.q.name) : '', e.so ? erpDoc('Sales Order', e.so.name) : ''].filter(Boolean).join(' · ') : ''}</small></td></tr>`; }).join('')}</table>`;
}
function vProyectos() {
  const F = st.fprj || 'Open', ps = D.proyectos.filter(p => !F || p.status === F);
  return `<h1>Proyectos</h1><p class="lead">Cada obra es un proyecto en ERPNext con su Gantt, compras, partes y contabilidad. Ciérralo cuando esté entregado, cobrado y legalizado.</p>
  <div class="bar">${[['Open', 'Abiertos'], ['Completed', 'Terminados'], ['Cancelled', 'Cancelados'], ['', 'Todos']].map(([k, t]) => `<button data-fprj="${k}" class="${F === k ? 'on' : ''}">${t} (${D.proyectos.filter(p => !k || p.status === k).length})</button>`).join('')}<a class="btn" href="/desk/project?company=${encodeURIComponent(CFG.empresa)}" target="_blank" rel="noopener">Proyectos en ERPNext ↗</a></div>
  <table><tr><th>Proyecto</th><th>Estado</th><th class="n">Avance</th><th>Fechas</th><th class="n">Venta</th><th class="n">Margen al cierre</th><th></th></tr>${ps.map(p => { const r = p.sales_order ? rentabilidad(p) : null, v = (D.visitas || []).find(x => x.oferta && D.ofertas.find(o => o.name === x.oferta)?.pedido === p.sales_order);
    return `<tr><td><b>${esc(sinDemo(p.customer || p.project_name))}</b><br><small>${erpDoc('Project', p.name)}${p.sales_order ? ' · ' + erpDoc('Sales Order', p.sales_order) : ''}${v ? ` · <button class="lnk" data-exp="${esc(v.name)}">expediente</button>` : ''}</small></td><td>${tagDoc(ESTADO_PRJ[p.status] || p.status, p.status === 'Cancelled' ? 2 : 1)}</td>
     <td class="n">${Math.round(p.percent_complete || 0)} %</td><td><small>${fmt(p.expected_start_date)} → ${fmt(p.expected_end_date)}</small></td><td class="n">${r ? eur(r.T.venta) : '—'}</td><td class="n">${r ? `${eur(r.T.venta - r.T.cierre)}<br><small>${pctM(r.T.venta - r.T.cierre, r.T.venta)}</small>` : '—'}</td>
     <td class="n" style="white-space:nowrap">${r ? `<button class="lnk" data-v="rentabilidad" data-rentp="${esc(p.name)}">rentabilidad</button> ` : ''}${p.status === 'Open' ? `<button data-cerrarprj="${esc(p.name)}|Completed">Terminar</button>` : `<button data-cerrarprj="${esc(p.name)}|Open">Reabrir</button>`}</td></tr>`; }).join('')}</table>`;
}

// ---------------------------------------------------------------- EXPEDIENTES (lead → visita → oferta → firma → obra y cobros)
// Un expediente = una visita técnica y todo lo que cuelga de ella. No hay documento nuevo en ERPNext: se compone de los enlaces.
const FASES = ['Lead', 'Visita', 'Oferta', 'Firma', 'Obra y cobros', 'Cerrado'];
const diasDesde = f => f ? Math.max(0, Math.round((HOY - pd(String(f).slice(0, 10))) / 864e5)) : 0;
function plazosCobro(so) {
  if (!so) return [];
  let acum = 0;
  return [...so.plazos].sort((a, b) => (a.due_date || '').localeCompare(b.due_date || '')).map(p => { acum += p.payment_amount || 0; const cobrado = so.cobrado + 0.5 >= acum;
    const pe = (so.cobros || []).find(c => c.tv_hito === p.name), factura = (D.facturas || []).find(f => f.tv_hito === p.name);
    const estado = pe?.docstatus === 1 || (!pe && cobrado) ? 'Cobrado' : pe ? 'Por validar' : so.reserva ? 'Reserva' : p.due_date && p.due_date < hoy ? 'Vencido' : 'Pendiente';
    return { ...p, so, pe, factura, estado }; });
}
function expedientes() {
  return (D.visitas || []).map(v => {
    const q = v.oferta && D.ofertas.find(o => o.name === v.oferta), so = q?.pedido && D.pedidos.find(x => x.name === q.pedido), pr = so && D.proyectos.find(p => p.sales_order === so.name);
    const plazos = plazosCobro(so), pendiente = so ? Math.max(0, so.grand_total - so.cobrado) : 0;
    const e = { v, q, so, pr, plazos, pendiente, nombre: sinDemo(q?.customer_name || v.nombre), importe: q?.grand_total || 0, origen: v.origen, alerta: '' };
    if (v.estado === 'Cancelada' || (q && ['Lost', 'Expired'].includes(q.status))) Object.assign(e, { etapa: 'Perdido', desde: v.modified || v.creation, sig: null });
    else if (!q && v.estado === 'Pendiente de agendar') Object.assign(e, { etapa: 'Lead', desde: v.creation, sig: ['Agendar visita', 'visagendar', v.name], alerta: diasDesde(v.creation) > 2 ? `Sin agendar desde hace ${diasDesde(v.creation)} días` : '' });
    else if (!q && v.estado === 'Agendada') Object.assign(e, { etapa: 'Visita', desde: v.fecha, sig: ['Hacer el presupuesto en la visita', 'configurar', v.name], alerta: v.fecha && v.fecha.slice(0, 10) < hoy ? 'La visita ya pasó: márcala realizada' : '' });
    else if (!q) Object.assign(e, { etapa: 'Visita', desde: v.fecha || v.modified, sig: ['Hacer el presupuesto', 'configurar', v.name], alerta: diasDesde(v.fecha) > 3 ? `Visita hecha hace ${diasDesde(v.fecha)} días sin oferta` : '' });
    else if (q.docstatus === 0) Object.assign(e, { etapa: 'Oferta', desde: q.modified, sig: ['Revisar y validar la oferta', 'editar-of', q.name], alerta: diasDesde(q.modified) > 3 ? `Borrador sin validar desde hace ${diasDesde(q.modified)} días` : '' });
    else if (q.status === 'Open' && q.estado_firma === 'Firmada') Object.assign(e, { etapa: 'Firma', desde: q.fecha_firma, sig: ['Firmada → crear pedido y plan', 'aceptar', q.name], alerta: 'Firmada: falta crear el pedido' });
    else if (q.status === 'Open' && q.estado_firma === 'Enviada para firma') Object.assign(e, { etapa: 'Firma', desde: q.modified, sig: ['Reenviar enlace de firma', 'firmaremota', q.name], alerta: diasDesde(q.modified) > 3 ? `Enlace de firma sin firmar desde hace ${diasDesde(q.modified)} días` : '' });
    else if (q.status === 'Open') Object.assign(e, { etapa: 'Firma', desde: q.transaction_date, sig: ['Firmar con el cliente', 'firmar', q.name], alerta: diasDesde(q.transaction_date) > 7 ? `Oferta enviada hace ${diasDesde(q.transaction_date)} días sin firmar` : '' });
    else if (so && pendiente > 0.5) { const venc = plazos.filter(p => p.estado === 'Vencido'), sigP = plazos.find(p => p.estado !== 'Cobrado');
      const sig = sigP?.estado === 'Por validar' ? ['Validar el cobro: ' + (sigP.description || sigP.payment_term || 'hito'), 'validarcobro', sigP.pe.name]
        : !pr && sigP ? ['Registrar cobro del anticipo', 'cobro', so.name + '|' + sigP.name] : pr ? ['Ver la obra en el Gantt', 'irgantt', pr.name] : null;
      Object.assign(e, { etapa: 'Obra y cobros', desde: so.transaction_date, sig, alerta: venc.length ? `Cobro vencido: ${eur(venc.reduce((s, p) => s + p.payment_amount, 0))}` : '' }); }
    else Object.assign(e, { etapa: so ? 'Cerrado' : 'Obra y cobros', desde: so?.transaction_date || q.modified, sig: null });
    e.dias = diasDesde(e.desde);
    return e;
  });
}
const botonSig = (e, cls = 'pri') => e.sig ? `<button class="${cls}" data-${e.sig[1]}="${esc(e.sig[2])}">${esc(e.sig[0])}</button>` : '';
const nombreHito = p => p.description || p.payment_term || 'Hito';
function vClientes() {
  const X = expedientes(), O = st.origenCli || '', B = norm(st.buscaCli || ''), ver = st.verCerrados;
  const pasa = e => (!O || e.origen === O) && (!B || norm([e.nombre, e.v.poblacion, e.v.telefono, e.v.email, e.q?.name].join(' ')).includes(B));
  const cols = [...FASES.slice(0, ver ? 6 : 5), ...(ver ? ['Perdido'] : [])];
  const xs = X.filter(pasa), tot = et => xs.filter(e => e.etapa === et);
  return `<h1>Clientes</h1><p class="lead">Cada tarjeta es un expediente: un cliente y su obra, desde que entra como lead hasta que está cobrado. Ábrelo para ver todo junto y el siguiente paso. En rojo, lo que está atascado.</p>
  <div class="bar"><button class="pri" data-act="nueva-visita">+ Nuevo cliente (lead y visita)</button><input data-buscacli placeholder="Buscar nombre, teléfono, población, oferta" value="${esc(st.buscaCli || '')}" style="max-width:260px">
   <select data-origencli style="max-width:200px"><option value="">Todos los orígenes</option>${ORIGENES.map(o => `<option ${O === o ? 'selected' : ''}>${o}</option>`).join('')}</select>
   <button data-vercerrados class="${ver ? 'on' : ''}">${ver ? 'Ocultar' : 'Ver'} cerrados y perdidos</button></div>
  <div class="kan" style="grid-template-columns:repeat(${cols.length},minmax(190px,1fr))">${cols.map(et => { const c = tot(et).sort((a, b) => (b.alerta ? 1 : 0) - (a.alerta ? 1 : 0) || b.dias - a.dias); const imp = c.reduce((s, e) => s + (e.etapa === 'Obra y cobros' ? e.pendiente : e.importe), 0);
    return `<div class="kcol"><h3><span>${et} · ${c.length}</span><span>${imp ? eur(imp) : ''}</span></h3>${c.map(e => `<button class="kcard ${e.alerta ? 'alerta' : ''}" data-exp="${esc(e.v.name)}"><b>${esc(e.nombre)}</b><small>${esc(e.origen)}${e.v.poblacion ? ' · ' + esc(e.v.poblacion) : ''}${e.importe ? ' · ' + eur(e.importe) : ''}</small><small>${e.alerta ? `<span style="color:var(--red)">${esc(e.alerta)}</span>` : e.sig ? '→ ' + esc(e.sig[0]) : e.etapa}${e.dias ? ` · ${e.dias} d` : ''}</small></button>`).join('') || '<p class="vacio" style="font-size:12px">—</p>'}</div>`; }).join('')}</div>
`;
}
function vExpediente() {
  const e = expedientes().find(x => x.v.name === st.exp);
  if (!e) return `<p class="vacio">No encuentro ese expediente. <button class="lnk" data-v="clientes">Volver a clientes</button></p>`;
  const { v, q, so, pr } = e, i = FASES.indexOf(e.etapa);
  const lead = v.lead && D.leads.find(l => l.name === v.lead), sol = v.solicitud && (D.solicitudes || []).find(x => x.name === v.solicitud);
  const facturas = so ? (D.facturas || []).filter(f => f.customer === so.customer) : [];
  return `<p style="margin:0 0 6px"><button class="lnk" data-v="clientes">← Clientes</button></p>
  <div class="bar" style="justify-content:space-between;margin:0"><h1 style="margin:0">${esc(e.nombre)}</h1><span class="tag ${e.etapa === 'Perdido' ? 'red' : e.etapa === 'Cerrado' ? 'ok' : ''}">${esc(e.etapa)}</span></div>
  <p class="lead" style="margin:4px 0 0">Origen <b>${esc(v.origen)}</b>${v.utm_campaign ? ' · campaña ' + esc(v.utm_campaign) : ''} · entró el ${fmt(v.creation, { day: 'numeric', month: 'long', year: 'numeric' })}${v.telefono ? ` · <a href="tel:${esc(v.telefono)}">${esc(v.telefono)}</a>` : ''}${v.email ? ` · <a href="mailto:${esc(v.email)}">${esc(v.email)}</a>` : ''}</p>
  <div class="pasos seis">${FASES.map((n, k) => `<div class="paso ${e.etapa === 'Perdido' ? '' : k < i ? 'ok' : k === i ? 'act' : ''}">${k + 1}. ${n}</div>`).join('')}</div>
  ${e.sig || e.alerta ? `<div class="sig"><b>Siguiente paso</b>${botonSig(e)}${e.alerta ? `<span style="color:var(--red)">${esc(e.alerta)}</span>` : ''}</div>` : ''}
  <details class="sec" ${['Lead', 'Visita'].includes(e.etapa) || !q ? 'open' : ''}><summary>1 · Lead y visita técnica</summary>
   <p class="lead" style="margin:6px 0">${lead ? `Lead ${enlaceErp('lead/' + encodeURIComponent(lead.name), lead.name)}` : 'Sin lead'}${sol ? ` · solicitud web ${esc(sol.name)} (${esc(sol.tipo)})${sol.notas ? ': ' + esc(sol.notas) : ''}` : ''}</p>
   ${detalleVisita(v)}</details>
  ${q ? `<details class="sec" ${['Oferta', 'Firma'].includes(e.etapa) ? 'open' : ''}><summary>2 · Oferta y firma · ${esc(q.name)} · ${eur(q.grand_total)}</summary>${detalleOferta(q)}</details>` : `<details class="sec"><summary style="color:var(--mut)">2 · Oferta y firma · pendiente</summary><p class="vacio">La oferta se prepara cuando la visita está realizada.</p></details>`}
  ${so ? `<details class="sec" ${['Obra y cobros', 'Cerrado'].includes(e.etapa) ? 'open' : ''}><summary>3 · Obra y cobros · ${esc(so.name)}</summary>
   ${pr && e.plazos[0]?.pe?.docstatus === 1 ? `<p class="lead" style="margin:0;font-size:13px">▶ Producción lanzada al validar el anticipo ${enlaceErp('payment-entry/' + encodeURIComponent(e.plazos[0].pe.name), e.plazos[0].pe.name)} (${esc(e.plazos[0].pe.mode_of_payment || '')}, ${fmt(e.plazos[0].pe.posting_date)}): proyecto, ${pr.compras.length} pedido(s) de compra${pr.compras.some(po => po.orden_fabricacion) ? ' y orden de fabricación en ON LEVEL ' + pr.compras.filter(po => po.orden_fabricacion).map(po => esc(po.orden_fabricacion)).join(', ') : ''}.</p>` : so && !pr ? '<p class="lead" style="margin:0;font-size:13px">⏸ La producción se lanza al validar el cobro del anticipo del 50 %.</p>' : ''}
   ${pr ? `<p>Obra ${enlaceErp('project/' + encodeURIComponent(pr.name), pr.name)} · ${Math.round(pr.percent_complete || 0)} % · ${fmt(pr.expected_start_date)} → ${fmt(pr.expected_end_date)} <button data-irgantt="${esc(pr.name)}">Ver en el Gantt</button></p>
    <table><tr><th>Fase</th><th>Fechas</th><th>Estado</th></tr>${pr.tareas.slice().sort((a, b) => (a.exp_start_date || '').localeCompare(b.exp_start_date || '')).map(t => `<tr><td>${esc(t.subject)}</td><td>${fmt(t.exp_start_date)} → ${fmt(t.exp_end_date)}</td><td>${esc(t.status)}</td></tr>`).join('')}</table>` : '<p class="vacio">Sin proyecto todavía.</p>'}
   <h3 style="margin-top:14px">Cobros por hito</h3><table><tr><th>Hito</th><th>Vence</th><th class="n">Importe</th><th>Estado</th><th></th></tr>${e.plazos.map(p => filaHito(p)).join('')}
    <tr><td colspan="2" class="n">Cobrado</td><td class="n">${eur(so.cobrado)}</td><td>pendiente ${eur(e.pendiente)}</td></tr></table>
   ${pr ? bloqueNotas(pr) : ''}
   ${pr && puede('costes') ? bloqueCompras(pr) : ''}
   ${facturas.length ? `<h3 style="margin-top:14px">Facturas de venta</h3><table><tr><th>Factura</th><th>Fecha</th><th class="n">Total</th><th>Estado</th><th></th></tr>${facturas.map(f => filaFactura(f)).join('')}</table>` : ''}
  </details>` : ''}`;
}
function tareasHoy() {
  return expedientes().filter(e => e.sig && e.etapa !== 'Perdido').map(e => ({ e, hoyMismo: e.v.estado === 'Agendada' && (e.v.fecha || '').slice(0, 10) === hoy }))
    .sort((a, b) => (b.hoyMismo - a.hoyMismo) || ((b.e.alerta ? 1 : 0) - (a.e.alerta ? 1 : 0)) || b.e.dias - a.e.dias);
}
function bloqueHoy() {
  const T = tareasHoy(), X = expedientes(), urg = T.filter(t => t.hoyMismo || t.e.alerta);
  return `<div class="kpis cinco">${FASES.slice(0, 5).map(et => { const c = X.filter(e => e.etapa === et); return `<div class="kpi" data-v="clientes" role="link" tabindex="0" style="cursor:pointer" title="Ver en Clientes"><small>${et}</small><b${c.filter(e => e.alerta).length ? ' style="color:var(--red)"' : ''}>${c.length}</b><span>${c.filter(e => e.alerta).length ? `${c.filter(e => e.alerta).length} atascado(s)` : 'al día'}</span></div>`; }).join('')}</div>
  <h2>Qué hay que hacer</h2>${T.length ? `<table>${(urg.length ? urg : T).slice(0, 10).map(({ e, hoyMismo }) => `<tr><td style="width:34%"><button class="lnk" data-exp="${esc(e.v.name)}"><b>${esc(e.nombre)}</b></button><br><small>${esc(e.etapa)} · ${esc(e.origen)}</small></td><td>${hoyMismo ? `<b>Visita hoy ${fmtHora(e.v.fecha).split(', ').pop()}</b>` : e.alerta ? `<span style="color:var(--red)">${esc(e.alerta)}</span>` : `${e.dias} d en esta fase`}</td><td class="n">${botonSig(e, '')}</td></tr>`).join('')}</table>
  ${urg.length && T.length > urg.length ? `<p class="lead" style="font-size:13px">Y ${T.length - urg.length} expediente(s) más al día. <button class="lnk" data-v="clientes">Ver todos</button></p>` : ''}` : '<p class="vacio">Nada pendiente.</p>'}`;
}
function vFacturacion() {
  const P = D.pedidos.flatMap(so => plazosCobro(so)), F = st.filtroFac || 'pendientes';
  const expDe = so => { const q = D.ofertas.find(o => o.pedido === so.name); return q && (D.visitas || []).find(v => v.oferta === q.name); };
  const xs = P.filter(p => F === 'todos' || (F === 'validar' ? p.estado === 'Por validar' : F === 'vencidos' ? p.estado === 'Vencido' : F === 'cobrados' ? p.estado === 'Cobrado' : p.estado !== 'Cobrado')).sort((a, b) => (a.due_date || '').localeCompare(b.due_date || ''));
  const suma = fn => P.filter(fn).reduce((s, p) => s + (p.payment_amount || 0), 0);
  const borr = (D.facturas || []).filter(f => f.docstatus === 0), pendFac = (D.facturas || []).filter(f => f.docstatus === 1 && f.outstanding_amount > 0.5);
  const M = st.facModo || 'pedido', modos = `<div class="bar">${[['pedido', 'Por pedido: qué facturar'], ['hito', 'Por hito: cobros']].map(([k, t]) => `<button data-facmodo="${k}" class="${M === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  if (M === 'pedido') return `<h1>Facturación</h1><p class="lead">Un pedido por fila con sus tres hitos: firma, inicio y fin del montaje (por defecto 50 / 90 / 100 % acumulado). Las fechas de montaje salen del tablero. Primero lo vencido (más de ${PARAM().reclamar} días), luego lo que toca hoy.</p>${modos}${bloqueFacturacionPedidos()}${avisosAdministracion()}`;
  return `<h1>Facturación</h1><p class="lead">Cobros por hito de todos los pedidos (50 % al firmar, 40 % al empezar el montaje, 10 % al acabarlo, salvo que el pedido tenga otros %) y facturas. Las facturas se quedan en borrador hasta confirmar IVA y VeriFactu con la asesoría.</p>${modos}
  <div class="kpis"><div class="kpi"><small>Vencido sin cobrar</small><b style="color:var(--red)">${eur(suma(p => p.estado === 'Vencido'))}</b><span>${P.filter(p => p.estado === 'Vencido').length} hito(s)</span></div>
   <div class="kpi"><small>Pendiente por vencer</small><b>${eur(suma(p => p.estado === 'Pendiente'))}</b><span>${P.filter(p => p.estado === 'Pendiente').length} hito(s)</span></div>
   <div class="kpi"><small>Cobrado</small><b>${eur(D.pedidos.reduce((s, so) => s + so.cobrado, 0))}</b><span>${D.pedidos.length} pedido(s)</span></div>
   <div class="kpi"><small>Facturas</small><b>${borr.length}</b><span>en borrador · ${pendFac.length} emitida(s) pendiente(s) de cobro</span></div></div>
  <div class="bar">${[['pendientes', 'Por cobrar'], ['validar', 'Por validar'], ['vencidos', 'Vencidos'], ['cobrados', 'Cobrados'], ['todos', 'Todos']].map(([k, t]) => `<button data-ffac="${k}" class="${F === k ? 'on' : ''}">${t}</button>`).join('')}</div>
  ${xs.length ? `<table><tr><th>Cliente</th><th>Hito y factura</th><th>Vence</th><th class="n">Importe</th><th>Estado</th><th></th></tr>${xs.map(p => { const v = expDe(p.so); return filaHito(p).replace('<tr>', `<tr><td>${v ? `<button class="lnk" data-exp="${esc(v.name)}">${esc(sinDemo(p.so.customer))}</button>` : esc(sinDemo(p.so.customer))}<br><small>${enlaceErp('sales-order/' + encodeURIComponent(p.so.name), p.so.name)}</small></td>`); }).join('')}</table>` : '<p class="vacio">Nada en este filtro.</p>'}
  ${(D.facturas || []).length ? `<h2>Facturas de venta</h2><div class="bar">${[['', 'Todas'], ['0', 'Borrador'], ['1', 'Confirmadas']].map(([k, t]) => `<button data-ffacv="${k}" class="${(st.ffacv || '') === k ? 'on' : ''}">${t} (${D.facturas.filter(f => k === '' || String(f.docstatus) === k).length})</button>`).join('')}<a class="btn" href="/desk/sales-invoice?company=${encodeURIComponent(CFG.empresa)}" target="_blank" rel="noopener">Facturas en ERPNext ↗</a></div>
   ${borr.length && puede('finanzas') ? `<div class="bar"><button data-act="selfac-todas">Seleccionar las ${borr.length} en borrador</button><button class="pri" data-act="confirmar-sel" ${(st.selFac || []).length ? '' : 'disabled'}>Confirmar seleccionadas (${(st.selFac || []).length})</button><small style="color:var(--mut)">o cambia el estado de cada una en su fila</small></div>` : ''}
   <table><tr><th>Factura</th><th>Cliente</th><th>Fecha</th><th class="n">Total</th><th>Estado</th><th></th></tr>${D.facturas.filter(f => !st.ffacv || String(f.docstatus) === st.ffacv).slice(0, 60).map(f => filaFactura(f, true)).join('')}</table>` : ''}`;
}
function vCaptacion() {
  return `<h1>Captación y CAC</h1><p class="lead">De dónde llegan los clientes, cuánto cuesta captarlos y cuánto venden por canal.</p>
  <div class="bar">${[['dia', 'Día'], ['mes', 'Mes'], ['ytd', 'YTD']].map(([k, t]) => `<button data-per="${k}" class="${st.periodo === k ? 'on' : ''}">${t}</button>`).join('')}</div>${bloqueCAC()}`;
}

// ---------------------------------------------------------------- VISITAS TÉCNICAS (lead → visita → oferta)
const ORIGENES = ['Web', 'Email', 'Teléfono', 'WhatsApp', 'Manual', 'Distribuidor ON LEVEL', 'Recomendación'];
function origenDeLead(l) {
  const u = norm(l.utm_source);
  if (!u) return 'Manual';
  if (/mail/.test(u)) return 'Email'; if (/telef|llamad|phone/.test(u)) return 'Teléfono'; if (/whats/.test(u)) return 'WhatsApp';
  if (/distrib|on level/.test(u)) return 'Distribuidor ON LEVEL'; if (/recomend|referenc/.test(u)) return 'Recomendación';
  if (/web|google|meta|facebook|instagram|bing|linkedin|cpc|catalogo/.test(u)) return 'Web';
  return 'Manual';
}
const estadoVisita = v => v.estado === 'Realizada' && !v.oferta ? 'Realizada · sin oferta' : v.oferta ? 'Con oferta' : v.estado;
const CLS_VIS = { 'Pendiente de agendar': 'red', 'Agendada': '', 'Realizada · sin oferta': 'red', 'Con oferta': 'ok', 'Cancelada': 'mut' };
const fmtHora = f => f ? new Date(String(f).replace(' ', 'T')).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'sin fecha';
const ahoraHHMM = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${iso(d)} ${z(d.getHours())}:${z(d.getMinutes())}:00`; };
async function conciliarVisitas() {
  // Garantiza el circuito: toda solicitud de visita de la web y todo lead (email, teléfono, manual…) tienen su visita técnica.
  let n = 0; const V = D.visitas || [], conVisita = new Set(V.map(v => v.lead).filter(Boolean));
  for (const sol of (D.solicitudes || []).filter(x => ['Visita', 'Oferta'].includes(x.tipo) && !['Descartada', 'Convertida'].includes(x.estado) && !x.oferta && !V.some(v => v.solicitud === x.name))) {
    const h = (D.home || []).find(y => y.name === sol.producto);
    const clave = v => String(v || '').replace(/\D/g, '').slice(-9);
    let lead = D.leads.find(l => (sol.telefono && clave(l.mobile_no) === clave(sol.telefono)) || (sol.email && l.email_id === sol.email));
    if (!lead) { const utm = await asegurarUTM(sol); lead = await crear({ doctype: 'Lead', ...utm, lead_name: sol.nombre, mobile_no: sol.telefono || null, email_id: sol.email || null, city: sol.poblacion || null, company: CFG.empresa, status: 'Lead' }).catch(() => null); if (lead) D.leads.push(lead); }
    await crear({ doctype: 'TV Visita', estado: 'Pendiente de agendar', origen: 'Web', nombre: sol.nombre, telefono: sol.telefono, email: sol.email, direccion: sol.direccion, poblacion: sol.poblacion, producto: h?.item || null,
      notas: [sol.fecha_preferida ? 'Fecha preferida: ' + fmt(sol.fecha_preferida, { weekday: 'long', day: 'numeric', month: 'long' }) : '', sol.notas].filter(Boolean).join('\n') || null, lead: lead?.name || null, solicitud: sol.name, utm_source: sol.utm_source || null, utm_campaign: sol.utm_campaign || null });
    if (lead) conVisita.add(lead.name);
    await fijar('TV Solicitud', sol.name, { estado: 'En curso' }); n++;
  }
  for (const l of D.leads.filter(l => !['Do Not Contact', 'Converted'].includes(l.status) && !conVisita.has(l.name))) {
    const q = (D.ofertas || []).find(o => o.party_name === l.name || [l.company_name, l.lead_name].filter(Boolean).some(x => norm(sinDemo(x)) === norm(sinDemo(o.customer_name || o.party_name))));
    if (q && V.some(v => v.oferta === q.name)) continue;
    await crear({ doctype: 'TV Visita', estado: q ? 'Realizada' : 'Pendiente de agendar', oferta: q?.name || null, cliente: q && q.quotation_to !== 'Lead' ? q.party_name : null, fecha: q ? (q.transaction_date + ' 10:00:00') : null, origen: origenDeLead(l), nombre: l.company_name || l.lead_name, telefono: l.mobile_no || null, email: l.email_id || null, poblacion: l.city || null, lead: l.name, utm_source: l.utm_source || null, utm_campaign: l.utm_campaign || null }).catch(() => null);
    n++;
  }
  // Ofertas que ya existían sin visita: se registra la visita como realizada para cerrar el circuito.
  const V2 = await lista('TV Visita', ['name', 'oferta'], [], null, 2000).catch(() => V);
  for (const q of (D.ofertas || []).filter(o => o.docstatus !== 2 && !V2.some(v => v.oferta === o.name))) {
    const sol = (D.solicitudes || []).find(x => x.oferta === q.name);
    await crear({ doctype: 'TV Visita', estado: 'Realizada', solicitud: sol?.name || null, origen: sol ? 'Web' : q.utm_source ? origenDeLead({ utm_source: q.utm_source }) : 'Manual', fecha: (q.transaction_date || hoy) + ' 10:00:00', nombre: q.customer_name || q.party_name, cliente: q.quotation_to === 'Lead' ? null : q.party_name, lead: q.quotation_to === 'Lead' ? q.party_name : null, oferta: q.name, direccion: q.direccion_obra || null, poblacion: q.poblacion_obra || null, resultado: 'Registrada a posteriori: la oferta ya existía antes del circuito de visitas.', utm_source: q.utm_source || null }).catch(() => null);
    n++;
  }
  return n;
}
function vVisitas() {
  const V = (D.visitas || []), F = st.filtroVis || 'abiertas', O = st.origenVis || '';
  const pasa = v => (!O || v.origen === O) && ({ abiertas: !['Cancelada'].includes(v.estado) && !v.oferta, pendientes: v.estado === 'Pendiente de agendar', agendadas: v.estado === 'Agendada', sinoferta: v.estado === 'Realizada' && !v.oferta, conoferta: !!v.oferta, canceladas: v.estado === 'Cancelada', todas: true })[F];
  const xs = V.filter(pasa).sort((a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999')), sel = xs.find(v => v.name === st.visita) || xs[0];
  const cuenta = k => V.filter(v => (!O || v.origen === O) && ({ abiertas: v.estado !== 'Cancelada' && !v.oferta, pendientes: v.estado === 'Pendiente de agendar', agendadas: v.estado === 'Agendada', sinoferta: v.estado === 'Realizada' && !v.oferta, conoferta: !!v.oferta, canceladas: v.estado === 'Cancelada', todas: true })[k]).length;
  return `<h1>Visitas técnicas</h1><p class="lead">Todo lead pasa por una visita antes de la oferta. Llegan de la web, por email, teléfono o WhatsApp, o se crean a mano; cada lead nuevo crea su visita automáticamente. Agenda, márcala realizada con las medidas y prepara la oferta desde aquí.</p>
  <div class="bar"><button class="pri" data-act="nueva-visita">+ Visita (email, teléfono o manual)</button><select data-origenvis style="max-width:220px"><option value="">Todos los orígenes</option>${ORIGENES.map(o => `<option ${O === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
  <div class="bar">${[['abiertas', 'Abiertas'], ['pendientes', 'Por agendar'], ['agendadas', 'Agendadas'], ['sinoferta', 'Realizadas sin oferta'], ['conoferta', 'Con oferta'], ['canceladas', 'Canceladas'], ['todas', 'Todas']].map(([k, t]) => `<button data-fvis="${k}" class="${F === k ? 'on' : ''}">${t} (${cuenta(k)})</button>`).join('')}</div>
  ${xs.length ? `<div class="split"><div class="list">${xs.map(v => `<button class="row ${v === sel ? 'sel' : ''}" data-visita="${esc(v.name)}"><span><b>${esc(sinDemo(v.nombre))}</b><br><small>${esc(v.origen)} · ${v.estado === 'Agendada' ? fmtHora(v.fecha) : esc(v.poblacion || v.producto_nombre || fmt(v.creation))}</small></span><span class="tag ${CLS_VIS[estadoVisita(v)] ?? ''}">${esc(estadoVisita(v))}</span></button>`).join('')}</div><div>${detalleVisita(sel)}</div></div>` : '<p class="vacio">No hay visitas con ese filtro.</p>'}`;
}
function detalleVisita(v) {
  if (!v) return '';
  const e = estadoVisita(v);
  const acc = v.estado === 'Cancelada' ? '' : v.oferta ? `<button class="pri" data-ofe="${esc(v.oferta)}">Ver oferta ${esc(v.oferta)}</button>`
    : v.estado === 'Realizada' ? `<button class="pri" data-configurar="${esc(v.name)}">Configurar presupuesto</button><button data-visoferta="${esc(v.name)}">Oferta manual</button>`
    : `<button class="pri" data-visagendar="${esc(v.name)}">${v.estado === 'Agendada' ? 'Reagendar' : 'Agendar'}</button>${v.estado === 'Agendada' ? `<button class="pri" data-configurar="${esc(v.name)}">Configurar presupuesto</button><button data-visrealizada="${esc(v.name)}">Realizada sin presupuesto</button>` : ''}<button data-viscancelar="${esc(v.name)}">Cancelar</button>`;
  return `<div class="box"><div class="bar" style="justify-content:space-between;margin:0"><h2 style="margin:0">${esc(sinDemo(v.nombre))}</h2><span class="tag ${CLS_VIS[e] ?? ''}">${esc(e)}</span></div>
   <p class="lead" style="margin:4px 0 12px">${st.vista !== 'expediente' ? `<button class="lnk" data-exp="${esc(v.name)}">Abrir expediente</button> · ` : ''}${enlaceErp('tv-visita/' + encodeURIComponent(v.name), v.name)} · origen <b>${esc(v.origen)}</b>${v.utm_source ? ' · canal ' + esc(v.utm_source) : ''} · creada ${fmt(v.creation)}</p>
   <table>
    <tr><td>Fecha de la visita</td><td><b>${v.fecha ? fmtHora(v.fecha) : 'Sin agendar'}</b>${v.tecnico ? ' · ' + esc(v.tecnico) : ''}</td></tr>
    <tr><td>Obra</td><td>${esc([v.direccion, v.poblacion].filter(Boolean).join(', ') || '—')}${v.direccion || v.poblacion ? ` · <a href="https://www.google.com/maps/search/${encodeURIComponent([v.direccion, v.poblacion].filter(Boolean).join(', '))}" target="_blank" rel="noopener">mapa</a>` : ''}</td></tr>
    <tr><td>Contacto</td><td>${v.telefono ? `<a href="tel:${esc(v.telefono)}">${esc(v.telefono)}</a>` : '—'}${v.email ? ` · <a href="mailto:${esc(v.email)}">${esc(v.email)}</a>` : ''}${v.telefono ? ' ' + botonWhatsApp(v.telefono, v.fecha && v.estado === 'Agendada' ? 'visita' : 'solicitud', { nombre: String(sinDemo(v.nombre) || '').split(' ')[0], producto_txt: v.producto_nombre ? ' de ' + v.producto_nombre.toLowerCase() : '', fecha_visita: v.fecha ? fmtHora(v.fecha) : '', direccion_obra: [v.direccion, v.poblacion].filter(Boolean).join(', ') || 'la obra' }) : ''}</td></tr>
    <tr><td>Interés</td><td>${esc(v.producto_nombre || '—')}</td></tr>
    ${v.notas ? `<tr><td>Notas</td><td style="white-space:pre-wrap">${esc(v.notas)}</td></tr>` : ''}
    ${v.resultado ? `<tr><td>Resultado</td><td style="white-space:pre-wrap">${esc(v.resultado)}</td></tr>` : ''}
    ${v.motivo_cancelacion ? `<tr><td>Cancelada</td><td>${esc(v.motivo_cancelacion)}</td></tr>` : ''}
    ${v.estado !== 'Cancelada' ? bloqueToma(v) : ''}
    <tr><td>Circuito</td><td>${v.lead ? `Lead ${enlaceErp('lead/' + encodeURIComponent(v.lead), v.lead)} ✓` : 'Sin lead'} · Visita ${v.estado === 'Realizada' ? '✓' : '…'} · Oferta ${v.oferta ? `<button class="lnk" data-ofe="${esc(v.oferta)}">${esc(v.oferta)}</button> ✓` : 'pendiente'}${v.solicitud ? ` · solicitud web ${esc(v.solicitud)}` : ''}</td></tr>
   </table>
   <div class="bar" style="margin-top:14px">${acc}</div></div>`;
}
// ---------------------------------------------------------------- FASE 2: HOJA DE DATOS EN OBRA, FICHAJE Y DOSSIER
// Hoja de datos en obra: medidas y datos que el comercial toma en la visita. Se guardan en TV Visita.toma_datos (JSON);
// las fotos y los planos son adjuntos privados de la visita (foto-…, plano-…) y los vídeos, enlaces a Google Drive.
const CAMPOS_OBRA = [
  ['Obra', [['tipo_obra', 'Tipo de obra', ['Edificio existente', 'Obra nueva', 'Unifamiliar', 'Local o comercial']], ['ubicacion', 'Dónde va', ['Hueco de escalera', 'Patio de luces', 'Interior de vivienda', 'Exterior / fachada']], ['paradas', 'Paradas', 'n'], ['embarques', 'Embarques', ['Simple', 'Doble a 180°', 'Doble a 90°', 'Triple']]]],
  ['Medidas (mm)', [['hueco_ancho', 'Ancho del hueco', 'mm'], ['hueco_fondo', 'Fondo del hueco', 'mm'], ['recorrido', 'Recorrido total', 'mm'], ['altura_planta', 'Altura entre plantas', 'mm'], ['foso', 'Foso disponible', 'mm'], ['huida', 'Huida (altura última planta)', 'mm'], ['puerta_paso', 'Paso libre de puerta deseado', 'mm']]],
  ['Instalación y obra', [['acometida', 'Acometida eléctrica', ['Monofásica 230 V', 'Trifásica 400 V', 'No hay', 'A revisar']], ['obra_civil', 'Obra civil', ['Ninguna', 'Hacer foso', 'Hueco nuevo', 'Refuerzo de estructura', 'A estudiar']], ['accesos', 'Accesos para el material', 't'], ['arquitecto', 'Arquitecto o estudio', 't']]],
];
const tomaDe = v => { try { return JSON.parse(v?.toma_datos || '{}') || {}; } catch { return {}; } };
const esImagen = u => /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(u || '');
async function adjuntosVisita(name, forzar) {
  st.adjV = st.adjV || {};
  if (!st.adjV[name] || forzar) st.adjV[name] = await lista('File', ['name', 'file_name', 'file_url', 'creation'], [['attached_to_doctype', '=', 'TV Visita'], ['attached_to_name', '=', name]], 'creation asc', 100);
  return st.adjV[name];
}
function resumenToma(v) {
  const t = tomaDe(v), m = CAMPOS_OBRA.flatMap(g => g[1]).filter(([k]) => t[k] !== undefined && t[k] !== '' && t[k] !== null);
  return m.length ? m.map(([k, l, tp]) => `${esc(l)}: <b>${esc(t[k])}${tp === 'mm' ? ' mm' : ''}</b>`).join(' · ') : '';
}
function bloqueToma(v) {
  const t = tomaDe(v), adj = st.adjV?.[v.name];
  if (!adj) adjuntosVisita(v.name).then(() => { if (['expediente', 'visitas'].includes(st.vista)) pintar(); }).catch(() => {});
  const fotos = (adj || []).filter(a => /^foto-/i.test(a.file_name) && esImagen(a.file_url)), planos = (adj || []).filter(a => /^plano-/i.test(a.file_name)), videos = (t.videos || []).filter(Boolean);
  const res = resumenToma(v);
  return `<tr><td>Hoja de datos en obra</td><td>${res || '<span style="color:var(--mut)">Sin tomar todavía</span>'}${t.observaciones ? `<br><span style="white-space:pre-wrap">${esc(t.observaciones)}</span>` : ''}
   ${fotos.length ? `<div class="galeria">${fotos.map(a => `<a href="${esc(a.file_url)}" target="_blank" rel="noopener"><img src="${esc(a.file_url)}" alt="" loading="lazy"></a>`).join('')}</div>` : ''}
   ${planos.length || videos.length ? `<p style="margin:6px 0 0">${planos.map(a => `<a href="${esc(a.file_url)}" target="_blank" rel="noopener">📐 ${esc(a.file_name.replace(/^plano-/i, ''))}</a>`).join(' · ')}${planos.length && videos.length ? ' · ' : ''}${videos.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener">🎬 vídeo ${i + 1}</a>`).join(' · ')}</p>` : ''}
   ${t.tomada_por ? `<br><small style="color:var(--mut)">Tomada por ${esc(t.tomada_por)} el ${fmt(t.fecha)}</small>` : ''}
   <div class="bar" style="margin:8px 0 0"><button data-tomadatos="${esc(v.name)}">${res ? 'Editar la hoja de datos' : 'Tomar datos de la obra'}</button>${botonesFichaje({ visita: v.name, lugar: [v.direccion, v.poblacion].filter(Boolean).join(', ') })}</div></td></tr>`;
}
async function formTomaDatos(name) {
  const v = (D.visitas || []).find(x => x.name === name); if (!v) return;
  const t = tomaDe(v), adj = await adjuntosVisita(name, true).catch(() => []), aj = D.ajustes || {};
  const campo = ([k, l, tp]) => Array.isArray(tp) ? `<label>${esc(l)}<select name="t_${k}"><option value="">—</option>${tp.map(o => `<option ${t[k] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`
    : `<label>${esc(l)}${tp === 'mm' ? ' <small>mm</small>' : ''}<input name="t_${k}" ${tp === 't' ? '' : 'type="number" inputmode="numeric" min="0" step="1"'} value="${esc(t[k] ?? '')}"></label>`;
  const pares = xs => { let h = ''; for (let i = 0; i < xs.length; i += 2) h += `<div class="dos">${xs.slice(i, i + 2).map(campo).join('')}</div>`; return h; };
  const lst = (pref, tit) => adj.filter(a => new RegExp('^' + pref + '-', 'i').test(a.file_name)).map(a => `<a href="${esc(a.file_url)}" target="_blank" rel="noopener">${esImagen(a.file_url) ? `<img src="${esc(a.file_url)}" alt="" style="width:64px;height:48px;object-fit:cover;border-radius:4px;vertical-align:middle">` : '📄'} ${esc(a.file_name.replace(new RegExp('^' + pref + '-', 'i'), ''))}</a>`).join(' ') || `<small style="color:var(--mut)">Sin ${tit}</small>`;
  abrirCajon(`Hoja de datos en obra · ${sinDemo(v.nombre)}`, `<p class="lead" style="font-size:13px;margin:0 0 10px">${esc([v.direccion, v.poblacion].filter(Boolean).join(', ') || 'Obra sin dirección')}. Rellena lo que puedas medir; lo demás se puede completar después.</p>
   ${CAMPOS_OBRA.map(([g, cs]) => `<h3 style="margin:14px 0 6px">${esc(g)}</h3>${pares(cs)}`).join('')}
   <label class="chk"><input type="checkbox" name="t_hay_proyecto" ${t.hay_proyecto ? 'checked' : ''}> Hay proyecto o planos del arquitecto</label>
   <label>Observaciones<textarea name="t_observaciones" rows="3">${esc(t.observaciones || '')}</textarea></label>
   <h3 style="margin:14px 0 6px">Fotos de la zona</h3><p style="margin:0 0 6px">${lst('foto', 'fotos')}</p>
   <label>Añadir fotos <small>desde el móvil abre la cámara; hasta 15 MB cada una</small><input name="fotos" type="file" accept="image/*" multiple></label>
   <h3 style="margin:14px 0 6px">Planos y presupuesto del arquitecto</h3><p style="margin:0 0 6px">${lst('plano', 'planos')}</p>
   <label>Añadir planos <small>PDF o foto</small><input name="planos" type="file" accept="application/pdf,image/*" multiple></label>
   <h3 style="margin:14px 0 6px">Vídeos (Google Drive)</h3>
   <p class="lead" style="font-size:12px;margin:0 0 6px">Los vídeos pesan mucho para el ERP: súbelos a Google Drive desde el móvil${aj.carpeta_videos ? ` (<a href="${esc(aj.carpeta_videos)}" target="_blank" rel="noopener">carpeta de vídeos de obra ↗</a>)` : ''} y pega aquí el enlace, uno por línea.</p>
   <label>Enlaces<textarea name="t_videos" rows="2" placeholder="https://drive.google.com/…">${esc((t.videos || []).join('\n'))}</textarea></label>
   ${puede('ajustes') ? `<label>Carpeta de Google Drive para los vídeos de obra <small>la ven todos los comerciales; compártela con ellos en Drive</small><input name="carpeta" value="${esc(aj.carpeta_videos || '')}" placeholder="https://drive.google.com/drive/folders/…"></label>` : ''}`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar</button>`,
  async f => {
    const n = { ...t };
    CAMPOS_OBRA.flatMap(g => g[1]).forEach(([k, , tp]) => { const x = f['t_' + k].value.trim(); n[k] = x === '' ? '' : (['mm', 'n'].includes(tp) ? +x : x); });
    n.hay_proyecto = f.t_hay_proyecto.checked; n.observaciones = f.t_observaciones.value.trim();
    n.videos = f.t_videos.value.split(/\s+/).map(x => x.trim()).filter(x => /^https?:\/\//.test(x));
    n.tomada_por = USUARIO.nombre || USUARIO.id; n.fecha = hoy;
    const sube = async (files, pref) => { for (const fl of [...files]) { const nf = new File([fl], `${pref}-${fl.name}`, { type: fl.type }); await subirArchivo(nf, 'TV Visita', name, null, true); } };
    await sube(f.fotos.files, 'foto'); await sube(f.planos.files, 'plano');
    if (f.carpeta && f.carpeta.value.trim() !== (aj.carpeta_videos || '')) { const cv = f.carpeta.value.trim(); if (cv && !/^https:\/\/drive\.google\.com\//.test(cv)) throw new Error('La carpeta tiene que ser un enlace de drive.google.com'); await call('frappe.client.set_value', { doctype: 'TV Ajustes', name: 'TV Ajustes', fieldname: 'carpeta_videos', value: cv }); D.ajustes = { ...(D.ajustes || {}), carpeta_videos: cv }; }
    await fijar('TV Visita', name, { toma_datos: JSON.stringify(n) }); v.toma_datos = JSON.stringify(n);
    await adjuntosVisita(name, true); pintar(); toast('Hoja de datos guardada en la visita');
  });
}
// Fichaje: entrada y salida en la obra con la ubicación del móvil, en «Employee Checkin» de ERPNext (RR. HH.).
// Necesita que el usuario tenga ficha de empleado (Ajustes → Usuarios → Tipo → «Puede fichar»).
async function fichaEmpleado() {
  if (USUARIO.ficha !== undefined) return USUARIO.ficha;
  try { USUARIO.ficha = (await lista('Employee', ['name', 'employee_name'], [['user_id', '=', USUARIO.id], ['status', '=', 'Active']], null, 1))[0] || null; } catch { USUARIO.ficha = null; }
  return USUARIO.ficha;
}
function botonesFichaje(ctx) {
  if (USUARIO.ficha === undefined) { fichaEmpleado().then(f => { if (f) pintar(); }); return ''; }
  if (!USUARIO.ficha) return '';
  const k = encodeURIComponent(JSON.stringify(ctx)), u = st.ultimoFichaje;
  const dentro = u && u.log_type === 'IN' && (u.tv_visita || '') === (ctx.visita || '') && (u.proyecto || '') === (ctx.proyecto || '') && (u.tv_reparacion || '') === (ctx.reparacion || '') && u.time.slice(0, 10) === hoy;
  return `<button data-fichar="IN|${k}" ${dentro ? 'disabled' : ''}>⏱ Fichar entrada</button><button data-fichar="OUT|${k}" ${dentro ? 'class="pri"' : ''}>Fichar salida</button>${dentro ? `<small style="color:var(--mut)">dentro desde las ${u.time.slice(11, 16)}</small>` : ''}`;
}
const posicion = () => new Promise(res => { if (!navigator.geolocation) return res(null); navigator.geolocation.getCurrentPosition(p => res(p.coords), () => res(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }); });
async function fichar(tipo, ctx) {
  const f = await fichaEmpleado(); if (!f) throw new Error('No tienes ficha de empleado: pídela a dirección (Ajustes → Usuarios → Tipo → Puede fichar)');
  const c = await posicion(), ahora = new Date(), t = `${hoy} ${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}:${String(ahora.getSeconds()).padStart(2, '0')}`;
  const doc = { doctype: 'Employee Checkin', employee: f.name, log_type: tipo, time: t, tv_visita: ctx.visita || null, proyecto: ctx.proyecto || null, tv_reparacion: ctx.reparacion || null, lugar: (ctx.lugar || '').slice(0, 140) || null, device_id: 'App TECNI-VALLÈS' };
  if (c) Object.assign(doc, { latitude: c.latitude, longitude: c.longitude, precision_m: Math.round(c.accuracy || 0), geolocation: JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [c.longitude, c.latitude] } }] }) });
  const r = await crear(doc); st.ultimoFichaje = { ...doc, name: r.name };
  pintar(); toast(`${tipo === 'IN' ? 'Entrada' : 'Salida'} fichada a las ${t.slice(11, 16)}${c ? ` · ubicación guardada (±${Math.round(c.accuracy)} m)` : ' · sin ubicación: el móvil no la ha dado'}`);
}
// Ficha de empleado para fichar: se crea con lo mínimo (nombre, usuario, empresa y fecha de alta) y el rol Employee.
async function asegurarEmpleado(u) {
  const ya = (await lista('Employee', ['name'], [['user_id', '=', u.name]], null, 1))[0]; if (ya) return ya.name;
  const [first_name, ...resto] = String(u.full_name || u.name.split('@')[0]).split(' ');
  return (await crear({ doctype: 'Employee', first_name, last_name: resto.join(' ') || null, user_id: u.name, company: CFG.empresa, date_of_joining: hoy, status: 'Active' })).name;
}
// Dossier de la oferta: lo que el cliente firma con todo el detalle (configuración con imágenes, medidas, fotos y planos), para imprimir o guardar en PDF.
async function abrirDossier(nombre) {
  st.dossier = { nombre, cargando: true }; ir('dossier');
  try {
    const q = await leer('Quotation', nombre), v = (D.visitas || []).find(x => x.oferta === nombre);
    const adj = v ? await adjuntosVisita(v.name, true) : [];
    st.dossier = { nombre, q, v, adj }; pintar();
  } catch (e) { st.dossier = { nombre, error: e.message }; pintar(); }
}
function vDossier() {
  const d = st.dossier; if (!d) return '<p class="vacio">Abre el dossier desde una oferta.</p>';
  if (d.cargando) return '<h1>Dossier de la oferta</h1><p class="vacio">Preparando el dossier…</p>';
  if (d.error) return `<h1>Dossier de la oferta</h1><p class="vacio">${esc(d.error)}</p>`;
  const { q, v, adj } = d; let g = {}; try { g = JSON.parse(q.configuracion || '{}'); } catch {}
  const it = g.item && D.productos.find(p => p.item_code === g.item), t = tomaDe(v);
  const ops = Object.entries(g.sel || {}).flatMap(([gr, ns]) => (ns || []).map(n => ({ gr, o: (D.opciones || []).find(o => o.name === n) }))).filter(x => x.o);
  const fotos = (adj || []).filter(a => /^foto-/i.test(a.file_name) && esImagen(a.file_url)), planos = [...(adj || []).filter(a => /^plano-/i.test(a.file_name)).map(a => ({ t: a.file_name.replace(/^plano-/i, ''), u: a.file_url })), ...(q.documentos || []).filter(x => x.tipo === 'Plano' && x.archivo).map(x => ({ t: x.titulo || 'Plano', u: x.archivo }))];
  const medidas = CAMPOS_OBRA.flatMap(x => x[1]).filter(([k]) => t[k] !== undefined && t[k] !== '');
  return `<div class="noimp bar" style="margin:0 0 12px"><button data-exp="${esc(v?.name || '')}" ${v ? '' : 'disabled'}>← Expediente</button><button class="pri" onclick="window.print()">Imprimir / Guardar PDF</button><small style="color:var(--mut)">En el diálogo de impresión elige «Guardar como PDF».</small></div>
  <article class="dossier">
   <header class="dos-cab"><div><b style="font-size:20px;letter-spacing:.02em">TECNI-VALLÈS</b><br><small>${esc(CFG.empresa)}</small></div><div style="text-align:right"><b>Oferta ${esc(q.name)}</b><br><small>${fmt(q.transaction_date, { day: 'numeric', month: 'long', year: 'numeric' })}${q.valid_till ? ' · válida hasta ' + fmt(q.valid_till) : ''}</small></div></header>
   <h1 style="margin:18px 0 4px">${esc(it?.item_name || 'Propuesta de instalación')}</h1>
   <p class="lead" style="margin:0 0 14px">Para <b>${esc(sinDemo(q.customer_name || q.party_name))}</b> ${(() => { const o = [q.direccion_obra || v?.direccion, q.poblacion_obra || v?.poblacion].filter(Boolean).join(', '); return o ? ' · obra en ' + esc(o) : ''; })()}${q.plazo_semanas ? ` · plazo ${q.plazo_semanas} semanas` : ''}</p>
   ${it?.image ? `<img class="dos-hero" src="${esc(it.image)}" alt="">` : ''}
   ${ops.length ? `<h2>Su configuración</h2><div class="dos-ops">${ops.map(({ gr, o }) => `<div class="dos-op">${o.imagen ? `<img src="${esc(o.imagen)}" alt="">` : o.color ? `<span class="dos-sw" style="background:${esc(o.color)}"></span>` : ''}<small>${esc(gr)}</small><b>${esc(o.nombre)}</b></div>`).join('')}</div>` : ''}
   ${medidas.length || t.observaciones ? `<h2>Datos de la obra</h2><table>${medidas.map(([k, l, tp]) => `<tr><td>${esc(l)}</td><td><b>${esc(t[k])}${tp === 'mm' ? ' mm' : ''}</b></td></tr>`).join('')}${t.observaciones ? `<tr><td>Observaciones</td><td style="white-space:pre-wrap">${esc(t.observaciones)}</td></tr>` : ''}</table>${t.tomada_por ? `<p class="lead" style="font-size:12px">Datos tomados en la visita del ${fmt(t.fecha)}. Las medidas definitivas se confirman antes de fabricar.</p>` : ''}` : ''}
   ${fotos.length ? `<h2>La obra hoy</h2><div class="dos-fotos">${fotos.slice(0, 12).map(a => `<img src="${esc(a.file_url)}" alt="">`).join('')}</div>` : ''}
   ${planos.length ? `<h2>Planos</h2>${planos.filter(p => esImagen(p.u)).map(p => `<figure class="dos-plano"><img src="${esc(p.u)}" alt=""><figcaption>${esc(p.t)}</figcaption></figure>`).join('')}${planos.filter(p => !esImagen(p.u)).length ? `<p>Se adjuntan: ${planos.filter(p => !esImagen(p.u)).map(p => `<a href="${esc(p.u)}" target="_blank" rel="noopener">${esc(p.t)}</a>`).join(' · ')}</p>` : ''}` : ''}
   <h2>Presupuesto</h2><table><tr><th>Concepto</th><th class="n">Ud.</th><th class="n">Importe</th></tr>${(q.items || []).map(l => `<tr><td>${esc(nomLinea(l))}</td><td class="n">${l.qty}</td><td class="n">${eur(l.amount)}</td></tr>`).join('')}
    ${q.discount_amount ? `<tr><td colspan="2" class="n">Descuento</td><td class="n">−${eur(q.discount_amount)}</td></tr>` : ''}<tr><td colspan="2" class="n">Base imponible</td><td class="n">${eur(q.net_total)}</td></tr><tr><td colspan="2" class="n">IVA</td><td class="n">${eur(q.total_taxes_and_charges)}</td></tr><tr class="tot"><td colspan="2" class="n">Total</td><td class="n">${eur(q.grand_total)}</td></tr></table>
   <h2>Forma de pago</h2><p>50 % a la aceptación (Bizum o transferencia) · 40 % a la entrega del material · 10 % tras la revisión de la instalación.</p>
   ${q.estado_firma === 'Firmada' ? `<p><b>Firmada</b> por ${esc(q.firmante_nombre || '')} el ${fmt(q.fecha_firma)}.</p>` : `<div class="dos-firma"><div>Conforme, el cliente<br><br><br>Firma y fecha</div><div>TECNI-VALLÈS<br><br><br>Firma y fecha</div></div>`}
  </article>`;
}
// ---------------------------------------------------------------- FASE 3: MENSAJES AL CLIENTE Y AVISOS AL EQUIPO
// Los envía cada hora sync/avisos.py desde GitHub Actions («Mensajes y avisos»); aquí se activan y se editan los textos.
// Las variables entre llaves se rellenan con los datos de cada cliente. Los mismos textos sirven para el botón de WhatsApp.
const PLANTILLAS_DEF = {
  solicitud: { nombre: 'Gracias por la solicitud', cuando: 'Al entrar una visita o presupuesto nuevo (web, teléfono, email)', vars: 'nombre, producto_txt',
    asunto: 'Hemos recibido tu solicitud · TECNI-VALLÈS', cuerpo: 'Hola {nombre},\n\nGracias por contactar con TECNI-VALLÈS. Hemos recibido tu solicitud{producto_txt} y te llamaremos en menos de 24 horas laborables para concertar la visita técnica, que es gratuita.\n\nSi lo prefieres, responde a este correo y te contestamos.\n\nUn saludo,\nEl equipo de TECNI-VALLÈS' },
  visita: { nombre: 'Confirmación de la visita', cuando: 'Al agendar la visita (y si cambia la fecha)', vars: 'nombre, fecha_visita, direccion_obra',
    asunto: 'Tu visita técnica: {fecha_visita}', cuerpo: 'Hola {nombre},\n\nTe confirmamos la visita técnica el {fecha_visita} en {direccion_obra}. Nuestro técnico tomará las medidas y fotos del espacio y te explicará las opciones.\n\nSi necesitas cambiar la hora, responde a este correo.\n\nUn saludo,\nEl equipo de TECNI-VALLÈS' },
  firma: { nombre: 'Gracias por firmar (con la proforma)', cuando: 'Cuando la oferta firmada ya tiene pedido; adjunta la proforma en PDF', vars: 'nombre, pedido, oferta, total',
    asunto: 'Gracias por confiar en TECNI-VALLÈS · pedido {pedido}', cuerpo: 'Hola {nombre},\n\nMuchas gracias por confiar en nosotros. Hemos recibido tu oferta firmada y ya hemos abierto el pedido {pedido} por {total} (IVA incluido).\n\nTe adjuntamos la factura proforma del anticipo. En cuanto lo recibamos, encargamos el equipo y te diremos la fecha prevista de montaje.\n\nForma de pago: 50 % a la aceptación, 40 % a la entrega del material y 10 % tras la revisión de la instalación.\n\nUn saludo,\nEl equipo de TECNI-VALLÈS' },
  factura: { nombre: 'Factura nueva (con el PDF)', cuando: 'Al confirmar una factura: adjunta la factura en PDF y el estado de su cuenta', vars: 'nombre, factura, importe_factura, vence_txt, estado',
    asunto: 'Tu factura {factura} · TECNI-VALLÈS', cuerpo: 'Hola {nombre},\n\nTe adjuntamos la factura {factura} por {importe_factura}{vence_txt}.\n\n{estado}\n\nPuedes pagarla por transferencia o Bizum indicando el número de factura.\n\nUn saludo,\nAdministración de TECNI-VALLÈS' },
  vencimiento: { nombre: 'Recordatorio de cobro (con el PDF)', cuando: 'Facturas confirmadas pendientes: 3 días antes, el día del vencimiento y cada 7 días si sigue sin pagar (desde las 8 h); adjunta la factura', vars: 'nombre, factura, importe, vence_txt, estado',
    asunto: 'Recordatorio de pago · factura {factura}', cuerpo: 'Hola {nombre},\n\nTe recordamos que la factura {factura} por {importe} {vence_txt}. Te la adjuntamos de nuevo.\n\n{estado}\n\nPuedes pagarla por transferencia o Bizum indicando el número de factura. Si ya la has pagado, gracias y disculpa este aviso.\n\nUn saludo,\nAdministración de TECNI-VALLÈS' },
  cobro: { nombre: 'Gracias por el pago', cuando: 'Al validar un cobro de cliente', vars: 'nombre, importe, estado',
    asunto: 'Hemos recibido tu pago · gracias', cuerpo: 'Hola {nombre},\n\nHemos recibido tu pago de {importe}{concepto_txt}. Muchas gracias.\n\n{estado}\n\nUn saludo,\nAdministración de TECNI-VALLÈS' },
};
const EJEMPLO_MSG = { nombre: 'Marta', producto_txt: ' de ascensor unifamiliar', fecha_visita: '22 de diciembre a las 10:30', direccion_obra: 'C/ Major 12, Sabadell', pedido: 'SAL-ORD-2026-00099', oferta: 'SAL-QTN-2026-00099', total: '39.567 €', factura: 'ACC-SINV-2026-00099', importe: '3.956,70 €', vence_txt: 'vence el 24 de diciembre', concepto_txt: '', importe_factura: '3.956,70 €', estado: 'Estado de tu cuenta con nosotros:\n• Importe del pedido: 39.567 €\n• Facturado: 19.783,50 €\n• Pagado: 15.826,80 €\n• Pendiente de pago: 3.956,70 €\n• Por facturar (próximos hitos): 19.783,50 €' };
const plantillasMsg = () => { const g = jsonDe(D.ajustes?.plantillas_mensajes); return Object.fromEntries(Object.entries(PLANTILLAS_DEF).map(([k, d]) => [k, { ...d, activa: true, ...(g[k] || {}) }])); };
const configAvisos = () => ({ clientes_activo: false, modo_prueba: true, internos_activo: false, horas: [8, 14, 16], ...jsonDe(D.ajustes?.avisos_config) });
const rellenar = (t, d) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => d[k] ?? '');
// WhatsApp a mano: abre el chat con el texto de la plantilla ya escrito (no hay envío automático por WhatsApp).
function botonWhatsApp(tel, clave, datos) {
  const n = String(tel || '').replace(/[^\d+]/g, '').replace(/^\+/, ''); if (n.length < 9) return '';
  const p = plantillasMsg()[clave]; return `<a class="btn" href="https://wa.me/${n.length === 9 ? '34' + n : n}?text=${encodeURIComponent(rellenar(p.cuerpo, datos))}" target="_blank" rel="noopener" title="Abre WhatsApp con el mensaje «${esc(p.nombre)}» ya escrito">WhatsApp</a>`;
}
function vMensajes() {
  const c = configAvisos(), P = plantillasMsg(), ult = jsonDe(D.ajustes?.avisos_ultimo), env = jsonDe(D.ajustes?.avisos_enviados);
  const tarj = ([k, p]) => `<details class="sec"><summary><label class="chk" style="display:inline-flex;margin:0" onclick="event.stopPropagation()"><input type="checkbox" data-msgact="${k}" ${p.activa ? 'checked' : ''}> <b>${esc(p.nombre)}</b></label> <small style="color:var(--mut)">· ${esc(p.cuando)}</small></summary>
    <label>Asunto<input data-msgasunto="${k}" value="${esc(p.asunto)}"></label><label>Texto<textarea data-msgcuerpo="${k}" rows="9">${esc(p.cuerpo)}</textarea></label>
    <p class="lead" style="font-size:12px;margin:4px 0">Variables: ${p.vars.split(', ').map(v => `<code>{${v}}</code>`).join(' ')}. Ejemplo: <i>${esc(rellenar(p.asunto, EJEMPLO_MSG))}</i></p>
    <div class="bar"><button data-msgprueba="${k}">Enviármelo de prueba</button><button data-msgdef="${k}">Volver al texto original</button></div></details>`;
  return `<h1>Mensajes y avisos</h1><p class="lead">Emails automáticos a los clientes y resúmenes al equipo. Se envían cada hora de 8 a 20 h (lunes a sábado) desde GitHub y quedan en la ficha de cada documento en ERPNext. El WhatsApp es manual: botón «WhatsApp» en la visita, con el mismo texto.</p>
  <div class="box"><h2 style="margin:0 0 8px">A los clientes</h2>
   <label class="chk"><input type="checkbox" data-avcfg="clientes_activo" ${c.clientes_activo ? 'checked' : ''}> Enviar los mensajes a los clientes</label>
   <label class="chk"><input type="checkbox" data-avcfg="modo_prueba" ${c.modo_prueba ? 'checked' : ''}> Modo prueba: mandarlos a ${esc(D.ajustes?.email_direccion || 'dirección')} en vez de al cliente</label>
   <p class="lead" style="font-size:12px;margin:4px 0 0">${c.clientes_activo ? `Activo desde el ${fmt(c.desde)}: solo se avisa de lo que pase a partir de ese día.` : 'Desactivado: no sale ningún email a clientes.'} Al quitar el modo prueba la fecha se pone a hoy, para que los clientes no reciban avisos de cosas pasadas.</p></div>
  ${Object.entries(P).map(tarj).join('')}
  <div class="bar"><button class="pri" data-act="msg-guardar">Guardar los textos</button></div>
  <div class="box" style="margin-top:16px"><h2 style="margin:0 0 8px">Al equipo</h2>
   <label class="chk"><input type="checkbox" data-avcfg="internos_activo" ${c.internos_activo ? 'checked' : ''}> Enviar los resúmenes al equipo</label>
   <p style="margin:6px 0">Horas: ${[8, 10, 12, 14, 16, 18].map(h => `<label class="chk" style="display:inline-flex;margin-right:12px"><input type="checkbox" data-avhora="${h}" ${c.horas.includes(h) ? 'checked' : ''}> ${h} h</label>`).join('')}</p>
   <ul class="lead" style="font-size:13px;margin:0"><li><b>Comerciales</b> (tipo de usuario que ve solo lo suyo): sus visitas de hoy, las que hay que agendar, presupuestos por hacer o validar y ofertas sin firmar. Si no tiene nada, no se le escribe.</li>
   <li><b>Operarios</b>, a las 8 h: el montaje que le toca hoy, sus horas apuntadas en los últimos 7 días por obra y fase (con lo previsto) y el enlace a su zona para fichar y hacer el parte. Necesita el email o el usuario en Ajustes → Montadores y parámetros.</li><li><b>Responsables</b> (jefe de proyectos, dirección, administrador), a las 8 h: las horas apuntadas ayer por persona, obra y fase, con las desviaciones e incidencias.</li><li><b>Recordatorio del parte</b>, a las 18 h (lunes a viernes): al montador propio que tenía montaje y no ha apuntado horas, con su enlace; y al jefe de proyectos, la lista de quién falta.</li><li><b>Dirección y consejo</b>, los lunes a las 8 h: resumen de la empresa (ventas, producción, montaje, rentabilidad y caja) con el enlace a <i>Resumen de empresa</i>. Van los usuarios de tipo Dirección o Consejo y el email de dirección.</li></ul></div>
  <h2>Última ejecución</h2><p>${ult.hora ? `${esc(ult.hora)} · ${(ult.enviados || []).length ? (ult.enviados || []).map(esc).join('<br>') : 'nada que enviar'}` : 'Todavía no se ha ejecutado.'}</p>
  <p class="lead" style="font-size:13px">${Object.keys(env).length} mensaje(s) enviados en los últimos 120 días. <a href="https://github.com/Demojssharo/tecnivalles-apps/actions/workflows/avisos.yml" target="_blank" rel="noopener">Ver o lanzar ahora en GitHub ↗</a></p>`;
}
async function guardarAvisos(cambios) {
  const aj = await leer('TV Ajustes', 'TV Ajustes'), c = { ...configAvisos(), ...jsonDe(aj.avisos_config), ...cambios };
  if ((cambios.clientes_activo === true) || (cambios.modo_prueba === false)) c.desde = hoy;
  await call('frappe.client.set_value', { doctype: 'TV Ajustes', name: 'TV Ajustes', fieldname: 'avisos_config', value: JSON.stringify(c) });
  D.ajustes = { ...(D.ajustes || {}), avisos_config: JSON.stringify(c) }; pintar(); toast('Guardado');
}
async function guardarPlantillas(reset) {
  const g = {}; Object.keys(PLANTILLAS_DEF).forEach(k => { const a = document.querySelector(`[data-msgasunto="${k}"]`), b = document.querySelector(`[data-msgcuerpo="${k}"]`), on = document.querySelector(`[data-msgact="${k}"]`);
    g[k] = k === reset ? { activa: on?.checked ?? true } : { activa: on?.checked ?? true, asunto: a?.value ?? PLANTILLAS_DEF[k].asunto, cuerpo: b?.value ?? PLANTILLAS_DEF[k].cuerpo }; });
  await call('frappe.client.set_value', { doctype: 'TV Ajustes', name: 'TV Ajustes', fieldname: 'plantillas_mensajes', value: JSON.stringify(g) });
  D.ajustes = { ...(D.ajustes || {}), plantillas_mensajes: JSON.stringify(g) }; pintar(); toast(reset ? 'Texto original recuperado' : 'Textos guardados');
}
async function enviarPruebaMsg(k) {
  const a = document.querySelector(`[data-msgasunto="${k}"]`)?.value, b = document.querySelector(`[data-msgcuerpo="${k}"]`)?.value;
  await call('frappe.core.doctype.communication.email.make', { sender: remitente(), recipients: USUARIO.id, subject: '[PRUEBA] ' + rellenar(a, EJEMPLO_MSG), content: rellenar(b, EJEMPLO_MSG).split('\n\n').map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join(''), send_email: 1 });
  toast(`Enviado a ${USUARIO.id} con datos de ejemplo`);
}
// ---------------------------------------------------------------- FASE 4: REPARACIONES Y MANTENIMIENTO, COMPRAS SIN OBRA Y STOCK
// Reparación (TV Reparacion): cita → parte (trabajo, horas, materiales del almacén, fotos de antes y después) → factura en borrador.
// El material sale del «Almacén repuestos» con una salida de stock; lo que falte se compra con una compra sin obra destinada a la reparación.
const ALM_REP = 'Almacén repuestos - TV', ESTADOS_REP = ['Pendiente de cita', 'Citada', 'En curso', 'Hecha', 'Facturada', 'Cancelada'];
const TIPOS_REP = ['Avería / reparación', 'Mantenimiento preventivo', 'Garantía', 'Revisión'];
const CLS_REP = { 'Pendiente de cita': 'amb', 'Citada': '', 'En curso': '', 'Hecha': 'amb', 'Facturada': 'ok', 'Cancelada': 'mut' };
const tarifaRep = () => +(D.ajustes?.tarifa_hora_reparacion) || 45, margenRep = () => +(D.ajustes?.margen_material_reparacion) || 30;
const matsDe = r => { try { return JSON.parse(r.materiales || '[]') || []; } catch { return []; } };
async function cargarStock() {
  const [items, bins] = await Promise.all([lista('Item', ['item_code', 'item_name', 'item_group', 'stock_uom', 'valuation_rate', 'is_stock_item'], [['disabled', '=', 0], ['is_stock_item', '=', 1]], 'item_name asc', 2000),
    lista('Bin', ['item_code', 'warehouse', 'actual_qty', 'stock_value', 'valuation_rate'], [], null, 5000)]);
  const reorden = await lista('Item Reorder', ['parent', 'warehouse', 'warehouse_reorder_level', 'warehouse_reorder_qty'], [['warehouse', '=', ALM_REP]], null, 2000, 'Item').catch(() => []);
  D.stock = items.map(i => { const bs = bins.filter(b => b.item_code === i.item_code), rep = bs.find(b => b.warehouse === ALM_REP), ro = reorden.find(x => x.parent === i.item_code);
    return { ...i, rep: rep?.actual_qty || 0, otros: bs.filter(b => b.warehouse !== ALM_REP).reduce((t, b) => t + b.actual_qty, 0), valor: bs.reduce((t, b) => t + (b.stock_value || 0), 0), coste: rep?.valuation_rate || i.valuation_rate || 0, minimo: ro?.warehouse_reorder_level || 0, reponer: ro?.warehouse_reorder_qty || 0, almacenes: bs.filter(b => b.actual_qty) }; });
}
function vReparaciones() {
  const R = D.reparaciones || [], F = st.repF || 'abiertas';
  const filt = { abiertas: r => !['Facturada', 'Cancelada'].includes(r.estado), ...Object.fromEntries(ESTADOS_REP.map(e => [e, r => r.estado === e])), todas: () => true };
  const xs = R.filter(filt[F] || filt.abiertas).sort((a, b) => (a.fecha_cita || '9').localeCompare(b.fecha_cita || '9'));
  const chip = (f, t, n) => `<button class="chip ${F === f ? 'on' : ''}" data-repf="${esc(f)}">${t}${n !== undefined ? ` · ${n}` : ''}</button>`;
  return `<div class="bar" style="margin:0"><h1 style="margin:0">Reparaciones y mantenimiento</h1><button class="pri" data-repedit="+" style="margin-left:auto">+ Reparación</button></div>
  <p class="lead">Averías, revisiones y mantenimientos: cita con el técnico, parte con el trabajo, el material del almacén y las fotos, y factura al cliente. Los tickets de posventa que acaban en visita se pasan aquí.</p>
  ${puede('ajustes') ? `<p class="lead" style="font-size:13px">Al facturar: mano de obra a <input data-ajnum="tarifa_hora_reparacion" type="number" min="0" step="1" value="${tarifaRep()}" style="width:70px"> €/h y material a su coste + <input data-ajnum="margen_material_reparacion" type="number" min="0" step="1" value="${margenRep()}" style="width:60px"> %.</p>` : ''}
  <div class="bar">${chip('abiertas', 'Abiertas', R.filter(filt.abiertas).length)}${ESTADOS_REP.slice(0, 4).map(e => chip(e, e, R.filter(r => r.estado === e).length)).join('')}${chip('Facturada', 'Facturadas')}${chip('todas', 'Todas')}</div>
  ${xs.length ? `<div class="tabla"><table><thead><tr><th>Cliente y equipo</th><th>Tipo</th><th>Cita</th><th>Estado</th><th class="n"></th></tr></thead><tbody>${xs.map(r => `<tr><td><button class="lnk" data-repedit="${esc(r.name)}"><b>${esc(sinDemo(r.nombre))}</b></button><br><small style="color:var(--mut)">${esc([r.name, r.poblacion, r.equipo].filter(Boolean).join(' · '))}</small>${r.averia ? `<br><small>${esc(String(r.averia).slice(0, 90))}</small>` : ''}</td>
    <td>${esc(r.tipo || '')}</td><td>${r.fecha_cita ? fmtHora(r.fecha_cita) : '—'}${r.tecnico ? '<br><small>' + esc(r.tecnico) + '</small>' : ''}</td><td><span class="tag ${CLS_REP[r.estado] ?? ''}">${esc(r.estado)}</span></td>
    <td class="n" style="white-space:nowrap">${r.estado === 'Pendiente de cita' ? `<button data-repcita="${esc(r.name)}">Dar cita</button>` : ['Citada', 'En curso'].includes(r.estado) ? `<button class="pri" data-repparte="${esc(r.name)}">Parte</button>` : r.estado === 'Hecha' && r.cobrar && !r.factura ? `<button class="pri" data-repfac="${esc(r.name)}">Preparar factura</button>` : r.factura ? enlaceErp('sales-invoice/' + encodeURIComponent(r.factura), r.factura) : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="vacio">Nada por aquí.</p>'}`;
}
// Posventa: los tickets de Helpdesk se crean, se siguen y se contestan desde la app, sin abrir Helpdesk.
const TK_EST = { Open: 'Abierto', Replied: 'Respondido', Resolved: 'Resuelto', Closed: 'Cerrado' }, TK_CLS = { Open: 'amb', Replied: '', Resolved: 'ok', Closed: 'mut' };
const TK_PRIO = { Urgent: 'Urgente', High: 'Alta', Medium: 'Media', Low: 'Baja' }, TK_TIPOS = ['Avería', 'Garantía', 'Reclamación', 'Mantenimiento', 'Consulta'];
const tkAbierto = t => !['Resolved', 'Closed'].includes(t.status);
const tkTarde = t => tkAbierto(t) && (t.agreement_status === 'Failed' || (t.resolution_by && new Date(String(t.resolution_by).replace(' ', 'T')) < new Date()));
const textoPlano = h => { const d = document.createElement('div'); d.innerHTML = h || ''; return d.textContent.trim(); };
async function cargarTickets() {
  st.tk = await lista('HD Ticket', ['name', 'subject', 'status', 'priority', 'ticket_type', 'customer', 'raised_by', 'opening_date', 'resolution_by', 'agreement_status', 'description', 'modified'], [], 'modified desc', 1000);
}
function vPosventa() {
  if (!st.tk) { cargarTickets().then(pintar).catch(e => toast(e.message, true)); return '<h1>Posventa</h1><p class="vacio">Leyendo los tickets…</p>'; }
  const T = st.tk, F = st.tkF || 'abiertos';
  const filt = { abiertos: tkAbierto, tarde: tkTarde, resueltos: t => !tkAbierto(t), todos: () => true };
  const xs = T.filter(filt[F] || filt.abiertos);
  const chip = (f, t) => `<button class="chip ${F === f ? 'on' : ''}" data-tkf="${f}">${t} · ${T.filter(filt[f]).length}</button>`;
  return `<div class="bar" style="margin:0"><h1 style="margin:0">Tickets de posventa</h1><button class="pri" data-tk="+" style="margin-left:auto">+ Ticket</button></div>
  <p class="lead">Averías, garantías y reclamaciones de clientes. Se guardan en Helpdesk, pero aquí se abren, se contestan y se cierran sin salir de la app. Si hay que ir a la obra, «Crear reparación» lo pasa a Reparaciones con los datos del ticket.</p>
  <div class="bar">${chip('abiertos', 'Abiertos')}${chip('tarde', 'Fuera de plazo')}${chip('resueltos', 'Resueltos')}${chip('todos', 'Todos')}</div>
  ${xs.length ? `<div class="tabla"><table><thead><tr><th>Ticket</th><th>Cliente</th><th>Tipo</th><th>Prioridad</th><th>Abierto</th><th>Estado</th><th class="n"></th></tr></thead><tbody>${xs.map(t => {
    const rep = (D.reparaciones || []).find(r => r.ticket === t.name);
    return `<tr><td><button class="lnk" data-tk="${esc(t.name)}"><b>#${esc(t.name)}</b> ${esc(t.subject || '')}</button>${t.raised_by ? `<br><small>${esc(t.raised_by)}</small>` : ''}</td>
    <td>${esc(t.customer || '—')}</td><td>${esc(t.ticket_type || '—')}</td><td>${t.priority === 'Urgent' || t.priority === 'High' ? `<span class="tag red">${esc(TK_PRIO[t.priority])}</span>` : esc(TK_PRIO[t.priority] || t.priority || '—')}</td>
    <td>${fmt(t.opening_date)}${tkTarde(t) ? '<br><span class="tag red">fuera de plazo</span>' : ''}</td><td><span class="tag ${TK_CLS[t.status] ?? ''}">${esc(TK_EST[t.status] || t.status)}</span></td>
    <td class="n" style="white-space:nowrap">${rep ? `<button class="lnk" data-repedit="${esc(rep.name)}">🔧 ${esc(rep.name)}</button>` : tkAbierto(t) ? `<button data-tkrep="${esc(t.name)}">Crear reparación</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`
    : `<p class="vacio">${F === 'abiertos' ? 'No hay tickets abiertos.' : 'No hay tickets en este filtro.'} Para abrir uno, pulsa «+ Ticket».</p>`}`;
}
// Cliente de Helpdesk enlazado al cliente de ERPNext (se crea la primera vez).
async function clienteHelpdesk(nombre) {
  if (!nombre) return null;
  const ya = (await lista('HD Customer', ['name'], [['name', '=', nombre]], null, 1).catch(() => []))[0]; if (ya) return ya.name;
  const erp = (D.clientes || []).find(c => c.customer_name === nombre || c.name === nombre);
  return (await crear({ doctype: 'HD Customer', customer_name: nombre, erpnext_customer: erp?.name || null })).name;
}
async function formTicket(name) {
  const nuevo = name === '+', t = nuevo ? { status: 'Open', priority: 'Medium', ticket_type: 'Avería' } : (st.tk || []).find(x => x.name === name);
  if (!t) return;
  const [msgs, notas] = nuevo ? [[], []] : await Promise.all([
    lista('Communication', ['name', 'sender', 'recipients', 'content', 'sent_or_received', 'creation'], [['reference_doctype', '=', 'HD Ticket'], ['reference_name', '=', name]], 'creation asc', 200).catch(() => []),
    lista('HD Ticket Comment', ['name', 'commented_by', 'content', 'creation'], [['reference_ticket', '=', name]], 'creation asc', 200).catch(() => [])]);
  const hilo = [...msgs.map(m => ({ f: m.creation, q: m.sent_or_received === 'Sent' ? 'TECNI-VALLÈS → ' + (m.recipients || '') : (m.sender || 'Cliente'), txt: textoPlano(m.content), int: false })),
    ...notas.map(n => ({ f: n.creation, q: 'Nota interna · ' + (n.commented_by || ''), txt: textoPlano(n.content), int: true }))].sort((a, b) => a.f.localeCompare(b.f));
  const sel = (n, obj, v) => `<select name="${n}">${Object.entries(obj).map(([k, l]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const tipos = TK_TIPOS.includes(t.ticket_type) || !t.ticket_type ? TK_TIPOS : [t.ticket_type, ...TK_TIPOS];
  abrirCajon(nuevo ? 'Nuevo ticket de posventa' : `Ticket #${t.name} · ${t.subject || ''}`, `
   ${nuevo ? `<div class="dos"><label>Cliente<input name="cliente" list="tv-tkcli" placeholder="Nombre del cliente"><datalist id="tv-tkcli">${(D.clientes || []).map(c => `<option>${esc(c.customer_name)}</option>`).join('')}</datalist></label>
     <label>Email del cliente <small>recibe las respuestas</small><input name="email" type="email"></label></div>
     <label>Asunto<input name="subject" required placeholder="Ej.: la plataforma se para entre plantas"></label>
     <label>Qué pasa <small>teléfono, dirección, equipo…</small><textarea name="descripcion" rows="4"></textarea></label>`
   : `<p class="lead" style="font-size:13px;margin:0 0 8px">${esc(t.customer || 'Sin cliente')}${t.raised_by ? ' · ' + esc(t.raised_by) : ''} · abierto ${fmt(t.opening_date)}${t.resolution_by ? ' · resolver antes del ' + fmtHora(t.resolution_by) : ''}</p>
     ${t.description ? `<div class="aviso" style="white-space:pre-wrap;margin:0 0 10px">${esc(textoPlano(t.description))}</div>` : ''}
     ${hilo.length ? `<div style="max-height:260px;overflow:auto;margin-bottom:10px">${hilo.map(h => `<div style="border-left:3px solid ${h.int ? '#f59e0b' : '#94a3b8'};padding:4px 10px;margin:6px 0"><small>${esc(h.q)} · ${fmtHora(h.f)}</small><div style="white-space:pre-wrap">${esc(h.txt)}</div></div>`).join('')}</div>` : '<p class="vacio" style="margin:0 0 10px">Aún no hay respuestas ni notas.</p>'}`}
   <div class="dos"><label>Tipo<select name="ticket_type">${tipos.map(x => `<option ${x === t.ticket_type ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label><label>Prioridad${sel('priority', TK_PRIO, t.priority)}</label></div>
   ${nuevo ? '' : `<label>Estado${sel('status', TK_EST, t.status)}</label>
   <label>Responder al cliente <small>${t.raised_by ? 'se envía por email a ' + esc(t.raised_by) : 'el ticket no tiene email: escribe una nota interna'}</small><textarea name="respuesta" rows="3" ${t.raised_by ? '' : 'disabled'}></textarea></label>
   <label>Nota interna <small>solo la ve el equipo</small><textarea name="nota" rows="2"></textarea></label>`}`,
  `<button type="button" data-cerrar>Cancelar</button>${nuevo ? '' : (D.reparaciones || []).some(r => r.ticket === t.name) ? '' : `<button type="button" data-tkrep="${esc(t.name)}">Crear reparación</button>`}<button class="pri" type="submit">${nuevo ? 'Crear ticket' : 'Guardar'}</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f));
    if (nuevo) {
      const doc = { doctype: 'HD Ticket', subject: d.subject.trim(), description: `<p>${esc(d.descripcion || '').replace(/\n/g, '<br>')}</p>`, ticket_type: d.ticket_type, priority: d.priority, status: 'Open', raised_by: (d.email || '').trim() || USUARIO.id, customer: await clienteHelpdesk((d.cliente || '').trim()) };
      const n = await crear(doc); st.tk.unshift(n); toast(`Ticket #${n.name} creado`);
    } else {
      const cambios = { ticket_type: d.ticket_type, priority: d.priority, status: d.status };
      if ((d.respuesta || '').trim()) {
        await call('frappe.core.doctype.communication.email.make', { sender: remitente(), doctype: 'HD Ticket', name: t.name, subject: `Re: ${t.subject} [#${t.name}]`, content: `<p>${esc(d.respuesta.trim()).replace(/\n/g, '<br>')}</p>`, recipients: t.raised_by, send_email: 1, communication_medium: 'Email', sent_or_received: 'Sent' });
        if (cambios.status === 'Open') cambios.status = 'Replied';
      }
      if ((d.nota || '').trim()) await crear({ doctype: 'HD Ticket Comment', reference_ticket: t.name, commented_by: USUARIO.id, content: `<p>${esc(d.nota.trim()).replace(/\n/g, '<br>')}</p>` });
      await fijar('HD Ticket', t.name, cambios); Object.assign(t, cambios); toast((d.respuesta || '').trim() ? 'Respuesta enviada al cliente' : 'Ticket guardado');
    }
    D.tickets = (st.tk || []).filter(tkAbierto); pintar();
  });
}
// Del ticket a una reparación: cliente, email y avería pasan a la ficha; el ticket queda enlazado.
function ticketAReparacion(name) {
  const t = (st.tk || D.tickets || []).find(x => x.name === name); if (!t) return;
  formReparacion('+', { nombre: t.customer || '', email: t.raised_by && t.raised_by !== USUARIO.id ? t.raised_by : '', averia: [t.subject, textoPlano(t.description)].filter(Boolean).join('\n'), ticket: t.name, tipo: t.ticket_type === 'Garantía' ? 'Garantía' : t.ticket_type === 'Mantenimiento' ? 'Mantenimiento preventivo' : TIPOS_REP[0], cobrar: t.ticket_type === 'Garantía' ? 0 : 1 });
}
function formReparacion(name, pre = {}) {
  const r = name === '+' ? { tipo: TIPOS_REP[0], estado: 'Pendiente de cita', cobrar: 1, ...pre } : (D.reparaciones || []).find(x => x.name === name); if (!r) return;
  const clientes = [...new Set(D.pedidos.map(s => s.customer).filter(Boolean))];
  abrirCajon(name === '+' ? 'Nueva reparación' : `${r.name} · ${sinDemo(r.nombre)}`, `
   <div class="dos"><label>Tipo<select name="tipo">${TIPOS_REP.map(t => `<option ${t === r.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label>Estado<select name="estado">${ESTADOS_REP.map(t => `<option ${t === r.estado ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
   <div class="dos"><label>Cliente o contacto<input name="nombre" required value="${esc(r.nombre || '')}" list="tv-repcli"><datalist id="tv-repcli">${clientes.map(c => `<option>${esc(c)}</option>`).join('')}</datalist></label><label>Teléfono<input name="telefono" type="tel" value="${esc(r.telefono || '')}"></label></div>
   <div class="dos"><label>Dirección<input name="direccion" value="${esc(r.direccion || '')}"></label><label>Población<input name="poblacion" value="${esc(r.poblacion || '')}"></label></div>
   <div class="dos"><label>Email<input name="email" type="email" value="${esc(r.email || '')}"></label><label>Equipo <small>modelo o nº de serie</small><input name="equipo" value="${esc(r.equipo || '')}"></label></div>
   <label>Avería o motivo<textarea name="averia" rows="3">${esc(r.averia || '')}</textarea></label>
   <div class="dos"><label>Ticket de posventa <small>opcional</small><input name="ticket" value="${esc(r.ticket || '')}"></label><label class="chk" style="align-self:end"><input type="checkbox" name="cobrar" ${r.cobrar ? 'checked' : ''}> Se factura al cliente <small>(no en garantía)</small></label></div>
   ${name === '+' ? '' : `<p class="lead" style="font-size:13px;margin:8px 0 0">${r.fecha_cita ? `Cita ${fmtHora(r.fecha_cita)} · ${esc(r.tecnico || 'sin técnico')}` : 'Sin cita'}${r.trabajo ? ` · Trabajo: ${esc(r.trabajo)}` : ''}${r.horas ? ` · ${r.horas} h` : ''}${matsDe(r).length ? ` · ${matsDe(r).length} material(es)` : ''}${r.salida_stock ? ' · ' + enlaceErp('stock-entry/' + encodeURIComponent(r.salida_stock), r.salida_stock) : ''}${r.factura ? ' · ' + enlaceErp('sales-invoice/' + encodeURIComponent(r.factura), r.factura) : ''}</p>
   <div class="bar" style="margin-top:8px"><button type="button" data-repcita="${esc(r.name)}">Cita</button><button type="button" data-repparte="${esc(r.name)}">Parte</button>${r.estado === 'Hecha' && r.cobrar && !r.factura ? `<button type="button" data-repfac="${esc(r.name)}">Preparar factura</button>` : ''}${botonesFichaje({ reparacion: r.name, lugar: [r.direccion, r.poblacion].filter(Boolean).join(', ') })}</div>`}`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">${name === '+' ? 'Crear' : 'Guardar'}</button>`,
  async f => { const d = Object.fromEntries(new FormData(f)); d.cobrar = f.cobrar.checked ? 1 : 0; const cli = d.nombre && clientes.includes(d.nombre) ? d.nombre : null;
    if (name === '+') { const n = await crear({ doctype: 'TV Reparacion', ...d, cliente: cli }); D.reparaciones.unshift(n); toast(`Reparación ${n.name} creada`); }
    else { await fijar('TV Reparacion', name, { ...d, cliente: cli || r.cliente || null }); Object.assign(r, d); toast('Guardada'); }
    pintar(); });
}
function formCitaRep(name) {
  const r = (D.reparaciones || []).find(x => x.name === name); if (!r) return;
  abrirCajon(`Cita · ${sinDemo(r.nombre)}`, `<div class="dos"><label>Fecha y hora<input name="fecha" type="datetime-local" required value="${r.fecha_cita ? r.fecha_cita.slice(0, 16).replace(' ', 'T') : ''}"></label>
   <label>Técnico<select name="tecnico"><option value="">—</option>${(D.montadores || []).filter(m => m.activo).map(m => `<option ${m.nombre === r.tecnico ? 'selected' : ''}>${esc(m.nombre)}</option>`).join('')}</select></label></div>
   <p class="lead" style="font-size:12px;margin:0">El técnico la ve en «Mis montajes» el día de la cita, con el botón del parte.</p>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar cita</button>`,
  async f => { const c = { fecha_cita: f.fecha.value.replace('T', ' ') + ':00', tecnico: f.tecnico.value || null, estado: ['Pendiente de cita', 'Citada'].includes(r.estado) ? 'Citada' : r.estado };
    await fijar('TV Reparacion', name, c); Object.assign(r, c); pintar(); toast('Cita guardada'); });
}
async function formParteRep(name) {
  const r = (D.reparaciones || []).find(x => x.name === name); if (!r) return;
  if (!D.stock) await cargarStock();
  const ms = matsDe(r), adj = await lista('File', ['file_name', 'file_url'], [['attached_to_doctype', '=', 'TV Reparacion'], ['attached_to_name', '=', name]], 'creation asc', 50).catch(() => []);
  const disp = D.stock.filter(i => i.rep > 0 || ms.some(m => m.item_code === i.item_code));
  const fila = (m = {}, i) => `<div class="dos" style="grid-template-columns:3fr 1fr"><label>${i === 0 ? 'Material del almacén' : ''}<select name="m_item_${i}"><option value="">—</option>${disp.map(x => `<option value="${esc(x.item_code)}" ${x.item_code === m.item_code ? 'selected' : ''}>${esc(x.item_name)} · quedan ${fmtN(x.rep)}</option>`).join('')}</select></label><label>${i === 0 ? 'Cantidad' : ''}<input name="m_qty_${i}" type="number" min="0" step="1" value="${m.qty || ''}"></label></div>`;
  const fotos = adj.filter(a => esImagen(a.file_url));
  abrirCajon(`Parte · ${sinDemo(r.nombre)}`, `<p class="lead" style="font-size:13px;margin:0 0 8px">${esc(r.averia || '')}</p>
   <label>Trabajo realizado<textarea name="trabajo" rows="4" required>${esc(r.trabajo || '')}</textarea></label>
   <div class="dos"><label>Horas<input name="horas" type="number" min="0" step="0.25" value="${r.horas || ''}"></label><label class="chk" style="align-self:end"><input type="checkbox" name="hecha" ${r.estado === 'Hecha' ? 'checked' : 'checked'}> Trabajo terminado</label></div>
   <h3 style="margin:12px 0 6px">Material usado</h3>${r.salida_stock ? `<p>Ya descontado del almacén: ${enlaceErp('stock-entry/' + encodeURIComponent(r.salida_stock), r.salida_stock)} (${ms.map(m => `${fmtN(m.qty)} × ${esc(m.item_name)}`).join(', ')})</p>` : [0, 1, 2, 3].map(i => fila(ms[i], i)).join('')}
   ${!r.salida_stock && !disp.length ? '<p class="vacio" style="padding:4px 0">No hay material en el almacén de repuestos. Cómpralo con «+ Compra sin obra» (destino: esta reparación).</p>' : ''}
   <h3 style="margin:12px 0 6px">Fotos</h3>${fotos.length ? `<div class="galeria">${fotos.map(a => `<a href="${esc(a.file_url)}" target="_blank" rel="noopener"><img src="${esc(a.file_url)}" alt="" loading="lazy"></a>`).join('')}</div>` : ''}
   <div class="dos"><label>Antes<input name="antes" type="file" accept="image/*" multiple></label><label>Cómo ha quedado<input name="despues" type="file" accept="image/*" multiple></label></div>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar parte</button>`,
  async f => {
    const nuevos = r.salida_stock ? ms : [0, 1, 2, 3].map(i => ({ item_code: f['m_item_' + i]?.value, qty: +f['m_qty_' + i]?.value || 0 })).filter(m => m.item_code && m.qty > 0)
      .map(m => { const x = D.stock.find(s => s.item_code === m.item_code); if (m.qty > x.rep) throw new Error(`Solo quedan ${fmtN(x.rep)} de ${x.item_name} en el almacén de repuestos`); return { ...m, item_name: x.item_name, coste: x.coste }; });
    for (const [campo, pref] of [['antes', 'foto-antes'], ['despues', 'foto-despues']]) for (const fl of [...f[campo].files]) await subirArchivo(new File([fl], `${pref}-${fl.name}`, { type: fl.type }), 'TV Reparacion', name, null, true);
    const c = { trabajo: f.trabajo.value.trim(), horas: +f.horas.value || 0, materiales: JSON.stringify(nuevos), estado: f.hecha.checked ? 'Hecha' : 'En curso' };
    if (nuevos.length && !r.salida_stock) {
      const se = await crear({ doctype: 'Stock Entry', stock_entry_type: 'Material Issue', purpose: 'Material Issue', company: CFG.empresa, posting_date: hoy, set_posting_time: 1, tv_reparacion: name, remarks: `Material de la reparación ${name} · ${r.nombre}`,
        items: nuevos.map(m => ({ item_code: m.item_code, qty: m.qty, s_warehouse: ALM_REP, expense_account: CFG.cuentaCoste })) });
      await validar(await leer('Stock Entry', se.name)); c.salida_stock = se.name; D.stock = null;
    }
    await fijar('TV Reparacion', name, c); Object.assign(r, c); pintar(); toast(`Parte guardado${c.salida_stock ? ' · material descontado del almacén' : ''}`);
  });
}
// Factura de la reparación: mano de obra (TV-REP) a la tarifa por hora + material a su coste con el margen; queda en borrador para confirmarla.
async function facturaReparacion(name) {
  const r = (D.reparaciones || []).find(x => x.name === name); if (!r) return;
  if (!r.cliente) { const ya = (await lista('Customer', ['name', 'disabled'], [['customer_name', '=', r.nombre]], 'disabled asc', 1))[0];
    if (ya?.disabled) await fijar('Customer', ya.name, { disabled: 0 }); // ficha de Onlevel en reserva: se reactiva
    r.cliente = ya?.name || (await crear({ doctype: 'Customer', customer_name: r.nombre, customer_type: 'Individual', customer_group: 'Individual', territory: 'Spain', mobile_no: r.telefono || null, email_id: r.email || null }).catch(async () => crear({ doctype: 'Customer', customer_name: r.nombre }))).name;
    await fijar('TV Reparacion', name, { cliente: r.cliente }); }
  const tax = await leer('Sales Taxes and Charges Template', CFG.impuestos).catch(() => null), k = 1 + margenRep() / 100;
  const items = [{ item_code: 'TV-REP', qty: 1, rate: Math.round((r.horas || 1) * tarifaRep() * 100) / 100, price_list_rate: Math.round((r.horas || 1) * tarifaRep() * 100) / 100, description: `Mano de obra: ${fmtN(r.horas || 1)} h × ${eur(tarifaRep())}/h · ${r.tipo} ${r.name}: ${r.trabajo || r.averia || ''}`.slice(0, 500) },
    ...matsDe(r).map(m => ({ item_code: m.item_code, qty: m.qty, rate: Math.round((m.coste || 0) * k * 100) / 100, update_stock: 0, description: m.item_name }))];
  const si = await crear({ doctype: 'Sales Invoice', company: CFG.empresa, customer: r.cliente, posting_date: hoy, set_posting_time: 1, currency: 'EUR', selling_price_list: CFG.tarifa, remarks: `Reparación ${r.name}`, items,
    ...(tax ? { taxes_and_charges: tax.name, taxes: tax.taxes.map(t => ({ charge_type: t.charge_type, account_head: t.account_head, description: t.description, rate: t.rate, cost_center: t.cost_center })) } : {}) });
  await fijar('TV Reparacion', name, { factura: si.name, estado: 'Facturada' }); Object.assign(r, { factura: si.name, estado: 'Facturada' });
  pintar(); toast(`Factura ${si.name} en borrador (${eur(si.grand_total)}): confírmala en Finanzas → Cobros y facturas`);
}
// Compras sin obra: para el almacén de repuestos, para una reparación o gasto general. Pedido a proveedor validado; al llegar, «Recibido».
function formCompraSinObra(prev = {}) {
  if (!D.stock) { cargarStock().then(() => formCompraSinObra(prev)); return; }
  const fila = (i, l = {}) => `<div class="dos" style="grid-template-columns:3fr 1fr 1fr"><label>${i ? '' : 'Artículo'}<select name="i_${i}"><option value="">—</option><option value="*" ${l.item === '*' ? 'selected' : ''}>Otro (escribir abajo)</option>${D.stock.map(x => `<option value="${esc(x.item_code)}" ${x.item_code === l.item ? 'selected' : ''}>${esc(x.item_name)}</option>`).join('')}</select></label><label>${i ? '' : 'Cantidad'}<input name="q_${i}" type="number" min="0" step="1" value="${l.qty || ''}"></label><label>${i ? '' : 'Precio €/ud'}<input name="p_${i}" type="number" min="0" step="0.01" value="${l.precio ?? ''}"></label></div>`;
  const reps = (D.reparaciones || []).filter(r => !['Facturada', 'Cancelada'].includes(r.estado));
  abrirCajon('Compra sin obra', `<p class="lead" style="font-size:13px;margin:0 0 8px">Para reponer el almacén, para una reparación o mantenimiento, o un gasto general. Las compras de una obra se hacen desde su pedido.</p>
   <div class="dos"><label>Proveedor<select name="prov" required><option value="">—</option>${D.proveedores.map(p => `<option ${p === prev.prov ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label><label>Para<select name="destino">${['Almacén', 'Reparación', 'Gasto general'].map(x => `<option ${x === (prev.destino || 'Almacén') ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
   <label>Reparación <small>si es para una</small><select name="rep"><option value="">—</option>${reps.map(r => `<option value="${esc(r.name)}" ${r.name === prev.rep ? 'selected' : ''}>${esc(r.name)} · ${esc(sinDemo(r.nombre))}</option>`).join('')}</select></label>
   ${[0, 1, 2, 3, 4].map(i => fila(i, i === 0 ? prev : {})).join('')}
   <label>Descripción de «Otro»<input name="otro" placeholder="Qué es: se guarda como servicio o gasto"></label>
   <div class="dos"><label>Fecha prevista de entrega<input name="fecha" type="date" value="${masDias(hoy, 7)}"></label><label>Nota para el proveedor<input name="nota"></label></div>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Hacer el pedido</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f)); if (d.destino === 'Reparación' && !d.rep) throw new Error('Elige la reparación');
    const ls = [0, 1, 2, 3, 4].map(i => ({ item: d['i_' + i], qty: +d['q_' + i] || 0, precio: +d['p_' + i] || 0 })).filter(l => l.item && l.qty > 0);
    if (!ls.length) throw new Error('Añade al menos un artículo con cantidad');
    const items = ls.map(l => { const x = D.stock.find(s => s.item_code === l.item);
      return l.item === '*' ? { item_code: 'TV-CMP-001', item_name: (d.otro || 'Compra').slice(0, 140), description: d.otro || 'Compra sin obra', qty: l.qty, rate: l.precio, schedule_date: d.fecha }
        : { item_code: l.item, qty: l.qty, rate: l.precio || x?.coste || 0, schedule_date: d.fecha, warehouse: ALM_REP }; });
    const po = await crear({ doctype: 'Purchase Order', supplier: d.prov, company: CFG.empresa, transaction_date: hoy, schedule_date: d.fecha, currency: 'EUR', buying_price_list: CFG.tarifaCostes, destino_compra: d.destino, tv_reparacion: d.rep || null, set_warehouse: ALM_REP, items,
      ...(d.nota ? { terms: d.nota } : {}) });
    await validar(await leer('Purchase Order', po.name));
    if (d.rep) await fijar('TV Reparacion', d.rep, { compra: po.name });
    await recargar(); toast(`Pedido ${po.name} a ${d.prov} hecho`);
  });
}
function bloqueComprasSinObra() {
  const xs = (D.comprasSinObra || []).filter(p => p.destino_compra && p.docstatus < 2 && (st.filtroCompras === 'todas' || (p.per_billed || 0) < 100 || (p.per_received || 0) < 100));
  return `<div class="bar" style="margin-top:18px"><h2 style="margin:0">Compras sin obra</h2><button data-act="compra-sin-obra" style="margin-left:auto">+ Compra sin obra</button><button data-v="stock">Stock</button></div>
  ${xs.length ? `<div class="tabla"><table><tr><th>Proveedor y pedido</th><th>Para</th><th class="n">Importe</th><th>Recibido</th><th>Facturado</th><th></th></tr>${xs.map(p => `<tr><td><b>${esc(sinDemo(p.supplier))}</b><br><small>${enlaceErp('purchase-order/' + encodeURIComponent(p.name), p.name)} · ${fmt(p.transaction_date)}</small></td><td>${esc(p.destino_compra || '—')}${p.tv_reparacion ? '<br><small>' + esc(p.tv_reparacion) + '</small>' : ''}</td><td class="n">${eur(p.grand_total)}</td><td>${Math.round(p.per_received || 0)} %</td><td>${Math.round(p.per_billed || 0)} %</td>
    <td class="n" style="white-space:nowrap">${p.docstatus === 1 && (p.per_received || 0) < 100 ? `<button data-recibirpo="${esc(p.name)}">Recibido</button>` : ''}${p.docstatus === 1 && (p.per_billed || 0) < 100 ? ` <a class="btn" href="${erp('purchase-order/' + encodeURIComponent(p.name))}" target="_blank" rel="noopener" title="En ERPNext: Crear → Factura de compra">Factura ↗</a>` : ''}</td></tr>`).join('')}</table></div>` : '<p class="vacio">Ninguna pendiente. Para reponer repuestos o comprar para una reparación, «+ Compra sin obra».</p>'}`;
}
async function recibirCompra(po) {
  const pr = await call('erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_receipt', { source_name: po });
  Object.assign(pr, { posting_date: hoy, set_posting_time: 1 }); (pr.items || []).forEach(i => { if (!i.warehouse) i.warehouse = ALM_REP; });
  const g = await crear(pr); await validar(await leer('Purchase Receipt', g.name));
  D.stock = null; await recargar(); toast(`Recibido: ${g.name}. El material ya está en el almacén de repuestos`);
}
function vStock() {
  if (!D.stock) { cargarStock().then(pintar).catch(e => { D.stock = []; toast(e.message, true); }); return '<h1>Stock</h1><p class="vacio">Leyendo el almacén…</p>'; }
  const Q = norm(st.stq || ''), xs = D.stock.filter(i => !Q || norm(i.item_name + ' ' + i.item_code).includes(Q)), bajos = D.stock.filter(i => i.minimo && i.rep < i.minimo);
  const valRep = D.stock.reduce((t, i) => t + i.rep * i.coste, 0);
  return `<div class="bar" style="margin:0"><h1 style="margin:0">Stock</h1><input data-stq placeholder="Buscar artículo" value="${esc(st.stq || '')}" style="max-width:240px;margin-left:auto"><button data-act="nuevo-articulo">+ Artículo</button><button class="pri" data-act="compra-sin-obra">+ Compra</button></div>
  <p class="lead">Repuestos y material del ${esc(ALM_REP.replace(' - TV', ''))} para reparaciones y mantenimiento. Los equipos de las obras están en sus almacenes de obra (columna «En obras y equipos»).</p>
  <div class="kpis"><div class="kpi"><small>Valor en repuestos</small><b>${eur(valRep)}</b><span>a coste</span></div><div class="kpi"><small>Bajo mínimo</small><b ${bajos.length ? 'style="color:var(--red)"' : ''}>${bajos.length}</b><span>${bajos.length ? 'pedir' : 'todo bien'}</span></div><div class="kpi"><small>Artículos</small><b>${D.stock.length}</b><span>con control de stock</span></div></div>
  <div class="tabla"><table><thead><tr><th>Artículo</th><th class="n">Repuestos</th><th class="n">Mínimo</th><th class="n">En obras y equipos</th><th class="n">Coste</th><th></th></tr></thead><tbody>${xs.map(i => `<tr><td><b>${esc(i.item_name)}</b><br><small style="color:var(--mut)">${esc(i.item_code)} · ${esc(i.item_group)}</small></td>
   <td class="n" ${i.minimo && i.rep < i.minimo ? 'style="color:var(--red);font-weight:700"' : ''}>${fmtN(i.rep)} ${esc(i.stock_uom || '')}</td><td class="n"><input data-stmin="${esc(i.item_code)}" type="number" min="0" step="1" value="${i.minimo || ''}" style="width:64px" title="Al bajar de aquí sale en Hoy para pedirlo"></td>
   <td class="n">${fmtN(i.otros)}</td><td class="n">${eur(i.coste)}</td><td class="n" style="white-space:nowrap"><button data-stpedir="${esc(i.item_code)}">Pedir</button> <button data-stajustar="${esc(i.item_code)}" title="Recuento: deja el almacén de repuestos con la cantidad que hay de verdad">Recuento</button></td></tr>`).join('')}</tbody></table></div>`;
}
function formArticulo() {
  abrirCajon('Nuevo artículo de stock', `<div class="dos"><label>Código<input name="code" required placeholder="REC-CABLE-8"></label><label>Nombre<input name="nombre" required placeholder="Cable de acero 8 mm"></label></div>
   <div class="dos"><label>Unidad<select name="uom">${['Nos', 'Unit', 'Meter', 'Kg', 'Litre', 'Box'].map(u => `<option>${u}</option>`).join('')}</select></label><label>Coste aproximado €<input name="coste" type="number" min="0" step="0.01"></label></div>
   <label>Mínimo en el almacén de repuestos <small>al bajar de aquí avisa en Hoy</small><input name="min" type="number" min="0" step="1"></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Crear</button>`,
  async f => { const d = Object.fromEntries(new FormData(f));
    await crear({ doctype: 'Item', item_code: d.code.trim(), item_name: d.nombre.trim(), item_group: 'Recambios', stock_uom: d.uom, is_stock_item: 1, include_item_in_manufacturing: 0, valuation_rate: +d.coste || 0, is_purchase_item: 1, is_sales_item: 1,
      reorder_levels: +d.min ? [{ warehouse: ALM_REP, warehouse_group: 'Todos los almacenes - TV', warehouse_reorder_level: +d.min, warehouse_reorder_qty: +d.min, material_request_type: 'Purchase' }] : [] });
    D.stock = null; pintar(); toast('Artículo creado'); });
}
async function fijarMinimo(code, min) {
  const it = await leer('Item', code); const ro = (it.reorder_levels || []).find(r => r.warehouse === ALM_REP);
  if (ro) { ro.warehouse_reorder_level = min; ro.warehouse_reorder_qty = ro.warehouse_reorder_qty || min; } else it.reorder_levels = [...(it.reorder_levels || []), { warehouse: ALM_REP, warehouse_group: 'Todos los almacenes - TV', warehouse_reorder_level: min, warehouse_reorder_qty: min, material_request_type: 'Purchase' }];
  await call('frappe.client.save', { doc: it }); const x = D.stock.find(s => s.item_code === code); if (x) x.minimo = min; toast('Mínimo guardado');
}
function formRecuento(code) {
  const x = D.stock.find(s => s.item_code === code); if (!x) return;
  abrirCajon(`Recuento · ${x.item_name}`, `<p class="lead" style="font-size:13px">En la app constan <b>${fmtN(x.rep)}</b> en el almacén de repuestos. Escribe lo que hay de verdad: la diferencia se apunta como ajuste de existencias (cuenta 610).</p>
   <label>Cantidad contada<input name="qty" type="number" min="0" step="1" required value="${x.rep}"></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar recuento</button>`,
  async f => { const q = +f.qty.value; if (q === x.rep) return;
    const sr = await crear({ doctype: 'Stock Reconciliation', company: CFG.empresa, purpose: 'Stock Reconciliation', posting_date: hoy, set_posting_time: 1, items: [{ item_code: code, warehouse: ALM_REP, qty: q, valuation_rate: x.coste || 0.01 }] });
    await validar(await leer('Stock Reconciliation', sr.name)); D.stock = null; pintar(); toast(`Recuento guardado (${sr.name})`); });
}
// Impagados: facturas confirmadas con saldo y vencidas, por antigüedad (0-30, 31-60, 61-90, más de 90 días) y por cliente,
// con el circuito de reclamación por pasos (email → llamada → requerimiento → burofax → vía judicial) apuntado en la factura.
const PASOS_RECL = ['1 · Aviso por email', '2 · Llamada', '3 · Requerimiento por escrito', '4 · Burofax', '5 · Vía judicial / abogado', 'Acuerdo de pago'];
const TRAMOS_IMP = [['0-30', 0, 30, '#e9a03b'], ['31-60', 31, 60, '#e07b39'], ['61-90', 61, 90, '#d1495b'], ['+90', 91, 1e9, '#8b1e2d']];
const vencidas = () => (D.facturas || []).filter(f => f.docstatus === 1 && (f.outstanding_amount || 0) > 0.5 && f.due_date && f.due_date < hoy).map(f => ({ ...f, dias: diasDesde(f.due_date) }));
const siguientePaso = f => { const i = PASOS_RECL.indexOf(f.reclamacion_nivel); return i < 0 ? PASOS_RECL[0] : i >= 4 ? null : PASOS_RECL[i + 1]; };
// Toca reclamar si nunca se ha hecho, o si el último paso tiene más de 7 días y no hay acuerdo.
const tocaReclamar = f => f.reclamacion_nivel !== 'Acuerdo de pago' && (!f.reclamacion_fecha || diasDesde(f.reclamacion_fecha) >= 7) && !!siguientePaso(f);
function vImpagados() {
  const xs = vencidas(), tot = xs.reduce((t, f) => t + f.outstanding_amount, 0), pend = (D.facturas || []).filter(f => f.docstatus === 1 && f.outstanding_amount > 0.5).reduce((t, f) => t + f.outstanding_amount, 0);
  const porTramo = TRAMOS_IMP.map(([t, a, b, c]) => ({ t, c, v: xs.filter(f => f.dias >= a && f.dias <= b).reduce((s, f) => s + f.outstanding_amount, 0), n: xs.filter(f => f.dias >= a && f.dias <= b).length }));
  const porCli = {}; xs.forEach(f => { const o = porCli[f.customer] = porCli[f.customer] || { c: f.customer, v: 0, fs: [], tr: [0, 0, 0, 0] }; o.v += f.outstanding_amount; o.fs.push(f); o.tr[TRAMOS_IMP.findIndex(([, a, b]) => f.dias >= a && f.dias <= b)] += f.outstanding_amount; });
  const clis = Object.values(porCli).sort((a, b) => b.v - a.v), maxC = Math.max(1, ...clis.map(c => c.v));
  const fila = f => { const cli = (D.clientes || []).find(c => c.name === f.customer), sig = siguientePaso(f), toca = tocaReclamar(f);
    return `<tr><td>${erpDoc('Sales Invoice', f.name, f.name)}<br><small>vence ${fmt(f.due_date)}</small></td><td class="n"><b>${eur(f.outstanding_amount)}</b><br><small>de ${eur(f.grand_total)}</small></td>
     <td><span class="tag" style="background:${TRAMOS_IMP.find(([, a, b]) => f.dias >= a && f.dias <= b)[3]};color:#fff">${f.dias} días</span></td>
     <td>${f.reclamacion_nivel ? `<b>${esc(f.reclamacion_nivel)}</b><br><small>${fmt(f.reclamacion_fecha)}</small>` : '<span style="color:var(--mut)">sin reclamar</span>'}${f.reclamacion_nota ? `<br><small style="white-space:pre-wrap;color:var(--mut)">${esc(String(f.reclamacion_nota).split('\n').slice(-2).join('\n'))}</small>` : ''}</td>
     <td class="n" style="white-space:nowrap">${sig ? `<button class="${toca ? 'pri' : ''}" data-reclamar="${esc(f.name)}">${esc(sig.replace(/^\d · /, ''))}</button>` : ''}${cli?.mobile_no ? ' ' + botonWhatsApp(cli.mobile_no, 'vencimiento', { nombre: String(sinDemo(cli.customer_name) || '').split(' ')[0], factura: f.name, importe: eur(f.outstanding_amount), vence_txt: `venció el ${fmt(f.due_date)} y sigue pendiente` }) : ''}</td></tr>`; };
  return `<h1>Impagados</h1><p class="lead">Facturas confirmadas que han pasado su vencimiento sin cobrarse del todo, por antigüedad. Cada reclamación se apunta en la factura con su fecha y nota; si el último paso tiene más de 7 días, el botón sale en rojo y aparece en Hoy.</p>
  <div class="kpis"><div class="kpi"><small>Vencido sin cobrar</small><b style="color:${tot ? 'var(--red)' : 'inherit'}">${eur(tot)}</b><span>${xs.length} factura(s) · ${clis.length} cliente(s)</span></div>
   <div class="kpi"><small>Pendiente total</small><b>${eur(pend)}</b><span>vencido y por vencer</span></div>
   <div class="kpi"><small>Más de 90 días</small><b ${porTramo[3].v ? 'style="color:#8b1e2d"' : ''}>${eur(porTramo[3].v)}</b><span>${porTramo[3].n} factura(s): valorar provisión</span></div>
   <div class="kpi"><small>Toca reclamar</small><b>${xs.filter(tocaReclamar).length}</b><span>sin paso en 7 días</span></div></div>
  ${tot ? `<h2>Antigüedad</h2><div class="ctl-stack" style="height:28px;border-radius:6px">${porTramo.filter(x => x.v).map(x => `<span style="flex:${x.v};background:${x.c}" title="${x.t} días: ${eur(x.v)}"></span>`).join('')}</div>
   <div class="ctl-ley" style="font-size:13px;margin-top:6px">${porTramo.map(x => `<span><i style="background:${x.c}"></i>${x.t} días: <b>${eur(x.v)}</b> (${x.n})</span>`).join('')}</div>
   <h2>Por cliente</h2><div class="ctl-lista">${clis.map(c => `<div class="ctl-fila" style="grid-template-columns:minmax(150px,1.2fr) 3fr auto"><div class="ctl-nom"><b>${esc(sinDemo(c.c))}</b><small>${c.fs.length} factura(s) · la más antigua ${Math.max(...c.fs.map(f => f.dias))} días</small></div>
     <div class="ctl-bar"><div class="ctl-stack" style="width:${Math.max(6, c.v / maxC * 100)}%;height:14px">${c.tr.map((v, i) => v ? `<span style="flex:${v};background:${TRAMOS_IMP[i][3]}"></span>` : '').join('')}</div></div><div class="ctl-val"><b>${eur(c.v)}</b></div></div>`).join('')}</div>
   <h2>Facturas</h2><div class="tabla"><table><tr><th>Factura</th><th class="n">Pendiente</th><th>Vencida</th><th>Reclamación</th><th></th></tr>${xs.sort((a, b) => b.dias - a.dias).map(fila).join('')}</table></div>` : '<p class="vacio">No hay facturas vencidas sin cobrar. 👍</p>'}
  <p class="lead" style="font-size:13px">El aviso por email sale solo (recordatorio de cobro en Mensajes y avisos) cuando está activado; aquí se apunta lo que se hace a mano. Una deuda de más de 6 meses reclamada puede deducirse en el Impuesto sobre Sociedades: coméntalo con la gestoría.</p>`;
}
function formReclamar(name) {
  const f = (D.facturas || []).find(x => x.name === name); if (!f) return; const sig = siguientePaso(f);
  abrirCajon(`Reclamación · ${f.name}`, `<p class="lead" style="font-size:13px;margin:0 0 8px">${esc(sinDemo(f.customer))} · ${eur(f.outstanding_amount)} pendientes · vencida hace ${diasDesde(f.due_date)} días${f.reclamacion_nivel ? ` · último paso: ${esc(f.reclamacion_nivel)} (${fmt(f.reclamacion_fecha)})` : ''}</p>
   <label>Paso<select name="paso">${PASOS_RECL.map(p => `<option ${p === sig ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
   <label>Qué ha pasado <small>se guarda en el historial de la factura</small><textarea name="nota" rows="3" required placeholder="Ej.: llamado, dice que paga el viernes; o: burofax enviado, nº…"></textarea></label>
   <label>Fecha<input name="fecha" type="date" value="${hoy}" max="${hoy}"></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Apuntar</button>`,
  async x => { const nota = `${fmt(x.fecha.value)} · ${x.paso.value}: ${x.nota.value.trim()}`, hist = [f.reclamacion_nota, nota].filter(Boolean).join('\n');
    await fijar('Sales Invoice', name, { reclamacion_nivel: x.paso.value, reclamacion_fecha: x.fecha.value, reclamacion_nota: hist });
    Object.assign(f, { reclamacion_nivel: x.paso.value, reclamacion_fecha: x.fecha.value, reclamacion_nota: hist }); pintar(); toast('Reclamación apuntada'); });
}
// IVA y modelos: borrador del 303 (trimestral) y del 347 (anual) desde las facturas confirmadas, y la lista del cierre del ejercicio.
// Son borradores para la gestoría: la presentación la hace ella con su programa.
async function cargarImpuestos(ano) {
  const E = CFG.empresa, f = [['company', '=', E], ['docstatus', '=', 1], ['posting_date', 'between', [ano + '-01-01', ano + '-12-31']]];
  const [v, c, cli, pro] = await Promise.all([
    lista('Sales Invoice', ['name', 'customer', 'posting_date', 'net_total', 'total_taxes_and_charges', 'grand_total', 'is_return'], f, 'posting_date asc', 0),
    lista('Purchase Invoice', ['name', 'supplier', 'posting_date', 'net_total', 'total_taxes_and_charges', 'grand_total', 'is_return', 'bill_no'], f, 'posting_date asc', 0),
    lista('Customer', ['name', 'customer_name', 'tax_id'], [], null, 0), lista('Supplier', ['name', 'supplier_name', 'tax_id'], [], null, 0)]);
  st.imp = { ano, v, c, cli, pro };
}
function vImpuestos() {
  const ano = st.impAno || hoy.slice(0, 4);
  if (!st.imp || st.imp.ano !== ano) { cargarImpuestos(ano).then(pintar).catch(e => toast(e.message, true)); return '<h1>IVA y modelos</h1><p class="vacio">Leyendo las facturas del año…</p>'; }
  const { v, c, cli, pro } = st.imp, T = q => x => Math.ceil(+x.posting_date.slice(5, 7) / 3) === q;
  const tri = [1, 2, 3, 4].map(q => { const vs = v.filter(T(q)), cs = c.filter(T(q)), s = (a, k) => a.reduce((t, x) => t + (x[k] || 0), 0);
    return { q, bv: s(vs, 'net_total'), iv: s(vs, 'total_taxes_and_charges'), bc: s(cs, 'net_total'), ic: s(cs, 'total_taxes_and_charges'), nv: vs.length, nc: cs.length }; });
  const qAct = Math.ceil(+hoy.slice(5, 7) / 3), maxI = Math.max(1, ...tri.flatMap(t => [t.iv, t.ic]));
  // 347: clientes y proveedores con más de 3.005,06 € en el año (IVA incluido), por trimestres.
  const m347 = (xs, k, L, nom) => Object.values(xs.reduce((m, x) => { const o = m[x[k]] = m[x[k]] || { n: x[k], t: 0, q: [0, 0, 0, 0] }; o.t += x.grand_total || 0; o.q[Math.ceil(+x.posting_date.slice(5, 7) / 3) - 1] += x.grand_total || 0; return m; }, {}))
    .filter(o => o.t > 3005.06).map(o => { const p = L.find(x => x.name === o.n); return { ...o, nombre: p?.[nom] || o.n, nif: p?.tax_id || '' }; }).sort((a, b) => b.t - a.t);
  const v347 = m347(v, 'customer', cli, 'customer_name'), c347 = m347(c, 'supplier', pro, 'supplier_name'), sinNif = [...v347, ...c347].filter(o => !o.nif).length;
  const tabla347 = (xs, t) => xs.length ? `<h3 style="margin:14px 0 6px">${t}</h3><div class="tabla"><table><tr><th>Nombre</th><th>NIF</th><th class="n">1T</th><th class="n">2T</th><th class="n">3T</th><th class="n">4T</th><th class="n">Año</th></tr>${xs.map(o => `<tr><td>${esc(sinDemo(o.nombre))}</td><td>${o.nif ? esc(o.nif) : '<span class="tag amb">falta NIF</span>'}</td>${o.q.map(x => `<td class="n">${eur(x)}</td>`).join('')}<td class="n"><b>${eur(o.t)}</b></td></tr>`).join('')}</table></div>` : '';
  const fin = +ano < +hoy.slice(0, 4) || hoy.slice(5) >= '12-15';
  return `<div class="bar" style="margin:0"><h1 style="margin:0">IVA y modelos</h1><label style="margin-left:auto">Año<select data-impano>${[0, 1, 2].map(i => String(+hoy.slice(0, 4) - i)).map(a => `<option ${a === ano ? 'selected' : ''}>${a}</option>`).join('')}</select></label></div>
  <p class="lead">Borradores calculados desde las facturas confirmadas, para revisarlos con la gestoría antes de presentar. Desde el 21-dic-2026 el IVA de compras va a su cuenta 472 (soportado) y el de ventas a la 477 (repercutido).</p>
  <h2>Modelo 303 · IVA trimestral</h2>
  <div class="tabla"><table><tr><th>Trimestre</th><th class="n">Base ventas</th><th class="n">IVA repercutido</th><th class="n">Base compras</th><th class="n">IVA soportado</th><th class="n">Resultado</th><th style="width:30%"></th></tr>
   ${tri.map(t => { const r = t.iv - t.ic; return `<tr ${t.q === qAct && ano === hoy.slice(0, 4) ? 'style="background:var(--soft,#f6f7f9)"' : ''}><td><b>${t.q}T</b><br><small>${t.nv} ventas · ${t.nc} compras</small></td><td class="n">${eur(t.bv)}</td><td class="n">${eur(t.iv)}</td><td class="n">${eur(t.bc)}</td><td class="n">${eur(t.ic)}</td>
    <td class="n"><b style="color:${r > 0 ? 'var(--red)' : '#2e7d32'}">${r >= 0 ? 'A ingresar ' + eur(r) : 'A compensar ' + eur(-r)}</b></td>
    <td><div class="bala" style="height:8px"><span class="bala-r" style="top:0;bottom:0;width:${t.iv / maxI * 100}%;background:#d1495b"></span></div><div class="bala" style="height:8px"><span class="bala-r" style="top:0;bottom:0;width:${t.ic / maxI * 100}%;background:#3d7bd9"></span></div></td></tr>`; }).join('')}</table></div>
  <div class="ctl-ley" style="font-size:12px;margin:4px 0 0"><span><i style="background:#d1495b"></i>repercutido (ventas)</span><span><i style="background:#3d7bd9"></i>soportado (compras)</span><span>Plazos: 1T hasta el 20 de abril, 2T hasta el 20 de julio, 3T hasta el 20 de octubre, 4T hasta el 30 de enero.</span></div>
  <h2>Modelo 347 · operaciones con terceros de más de 3.005,06 €</h2>
  <p class="lead" style="font-size:13px">Importes con IVA, por trimestres. Se presenta en febrero del año siguiente.${sinNif ? ` <b>${sinNif} sin NIF</b>: complétalo en su ficha antes de presentarlo.` : ''}</p>
  ${tabla347(v347, 'Clientes (ventas)')}${tabla347(c347, 'Proveedores (compras)')}${!v347.length && !c347.length ? '<p class="vacio">Nadie supera los 3.005,06 € este año.</p>' : ''}
  <h2>Cierre del ejercicio ${esc(ano)}</h2>
  <ol class="lead" style="font-size:14px">
   <li>Todas las facturas del año confirmadas: ${(D.facturas || []).filter(f => f.docstatus === 0 && String(f.posting_date || '').startsWith(ano)).length} de venta en borrador · ${(D.facturasProv || []).filter(f => f.docstatus === 0 && String(f.posting_date || '').startsWith(ano)).length} de compra en borrador.</li>
   <li>Banco conciliado al 31 de diciembre (Finanzas → Banco) y <a href="#comprobaciones">Comprobaciones</a> en verde.</li>
   <li>Recuento del stock y de los almacenes de obra (Compras → Stock → Recuento).</li>
   <li>Amortizaciones del año, si hay inmovilizado (las apunta la gestoría).</li>
   <li>Modelo 303 del 4T y 390 (resumen anual del IVA, la suma de los cuatro trimestres de arriba).</li>
   <li>Cerrar el ejercicio en ERPNext: el resultado pasa a la 129 «Resultado del ejercicio». ${fin ? enlaceErp('period-closing-voucher/new', 'Crear el cierre ↗') : '<span style="color:var(--mut)">disponible a partir del 15 de diciembre</span>'}</li>
   <li>Enviar el <a href="#balance">Diario para la gestoría</a> del año.</li></ol>`;
}
// Calendario semanal: quién, dónde y cuándo. Una fila por montador y un día por columna, con sus montajes, reparaciones y las horas apuntadas.
// Arrastrar no hace falta: se pulsa una casilla para ver o cambiar ese trabajo.
const COL_OBRA = ['#3d7bd9', '#7b5ea7', '#2a9d8f', '#e9a03b', '#d1495b', '#5c7cfa', '#0b7285', '#a61e4d'];
const lunesDe = d => { const x = pd(d), w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
function vCalendario() {
  const L = st.calL || lunesDe(hoy), dias = [0, 1, 2, 3, 4, 5].map(i => masDias(L, i)), nomD = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const mons = (D.montadores || []).filter(m => m.activo), colP = {}; let ci = 0; const col = p => colP[p] = colP[p] || COL_OBRA[ci++ % COL_OBRA.length];
  const tareas = D.proyectos.filter(p => p.status !== 'Cancelled').flatMap(p => p.tareas.filter(t => t.tecnico && t.exp_start_date && t.status !== 'Cancelled').map(t => ({ t, p })));
  const enDia = (t, d) => f10(t.exp_start_date) <= d && d <= f10(t.exp_end_date || t.exp_start_date);
  const cel = (m, d) => {
    const ts = tareas.filter(({ t }) => t.tecnico === m.nombre && enDia(t, d)), rs = (D.reparaciones || []).filter(r => r.tecnico === m.nombre && f10(r.fecha_cita) === d && !['Cancelada'].includes(r.estado));
    const hs = (D.partes || []).filter(x => (x.montador || x.operario) === m.nombre && f10(x.fecha) === d).reduce((a, x) => a + (x.horas || 0), 0), fest = !laborable(d);
    const choque = ts.length + rs.length > 1;
    return `<td class="cal-c ${fest ? 'cal-f' : ''} ${d === hoy ? 'cal-hoy' : ''} ${choque ? 'cal-x' : ''}">${ts.map(({ t, p }) => `<button class="cal-b" style="background:${col(p.name)}" data-tarea="${esc(t.name)}" title="${esc(t.subject)}${t.status === 'Completed' ? ' · acabado' : ''}">${esc(sinDemo(p.customer || p.name))}<small>${esc(sinNum(t.subject).replace(/^Montaje · /, ''))}${poblacionDe(p) ? ' · ' + esc(poblacionDe(p)) : ''}</small></button>`).join('')}
      ${rs.map(r => `<button class="cal-b cal-r" data-repedit="${esc(r.name)}">🔧 ${esc(sinDemo(r.nombre))}<small>${(r.fecha_cita || '').slice(11, 16)}${r.poblacion ? ' · ' + esc(r.poblacion) : ''}</small></button>`).join('')}
      ${hs ? `<span class="cal-h">${fmtN(hs)} h apuntadas</span>` : ''}${!ts.length && !rs.length && !fest ? '<span class="cal-libre">libre</span>' : ''}${choque ? '<span class="cal-h" style="color:var(--red)">⚠ dos trabajos</span>' : ''}</td>`;
  };
  const vis = (D.visitas || []).filter(v => v.estado === 'Agendada' && v.fecha && dias.includes(f10(v.fecha)));
  const libres = mons.map(m => ({ m, n: dias.filter(d => laborable(d) && !tareas.some(({ t }) => t.tecnico === m.nombre && enDia(t, d)) && !(D.reparaciones || []).some(r => r.tecnico === m.nombre && f10(r.fecha_cita) === d)).length }));
  return `<div class="bar" style="margin:0"><h1 style="margin:0">Calendario de montadores</h1><div style="margin-left:auto;display:flex;gap:6px"><button data-calsem="-7">←</button><button data-calsem="hoy">Esta semana</button><button data-calsem="7">→</button></div></div>
  <p class="lead">Semana del ${fmt(L, { day: 'numeric', month: 'long' })} al ${fmt(dias[5], { day: 'numeric', month: 'long' })}. Cada color es una obra; 🔧 reparación; en gris los festivos. Pulsa un trabajo para abrirlo.</p>
  <div class="kpis">${libres.map(({ m, n }) => `<div class="kpi"><small>${esc(m.nombre)}</small><b>${5 - Math.min(5, n)}/5</b><span>${n ? n + ' día(s) libre(s)' : 'semana completa'}</span></div>`).join('')}</div>
  <div class="tabla cal"><table><tr><th></th>${dias.map((d, i) => `<th class="${d === hoy ? 'cal-hoy' : ''}">${nomD[i]} ${+d.slice(8)}${!laborable(d) && i < 5 ? '<br><small>festivo</small>' : ''}</th>`).join('')}</tr>
   ${mons.map(m => `<tr><th class="cal-m">${esc(m.nombre)}<br><small>${esc(m.tipo || '')}</small></th>${dias.map(d => cel(m, d)).join('')}</tr>`).join('')}
   ${vis.length ? `<tr><th class="cal-m">Visitas<br><small>comerciales</small></th>${dias.map(d => `<td class="cal-c">${vis.filter(v => f10(v.fecha) === d).map(v => `<button class="cal-b cal-v" data-exp="${esc(v.name)}">${esc(sinDemo(v.nombre))}<small>${v.fecha.slice(11, 16)}${v.poblacion ? ' · ' + esc(v.poblacion) : ''}</small></button>`).join('')}</td>`).join('')}</tr>` : ''}</table></div>
  <p class="lead" style="font-size:13px">Para programar un montaje: Obras y montajes → Tablero de montajes → «Programar». Las reparaciones se citan en Reparaciones.</p>`;
}
function formVisita(previo = {}) {
  abrirCajon(previo.titulo || 'Nueva visita técnica', `
   <div class="dos"><label>Origen<select name="origen">${ORIGENES.filter(o => o !== 'Web').map(o => `<option ${o === (previo.origen || 'Email') ? 'selected' : ''}>${o}</option>`).join('')}</select></label><label>Cliente o contacto<input name="nombre" required value="${esc(previo.lead_name || previo.company_name || '')}"></label></div>
   <div class="dos"><label>Teléfono<input name="telefono" type="tel"></label><label>Email<input name="email" type="email"></label></div>
   <div class="dos"><label>Dirección de la obra<input name="direccion"></label><label>Población<input name="poblacion"></label></div>
   <label>Producto de interés <small>opcional</small><select name="producto"><option value="">—</option>${D.productos.filter(p => p.is_sales_item).map(p => `<option value="${esc(p.item_code)}">${esc(p.item_name)}</option>`).join('')}</select></label>
   <div class="dos"><label>Fecha y hora de la visita <small>vacío = por agendar</small><input name="fecha" type="datetime-local"></label><label>Técnico<input name="tecnico" list="tv-tecv"><datalist id="tv-tecv">${[...new Set((D.visitas || []).map(v => v.tecnico).concat(D.tecnicos || []).filter(Boolean))].map(x => `<option>${esc(x)}</option>`).join('')}</datalist></label></div>
   ${selComercial()}
   <label>Notas <small>si llega por email, pega aquí el mensaje</small><textarea name="notas" rows="4"></textarea></label>
   <p class="lead" style="margin:0;font-size:12px">Se crea el lead en el CRM y su visita técnica. La oferta se prepara cuando la visita esté realizada.</p>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Crear lead y visita</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f));
    const utm = await asegurarUTM({ utm_source: d.origen });
    const lead = await crear({ doctype: 'Lead', ...utm, lead_name: d.nombre.trim(), mobile_no: d.telefono || null, email_id: d.email || null, city: d.poblacion || null, company: CFG.empresa, status: 'Lead' });
    const fecha = d.fecha ? d.fecha.replace('T', ' ') + ':00' : null;
    const v = await crear({ doctype: 'TV Visita', estado: fecha ? 'Agendada' : 'Pendiente de agendar', origen: d.origen, nombre: d.nombre.trim(), telefono: d.telefono || null, email: d.email || null, direccion: d.direccion || null, poblacion: d.poblacion || null, producto: d.producto || null, fecha, tecnico: d.tecnico || null, comercial: d.comercial || null, notas: d.notas || null, lead: lead.name, utm_source: d.origen });
    st.visita = v.name; await recargar(); ir('expediente', { exp: v.name }); toast(`Lead ${lead.name} y visita ${v.name} creados`);
  });
}
// Selector del comercial que lleva el expediente (usuarios con un tipo que «ve solo lo suyo» o con rol de ventas). Por defecto, quien lo crea si es comercial.
function selComercial(actual) {
  const asig = Object.keys(TIPOS_ASIGNADOS).filter(n => TIPOS_ASIGNADOS[n].some(t => PERFILES[t]?.soloLoSuyo));
  const com = (D.usuarios || []).filter(u => u.enabled && (asig.includes(u.name) || u.roles?.includes('Sales User')));
  asig.filter(n => !com.some(u => u.name === n)).forEach(n => com.push({ name: n }));
  const yo = soloLoSuyo() ? USUARIO.id : '', val = actual ?? yo;
  if (!com.length && !val) return '';
  return `<label>Comercial que lo lleva <small>lo verá en su Hoy</small><select name="comercial"><option value="">—</option>${[...new Set([...com.map(u => u.name), val].filter(Boolean))].map(n => { const u = com.find(x => x.name === n); return `<option value="${esc(n)}"${n === val ? ' selected' : ''}>${esc(u?.full_name || n)}</option>`; }).join('')}</select></label>`;
}
function formAgendar(name) {
  const v = D.visitas.find(x => x.name === name);
  abrirCajon(`Agendar visita · ${sinDemo(v.nombre)}`, `
   ${v.notas ? `<p class="lead" style="margin:0;white-space:pre-wrap">${esc(v.notas)}</p>` : ''}
   <div class="dos"><label>Fecha y hora<input name="fecha" type="datetime-local" required value="${v.fecha ? v.fecha.slice(0, 16).replace(' ', 'T') : ''}"></label><label>Técnico<input name="tecnico" required value="${esc(v.tecnico || '')}" list="tv-tecv2"><datalist id="tv-tecv2">${[...new Set((D.visitas || []).map(x => x.tecnico).concat(D.tecnicos || []).filter(Boolean))].map(x => `<option>${esc(x)}</option>`).join('')}</datalist></label></div>
   <div class="dos"><label>Dirección de la obra<input name="direccion" value="${esc(v.direccion || '')}"></label><label>Población<input name="poblacion" value="${esc(v.poblacion || '')}"></label></div>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Agendar</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f));
    await fijar('TV Visita', name, { estado: 'Agendada', fecha: d.fecha.replace('T', ' ') + ':00', tecnico: d.tecnico, direccion: d.direccion || null, poblacion: d.poblacion || null });
    if (v.lead) await fijar('Lead', v.lead, { status: 'Interested' }).catch(() => null);
    await recargar(); toast('Visita agendada');
  });
}
function formRealizada(name) {
  const v = D.visitas.find(x => x.name === name);
  abrirCajon(`Visita realizada · ${sinDemo(v.nombre)}`, `
   <label>Resultado <small>medidas, hueco, tipo de escalera, accesos, observaciones</small><textarea name="resultado" rows="6" required>${esc(v.resultado || '')}</textarea></label>
   <label>Producto recomendado<select name="producto"><option value="">—</option>${D.productos.filter(p => p.is_sales_item).map(p => `<option value="${esc(p.item_code)}" ${p.item_code === v.producto ? 'selected' : ''}>${esc(p.item_name)}</option>`).join('')}</select></label>
   <label class="chk"><input type="checkbox" name="ofertar" checked> Preparar la oferta ahora</label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f));
    await fijar('TV Visita', name, { estado: 'Realizada', resultado: d.resultado, producto: d.producto || null, fecha: v.fecha && v.fecha <= ahoraHHMM() ? v.fecha : ahoraHHMM() });
    await recargar(); toast('Visita realizada');
    if (f.ofertar.checked) setTimeout(() => ofertaDesdeVisita(name), 60);
  });
}
function formCancelarVisita(name) {
  abrirCajon('Cancelar visita', `<label>Motivo<input name="motivo" required placeholder="El cliente ya no está interesado, presupuesto de otra empresa…"></label>`,
  `<button type="button" data-cerrar>Volver</button><button class="pri" type="submit">Cancelar visita</button>`,
  async f => { await fijar('TV Visita', name, { estado: 'Cancelada', motivo_cancelacion: f.motivo.value }); await recargar(); toast('Visita cancelada'); });
}
function ofertaDesdeVisita(name) {
  const v = D.visitas.find(x => x.name === name); const p = v.producto && D.productos.find(x => x.item_code === v.producto);
  if (st.vista !== 'expediente') ir('ofertas'); formOferta({ cliente: v.cliente || v.nombre, direccion: v.direccion, poblacion: v.poblacion, visita: v.name, lineas: p ? [{ item_code: p.item_code, qty: 1, dto: p.descuento_catalogo || 0 }] : [] });
}

// ---------------------------------------------------------------- OFERTAS
const ESTADO_OF = q => q.docstatus === 0 ? ['Borrador', 'mut'] : q.status === 'Ordered' ? ['Aceptada · pedido', 'ok'] : q.status === 'Lost' ? ['Perdida', 'red'] : q.status === 'Expired' ? ['Caducada', 'red'] : ['Enviada', ''];
const FILTROS_OF = [['todas', 'Todas', () => true], ['borrador', 'Borrador', q => q.docstatus === 0], ['enviada', 'Enviada', q => q.docstatus === 1 && q.status === 'Open' && !['Enviada para firma', 'Firmada'].includes(q.estado_firma)],
  ['firma', 'Pendiente de firma', q => q.docstatus === 1 && q.status === 'Open' && q.estado_firma === 'Enviada para firma'], ['firmada', 'Firmada sin pedido', q => q.docstatus === 1 && q.status === 'Open' && q.estado_firma === 'Firmada'],
  ['aceptada', 'Aceptada · pedido', q => q.status === 'Ordered'], ['perdida', 'Perdida', q => q.status === 'Lost'], ['caducada', 'Caducada', q => q.status === 'Expired']];
const editableOf = q => q.docstatus === 1 && q.status === 'Open' && q.estado_firma !== 'Firmada' && !q.pedido;
function vOfertas() {
  const F = FILTROS_OF.find(x => x[0] === (st.filtroOf || 'todas')) || FILTROS_OF[0], B = norm(st.buscaOf || '');
  const qs = D.ofertas.filter(F[2]).filter(q => !B || norm([q.name, q.customer_name, q.party_name, q.poblacion_obra].join(' ')).includes(B));
  const sel = qs.find(q => q.name === st.oferta) || qs[0];
  const filtros = `<div class="bar">${FILTROS_OF.map(([k, t, fn]) => { const n = D.ofertas.filter(fn).length; return k !== 'todas' && !n ? '' : `<button data-fof="${k}" class="${F[0] === k ? 'on' : ''}">${t} (${n})</button>`; }).join('')}<input data-buscaof placeholder="Buscar cliente, nº o población" value="${esc(st.buscaOf || '')}" style="max-width:240px"></div>`;
  return `<h1>Ofertas</h1><p class="lead">Presupuestos de TECNI-VALLÈS en ERPNext. Al aceptarla el cliente, «Aceptada» crea el pedido con cobros 50/40/10, el proyecto (Gantt) y el pedido de compra a ON LEVEL.</p>
  <div class="bar"><button class="pri" data-act="nueva-oferta">+ Nueva oferta con el configurador</button><button data-act="oferta-libre" title="Líneas a mano, sin configurador">Oferta libre</button></div>
  ${filtros}
  ${qs.length ? `<div class="split"><div class="list">${qs.map(q => { const [t, c] = ESTADO_OF(q); return `<button class="row ${q === sel ? 'sel' : ''}" data-ofe="${esc(q.name)}"><span>${esc(sinDemo(q.customer_name || q.party_name))}<br><small>${esc(q.name)} · ${fmt(q.transaction_date)}</small></span><span style="text-align:right">${eur(q.net_total)}<br><span class="tag ${c}">${t}</span></span></button>`; }).join('')}</div>
  <div>${detalleOferta(sel)}</div></div>` : `<p class="vacio">${D.ofertas.length ? 'No hay ofertas con ese filtro.' : 'Todavía no hay ofertas.'}</p>`}`;
}
function textoOferta(q) {
  return `Hola,\n\nTe enviamos la oferta ${q.name} de TECNI-VALLÈS:\n${q.lineas.map(l => `• ${nomLinea(l)} × ${l.qty}: ${eur(l.amount)}`).join('\n')}\nTotal: ${eur(q.grand_total)} (IVA incluido).\nValidez hasta el ${fmt(q.valid_till, { day: 'numeric', month: 'long', year: 'numeric' })}.\n\nForma de pago: 50 % a la aceptación (Bizum o transferencia), 40 % a la entrega del material y 10 % tras la revisión de la instalación.\n\nPara aceptarla, responde a este mensaje con tu conformidad. Quedamos a tu disposición.\n\nTECNI-VALLÈS`;
}
function detalleOferta(q) {
  if (!q) return '';
  const [t, c] = ESTADO_OF(q), so = q.pedido && D.pedidos.find(s => s.name === q.pedido), pr = so && D.proyectos.find(p => p.sales_order === so.name);
  const paso = q.docstatus === 0 ? 1 : !so ? 2 : so.cobrado <= 0 ? 3 : (so.per_billed || 0) > 0 ? 5 : 4;
  const pdf = `/printview?doctype=Quotation&name=${encodeURIComponent(q.name)}&format=${encodeURIComponent(CFG.formatoOferta)}&no_letterhead=0&trigger_print=1`;
  return `<div class="box"><div class="bar" style="justify-content:space-between;margin:0"><h2 style="margin:0">${esc(sinDemo(q.customer_name || q.party_name))}</h2><span class="tag ${c}">${t}</span></div>
   <p class="lead" style="margin:4px 0 0">${(() => { const v = st.vista !== 'expediente' && (D.visitas || []).find(x => x.oferta === q.name); return v ? `<button class="lnk" data-exp="${esc(v.name)}">Abrir expediente</button> · ` : ''; })()}${enlaceErp('quotation/' + encodeURIComponent(q.name), q.name)} · ${fmt(q.transaction_date, { day: 'numeric', month: 'long', year: 'numeric' })} · válida hasta ${fmt(q.valid_till)}</p>
   ${st.vista === 'expediente' ? '' : `<div class="pasos">${['Oferta', 'Enviada', 'Aceptada · pedido', 'Anticipo 50 %', 'Facturada'].map((n, i) => `<div class="paso ${i + 1 < paso ? 'ok' : i + 1 === paso ? 'act' : ''}">${i + 1}. ${n}</div>`).join('')}</div>`}
   <table><tr><th>Producto</th><th class="n">Ud.</th><th class="n">Dto.</th><th class="n">Importe</th></tr>${q.lineas.map(l => `<tr><td>${esc(nomLinea(l))}<br><small style="color:#666">${esc(l.item_code)}</small></td><td class="n">${l.qty}</td><td class="n">${l.discount_percentage ? l.discount_percentage + ' %' : '—'}</td><td class="n">${eur(l.amount)}</td></tr>`).join('')}
   <tr><td colspan="3" class="n">Base</td><td class="n">${eur(q.net_total)}</td></tr><tr><td colspan="3" class="n"><b>Total con IVA</b></td><td class="n"><b>${eur(q.grand_total)}</b></td></tr></table>
   <div class="bar" style="margin-top:14px">
    ${q.docstatus === 0 && q.configuracion ? `<button class="pri" data-reconf="${esc(q.name)}">Reconfigurar</button>` : ''}${q.docstatus === 0 ? `<button class="${q.configuracion ? '' : 'pri'}" data-editar-of="${esc(q.name)}">Modificar oferta</button><button class="neg" data-enviar="${esc(q.name)}">Validar oferta</button>` : ''}
    ${editableOf(q) ? `<button data-revisar-of="${esc(q.name)}" title="La oferta validada se anula y se crea una nueva versión en borrador para modificarla">Modificar (nueva versión)</button>` : ''}
    <a class="btn" href="${pdf}" target="_blank" rel="noopener" title="Abre la oferta para imprimir o «Guardar como PDF»">PDF / imprimir</a>
    <button data-dossier="${esc(q.name)}" title="Oferta con la configuración en imágenes, las medidas, las fotos de la obra y los planos">Dossier con imágenes</button>
    <a class="btn" href="mailto:?subject=${encodeURIComponent('Oferta ' + q.name + ' · TECNI-VALLÈS')}&body=${encodeURIComponent(textoOferta(q))}">Email</a>
    <a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(textoOferta(q))}">WhatsApp</a>
    ${q.docstatus === 1 && q.status === 'Open' && q.estado_firma === 'Firmada' ? `<button class="pri" data-aceptar="${esc(q.name)}">Firmada → crear pedido y plan</button>` : ''}${so && (!pr || !pr.compras.length) ? `<button class="pri" data-aceptar="${esc(q.name)}">Completar plan de compra</button>` : ''}
   </div>
   ${bloqueFirma(q)}
   ${so ? `<h3 style="margin-top:16px">Pedido ${enlaceErp('sales-order/' + encodeURIComponent(so.name), so.name)}</h3>
    <table><tr><th>Plazo</th><th>Vence</th><th class="n">Importe</th></tr>${so.plazos.map(p => `<tr><td>${esc(p.payment_term || p.description || '')}</td><td>${fmt(p.due_date)}</td><td class="n">${eur(p.payment_amount)}</td></tr>`).join('')}</table>
    <p style="margin:8px 0 0">Cobrado ${eur(so.cobrado)} de ${eur(so.grand_total)}${so.cobroBorrador ? ` · anticipo ${enlaceErp('payment-entry/' + encodeURIComponent(so.cobroBorrador.name), so.cobroBorrador.name)} pendiente de validar (con justificante)` : ''}.</p>
    <div class="bar" style="margin-top:8px"><a class="btn" target="_blank" rel="noopener" href="/printview?doctype=Sales%20Order&name=${encodeURIComponent(so.name)}&format=${encodeURIComponent(CFG.formatoProforma)}&trigger_print=1">Proforma PDF / imprimir</a>${pr ? `<button data-irgantt="${esc(pr.name)}">Ver en el Gantt (${esc(pr.name)})</button>` : ''}</div>${pr?.compras.length ? `<table style="margin-top:8px"><tr><th>Compra</th><th>Proveedor</th><th class="n">Importe</th><th>Estado</th></tr>${pr.compras.map(c => `<tr><td>${enlaceErp('purchase-order/' + encodeURIComponent(c.name), c.name)}</td><td>${esc(c.supplier)}</td><td class="n">${c.net_total ? eur(c.net_total) : 'a confirmar'}</td><td>${c.docstatus === 0 ? 'Borrador' : esc(c.status)}</td></tr>`).join('')}<tr><td colspan="2" class="n">Coste</td><td class="n"><b>${eur(pr.compras.reduce((a, c) => a + (c.net_total || 0), 0))}</b></td><td>margen ${so.net_total ? Math.round((so.net_total - pr.compras.reduce((a, c) => a + (c.net_total || 0), 0)) / so.net_total * 100) + ' %' : '—'}</td></tr></table>` : ''}` : ''}
  </div>`;
}
function formRevisarOferta(name) {
  const q = D.ofertas.find(x => x.name === name);
  abrirCajon(`Modificar ${name}`, `<p class="lead" style="margin:0">La oferta ya está validada. ERPNext no permite cambiar un documento validado: se anula <b>${esc(name)}</b> y se crea una nueva versión en borrador (${esc(name)}-1) con el mismo contenido, documentos y visita, para que la modifiques y la vuelvas a validar.</p>
   ${q.estado_firma === 'Enviada para firma' ? '<p class="aviso">Tenía un enlace de firma enviado: se desactiva. Envía el nuevo cuando la valides.</p>' : ''}`,
  `<button type="button" data-cerrar>Volver</button><button class="pri" type="submit">Crear nueva versión</button>`,
  async () => {
    const doc = await leer('Quotation', name);
    await call('frappe.client.cancel', { doctype: 'Quotation', name });
    const limpia = r => { const x = { ...r }; ['name', 'parent', 'creation', 'modified', 'owner', 'modified_by', 'docstatus', 'idx'].forEach(k => delete x[k]); return x; };
    const nuevo = { ...limpia(doc), doctype: 'Quotation', amended_from: name, status: 'Draft', items: doc.items.map(limpia), taxes: (doc.taxes || []).map(limpia), payment_schedule: [],
      documentos: (doc.documentos || []).map(limpia), estado_firma: null, metodo_firma: null, firmante_nombre: null, firmante_dni: null, fecha_firma: null, firma_imagen: null, pdf_firmado: null, firma_huella: null, firma_token: null, firma_resumen: null };
    delete nuevo.__onload; delete nuevo.__last_sync_on;
    const n = await crear(nuevo);
    for (const v of (D.visitas || []).filter(v => v.oferta === name)) await fijar('TV Visita', v.name, { oferta: n.name });
    if (q.firma_token) await call('frappe.client.set_value', { doctype: 'Web Page', name: (await lista('Web Page', ['name'], [['route', '=', RUTA_FIRMA(q.firma_token)]]))[0]?.name || '-', fieldname: 'published', value: 0 }).catch(() => null);
    st.oferta = n.name; st.filtroOf = 'borrador'; await recargar(); toast(`${name} anulada · nueva versión ${n.name} en borrador`);
    setTimeout(() => q.configuracion ? reconfigurar(n.name) : formOferta({}, n.name), 60);
  });
}
// ---------------------------------------------------------------- COBROS, FACTURAS, COMPRAS Y BANCO
// Cobro: transferencia con justificante PDF (entrada de pago en borrador) → validar (casado con el extracto) → factura del hito
// en borrador; el anticipo lanza la producción. Compras: factura del proveedor con PDF → validar → pago con justificante → validar.
const tagEstado = t => `<span class="tag ${/^(Cobrado|Pagado|Pagada|Casado)/.test(t) ? 'ok' : /Vencid|Sin casar/.test(t) ? 'red' : /validar|Borrador|borrador/.test(t) ? 'mut' : ''}">${esc(t)}</span>`;
const verPdf = url => url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">PDF</a>` : '';
function filaHito(p) {
  const acc = p.estado === 'Por validar' ? `${verPdf(p.pe.justificante)}<button class="pri" data-validarcobro="${esc(p.pe.name)}">Validar cobro</button>`
    : p.estado === 'Cobrado' ? verPdf(p.pe?.justificante) : `<button class="pri" data-cobro="${esc(p.so.name + '|' + p.name)}">Registrar cobro</button>`;
  const fac = p.factura ? `${erpDoc('Sales Invoice', p.factura.name)} ${tagDoc(estadoFactura(p.factura), p.factura.docstatus)}${p.factura.docstatus === 0 && puede('finanzas') ? ` <button class="lnk" data-confirmarfac="${esc(p.factura.name)}">confirmar</button>` : ''}` : `<button class="lnk" data-facturar="${esc(p.so.name + '|' + p.name)}">Facturar</button>`;
  return `<tr><td>${esc(nombreHito(p))}<br><small>${fac}</small></td><td>${fmt(p.due_date)}</td><td class="n">${eur(p.payment_amount)}</td><td>${tagEstado(p.estado)}${p.pe?.movimiento_banco ? '<br><small>casado con el banco</small>' : ''}</td><td class="n" style="white-space:nowrap">${acc}</td></tr>`;
}
function formCobro(clave) {
  const [son, plazo] = clave.split('|'), so = D.pedidos.find(x => x.name === son), p = plazosCobro(so).find(x => x.name === plazo);
  abrirCajon(`Registrar cobro · ${nombreHito(p)}`, `
   <p class="lead" style="margin:0">${esc(sinDemo(so.customer))} · pedido ${esc(so.name)}</p>
   <div class="dos"><label>Importe recibido €<input name="importe" type="number" step="0.01" min="0.01" required value="${p.payment_amount}"></label><label>Fecha del cobro<input name="fecha" type="date" required value="${hoy}" max="${hoy}"></label></div>
   <div class="dos"><label>Forma de pago<select name="modo"><option value="Transferencia bancaria">Transferencia bancaria</option><option value="Bizum">Bizum</option><option value="Credit Card">Tarjeta (TPV)</option><option value="Cash">Efectivo</option></select></label>
   <label>Nº de operación / referencia<input name="ref" required placeholder="Referencia del banco, Bizum o TPV"></label></div>
   <label>Justificante (PDF, foto o captura) <small>se guarda privado, adjunto al cobro</small><input name="pdf" type="file" accept="application/pdf,image/*" required></label>
   <label class="chk"><input type="checkbox" name="bizumok"> Bizum de más de 1.000 €: confirmo el importe (los bancos suelen limitar Bizum por operación; para importes altos, mejor transferencia o varios cobros)</label>
   <p class="lead" style="margin:0;font-size:12px">El cobro queda pendiente de validar. Administración lo valida al comprobarlo en el banco (mejor si ya está casado con el extracto) y entonces se crea la factura del hito${p === plazosCobro(so)[0] ? ' y se lanza la producción' : ''}.</p>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Registrar cobro</button>`,
  async f => {
    const modo = f.modo.value, cuenta = CFG.cuentasCobro[modo] || CFG.cuentaBancoContable;
    if (modo === 'Bizum' && +f.importe.value > 1000 && !f.bizumok.checked) throw new Error('Un Bizum de más de 1.000 € es raro: los bancos suelen limitarlo por operación. Registra varios cobros o una transferencia, o marca la casilla si el importe es correcto.');
    // Si la factura del hito ya está confirmada, el cobro va contra la factura (baja lo pendiente); si no, es un anticipo del pedido.
    const contraFactura = p.factura && p.factura.docstatus === 1 && p.factura.outstanding_amount > 0.5;
    const pe = await call('erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry', contraFactura ? { dt: 'Sales Invoice', dn: p.factura.name, party_amount: +f.importe.value, bank_account: cuenta } : { dt: 'Sales Order', dn: so.name, party_amount: +f.importe.value, bank_account: cuenta });
    Object.assign(pe, { posting_date: f.fecha.value, reference_no: f.ref.value.trim(), reference_date: f.fecha.value, mode_of_payment: modo, paid_to: cuenta, bank_account: modo === 'Cash' ? null : CFG.cuentaBanco, tv_hito: p.name, paid_amount: +f.importe.value, received_amount: +f.importe.value });
    (pe.references || []).forEach(r => { r.allocated_amount = Math.min(+f.importe.value, r.outstanding_amount || +f.importe.value); if (p.payment_term && !contraFactura) r.payment_term = p.payment_term; });
    const g = await crear(pe);
    // Si el justificante no se puede subir, el cobro no se queda a medias: se borra y se puede repetir.
    const url = await subirArchivo(f.pdf.files[0], 'Payment Entry', g.name, 'justificante', true).catch(async e => { await call('frappe.client.delete', { doctype: 'Payment Entry', name: g.name }).catch(() => 0); throw new Error('No se pudo subir el justificante (' + e.message + '). No se ha registrado el cobro: prueba con otro PDF o una foto.'); });
    await fijar('Payment Entry', g.name, { justificante: url });
    await casarAutomatico().catch(() => 0);
    await recargar(); toast(`Cobro ${g.name} registrado: pendiente de validar`);
  });
}
function formValidarCobro(name) {
  const pe = D.pedidos.flatMap(so => so.cobros.map(c => ({ ...c, so }))).find(c => c.name === name); const so = pe.so;
  const ps = plazosCobro(so), p = ps.find(x => x.name === pe.tv_hito) || ps.find(x => x.estado !== 'Cobrado'), primero = p === ps[0];
  const mov = pe.movimiento_banco && (D.movimientos || []).find(m => m.name === pe.movimiento_banco);
  abrirCajon(`Validar cobro · ${nombreHito(p)}`, `
   <table><tr><td>Cliente</td><td>${esc(sinDemo(so.customer))}</td></tr><tr><td>Importe</td><td><b>${eur(pe.paid_amount)}</b></td></tr><tr><td>Fecha</td><td>${fmt(pe.posting_date)}</td></tr><tr><td>Referencia</td><td>${esc(pe.reference_no || '—')}</td></tr>
    <tr><td>Justificante</td><td>${pe.justificante ? verPdf(pe.justificante) : '<span class="tag red">falta</span>'}</td></tr>
    <tr><td>Extracto del banco</td><td>${mov ? `${tagEstado('Casado')} ${fmt(mov.date)} · ${esc(mov.description || '')}` : `${tagEstado('Sin casar')} <small>importa el extracto en Facturación → Banco</small>`}</td></tr></table>
   ${mov ? '' : '<label class="chk"><input type="checkbox" name="sinextracto"> Lo he comprobado en la banca online: validar sin extracto</label>'}
   <p class="lead" style="margin:0;font-size:13px">Al validar: se contabiliza el cobro (banco ↔ anticipos de clientes), se crea la factura del hito en borrador${primero ? ' y <b>se lanza la producción</b>: proyecto y Gantt, y los pedidos a fábrica y los trabajos subcontratados (albañil, pintor, montaje) pasan de borrador a <b>confirmados</b>' : ''}. El gasto (grupo 6) se contabiliza al registrar la factura de cada proveedor.</p>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Validar cobro</button>`,
  async f => {
    if (!pe.justificante) throw new Error('Falta el justificante del cobro');
    if (!mov && !f.sinextracto?.checked) throw new Error('Casa el cobro con el extracto o marca que lo has comprobado en el banco');
    await validar(await leer('Payment Entry', pe.name));
    if (mov) await conciliar(mov.name, 'Payment Entry', pe.name, pe.paid_amount).catch(e => console.warn('Conciliar', e));
    let msg = 'Cobro validado' + await trasCobro(so, p, primero);
    if (await conciliarCliente(so.customer).catch(() => 0)) msg += ' · aplicado a su factura';
    await recargar(); const fb = (D.facturas || []).find(x => x.docstatus === 0 && x.tv_hito === p?.name);
    if (fb && puede('finanzas')) { toast(msg + ` · la factura ${fb.name} sigue en borrador`); setTimeout(() => formConfirmarFactura(fb.name), 400); } else toast(msg);
  });
}
// Lo que pasa al validar un cobro (desde la app o desde ERPNext): factura del hito en borrador y, si es el anticipo, se lanza la producción.
async function trasCobro(so, p, primero) {
  let msg = '';
    if (primero && !D.proyectos.some(x => x.sales_order === so.name && x.compras.some(po => po.docstatus === 1))) {
      const plan = await crearPlan(await leer('Sales Order', so.name)); await recargar(); await completarPresupuestos().catch(() => 0);
      const prR = (await lista('Project', ['name', 'reserva'], [['name', '=', plan.proyecto]], null, 1))[0];
      const r = prR?.reserva ? { ok: 0, mal: [], reserva: true } : await confirmarCompras(plan.compras);
      if (r.reserva) msg += ' · reserva: los pedidos al proveedor quedan en borrador hasta «Pedir al proveedor»';
      msg += ` · producción lanzada: ${plan.proyecto}, ${r.ok} pedido(s) de compra y trabajos confirmados${r.fabrica ? ` · ON LEVEL: pedido ${r.fabrica.so}${r.fabrica.wo ? ' y orden de fabricación ' + r.fabrica.wo : ''}` : ''}${r.mal.length ? ` (${r.mal.length} sin confirmar: ${r.mal.join(', ')})` : ''}`;
    }
    if (primero) { const pr = (await lista('Project', ['name'], [['sales_order', '=', so.name]], null, 1))[0]; if (pr) { const f1 = (await lista('Task', ['name', 'subject', 'status'], [['project', '=', pr.name]], 'exp_start_date asc', 100)).find(t => /anticipo/i.test(t.subject) && t.status !== 'Completed'); if (f1) await fijar('Task', f1.name, { status: 'Completed', progress: 100, act_end_date: hoy }).catch(() => 0); } }
    // La factura va después del plan, para que lleve ya el proyecto de la obra.
    if (!p.factura) { await recargar(); const fa = await facturarHito(so, p); msg += ` · factura ${fa.name} en borrador`; }
  return msg;
}
// Factura de hito en borrador cuyo cobro se anuló y no hay otro: no se debe confirmar (sería facturar un cobro que no existe).
function facturasHuerfanas() {
  const vivos = new Set(D.pedidos.flatMap(s => s.cobros || []).filter(c => c.docstatus < 2 && c.tv_hito).map(c => c.tv_hito)), anul = new Set((D.cobrosAnul || []).map(c => c.tv_hito));
  return (D.facturas || []).filter(f => f.docstatus === 0 && f.tv_hito && anul.has(f.tv_hito) && !vivos.has(f.tv_hito));
}
async function lanzarCobrosValidados() {
  let n = 0;
  // Anticipos validados cuya factura del hito ya está confirmada y sigue pendiente: se aplican (evita tener el mismo dinero en 2130 y en clientes).
  const clientes = new Set(D.pedidos.filter(so => plazosCobro(so).some(p => p.pe?.docstatus === 1 && p.factura?.docstatus === 1 && p.factura.outstanding_amount > 0.5)).map(so => so.customer));
  for (const c of clientes) n += await conciliarCliente(c).catch(e => { console.warn('Conciliar', e); return 0; });
  for (const so of D.pedidos.filter(x => x.docstatus === 1)) { const ps = plazosCobro(so);
    for (const p of ps) { if (!(p.pe && p.pe.docstatus === 1)) continue; const primero = p === ps[0];
      if (!p.factura || (primero && !D.proyectos.some(x => x.sales_order === so.name && x.compras.some(po => po.docstatus === 1)))) { await trasCobro(so, p, primero); n++; } } }
  return n;
}
async function confirmarCompras(nombres) {
  // Cobrado el anticipo, los pedidos a fábrica y los trabajos subcontratados pasan de borrador a confirmados.
  const r = { ok: 0, mal: [] };
  for (const n of nombres) { const po = await leer('Purchase Order', n).catch(() => null); if (!po || po.docstatus !== 0) continue;
    if (!(po.grand_total > 0)) { r.mal.push(`${n} sin precio`); continue; }
    try { const v = await validar(po); r.ok++; const of = await crearOrdenFabrica(v).catch(e => { console.warn('Fábrica', e); return null; }); if (of) r.fabrica = of; } catch (e) { r.mal.push(n); } }
  return r;
}
async function facturarHito(so, p) {
  const ya = await lista('Sales Invoice', ['name'], [['tv_hito', '=', p.name], ['docstatus', '<', 2]], null, 1); if (ya.length) return ya[0];
  const si = await call('erpnext.selling.doctype.sales_order.sales_order.make_sales_invoice', { source_name: so.name });
  const parte = (p.invoice_portion || (p.payment_amount / so.grand_total * 100)) / 100;
  si.items.forEach(i => { const full = (so.lineas.find(l => l.name === i.so_detail) || {}).rate ?? i.rate; i.qty = (so.lineas.find(l => l.name === i.so_detail) || {}).qty ?? i.qty; i.rate = Math.round(full * parte * 100) / 100; i.price_list_rate = i.rate; i.discount_percentage = 0; i.margin_type = ''; });
  // La factura siempre lleva su obra: si aún no existe (se factura antes de cobrar), se crea el proyecto, sin lanzar compras.
  let prj = D.proyectos.find(x => x.sales_order === so.name)?.name || (await lista('Project', ['name'], [['sales_order', '=', so.name]], null, 1))[0]?.name || so.project || null;
  if (!prj) { const sod = await leer('Sales Order', so.name); prj = (await crear({ doctype: 'Project', project_name: `${(sod.items[0] || {}).item_name || 'Instalación'} · ${sod.customer_name || sod.customer} · ${sod.name}`, customer: sod.customer, company: sod.company, sales_order: sod.name, expected_start_date: hoy, project_template: CFG.plantillaProyecto })).name; }
  si.items.forEach(i => { i.project = prj; });
  Object.assign(si, { due_date: p.due_date && p.due_date > hoy ? p.due_date : hoy, project: prj, posting_date: hoy, set_posting_time: 1, tv_hito: p.name, remarks: `${nombreHito(p)} · pedido ${so.name}`, allocate_advances_automatically: 1, payment_terms_template: null, payment_schedule: [] });
  // Dos personas (o dos clics) a la vez: si al crear ya hay otra factura del mismo hito anterior a esta, se borra esta y se usa la primera.
  const g = await crear(si), todas = await lista('Sales Invoice', ['name', 'creation'], [['tv_hito', '=', p.name], ['docstatus', '<', 2]], 'creation asc', 10);
  if (todas.length > 1 && todas[0].name !== g.name) { await call('frappe.client.delete', { doctype: 'Sales Invoice', name: g.name }).catch(() => 0); return todas[0]; }
  return g;
}
// Notas, incidencias y control de calidad de la obra: comentarios del proyecto en ERPNext (se ven también en el ERP).
const TIPOS_NOTA = { nota: ['Nota', ''], incidencia: ['Incidencia', 'red'], 'calidad-ok': ['Control de calidad OK', 'ok'], 'calidad-ko': ['Control de calidad con defectos', 'red'], acuerdo: ['Acuerdo con el cliente', ''] };
function bloqueNotas(pr) {
  st.notas = st.notas || {};
  if (!st.notas[pr.name]) { st.notas[pr.name] = { cargando: true }; lista('Comment', ['name', 'content', 'owner', 'creation', 'comment_email'], [['reference_doctype', '=', 'Project'], ['reference_name', '=', pr.name], ['comment_type', '=', 'Comment']], 'creation desc', 100)
    .then(xs => { st.notas[pr.name] = { xs }; pintar(); }).catch(e => { st.notas[pr.name] = { xs: [], error: e.message }; }); }
  const N = st.notas[pr.name], tipoDe = c => (String(c.content).match(/^\[([a-z-]+)\]/) || [])[1] || 'nota', txt = c => String(c.content).replace(/^\[[a-z-]+\]\s*/, '').replace(/<[^>]+>/g, ' ');
  return `<h3 style="margin-top:14px">Notas, incidencias y control de calidad <small style="font-weight:400;color:var(--mut)">se guardan como comentarios de ${enlaceErp('project/' + encodeURIComponent(pr.name), pr.name)}</small></h3>
   <div class="bar"><button data-nota="${esc(pr.name)}">+ Anotar</button></div>
   ${N.cargando ? '<p class="vacio">Cargando…</p>' : N.xs.length ? `<table>${N.xs.map(c => { const [t, cl] = TIPOS_NOTA[tipoDe(c)] || TIPOS_NOTA.nota; return `<tr><td style="white-space:nowrap">${fmt(c.creation.slice(0, 10))}<br><small>${esc((c.comment_email || c.owner || '').split('@')[0])}</small></td><td><span class="tag ${cl}">${esc(t)}</span> ${esc(txt(c))}</td></tr>`; }).join('')}</table>` : '<p class="vacio">Sin anotaciones.</p>'}`;
}
function formNota(proyecto) {
  abrirCajon('Anotar en la obra', `<label>Tipo<select name="tipo">${Object.entries(TIPOS_NOTA).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
   <label>Qué ha pasado <small>p. ej. «ON LEVEL: acabados premium y estructura revisados, fotos en el parte» o «el cliente no paga las horas extra de albañilería»</small><textarea name="texto" rows="5" required></textarea></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar</button>`,
  async f => { await call('frappe.desk.form.utils.add_comment', { reference_doctype: 'Project', reference_name: proyecto, content: `[${f.tipo.value}] ${esc(f.texto.value.trim())}`, comment_email: USUARIO.id || '', comment_by: USUARIO.nombre || '' });
    st.notas[proyecto] = null; pintar(); toast('Anotación guardada en la obra'); });
}
function bloqueCompras(pr) {
  if (!pr.compras.length) return '';
  const enAlmacen = pr.compras.some(po => (po.lineasRec || []).some(l => /^OLQ-(ASC|PLAT|SILLA)/.test(l.item_code)));
  return `${pr.entrega ? `<p class="lead" style="margin:14px 0 0">Equipo entregado en obra el ${fmt(pr.entrega.posting_date)} · ${eur(pr.entrega.total_outgoing_value)} pasan de existencias (grupo 3) a coste de la obra (grupo 6) · ${enlaceErp('stock-entry/' + encodeURIComponent(pr.entrega.name), pr.entrega.name)}</p>` : enAlmacen ? `<div class="sig" style="margin-top:14px"><b>Equipo recibido en almacén</b><span>está en existencias (grupo 3) hasta que se entrega en obra</span><button class="pri" data-entregar="${esc(pr.name)}">Material entregado en obra</button></div>` : ''}
  <h3 style="margin-top:14px">Compras de la obra</h3><table><tr><th>Proveedor</th><th class="n">Importe</th><th>Estado</th><th></th></tr>${pr.compras.map(po => filaCompra(po)).join('')}</table>`;
}
// Un pedido a proveedor puede tener varias facturas (una por fase o entrega) y abonos del proveedor.
function resumenFacturasPO(po) {
  const fs = (po.facturas || []).filter(f => f.docstatus < 2), ok = fs.filter(f => f.docstatus === 1), nr = ok.filter(f => !f.is_return), S = (xs, k) => xs.reduce((t, f) => t + (f[k] || 0), 0);
  const pagos = fs.flatMap(f => f.pagos || []);
  return { fs, ok, nr, borrador: fs.find(f => f.docstatus === 0), pend: nr.find(f => f.outstanding_amount > 0.5), pendiente: S(ok, 'outstanding_amount'), netoFact: S(nr, 'net_total'), totalFact: S(ok, 'grand_total'), totalFactNr: S(nr, 'grand_total'),
    recibido: (po.lineasRec || []).reduce((t, l) => t + (l.amount || 0), 0), pagoBorrador: pagos.find(x => x.docstatus === 0), pagoOk: pagos.find(x => x.docstatus === 1), principal: fs.find(f => f.docstatus === 0) || nr.find(f => f.outstanding_amount > 0.5) || nr.slice(-1)[0] || fs[0] };
}
const importeCompra = po => { const R = resumenFacturasPO(po); return R.ok.length ? R.totalFact : po.grand_total; };
function estadoCompra(po) {
  const R = resumenFacturasPO(po);
  if (!R.fs.filter(f => !f.is_return).length) return po.docstatus === 0 ? 'Pedido en borrador' : (po.recepciones || []).length ? 'Hecho · factura pendiente de recibir' : 'Pedido confirmado';
  if (R.borrador) return 'Factura por validar';
  if (R.pagoBorrador) return 'Pago por validar';
  if (R.pendiente > 0.5) return 'Factura pendiente de pago';
  if (R.recibido - R.netoFact > 0.5) return 'Hecho · factura pendiente de recibir';
  if (po.docstatus === 1 && !['Closed', 'Completed'].includes(po.status) && (po.net_total || po.grand_total || 0) - R.netoFact > 0.5) return 'Facturado en parte';
  return 'Pagado';
}
// Equipo de almacén (fábrica): se recibe antes de facturar; si no, ERPNext deja el importe en «recibido pendiente de facturar» (2210) y ni es existencia ni coste de la obra.
const esEquipo = po => (po.lineas || []).some(l => /^OLQ-(ASC|PLAT|SILLA)/.test(l.item_code));
const equipoSinRecibir = po => po.docstatus === 1 && esEquipo(po) && !(po.recepciones || []).length;
function accionesCompra(po) {
  const R = resumenFacturasPO(po), fa = R.principal, e = estadoCompra(po), pg = R.pagoBorrador, pgOk = R.pagoOk;
  return (equipoSinRecibir(po) && fa ? `<button class="pri" data-recibir="${esc(po.name)}" title="La factura del equipo ya está registrada: falta la recepción para que entre en almacén y, al entregarlo, en el coste de la obra">⚠ Registrar recepción del equipo</button>` : '') + (e === 'Pedido en borrador' ? `<button data-editarpo="${esc(po.name)}">Modificar</button><button data-confirmarpo="${esc(po.name)}">Confirmar pedido</button>${esEquipo(po) ? '' : `<button class="pri" data-facprov="${esc(po.name)}">Registrar factura</button>`}`
    : e === 'Pedido confirmado' ? `<button ${esEquipo(po) ? 'class="pri" ' : ''}data-recibir="${esc(po.name)}" title="Contabiliza el gasto (grupo 6) contra facturas pendientes de recibir">${esEquipo(po) ? 'Equipo recibido en almacén' : 'Recibido / trabajo hecho'}</button>${esEquipo(po) ? '<small style="color:var(--mut)">el equipo se factura después de recibirlo</small>' : `<button class="pri" data-facprov="${esc(po.name)}">Registrar factura</button>`}`
    : e === 'Hecho · factura pendiente de recibir' ? `<button class="pri" data-facprov="${esc(po.name)}">Registrar factura</button>`
    : e === 'Facturado en parte' ? `<button data-recibir="${esc(po.name)}" title="Registra la siguiente fase o entrega">Recibido / trabajo hecho</button><button class="pri" data-facprov="${esc(po.name)}">Registrar factura</button>`
    : e === 'Factura por validar' ? `${verPdf(fa.factura_pdf)}<button class="pri" data-validarfacprov="${esc(fa.name)}">Validar factura</button>`
    : e === 'Factura pendiente de pago' ? `${verPdf(fa.factura_pdf)}<button class="pri" data-pagoprov="${esc(fa.name)}">Registrar pago</button>`
    : e === 'Pago por validar' ? `${verPdf(pg.justificante)}<button class="pri" data-validarpago="${esc(pg.name)}">Validar pago</button>`
    : `${verPdf(fa.factura_pdf)}${verPdf(pgOk?.justificante)}`);
}
function filaCompra(po, conProyecto) {
  const R = resumenFacturasPO(po), fa = R.principal, e = estadoCompra(po), pg = R.pagoBorrador, pgOk = R.pagoOk, acc = accionesCompra(po);
  const pr = conProyecto && D.proyectos.find(x => x.name === po.project);
  return `<tr><td>${esc(sinDemo(po.supplier))}<br><small>${erpDoc('Purchase Order', po.name)} ${tagDoc(ESTADO_PO[po.docstatus === 0 ? 'Draft' : po.status] || po.status, po.docstatus)}${fa ? ' · factura ' + erpDoc('Purchase Invoice', fa.name, fa.bill_no || fa.name) + ' ' + tagDoc(fa.docstatus === 0 ? 'Borrador' : fa.outstanding_amount > 0.5 ? 'Confirmada · pendiente de pago' : 'Confirmada · pagada', fa.docstatus) : ''}${pr ? ' · ' + esc(sinDemo(pr.customer || '')) : ''}${po.orden_fabricacion ? ' · fábrica ' + erpDoc('Work Order', po.orden_fabricacion) : ''}</small></td><td class="n">${eur(importeCompra(po))}${R.ok.length > 1 ? `<br><small>${R.ok.length} facturas</small>` : ''}</td><td>${tagEstado(e)}${pg?.movimiento_banco || pgOk?.movimiento_banco ? '<br><small>casado con el banco</small>' : ''}</td><td class="n" style="white-space:nowrap">${acc}</td></tr>`;
}
const buscarPO = n => D.proyectos.flatMap(p => p.compras).find(x => x.name === n);
function formFacturaProv(poName) {
  const po = buscarPO(poName);
  abrirCajon(`Factura de ${sinDemo(po.supplier)}`, `
   <p class="lead" style="margin:0">Pedido ${esc(po.name)} · ${eur(po.grand_total)} sin IVA</p>
   <div class="dos"><label>Nº de factura del proveedor<input name="bill_no" required></label><label>Fecha de la factura<input name="bill_date" type="date" required value="${hoy}" max="${hoy}"></label></div>
   <label>PDF de la factura<input name="pdf" type="file" accept="application/pdf,image/*" required></label>
   ${!esEquipo(po) && !(po.recepciones || []).length ? `<label class="chk"><input type="checkbox" name="hecho" checked> El trabajo está hecho: registrar también la recepción con la fecha de la factura <small>(si no, queda comprometido hasta marcarlo)</small></label>` : ''}
   <fieldset class="bomset"><legend>¿Factura más de lo pedido?</legend>
    <label>Concepto del adicional <small>p. ej. 30 h de fabricación por encima del presupuesto</small><input name="extra_concepto"></label>
    <div class="dos"><label>Horas adicionales<input name="extra_horas" type="number" step="0.5" min="0" value="0"></label><label>Importe adicional € (sin IVA)<input name="extra_importe" type="number" step="0.01" min="0" value="0"></label></div>
    <label class="chk"><input type="checkbox" name="extra_repercutido"> Se repercute al cliente</label>
    <label>Importe a facturar al cliente € (sin IVA) <small>solo si se repercute</small><input name="extra_cliente" type="number" step="0.01" min="0" value="0"></label></fieldset>
   <p class="lead" style="margin:0;font-size:12px">Se crea la factura de compra en borrador con las líneas del pedido, el adicional (si lo hay) y el IVA soportado. El adicional sube el coste real de la fase y de la obra; si no se repercute, baja el margen. Revisa que el total coincida con el PDF y valídala.</p>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Registrar factura</button>`,
  async f => {
    if (esEquipo(po) && !(po.recepciones || []).length) throw new Error('Es equipo de almacén: registra primero «Equipo recibido en almacén» y después la factura.');
    if (po.docstatus === 0) await validar(await leer('Purchase Order', po.name));
    // Paso juntado: en servicios, la recepción (gasto contra 4009) se registra en el mismo momento que la factura.
    if (f.hecho?.checked) { const prc = await call('erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_receipt', { source_name: po.name }); Object.assign(prc, { posting_date: f.bill_date.value, set_posting_time: 1, remarks: `Trabajo hecho · factura ${f.bill_no.value.trim()}` }); await validar(await crear(prc)); }
    const rec = await lista('Purchase Receipt Item', ['parent'], [['purchase_order', '=', po.name], ['docstatus', '=', 1]], 'creation asc', 1, 'Purchase Receipt');
    const pi = rec.length ? await call('erpnext.stock.doctype.purchase_receipt.purchase_receipt.make_purchase_invoice', { source_name: rec[0].parent })
      : await call('erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_invoice', { source_name: po.name });
    const tax = await leer('Purchase Taxes and Charges Template', CFG.impuestos).catch(() => null);
    Object.assign(pi, { bill_no: f.bill_no.value.trim(), bill_date: f.bill_date.value, posting_date: hoy, set_posting_time: 1 });
    const exI = +f.extra_importe.value || 0, exH = +f.extra_horas.value || 0, exC = f.extra_concepto.value.trim();
    if (exI > 0) { const base = pi.items[0], stock = (await call('frappe.client.get_value', { doctype: 'Item', filters: { name: base.item_code }, fieldname: 'is_stock_item' }))?.is_stock_item;
      pi.items.push({ item_code: stock ? 'TV-ADIC-FAB' : base.item_code, item_name: stock ? 'Adicional facturado por fábrica' : base.item_name, qty: 1, rate: exI, price_list_rate: exI, uom: base.uom, stock_uom: base.stock_uom, conversion_factor: 1, project: po.project, expense_account: stock ? null : base.expense_account, cost_center: base.cost_center,
      description: `Adicional: ${exC || 'trabajos adicionales'}${exH ? ` (${exH} h)` : ''}${f.extra_repercutido.checked ? '' : ' · no repercutido al cliente'}` });
      Object.assign(pi, { extra_concepto: exC || 'Trabajos adicionales', extra_horas: exH, extra_importe: exI, extra_repercutido: f.extra_repercutido.checked ? 1 : 0 }); }
    if (tax && !(pi.taxes || []).length) { pi.taxes_and_charges = tax.name; pi.taxes = tax.taxes.map(t => ({ charge_type: t.charge_type, account_head: t.account_head, description: t.description, rate: t.rate, cost_center: t.cost_center, category: t.category || 'Total', add_deduct_tax: t.add_deduct_tax || 'Add' })); }
    const g = await crear(pi);
    const url = await subirArchivo(f.pdf.files[0], 'Purchase Invoice', g.name, 'factura_pdf', true).catch(async e => { await call('frappe.client.delete', { doctype: 'Purchase Invoice', name: g.name }).catch(() => 0); throw new Error('No se pudo subir el PDF de la factura (' + e.message + '). No se ha registrado: prueba con otro PDF o una foto.'); });
    await fijar('Purchase Invoice', g.name, { factura_pdf: url });
    let extraMsg = '';
    if (exI > 0) {
      const pt = partidaDe(pi.items[0].item_code, pi.items[0].item_name), fase = D.tareas.find(t => t.project === po.project && FASE_PARTIDA[pt]?.[0].test(t.subject));
      if (fase && exH && !(D.partes || []).some(x => x.tarea === fase.name)) await fijar('Task', fase.name, { horas_reales: (fase.horas_reales || fase.expected_time || 0) + exH });
      if (f.extra_repercutido.checked && +f.extra_cliente.value > 0) {
        const so = D.pedidos.find(s => s.name === D.proyectos.find(x => x.name === po.project)?.sales_order), artV = { 'Albañilería': 'TV-SRV-ALB', 'Pintura': 'TV-SRV-PINT', 'Instalación eléctrica': 'TV-SRV-ELEC', 'Proyecto y licencias': 'TV-SRV-PROY', 'Montaje e instalación': 'TV-SRV-MONT-A', 'Desmontaje': 'TV-SRV-DESM' }[pt] || 'TV-OPC';
        const tax = await leer('Sales Taxes and Charges Template', CFG.impuestos).catch(() => null);
        const si = await crear({ doctype: 'Sales Invoice', company: CFG.empresa, customer: so?.customer, project: po.project, posting_date: hoy, set_posting_time: 1, currency: 'EUR', selling_price_list: CFG.tarifa, remarks: `Trabajos adicionales: ${exC}`,
          items: [{ item_code: artV, qty: 1, rate: +f.extra_cliente.value, price_list_rate: +f.extra_cliente.value, description: `Trabajos adicionales: ${exC}${exH ? ` (${exH} h)` : ''}`, project: po.project }],
          ...(tax ? { taxes_and_charges: tax.name, taxes: tax.taxes.map(t => ({ charge_type: t.charge_type, account_head: t.account_head, description: t.description, rate: t.rate, cost_center: t.cost_center })) } : {}) });
        extraMsg = ` · adicional repercutido: factura ${si.name} al cliente en borrador`;
      } else extraMsg = ' · adicional no repercutido: baja el margen de la obra';
    }
    await recargar(); toast(`Factura ${g.name} registrada: ${eur(g.grand_total)} con IVA${extraMsg}. Revísala y valídala`);
  });
}
// Almacén propio de cada obra (hijo del grupo del almacén de equipos). Si el usuario no puede crearlo, se queda el almacén común.
async function almacenObra(proyecto, base) {
  if (!proyecto) return null; const nombre = `Obra ${proyecto}`;
  const ya = await call('frappe.client.get_value', { doctype: 'Warehouse', filters: { warehouse_name: nombre, company: CFG.empresa }, fieldname: 'name' }).catch(() => null); if (ya?.name) return ya.name;
  try { const padre = base ? (await call('frappe.client.get_value', { doctype: 'Warehouse', filters: { name: base }, fieldname: 'parent_warehouse' }))?.parent_warehouse : null;
    return (await crear({ doctype: 'Warehouse', warehouse_name: nombre, company: CFG.empresa, ...(padre ? { parent_warehouse: padre } : {}) })).name;
  } catch (e) { console.warn('almacén de obra', e); toast('No se pudo crear el almacén de la obra: el equipo entra en el almacén común (pide a dirección permiso para crear almacenes)', true); return null; }
}
async function entregarEnObra(proyecto) {
  // El equipo de fábrica entra en existencias (grupo 3) al recibirlo; al entregarlo en obra sale a coste de la obra (grupo 6).
  const pr = D.proyectos.find(x => x.name === proyecto); if (pr.entrega) throw new Error('Ya está entregado');
  const ls = pr.compras.flatMap(po => po.lineasRec || []).map(l => ({ ...l })).filter(l => /^OLQ-(ASC|PLAT|SILLA)/.test(l.item_code));
  if (!ls.length) throw new Error('No hay equipo recibido en almacén para esta obra');
  const cc = (await call('frappe.client.get_value', { doctype: 'Company', filters: { name: CFG.empresa }, fieldname: 'cost_center' }))?.cost_center;
  // Si el equipo está en el almacén propio de la obra (recibido allí o trasladado), sale de ahí: así sale a su propio coste.
  const wObra = (await call('frappe.client.get_value', { doctype: 'Warehouse', filters: { warehouse_name: `Obra ${proyecto}`, company: CFG.empresa }, fieldname: 'name' }).catch(() => null))?.name;
  if (wObra) { const bins = await lista('Bin', ['item_code', 'actual_qty'], [['warehouse', '=', wObra]], null, 50).catch(() => []); ls.forEach(l => { const b = bins.find(x => x.item_code === l.item_code); if (b && b.actual_qty >= (l.qty || 1)) l.warehouse = wObra; }); }
  const se = await crear({ doctype: 'Stock Entry', stock_entry_type: 'Material Issue', purpose: 'Material Issue', company: CFG.empresa, project: proyecto, posting_date: hoy, set_posting_time: 1, remarks: `Entrega en obra · ${proyecto}`,
    items: ls.map(l => ({ item_code: l.item_code, qty: l.qty || 1, s_warehouse: l.warehouse, expense_account: CFG.cuentaCoste, cost_center: cc, project: proyecto, basic_rate: l.valuation_rate || l.amount })) });
  await validar(se);
  const tE = pr.tareas.find(t => t.type === 'Entrega' && t.status !== 'Completed'); if (tE) await fijar('Task', tE.name, { status: 'Completed', progress: 100, act_end_date: hoy }).catch(() => 0);
  const t = pr.tareas.find(x => /entrega/i.test(x.subject)); if (t && t.status !== 'Completed') await fijar('Task', t.name, { status: 'Completed', progress: 100 });
  await recargar(); toast(`Entregado en obra: ${se.name} · el equipo pasa de existencias a coste de la obra`);
}
async function formEditarPO(poName) {
  const po = await leer('Purchase Order', poName);
  if (po.docstatus !== 0) return toast('El pedido ya está confirmado: para cambiarlo, anúlalo y modifícalo en ERPNext', true);
  abrirCajon(`Modificar pedido ${po.name}`, `
   <p class="lead" style="margin:0">${esc(sinDemo(po.supplier))} · ${erpDoc('Purchase Order', po.name, 'abrir en ERPNext')}</p>
   <label>Fecha prevista de entrega<input name="schedule_date" type="date" required value="${(po.schedule_date || hoy).slice(0, 10)}"></label>
   <table><tr><th>Línea</th><th class="n">Cant.</th><th class="n">Precio €</th></tr>${po.items.map((i, k) => `<tr><td>${esc(i.item_name)}<br><small>${esc(String(i.description || '').replace(/<[^>]+>/g, ' ').slice(0, 140))}</small></td>
    <td class="n"><input name="qty_${k}" type="number" min="0" step="1" value="${i.qty}" style="width:70px"></td><td class="n"><input name="rate_${k}" type="number" min="0" step="0.01" value="${i.rate}" style="width:110px"></td></tr>`).join('')}</table>
   <p class="lead" style="margin:0;font-size:12px">Sigue en borrador hasta que lo confirmes. Si es el pedido a fábrica, al confirmarlo ON LEVEL recibe su pedido y su orden de fabricación.</p>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar cambios</button>`,
  async f => { po.schedule_date = f.schedule_date.value; po.items.forEach((i, k) => { i.qty = +f['qty_' + k].value; i.rate = +f['rate_' + k].value; i.schedule_date = po.schedule_date; });
    await call('frappe.client.save', { doc: po }); await recargar(); toast(`Pedido ${po.name} guardado en ERPNext`); });
}
function formConfirmarFactura(name) {
  const f = D.facturas.find(x => x.name === name);
  abrirCajon(`Confirmar factura ${name}`, `
   <table><tr><td>Cliente</td><td>${esc(sinDemo(f.customer))}</td></tr><tr><td>Fecha</td><td>${fmt(f.posting_date)}</td></tr><tr><td>Base</td><td>${eur(f.net_total)}</td></tr><tr><td>Total con IVA</td><td><b>${eur(f.grand_total)}</b></td></tr></table>
   <p style="margin:0">${pdfFactura(f)} ${erpDoc('Sales Invoice', f.name, 'revisar en ERPNext')}</p>
   <p class="aviso" style="margin:0">Al confirmarla queda emitida con su número y contabilizada (ingresos en el grupo 7, IVA repercutido y cliente; aplica los anticipos cobrados). Ya no se puede borrar: solo anular con una factura rectificativa. Comprueba antes con la asesoría el tipo de IVA y VeriFactu.</p>
   <label class="chk"><input type="checkbox" name="ok" required> He revisado la factura y quiero emitirla</label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Confirmar y contabilizar</button>`,
  async () => { await validar(await leer('Sales Invoice', name)); await conciliarCliente(f.customer).catch(e => console.warn('Conciliar', e)); st.pyg = null; st.pygObra = {}; st.cuadro = null; st.selFac = (st.selFac || []).filter(x => x !== name); await recargar(); toast(`Factura ${name} confirmada y contabilizada`); });
}
function formRecibir(poName) {
  const po = buscarPO(poName);
  abrirCajon(`Recibido · ${sinDemo(po.supplier)}`, `
   <p class="lead" style="margin:0">Pedido ${esc(po.name)} · ${eur(po.net_total || po.grand_total)} sin IVA</p>
   <div class="dos"><label>Fecha en que se recibió el material o se terminó el trabajo<input name="fecha" type="date" required value="${hoy}" max="${hoy}"></label><label>Porcentaje recibido o hecho <small>lo que falta sigue comprometido</small><input name="pct" type="number" min="1" max="100" step="1" value="100" required></label></div>
   <label>Nota <small>opcional: albarán, parte de trabajo…</small><input name="nota"></label>
   <label>Albarán o parte firmado (PDF o foto) <small>opcional</small><input name="pdf" type="file" accept="application/pdf,image/*"></label>
   <p class="lead" style="margin:0;font-size:12px">Se contabiliza el gasto de la obra (grupo 6) contra «Proveedores, facturas pendientes de recibir» (4009). Cuando registres la factura del proveedor, ese apunte se cancela y la deuda pasa a Proveedores (400).</p>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Confirmar recepción</button>`,
  async f => {
    if (po.docstatus === 0) await validar(await leer('Purchase Order', po.name));
    const pr = await call('erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_receipt', { source_name: po.name });
    const pct = Math.min(100, Math.max(1, +f.pct.value || 100));
    // El equipo entra en el almacén de su obra: al entregarlo sale a su propio coste, no al de otra obra (el almacén común mezcla unidades por FIFO).
    if ((pr.items || []).some(i => ES_EQUIPO.test(i.item_code))) { const w = await almacenObra(po.project || pr.project, (pr.items.find(i => ES_EQUIPO.test(i.item_code)) || {}).warehouse); if (w) pr.items.forEach(i => { if (ES_EQUIPO.test(i.item_code)) i.warehouse = w; }); }
    if (pct < 100) (pr.items || []).forEach(i => { i.qty = Math.round(i.qty * pct) / 100; i.received_qty = i.qty; i.stock_qty = i.qty * (i.conversion_factor || 1); i.amount = Math.round(i.qty * i.rate * 100) / 100; });
    Object.assign(pr, { posting_date: f.fecha.value, set_posting_time: 1, remarks: [pct < 100 ? `Recepción parcial ${pct} %` : '', f.nota.value].filter(Boolean).join(' · ') || null });
    const g = await validar(await crear(pr));
    if (f.pdf.files[0]) await subirArchivo(f.pdf.files[0], 'Purchase Receipt', g.name, null, true).catch(() => 0);
    await recargar(); toast(`Recepción ${g.name}: gasto contabilizado contra facturas pendientes de recibir`);
  });
}
function formPagoProv(piName) {
  const fa = D.facturasProv.find(x => x.name === piName);
  abrirCajon(`Pago a ${sinDemo(fa.supplier)}`, `
   <p class="lead" style="margin:0">Factura ${esc(fa.bill_no || fa.name)} · pendiente ${eur(fa.outstanding_amount)}</p>
   <div class="dos"><label>Importe pagado €<input name="importe" type="number" step="0.01" min="0.01" required value="${fa.outstanding_amount}"></label><label>Fecha del pago<input name="fecha" type="date" required value="${hoy}" max="${hoy}"></label></div>
   <label>Nº de operación de la transferencia<input name="ref" required></label>
   <label>Justificante de pago (PDF)<input name="pdf" type="file" accept="application/pdf,image/*" required></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Registrar pago</button>`,
  async f => {
    const pe = await call('erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry', { dt: 'Purchase Invoice', dn: fa.name, party_amount: +f.importe.value, bank_account: CFG.cuentaBancoContable });
    Object.assign(pe, { posting_date: f.fecha.value, reference_no: f.ref.value.trim(), reference_date: f.fecha.value, mode_of_payment: 'Transferencia bancaria', bank_account: CFG.cuentaBanco, paid_amount: +f.importe.value, received_amount: +f.importe.value });
    (pe.references || []).forEach(r => { r.allocated_amount = +f.importe.value; });
    const g = await crear(pe);
    // Si el justificante no se puede subir, el cobro no se queda a medias: se borra y se puede repetir.
    const url = await subirArchivo(f.pdf.files[0], 'Payment Entry', g.name, 'justificante', true).catch(async e => { await call('frappe.client.delete', { doctype: 'Payment Entry', name: g.name }).catch(() => 0); throw new Error('No se pudo subir el justificante (' + e.message + '). No se ha registrado el cobro: prueba con otro PDF o una foto.'); });
    await fijar('Payment Entry', g.name, { justificante: url });
    await casarAutomatico().catch(() => 0);
    await recargar(); toast(`Pago ${g.name} registrado: pendiente de validar`);
  });
}
async function validarSimple(doctype, name, txt) {
  if (doctype === 'Payment Entry') { const pg = (D.pagos || []).find(x => x.name === name); if (!pg.justificante) throw new Error('Falta el justificante del pago');
    if (!pg.movimiento_banco && !confirmar(txt + ' no está casado con el extracto. Valídalo solo si lo has comprobado en el banco.')) return; }
  await validar(await leer(doctype, name));
  if (doctype === 'Payment Entry') { const pg = (D.pagos || []).find(x => x.name === name); if (pg.movimiento_banco) await conciliar(pg.movimiento_banco, 'Payment Entry', name, pg.paid_amount).catch(() => 0); }
  await recargar(); toast(doctype === 'Payment Entry' ? 'Pago validado y contabilizado' : 'Factura validada y contabilizada');
}
const confirmar = t => { st.confirmado = st.confirmado || {}; if (st.confirmado[t]) return true; st.confirmado[t] = true; toast(t + ' Pulsa otra vez para confirmar.', true); return false; };
function vCompras() {
  const pos = D.proyectos.flatMap(p => p.compras).filter(po => po.docstatus < 2), F = st.filtroCompras || 'pendientes', Q = norm(st.comq || ''), E = new Map(pos.map(po => [po.name, estadoCompra(po)]));
  const obra = po => D.proyectos.find(x => x.name === po.project);
  const filtros = { pendientes: po => E.get(po.name) !== 'Pagado', validar: po => /por validar/.test(E.get(po.name)), pagar: po => E.get(po.name) === 'Factura pendiente de pago', sinfactura: po => /^(Pedido|Hecho)/.test(E.get(po.name)), pagadas: po => E.get(po.name) === 'Pagado', todas: () => true };
  const xs = pos.filter(filtros[F] || filtros.pendientes).filter(po => !Q || norm([sinDemo(po.supplier), po.name, obra(po)?.customer, obra(po)?.name, poblacionDe(obra(po) || {})].join(' ')).includes(Q));
  const sel = st.comSel && pos.find(po => po.name === st.comSel);
  const pend = D.facturasProv.filter(f => f.docstatus === 1).reduce((t, f) => t + f.outstanding_amount, 0), sinF = pos.filter(filtros.sinfactura);
  const K = (f, t, v, sub, rojo) => `<button class="kpi ${F === f ? 'sel' : ''}" data-fcompras="${f}"><small>${t}</small><b ${rojo ? 'style="color:var(--red)"' : ''}>${v}</b><span>${sub}</span></button>`;
  const chip = (f, t) => `<button class="chip ${F === f ? 'on' : ''}" data-fcompras="${f}">${t}</button>`;
  return `<div class="bar" style="margin:0"><h1 style="margin:0">Pedidos a proveedor</h1><input data-comq placeholder="Filtrar proveedor, obra o pedido" value="${esc(st.comq || '')}" style="max-width:280px;margin-left:auto"></div>
  <div class="kpis">${K('pagar', 'Pendiente de pagar', eur(pend), 'facturas validadas', pend > 0.5)}${K('validar', 'Por validar', pos.filter(filtros.validar).length, 'facturas o pagos', pos.some(filtros.validar))}${K('sinfactura', 'Pedidos sin factura', sinF.length, eur(sinF.reduce((t, po) => t + (po.grand_total || 0), 0)))}${K('pagadas', 'Pagado', eur(D.pagos.filter(p => p.docstatus === 1).reduce((t, p) => t + p.paid_amount, 0)), D.pagos.filter(p => p.docstatus === 1).length + ' pago(s)')}</div>
  <div class="bar" style="margin:0">${chip('pendientes', 'Pendientes')}${chip('todas', 'Todas')}</div>
  <div class="ped-lay"><div class="tabla" style="flex:999 1 520px;min-width:0"><table><thead><tr><th style="width:30%">Proveedor y pedido</th><th>Obra</th><th class="n">Importe</th><th>Estado</th><th class="n">Siguiente paso</th></tr></thead><tbody>
  ${xs.map(po => { const R = resumenFacturasPO(po), fa = R.principal, pr = obra(po); return `<tr class="clic ${sel && sel.name === po.name ? 'sel' : ''}" data-comsel="${esc(po.name)}"><td><b>${esc(sinDemo(po.supplier))}</b><br><small>${esc(po.name)}${R.fs.length ? ' · ' + R.fs.map(f => esc(f.bill_no || f.name)).join(', ') : ''}</small></td><td>${pr ? esc(sinDemo(pr.customer || pr.project_name)) + '<br><small>' + esc(poblacionDe(pr) || pr.name) + '</small>' : '<small>sin obra</small>'}</td><td class="n">${eur(importeCompra(po))}</td><td>${tagEstado(E.get(po.name))}${pr && fueraDePresupuesto(pr, po) ? '<br><span class="tag red">fuera de presupuesto</span>' : ''}</td><td class="n"><div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end">${accionesCompra(po)}</div></td></tr>`; }).join('') || '<tr><td colspan="5" class="vacio">Nada en este filtro.</td></tr>'}</tbody></table></div>
  ${sel ? panelCompra(sel) : ''}</div>
  ${bandejaSinObra()}
  ${bloqueComprasSinObra()}`;
}
// Facturas de proveedor y pagos: cada uno en su pestaña, filtrables por obra, proveedor y mes, con su PDF.
function filtrosCompras(xs, obraDe, fecha, quien) {
  const O = st.cmpObra || '', M = st.cmpMes || '', Q = norm(st.comq || ''), meses = [...new Set(xs.map(x => f10(fecha(x) || '').slice(0, 7)).filter(Boolean))].sort().reverse();
  const obras = [...new Set(xs.map(obraDe).filter(Boolean))], nomObra = n => { const p = D.proyectos.find(x => x.name === n); return p ? sinDemo(p.customer || p.project_name) : n; };
  const ys = xs.filter(x => (!O || obraDe(x) === O) && (!M || f10(fecha(x) || '').startsWith(M)) && (!Q || norm(sinDemo(quien(x) || '') + ' ' + JSON.stringify(x)).includes(Q)));
  const barra = `<div class="bar" style="margin:0"><input data-comq placeholder="Filtrar proveedor, nº o referencia" value="${esc(st.comq || '')}" style="max-width:260px"><select data-cmpobra><option value="">Todas las obras</option>${obras.map(o => `<option value="${esc(o)}" ${o === O ? 'selected' : ''}>${esc(nomObra(o))}</option>`).join('')}</select><select data-cmpmes><option value="">Todos los meses</option>${meses.map(m => `<option value="${m}" ${m === M ? 'selected' : ''}>${new Date(m + '-01T12:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}</option>`).join('')}</select>${O || M || Q ? '<button class="lnk" data-cmplimpiar>Quitar filtros</button>' : ''}</div>`;
  return { ys, barra, nomObra };
}
function vFacturasProv() {
  const obraDe = f => f.proyecto || buscarPO(f.pedidoCompra || '')?.project || '';
  const { ys, barra, nomObra } = filtrosCompras(D.facturasProv.filter(f => f.docstatus < 2), obraDe, f => f.bill_date || f.posting_date, f => f.supplier);
  const est = f => f.docstatus === 0 ? 'Por validar' : f.is_return ? (f.outstanding_amount < -0.5 ? 'Abono por compensar' : 'Abono compensado') : f.outstanding_amount > 0.5 ? 'Pendiente de pago' : 'Pagada';
  const T = k => ys.filter(f => f.docstatus === 1).reduce((t, f) => t + (f[k] || 0), 0);
  return `<h1>Facturas de proveedor</h1><p class="lead">Cada factura con su PDF, ordenadas por fecha. Los PDF también están en el ERP, en Archivos › Facturas › año › Compras.</p>
  <div class="kpis"><div class="kpi"><small>Facturado</small><b>${eur(T('grand_total'))}</b><span>${ys.filter(f => f.docstatus === 1).length} factura(s) validadas, con IVA</span></div><div class="kpi"><small>Pendiente de pago</small><b style="${T('outstanding_amount') > 0.5 ? 'color:var(--red)' : ''}">${eur(T('outstanding_amount'))}</b><span>con IVA</span></div><div class="kpi"><small>Por validar</small><b>${ys.filter(f => f.docstatus === 0).length}</b><span>en borrador</span></div></div>
  ${barra}
  <div class="tabla"><table><thead><tr><th>Fecha</th><th>Proveedor y nº</th><th>Obra</th><th class="n">Base</th><th class="n">Total</th><th class="n">Pendiente</th><th>Estado</th><th class="n"></th></tr></thead><tbody>
  ${ys.sort((a, b) => (b.bill_date || b.posting_date || '').localeCompare(a.bill_date || a.posting_date || '')).map(f => `<tr><td>${fmt(f.bill_date || f.posting_date)}</td><td><b>${esc(sinDemo(f.supplier))}</b><br><small>${esc(f.bill_no || '')} · ${erpDoc('Purchase Invoice', f.name)}</small></td><td>${obraDe(f) ? esc(nomObra(obraDe(f))) : '<small>sin obra</small>'}</td><td class="n">${eur(f.net_total)}</td><td class="n">${eur(f.grand_total)}</td><td class="n">${f.docstatus === 1 ? eur(f.outstanding_amount) : '—'}</td><td>${tagEstado(est(f))}</td><td class="n"><div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end">${verPdf(f.factura_pdf)}${f.docstatus === 0 ? `<button class="pri" data-validarfacprov="${esc(f.name)}">Validar</button>` : f.outstanding_amount > 0.5 ? `<button class="pri" data-pagoprov="${esc(f.name)}">Registrar pago</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="8" class="vacio">Ninguna factura en este filtro.</td></tr>'}</tbody></table></div>`;
}
function vPagosProv() {
  const facDe = Object.fromEntries(D.facturasProv.flatMap(f => (f.pagos || []).map(p => [p.name, f])));
  const obraDe = p => { const f = facDe[p.name]; return f ? (f.proyecto || buscarPO(f.pedidoCompra || '')?.project || '') : ''; };
  const { ys, barra, nomObra } = filtrosCompras((D.pagos || []).filter(p => p.docstatus < 2), obraDe, p => p.posting_date, p => p.party);
  const ok = ys.filter(p => p.docstatus === 1), T = ok.reduce((t, p) => t + p.paid_amount, 0);
  return `<h1>Pagos a proveedores</h1><p class="lead">Cada pago con su justificante y la factura que salda. Los justificantes también están en el ERP, en Archivos › Facturas › año › Pagos.</p>
  <div class="kpis"><div class="kpi"><small>Pagado</small><b>${eur(T)}</b><span>${ok.length} pago(s) validados</span></div><div class="kpi"><small>Por validar</small><b>${ys.filter(p => p.docstatus === 0).length}</b><span>${eur(ys.filter(p => p.docstatus === 0).reduce((t, p) => t + p.paid_amount, 0))}</span></div><div class="kpi"><small>Sin casar con el banco</small><b>${ok.filter(p => !p.movimiento_banco).length}</b><span>importa el extracto en Banco</span></div></div>
  ${barra}
  <div class="tabla"><table><thead><tr><th>Fecha</th><th>Proveedor</th><th>Factura</th><th>Obra</th><th class="n">Importe</th><th>Estado</th><th class="n"></th></tr></thead><tbody>
  ${ys.sort((a, b) => (b.posting_date || '').localeCompare(a.posting_date || '')).map(p => { const f = facDe[p.name]; return `<tr><td>${fmt(p.posting_date)}</td><td><b>${esc(sinDemo(p.party || ''))}</b><br><small>ref. ${esc(p.reference_no || '—')} · ${erpDoc('Payment Entry', p.name)}</small></td><td>${f ? esc(f.bill_no || f.name) : '—'}</td><td>${obraDe(p) ? esc(nomObra(obraDe(p))) : '—'}</td><td class="n">${eur(p.paid_amount)}</td><td>${tagEstado(p.docstatus === 1 ? 'Pagado' : 'Pago por validar')}${p.movimiento_banco ? '<br><small>casado con el banco</small>' : ''}</td><td class="n"><div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end">${verPdf(p.justificante)}${p.docstatus === 0 ? `<button class="pri" data-validarpago="${esc(p.name)}">Validar</button>` : ''}</div></td></tr>`; }).join('') || '<tr><td colspan="7" class="vacio">Todavía no hay pagos a proveedores.</td></tr>'}</tbody></table></div>`;
}
function panelCompra(po) {
  const pr = D.proyectos.find(x => x.name === po.project), ev = [], e = (f, txt, rojo) => { if (f) ev.push({ f: f10(f), txt, rojo }); };
  e(po.transaction_date || po.creation, `Pedido ${esc(po.name)} · ${eur(po.net_total || po.grand_total)} sin IVA${po.docstatus === 0 ? ' · borrador' : ''}`);
  if (po.fecha_prevista) e(po.fecha_prevista, `Entrega prevista${po.fecha_prevista_original && po.fecha_prevista_original !== po.fecha_prevista ? ` (antes ${fmt(po.fecha_prevista_original)})` : ''}`, po.fecha_prevista < hoy && !(po.recepciones || []).length);
  (po.recepciones || []).forEach(n => { const rc = (D.recibos || []).find(y => y.name === n); if (rc) e(rc.posting_date, `Recibido / hecho · ${erpDoc('Purchase Receipt', n)}`); });
  (po.facturas || []).forEach(f => { e(f.bill_date || f.posting_date, `Factura ${esc(f.bill_no || f.name)} · ${eur(f.grand_total)} con IVA · ${f.is_return ? 'abono del proveedor · ' : ''}${f.docstatus === 0 ? 'por validar' : f.outstanding_amount > 0.5 ? 'pendiente de pago' : 'pagada'}${f.extra_importe ? ` · adicional ${eur(f.extra_importe)}` : ''}`, f.docstatus === 0 || (f.extra_importe > 0 && !f.extra_repercutido));
    (f.pagos || []).forEach(p => e(p.posting_date, `Pago ${eur(p.paid_amount)} · ${p.docstatus === 1 ? 'validado' : 'por validar'}${p.movimiento_banco ? ' · casado con el banco' : ''}`, p.docstatus === 0)); });
  ev.sort((a, b) => a.f.localeCompare(b.f));
  const R = resumenFacturasPO(po), fa = R.fs.length ? { grand_total: R.totalFact, outstanding_amount: R.pendiente } : null, pagado = R.fs.flatMap(f => f.pagos || []).filter(p => p.docstatus === 1).reduce((t, p) => t + p.paid_amount, 0);
  return `<aside class="ped-panel" aria-label="Detalle de la compra"><div style="display:flex;gap:8px;align-items:flex-start"><div><small>${esc(po.name)}${pr ? ' · ' + esc(sinDemo(pr.customer || pr.project_name)) : ''}</small><h2 style="margin:2px 0 0">${esc(sinDemo(po.supplier))}</h2><small>${esc(estadoCompra(po))}</small></div><button class="lnk" data-comsel="" aria-label="Cerrar panel" style="margin-left:auto;font-size:20px">×</button></div>
   <div class="mini3"><div><small>Pedido</small><b>${eur(po.net_total || po.grand_total)}</b><small>sin IVA</small></div><div><small>Facturado</small><b>${fa ? eur(fa.grand_total) : '—'}</b>${fa ? '<small>con IVA</small>' : ''}</div><div class="${fa && fa.outstanding_amount > 0.5 ? 'mal' : ''}"><small>Pagado</small><b>${eur(pagado)}</b>${fa && fa.outstanding_amount > 0.5 ? `<small>falta ${eur(fa.outstanding_amount)}</small>` : ''}</div></div>
   <div class="bar" style="margin:0">${accionesCompra(po)}${pr ? `<button data-pedsel="${esc(pr.sales_order || '')}" data-v="pedidos">Ver el pedido del cliente</button>` : ''}</div>
   ${pr ? (puedePct() ? `<label class="chk"><input type="checkbox" data-fuera="${esc(po.name)}" ${fueraDePresupuesto(pr, po) ? 'checked' : ''} ${!po.fuera_presupuesto && fueraDePresupuesto(pr, po) ? 'disabled' : ''}> Trabajo no previsto: fuera del presupuesto de la obra (cuenta como sobrecoste)</label>` : fueraDePresupuesto(pr, po) ? '<p class="lead" style="margin:0;font-size:13px">Fuera del presupuesto de la obra: cuenta como sobrecoste.</p>' : '') : ''}
   <div class="hist-t">Historial</div><ol class="hist">${ev.map(y => `<li class="${y.rojo ? 'rojo' : ''}"><b>${fmt(y.f)}</b> · ${y.txt}</li>`).join('')}</ol>
   <small>${erpDoc('Purchase Order', po.name, 'Pedido en ERPNext')}${R.fs.map(f => ' · ' + erpDoc('Purchase Invoice', f.name, (f.is_return ? 'Abono ' : 'Factura ') + (f.bill_no || f.name))).join('')}${pr ? ' · ' + erpDoc('Project', pr.name, 'Obra') : ''}</small></aside>`;
}
// Bandeja de excepciones: compras sin obra. No cuentan en el margen de ninguna obra hasta que se les asigna una.
function bandejaSinObra() {
  const pos = (D.comprasSinObra || []).filter(po => !po.destino_compra && po.docstatus < 2 && po.status !== 'Closed'), pis = (D.facturasProv || []).filter(f => f.docstatus < 2 && !f.pedidoCompra && !f.proyecto);
  if (!pos.length && !pis.length) return '';
  const obras = D.proyectos.filter(p => p.status === 'Open');
  const sel = (dt, n) => `<select data-asignarobra="${esc(dt + '|' + n)}" style="max-width:240px"><option value="">Asignar a la obra…</option>${obras.map(p => `<option value="${esc(p.name)}">${esc(sinDemo(p.customer || p.project_name))} · ${esc(p.name)}</option>`).join('')}</select>`;
  return `<h2 style="margin-top:22px">Compras sin obra <span class="tag red">${pos.length + pis.length}</span></h2><p class="lead" style="font-size:13px">No cuentan en el margen de ninguna obra. Asígnalas: en borrador se cambia aquí; si ya están confirmadas, hay que anularlas y corregirlas en ERPNext (enlace).</p>
  <table><tr><th>Documento</th><th>Proveedor</th><th class="n">Importe</th><th>Estado</th><th></th></tr>
  ${pos.map(po => `<tr><td>${erpDoc('Purchase Order', po.name)}</td><td>${esc(sinDemo(po.supplier))}</td><td class="n">${eur(po.net_total || po.grand_total)}</td><td>${tagDoc(po.docstatus ? 'Confirmado' : 'Borrador', po.docstatus)}</td><td>${po.docstatus === 0 ? sel('Purchase Order', po.name) : '<small>confirmado: corregir en ERPNext</small>'}</td></tr>`).join('')}
  ${pis.map(f => `<tr><td>${erpDoc('Purchase Invoice', f.name)}</td><td>${esc(sinDemo(f.supplier))}</td><td class="n">${eur(f.net_total)}</td><td>${tagDoc(f.docstatus ? 'Confirmada' : 'Borrador', f.docstatus)}</td><td>${f.docstatus === 0 ? sel('Purchase Invoice', f.name) : '<small>confirmada: corregir en ERPNext</small>'}</td></tr>`).join('')}</table>`;
}
async function asignarObra(dt, n, proyecto) {
  const d = await leer(dt, n); if (d.docstatus !== 0) throw new Error('Ya está confirmado: corrígelo en ERPNext');
  d.project = proyecto; (d.items || []).forEach(i => { i.project = proyecto; }); await call('frappe.client.save', { doc: d });
  await recargar(); toast(`${n} asignado a la obra ${proyecto}`);
}
// --- Banco: extracto Norma 43 o CSV → movimientos (Bank Transaction) → casar con cobros y pagos
function leerN43(txt) {
  const out = []; let cur = null;
  txt.split(/\r?\n/).forEach(l => { const t = l.slice(0, 2);
    if (t === '22') { const f = l.slice(10, 16), imp = (+l.slice(28, 42) || 0) / 100;
      cur = { fecha: `20${f.slice(0, 2)}-${f.slice(2, 4)}-${f.slice(4, 6)}`, importe: l[27] === '1' ? -imp : imp, referencia: (l.slice(42, 52).trim().replace(/^0+$/, '') || l.slice(52, 64).trim()), concepto: [l.slice(52, 64), l.slice(64, 80)].map(x => x.trim()).filter(Boolean).join(' ') }; out.push(cur); }
    else if (t === '23' && cur) cur.concepto = (cur.concepto + ' ' + l.slice(4).replace(/\s+/g, ' ')).trim(); });
  return out;
}
function leerCSV(txt) {
  const ls = txt.split(/\r?\n/).filter(l => l.trim()), sep = (ls[0].match(/;/g) || []).length >= (ls[0].match(/,/g) || []).length ? ';' : ',';
  const filas = ls.map(l => { const r = []; let c = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { r.push(c); c = ''; } else c += ch; } r.push(c); return r.map(x => x.trim()); });
  const h = filas[0].map(x => norm(x)), col = re => h.findIndex(x => re.test(x));
  const iF = col(/fecha|date/), iC = col(/concepto|descrip|detalle|movimiento/), iI = col(/^importe|amount|cantidad/), iCa = col(/cargo|debe/), iAb = col(/abono|haber/), iR = col(/referencia|ref/);
  const num = v => { v = String(v || '').replace(/[€\s]/g, ''); if (/,\d{1,2}$/.test(v)) v = v.replace(/\./g, '').replace(',', '.'); else v = v.replace(/,/g, ''); return +v || 0; };
  const fecha = v => { const m = String(v).match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/); if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; return String(v).slice(0, 10); };
  if (iF < 0 || (iI < 0 && iAb < 0)) throw new Error('No reconozco las columnas: necesito fecha, concepto e importe (o cargo y abono)');
  return filas.slice(1).map(r => ({ fecha: fecha(r[iF]), concepto: r[iC] || '', referencia: iR >= 0 ? r[iR] : '', importe: iI >= 0 ? num(r[iI]) : num(r[iAb]) - num(r[iCa]) })).filter(m => m.importe);
}
async function importarExtracto(file) {
  const txt = await file.text();
  const movs = /^11/.test(txt.trim()) ? leerN43(txt) : leerCSV(txt);
  if (!movs.length) throw new Error('El fichero no tiene movimientos');
  let nuevos = 0;
  for (const m of movs) {
    const id = `${m.fecha}|${m.importe.toFixed(2)}|${(m.referencia || m.concepto).slice(0, 60)}`;
    if ((await lista('Bank Transaction', ['name'], [['transaction_id', '=', id]], null, 1)).length) continue;
    const bt = await crear({ doctype: 'Bank Transaction', date: m.fecha, bank_account: CFG.cuentaBanco, company: CFG.empresa, currency: 'EUR', deposit: m.importe > 0 ? m.importe : 0, withdrawal: m.importe < 0 ? -m.importe : 0, description: m.concepto.slice(0, 500), reference_number: (m.referencia || '').slice(0, 140), transaction_id: id });
    await validar(bt).catch(() => 0); nuevos++;
  }
  await recargar(); const n = await casarAutomatico(); await recargar();
  return { total: movs.length, nuevos, casados: n };
}
async function casarAutomatico() {
  // Casa cada movimiento libre con un cobro o pago del mismo importe y sentido, ±10 días; si hay referencia, manda la referencia.
  const usados = new Set([...(D.pedidos || []).flatMap(s => s.cobros), ...(D.pagos || [])].map(p => p.movimiento_banco).filter(Boolean));
  const libres = (D.movimientos || []).filter(m => !usados.has(m.name)), cands = [...D.pedidos.flatMap(s => s.cobros).map(p => ({ ...p, tipo: 'Receive' })), ...(D.pagos || []).map(p => ({ ...p, tipo: 'Pay' }))].filter(p => !p.movimiento_banco);
  // Cobros sueltos (sin pedido: cobro de más, a cuenta…): también se casan.
  const ya = new Set(cands.map(p => p.name)), sueltos = await lista('Payment Entry', ['name', 'paid_amount', 'posting_date', 'reference_no', 'docstatus', 'movimiento_banco'], [['company', '=', CFG.empresa], ['payment_type', '=', 'Receive'], ['docstatus', '<', 2]], 'posting_date desc', 500).catch(() => []);
  sueltos.filter(p => !ya.has(p.name) && !p.movimiento_banco).forEach(p => cands.push({ ...p, tipo: 'Receive' }));
  let n = 0;
  for (const m of libres) {
    const imp = m.deposit || m.withdrawal, tipo = m.deposit ? 'Receive' : 'Pay';
    const ok = cands.filter(p => p.tipo === tipo && Math.abs(p.paid_amount - imp) < 0.01 && Math.abs((pd(p.posting_date) - pd(m.date)) / 864e5) <= 10);
    const p = ok.find(x => x.reference_no && norm(m.description + ' ' + m.reference_number).includes(norm(x.reference_no))) || (ok.length === 1 ? ok[0] : null);
    if (!p) continue;
    await fijar('Payment Entry', p.name, { movimiento_banco: m.name }); p.movimiento_banco = m.name; cands.splice(cands.indexOf(p), 1); n++;
    if (p.docstatus === 1) await conciliar(m.name, 'Payment Entry', p.name, imp).catch(() => 0);
  }
  return n;
}
async function conciliar(bt, doctype, name, importe) {
  return call('erpnext.accounts.doctype.bank_reconciliation_tool.bank_reconciliation_tool.reconcile_vouchers', { bank_transaction_name: bt, vouchers: JSON.stringify([{ payment_doctype: doctype, payment_name: name, amount: importe }]) });
}
function vBanco() {
  const cP = D.pedidos.flatMap(s => s.cobros.map(c => ({ ...c, quien: sinDemo(s.customer), tipo: 'Cobro' }))), enP = new Set(cP.map(c => c.name));
  // Cobros sin pedido (cobro de más, a cuenta…) también aparecen para casarlos con el banco.
  const sueltos = (D.cobrosRec || []).filter(c => !enP.has(c.name)).map(c => ({ ...c, quien: sinDemo(c.party) + (c.unallocated_amount ? ' (sin asignar)' : ''), tipo: 'Cobro' }));
  const M = D.movimientos || [], todos = [...cP, ...sueltos, ...(D.pagos || []).map(p => ({ ...p, quien: sinDemo(p.party), tipo: 'Pago' }))];
  const de = m => todos.find(p => p.movimiento_banco === m.name);
  const sinCasar = todos.filter(p => !p.movimiento_banco);
  return `<h1>Banco</h1><p class="lead">Importa el extracto de la cuenta (Norma 43 o el CSV/Excel guardado como CSV que da la banca online). Cada movimiento se casa con su cobro o pago por importe, fecha y referencia; un cobro casado con el banco es un cobro comprobado.</p>
  <div class="bar"><label class="btn pri" style="cursor:pointer">Importar extracto<input type="file" data-extracto accept=".n43,.txt,.csv,.aeb,.q43" style="display:none"></label><button data-act="casar">Volver a casar</button><span class="lead" style="margin:0;font-size:13px">Cuenta: ${esc(CFG.cuentaBanco)}</span></div>
  <div class="kpis"><div class="kpi"><small>Movimientos</small><b>${M.length}</b><span>${M.filter(m => !de(m)).length} sin casar</span></div><div class="kpi"><small>Cobros y pagos sin casar</small><b>${sinCasar.length}</b><span>${eur(sinCasar.reduce((s, p) => s + p.paid_amount, 0))}</span></div></div>
  ${M.length ? `<table><tr><th>Fecha</th><th>Concepto</th><th class="n">Importe</th><th>Casado con</th></tr>${M.map(m => { const p = de(m), imp = m.deposit || -m.withdrawal;
    const opts = todos.filter(x => !x.movimiento_banco && Math.abs(x.paid_amount - Math.abs(imp)) < 0.01 && (x.tipo === 'Cobro') === (imp > 0));
    return `<tr><td>${fmt(m.date)}</td><td>${esc(m.description || '')}<br><small>${esc(m.reference_number || '')}</small></td><td class="n" style="color:${imp > 0 ? 'var(--ok)' : 'inherit'}">${eur(imp)}</td>
     <td>${p ? `${tagEstado('Casado')} ${esc(p.tipo)} ${esc(p.quien)} · ${enlaceErp('payment-entry/' + encodeURIComponent(p.name), p.name)}` : opts.length ? `<select data-casar="${esc(m.name)}"><option value="">Casar con…</option>${opts.map(o => `<option value="${esc(o.name)}">${esc(o.tipo)} ${esc(o.quien)} · ${fmt(o.posting_date)}</option>`).join('')}</select>` : tagEstado('Sin casar')}</td></tr>`; }).join('')}</table>` : '<p class="vacio">Todavía no hay movimientos importados.</p>'}`;
}

// ---------------------------------------------------------------- RENTABILIDAD POR OBRA Y CUENTA DE RESULTADOS
const costeHoraMedio = () => { const xs = (D.empleados || []).map(e => e.coste_hora).filter(Boolean); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : CFG.costeHoraDefecto; };
function rentabilidad(pr) {
  const so = D.pedidos.find(s => s.name === pr.sales_order), cs = costesProyecto(pr), v = {};
  (so?.lineas || []).forEach(l => { const pt = /^TV-SRV|^TV-OPC/.test(l.item_code) && l.item_code !== 'TV-OPC' ? partidaDe(l.item_code, l.item_name) : 'Equipo y fabricación'; v[pt] = (v[pt] || 0) + (l.rate || 0) * (l.qty || 1); });
  // Venta adicional = facturas de la obra que no salen del pedido (las del pedido ya están en lo contratado, con hito o sin él).
  const extrasV = (D.facturas || []).filter(f => f.docstatus < 2 && !f.tv_hito && !f.pedido && f.proyecto === pr.name); extrasV.forEach(f => { v['Otros'] = (v['Otros'] || 0) + (f.net_total || 0); });
  // Mano de obra propia: previsto = horas de las fases que hace nuestro equipo × coste/hora medio; real = partes de horas confirmados × coste/hora de cada técnico.
  const internas = pr.tareas.filter(t => !Object.values(FASE_PARTIDA).some(f => f[0].test(t.subject)));
  const cm = costeHoraMedio(), prevMO = internas.reduce((t, x) => t + (x.expected_time || 0), 0) * cm;
  const hs = (D.horas || []).filter(h => h.project === pr.name), realMO = hs.reduce((t, h) => t + (h.costing_amount || 0), 0);
  if (prevMO || realMO) { const fin = internas.every(t => t.status === 'Completed'); cs['Mano de obra propia'] = { previsto: prevMO, real: realMO, cierre: fin ? realMO : Math.max(realMO, prevMO), comprometido: 0, borrador: 0, docs: [...new Set(hs.map(h => h.parent))].map(n => ['Timesheet', n]), horas: hs.reduce((t, h) => t + (h.hours || 0), 0) }; }
  const pts = PARTIDAS.filter(p => v[p] || cs[p]);
  const filas = pts.map(p => { const c = cs[p] || { previsto: 0, real: 0, cierre: 0, comprometido: 0, borrador: 0, docs: [] }, venta = v[p] || 0; return { p, venta, ...c, mPrev: venta - c.previsto, mCierre: venta - c.cierre }; });
  const T = filas.reduce((a, f) => ({ venta: a.venta + f.venta, previsto: a.previsto + f.previsto, real: a.real + f.real, cierre: a.cierre + f.cierre, comprometido: a.comprometido + (f.comprometido || 0) }), { venta: 0, previsto: 0, real: 0, cierre: 0, comprometido: 0 });
  const extras = pr.compras.flatMap(po => (po.facturas || []).filter(f => f.extra_importe > 0).map(f => ({ ...f, po })));
  return { so, filas, T, extras };
}
const pctM = (a, b) => b ? pc(a / b * 100) : '—';
// --- Cuadro de mando: 1) KPIs  2) puente resultado→caja y mapa margen/horas  3) obras con drill-down  4) ventas, facturación y cobros
const TIPO_PGC = { 'Mano de obra propia': 'Sueldos imputados a la obra (640/642)', 'Equipo y fabricación': 'Materiales y equipos (600)', 'Montaje e instalación': 'Subcontratas (607)', 'Proyecto y licencias': 'Subcontratas / servicios profesionales (607/623)', 'Albañilería': 'Subcontratas (607)', 'Pintura': 'Subcontratas (607)', 'Instalación eléctrica': 'Subcontratas (607)', 'Desmontaje': 'Subcontratas (607)', 'Otros': 'Otros gastos directos' };
function periodoRent() {
  const k = st.rper || 'año', a = HOY.getFullYear(), m = HOY.getMonth();
  const ini = k === 'mes' ? new Date(a, m, 1) : k === 'trimestre' ? new Date(a, Math.floor(m / 3) * 3, 1) : new Date(a, 0, 1);
  const fin = k === 'mes' ? new Date(a, m + 1, 0) : k === 'trimestre' ? new Date(a, Math.floor(m / 3) * 3 + 3, 0) : new Date(a, 11, 31);
  return { k, ini: iso(ini), fin: iso(fin), txt: k === 'mes' ? HOY.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }) : k === 'trimestre' ? `${Math.floor(m / 3) + 1}.º trimestre ${a}` : `Año ${a}` };
}
async function cargarCuadro(a) {
  const cuentas = await lista('Account', ['name', 'root_type', 'account_type'], [['company', '=', CFG.empresa], ['is_group', '=', 0]], null, 3000);
  const gl = await lista('GL Entry', ['account', 'debit', 'credit', 'posting_date', 'project', 'voucher_no'], [['company', '=', CFG.empresa], ['is_cancelled', '=', 0], ['posting_date', 'between', [`${a}-01-01`, `${a}-12-31`]]], 'posting_date asc', 50000);
  const caja = cuentas.filter(c => ['Bank', 'Cash'].includes(c.account_type)).map(c => c.name);
  const saldoCaja = caja.length ? (await lista('GL Entry', ['debit', 'credit'], [['company', '=', CFG.empresa], ['is_cancelled', '=', 0], ['account', 'in', caja], ['posting_date', '<=', hoy]], null, 50000)).reduce((t, e) => t + e.debit - e.credit, 0) : 0;
  const cierres = await lista('Period Closing Voucher', ['name', 'period_end_date'], [['company', '=', CFG.empresa], ['docstatus', '=', 1]], 'period_end_date desc', 20).catch(() => []);
  gl.forEach(e => { if (!e.project) e.project = obraDeFactura(e.voucher_no); });
  return { tipo: Object.fromEntries(cuentas.map(c => [c.name, c])), gl, saldoCaja, cierres, caja };
}
// Regla única de estado de obra (KPI, tabla, burbujas y alertas): crítica si margen < objetivo, horas > umbral o retraso > umbral; vigilar si se acerca.
function estadoObra({ status, sinPres, pctProy, hPct, retraso, desv = 0 }) {
  const m = !sinPres && pctProy < CFG.margenObjetivo, h = hPct > CFG.umbralHoras, r = retraso > CFG.umbralRetraso, sc = PARAM().sobrecoste > 0 && -desv >= PARAM().sobrecoste;
  const critica = status === 'Open' && (m || h || r || sc);
  const vigilar = !critica && (sinPres || (!sinPres && pctProy < CFG.margenObjetivo + 5) || hPct > CFG.umbralHoras / 2 || retraso > 0);
  const motivo = critica ? [m ? 'margen' : '', sc ? `sobrecoste de ${eur(-desv)}` : '', h ? 'horas' : '', r ? 'plazo' : ''] : [sinPres ? 'sin presupuesto de coste' : '', !sinPres && pctProy < CFG.margenObjetivo + 5 ? `margen a menos de 5 puntos del objetivo (${CFG.margenObjetivo} %)` : '', hPct > CFG.umbralHoras / 2 ? 'horas por encima de lo previsto' : '', retraso > 0 ? 'alguna fase con retraso' : ''];
  return { critica, sem: critica ? 'red' : vigilar ? 'amb' : 'ok', motivo: motivo.filter(Boolean).join(', ') };
}
// Enlace a la PyG de ERPNext filtrada por proyectos (el filtro admite una lista en JSON).
const pygProyectos = (names, ini, fin, txt = 'ERPNext ↗') => linkRep('Profit and Loss Statement', `&filter_based_on=Date%20Range&period_start_date=${ini}&period_end_date=${fin}&from_date=${ini}&to_date=${fin}&periodicity=Yearly&project=${encodeURIComponent(JSON.stringify(names))}`, txt);
function cuadro() {
  const per = periodoRent(), a = HOY.getFullYear();
  if (!st.cuadro || st.cuadro.a !== a) { st.cuadro = { a, cargando: true }; cargarCuadro(a).then(r => { st.cuadro = { a, ...r }; if (['rentabilidad', 'empresa'].includes(st.vista)) pintar(); }).catch(e => { st.cuadro = { a, error: e.message }; if (['rentabilidad', 'empresa'].includes(st.vista)) pintar(); }); }
  const C = st.cuadro; if (C.cargando || C.error) return { per, C };
  const enP = e => e.posting_date >= per.ini && e.posting_date <= per.fin, T = n => C.tipo[n] || {};
  const res = { ing: 0, gas: 0, ingP: 0, gasP: 0, cajaD: 0, cli: 0, ant: 0, prov: 0, iva: 0, exist: 0, otros: 0 }, porProy = {};
  const esAnt = n => /^(2130|438\d{6})\b|anticipo/i.test(n);
  const saldoAnt = C.gl.filter(e => esAnt(e.account) && e.posting_date <= hoy).reduce((t, e) => t + e.credit - e.debit, 0);
  C.gl.forEach(e => { const t = T(e.account), d = e.debit - e.credit;
    if (t.root_type === 'Income' || t.root_type === 'Expense') { const pp = porProy[e.project || ''] = porProy[e.project || ''] || { ing: 0, gas: 0 }; if (t.root_type === 'Income') pp.ing -= d; else pp.gas += d; }
    if (!enP(e)) return;
    if (t.root_type === 'Income') { res.ing -= d; if (e.project) res.ingP -= d; } else if (t.root_type === 'Expense') { res.gas += d; if (e.project) res.gasP += d; }
    else if (['Bank', 'Cash'].includes(t.account_type)) res.cajaD += d; else if (esAnt(e.account)) res.ant += d; else if (t.account_type === 'Receivable') res.cli += d; else if (t.account_type === 'Payable') res.prov += d;
    else if (t.account_type === 'Tax') res.iva += d; else if (['Stock', 'Stock Received But Not Billed', 'Asset Received But Not Billed'].includes(t.account_type) || /existencia|inventario/i.test(e.account)) res.exist += d; else res.otros += d; });
  const cerrado = (C.cierres || []).some(c => c.period_end_date >= per.fin);
  // obras
  const obras = D.proyectos.filter(p => p.sales_order).map(p => {
    const r = rentabilidad(p), g = porProy[p.name] || { ing: 0, gas: 0 };
    const conH = p.tareas.filter(t => (t.horas_reales || 0) > 0), hP = conH.reduce((t, x) => t + (x.expected_time || 0), 0), hR = conH.reduce((t, x) => t + (x.horas_reales || 0), 0);
    const retraso = Math.max(0, ...p.tareas.filter(t => t.status !== 'Completed' && t.exp_end_date && t.exp_end_date.slice(0, 10) < hoy).map(t => diasDesde(t.exp_end_date)));
    const mPres = r.T.venta - r.T.previsto, mProy = r.T.venta - r.T.cierre, pctProy = r.T.venta ? mProy / r.T.venta * 100 : 0, hPct = hP ? (hR - hP) / hP * 100 : 0;
    const sinPres = r.T.previsto - (r.filas.find(f => f.p === 'Mano de obra propia')?.previsto || 0) < 0.5, pctPres = r.T.venta ? mPres / r.T.venta * 100 : 0;
    return { p, r, g, hP, hR, hPct, retraso, mPres, mProy, pctProy, pctPres, sinPres, desv: sinPres ? 0 : mProy - mPres, ...estadoObra({ status: p.status, sinPres, pctProy, hPct, retraso, desv: sinPres ? 0 : mProy - mPres }) };
  });
  return { per, C, res, cerrado, obras, porProy, saldoAnt };
}
const badge = c => `<span class="tag ${c ? 'ok' : ''}" title="${c ? 'Hay un cierre contable (Period Closing Voucher) para este periodo' : 'Sin cierre contable: las cifras aún pueden cambiar'}">${c ? 'CERRADO' : 'ABIERTO'}</span>`;
const linkRep = (rep, extra = '', txt = 'ERPNext ↗') => `<a href="/desk/query-report/${encodeURIComponent(rep)}?company=${encodeURIComponent(CFG.empresa)}${extra}" target="_blank" rel="noopener">${txt}</a>`;
function prevision(dias) {
  const lim = masDias(hoy, dias), S = xs => xs.reduce((t, p) => t + (p.payment_amount || 0), 0);
  // Un cobro registrado sin validar (aunque no lleve hito) cuenta como «por validar», no como hito vencido.
  const hs = D.pedidos.flatMap(so => { let bolsa = (so.cobros || []).filter(c => c.docstatus === 0 && !c.tv_hito).reduce((t, c) => t + (c.paid_amount || 0), 0);
    return plazosCobro(so).filter(p => p.estado !== 'Cobrado').flatMap(p => { if (p.estado === 'Por validar' || bolsa < 0.5) return [p]; const m = Math.min(bolsa, p.payment_amount || 0); bolsa -= m;
      return [{ ...p, estado: 'Por validar', payment_amount: m }, ...((p.payment_amount || 0) - m > 0.5 ? [{ ...p, payment_amount: (p.payment_amount || 0) - m }] : [])]; }); }).filter(p => p.due_date && p.due_date <= lim);
  const porValidar = hs.filter(p => p.estado === 'Por validar'), resto = hs.filter(p => p.estado !== 'Por validar');
  const vencSinFac = resto.filter(p => p.due_date < hoy && !(p.factura && p.factura.docstatus === 1)), vencFac = resto.filter(p => p.due_date < hoy && p.factura && p.factura.docstatus === 1), proximos = resto.filter(p => p.due_date >= hoy);
  const facProv = (D.facturasProv || []).filter(f => f.docstatus === 1 && f.outstanding_amount > 0.5 && (f.due_date || f.posting_date) <= lim).reduce((t, f) => t + f.outstanding_amount, 0);
  const pedidos = D.proyectos.flatMap(p => p.compras).filter(po => po.docstatus === 1 && !(po.facturas || []).some(f => f.docstatus === 1) && (po.schedule_date || '') <= lim).reduce((t, po) => t + (po.grand_total || 0), 0);
  // Facturas confirmadas que no son de un hito (adicionales, manuales): lo pendiente también se cobra.
  const sueltas = (D.facturas || []).filter(f => f.docstatus === 1 && !f.tv_hito && f.outstanding_amount > 0.5 && (f.due_date || f.posting_date) <= lim), SF = xs => xs.reduce((t, f) => t + f.outstanding_amount, 0);
  const c = { vencSinFac: S(vencSinFac), vencFac: S(vencFac) + SF(sueltas.filter(f => (f.due_date || f.posting_date) < hoy)), porValidar: S(porValidar), proximos: S(proximos) + SF(sueltas.filter(f => (f.due_date || f.posting_date) >= hoy)) };
  return { cob: c.vencSinFac + c.vencFac + c.porValidar + c.proximos, pag: facProv + pedidos, c, p: { facProv, pedidos } };
}
const TRAMOS = [['al dia', 'Al día', -1e9, 0], ['1-15', '1–15 días', 1, 15], ['16-30', '16–30 días', 16, 30], ['31-60', '31–60 días', 31, 60], ['60+', 'Más de 60 días', 61, 1e9]];
const tramoDe = dv => TRAMOS.find(t => dv >= t[2] && dv <= t[3]);
const tagTramo = dv => { const t = tramoDe(dv); const st2 = dv <= 0 ? 'background:#e8f5ec;color:#1e6b3c' : dv <= 15 ? 'background:#fff3cd;color:#7a5b00' : 'background:#fde2e2;color:#9b1c1c'; return `<span class="tag" style="${st2}">${dv > 0 ? '+' + dv + ' d · ' : ''}${t[1]}</span>`; };
function vRentabilidad() {
  const sel = st.rentP && D.proyectos.find(x => x.name === st.rentP);
  if (sel) return detalleRentabilidad(sel, rentabilidad(sel));
  const K = cuadro(), per = K.per, perQ = `&filter_based_on=Date%20Range&from_date=${per.ini}&to_date=${per.fin}&period_start_date=${per.ini}&period_end_date=${per.fin}`;
  const head = `<h1>Rentabilidad</h1><p class="lead">Cuadro de mando de obras y compañía: de la decisión inmediata a la auditoría en ERPNext. Coste comprometido aparte del real; todo importe enlaza a su documento o informe.</p>
  <div class="bar">${[['mes', 'Mes'], ['trimestre', 'Trimestre'], ['año', 'Año']].map(([k, t]) => `<button data-rper="${k}" class="${per.k === k ? 'on' : ''}">${t}</button>`).join('')}<span class="lead" style="margin:0">${esc(per.txt)} · ${fmt(per.ini)} → ${fmt(per.fin)}</span>${K.C.cargando ? '' : badge(K.cerrado)}
   <input data-rq placeholder="Buscar obra, cliente o factura" value="${esc(st.rq || '')}" style="max-width:260px;margin-left:auto"><small style="color:var(--mut)">datos de ERPNext · ${D.actualizado ? D.actualizado.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : ''} · se actualizan solos</small></div>`;
  if (K.C.cargando) return head + '<p class="vacio">Cargando la contabilidad del año…</p>';
  if (K.C.error) return head + `<p class="aviso">${esc(K.C.error)}</p>`;
  const { res } = K, Q = norm(st.rq || ''), casa = (...xs) => !Q || norm(xs.filter(Boolean).join(' ')).includes(Q);
  // Canal de venta: el origen de la visita del expediente (web, teléfono, WhatsApp, manual, distribuidor…)
  const origenSO = {}; expedientes().forEach(e => { if (e.so) origenSO[e.so.name] = e.origen || 'Sin origen'; });
  const canalDe = o => origenSO[o.p.sales_order] || 'Sin origen', CAN = st.rcanal || '', enCanal = o => !CAN || canalDe(o) === CAN;
  const canales = [...new Set(K.obras.map(canalDe))].sort();
  const obras = K.obras.filter(enCanal).filter(o => casa(o.p.name, o.p.customer, o.p.project_name, o.p.sales_order)), activas = K.obras.filter(enCanal).filter(o => o.p.status === 'Open');
  // KPI 1
  const conPres = activas.filter(o => !o.sinPres), mbReal = res.ingP - res.gasP, presA = conPres.reduce((t, o) => t + o.mPres, 0), proyA = conPres.reduce((t, o) => t + o.mProy, 0), ventaA = conPres.reduce((t, o) => t + o.r.T.venta, 0), nSinPres = activas.length - conPres.length;
  // KPI 2
  const resultado = res.ing - res.gas, estructura = (res.gas - res.gasP) - (res.ing - res.ingP);
  // KPI 3
  const P30 = prevision(30), P60 = prevision(60), P90 = prevision(90), cob30 = P30.cob, pag30 = P30.pag;
  const cajaHoy = K.C.saldoCaja, caja30 = cajaHoy + cob30 - pag30, caja60 = cajaHoy + P60.cob - P60.pag, caja90 = cajaHoy + P90.cob - P90.pag;
  // KPI 4
  const sos = D.pedidos.filter(so => so.docstatus === 1), contratado = sos.reduce((t, s) => t + (s.net_total || 0), 0);
  const facConf = (D.facturas || []).filter(f => f.docstatus === 1), facturado = facConf.reduce((t, f) => t + (f.net_total || 0), 0), borr = (D.facturas || []).filter(f => f.docstatus === 0).reduce((t, f) => t + (f.net_total || 0), 0);
  // KPI 5
  const pend = facConf.filter(f => f.outstanding_amount > 0.5), porCobrar = pend.reduce((t, f) => t + f.outstanding_amount, 0);
  const venc = pend.filter(f => f.due_date && f.due_date < hoy), vencido = venc.reduce((t, f) => t + f.outstanding_amount, 0), mas30 = venc.filter(f => diasDesde(f.due_date) > 30).reduce((t, f) => t + f.outstanding_amount, 0);
  // KPI 6
  const crit = activas.filter(o => o.critica);
  const kpi = (tit, val, sec, link, extra = '') => `<div class="kpi"><small>${tit}</small><b>${val}</b><span>${sec}</span><span style="display:block;margin-top:4px">${extra}${link}</span></div>`;
  const zona1 = `<div class="kpis" style="grid-template-columns:repeat(3,1fr)">
   ${kpi('Margen bruto obras · contabilizado · sin IVA', `<span style="color:${mbReal < -0.5 ? 'var(--red)' : 'inherit'}">${eur(mbReal)}</span>`, `${res.ingP ? pctM(mbReal, res.ingP) + ' sobre ingresos de obra · ' : 'aún sin ingresos de obra contabilizados · '}proyectado ${conPres.length} obra(s) activas <b style="color:${proyA < -0.5 ? 'var(--red)' : 'inherit'}">${eur(proyA)} (${pctM(proyA, ventaA)})</b> · <b style="color:${proyA - presA < -0.5 ? 'var(--red)' : 'inherit'}">${eurS(proyA - presA)}</b> vs presupuesto${nSinPres ? ` · ${nSinPres} sin presupuesto de coste` : ''}`, pygProyectos(K.obras.map(o => o.p.name), per.ini, per.fin), badge(K.cerrado) + ' ')}
   ${kpi('Resultado del periodo · compañía · sin IVA', `<span style="color:${resultado < 0 ? 'var(--red)' : 'inherit'}">${eur(resultado)}</span>`, `obras ${eur(mbReal)} ${-estructura >= 0 ? '+' : '−'} fuera de obra ${eur(Math.abs(estructura))} ${estructura > 0 ? '(gastos de estructura)' : estructura < 0 ? '(ingresos sin obra)' : ''}`, linkRep('Profit and Loss Statement', perQ + '&periodicity=Monthly'), badge(K.cerrado) + ' ')}
   ${kpi('Caja hoy y previsión a 30 días · con IVA', `${eur(cajaHoy)} → ${eur(caja30)}`, `<span style="display:block;font-size:12px;line-height:1.5"><strong>+ cobros ${eur(cob30)}:</strong> hitos vencidos sin factura ${eur(P30.c.vencSinFac)} · facturas vencidas ${eur(P30.c.vencFac)} · por validar ${eur(P30.c.porValidar)} · próximos ${eur(P30.c.proximos)}<br><strong>− pagos ${eur(pag30)}:</strong> facturas de proveedor ${eur(P30.p.facProv)} · pedidos sin facturar ${eur(P30.p.pedidos)}<br>a 60 días ${eur(caja60)} · a 90 días ${eur(caja90)}</span>`, linkRep('General Ledger', `&from_date=2000-01-01&to_date=${hoy}&account=${encodeURIComponent(JSON.stringify(K.C.caja || []))}&group_by=Group%20by%20Voucher%20(Consolidated)`, 'saldo en bancos ↗'))}
   ${kpi('Ventas contratadas frente a facturado · sin IVA', `${eur(contratado)} / ${eur(facturado)}`, `pendiente de facturar ${eur(contratado - facturado)} · en borrador ${eur(borr)}`, `<a href="/desk/sales-order?company=${encodeURIComponent(CFG.empresa)}&docstatus=1" target="_blank" rel="noopener">Pedidos ↗</a> · <a href="/desk/sales-invoice?company=${encodeURIComponent(CFG.empresa)}" target="_blank" rel="noopener">Facturas ↗</a>`)}
   ${kpi('Cartera por cobrar · vencida · con IVA', `${eur(porCobrar)}<small style="font-size:12px;font-weight:400"> total</small> <span style="color:${vencido ? 'var(--red)' : 'inherit'}">${eur(vencido)}</span><small style="font-size:12px;font-weight:400"> vencida</small>`, `<span style="display:block;font-size:12px;line-height:1.5">${pend.length} factura(s) confirmadas pendientes${porCobrar ? ' · ' + pctM(mas30, porCobrar) + ' con más de 30 días vencida' : ''}<br>anticipos cobrados sin facturar (cta 2130) ${eur(K.saldoAnt)}<br>facturas en borrador ${eur(borr)} sin IVA</span>`, linkRep('Accounts Receivable', `&report_date=${hoy}`))}
   ${kpi('Obras en desviación crítica', `<span style="color:${crit.length ? 'var(--red)' : 'inherit'}">${crit.length}</span> · ${eur(crit.reduce((t, o) => t + Math.min(0, o.desv), 0))}`, `margen proyectado &lt; ${CFG.margenObjetivo} %, horas &gt; +${CFG.umbralHoras} % o retraso &gt; ${CFG.umbralRetraso} días`, `<a href="/desk/project?company=${encodeURIComponent(CFG.empresa)}&status=Open" target="_blank" rel="noopener">Proyectos ↗</a>`)}
  </div>`;
  // Zona 2 · A: puente resultado → caja
  const pasos = [['Resultado', resultado], ['Clientes por cobrar', -res.cli], ['Anticipos de clientes (2130)', -res.ant], ['Proveedores por pagar', -res.prov], ['IVA', -res.iva], ['Existencias y recepciones', -res.exist], ['Otros', -res.otros]].filter(([n, v], i) => i === 0 || Math.abs(v) >= 0.5);
  const svgA = (() => { const W = 640, H = 250, top = 20, bot = 200, vals = []; let acc = 0; pasos.forEach(([n, v]) => { vals.push([n, acc, acc + v, v]); acc += v; }); vals.push(['Variación de caja', 0, acc, acc]);
    const mx = Math.max(1, ...vals.flatMap(v => [Math.abs(v[1]), Math.abs(v[2])])), mn = Math.min(0, ...vals.flatMap(v => [v[1], v[2]])), mxv = Math.max(0, ...vals.flatMap(v => [v[1], v[2]]));
    const y = v => top + (mxv - v) / ((mxv - mn) || 1) * (bot - top), bw = W / vals.length - 14;
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:${W}px" role="img" aria-label="Puente del resultado a la variación de caja"><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="#bbb"/>
     ${vals.map(([n, a0, a1, v], i) => { const x = i * (W / vals.length) + 7, last = i === vals.length - 1, col = last ? '#1b1b1b' : i === 0 ? '#555' : v >= 0 ? '#2e7d4f' : '#c62828';
       return `<rect x="${x}" y="${Math.min(y(a0), y(a1))}" width="${bw}" height="${Math.max(1, Math.abs(y(a1) - y(a0)))}" fill="${col}" rx="2"/><text x="${x + bw / 2}" y="${Math.min(y(a0), y(a1)) - 4}" text-anchor="middle" font-size="11" fill="#333">${i === 0 || last ? eur(v) : eurS(v)}</text><text x="${x + bw / 2}" y="${H - 30}" text-anchor="middle" font-size="10" fill="#555">${esc(n.replace(' de clientes', ''))}</text>`; }).join('')}</svg>`; })();
  // B: mapa margen / horas
  const svgB = (() => { const W = 640, H = 270, os = obras.filter(o => o.r.T.venta), xs = os.map(o => o.hPct), ys = os.map(o => o.desv), sinDesv = os.filter(o => Math.abs(o.desv) < 0.5 && Math.abs(o.hPct) < 1);
    const xm = Math.max(20, ...xs.map(Math.abs)), ym = Math.max(500, ...ys.map(Math.abs)), vm = Math.max(1, ...os.map(o => o.r.T.venta));
    const X = v => 70 + (v + xm) / (2 * xm) * (W - 140), Y = v => 40 + (ym - v) / (2 * ym) * (H - 90);
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:${W}px" role="img" aria-label="Obras por desviación de horas y de margen"><line x1="${X(0)}" x2="${X(0)}" y1="10" y2="${H - 30}" stroke="#bbb"/><line x1="30" x2="${W - 10}" y1="${Y(0)}" y2="${Y(0)}" stroke="#bbb"/>
     <text x="${W - 12}" y="${H - 4}" text-anchor="end" font-size="10" fill="#777">más horas que lo previsto →</text><text x="${X(0) + 6}" y="14" font-size="10" fill="#777">↑ margen mejor que presupuesto</text><text x="${X(0) + 6}" y="${H - 18}" font-size="10" fill="#777">↓ margen peor (precio o compras)</text>${sinDesv.length ? `<text x="8" y="${H - 4}" font-size="10" fill="#777">${sinDesv.length} obra(s) sin desviación en el centro (pasa el ratón para verlas)</text>` : ''}
     ${os.map(o => `<g data-rentp="${esc(o.p.name)}" style="cursor:pointer"><circle cx="${X(o.hPct)}" cy="${Y(o.desv)}" r="${6 + 18 * Math.sqrt(o.r.T.venta / vm)}" fill="${o.sem === 'red' ? '#c62828' : o.sem === 'amb' ? '#e0a100' : '#2e7d4f'}" fill-opacity=".55" stroke="#222" stroke-width=".5"><title>${esc(sinDemo(o.p.customer || o.p.project_name))}: margen ${eurS(o.desv)} frente a presupuesto, horas ${Math.round(o.hPct)} %</title></circle>${sinDesv.includes(o) ? '' : `<text x="${X(o.hPct)}" y="${Y(o.desv) - 9 - 18 * Math.sqrt(o.r.T.venta / vm)}" text-anchor="middle" font-size="9.5" font-weight="600">${esc(sinDemo(o.p.customer || '').length > 24 ? sinDemo(o.p.customer).slice(0, 23) + '…' : sinDemo(o.p.customer || ''))}</text>`}</g>`).join('')}</svg>`; })();
  const zona2 = `<div class="cols" style="margin-top:18px"><div><h2>Del resultado a la caja <small style="font-weight:400;color:var(--mut)">${esc(per.txt)} · fecha contable</small></h2>${svgA}<p class="lead" style="font-size:12px">Por qué un periodo con beneficio puede no dejar caja: lo que queda pendiente de cobro, lo que aún no se ha pagado, el IVA y el material en almacén. ${linkRep('Cash Flow', perQ + '&periodicity=Monthly', 'Flujo de caja en ERPNext ↗')}</p></div>
   <div><h2>Margen y horas por obra <small style="font-weight:400;color:var(--mut)">toda la vida de la obra</small></h2>${svgB}<p class="lead" style="font-size:12px">Eje vertical: desviación del margen proyectado frente al presupuesto (precio y compras). Eje horizontal: desviación de horas en las fases con horas reales (ejecución). Tamaño: venta. Pulsa una burbuja para ver la obra.</p></div></div>`;
  // Zona 3: tabla maestra
  const sem = s2 => `<span class="tag ${s2 === 'red' ? 'red' : s2 === 'ok' ? 'ok' : ''}" style="${s2 === 'amb' ? 'background:#fff3cd;color:#7a5b00' : ''}">${s2 === 'red' ? 'crítica' : s2 === 'amb' ? 'vigilar' : 'en objetivo'}</span>`;
  const zona3 = `<h2 style="margin-top:22px">Obras <small style="font-weight:400;color:var(--mut)">sin IVA · presupuesto, comprometido y real · vida de la obra · «real contabilizado» es el libro mayor: el equipo de fábrica cuenta como coste al entregarlo en obra, no al recibirlo · pulsa una obra para ver su PyG por partida</small></h2>
  <div style="overflow-x:auto"><table style="font-size:13px"><tr><th>Proyecto</th><th>Plazo</th><th class="n">Horas</th><th class="n">Presupuesto</th><th class="n">Comprometido</th><th class="n">Real contabilizado</th><th class="n">Margen proyectado</th><th class="n">Desviación</th></tr>
  ${obras.sort((a, b) => a.desv - b.desv).map(o => `<tr><td><button class="lnk" data-rentp="${esc(o.p.name)}"><b>${esc(sinDemo(o.p.customer || o.p.project_name))}</b></button><br><small>${erpDoc('Project', o.p.name)} ${o.p.status === 'Open' ? '' : tagDoc(ESTADO_PRJ[o.p.status] || o.p.status, 1)}</small></td>
   <td><small>fin ${fmt(o.p.expected_end_date || o.p.tareas.slice(-1)[0]?.exp_end_date)}</small><br>${o.retraso ? `<b style="color:${o.retraso > CFG.umbralRetraso ? 'var(--red)' : '#7a5b00'}">+${o.retraso} d retraso</b>` : '<small>en plazo</small>'}</td>
   <td class="n">${o.hP ? `${o.hR} / ${o.hP} h<br><small style="color:${o.hPct > CFG.umbralHoras ? 'var(--red)' : 'inherit'}">${o.hPct >= 0 ? '+' : ''}${Math.round(o.hPct)} %</small>` : '—'}<br><small>${enlaceErp('task?project=' + encodeURIComponent(o.p.name), 'tareas')}</small></td>
   <td class="n">venta ${eur(o.r.T.venta)}<br><small>${o.sinPres ? '<span class="tag mut">sin presupuesto de coste</span>' : `coste ${eur(o.r.T.previsto)} · margen ${eur(o.mPres)} (${pctM(o.mPres, o.r.T.venta)})`}</small></td>
   <td class="n">${eur(o.r.T.comprometido)}<br><small><a href="/desk/purchase-order?project=${encodeURIComponent(o.p.name)}&docstatus=1&per_received=${encodeURIComponent(JSON.stringify(['<', 100]))}" target="_blank" rel="noopener">pendientes de recibir ↗</a></small></td>
   <td class="n">ingresos ${eur(o.g.ing)}<br><small>gastos ${eur(o.g.gas)} · margen <span style="color:${o.g.ing - o.g.gas < -0.5 ? 'var(--red)' : 'inherit'}">${eur(o.g.ing - o.g.gas)}</span></small><br><small>${pygProyectos([o.p.name], (o.p.creation || hoy).slice(0, 10) < `${HOY.getFullYear()}-01-01` ? (o.p.creation || '').slice(0, 10) : `${HOY.getFullYear()}-01-01`, hoy, 'PyG ↗')} · ${linkRep('General Ledger', `&project=${encodeURIComponent(JSON.stringify([o.p.name]))}&from_date=${HOY.getFullYear()}-01-01&to_date=${hoy}`, 'mayor ↗')}</small></td>
   <td class="n">${o.sinPres ? '—<br><small>sin presupuesto</small>' : `<b style="color:${o.mProy < -0.5 ? 'var(--red)' : 'inherit'}">${eur(o.mProy)}</b><br><small style="color:${o.mProy < -0.5 ? 'var(--red)' : 'inherit'}">${pc(o.pctProy)}</small>${(() => { const mo = o.r.filas.find(f => f.p === 'Mano de obra propia'), pend = mo ? mo.cierre - mo.real : 0; return pend > 0.5 ? `<br><small title="El margen al cierre descuenta la mano de obra propia que falta por hacer; no es una desviación">incl. −${eur(pend)} de mano de obra propia por hacer</small>` : ''; })()}`}</td><td class="n" style="color:${o.desv < -0.5 ? 'var(--red)' : 'inherit'}">${o.sinPres ? '—' : eurS(o.desv)}<br>${sem(o.sem)}${o.motivo ? `<br><small>${esc(o.motivo)}</small>` : ''}</td></tr>`).join('')}
  ${(() => { const t = obras.reduce((a, o) => ({ v: a.v + o.r.T.venta, vp: a.vp + (o.sinPres ? 0 : o.r.T.venta), c: a.c + o.r.T.previsto, cm: a.cm + o.r.T.comprometido, gi: a.gi + o.g.ing, gg: a.gg + o.g.gas, mp: a.mp + (o.sinPres ? 0 : o.mProy), d: a.d + o.desv }), { v: 0, vp: 0, c: 0, cm: 0, gi: 0, gg: 0, mp: 0, d: 0 }), nsp = obras.filter(o => o.sinPres).length;
    return `<tr class="tot"><td colspan="3"><b>Total ${obras.length} obra(s)</b></td><td class="n"><b>venta ${eur(t.v)}</b><br><small>coste ${eur(t.c)}</small></td><td class="n"><b>${eur(t.cm)}</b></td><td class="n"><b>${eur(t.gi - t.gg)}</b><br><small>ingresos ${eur(t.gi)} · gastos ${eur(t.gg)}</small></td><td class="n"><b>${eur(t.mp)}</b><br><small>${pctM(t.mp, t.vp)}${nsp ? ` sobre ${eur(t.vp)} de venta con presupuesto (sin contar ${nsp} obra(s) sin presupuesto)` : ''}</small></td><td class="n"><b>${eurS(t.d)}</b></td></tr>`; })()}</table></div>`;
  // Zona 4: ventas y facturación + cobros
  const VF = st.vfil || 'todas', TV = { c: 0, f: 0, b: 0, p: 0 };
  const filasV = sos.filter(so => !CAN || (origenSO[so.name] || 'Sin origen') === CAN).filter(so => casa(so.name, so.customer, D.proyectos.find(p => p.sales_order === so.name)?.name)).map(so => { const pr = D.proyectos.find(p => p.sales_order === so.name), fs = (D.facturas || []).filter(f => f.pedido === so.name || (pr && f.project === pr.name)), conf = fs.filter(f => f.docstatus === 1).reduce((t, f) => t + (f.net_total || 0), 0), bo = fs.filter(f => f.docstatus === 0).reduce((t, f) => t + (f.net_total || 0), 0), cont = so.net_total || 0;
    if (VF === 'pendientes' && cont - conf <= 0.5) return ''; if (VF === 'borradores' && !bo) return '';
    TV.c += cont; TV.f += conf; TV.b += bo; TV.p += cont - conf;
    const sig = plazosCobro(so).find(p => p.estado !== 'Cobrado' || !p.factura || p.factura.docstatus === 0); const vis = (D.visitas || []).find(v => v.cliente === so.customer || D.ofertas.find(q => q.name === v.oferta)?.pedido === so.name), lead = vis?.lead;
    const pctF = cont ? Math.round(conf / cont * 100) : 0;
    return `<tr><td>${erpDoc('Customer', so.customer, sinDemo(so.customer))}${lead ? `<br><small>lead ${erpDoc('Lead', lead)}</small>` : ''}</td><td>${pr ? erpDoc('Project', pr.name) + ' ' + tagDoc(ESTADO_PRJ[pr.status] || pr.status, 1) : '—'}<br><small>${erpDoc('Sales Order', so.name)}</small></td><td class="n">${eur(cont)}</td><td class="n"><a href="/desk/sales-invoice?project=${encodeURIComponent(pr?.name || '')}&docstatus=1" target="_blank" rel="noopener">${eur(conf)} ↗</a></td><td class="n">${bo ? `${eur(bo)}<br><span class="tag mut">borrador · no contabilizado</span>` : '—'}</td><td class="n"><b>${eur(cont - conf)}</b></td>
     <td class="n">${pctF} %<div style="height:4px;background:#eee;border-radius:2px;margin-top:3px"><div style="height:4px;width:${Math.min(100, pctF)}%;background:var(--ink);border-radius:2px"></div></div><small>avance ${Math.round(pr?.percent_complete || 0)} %</small></td>
     <td>${sig ? `${esc(nombreHito(sig))}<br><small>${fmt(sig.due_date)} · ${sig.factura ? (sig.factura.docstatus === 0 ? `<button class="lnk" data-confirmarfac="${esc(sig.factura.name)}">confirmar factura</button>` : 'facturado') : `<button class="lnk" data-facturar="${esc(so.name + '|' + sig.name)}">facturar</button>`}${sig.estado !== 'Cobrado' ? ` · <button class="lnk" data-cobro="${esc(so.name + '|' + sig.name)}">registrar cobro</button>` : ''}</small>` : '<small>todo facturado y cobrado</small>'}</td></tr>`; }).join('');
  const AF = st.aging || 'todas', en7 = masDias(hoy, 7), dvDe = f => f.due_date && f.due_date < hoy ? diasDesde(f.due_date) : 0;
  const ag = pend.filter(f => casa(f.name, f.customer, f.project)).filter(f => AF === 'todas' || (AF === 'vencidas' ? dvDe(f) > 0 : AF === 'mas15' ? dvDe(f) > 15 : AF === 'siete' ? f.due_date && f.due_date >= hoy && f.due_date <= en7 : f.outstanding_amount < f.grand_total - 0.5)).sort((a, b) => dvDe(b) - dvDe(a) || b.outstanding_amount - a.outstanding_amount);
  const porTramo = TRAMOS.map(t => ({ t, v: pend.filter(f => tramoDe(dvDe(f))[0] === t[0]).reduce((s2, f) => s2 + f.outstanding_amount, 0) }));
  const zona4 = `<h2 style="margin-top:22px">Ventas y facturación <small style="font-weight:400;color:var(--mut)">pedidos firmados · sin IVA</small></h2>
  <div class="bar">${[['todas', 'Todas'], ['pendientes', 'Pendientes de facturar'], ['borradores', 'Con borradores']].map(([k, t]) => `<button data-vfil="${k}" class="${VF === k ? 'on' : ''}">${t}</button>`).join('')}<a class="btn" href="/desk/sales-invoice?company=${encodeURIComponent(CFG.empresa)}" target="_blank" rel="noopener">Facturas en ERPNext ↗</a></div>
  <div style="overflow-x:auto"><table style="font-size:13px"><tr><th>Cliente / lead</th><th>Proyecto</th><th class="n">Contratado</th><th class="n">Facturado confirmado</th><th class="n">Borradores</th><th class="n">Pendiente de facturar</th><th class="n">% facturado</th><th>Próximo hito / acción</th></tr>${filasV}
   <tr class="tot"><td colspan="2"><b>Total</b></td><td class="n"><b>${eur(TV.c)}</b></td><td class="n"><b>${eur(TV.f)}</b></td><td class="n"><b>${eur(TV.b)}</b></td><td class="n"><b>${eur(TV.p)}</b></td><td class="n"><b>${TV.c ? Math.round(TV.f / TV.c * 100) : 0} %</b></td><td></td></tr></table></div>
  <h2 style="margin-top:22px">Cobros y antigüedad <small style="font-weight:400;color:var(--mut)">facturas confirmadas · con IVA · por fecha de vencimiento</small></h2>
  <div class="kpis cinco">${porTramo.map(({ t, v }) => `<div class="kpi"><small>${t[1]}</small><b style="color:${t[0] === 'al dia' ? 'inherit' : t[0] === '1-15' ? '#7a5b00' : 'var(--red)'}">${eur(v)}</b><span>${pend.filter(f => tramoDe(dvDe(f))[0] === t[0]).length} factura(s)</span></div>`).join('')}</div>
  <div class="bar">${[['todas', 'Todas pendientes'], ['vencidas', 'Vencidas'], ['mas15', 'Más de 15 días'], ['siete', 'Vencen en 7 días'], ['parcial', 'Cobro parcial']].map(([k, t]) => `<button data-aging="${k}" class="${AF === k ? 'on' : ''}">${t}</button>`).join('')}${linkRep('Accounts Receivable', `&report_date=${hoy}`, 'Antigüedad en ERPNext ↗')}</div>
  ${ag.length ? `<div style="overflow-x:auto"><table style="font-size:13px"><tr><th>Factura</th><th>Cliente</th><th>Proyecto</th><th>Emisión</th><th>Vencimiento</th><th>Retraso / tramo</th><th class="n">Total</th><th class="n">Cobrado</th><th class="n">Pendiente</th><th>Estado</th></tr>${ag.map(f => { const dv = dvDe(f);
    return `<tr><td>${erpDoc('Sales Invoice', f.name)} ${pdfFactura(f)}</td><td>${erpDoc('Customer', f.customer, sinDemo(f.customer))}</td><td>${f.project ? erpDoc('Project', f.project) : '—'}</td><td>${fmt(f.posting_date)}</td><td>${fmt(f.due_date)}</td><td>${tagTramo(dv)}</td><td class="n">${eur(f.grand_total)}</td><td class="n">${eur(f.grand_total - f.outstanding_amount)}</td><td class="n"><b>${eur(f.outstanding_amount)}</b></td><td>${tagDoc(dv ? 'Vencida' : f.outstanding_amount < f.grand_total - 0.5 ? 'Cobrada parcial' : 'Pendiente', 1)}</td></tr>`; }).join('')}
   <tr class="tot"><td colspan="6"><b>Total ${ag.length} factura(s)</b> · vencido ${eur(ag.filter(f => dvDe(f) > 0).reduce((t, f) => t + f.outstanding_amount, 0))}</td><td class="n"><b>${eur(ag.reduce((t, f) => t + f.grand_total, 0))}</b></td><td class="n"><b>${eur(ag.reduce((t, f) => t + f.grand_total - f.outstanding_amount, 0))}</b></td><td class="n"><b>${eur(ag.reduce((t, f) => t + f.outstanding_amount, 0))}</b></td><td></td></tr></table></div>`
    : `<p class="vacio">${facConf.length ? 'Nada en este filtro.' : 'No hay facturas de venta confirmadas: la cartera se forma al confirmarlas (ahora hay ' + eur(borr) + ' en borrador).'}</p>`}`;
  // Alertas por severidad: lo rojo primero, cada una con su documento en ERPNext
  const al = [];
  K.obras.filter(enCanal).filter(o => o.p.status === 'Open').forEach(o => {
    const nom = sinDemo(o.p.customer || o.p.project_name);
    if (o.sinPres) al.push([1, 'Sin presupuesto', `${nom}: la obra no tiene presupuesto de coste (pedidos de compra del plan), el margen no se puede medir`, erpDoc('Project', o.p.name), o.p.name]);
    else if (o.pctProy < CFG.margenObjetivo) al.push([o.pctProy < CFG.margenObjetivo - 5 ? 3 : 2, 'Margen', Math.abs(o.desv) < 0.5 ? `${nom}: margen presupuestado ${pc(o.pctPres)} (objetivo ${CFG.margenObjetivo} %): el presupuesto ya nació por debajo` : `${nom}: margen proyectado ${pc(o.pctProy)} (objetivo ${CFG.margenObjetivo} %), ${eurS(o.desv)} frente a presupuesto`, erpDoc('Project', o.p.name), o.p.name]);
    if (!o.sinPres && o.pctProy >= CFG.margenObjetivo && PARAM().sobrecoste > 0 && -o.desv >= PARAM().sobrecoste) al.push([3, 'Sobrecoste', `${nom}: ${eur(-o.desv)} más de coste que lo presupuestado (límite ${eur(PARAM().sobrecoste)}); el margen sigue en ${pc(o.pctProy)}`, erpDoc('Project', o.p.name), o.p.name]);
    if (o.hPct > CFG.umbralHoras) al.push([o.hPct > 2 * CFG.umbralHoras ? 3 : 2, 'Horas', `${sinDemo(o.p.customer || o.p.project_name)}: ${o.hR} h reales frente a ${o.hP} h previstas (+${Math.round(o.hPct)} %)`, enlaceErp('task?project=' + encodeURIComponent(o.p.name), 'tareas'), o.p.name]);
    if (o.retraso > CFG.umbralRetraso) al.push([o.retraso > 2 * CFG.umbralRetraso ? 3 : 2, 'Plazo', `${sinDemo(o.p.customer || o.p.project_name)}: fases con ${o.retraso} días de retraso`, enlaceErp('task?project=' + encodeURIComponent(o.p.name) + '&status=Overdue', 'tareas'), o.p.name]); });
  // Fábrica retrasada antes de movilizar el montaje: la fase de producción (ON LEVEL) pasó su fecha y el montaje está a menos de una semana.
  K.obras.filter(enCanal).filter(o => o.p.status === 'Open').forEach(o => {
    const fab = o.p.tareas.find(t => (t.type === 'Producción' || /fabricaci/i.test(t.subject)) && t.status !== 'Completed' && t.exp_end_date && t.exp_end_date.slice(0, 10) < hoy); if (!fab) return;
    const d = diasDesde(fab.exp_end_date), mon = o.p.tareas.filter(t => t.type === 'Montaje' && t.status !== 'Completed' && t.exp_start_date).sort((a, b) => a.exp_start_date.localeCompare(b.exp_start_date))[0], dm = mon ? Math.round((pd(mon.exp_start_date.slice(0, 10)) - pd(hoy)) / 864e5) : null;
    al.push([dm != null && dm <= 7 ? 3 : 2, 'Fábrica', `${sinDemo(o.p.customer || o.p.project_name)}: fabricación de ON LEVEL retrasada ${d} día(s)${mon ? ` y el montaje empieza ${dm <= 0 ? 'ya' : `en ${dm} día(s) (${fmt(mon.exp_start_date)})`}: reprograma el montaje o confirma la salida con ON LEVEL` : ''}`, fab.orden_fabricacion ? erpDoc('Work Order', fab.orden_fabricacion) : erpDoc('Task', fab.name), o.p.name]); });
  pend.forEach(f => { const dv = f.due_date && f.due_date < hoy ? diasDesde(f.due_date) : 0; if (dv > 0) al.push([dv > 15 ? 3 : 2, 'Impago', `${sinDemo(f.customer)}: ${eur(f.outstanding_amount)} vencidos hace ${dv} días`, erpDoc('Sales Invoice', f.name), f.project]); });
  D.pedidos.forEach(so => (so.cobros || []).filter(c => c.docstatus === 0).forEach(c => al.push([2, 'Cobro sin validar', `${sinDemo(so.customer)}: cobro de ${eur(c.paid_amount)} registrado el ${fmt(c.posting_date)} pendiente de validar`, erpDoc('Payment Entry', c.name), null])));
  (D.facturas || []).filter(f => f.docstatus === 0 && diasDesde(f.posting_date) > 7).forEach(f => al.push([1, 'Factura en borrador', `${sinDemo(f.customer)}: ${eur(f.grand_total)} en borrador desde hace ${diasDesde(f.posting_date)} días`, erpDoc('Sales Invoice', f.name), f.project]));
  D.proyectos.flatMap(p => p.compras.map(po => ({ po, p }))).filter(({ po }) => po.docstatus === 1 && !(po.recepciones || []).length && !(po.facturas || []).length && po.schedule_date && po.schedule_date.slice(0, 10) < hoy)
    .forEach(({ po, p }) => al.push([2, 'Compra retrasada', `${sinDemo(po.supplier)} (${sinDemo(p.customer || '')}): entrega prevista el ${fmt(po.schedule_date)} sin recibir`, erpDoc('Purchase Order', po.name), p.name]));
  const alF = al.filter(x => casa(x[2], x[4])).sort((a, b) => b[0] - a[0]);
  const SEV = { 3: ['CRÍTICA', 'background:#fde2e2;color:#9b1c1c'], 2: ['ATENCIÓN', 'background:#fff3cd;color:#7a5b00'], 1: ['AVISO', 'background:#eef2f6;color:#334'] };
  const zona0 = `<h2>Alertas <small style="font-weight:400;color:var(--mut)">${alF.filter(x => x[0] === 3).length} críticas · ${alF.filter(x => x[0] === 2).length} de atención · ${alF.filter(x => x[0] === 1).length} avisos</small></h2>
  ${alF.length ? `<table style="font-size:13px">${alF.slice(0, st.alTodas ? 999 : 8).map(x => `<tr><td style="width:96px"><span class="tag" style="${SEV[x[0]][1]}">${SEV[x[0]][0]}</span></td><td style="width:130px"><b>${esc(x[1])}</b></td><td>${esc(x[2])}${x[4] && x[1] !== 'Impago' ? ` · <button class="lnk" data-rentp="${esc(x[4])}">ver obra</button>` : ''}</td><td class="n">${x[3]}</td></tr>`).join('')}</table>
   ${alF.length > 8 ? `<button class="lnk" data-altodas>${st.alTodas ? 'Ver solo las 8 primeras' : `Ver las ${alF.length} alertas`}</button>` : ''}` : '<p class="vacio">Sin alertas.</p>'}`;
  const porCanal = canales.map(c => { const os = K.obras.filter(o => canalDe(o) === c), cp = os.filter(o => !o.sinPres), v = cp.reduce((t, o) => t + o.r.T.venta, 0), m = cp.reduce((t, o) => t + o.mProy, 0);
    return { c, n: os.length, venta: os.reduce((t, o) => t + o.r.T.venta, 0), v, m, desv: cp.reduce((t, o) => t + o.desv, 0), crit: os.filter(o => o.critica).length, sp: os.length - cp.length }; }).sort((a, b) => b.venta - a.venta);
  const barCanal = `<div class="bar" style="margin-top:6px"><small style="color:var(--mut)">Canal de venta:</small>${[['', 'Todos'], ...canales.map(c => [c, c])].map(([k, t]) => `<button data-rcanal="${esc(k || '*')}" class="${CAN === k ? 'on' : ''}">${esc(t)}</button>`).join('')}${CAN ? `<small style="color:var(--mut)">filtra obras, ventas y alertas de obra · la PyG, la caja y la cartera siguen siendo de toda la compañía</small>` : ''}</div>`;
  const zonaCanal = `<h2 style="margin-top:22px">Rentabilidad por canal de venta <small style="font-weight:400;color:var(--mut)">origen de la visita · sin IVA · margen proyectado solo de obras con presupuesto de coste</small></h2>
  <div style="overflow-x:auto"><table style="font-size:13px"><tr><th>Canal</th><th class="n">Obras</th><th class="n">Venta contratada</th><th class="n">Margen proyectado</th><th class="n">% margen</th><th class="n">Desviación</th><th class="n">Críticas</th></tr>
  ${porCanal.map(x => `<tr${CAN === x.c ? ' style="background:var(--bg2,#f5f5f5)"' : ''}><td><button class="lnk" data-rcanal="${esc(x.c)}"><b>${esc(x.c)}</b></button></td><td class="n">${x.n}${x.sp ? `<br><small>${x.sp} sin presupuesto</small>` : ''}</td><td class="n">${eur(x.venta)}</td><td class="n">${x.v ? eur(x.m) : '—'}</td><td class="n" style="color:${x.v && x.m / x.v * 100 < CFG.margenObjetivo ? 'var(--red)' : 'inherit'}">${x.v ? pctM(x.m, x.v) : '—'}</td><td class="n" style="color:${x.desv < -0.5 ? 'var(--red)' : 'inherit'}">${x.v ? eurS(x.desv) : '—'}</td><td class="n">${x.crit ? `<b style="color:var(--red)">${x.crit}</b>` : '0'}</td></tr>`).join('')}</table></div>`;
  return head + barCanal + zona0 + zona1 + zona2 + zonaCanal + zona3 + zona4;
}
function detalleRentabilidad(p, r) {
  const hs = p.tareas.filter(t => t.expected_time || t.horas_reales);
  return `<p style="margin:0 0 6px"><button class="lnk" data-rentp="">← Todas las obras</button></p><h1>${esc(sinDemo(p.customer || p.project_name))}</h1>
  <p class="lead">${esc(p.name)} · pedido ${esc(r.so?.name || '')} · ${enlaceErp('project/' + encodeURIComponent(p.name), 'Proyecto en ERPNext (costes y margen)')} · ${pygProyectos([p.name], `${HOY.getFullYear()}-01-01`, `${HOY.getFullYear()}-12-31`, 'Cuenta de resultados de la obra ↗')} · <a href="/desk/query-report/General Ledger?company=${encodeURIComponent(CFG.empresa)}&project=${encodeURIComponent(JSON.stringify([p.name]))}&from_date=${HOY.getFullYear()}-01-01&to_date=${hoy}" target="_blank" rel="noopener">Asientos de la obra ↗</a></p>
  <div class="kpis"><div class="kpi"><small>Venta</small><b>${eur(r.T.venta)}</b><span>sin IVA</span></div><div class="kpi"><small>Margen previsto</small><b>${eur(r.T.venta - r.T.previsto)}</b><span>${pctM(r.T.venta - r.T.previsto, r.T.venta)}</span></div>
   <div class="kpi"><small>Margen al cierre</small><b style="color:${r.T.venta - r.T.cierre < -0.5 ? 'var(--red)' : 'inherit'}">${eur(r.T.venta - r.T.cierre)}</b><span>${pctM(r.T.venta - r.T.cierre, r.T.venta)}</span></div><div class="kpi"><small>Desviación sobre el margen</small><b style="color:${r.T.cierre - r.T.previsto > 0.5 ? 'var(--red)' : 'inherit'}">${eurS(r.T.previsto - r.T.cierre)}</b><span>negativa = cuesta más de lo presupuestado · coste real ${eur(r.T.real)}</span></div></div>
  <h2>PyG por partida <small style="font-weight:400;color:var(--mut)">sin IVA · real = recepciones y facturas confirmadas; comprometido = pedidos confirmados aún sin recibir</small></h2><div style="overflow-x:auto"><table style="font-size:13px"><tr><th>Partida</th><th>Cuenta PGC</th><th class="n">Venta</th><th class="n">Presupuesto coste</th><th class="n">Comprometido</th><th class="n">Real</th><th class="n">Exposición</th><th class="n">Desviación<br><small>sobre margen</small></th><th class="n">Margen al cierre</th><th>Documentos</th></tr>
  ${r.filas.map(f => { const d = f.cierre - f.previsto, ex = f.real + (f.comprometido || 0); return `<tr><td><b>${esc(f.p)}</b>${f.borrador ? `<br><small>${eur(f.borrador)} en pedidos borrador</small>` : ''}</td><td><small>${esc(TIPO_PGC[f.p] || '')}</small></td><td class="n">${eur(f.venta)}</td><td class="n">${eur(f.previsto)}</td><td class="n">${eur(f.comprometido || 0)}</td><td class="n">${eur(f.real)}</td><td class="n">${eur(ex)}</td>
   <td class="n" style="color:${d > 0.5 ? 'var(--red)' : 'inherit'}">${eurS(-d)}<br><small>${f.previsto && Math.abs(d) > 0.5 ? `coste ${d > 0 ? '+' : ''}${pc(d / f.previsto * 100)}` : ''}</small></td><td class="n"><b style="color:${f.mCierre < -0.5 ? 'var(--red)' : 'inherit'}">${eur(f.mCierre)}</b><br><small>${pctM(f.mCierre, f.venta)}</small></td>
   <td><small>${[...new Map((f.docs || []).map(x => [x[1], x])).values()].map(([dt, n]) => erpDoc(dt, n)).join('<br>') || '—'}</small></td></tr>`; }).join('')}
  <tr><td><b>Total</b></td><td></td><td class="n"><b>${eur(r.T.venta)}</b></td><td class="n"><b>${eur(r.T.previsto)}</b></td><td class="n"><b>${eur(r.T.comprometido || 0)}</b></td><td class="n"><b>${eur(r.T.real)}</b></td><td class="n"><b>${eur(r.T.real + (r.T.comprometido || 0))}</b></td><td class="n"><b style="color:${r.T.cierre - r.T.previsto > 0.5 ? 'var(--red)' : 'inherit'}">${eurS(r.T.previsto - r.T.cierre)}</b></td><td class="n"><b style="color:${r.T.venta - r.T.cierre < -0.5 ? 'var(--red)' : 'inherit'}">${eur(r.T.venta - r.T.cierre)}</b></td><td></td></tr></table></div>
  ${r.extras.length ? `<h2>Adicionales facturados por proveedores</h2><table><tr><th>Proveedor</th><th>Concepto</th><th class="n">Horas</th><th class="n">Importe</th><th>Al cliente</th></tr>${r.extras.map(x => `<tr><td>${esc(sinDemo(x.supplier))}</td><td>${esc(x.extra_concepto || '')}</td><td class="n">${x.extra_horas || 0}</td><td class="n">${eur(x.extra_importe)}</td><td>${x.extra_repercutido ? tagEstado('Repercutido') : '<span class="tag red">No repercutido</span>'}</td></tr>`).join('')}</table>` : ''}
  ${bloquePyGObra(p)}
  ${bloqueCaja(p)}
  <h2>Horas por fase</h2><table><tr><th>Fase</th><th class="n">Previstas</th><th class="n">Reales</th><th class="n">Desviación</th><th class="n">Coste previsto</th><th class="n">Coste real</th></tr>${hs.map(t => { const d = (t.horas_reales || 0) - (t.expected_time || 0); return `<tr><td>${esc(t.subject)}</td><td class="n">${t.expected_time || 0} h</td><td class="n">${t.horas_reales || 0} h</td><td class="n" style="color:${d > 0 ? 'var(--red)' : 'inherit'}">${d > 0 ? '+' : ''}${d} h</td><td class="n">${eur(t.coste_previsto || 0)}</td><td class="n">${eur(t.coste_real || 0)}</td></tr>`; }).join('')}</table>`;
}
function vPyG() {
  const a = HOY.getFullYear(), P = st.pygProy || '';
  if (!st.pyg || st.pyg.clave !== a + '|' + P) { st.pyg = { clave: a + '|' + P, cargando: true }; cargarPyG(a, P).then(r => { st.pyg = { clave: a + '|' + P, ...r }; if (st.vista === 'pyg') pintar(); }).catch(e => { st.pyg = { clave: a + '|' + P, error: e.message }; if (st.vista === 'pyg') pintar(); }); }
  const g = st.pyg, ms = [...Array(12)].map((_, i) => i);
  const sel = `<select data-pygproy style="max-width:320px"><option value="">Toda la empresa</option>${D.proyectos.filter(p => p.sales_order).map(p => `<option value="${esc(p.name)}" ${p.name === P ? 'selected' : ''}>${esc(sinDemo(p.customer || ''))} · ${esc(p.name)}</option>`).join('')}</select>`;
  const head = `<h1>Cuenta de resultados ${a}</h1><p class="lead">Ingresos y gastos contabilizados en ERPNext (facturas validadas, recepciones de compra, cobros no cuentan). Elige una obra para ver solo la suya. <a href="/desk/query-report/Profit and Loss Statement?company=${encodeURIComponent(CFG.empresa)}&period_start_date=${a}-01-01&period_end_date=${a}-12-31&periodicity=Monthly${P ? '&project=' + encodeURIComponent(P) : ''}" target="_blank" rel="noopener">Abrir en ERPNext ↗</a></p><div class="bar">${sel}</div>`;
  if (g.cargando) return head + '<p class="vacio">Cargando asientos…</p>';
  if (g.error) return head + `<p class="aviso">${esc(g.error)}</p>`;
  const fila = (c, cls = '') => `<tr class="${cls}"><td>${esc(c.nombre)}</td>${ms.map(m => `<td class="n">${c.m[m] ? eur(c.m[m]) : ''}</td>`).join('')}<td class="n"><b>${eur(c.total)}</b></td></tr>`;
  const tot = (xs, nombre) => ({ nombre, m: ms.map(m => xs.reduce((s, c) => s + (c.m[m] || 0), 0)), total: xs.reduce((s, c) => s + c.total, 0) });
  const I = tot(g.ingresos, 'Total ingresos'), G = tot(g.gastos, 'Total gastos'), R = { nombre: 'Resultado', m: ms.map(m => I.m[m] - G.m[m]), total: I.total - G.total };
  const poProy = n => D.proyectos.find(x => x.compras.some(c => c.name === n))?.name;
  const bv = (D.facturas || []).filter(f => f.docstatus === 0 && (!P || facturasDe(D.proyectos.find(x => x.name === P) || { name: P }).includes(f))), bc = (D.facturasProv || []).filter(f => f.docstatus === 0 && (!P || poProy(f.pedidoCompra) === P));
  const sv = bv.reduce((t, f) => t + (f.net_total || 0), 0), sc = bc.reduce((t, f) => t + (f.net_total || 0), 0);
  const estados = `<h2>Estado de lo contabilizado</h2><table>
   <tr><td>Resultado contabilizado <small>(facturas y recepciones confirmadas)</small></td><td class="n"><b>${eur(R.total)}</b></td><td></td></tr>
   <tr><td>Facturas de venta en borrador · ${bv.length}<br><small>${bv.slice(0, 6).map(f => erpDoc('Sales Invoice', f.name)).join(' · ')}</small></td><td class="n">+${eur(sv)}</td><td class="n"><a class="btn" href="/desk/sales-invoice?company=${encodeURIComponent(CFG.empresa)}&docstatus=0" target="_blank" rel="noopener">Ver en ERPNext ↗</a></td></tr>
   <tr><td>Facturas de compra en borrador · ${bc.length}<br><small>${bc.slice(0, 6).map(f => erpDoc('Purchase Invoice', f.name)).join(' · ')}</small></td><td class="n">−${eur(sc)}</td><td class="n"><a class="btn" href="/desk/purchase-invoice?company=${encodeURIComponent(CFG.empresa)}&docstatus=0" target="_blank" rel="noopener">Ver en ERPNext ↗</a></td></tr>
   <tr><td><b>Resultado si se confirman los borradores</b></td><td class="n"><b>${eur(R.total + sv - sc)}</b></td><td class="n"><small>${pctM(R.total + sv - sc, I.total + sv)} sobre ingresos</small></td></tr></table>
   ${bv.length ? '<p class="lead" style="font-size:13px">Las facturas de venta en borrador se confirman en Facturación → Cobros y facturas (botón «Confirmar») o en ERPNext.</p>' : ''}`;
  return head + `<div class="kpis"><div class="kpi"><small>Ingresos</small><b>${eur(I.total)}</b><span>sin IVA</span></div><div class="kpi"><small>Gastos</small><b>${eur(G.total)}</b><span>&nbsp;</span></div><div class="kpi"><small>Resultado</small><b style="color:${R.total < 0 ? 'var(--red)' : 'inherit'}">${eur(R.total)}</b><span>${pctM(R.total, I.total)} sobre ingresos</span></div></div>
  <div style="overflow-x:auto"><table style="font-size:13px"><tr><th>Cuenta</th>${ms.map(m => `<th class="n">${new Date(a, m, 1).toLocaleDateString('es-ES', { month: 'short' })}</th>`).join('')}<th class="n">Total</th></tr>
  <tr><td colspan="14"><b>Ingresos (grupo 7)</b></td></tr>${g.ingresos.map(c => fila(c)).join('')}${fila(I, 'tot')}
  <tr><td colspan="14"><b>Gastos (grupo 6)</b></td></tr>${g.gastos.map(c => fila(c)).join('')}${fila(G, 'tot')}${fila(R, 'tot')}</table></div>
  ${estados}
  ${!P && g.porProy ? `<h2>Por proyecto</h2><table><tr><th>Proyecto</th><th class="n">Ingresos</th><th class="n">Gastos</th><th class="n">Resultado</th><th class="n">En borrador</th><th></th></tr>${Object.entries({ ...Object.fromEntries(D.proyectos.filter(p => p.sales_order).map(p => [p.name, { ing: 0, gas: 0 }])), ...g.porProy }).sort((a, b) => (b[1].ing - b[1].gas) - (a[1].ing - a[1].gas)).map(([k, x]) => { const pr = D.proyectos.find(p => p.name === k), bv2 = k ? facturasDe(pr || { name: k }).filter(f => f.docstatus === 0).reduce((t, f) => t + f.net_total, 0) : 0;
    return `<tr><td>${k ? `<b>${esc(sinDemo(pr?.customer || pr?.project_name || k))}</b><br><small>${erpDoc('Project', k)}</small>` : '<b>Estructura y gastos sin obra</b>'}</td><td class="n">${eur(x.ing)}</td><td class="n">${eur(x.gas)}</td><td class="n" style="color:${x.ing - x.gas < 0 ? 'var(--red)' : 'inherit'}"><b>${eur(x.ing - x.gas)}</b></td><td class="n">${bv2 ? '+' + eur(bv2) : ''}</td><td class="n">${k ? `<button class="lnk" data-pygver="${esc(k)}">ver</button> · <a href="/desk/query-report/Profit and Loss Statement?company=${encodeURIComponent(CFG.empresa)}&project=${encodeURIComponent(JSON.stringify([k]))}&filter_based_on=Date%20Range&period_start_date=${a}-01-01&period_end_date=${a}-12-31&from_date=${a}-01-01&to_date=${a}-12-31&periodicity=Monthly" target="_blank" rel="noopener">ERPNext ↗</a>` : ''}</td></tr>`; }).join('')}</table>` : ''}`;
}
// Una factura de venta confirmada sin obra (hecha antes de que existiera el proyecto) se atribuye a la obra de su pedido.
const obraDeFactura = n => { const f = (D.facturas || []).find(x => x.name === n); return f && !f.project && f.pedido ? (D.proyectos.find(p => p.sales_order === f.pedido) || {}).name || null : null; };
async function cargarPyG(a, proy) {
  const cuentas = await lista('Account', ['name', 'root_type'], [['company', '=', CFG.empresa], ['root_type', 'in', ['Income', 'Expense']], ['is_group', '=', 0]], null, 2000);
  const tipo = Object.fromEntries(cuentas.map(c => [c.name, c.root_type]));
  const f = [['company', '=', CFG.empresa], ['is_cancelled', '=', 0], ['posting_date', 'between', [`${a}-01-01`, `${a}-12-31`]], ['account', 'in', cuentas.map(c => c.name)]];
  const gl = (await lista('GL Entry', ['account', 'debit', 'credit', 'posting_date', 'project', 'voucher_no'], f, 'posting_date asc', 20000)).map(e => ({ ...e, project: e.project || obraDeFactura(e.voucher_no) })).filter(e => !proy || e.project === proy);
  const porProy = {}; gl.forEach(e => { const t = tipo[e.account], k = e.project || ''; const x = porProy[k] = porProy[k] || { ing: 0, gas: 0 }; if (t === 'Income') x.ing += e.credit - e.debit; else x.gas += e.debit - e.credit; });
  const agg = {}; gl.forEach(e => { const t = tipo[e.account], m = +e.posting_date.slice(5, 7) - 1, v = t === 'Income' ? e.credit - e.debit : e.debit - e.credit; const c = agg[e.account] = agg[e.account] || { nombre: e.account.replace(/ - TV$/, ''), tipo: t, m: {}, total: 0 }; c.m[m] = (c.m[m] || 0) + v; c.total += v; });
  const xs = Object.values(agg).filter(c => Math.abs(c.total) > 0.005).sort((x, y) => x.nombre.localeCompare(y.nombre));
  return { ingresos: xs.filter(c => c.tipo === 'Income'), gastos: xs.filter(c => c.tipo === 'Expense'), porProy };
}

// ---------------------------------------------------------------- COMPROBACIONES: la app frente a la contabilidad de ERPNext
// Lee ERPNext por su cuenta (libro mayor, pedidos, facturas, cobros) y lo compara con lo que calcula la app. No crea ni cambia nada.
// El equipo entregado salió del almacén común a precio de otra obra (FIFO): el total cuadra, el reparto entre obras no.
function causaFifo(p) {
  if (!p.entrega) return ''; const rec = p.compras.flatMap(po => po.lineasRec || []).filter(l => ES_EQUIPO.test(l.item_code)).reduce((t, l) => t + (l.amount || 0), 0), sal = p.entrega.total_outgoing_value || 0;
  return rec && Math.abs(rec - sal) >= 1 ? ` — causa: el equipo salió del almacén común a ${eur(sal)} en vez de su compra de ${eur(rec)} (se cogió una unidad de otra obra). Desde esta versión cada obra recibe su equipo en su propio almacén` : '';
}
async function comprobar() {
  const E = CFG.empresa, r = [], T = 1;
  const [cuentas, gl, posAb, sis, pis, pes, refsSI, advSI, siSO, sosErp] = await Promise.all([
    lista('Account', ['name', 'root_type', 'account_type'], [['company', '=', E], ['is_group', '=', 0]], null, 3000),
    lista('GL Entry', ['account', 'debit', 'credit', 'project', 'voucher_type', 'voucher_no'], [['company', '=', E], ['is_cancelled', '=', 0]], 'posting_date asc', 200000),
    lista('Purchase Order', ['name', 'project', 'net_total', 'per_received', 'per_billed', 'status'], [['company', '=', E], ['docstatus', '=', 1], ['status', 'not in', ['Closed', 'Completed']]], null, 5000),
    lista('Sales Invoice', ['name', 'docstatus', 'net_total', 'outstanding_amount', 'project'], [['company', '=', E], ['docstatus', '<', 2]], null, 5000),
    lista('Purchase Invoice', ['name', 'docstatus', 'outstanding_amount'], [['company', '=', E], ['docstatus', '=', 1]], null, 5000),
    lista('Payment Entry', ['name', 'payment_type', 'unallocated_amount', 'paid_amount', 'docstatus', 'paid_from'], [['company', '=', E], ['docstatus', '=', 1]], null, 5000),
    lista('Payment Entry Reference', ['parent', 'reference_doctype', 'allocated_amount'], [['docstatus', '=', 1], ['reference_doctype', '=', 'Sales Invoice']], null, 20000, 'Payment Entry'),
    lista('Sales Invoice Advance', ['parent', 'reference_name', 'allocated_amount'], [['docstatus', '=', 1]], null, 20000, 'Sales Invoice'),
    lista('Sales Invoice Item', ['parent', 'sales_order'], [['docstatus', '<', 2], ['sales_order', 'is', 'set']], null, 20000, 'Sales Invoice'),
    lista('Sales Order', ['name', 'net_total'], [['company', '=', E], ['docstatus', '=', 1]], null, 5000)]);
  const tipo = Object.fromEntries(cuentas.map(c => [c.name, c])), saldo = f => gl.filter(e => f(e.account, tipo[e.account] || {})).reduce((t, e) => t + e.debit - e.credit, 0);
  const esAnt = n => /^(2130|438\d{6})\b|anticipo/i.test(n), esProv4009 = n => /^(2115|400900001)\b|\(4009\)|facturas pendientes de recibir/i.test(n), esSueldo = n => n === CFG.cuentaSueldos;
  const add = (id, titulo, app, erp, detalle, link, nivel) => r.push({ id, titulo, app, erp, ok: app == null ? !nivel : Math.abs((app || 0) - (erp || 0)) < T, nivel: nivel || 'error', detalle, link });
  // 1 · coste real de cada obra = gastos de la obra en el libro mayor
  const filas = D.proyectos.filter(p => p.sales_order).map(p => { const rr = rentabilidad(p), real = rr.filas.filter(f => f.p !== 'Mano de obra propia').reduce((t, f) => t + f.real, 0);
    const enAlmacen = p.entrega ? 0 : p.compras.flatMap(po => po.lineasRec || []).filter(l => /^OLQ-(ASC|PLAT|SILLA)/.test(l.item_code)).reduce((t, l) => t + (l.amount || 0), 0);
    const glP = gl.filter(e => e.project === p.name && (tipo[e.account] || {}).root_type === 'Expense' && !esSueldo(e.account)).reduce((t, e) => t + e.debit - e.credit, 0);
    return { p, app: real - enAlmacen, erp: glP, enAlmacen }; });
  const mal = filas.filter(x => Math.abs(x.app - x.erp) >= T);
  add('coste', 'Coste real de cada obra = gastos de la obra en el libro mayor', filas.reduce((t, x) => t + x.app, 0), filas.reduce((t, x) => t + x.erp, 0),
    mal.length ? 'No cuadran: ' + mal.map(x => `${x.p.name} app ${eur(x.app)} · mayor ${eur(x.erp)}${x.p.compras.filter(po => equipoSinRecibir(po) && (po.facturas || []).some(f => f.docstatus === 1)).map(po => ` — causa: el equipo de ${po.name} se facturó sin registrar su recepción (queda en la cuenta 2210); regístrala en Compras y entrégalo en obra`).join('')}${causaFifo(x.p)}`).join(' | ') : `${filas.length} obra(s) cuadradas${filas.some(x => x.enAlmacen) ? ' (el equipo recibido y aún no entregado está en existencias, no en gasto)' : ''}`, linkRep('General Ledger', `&from_date=2000-01-01&to_date=${hoy}&group_by=Group%20by%20Voucher`, 'mayor ↗'));
  // 1b · venta de cada obra = su pedido + facturas de la obra que no salen del pedido (sin contar dos veces lo facturado del pedido)
  const deSO = new Set(siSO.map(x => x.parent)), ventas = D.proyectos.filter(p => p.sales_order).map(p => { const erp = (sosErp.find(x => x.name === p.sales_order)?.net_total || 0) + sis.filter(f => f.project === p.name && !deSO.has(f.name)).reduce((t, f) => t + (f.net_total || 0), 0);
    return { p, app: rentabilidad(p).T.venta, erp }; }), malV = ventas.filter(x => Math.abs(x.app - x.erp) >= T);
  add('venta', 'Venta de cada obra = pedido + facturas adicionales fuera del pedido', ventas.reduce((t, x) => t + x.app, 0), ventas.reduce((t, x) => t + x.erp, 0), malV.length ? 'No cuadran: ' + malV.map(x => `${x.p.name} app ${eur(x.app)} · ERPNext ${eur(x.erp)}`).join(' | ') : `${ventas.length} obra(s) cuadradas`, '');
  // 2 · comprometido = pedidos confirmados aún abiertos
  const compApp = D.proyectos.reduce((t, p) => t + rentabilidad(p).T.comprometido, 0), compErp = posAb.filter(po => po.project).reduce((t, po) => t + (po.net_total || 0) * (1 - Math.max(po.per_received || 0, po.per_billed || 0) / 100), 0);
  add('comprometido', 'Comprometido = pedidos de compra confirmados pendientes de recibir o facturar', compApp, compErp, `${posAb.length} pedido(s) abiertos en ERPNext`, `<a href="/desk/purchase-order?company=${encodeURIComponent(E)}&docstatus=1" target="_blank" rel="noopener">pedidos ↗</a>`);
  // 3 · ingresos = facturas confirmadas (los borradores no cuentan)
  const ingApp = (D.facturas || []).filter(f => f.docstatus === 1).reduce((t, f) => t + (f.net_total || 0), 0), ingErp = -saldo((n, t) => t.root_type === 'Income');
  add('ingresos', 'Ingresos de la app = ingresos del libro mayor (solo facturas confirmadas)', ingApp, ingErp, '', linkRep('Profit and Loss Statement', `&filter_based_on=Date%20Range&period_start_date=2000-01-01&period_end_date=${hoy}&periodicity=Yearly`, 'PyG ↗'));
  // 4 · los borradores no tienen ni un apunte
  const borr = sis.filter(f => f.docstatus === 0), conApunte = borr.filter(f => gl.some(e => e.voucher_no === f.name));
  add('borradores', 'Facturas en borrador sin efecto contable', null, null, conApunte.length ? `Con apuntes: ${conApunte.map(f => f.name).join(', ')}` : `${borr.length} borrador(es) por ${eur(borr.reduce((t, f) => t + f.net_total, 0))} sin IVA, ninguno en el mayor`, '', conApunte.length ? 'error' : '');
  r[r.length - 1].ok = !conApunte.length;
  // 5 · cartera de clientes
  // Los cobros sin asignar a ninguna factura que entran por la cuenta de clientes (no por anticipos) también rebajan su saldo.
  const sinAsig = pes.filter(p => p.payment_type === 'Receive' && (p.unallocated_amount || 0) > 0.005 && !esAnt(p.paid_from || ''));
  add('cartera', 'Pendiente de cobro de las facturas − cobros sin asignar = saldo de clientes en el mayor', sis.filter(f => f.docstatus === 1).reduce((t, f) => t + (f.outstanding_amount || 0), 0) - sinAsig.reduce((t, p) => t + p.unallocated_amount, 0), saldo((n, t) => t.account_type === 'Receivable' && !esAnt(n)), sinAsig.length ? `Cobros sin asignar a factura: ${sinAsig.map(p => `${p.name} ${eur(p.unallocated_amount)}`).join(', ')} — asígnalos a su factura` : '', linkRep('Accounts Receivable', `&report_date=${hoy}`, 'antigüedad ↗'));
  // 6 · anticipos
  // Anticipo vivo = cobros a cuenta de anticipos − lo ya aplicado a facturas (como cobro de la factura o como anticipo dentro de la factura)
  const antPE = pes.filter(x => x.payment_type === 'Receive' && esAnt(x.paid_from || '')), ids = new Set(antPE.map(x => x.name));
  // Según la versión, ERPNext lo anota en el cobro, en la factura o en ambos: por cobro se toma el mayor de los dos para no contarlo dos veces.
  const aplicado = [...ids].reduce((t, n) => t + Math.max(refsSI.filter(x => x.parent === n).reduce((a, x) => a + (x.allocated_amount || 0), 0), advSI.filter(x => x.reference_name === n).reduce((a, x) => a + (x.allocated_amount || 0), 0)), 0);
  add('anticipos', 'Anticipos cobrados aún sin facturar = saldo de la cuenta de anticipos (2130)', antPE.reduce((t, x) => t + (x.paid_amount || 0), 0) - aplicado, -saldo(n => esAnt(n)), 'Lo cobrado por adelantado está en el balance, no en la PyG', '');
  // 7 · proveedores
  add('proveedores', 'Pendiente de pago a proveedores = saldo de proveedores en el mayor', pis.reduce((t, f) => t + (f.outstanding_amount || 0), 0), -saldo((n, t) => t.account_type === 'Payable' && !esProv4009(n)), '', linkRep('Accounts Payable', `&report_date=${hoy}`, 'proveedores ↗'));
  // 8 · caja: lo que calcula la app = saldo de bancos y caja del mayor
  const cajaErp = saldo((n, t) => ['Bank', 'Cash'].includes(t.account_type));
  add('caja', 'Caja de la app = saldo de bancos y caja en el mayor', st.cuadro?.saldoCaja ?? cajaErp, cajaErp, st.cuadro?.saldoCaja == null ? 'abre Rentabilidad una vez para comparar con su cálculo' : '', '');
  // 9 · procesos
  const sinProd = D.pedidos.filter(so => { const ps = plazosCobro(so); return ps[0]?.pe?.docstatus === 1 && !D.proyectos.some(p => p.sales_order === so.name); });
  add('produccion', 'Todo anticipo validado tiene su producción lanzada', null, null, sinProd.length ? `Sin lanzar: ${sinProd.map(x => x.name).join(', ')} (se lanzan solas al abrir la app con perfil de administración)` : 'Correcto', '', sinProd.length ? 'error' : ''); r[r.length - 1].ok = !sinProd.length;
  const sinFac = D.pedidos.flatMap(so => plazosCobro(so).filter(p => p.pe?.docstatus === 1 && !(p.factura && p.factura.docstatus === 1)).map(p => so.name + ' · ' + nombreHito(p)));
  r.push({ id: 'factcobro', titulo: 'Todo cobro validado tiene su factura confirmada (IVA de los anticipos)', ok: !sinFac.length, nivel: 'aviso', detalle: sinFac.length ? `Factura en borrador o sin crear: ${sinFac.join(' | ')}. Confírmalas en Facturación.` : 'Correcto' });
  const facSinObra = (D.facturas || []).filter(f => f.docstatus === 1 && !f.project && f.pedido);
  { const hu = facturasHuerfanas(); r.push({ id: 'huerfanas', titulo: 'Ninguna factura en borrador se ha quedado sin su cobro', ok: !hu.length, nivel: 'aviso', detalle: hu.length ? `${hu.map(f => f.name).join(', ')}: su cobro se anuló. No las confirmes; bórralas desde Hoy.` : 'Correcto' }); }
  r.push({ id: 'facsinobra', titulo: 'Facturas de venta confirmadas con su obra', ok: !facSinObra.length, nivel: 'aviso', detalle: facSinObra.length ? `${facSinObra.map(f => f.name).join(', ')} se confirmaron sin obra: la app las atribuye a la obra de su pedido, pero la PyG por obra de ERPNext no las incluye. Para corregirlo en ERPNext: factura rectificativa y nueva factura (consúltalo con la asesoría). Las facturas nuevas ya salen con su obra.` : 'Correcto' });
  const sinObra = (D.comprasSinObra || []).filter(po => !po.destino_compra && po.docstatus < 2 && po.status !== 'Closed').length + (D.facturasProv || []).filter(f => f.docstatus < 2 && !f.pedidoCompra && !f.proyecto).length;
  r.push({ id: 'sinobra', titulo: 'No hay compras sin obra', ok: !sinObra, nivel: 'aviso', detalle: sinObra ? `${sinObra} compra(s) sin obra: no cuentan en ningún margen. Asígnalas en Facturación → Compras.` : 'Correcto' });
  const perd = D.proyectos.filter(p => p.sales_order && p.status === 'Open').map(p => { const rr = rentabilidad(p); return { p, m: rr.T.venta - rr.T.cierre, ok: estadoObra({ status: 'Open', sinPres: false, pctProy: rr.T.venta ? (rr.T.venta - rr.T.cierre) / rr.T.venta * 100 : 0, hPct: 0, retraso: 0 }).critica }; }).filter(x => x.m < 0);
  r.push({ id: 'perdidas', titulo: 'Las obras en pérdidas salen en rojo como críticas', ok: perd.every(x => x.ok), nivel: 'error', detalle: perd.length ? perd.map(x => `${x.p.name} ${eur(x.m)}`).join(' | ') : 'Ninguna obra en pérdidas ahora' });
  // 14 · los enlaces a informes de ERPNext abren sin error (los mismos que usa el cuadro de mando)
  const caja = cuentas.filter(c => ['Bank', 'Cash'].includes(c.account_type)).map(c => c.name), prjs = D.proyectos.filter(p => p.sales_order).map(p => p.name).slice(0, 20);
  const enl = [pygProyectos(prjs.length ? prjs : ['-'], `${HOY.getFullYear()}-01-01`, hoy), linkRep('Profit and Loss Statement', `&filter_based_on=Date%20Range&period_start_date=${HOY.getFullYear()}-01-01&period_end_date=${hoy}&periodicity=Monthly`),
    linkRep('General Ledger', `&from_date=2000-01-01&to_date=${hoy}&account=${encodeURIComponent(JSON.stringify(caja))}&group_by=Group%20by%20Voucher%20(Consolidated)`), linkRep('Accounts Receivable', `&report_date=${hoy}`), linkRep('Accounts Payable', `&report_date=${hoy}`),
    ...prjs.slice(0, 5).map(n => linkRep('General Ledger', `&project=${encodeURIComponent(JSON.stringify([n]))}&from_date=${HOY.getFullYear()}-01-01&to_date=${hoy}`))];
  const fallos = [];
  await Promise.all(enl.map(async a => { const href = (a.match(/href="([^"]+)"/) || [])[1]; if (!href) return; const u = new URL(href, location.origin), rep = decodeURIComponent(u.pathname.split('/query-report/')[1] || ''), f = {};
    u.searchParams.forEach((v, k) => { try { f[k] = /^\[/.test(v) ? JSON.parse(v) : v; } catch { f[k] = v; } }); if (f.period_start_date) { f.from_fiscal_year = f.period_start_date.slice(0, 4); f.to_fiscal_year = (f.period_end_date || f.period_start_date).slice(0, 4); }
    await call('frappe.desk.query_report.run', { report_name: rep, filters: f }).catch(e => fallos.push(`${rep}: ${e.message}`)); }));
  r.push({ id: 'enlaces', titulo: 'Los enlaces a informes de ERPNext abren sin error', ok: !fallos.length, nivel: 'error', detalle: fallos.length ? fallos.join(' | ') : `${enl.length} informes probados (PyG por obra y de compañía, mayor de bancos y de obras, antigüedad de clientes y proveedores)` });
  // 15b · toda compra facturada lleva su recepción (si no, su coste puede quedar contado a medias)
  const sinRecep = D.proyectos.flatMap(p => (p.compras || []).filter(po => (po.facturas || []).some(f => f.docstatus === 1) && !(po.recepciones || []).length).map(po => `${po.name} (${p.name})`));
  r.push({ id: 'recepcion', titulo: 'Toda compra facturada tiene su recepción registrada', ok: !sinRecep.length, nivel: 'aviso', detalle: sinRecep.length ? sinRecep.slice(0, 8).join(' | ') + '. Registra «Recibido / trabajo hecho» en Compras.' : 'Correcto' });
  // 15 · periodos cerrados: nada se ha contabilizado con fecha de un periodo ya cerrado después de cerrarlo
  const [ajc, pcvs, emp] = await Promise.all([leer('Accounts Settings', 'Accounts Settings').catch(() => ({})), lista('Period Closing Voucher', ['name', 'period_end_date', 'creation'], [['company', '=', E], ['docstatus', '=', 1]], 'period_end_date desc', 1).catch(() => []), call('frappe.client.get_value', { doctype: 'Company', filters: { name: E }, fieldname: ['accounts_frozen_till_date', 'modified'] }).catch(() => null)]);
  if (emp?.accounts_frozen_till_date) { ajc.acc_frozen_upto = emp.accounts_frozen_till_date; ajc.modified = ajc.modified || emp.modified; }
  const congelado = f10(ajc.acc_frozen_upto), pcv = pcvs[0], cierre = [congelado, f10(pcv?.period_end_date)].filter(Boolean).sort().pop();
  if (!cierre) r.push({ id: 'cierre', titulo: 'Los periodos revisados están cerrados en ERPNext', ok: false, nivel: 'aviso', detalle: 'No hay ningún cierre ni fecha de «Cuentas congeladas hasta» en ERPNext: una factura, un cobro o una fecha de un mes ya revisado se pueden cambiar sin que nada lo impida. Ciérralo con «Cierre de mes», más abajo en esta pantalla (lo hace dirección).' });
  else { const desde = pcv?.creation || ajc.modified || '2000-01-01', tarde = await lista('GL Entry', ['voucher_type', 'voucher_no', 'posting_date', 'creation', 'owner'], [['company', '=', E], ['is_cancelled', '=', 0], ['posting_date', '<=', cierre], ['creation', '>', desde]], 'creation desc', 50).catch(() => []);
    r.push({ id: 'cierre', titulo: `Nada contabilizado en periodos cerrados (hasta ${fmt(cierre)}) después de cerrarlos`, ok: !tarde.length, nivel: 'error', detalle: tarde.length ? [...new Set(tarde.map(e => `${e.voucher_no} (${fmt(e.posting_date)}, ${(e.owner || '').split('@')[0]})`))].slice(0, 6).join(' | ') : 'Correcto' }); }
  // 16 · el % de los hitos solo lo cambian dirección o el jefe de proyectos: se revisa el historial de cambios de los pedidos en el ERP.
  const vers = await lista('Version', ['docname', 'owner', 'creation', 'data'], [['ref_doctype', '=', 'Sales Order'], ['data', 'like', '%invoice_portion%']], 'creation desc', 500).catch(() => null);
  if (vers) { const autores = [...new Set(vers.map(v => v.owner))], roles = autores.length ? await lista('Has Role', ['parent', 'role'], [['parenttype', '=', 'User'], ['parent', 'in', autores]], null, 2000, 'User').catch(() => []) : [];
    const autorizado = u => u === 'Administrator' || perfilesDe(roles.filter(x => x.parent === u).map(x => x.role)).some(pf => ['direccion', 'proyectos'].includes(pf));
    const malos = vers.filter(v => !autorizado(v.owner) && /"invoice_portion"/.test(v.data || ''));
    r.push({ id: 'pct', titulo: 'El % de los hitos solo lo han cambiado dirección o el jefe de proyectos', ok: !malos.length, nivel: 'error', detalle: malos.length ? malos.slice(0, 6).map(v => `${v.docname} por ${(v.owner || '').split('@')[0]} el ${fmt(v.creation)}`).join(' | ') : `${vers.length} cambio(s) de % en el historial, todos autorizados` }); }
  return { r, hora: new Date() };
}
// Pendientes de configuración y usuarios: se calculan leyendo el ERP y desaparecen solos cuando se resuelven.
async function cargarPendientesCfg() {
  const r = [], add = (grupo, txt, como, ok) => r.push({ grupo, txt, como, ok }), s = p => p.catch(() => null), Y = HOY.getFullYear();
  const sv = f => s(call('frappe.client.get_single_value', { doctype: 'System Settings', field: f }));
  const [ba, hlName, monts, users, roles, perms, ps, aj, cli, gh, ...sys] = await Promise.all([
    s(call('frappe.client.get_value', { doctype: 'Bank Account', filters: { name: CFG.cuentaBanco }, fieldname: ['iban', 'bank_account_no'] })),
    s(call('frappe.client.get_value', { doctype: 'Company', filters: { name: CFG.empresa }, fieldname: 'default_holiday_list' })),
    s(lista('TV Montador', ['name', 'nombre', 'tipo', 'activo', 'email', 'usuario', 'token'], [['activo', '=', 1]], 'nombre asc', 100)),
    s(lista('User', ['name', 'full_name', 'last_login'], [['enabled', '=', 1], ['user_type', '=', 'System User'], ['name', 'not in', ['Administrator', 'Guest']]], 'name asc', 200)),
    s(lista('Has Role', ['parent', 'role'], [['parenttype', '=', 'User']], null, 3000, 'User')),
    s(Promise.all([lista('Custom DocPerm', ['parent', 'role', 'write'], [['parent', 'in', ['TV Ajustes', 'TV Montador']], ['write', '=', 1]], null, 100).catch(() => []), lista('DocPerm', ['parent', 'role', 'write'], [['parent', 'in', ['TV Ajustes', 'TV Montador']], ['write', '=', 1]], null, 100, 'DocType').catch(() => [])]).then(([a, b]) => { const c = new Set(a.map(x => x.parent)); return [...a, ...b.filter(x => !c.has(x.parent))]; })),
    s(lista('Property Setter', ['field_name', 'value'], [['doc_type', '=', 'Payment Schedule'], ['property', '=', 'permlevel']], null, 50)),
    s(leer('TV Ajustes', 'TV Ajustes')),
    s(Promise.all(['%(Prueba)%', '%Test%'].map(q => lista('Customer', ['name'], [['customer_name', 'like', q]], null, 100))).then(([a, b]) => [...new Set([...a, ...b].map(x => x.name))])),
    s(fetch('https://api.github.com/repos/Demojssharo/tecnivalles-apps').then(x => x.ok ? x.json() : { private: true })),
    sv('enable_two_factor_auth'), sv('session_expiry'), sv('allow_consecutive_login_attempts'), sv('minimum_password_score')]);
  // Configuración
  if (ba && !ba.iban) add('Configuración', 'Falta el IBAN de la cuenta bancaria de la empresa: sale en las facturas y en los cobros.', 'Cópialo del certificado del banco en la cuenta bancaria del ERP.');
  if (aj && !aj.tarifa_real) add('Configuración', 'La tarifa de precios real no está cargada: el configurador usa precios de prueba.', 'Pasa la tarifa; cuando esté cargada, márcala como hecha.', 'tarifa_real');
  const hl = hlName?.default_holiday_list && await s(leer('Holiday List', hlName.default_holiday_list));
  if (!hl) add('Configuración', 'La empresa no tiene calendario de festivos.', 'Asigna un calendario de festivos a la empresa.');
  else [Y, ...(HOY.getMonth() >= 9 ? [Y + 1] : [])].forEach(y => { const n = (hl.holidays || []).filter(h => !h.weekly_off && h.holiday_date.startsWith(y) && /local/i.test(h.description || '')).length; if (n < 2) add('Configuración', `Faltan los festivos locales de ${y} en el calendario (${n} de 2).`, 'Se cargan cuando la Generalitat publica la orden (normalmente en diciembre).'); });
  const sx = { fa: +sys[0], ses: parseInt(sys[1] || '0', 10), int: +sys[2], pw: +sys[3] };
  const segs = [!sx.fa && 'verificación en dos pasos desactivada', sx.ses > 24 && `sesión de ${sx.ses} h`, sx.int > 5 && `${sx.int} intentos de acceso`, sx.pw < 3 && `contraseña nivel ${sx.pw}`].filter(Boolean);
  if (sys[0] != null && segs.length) add('Configuración', `Seguridad del ERP sin ajustar: ${segs.join(', ')}.`, 'Ajustes del sistema: 2FA para dirección y administración, sesión 24 h, 5 intentos, contraseña nivel 3.');
  const malP = (perms || []).filter(p => !['System Manager', 'Accounts Manager', 'Administrator', 'Accounts User'].includes(p.role) && !(p.parent === 'TV Montador' && p.role === 'Projects Manager'));
  if (malP.length) add('Configuración', `Permisos: ${[...new Set(malP.map(p => p.parent))].join(' y ')} los puede modificar ${[...new Set(malP.map(p => p.role))].join(', ')}.`, 'Dejar la escritura solo a dirección y administración.');
  // El % de los hitos no se puede restringir en el servidor sin romper ofertas, facturas y compras (tabla compartida): lo vigila Comprobaciones con el historial de cambios.
  const [gd, bs, ss, pls] = await Promise.all([s(call('frappe.client.get_value', { doctype: 'Global Defaults', filters: { name: 'Global Defaults' }, fieldname: ['default_currency', 'default_company'] })), s(call('frappe.client.get_value', { doctype: 'Buying Settings', filters: { name: 'Buying Settings' }, fieldname: 'buying_price_list' })), s(call('frappe.client.get_value', { doctype: 'Selling Settings', filters: { name: 'Selling Settings' }, fieldname: 'selling_price_list' })), s(lista('Price List', ['name', 'currency'], [], null, 50))]);
  const monPl = n => (pls || []).find(x => x.name === n)?.currency, malMon = [gd?.default_currency && gd.default_currency !== 'EUR' && `moneda por defecto ${gd.default_currency}`, gd?.default_company && gd.default_company !== CFG.empresa && `empresa por defecto «${gd.default_company}»`, bs?.buying_price_list && monPl(bs.buying_price_list) !== 'EUR' && `tarifa de compra por defecto en ${monPl(bs.buying_price_list)}`, ss?.selling_price_list && monPl(ss.selling_price_list) !== 'EUR' && `tarifa de venta por defecto en ${monPl(ss.selling_price_list)}`].filter(Boolean);
  if (malMon.length) add('Configuración', `El ERP crea documentos en otra moneda si se usan sin la app: ${malMon.join(', ')}.`, 'Poner el euro, TECNI-VALLÈS y las tarifas en euros como valores por defecto del ERP.');
  if (gh && gh.private === false) add('Configuración', 'El código de la app está en un repositorio público de GitHub.', 'Avisar antes de hacerlo privado: hay que cambiar la forma de publicar.');
  if ((cli || []).length) add('Configuración', `Hay ${cli.length} cliente(s) de prueba con sus pedidos, facturas y obras.`, 'Borrarlos justo antes de arrancar, con el visto bueno de dirección.');
  // Usuarios y montadores
  const ms = monts || [], prueba = ms.filter(m => /^(Equipo \d+|Externo [A-Z])$/.test(m.nombre || m.name));
  if (prueba.length) add('Usuarios', `Montadores de prueba activos: ${prueba.map(m => m.nombre || m.name).join(', ')}.`, 'Dar de alta los montadores reales y desactivar estos.');
  const sinMail = ms.filter(m => !m.email && !prueba.includes(m)); if (sinMail.length) add('Usuarios', `Montadores sin email: ${sinMail.map(m => m.nombre).join(', ')}.`, 'Sin email no reciben su enlace de parte.');
  const sinEnl = ms.filter(m => m.tipo === 'Propio' && !m.token && !prueba.includes(m)); if (sinEnl.length) add('Usuarios', `Montadores propios sin enlace de parte: ${sinEnl.map(m => m.nombre).join(', ')}.`, 'Generar el enlace en Equipo.');
  const rolesDe = u => (roles || []).filter(x => x.parent === u).map(x => x.role);
  if (roles) { const sinP = (users || []).filter(u => !perfilesDe(rolesDe(u.name)).length); if (sinP.length) add('Usuarios', `Usuarios sin perfil en la app: ${sinP.map(u => u.full_name || u.name).join(', ')}.`, 'Asignarles un perfil en Usuarios o desactivarlos.'); }
  const nunca = (users || []).filter(u => !u.last_login); if (nunca.length) add('Usuarios', `Usuarios que no han entrado nunca: ${nunca.map(u => u.full_name || u.name).join(', ')}.`, 'Comprobar que recibieron el acceso.');
  return { r, hora: new Date() };
}
function pidePendientesCfg() { if (!puede('ajustes') || st.pendCfg) return; st.pendCfg = { cargando: true }; cargarPendientesCfg().then(x => { st.pendCfg = x; if (['hoy', 'comprobaciones'].includes(st.vista)) pintar(); }).catch(e => { st.pendCfg = { error: e.message, r: [] }; }); }
// ---------------------------------------------------------------- CUADRE INDEPENDIENTE Y CIERRE DE MES
// Cuadre independiente: lee el libro mayor y los documentos del ERP sin pasar por los cálculos de la app.
async function cuadreIndependiente() {
  const E = CFG.empresa, S = (xs, f) => xs.reduce((t, x) => t + f(x), 0), r = [], add = (t, ok, d) => r.push({ t, ok, d }), cerca = (a, b) => Math.abs(a - b) < 0.01;
  const [acc, gl, sle, bins, si, pi, pe, refs, partes] = await Promise.all([
    lista('Account', ['name', 'root_type', 'account_type'], [['company', '=', E]], null, 3000),
    lista('GL Entry', ['account', 'debit', 'credit', 'voucher_type', 'voucher_no'], [['company', '=', E], ['is_cancelled', '=', 0]], null, 200000),
    lista('Stock Ledger Entry', ['item_code', 'warehouse', 'qty_after_transaction', 'stock_value_difference', 'posting_date', 'posting_time', 'creation'], [['company', '=', E], ['is_cancelled', '=', 0]], null, 100000),
    lista('Bin', ['item_code', 'warehouse', 'actual_qty', 'stock_value'], [], null, 5000),
    lista('Sales Invoice', ['name', 'outstanding_amount', 'docstatus', 'tv_hito', 'currency'], [['company', '=', E], ['docstatus', '<', 2]], null, 20000),
    lista('Purchase Invoice', ['name', 'outstanding_amount', 'docstatus', 'supplier', 'bill_no', 'currency'], [['company', '=', E], ['docstatus', '<', 2]], null, 20000),
    lista('Payment Entry', ['name', 'payment_type', 'paid_amount', 'docstatus', 'reference_no', 'unallocated_amount'], [['company', '=', E], ['docstatus', '<', 2]], null, 20000),
    lista('Payment Entry Reference', ['parent', 'reference_doctype', 'allocated_amount'], [], null, 50000, 'Payment Entry'),
    lista('TV Parte', ['name', 'proyecto', 'montador', 'fecha', 'horas'], [], null, 20000)]);
  const A = Object.fromEntries(acc.map(a => [a.name, a])), raiz = t => S(gl.filter(g => A[g.account]?.root_type === t), g => g.debit - g.credit), deTipo = (...ts) => acc.filter(a => ts.includes(a.account_type)).map(a => a.name), saldo = cs => S(gl.filter(g => cs.includes(g.account)), g => g.debit - g.credit);
  const debe = S(gl, g => g.debit), haber = S(gl, g => g.credit); add('Partida doble: debe = haber', cerca(debe, haber), `${eur(debe)} · ${eur(haber)}`);
  const act = raiz('Asset'), pas = -raiz('Liability'), pn = -raiz('Equity'), res = -(raiz('Income') + raiz('Expense'));
  add('Balance: activo = pasivo + patrimonio + resultado', cerca(act, pas + pn + res), `${eur(act)} = ${eur(pas)} + ${eur(pn)} + ${eur(res)}`);
  const iva = gl.filter(g => ['Income', 'Expense'].includes(A[g.account]?.root_type) && /iva|vat|impuesto|472|477/i.test(g.account)).length; add('El IVA no está en ingresos ni gastos', !iva, iva ? `${iva} apunte(s) de IVA en la cuenta de resultados` : 'Correcto');
  const bancos = deTipo('Bank', 'Cash'), okPE = pe.filter(p => p.docstatus === 1), cob = S(okPE.filter(p => p.payment_type === 'Receive'), p => p.paid_amount), pag = S(okPE.filter(p => p.payment_type === 'Pay'), p => p.paid_amount), otros = S(gl.filter(g => bancos.includes(g.account) && g.voucher_type !== 'Payment Entry'), g => g.debit - g.credit), sb = saldo(bancos);
  add('Caja: saldo de bancos = cobros − pagos (+ apertura y asientos)', cerca(sb, cob - pag + otros), `bancos ${eur(sb)} · cobros ${eur(cob)} − pagos ${eur(pag)}${otros ? ' + otros ' + eur(otros) : ''}`);
  const recOk = new Set(okPE.filter(p => p.payment_type === 'Receive').map(p => p.name)), aPedido = S(refs.filter(x => recOk.has(x.parent) && x.reference_doctype === 'Sales Order'), x => x.allocated_amount), sinAplicar = S(okPE.filter(p => p.payment_type === 'Receive'), p => p.unallocated_amount || 0);
  const cli = saldo(deTipo('Receivable')), pendSI = S(si.filter(x => x.docstatus === 1), x => x.outstanding_amount);
  add('Clientes: saldo = facturas pendientes − cobros a cuenta', cerca(cli, pendSI - aPedido - sinAplicar), `mayor ${eur(cli)} · facturas ${eur(pendSI)} − a cuenta ${eur(aPedido + sinAplicar)}`);
  const prov = -saldo(deTipo('Payable')), pendPI = S(pi.filter(x => x.docstatus === 1), x => x.outstanding_amount), antP = S(okPE.filter(p => p.payment_type === 'Pay'), p => p.unallocated_amount || 0);
  add('Proveedores: saldo = facturas pendientes (con abonos) − anticipos', cerca(prov, pendPI - antP), `mayor ${eur(prov)} · facturas ${eur(pendPI)}${antP ? ' − anticipos ' + eur(antP) : ''}`);
  const hh = t => String(t || '').split(':').map(x => x.replace(/^(\d)(?!\d)/, '0$1')).join(':'), clave = x => x.posting_date + ' ' + hh(x.posting_time) + ' ' + x.creation; const ult = {}; [...sle].sort((a, b) => clave(a).localeCompare(clave(b))).forEach(x => { ult[x.item_code + '|' + x.warehouse] = x; });
  const malQ = bins.filter(b => Math.abs((ult[b.item_code + '|' + b.warehouse]?.qty_after_transaction || 0) - b.actual_qty) > 1e-6).map(b => b.item_code);
  const vL = S(sle, x => x.stock_value_difference), vB = S(bins, b => b.stock_value), vM = saldo(deTipo('Stock'));
  add('Stock: cantidades y valor = movimientos = libro mayor', !malQ.length && cerca(vL, vB) && cerca(vL, vM), malQ.length ? 'Cantidades distintas: ' + malQ.join(', ') : `movimientos ${eur(vL)} · existencias ${eur(vB)} · mayor ${eur(vM)}`);
  const dup = (xs, k) => { const m = {}; xs.forEach(x => { const v = k(x); if (v) (m[v] = m[v] || []).push(x.name); }); return Object.values(m).filter(v => v.length > 1); };
  const d = [...dup(si, x => x.tv_hito), ...dup(pi, x => x.bill_no && x.supplier + '|' + x.bill_no), ...dup(pe, x => x.reference_no && x.payment_type + '|' + x.reference_no + '|' + x.paid_amount), ...dup(partes, x => [x.montador, x.fecha, x.proyecto, x.horas].join('|'))];
  add('Sin duplicados (facturas por hito, facturas de proveedor, pagos, partes)', !d.length, d.length ? d.map(x => x.join(' = ')).slice(0, 5).join(' | ') : 'Correcto');
  const moneda = [...si, ...pi].filter(x => x.docstatus === 1 && x.currency && x.currency !== 'EUR').map(x => x.name); add('Todas las facturas en euros', !moneda.length, moneda.length ? moneda.slice(0, 6).join(', ') : 'Correcto');
  const sinObra = partes.filter(x => !x.proyecto).length; add('Todos los partes tienen obra', !sinObra, sinObra ? `${sinObra} parte(s) sin obra` : `${partes.length} parte(s)`);
  return { r, hora: new Date() };
}
function htmlCuadre(c) { return `<p>${c.r.every(x => x.ok) ? 'Todo cuadra.' : `<b>${c.r.filter(x => !x.ok).length} descuadre(s).</b>`} Cuadre independiente del libro mayor de ${esc(CFG.empresa)} · ${c.hora.toLocaleString('es-ES')}</p><table border="1" cellpadding="6" style="border-collapse:collapse;font-family:sans-serif;font-size:13px">${c.r.map(x => `<tr><td>${x.ok ? '✅' : '❌'}</td><td>${esc(x.t)}</td><td>${esc(x.d)}</td></tr>`).join('')}</table><p>Detalle y comprobaciones de la app: ${location.origin}/operativa#comprobaciones</p>`; }
async function enviarCuadre(c) {
  const aj = await leer('TV Ajustes', 'TV Ajustes').catch(() => ({})), para = [aj.email_direccion].filter(Boolean);
  if (!para.length) throw new Error('Falta el email de dirección en Ajustes');
  await call('frappe.core.doctype.communication.email.make', { sender: remitente(), recipients: para.join(', '), subject: `TECNI-VALLÈS · Cuadre semanal: ${c.r.every(x => x.ok) ? 'todo cuadra' : c.r.filter(x => !x.ok).length + ' descuadre(s)'}`, content: htmlCuadre(c), send_email: 1, doctype: 'TV Ajustes', name: 'TV Ajustes' });
  await call('frappe.client.set_value', { doctype: 'TV Ajustes', name: 'TV Ajustes', fieldname: 'ultimo_cuadre', value: `${hoy} ${new Date().toTimeString().slice(0, 8)}` });
  return para;
}
// Una vez por semana, la primera persona de dirección o administración que abre la app lanza el cuadre y lo envía por email.
async function cuadreSemanal() {
  if (!(puede('ajustes') || puede('finanzas'))) return;
  const aj = await leer('TV Ajustes', 'TV Ajustes').catch(() => null); if (!aj) return;
  if (aj.ultimo_cuadre && (Date.now() - Date.parse(String(aj.ultimo_cuadre).replace(' ', 'T'))) < 7 * 864e5) return;
  const c = await cuadreIndependiente(); st.cuadre = c; await enviarCuadre(c);
}
function bloqueCuadre() {
  if (!(puede('ajustes') || puede('finanzas'))) return ''; const c = st.cuadre;
  return `<h2 style="margin-top:22px">Cuadre independiente del libro mayor ${c?.r ? `<span class="tag ${c.r.every(x => x.ok) ? 'ok' : 'red'}">${c.r.every(x => x.ok) ? 'Todo cuadra' : c.r.filter(x => !x.ok).length + ' descuadre(s)'}</span>` : ''}</h2>
   <p class="lead" style="margin:0">Lee el libro mayor y los documentos del ERP sin usar los cálculos de la app. Se envía solo por email a dirección una vez por semana; puedes pasarlo cuando quieras.</p>
   <div class="bar"><button data-cuadre="ver">${c?.cargando ? 'Cuadrando…' : 'Pasar el cuadre'}</button><button data-cuadre="email">Pasar y enviar por email</button>${c?.hora ? `<small style="color:var(--mut)">último: ${c.hora.toLocaleString('es-ES')}</small>` : ''}</div>
   ${c?.r ? `<table><tr><th></th><th>Cuadre</th><th>Detalle</th></tr>${c.r.map(x => `<tr><td>${x.ok ? '<span class="tag ok">OK</span>' : '<span class="tag red">Descuadre</span>'}</td><td>${esc(x.t)}</td><td><small>${esc(x.d)}</small></td></tr>`).join('')}</table>` : ''}`;
}
// Cierre de mes: solo si Comprobaciones no tiene descuadres, el banco del mes está casado entero y no quedan borradores con fecha de ese mes. Entonces se bloquea el mes en el ERP.
const finDeMes = m => { const [y, mm] = m.split('-').map(Number); return iso(new Date(y, mm, 0, 12)); };
const nombreMes = m => new Date(m + '-15T12:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
async function revisarCierreMes(mes) {
  const E = CFG.empresa, ini = mes + '-01', fin = finDeMes(mes), r = [], add = (t, ok, d) => r.push({ t, ok, d }), entre = [ini, fin];
  add('El mes ha terminado', fin < hoy, fin < hoy ? `terminó el ${fmt(fin)}` : `termina el ${fmt(fin)}: se puede revisar, pero no cerrar todavía`);
  const c = await comprobar(); st.comprob = c; const errs = c.r.filter(x => !x.ok && x.nivel === 'error');
  add('Comprobaciones sin descuadres', !errs.length, errs.length ? errs.map(x => x.titulo).join(' | ') : `${c.r.length} comprobaciones`);
  const [bts, pes, bSI, bPI, bPE] = await Promise.all([
    lista('Bank Transaction', ['name', 'date', 'unallocated_amount', 'deposit', 'withdrawal', 'description'], [['bank_account', '=', CFG.cuentaBanco], ['docstatus', '=', 1], ['date', 'between', entre]], null, 5000),
    lista('Payment Entry', ['name', 'posting_date', 'paid_amount', 'movimiento_banco', 'payment_type', 'party'], [['company', '=', E], ['docstatus', '=', 1], ['posting_date', 'between', entre]], null, 5000),
    lista('Sales Invoice', ['name'], [['company', '=', E], ['docstatus', '=', 0], ['posting_date', 'between', entre]], null, 500),
    lista('Purchase Invoice', ['name'], [['company', '=', E], ['docstatus', '=', 0], ['posting_date', 'between', entre]], null, 500),
    lista('Payment Entry', ['name'], [['company', '=', E], ['docstatus', '=', 0], ['posting_date', 'between', entre]], null, 500)]);
  add('Extracto del banco del mes importado', !pes.length || bts.length > 0, bts.length ? `${bts.length} movimiento(s) del banco` : pes.length ? `Hay ${pes.length} cobro(s) y pago(s) pero ningún movimiento del banco: importa el extracto en Finanzas › Banco` : 'Sin movimientos este mes');
  const libres = bts.filter(b => (b.unallocated_amount || 0) > 0.005); add('Todos los movimientos del banco casados', !libres.length, libres.length ? libres.slice(0, 5).map(b => `${fmt(b.date)} ${eur(b.deposit || -b.withdrawal)} ${(b.description || '').slice(0, 30)}`).join(' | ') : 'Correcto');
  const sinBanco = pes.filter(p => !p.movimiento_banco); add('Todos los cobros y pagos casados con el banco', !sinBanco.length, sinBanco.length ? sinBanco.slice(0, 5).map(p => `${p.name} ${eur(p.paid_amount)} ${sinDemo(p.party || '')}`).join(' | ') + (sinBanco.length > 5 ? ` y ${sinBanco.length - 5} más` : '') : 'Correcto');
  const borr = [...bSI, ...bPI, ...bPE].map(x => x.name); add('Sin borradores con fecha del mes', !borr.length, borr.length ? borr.slice(0, 6).join(', ') + ': confírmalos o cámbiales la fecha' : 'Correcto');
  return r;
}
async function cerrarMes(mes) {
  const r = await revisarCierreMes(mes); if (r.some(x => !x.ok)) return { r, cerrado: false };
  await call('frappe.client.set_value', { doctype: 'Company', name: CFG.empresa, fieldname: { accounts_frozen_till_date: finDeMes(mes), role_allowed_for_frozen_entries: 'Accounts Manager' } });
  return { r, cerrado: true };
}
function bloqueCierre() {
  if (!puede('ajustes')) return '';
  if (!st.cierreInfo) { st.cierreInfo = { cargando: true }; call('frappe.client.get_value', { doctype: 'Company', filters: { name: CFG.empresa }, fieldname: 'accounts_frozen_till_date' }).then(x => { st.cierreInfo = { hasta: f10(x?.accounts_frozen_till_date) }; if (st.vista === 'comprobaciones') pintar(); }).catch(() => { st.cierreInfo = { hasta: '' }; }); }
  const hasta = st.cierreInfo.hasta, meses = []; let m = hasta ? iso(new Date(Date.parse(hasta + 'T12:00') + 2 * 864e5)).slice(0, 7) : '2026-11';
  for (let i = 0; i < 14 && m <= hoy.slice(0, 7); i++) { meses.push(m); const [y, mm] = m.split('-').map(Number); m = iso(new Date(y, mm, 15, 12)).slice(0, 7); }
  const sel = st.cierreMes && meses.includes(st.cierreMes) ? st.cierreMes : meses.find(x => finDeMes(x) < hoy) || meses[0], R = st.cierreRes;
  return `<h2 style="margin-top:22px">Cierre de mes</h2>
   <p class="lead" style="margin:0">${hasta ? `Cerrado hasta el <b>${fmt(hasta)}</b>: nadie (salvo dirección) puede registrar nada con fecha anterior.` : 'Ningún mes cerrado todavía.'} Para cerrar un mes, Comprobaciones debe cuadrar, el banco de ese mes debe estar casado entero y no puede quedar ningún borrador con fecha de ese mes.</p>
   <div class="bar"><select data-cierremes>${meses.map(x => `<option value="${x}" ${x === sel ? 'selected' : ''}>${nombreMes(x)}${finDeMes(x) < hoy ? '' : ' (en curso)'}</option>`).join('')}</select><button data-cierre="revisar|${sel}">Revisar</button><button class="pri" data-cierre="cerrar|${sel}" ${finDeMes(sel || hoy) < hoy ? '' : 'disabled'}>Cerrar ${sel ? nombreMes(sel) : ''}</button></div>
   ${R ? `<p><b>${R.cerrado ? `✓ ${nombreMes(R.mes)} cerrado: el ERP ya no admite registros con fecha hasta el ${fmt(finDeMes(R.mes))}.` : R.revision ? `Revisión de ${nombreMes(R.mes)}:` : `No se ha cerrado ${nombreMes(R.mes)}: corrige lo marcado y vuelve a intentarlo.`}</b></p><table>${R.r.map(x => `<tr><td>${x.ok ? '<span class="tag ok">OK</span>' : '<span class="tag red">Falta</span>'}</td><td>${esc(x.t)}</td><td><small>${esc(x.d)}</small></td></tr>`).join('')}</table>` : ''}`;
}
function bloquePendientesCfg() {
  const P = st.pendCfg; if (!puede('ajustes') || !P) return ''; if (P.cargando) return '<h2 style="margin-top:22px">Configuración y usuarios</h2><p class="vacio">Revisando…</p>';
  return `<h2 style="margin-top:22px">Configuración y usuarios pendientes <span class="tag ${P.r.length ? 'red' : 'ok'}">${P.r.length || 'OK'}</span></h2>${P.r.length ? `<table><tr><th style="width:14%">Tipo</th><th>Qué falta</th><th>Qué hacer</th><th></th></tr>${P.r.map(x => `<tr><td><span class="tag amb">${esc(x.grupo)}</span></td><td>${esc(x.txt)}</td><td><small>${esc(x.como)}</small></td><td class="n">${x.ok ? `<button data-cfgok="${esc(x.ok)}">Ya está hecho</button>` : ''}</td></tr>`).join('')}</table>` : '<p class="lead">Nada pendiente de configurar.</p>'}`;
}
function vComprobaciones() {
  pidePendientesCfg();
  if (!st.comprob) { st.comprob = { cargando: true }; comprobar().then(x => { st.comprob = x; pintar(); }).catch(e => { st.comprob = { error: e.message }; pintar(); }); }
  const C = st.comprob, head = `<h1>Comprobaciones</h1><p class="lead">Compara lo que calcula la app con la contabilidad de ERPNext (libro mayor, pedidos, facturas y cobros). Solo lee: no cambia nada. Pásalas antes de cada cierre de mes y después de publicar una versión.</p>
   <div class="bar"><button class="pri" data-act="comprobar">Volver a comprobar</button>${C.hora ? `<small style="color:var(--mut)">última: ${C.hora.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</small>` : ''}</div>`;
  if (C.cargando) return head + '<p class="vacio">Comprobando…</p>' + bloquePendientesCfg(); if (C.error) return head + `<p class="aviso">${esc(C.error)}</p>` + bloquePendientesCfg();
  const err = C.r.filter(x => !x.ok && x.nivel === 'error').length, av = C.r.filter(x => !x.ok && x.nivel !== 'error').length;
  return head + `<div class="kpis"><div class="kpi"><small>Resultado</small><b style="color:${err ? 'var(--red)' : 'var(--ok)'}">${err ? err + ' descuadre(s)' : 'Todo cuadra'}</b><span>${C.r.length} comprobaciones · ${av} aviso(s)</span></div></div>
  <table><tr><th></th><th>Comprobación</th><th class="n">App</th><th class="n">ERPNext</th><th>Detalle</th></tr>${C.r.map(x => `<tr><td>${x.ok ? '<span class="tag ok">OK</span>' : x.nivel === 'error' ? '<span class="tag red">Descuadre</span>' : '<span class="tag" style="background:#fff3cd;color:#7a5b00">Aviso</span>'}</td><td>${esc(x.titulo)}</td><td class="n">${x.app == null ? '' : eur(x.app)}</td><td class="n">${x.erp == null ? '' : eur(x.erp)}</td><td><small>${esc(x.detalle || '')}</small> ${x.link || ''}</td></tr>`).join('')}</table>` + bloqueCuadre() + bloqueCierre() + bloquePendientesCfg();
}

// ---------------------------------------------------------------- VERSIONES
async function paginasApp() {
  const ps = await lista('Web Page', ['name', 'route'], [], 'creation asc', 2000);
  const out = []; for (const x of ps) { if (!(['tv', 'operativa', 'productos'].includes(x.route) || x.route.startsWith('firma/') || x.route.startsWith('parte/'))) continue; const d = await leer('Web Page', x.name); if (/tv\.js|\/files\/tv-v/.test(d.javascript || '')) out.push({ name: x.name, route: x.route, js: d.javascript }); }
  return out;
}
async function cargarVersiones() {
  const [fs, ps] = await Promise.all([lista('File', ['name', 'file_name', 'file_url', 'creation', 'owner', 'file_size'], [['file_name', 'like', 'tv-v%.js'], ['is_private', '=', 0]], 'creation desc', 100), paginasApp()]);
  const vistos = new Set(); st.versiones = { archivos: fs.filter(a => !vistos.has(a.file_url) && vistos.add(a.file_url)), paginas: ps, fijada: fijadaDe(ps.find(p => p.route === 'tv')?.js), pruebas: pruebasDe(ps.find(p => p.route === 'tv')?.js) };
  pintar();
}
function vVersiones() {
  if (!puede('ajustes')) return '<h1>Versiones</h1><p class="vacio">Solo dirección.</p>';
  const V = st.versiones; if (!V) { cargarVersiones().catch(e => toast(e.message, true)); return '<h1>Versiones</h1><p class="vacio">Cargando…</p>'; }
  const enUso = n => V.paginas.filter(p => fijadaDe(p.js) === n).length;
  return `<h1>Versiones de la aplicación</h1>
  <p class="lead">Producción usa una versión fija guardada en vuestro ERPNext: lo que se cambie en GitHub no llega al equipo hasta que la publiquéis aquí. Si algo falla, volvéis a la anterior con un clic.</p>
  <div class="kpis"><div class="kpi"><small>Estás usando</small><b>${esc(VERSION)}</b><span>${CANAL === 'pruebas' ? 'canal de pruebas' : 'producción'}</span></div>
   <div class="kpi"><small>Versión de producción</small><b>${esc((V.fijada.match(/tv-(v[^/]+)\.js/) || [])[1] || 'sin fijar (última de GitHub)')}</b><span>${V.paginas.length} página(s) de la app</span></div>
   <div class="kpi"><small>Versión de pruebas</small><b>${esc((V.pruebas.match(/tv-(v[^/]+)\.js/) || [])[1] || 'última de GitHub')}</b><span>${V.pruebas && V.pruebas === V.fijada ? 'igual que producción' : V.pruebas ? 'pendiente de publicar' : 'mientras el repositorio sea público'}</span></div></div>
  <div class="bar"><label class="btn" style="cursor:pointer">Subir versión para pruebas (.js)<input type="file" data-subirversion accept=".js" style="display:none"></label><button class="pri" data-act="publicar-version">Publicar la versión de pruebas en producción</button>
   ${CANAL === 'pruebas' ? '<a class="btn" href="${RUTA_APP}?canal=produccion">Volver a producción</a>' : '<a class="btn" href="${RUTA_APP}?canal=pruebas">Probar la versión de pruebas</a>'}</div>
  <p style="font-size:13px;color:var(--suave)">Para probar: «Probar la versión de pruebas» activa en este navegador la versión de pruebas; el resto del equipo sigue en producción. Cuando esté bien, publícala. Todo queda guardado en vuestro ERPNext.</p>
  <h2>Historial</h2>${V.archivos.length ? `<table><tr><th>Versión</th><th>Publicada</th><th>Por</th><th class="n">Tamaño</th><th></th></tr>${V.archivos.map(a => `<tr><td><a href="${esc(a.file_url)}" target="_blank" rel="noopener">${esc(a.file_name)}</a></td><td>${esc(String(a.creation).slice(0, 16))}</td><td>${esc(a.owner)}</td><td class="n">${Math.round((a.file_size || 0) / 1024)} KB</td><td>${enUso(a.file_url) ? `<span class="chip ok">en producción</span>` : `<button data-usarversion="${esc(a.file_url)}">Usar en producción</button>`}${a.file_url === V.pruebas && !enUso(a.file_url) ? ' <span class="chip">en pruebas</span>' : ''}</td></tr>`).join('')}</table>` : '<p class="vacio">Aún no hay versiones publicadas: producción carga la última de GitHub.</p>'}`;
}
async function ponerCargadores({ p, t }) {
  const ps = await paginasApp(); let n = 0;
  for (const x of ps) { await fijar('Web Page', x.name, { javascript: cargador(p !== undefined ? p : fijadaDe(x.js), t !== undefined ? t : pruebasDe(x.js)) }); n++; }
  return n;
}
async function guardarVersion(txt) {
  if (!txt.includes('function iniciar') || !txt.includes('function vVersiones')) throw new Error('El archivo no parece una versión completa de la app: no se guarda');
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)))].slice(0, 4).map(x => x.toString(16).padStart(2, '0')).join('');
  const prev = (await lista('File', ['file_url'], [['file_name', 'like', `tv-v%-${h}.js`], ['is_private', '=', 0]], 'creation asc', 1))[0]; if (prev) return prev.file_url;
  const pTV = (await lista('Web Page', ['name'], [['route', 'in', ['operativa', 'tv']]], null, 1))[0];
  const url = await subirArchivo(new File([txt], `tv-v${hoy.replace(/-/g, '')}-${h}.js`, { type: 'application/javascript' }), 'Web Page', pTV.name, null, false);
  const prueba = await fetch(url, { cache: 'no-store' }).then(r => r.ok && r.text()).catch(() => '');
  if (prueba.length !== txt.length) throw new Error('El archivo guardado no coincide con el subido');
  return url;
}
async function subirPruebas(txt) {
  const url = await guardarVersion(txt), n = await ponerCargadores({ t: url });
  st.versiones = null; toast(`Versión de pruebas: ${url.split('/').pop()} (${n} páginas). Pruébala con «Probar la versión de pruebas».`); await cargarVersiones(); return url;
}
window.tvSubirPruebas = txt => puede('ajustes') ? subirPruebas(txt) : Promise.reject(new Error('Solo dirección'));
async function fijarVersion(url) {
  const n = await ponerCargadores({ p: url });
  st.versiones = null; toast(`Producción fijada en ${url.split('/').pop()} (${n} páginas)`);
  await cargarVersiones();
}
// Última prueba de humo (GitHub Actions): si falló, no se publica. Si GitHub no responde, se avisa y se deja publicar.
async function estadoHumo() {
  try { const j = await fetch('https://api.github.com/repos/Demojssharo/tecnivalles-apps/actions/workflows/prueba-humo.yml/runs?per_page=1&status=completed', { cache: 'no-store' }).then(r => r.ok ? r.json() : null);
    const r = j?.workflow_runs?.[0]; return r ? { ok: r.conclusion === 'success', estado: r.conclusion, url: r.html_url, cuando: r.updated_at } : null; } catch { return null; }
}
async function publicarVersion() {
  const h = await estadoHumo();
  if (h && !h.ok) throw new Error(`No se publica: la última prueba automática ha fallado (${h.estado}, ${new Date(h.cuando).toLocaleString('es-ES')}). Mira el detalle en GitHub → Actions → «Prueba de humo», corrige y vuelve a probar.`);
  if (!h) toast('No se pudo consultar la prueba automática en GitHub: se publica igualmente', true);
  const V = st.versiones || {};
  if (V.pruebas) { await fijarVersion(V.pruebas); return; }
  // Sin versión de pruebas guardada: se trae la última de GitHub (solo mientras el repositorio sea público).
  const txt = await fetch(SRC_PRUEBAS + '?v=' + Date.now(), { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('No hay versión de pruebas: súbela con «Subir versión para pruebas»'); return r.text(); });
  await fijarVersion(await guardarVersion(txt));
}

// ---------------------------------------------------------------- MANO DE OBRA PROPIA
function vEquipo() {
  const mes = hoy.slice(0, 7), hsMes = (D.horas || []).filter(h => (h.from_time || '').slice(0, 7) === mes);
  return `<h1>Equipo y coste por hora</h1><p class="lead">El coste por hora de cada técnico (salario bruto + Seguridad Social ÷ horas productivas al año) valora sus partes de horas en el coste de cada obra. Solo lo ven dirección y administración.</p>
  <div class="bar"><button class="pri" data-act="nuevo-tecnico">+ Técnico</button><a class="btn" href="/desk/employee?company=${encodeURIComponent(CFG.empresa)}" target="_blank" rel="noopener">Empleados en ERPNext ↗</a><a class="btn" href="/desk/timesheet?company=${encodeURIComponent(CFG.empresa)}" target="_blank" rel="noopener">Partes de horas ↗</a></div>
  <table><tr><th>Técnico</th><th class="n">Coste/hora €</th><th class="n">Horas este mes</th><th class="n">Coste imputado este mes</th></tr>${(D.empleados || []).map(e => { const hs = hsMes.filter(h => h.employee === e.name);
    return `<tr><td>${erpDoc('Employee', e.name, sinDemo(e.employee_name))}</td><td class="n"><input data-costehora="${esc(e.name)}" type="number" min="0" step="0.5" value="${e.coste_hora || 0}" style="width:90px"></td><td class="n">${hs.reduce((t, h) => t + h.hours, 0)} h</td><td class="n">${eur(hs.reduce((t, h) => t + (h.costing_amount || 0), 0))}</td></tr>`; }).join('')}</table>
  ${bloqueReparto()}`;
}
function bloqueReparto() {
  // Reparto mensual: la nómina se contabiliza en Salarios sin obra; este asiento pasa a cada obra la parte de sus horas, sin cambiar el resultado de la empresa.
  const mes = st.mesReparto || hoy.slice(0, 7), hs = (D.horas || []).filter(h => (h.from_time || '').slice(0, 7) === mes), porP = {};
  hs.forEach(h => { porP[h.project] = (porP[h.project] || 0) + (h.costing_amount || 0); });
  const tot = Object.values(porP).reduce((a, b) => a + b, 0);
  return `<h2>Imputar la mano de obra a las obras</h2><p class="lead" style="font-size:13px">Crea un asiento en borrador que pasa de «${esc(CFG.cuentaSueldos.replace(/ - TV$/, ''))}» sin obra a la misma cuenta con obra, por las horas de los partes. El resultado de la empresa no cambia: las obras llevan su mano de obra y la estructura se queda con el resto. Revísalo con la asesoría y confírmalo en ERPNext.</p>
  <div class="bar"><label>Mes<input type="month" data-mesreparto value="${mes}"></label></div>
  ${tot ? `<table><tr><th>Obra</th><th class="n">Horas</th><th class="n">Importe</th></tr>${Object.entries(porP).map(([p, v]) => `<tr><td>${erpDoc('Project', p, sinDemo(D.proyectos.find(x => x.name === p)?.customer || p))}</td><td class="n">${hs.filter(h => h.project === p).reduce((t, h) => t + h.hours, 0)} h</td><td class="n">${eur(v)}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td></td><td class="n">${eur(tot)}</td></tr></table>
   <button class="pri" data-reparto="${mes}">Crear asiento de reparto de ${mes}</button>` : '<p class="vacio">No hay partes de horas confirmados en ese mes.</p>'}`;
}
async function crearReparto(mes) {
  const ya = await lista('Journal Entry', ['name', 'docstatus'], [['company', '=', CFG.empresa], ['user_remark', 'like', `Reparto mano de obra ${mes}%`], ['docstatus', '<', 2]], null, 5);
  if (ya.length) throw new Error(`Ya existe el asiento ${ya[0].name} para ${mes}`);
  const hs = (D.horas || []).filter(h => (h.from_time || '').slice(0, 7) === mes), porP = {}; hs.forEach(h => { porP[h.project] = (porP[h.project] || 0) + (h.costing_amount || 0); });
  const tot = Math.round(Object.values(porP).reduce((a, b) => a + b, 0) * 100) / 100; if (!tot) throw new Error('Nada que imputar');
  const cc = (await call('frappe.client.get_value', { doctype: 'Company', filters: { name: CFG.empresa }, fieldname: 'cost_center' }))?.cost_center;
  const fin = iso(new Date(+mes.slice(0, 4), +mes.slice(5, 7), 0));
  const je = await crear({ doctype: 'Journal Entry', voucher_type: 'Journal Entry', company: CFG.empresa, posting_date: fin > hoy ? hoy : fin, user_remark: `Reparto mano de obra ${mes}: horas de los partes imputadas a cada obra`,
    accounts: [...Object.entries(porP).map(([p, v]) => ({ account: CFG.cuentaSueldos, debit_in_account_currency: Math.round(v * 100) / 100, project: p, cost_center: cc })), { account: CFG.cuentaSueldos, credit_in_account_currency: tot, cost_center: cc }] });
  await recargar(); toast(`Asiento ${je.name} creado en borrador: revísalo y confírmalo en ERPNext`);
}
function formTecnico() {
  abrirCajon('Nuevo técnico', `<div class="dos"><label>Nombre<input name="nombre" required></label><label>Apellidos<input name="apellidos"></label></div>
   <div class="dos"><label>Salario bruto anual €<input name="bruto" type="number" min="0" step="100"></label><label>Horas productivas al año<input name="horas" type="number" min="1" value="1600"></label></div>
   <label>Coste por hora € <small>si lo dejas vacío se calcula: bruto × 1,32 (Seguridad Social) ÷ horas</small><input name="coste" type="number" min="0" step="0.5"></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Crear</button>`,
  async f => { const coste = +f.coste.value || (+f.bruto.value ? Math.round(+f.bruto.value * 1.32 / (+f.horas.value || 1600) * 100) / 100 : 0);
    const gen = (await lista('Gender', ['name'], [], null, 10)).map(g => g.name);
    await crear({ doctype: 'Employee', first_name: f.nombre.value.trim(), last_name: f.apellidos.value.trim() || null, gender: gen[0], date_of_birth: '1990-01-01', date_of_joining: hoy, company: CFG.empresa, status: 'Active', coste_hora: coste });
    await recargar(); toast(`Técnico creado · ${eur(coste)}/h`); });
}

// ---------------------------------------------------------------- CAJA POR OBRA Y DE LA COMPAÑÍA
// Caja = dinero que entra y sale (con IVA): cobros de clientes y pagos a proveedores. La cuenta de resultados va sin IVA y por devengo.
const facturasDe = pr => (D.facturas || []).filter(f => f.project === pr.name || (pr.sales_order && f.pedido === pr.sales_order));
function cajaProyecto(pr) {
  const so = D.pedidos.find(s => s.name === pr.sales_order);
  const cob = (so?.cobros || []).filter(c => c.docstatus === 1), cobPend = (so?.cobros || []).filter(c => c.docstatus === 0);
  const fps = pr.compras.flatMap(po => (po.facturas || []).map(f => ({ ...f, po })));
  const pag = fps.flatMap(f => (f.pagos || []).filter(p => p.docstatus === 1).map(p => ({ ...p, f })));
  const cobrado = cob.reduce((t, c) => t + c.paid_amount, 0), pagado = pag.reduce((t, p) => t + p.paid_amount, 0);
  const ventaIva = so?.grand_total || 0;
  const comprasIva = pr.compras.filter(po => po.docstatus < 2).reduce((t, po) => { const R = resumenFacturasPO(po); return t + R.totalFact + Math.max(0, (po.net_total || po.grand_total || 0) * 1.21 - R.totalFactNr); }, 0);
  const extrasV = (D.facturas || []).filter(f => f.docstatus === 1 && !f.tv_hito && !f.pedido && f.project === pr.name).reduce((t, f) => t + f.grand_total, 0);
  const movs = [...cob.map(c => ({ fecha: c.posting_date, tipo: 'Cobro', quien: so.customer, importe: c.paid_amount, doc: c.name, ds: 1 })), ...cobPend.map(c => ({ fecha: c.posting_date, tipo: 'Cobro por validar', quien: so.customer, importe: c.paid_amount, doc: c.name, ds: 0 })),
    ...pag.map(p => ({ fecha: p.posting_date, tipo: 'Pago', quien: p.f.supplier, importe: -p.paid_amount, doc: p.name, ds: 1 }))].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
  return { ventaIva: ventaIva + extrasV, cobrado, pendCobro: ventaIva + extrasV - cobrado, comprasIva, pagado, pendPago: comprasIva - pagado, neta: cobrado - pagado, cierre: ventaIva + extrasV - comprasIva, movs };
}
function bloqueCaja(pr) {
  const c = cajaProyecto(pr);
  return `<h2>Caja de la obra <small style="font-weight:400;color:var(--mut)">con IVA</small></h2>
  <div class="kpis"><div class="kpi"><small>Cobrado</small><b>${eur(c.cobrado)}</b><span>pendiente ${eur(c.pendCobro)}</span></div><div class="kpi"><small>Pagado</small><b>${eur(c.pagado)}</b><span>pendiente ${eur(c.pendPago)}</span></div>
   <div class="kpi"><small>Caja hoy</small><b style="color:${c.neta < 0 ? 'var(--red)' : 'inherit'}">${eur(c.neta)}</b><span>cobrado − pagado</span></div><div class="kpi"><small>Caja al cierre</small><b>${eur(c.cierre)}</b><span>cuando todo esté cobrado y pagado</span></div></div>
  ${c.movs.length ? `<table><tr><th>Fecha</th><th>Movimiento</th><th>Quién</th><th class="n">Importe</th><th class="n">Saldo</th></tr>${(() => { let sd = 0; return c.movs.map(m => { if (m.ds === 1) sd += m.importe; return `<tr><td>${fmt(m.fecha)}</td><td>${tagDoc(m.tipo, m.ds)} ${erpDoc('Payment Entry', m.doc)}</td><td>${esc(sinDemo(m.quien || ''))}</td><td class="n" style="color:${m.importe > 0 ? 'var(--ok)' : 'inherit'}">${eur(m.importe)}</td><td class="n">${m.ds === 1 ? eur(sd) : ''}</td></tr>`; }).join(''); })()}</table>` : '<p class="vacio">Sin cobros ni pagos todavía.</p>'}`;
}
function bloquePyGObra(pr) {
  const k = 'obra|' + pr.name; st.pygObra = st.pygObra || {};
  if (!st.pygObra[k]) { st.pygObra[k] = { cargando: true }; cargarPyG(HOY.getFullYear(), pr.name).then(r => { st.pygObra[k] = r; if (['rentabilidad'].includes(st.vista)) pintar(); }).catch(e => { st.pygObra[k] = { error: e.message }; }); }
  const g = st.pygObra[k]; if (g.cargando) return '<h2>Cuenta de resultados contabilizada</h2><p class="vacio">Cargando asientos…</p>'; if (g.error) return `<p class="aviso">${esc(g.error)}</p>`;
  const I = g.ingresos.reduce((t, c) => t + c.total, 0), G = g.gastos.reduce((t, c) => t + c.total, 0);
  const bv = facturasDe(pr).filter(f => f.docstatus === 0).reduce((t, f) => t + f.net_total, 0);
  return `<h2>Cuenta de resultados contabilizada <small style="font-weight:400;color:var(--mut)">sin IVA · ${pygProyectos([pr.name], `${HOY.getFullYear()}-01-01`, `${HOY.getFullYear()}-12-31`, 'en ERPNext ↗')}</small></h2>
  <table>${g.ingresos.map(c => `<tr><td>${esc(c.nombre)}</td><td class="n">${eur(c.total)}</td></tr>`).join('')}<tr><td><b>Ingresos</b></td><td class="n"><b>${eur(I)}</b></td></tr>
   ${g.gastos.map(c => `<tr><td>${esc(c.nombre)}</td><td class="n">−${eur(c.total)}</td></tr>`).join('')}<tr><td><b>Gastos</b></td><td class="n"><b>−${eur(G)}</b></td></tr>
   <tr><td><b>Resultado contabilizado</b></td><td class="n"><b style="color:${I - G < 0 ? 'var(--red)' : 'inherit'}">${eur(I - G)}</b></td></tr>
   ${bv ? `<tr><td>Facturas de venta en borrador${puede('finanzas') ? ` <button class="lnk" data-confirmarvarias="${esc(facturasDe(pr).filter(f => f.docstatus === 0).map(f => f.name).join(','))}">confirmar ahora</button>` : ''}</td><td class="n">+${eur(bv)}</td></tr><tr><td><b>Resultado si se confirman</b></td><td class="n"><b>${eur(I - G + bv)}</b></td></tr>` : ''}</table>`;
}
function vCaja() {
  const ps = D.proyectos.filter(p => p.sales_order).map(p => ({ p, c: cajaProyecto(p) }));
  const T = ps.reduce((a, { c }) => ({ cobrado: a.cobrado + c.cobrado, pagado: a.pagado + c.pagado, pendCobro: a.pendCobro + c.pendCobro, pendPago: a.pendPago + c.pendPago, cierre: a.cierre + c.cierre }), { cobrado: 0, pagado: 0, pendCobro: 0, pendPago: 0, cierre: 0 });
  if (!st.saldos) { st.saldos = { cargando: true }; cargarSaldos().then(r => { st.saldos = r; if (st.vista === 'caja') pintar(); }).catch(e => { st.saldos = { error: e.message }; }); }
  const S = st.saldos, saldo = S.cuentas ? S.cuentas.reduce((t, c) => t + c.saldo, 0) : null;
  return `<h1>Caja</h1><p class="lead">Dinero real con IVA: lo que hay en bancos y caja, lo que falta por cobrar a clientes y por pagar a proveedores, y la caja de cada obra. La cuenta de resultados (sin IVA, por devengo) está en la pestaña anterior.</p>
  <div class="kpis"><div class="kpi"><small>Bancos y caja hoy</small><b>${saldo == null ? '…' : eur(saldo)}</b><span>${S.cuentas ? S.cuentas.map(c => `${esc(c.nombre)} ${eur(c.saldo)}`).join(' · ') : 'saldo contable'}</span></div>
   <div class="kpi"><small>Por cobrar (obras)</small><b>${eur(T.pendCobro)}</b><span>pedidos firmados</span></div><div class="kpi"><small>Por pagar (obras)</small><b>${eur(T.pendPago)}</b><span>compras de las obras</span></div>
   <div class="kpi"><small>Caja prevista</small><b>${saldo == null ? '…' : eur(saldo + T.pendCobro - T.pendPago)}</b><span>hoy + cobros − pagos pendientes</span></div></div>
  <table style="max-width:640px"><tr><th>Previsión de caja · con IVA</th><th class="n">Cobros previstos</th><th class="n">Pagos previstos</th><th class="n">Caja prevista</th></tr>${[30, 60, 90].map(d => { const pv = prevision(d); return `<tr><td>A ${d} días <small>(${fmt(masDias(hoy, d))})</small></td><td class="n">+${eur(pv.cob)}</td><td class="n">−${eur(pv.pag)}</td><td class="n"><b>${saldo == null ? '…' : eur(saldo + pv.cob - pv.pag)}</b></td></tr>`; }).join('')}</table>
  <p class="lead" style="font-size:12px">Cobros: hitos pendientes con vencimiento en el plazo (incluye los ya vencidos). Pagos: facturas de proveedor confirmadas pendientes y pedidos confirmados sin facturar con entrega en el plazo.</p>
  <div class="bar"><a class="btn" href="/desk/query-report/Cash Flow?company=${encodeURIComponent(CFG.empresa)}&period_start_date=${HOY.getFullYear()}-01-01&period_end_date=${HOY.getFullYear()}-12-31&periodicity=Monthly" target="_blank" rel="noopener">Flujo de caja en ERPNext ↗</a><a class="btn" href="/desk/query-report/Accounts Receivable?company=${encodeURIComponent(CFG.empresa)}" target="_blank" rel="noopener">Clientes pendientes ↗</a><a class="btn" href="/desk/query-report/Accounts Payable?company=${encodeURIComponent(CFG.empresa)}" target="_blank" rel="noopener">Proveedores pendientes ↗</a><a class="btn" href="/desk/query-report/General Ledger?company=${encodeURIComponent(CFG.empresa)}&account=${encodeURIComponent(JSON.stringify([CFG.cuentaBancoContable]))}" target="_blank" rel="noopener">Movimientos del banco ↗</a></div>
  ${S.meses ? `<h2>Entradas y salidas por mes ${HOY.getFullYear()}</h2><div style="overflow-x:auto"><table style="font-size:13px"><tr><th></th>${S.meses.map((_, m) => `<th class="n">${new Date(HOY.getFullYear(), m, 1).toLocaleDateString('es-ES', { month: 'short' })}</th>`).join('')}<th class="n">Total</th></tr>
   <tr><td>Entradas</td>${S.meses.map(x => `<td class="n">${x.ent ? eur(x.ent) : ''}</td>`).join('')}<td class="n"><b>${eur(S.meses.reduce((t, x) => t + x.ent, 0))}</b></td></tr>
   <tr><td>Salidas</td>${S.meses.map(x => `<td class="n">${x.sal ? eur(x.sal) : ''}</td>`).join('')}<td class="n"><b>${eur(S.meses.reduce((t, x) => t + x.sal, 0))}</b></td></tr>
   <tr><td><b>Neto</b></td>${S.meses.map(x => `<td class="n">${x.ent || x.sal ? eur(x.ent - x.sal) : ''}</td>`).join('')}<td class="n"><b>${eur(S.meses.reduce((t, x) => t + x.ent - x.sal, 0))}</b></td></tr></table></div>` : ''}
  <h2>Caja por obra <small style="font-weight:400;color:var(--mut)">pulsa una obra para ver sus cobros y pagos</small></h2><div class="ped-lay"><div class="tabla" style="flex:999 1 520px;min-width:0"><table><tr><th>Obra</th><th class="n">Cobrado</th><th class="n">Pagado</th><th class="n">Caja hoy</th><th class="n">Por cobrar</th><th class="n">Por pagar</th><th class="n">Caja al cierre</th></tr>
  ${ps.map(({ p, c }) => `<tr class="clic ${st.cajSel === p.name ? 'sel' : ''}" data-cajsel="${esc(p.name)}"><td><b>${esc(sinDemo(p.customer || p.project_name))}</b><br><small>${erpDoc('Project', p.name)} · ${erpDoc('Sales Order', p.sales_order)}</small></td><td class="n">${eur(c.cobrado)}</td><td class="n">${eur(c.pagado)}</td><td class="n" style="color:${c.neta < 0 ? 'var(--red)' : 'inherit'}"><b>${eur(c.neta)}</b></td><td class="n">${eur(c.pendCobro)}</td><td class="n">${eur(c.pendPago)}</td><td class="n">${eur(c.cierre)}</td></tr>`).join('')}
  <tr><td><b>Total obras</b></td><td class="n"><b>${eur(T.cobrado)}</b></td><td class="n"><b>${eur(T.pagado)}</b></td><td class="n"><b>${eur(T.cobrado - T.pagado)}</b></td><td class="n"><b>${eur(T.pendCobro)}</b></td><td class="n"><b>${eur(T.pendPago)}</b></td><td class="n"><b>${eur(T.cierre)}</b></td></tr></table></div>${(() => { const p = st.cajSel && D.proyectos.find(x => x.name === st.cajSel); return p ? panelCaja(p) : ''; })()}</div>`;
}
function panelCaja(pr) {
  const c = cajaProyecto(pr), so = D.pedidos.find(s => s.name === pr.sales_order);
  const hitos = plazosCobro(so).filter(h => !['Cobrado'].includes(h.estado)), fps = pr.compras.flatMap(po => (po.facturas || []).filter(f => f.docstatus === 1 && f.outstanding_amount > 0.5).map(f => ({ f, po })));
  let sd = 0;
  return `<aside class="ped-panel" aria-label="Caja de la obra"><div style="display:flex;gap:8px;align-items:flex-start"><div><small>${esc(pr.name)} · ${esc(poblacionDe(pr) || '')}</small><h2 style="margin:2px 0 0">${esc(sinDemo(pr.customer || pr.project_name))}</h2><small>Caja con IVA</small></div><button class="lnk" data-cajsel="" aria-label="Cerrar panel" style="margin-left:auto;font-size:20px">×</button></div>
   <div class="mini3"><div><small>Cobrado</small><b>${eur(c.cobrado)}</b></div><div><small>Pagado</small><b>${eur(c.pagado)}</b></div><div class="${c.neta < 0 ? 'mal' : ''}"><small>Caja hoy</small><b>${eur(c.neta)}</b></div></div>
   <div class="mini3"><div><small>Por cobrar</small><b>${eur(c.pendCobro)}</b></div><div><small>Por pagar</small><b>${eur(c.pendPago)}</b></div><div class="${c.cierre < 0 ? 'mal' : ''}"><small>Al cierre</small><b>${eur(c.cierre)}</b></div></div>
   ${hitos.length ? `<div class="hist-t">Cobros pendientes</div><table style="font-size:13px">${hitos.map(h => `<tr><td>${esc(h.description || 'Hito')}<br><small>${h.due_date ? fmt(h.due_date) : 'sin fecha'} · ${esc(h.estado)}</small></td><td class="n">${eur(h.payment_amount)}</td></tr>`).join('')}</table>` : ''}
   ${fps.length ? `<div class="hist-t">Pagos pendientes</div><table style="font-size:13px">${fps.map(({ f, po }) => `<tr><td>${esc(sinDemo(po.supplier))}<br><small>factura ${esc(f.bill_no || f.name)}${f.due_date ? ' · vence ' + fmt(f.due_date) : ''}</small></td><td class="n">${eur(f.outstanding_amount)}<br>${puede('finanzas') || puede('compras') ? `<button class="lnk" data-pagoprov="${esc(f.name)}">Registrar pago</button>` : ''}</td></tr>`).join('')}</table>` : ''}
   <div class="hist-t">Movimientos</div><ol class="hist">${c.movs.map(m => { if (m.ds === 1) sd += m.importe; return `<li class="${m.ds === 0 ? 'rojo' : ''}"><b>${fmt(m.fecha)}</b> · ${esc(m.tipo)} · ${esc(sinDemo(m.quien || ''))} · <b style="color:${m.importe < 0 ? 'var(--red)' : 'inherit'}">${eur(m.importe)}</b> <small>saldo ${eur(sd)}</small></li>`; }).join('') || '<li>Sin movimientos todavía.</li>'}</ol>
   <div class="bar" style="margin:0">${so ? `<button data-pedsel="${esc(so.name)}" data-v="pedidos">Ver el pedido</button>` : ''}${puede('costes') ? `<button data-v="rentabilidad" data-rentp="${esc(pr.name)}">Rentabilidad</button>` : ''}</div></aside>`;
}
async function cargarSaldos() {
  const cs = await lista('Account', ['name', 'account_type'], [['company', '=', CFG.empresa], ['account_type', 'in', ['Bank', 'Cash']], ['is_group', '=', 0]], null, 50);
  const todo = await lista('GL Entry', ['account', 'debit', 'credit'], [['company', '=', CFG.empresa], ['is_cancelled', '=', 0], ['account', 'in', cs.map(c => c.name)], ['posting_date', '<=', hoy]], null, 50000);
  const cuentas = cs.map(c => ({ nombre: c.name.replace(/ - TV$/, '').replace(/^\d+ - /, ''), saldo: todo.filter(e => e.account === c.name).reduce((t, e) => t + e.debit - e.credit, 0) }));
  const gl = await lista('GL Entry', ['debit', 'credit', 'posting_date'], [['company', '=', CFG.empresa], ['is_cancelled', '=', 0], ['account', 'in', cs.map(c => c.name)], ['posting_date', 'between', [`${HOY.getFullYear()}-01-01`, `${HOY.getFullYear()}-12-31`]]], 'posting_date asc', 20000);
  const meses = [...Array(12)].map(() => ({ ent: 0, sal: 0 })); gl.forEach(e => { const m = +e.posting_date.slice(5, 7) - 1; meses[m].ent += e.debit; meses[m].sal += e.credit; });
  return { cuentas, meses };
}

// ---------------------------------------------------------------- CONFIGURADOR (presupuesto en la visita, como un configurador de coches)
// Modelo + opciones (TV Opcion en ERPNext: puertas, suelos, techos, colores, medidas, obra). El precio se recalcula al momento
// y al terminar se crea la oferta en borrador ligada a la visita, con la configuración guardada para poder reconfigurarla.
const PASO_PARAM = { 'Paradas': 1, 'Giros': 1, 'Recorrido (m)': 0.5, 'Raíl (m)': 0.5 };
const UNIDAD_PARAM = { 'Paradas': 'paradas', 'Giros': 'giros', 'Recorrido (m)': 'm', 'Raíl (m)': 'm' };
const fmtN = n => (Math.round(n * 10) / 10).toLocaleString('es-ES');
const aplicaOpc = (o, it) => (!o.familia || o.familia === it.item_group) && (!o.modelos || o.modelos.split(',').map(x => x.trim()).includes(it.item_code));
function gruposCfg(it) {
  const g = [];
  (D.opciones || []).filter(o => o.activo && aplicaOpc(o, it)).sort((a, b) => (a.orden || 0) - (b.orden || 0)).forEach(o => {
    let x = g.find(y => y.nombre === o.grupo); if (!x) g.push(x = { nombre: o.grupo, eleccion: o.eleccion || 'Una', ops: [] }); x.ops.push(o); });
  return g;
}
function iniciarCfg(item, previo = {}) {
  const it = D.productos.find(p => p.item_code === item); const sel = {}, val = {};
  if (it) gruposCfg(it).forEach(g => { if (g.eleccion === 'Una') sel[g.nombre] = [(g.ops.find(o => o.defecto) || g.ops[0]).name]; else if (g.eleccion === 'Varias') sel[g.nombre] = g.ops.filter(o => o.defecto).map(o => o.name);
    g.ops.forEach(o => { if (o.parametro && val[o.parametro] == null && g.eleccion === 'Automática') val[o.parametro] = o.incluido || 0; }); });
  if (val['Paradas'] == null) val['Paradas'] = 2;
  return { ...previo, item, familia: it?.item_group, sel, val, imp: {}, dto: previo.dto || 0 };
}
function lineasCfg(c) {
  const it = D.productos.find(p => p.item_code === c.item); if (!it) return [];
  const base = { tipo: 'base', nombre: it.item_name, item_code: it.item_code, importe: it.precio || 0, detalle: [] }, L = [base];
  gruposCfg(it).forEach(g => g.ops.forEach(o => {
    if (g.eleccion !== 'Automática' && !(c.sel[g.nombre] || []).includes(o.name)) return;
    const q = o.parametro ? Math.max(0, (c.val[o.parametro] ?? o.incluido ?? 0) - (o.incluido || 0)) : 1;
    const unit = c.imp[o.name] ?? o.precio ?? 0, importe = Math.round(unit * q * 100) / 100;
    if (g.eleccion !== 'Automática') base.detalle.push(`${g.nombre}: ${o.codigo ? o.codigo + ' ' : ''}${o.nombre}`);
    else if (o.parametro) base.detalle.push(`${o.parametro.replace(' (m)', '')}: ${fmtN(c.val[o.parametro] ?? o.incluido)} ${UNIDAD_PARAM[o.parametro] || ''}`);
    if (importe > 0) L.push({ tipo: 'opcion', o, grupo: g.nombre, nombre: (g.eleccion === 'Automática' || g.eleccion === 'Varias' ? '' : g.nombre + ': ') + (o.codigo ? o.codigo + ' ' : '') + o.nombre + (o.parametro && q !== 1 ? ` (${fmtN(q)} × ${eur(unit)})` : ''), importe, item_code: o.articulo || 'TV-OPC' });
  }));
  base.detalle = [...new Set(base.detalle)];
  return L;
}
function resumenCfg() {
  const c = st.cfg || {}, it = c.item && D.productos.find(p => p.item_code === c.item);
  if (!it) return '<p class="vacio">Elige un modelo para empezar.</p>';
  const L = lineasCfg(c), bruto = L.reduce((s, l) => s + l.importe, 0), neto = bruto * (1 - (c.dto || 0) / 100);
  return `${it.image ? `<img src="${esc(it.image)}" alt="${esc(it.item_name)}">` : ''}<h3 style="margin:10px 0 0">${esc(it.item_name)}</h3>
   <p class="lead" style="margin:2px 0 8px;font-size:12px">${esc(L[0].detalle.join(' · '))}</p>
   <table>${L.map(l => `<tr><td>${l.tipo === 'base' ? '<b>Equipo base</b>' : esc(l.nombre)}</td><td class="n">${eur(l.importe)}</td></tr>`).join('')}</table>
   <div class="bar" style="margin:10px 0"><label style="flex:1">Descuento %<input data-cfgdto type="number" min="0" max="30" step="0.5" value="${c.dto || 0}"></label></div>
   <p style="margin:0;color:var(--mut)">Base ${eur(neto)} + IVA ${eur(neto * IVA)}</p>
   <div class="cfg-tot">${eur(neto * (1 + IVA))}</div><p class="lead" style="margin:0 0 12px;font-size:12px">Total con IVA · forma de pago 50 / 40 / 10 %</p>
   <button class="pri" style="width:100%" data-act="cfg-crear">${c.oferta ? `Guardar cambios en ${esc(c.oferta)}` : 'Crear presupuesto'}</button>
   <p class="lead" style="margin:8px 0 0;font-size:12px">Se guarda en ERPNext como borrador. En la misma visita lo validas, añades contrato y planos y el cliente lo firma en la tableta.</p>`;
}
function vConfigurador() {
  const c = st.cfg || (st.cfg = {});
  const v = c.visita && (D.visitas || []).find(x => x.name === c.visita);
  const fams = CFG.familiasProducto.filter(f => (D.opciones || []).some(o => o.activo && o.familia === f) && D.productos.some(p => p.item_group === f && p.is_sales_item));
  const fam = c.familia && fams.includes(c.familia) ? c.familia : fams[0];
  const it = c.item && D.productos.find(p => p.item_code === c.item);
  const grupos = it ? gruposCfg(it) : [];
  const demo = (D.opciones || []).length && CFG.preciosDemo;
  let n = 1;
  return `<h1>Configurador</h1><p class="lead">Presupuesto en la visita: elige el modelo, las medidas, los acabados y la obra necesaria; el precio se recalcula al momento.</p>
  ${demo ? '<p class="aviso">Precios de demostración. Cámbialos por los vuestros en Ajustes → Opciones del configurador y en el Catálogo (precio del modelo).</p>' : ''}
  <div class="cfg"><div>
   <div class="box" style="margin-bottom:14px">${v ? `<b>${esc(sinDemo(v.nombre))}</b> · visita ${esc(v.name)}${v.poblacion ? ' · ' + esc(v.poblacion) : ''}${v.fecha ? ' · ' + fmtHora(v.fecha) : ''} <button class="lnk" data-exp="${esc(v.name)}">ver expediente</button>`
     : c.oferta ? `Reconfigurando la oferta <b>${esc(c.oferta)}</b>` : `<label>Cliente <small>nombre del cliente; si es nuevo se crea, con su visita marcada como realizada</small><input data-cfgcli value="${esc(c.cliente || '')}" placeholder="Nombre y apellidos o empresa"></label>`}</div>
   <div class="cfg-g" style="border-top:0"><h3><span>${n++} · Modelo</span>${it ? `<span style="font-weight:400;font-size:13px">Gama: <button class="lnk" data-cfgpreset="0">básica</button> · <button class="lnk" data-cfgpreset="1">media</button> · <button class="lnk" data-cfgpreset="2">alta</button></span>` : ''}</h3>
    <div class="tabs" style="margin-bottom:12px">${fams.map(f => `<button data-cfgfam="${esc(f)}" class="${f === fam ? 'on' : ''}">${esc(f)}</button>`).join('')}</div>
    <div class="mods">${D.productos.filter(p => p.item_group === fam && p.is_sales_item).map(p => `<button class="mod ${p.item_code === c.item ? 'on' : ''}" data-cfgitem="${esc(p.item_code)}">${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : ''}<b>${esc(p.item_name)}</b><small>${p.precio ? 'desde ' + eur(p.precio) : 'sin precio en tarifa'}</small></button>`).join('')}</div></div>
   ${grupos.map(g => {
     if (g.eleccion === 'Automática') { const params = [...new Set(g.ops.filter(o => o.parametro).map(o => o.parametro))];
       return `<div class="cfg-g"><h3><span>${n++} · ${esc(g.nombre)}</span></h3>${params.map(pm => { const os = g.ops.filter(o => o.parametro === pm), min = pm === 'Paradas' ? 2 : pm === 'Giros' ? 0 : Math.min(...os.map(o => o.incluido || 0)) > 1 ? 1 : 0.5, max = Math.max(...os.map(o => o.maximo || o.incluido || 1)), val = c.val[pm] ?? os[0].incluido ?? 0;
         return `<div class="medida"><span>${esc(pm)}<br><small style="color:var(--mut)">${os.map(o => `${esc(o.nombre)}: ${eur(c.imp[o.name] ?? o.precio)}/${UNIDAD_PARAM[pm] === 'm' ? 'm' : 'ud.'}`).join('<br>')}</small></span><input type="range" data-cfgval="${esc(pm)}" min="${min}" max="${max}" step="${PASO_PARAM[pm] || 1}" value="${val}"><b data-cfgvalv="${esc(pm)}">${fmtN(val)} ${UNIDAD_PARAM[pm] || ''}</b></div>`; }).join('')}</div>`; }
     return `<div class="cfg-g"><h3><span>${n++} · ${esc(g.nombre)}</span><small style="color:var(--mut);font-weight:400">${g.eleccion === 'Varias' ? 'puedes elegir varias' : ''}</small></h3><div class="opcs">${g.ops.map(o => { const on = (c.sel[g.nombre] || []).includes(o.name), pr = c.imp[o.name] ?? o.precio;
       return `<button class="opc ${on ? 'on' : ''}" data-cfgop="${esc(o.name)}" data-g="${esc(g.nombre)}" data-el="${esc(g.eleccion)}">${o.imagen ? `<img class="opc-img" src="${esc(o.imagen)}" alt="" loading="lazy">` : ''}${o.color && !o.imagen ? `<span class="sw" style="background:${esc(o.color)}"></span>` : ''}${o.codigo ? esc(o.codigo) + ' · ' : ''}${esc(o.nombre)}${pr ? `<small>+${eur(pr)}${o.parametro === 'Paradas' ? '/parada' : ''}</small>` : ''}</button>`; }).join('')}</div>
       ${g.ops.filter(o => o.editable && (c.sel[g.nombre] || []).includes(o.name)).map(o => `<div class="medida"><span>${esc(o.nombre)}</span><span class="lead" style="margin:0;font-size:12px">importe ajustable según lo visto en la obra</span><input type="number" min="0" step="10" data-cfgimp="${esc(o.name)}" value="${c.imp[o.name] ?? o.precio}"></div>`).join('')}</div>`; }).join('')}
  </div><aside class="cfg-res" id="cfg-res">${resumenCfg()}</aside></div>`;
}
const tieneCfg = item => { const p = D.productos.find(x => x.item_code === item); return !!p && (D.opciones || []).some(o => o.activo && o.familia && aplicaOpc(o, p)); };
function abrirConfigurador(visita) {
  const v = (D.visitas || []).find(x => x.name === visita); const p = v?.producto && D.productos.find(x => x.item_code === v.producto);
  st.cfg = p && gruposCfg(p).length ? iniciarCfg(p.item_code, { visita }) : { visita, familia: p?.item_group };
  ir('configurador');
}
function reconfigurar(oferta) {
  const q = D.ofertas.find(x => x.name === oferta); let g = {}; try { g = JSON.parse(q.configuracion || '{}'); } catch {}
  const v = (D.visitas || []).find(x => x.oferta === oferta);
  st.cfg = { ...iniciarCfg(g.item), ...g, oferta, visita: v?.name, familia: D.productos.find(p => p.item_code === g.item)?.item_group };
  ir('configurador');
}
async function guardarCfg() {
  const c = st.cfg, it = c?.item && D.productos.find(p => p.item_code === c.item); if (!it) throw new Error('Elige un modelo');
  const v = (c.visita && (D.visitas || []).find(x => x.name === c.visita)) || (!c.oferta && c.cliente && (D.visitas || []).find(x => !x.oferta && x.estado !== 'Cancelada' && [x.nombre, x.cliente].some(n => n && norm(sinDemo(n)) === norm(sinDemo(c.cliente)))));
  const nombreCli = (v ? v.cliente || v.nombre : c.oferta ? (D.ofertas.find(x => x.name === c.oferta)?.party_name || '') : c.cliente || '').trim();
  if (!nombreCli) throw new Error('Indica el nombre del cliente');
  const L = lineasCfg(c);
  const items = L.map(l => ({ item_code: l.item_code, qty: 1, rate: l.importe, price_list_rate: l.importe,
    description: l.tipo === 'base' ? [it.item_name, ...l.detalle].map(esc).join('<br>') : esc(l.nombre) }));
  const configuracion = JSON.stringify({ item: c.item, sel: c.sel, val: c.val, imp: c.imp, dto: c.dto || 0 });
  let q;
  if (c.oferta) {
    const actual = await leer('Quotation', c.oferta);
    if (actual.docstatus !== 0) throw new Error('La oferta ya está validada: usa «Modificar (nueva versión)» y reconfigura la nueva versión');
    Object.assign(actual, { items, additional_discount_percentage: c.dto || 0, apply_discount_on: 'Net Total', configuracion });
    q = await call('frappe.client.save', { doc: actual });
  } else {
    const party = await asegurarCliente(nombreCli);
    const tax = await leer('Sales Taxes and Charges Template', CFG.impuestos).catch(() => null);
    const utm = await asegurarUTM(v?.utm_source ? { utm_source: v.utm_source, utm_campaign: v.utm_campaign } : {});
    const doc = { ...utm, doctype: 'Quotation', quotation_to: 'Customer', party_name: party, company: CFG.empresa, transaction_date: hoy, valid_till: iso(addD(HOY, 30)), selling_price_list: CFG.tarifa, currency: 'EUR', order_type: 'Sales',
      payment_terms_template: CFG.plantillaPagos, modalidad_oferta: 'Presencial', direccion_obra: v?.direccion || null, poblacion_obra: v?.poblacion || null, plazo_semanas: 6,
      additional_discount_percentage: c.dto || 0, apply_discount_on: 'Net Total', configuracion, items };
    if (tax) { doc.taxes_and_charges = tax.name; doc.taxes = tax.taxes.map(t => ({ charge_type: t.charge_type, account_head: t.account_head, description: t.description, rate: t.rate, cost_center: t.cost_center, included_in_print_rate: t.included_in_print_rate })); }
    q = await crear(doc);
    if (v) { await fijar('TV Visita', v.name, { oferta: q.name, cliente: party, estado: 'Realizada', producto: c.item, fecha: v.fecha && v.fecha <= ahoraHHMM() ? v.fecha : ahoraHHMM() });
      if (v.lead) await fijar('Lead', v.lead, { status: 'Quotation' }).catch(() => null); }
    else await crear({ doctype: 'TV Visita', estado: 'Realizada', origen: 'Manual', fecha: ahoraHHMM(), nombre: nombreCli, cliente: party, oferta: q.name, producto: c.item, resultado: 'Presupuesto hecho con el configurador en la visita.' });
  }
  st.cfg = null; await recargar();
  const vis = (D.visitas || []).find(x => x.oferta === q.name);
  if (vis) ir('expediente', { exp: vis.name }); else ir('ofertas', { oferta: q.name });
  toast(`Presupuesto ${q.name} guardado: revísalo, valídalo y fírmalo con el cliente`);
}
function vOpciones() {
  const fams = [...new Set((D.opciones || []).map(o => o.familia || ''))], F = st.famOpc ?? fams[0] ?? '';
  const os = (D.opciones || []).filter(o => (o.familia || '') === F).sort((a, b) => (a.orden || 0) - (b.orden || 0));
  const inp = (o, k, t = 'number', w = 90) => `<input data-opc="${esc(o.name)}" data-campo="${k}" type="${t}" value="${esc(o[k] ?? '')}" style="width:${w}px">`;
  const chk = (o, k) => `<input data-opc="${esc(o.name)}" data-campo="${k}" type="checkbox" ${o[k] ? 'checked' : ''} style="width:auto">`;
  return `<h1>Opciones del configurador</h1><p class="lead">Lo que el técnico puede elegir en la visita y lo que suma cada opción al precio del modelo. Los cambios se guardan en ERPNext al salir de cada casilla. El precio base de cada modelo está en el Catálogo.</p>
  <div class="bar"><select data-famopc style="max-width:260px">${fams.map(f => `<option value="${esc(f)}" ${f === F ? 'selected' : ''}>${esc(f || 'Todas las familias (obra y servicios)')}</option>`).join('')}</select><button class="pri" data-act="nueva-opcion">+ Opción</button><a class="btn" href="/desk/tv-opcion" target="_blank" rel="noopener">Ver en ERPNext ↗</a></div>
  <table><tr><th>Grupo</th><th>Opción</th><th>Modelos</th><th class="n">Precio €</th><th>× medida</th><th class="n">Incluido</th><th>Por defecto</th><th>Activa</th><th>Imagen</th></tr>
  ${os.map(o => `<tr><td>${esc(o.grupo)}<br><small style="color:var(--mut)">${esc(o.eleccion)}</small></td><td>${o.color ? `<span class="sw" style="background:${esc(o.color)}"></span>` : ''}${o.codigo ? esc(o.codigo) + ' · ' : ''}${esc(o.nombre)}${o.articulo ? `<br><small style="color:var(--mut)">línea ${esc(o.articulo)}</small>` : ''}</td><td><small>${esc(o.modelos || 'todos')}</small></td>
   <td class="n">${inp(o, 'precio')}</td><td><small>${esc(o.parametro || '—')}</small></td><td class="n">${o.parametro ? inp(o, 'incluido', 'number', 70) : ''}</td><td>${o.eleccion === 'Una' ? chk(o, 'defecto') : ''}</td><td>${chk(o, 'activo')}</td><td style="white-space:nowrap">${o.imagen ? `<a href="${esc(o.imagen)}" target="_blank" rel="noopener"><img src="${esc(o.imagen)}" alt="" style="width:44px;height:33px;object-fit:cover;border-radius:4px;vertical-align:middle"></a> ` : ''}<label class="lnk" style="cursor:pointer">${o.imagen ? 'Cambiar' : '+ Foto'}<input type="file" accept="image/*" data-opcimg="${esc(o.name)}" style="display:none"></label></td></tr>`).join('')}</table>`;
}
function formOpcion() {
  const grupos = [...new Set((D.opciones || []).map(o => o.grupo))];
  abrirCajon('Nueva opción del configurador', `
   <div class="dos"><label>Familia<select name="familia"><option value="">Todas</option>${CFG.familiasProducto.map(f => `<option ${f === st.famOpc ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></label><label>Modelos <small>códigos separados por comas; vacío = todos</small><input name="modelos"></label></div>
   <div class="dos"><label>Grupo<input name="grupo" required list="tv-gopc"><datalist id="tv-gopc">${grupos.map(g => `<option>${esc(g)}</option>`).join('')}</datalist></label><label>Elección<select name="eleccion"><option>Una</option><option>Varias</option><option>Automática</option></select></label></div>
   <div class="dos"><label>Nombre<input name="nombre" required></label><label>Código<input name="codigo"></label></div>
   <div class="dos"><label>Precio € sin IVA<input name="precio" type="number" step="10" value="0"></label><label>Color de muestra<input name="color" type="color" value="#cccccc"></label></div>
   <div class="dos"><label>Se multiplica por<select name="parametro"><option value="">—</option>${Object.keys(PASO_PARAM).map(k => `<option>${k}</option>`).join('')}</select></label><label>Incluido / valor inicial<input name="incluido" type="number" step="0.5" value="0"></label></div>
   <label class="chk"><input type="checkbox" name="sincolor" checked> Sin muestra de color</label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Crear</button>`,
  async f => { const d = Object.fromEntries(new FormData(f));
    await crear({ doctype: 'TV Opcion', familia: d.familia || null, modelos: d.modelos || null, grupo: d.grupo, eleccion: d.eleccion, nombre: d.nombre, codigo: d.codigo || null, precio: +d.precio || 0, color: f.sincolor.checked ? null : d.color, parametro: d.parametro || null, incluido: +d.incluido || 0, activo: 1, orden: (D.opciones || []).length + 1 });
    st.famOpc = d.familia || ''; await recargar(); toast('Opción creada'); });
}
// ---------------------------------------------------------------- FIRMA DE OFERTAS
const TIPOS_DOC = ['Contrato', 'Plano', 'Ficha técnica', 'Memoria técnica', 'Certificado', 'Otro'];
function resumenFirma(q) {
  // Lo que el cliente firma: oferta, obra, condiciones y documentos. Su huella SHA-256 identifica exactamente lo firmado.
  return { oferta: q.name, fecha: q.transaction_date, valida_hasta: q.valid_till, cliente: q.customer_name || q.party_name,
    obra: { direccion: q.direccion_obra || '', poblacion: q.poblacion_obra || '', plazo_semanas: q.plazo_semanas || null, inicio_previsto: q.inicio_previsto || null, modalidad: q.modalidad_oferta || '' },
    lineas: q.lineas.map(l => ({ codigo: l.item_code, producto: nomLinea(l), unidades: l.qty, descuento: l.discount_percentage || 0, importe: l.amount })),
    base: q.net_total, total_con_iva: q.grand_total, forma_pago: '50 % a la aceptación (Bizum o transferencia) · 40 % a la entrega del material · 10 % tras la revisión de la instalación',
    documentos: (q.documentos || []).map(d => ({ tipo: d.tipo, titulo: d.titulo || '', archivo: d.archivo || '', requiere_aceptacion: !!d.obligatorio })) };
}
async function huella(obj) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(obj))); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
const ESTADO_FIRMA = { 'Firmada': 'ok', 'Enviada para firma': '', 'Rechazada': 'red', 'Sin enviar': 'mut' };
function bloqueFirma(q) {
  const docs = q.documentos || [], firmada = q.estado_firma === 'Firmada', validada = q.docstatus === 1;
  const filasDocs = docs.length ? `<table><tr><th>Tipo</th><th>Documento</th><th>Aceptación</th><th></th></tr>${docs.map(d => `<tr><td>${esc(d.tipo)}</td><td>${d.archivo ? `<a href="${esc(d.archivo)}" target="_blank" rel="noopener">${esc(d.titulo || d.tipo)}</a>` : esc(d.titulo || '—')}</td><td>${d.obligatorio ? 'Requerida' : '—'}</td><td>${firmada ? '' : `<button class="lnk" data-quitardoc="${esc(d.name)}" data-q="${esc(q.name)}">Quitar</button>`}</td></tr>`).join('')}</table>`
    : '<p class="vacio" style="padding:6px 0">Sin documentos. Añade el contrato y la documentación técnica (planos, fichas, memoria) antes de firmar.</p>';
  return `<h3 style="margin-top:18px">Obra, documentación y firma <span class="tag ${ESTADO_FIRMA[q.estado_firma || 'Sin enviar'] ?? ''}">${esc(q.estado_firma || 'Sin enviar')}</span></h3>
   <p style="margin:4px 0">${q.modalidad_oferta ? `Oferta ${esc(q.modalidad_oferta.toLowerCase())} · ` : ''}${esc([q.direccion_obra, q.poblacion_obra].filter(Boolean).join(', ') || 'Obra sin dirección')}${q.plazo_semanas ? ` · plazo ${q.plazo_semanas} semanas` : ''}${q.inicio_previsto ? ` · inicio previsto ${fmt(q.inicio_previsto)}` : ''}</p>
   ${filasDocs}
   ${firmada ? `<div class="firmada"><div>${q.firma_imagen ? `<img src="${esc(q.firma_imagen)}" alt="Firma de ${esc(q.firmante_nombre || '')}">` : ''}</div><div>
      <b>Firmada por ${esc(q.firmante_nombre || '—')}</b>${q.firmante_dni ? ` · ${esc(q.firmante_dni)}` : ''}<br>${q.fecha_firma ? new Date(q.fecha_firma.replace(' ', 'T')).toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' }) : ''} · ${esc(q.metodo_firma || '')}
      ${q.pdf_firmado ? `<br><a href="${esc(q.pdf_firmado)}" target="_blank" rel="noopener">PDF firmado</a>` : ''}
      ${q.firma_huella ? `<br><small style="color:#666">Huella de lo firmado: <code>${esc(q.firma_huella.slice(0, 16))}…</code> <button class="lnk" data-verresumen="${esc(q.name)}">ver resumen firmado</button></small>` : ''}</div></div>`
    : `<div class="bar" style="margin-top:10px">${validada ? `<button data-adddoc="${esc(q.name)}">+ Contrato o documento</button><button class="pri" data-firmar="${esc(q.name)}">✍ Firmar ahora (presencial)</button><button data-firmaremota="${esc(q.name)}">🔗 ${q.estado_firma === 'Enviada para firma' ? 'Ver enlace de firma' : 'Enviar para firma remota'}</button><button data-pdffirmado="${esc(q.name)}">📄 Subir PDF firmado</button>` : `<button data-adddoc="${esc(q.name)}">+ Contrato o documento</button><span class="lead" style="margin:0;font-size:13px">Valida la oferta para poder firmarla.</span>`}</div>
      <p class="lead" style="font-size:12px;margin:6px 0 0">El cliente firma la oferta, el contrato y la documentación técnica de una vez: en presencial sobre la tableta, o en remoto con un enlace privado. Al firmar, se crea el pedido y el plan de producción.</p>`}`;
}
function formDocumento(nombre) {
  abrirCajon('Añadir documento a la oferta', `
   <div class="dos"><label>Tipo<select name="tipo">${TIPOS_DOC.map(t => `<option>${t}</option>`).join('')}</select></label><label>Título<input name="titulo" placeholder="Contrato de instalación, Plano de planta…"></label></div>
   <label>Archivo <small>PDF o imagen</small><input name="archivo" type="file" required></label>
   <label class="chk"><input type="checkbox" name="obligatorio" checked> El cliente debe aceptarlo al firmar</label>
   <p class="lead" style="margin:0;font-size:12px">Para la firma remota el documento se publica con un enlace difícil de adivinar, accesible a quien tenga el enlace.</p>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Añadir</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f)); const file = f.archivo.files[0]; if (!file) throw new Error('Elige un archivo');
    const url = await subirArchivo(file, 'Quotation', nombre, null, false);
    const q = await leer('Quotation', nombre);
    q.documentos = (q.documentos || []).concat([{ tipo: d.tipo, titulo: d.titulo || file.name, archivo: url, obligatorio: f.obligatorio.checked ? 1 : 0 }]);
    await call('frappe.client.save', { doc: q });
    await recargar(); toast('Documento añadido a la oferta');
  });
}
async function quitarDocumento(nombre, fila) {
  const q = await leer('Quotation', nombre); q.documentos = (q.documentos || []).filter(d => d.name !== fila);
  await call('frappe.client.save', { doc: q }); await recargar(); toast('Documento quitado');
}
function padFirma(canvas) {
  const ctx = canvas.getContext('2d'); let dibujando = false, trazos = 0;
  const ajustar = () => { const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; canvas.width = r.width * dpr; canvas.height = r.height * dpr; ctx.scale(dpr, dpr); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, r.width, r.height); };
  ajustar();
  const pos = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => { dibujando = true; trazos++; canvas.setPointerCapture(e.pointerId); const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); });
  canvas.addEventListener('pointermove', e => { if (!dibujando) return; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => canvas.addEventListener(ev, () => { dibujando = false; }));
  return { borrar: () => { trazos = 0; ajustar(); }, vacia: () => trazos === 0, png: () => canvas.toDataURL('image/png') };
}
function camposFirma(r, prefijo = '') {
  const hayContrato = r.documentos.some(d => d.tipo === 'Contrato'), hayTec = r.documentos.some(d => d.tipo !== 'Contrato');
  return `<div class="resumen-firma"><h3>${esc(r.cliente)} · Oferta ${esc(r.oferta)}</h3>
    <p style="margin:0 0 6px">${esc([r.obra.direccion, r.obra.poblacion].filter(Boolean).join(', '))}${r.obra.plazo_semanas ? ` · plazo ${r.obra.plazo_semanas} semanas` : ''}${r.obra.inicio_previsto ? ` · inicio ${fmt(r.obra.inicio_previsto)}` : ''}</p>
    <table><tr><th>Producto</th><th class="n">Ud.</th><th class="n">Importe</th></tr>${r.lineas.map(l => `<tr><td>${esc(l.producto)}${l.descuento ? ` <small>(−${l.descuento} %)</small>` : ''}</td><td class="n">${l.unidades}</td><td class="n">${eur(l.importe)}</td></tr>`).join('')}
    <tr><td colspan="2" class="n">Base</td><td class="n">${eur(r.base)}</td></tr><tr><td colspan="2" class="n"><b>Total con IVA</b></td><td class="n"><b>${eur(r.total_con_iva)}</b></td></tr></table>
    <p style="font-size:13px;margin:6px 0">Forma de pago: ${esc(r.forma_pago)}. Oferta válida hasta el ${fmt(r.valida_hasta, { day: 'numeric', month: 'long', year: 'numeric' })}.</p>
    ${r.documentos.length ? `<p style="margin:8px 0 4px"><b>Documentación</b></p><ul style="margin:0 0 0 18px;padding:0">${r.documentos.map(d => `<li>${esc(d.tipo)}: ${d.archivo ? `<a href="${esc(d.archivo)}" target="_blank" rel="noopener">${esc(d.titulo || d.tipo)}</a>` : esc(d.titulo)}</li>`).join('')}</ul>` : ''}</div>
   <label class="chk"><input type="checkbox" name="${prefijo}acepta_oferta" required> Acepto la oferta, el precio y la forma de pago</label>
   ${hayContrato ? `<label class="chk"><input type="checkbox" name="${prefijo}acepta_contrato" required> He leído y acepto el contrato</label>` : ''}
   ${hayTec ? `<label class="chk"><input type="checkbox" name="${prefijo}acepta_docs" required> He recibido y revisado la documentación técnica</label>` : ''}
   <div class="dos"><label>Nombre y apellidos del firmante<input name="${prefijo}nombre" required autocomplete="name"></label><label>DNI / NIF<input name="${prefijo}dni" required></label></div>
   <label>Firma <small>con el dedo o el ratón</small><canvas class="pad" aria-label="Recuadro de firma"></canvas></label>
   <div class="bar" style="margin:0"><button type="button" data-borrarfirma>Borrar firma</button></div>`;
}
async function aplicarFirma(nombre, datos) {
  // Guarda la firma en la oferta: imagen (privada), firmante, fecha, método, huella y resumen de lo firmado.
  const blob = await (await fetch(datos.png)).blob();
  const url = await subirArchivo(new File([blob], `firma-${nombre}.png`, { type: 'image/png' }), 'Quotation', nombre, 'firma_imagen', true);
  await fijar('Quotation', nombre, { estado_firma: 'Firmada', metodo_firma: datos.metodo, firmante_nombre: datos.nombre, firmante_dni: datos.dni, fecha_firma: datos.fecha, firma_imagen: url, firma_huella: datos.huella, firma_resumen: JSON.stringify(datos.resumen, null, 1) });
}
function formFirmaPresencial(nombre) {
  const q = D.ofertas.find(x => x.name === nombre), r = resumenFirma(q); let pad;
  abrirCajon('Firma de la oferta', camposFirma(r),
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Firmar</button>`,
  async f => {
    if (pad.vacia()) throw new Error('Falta la firma');
    const h = await huella(r);
    await aplicarFirma(nombre, { metodo: 'Presencial en tableta', nombre: f.nombre.value.trim(), dni: f.dni.value.trim().toUpperCase(), fecha: ahoraLocal(), png: pad.png(), huella: h, resumen: { ...r, aceptaciones: { oferta: true, contrato: !!f.acepta_contrato?.checked, documentacion: !!f.acepta_docs?.checked } } });
    await recargar(); st.oferta = nombre; ir('ofertas'); toast('Oferta firmada');
    setTimeout(() => aceptarOferta(nombre), 60);
  }, cajon => { cajon.classList.add('ancho'); pad = padFirma($('canvas.pad', cajon)); cajon.addEventListener('click', e => { if (e.target.matches('[data-borrarfirma]')) pad.borrar(); }); });
}
const ahoraLocal = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${iso(d)} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };
const RUTA_FIRMA = token => `firma/${token}`;
async function enviarFirmaRemota(nombre) {
  const q = D.ofertas.find(x => x.name === nombre); let token = q.firma_token;
  const r = resumenFirma(q);
  if (!token) { const a = new Uint8Array(18); crypto.getRandomValues(a); token = [...a].map(x => x.toString(16).padStart(2, '0')).join(''); }
  const datos = JSON.stringify({ token, oferta: q.name, resumen: r }).replace(/</g, '\\u003c').replace(/\{\{/g, '{ {').replace(/\{%/g, '{ %');
  const html = `<div style="padding:40px;font:16px sans-serif">Cargando la oferta…</div><script type="application/json" id="tv-firma-data">${datos}</script>`;
  const pTV = (await lista('Web Page', ['name'], [['route', 'in', ['operativa', 'tv']]], null, 1))[0];
  const jsTV = pTV ? (await leer('Web Page', pTV.name)).javascript : '';
  const loader = cargador(fijadaDe(jsTV), pruebasDe(jsTV));
  const ex = await lista('Web Page', ['name'], [['route', '=', RUTA_FIRMA(token)]], 'creation asc', 1);
  if (ex.length) await fijar('Web Page', ex[0].name, { main_section_html: html, published: 1 });
  else await crear({ doctype: 'Web Page', title: `Firma oferta ${q.name}`, route: RUTA_FIRMA(token), published: 1, content_type: 'HTML', full_width: 1, show_title: 0, main_section_html: html, javascript: loader, meta_title: 'Firma de oferta · TECNI-VALLÈS' });
  await fijar('Quotation', nombre, { firma_token: token, estado_firma: 'Enviada para firma', metodo_firma: 'Enlace remoto', modalidad_oferta: q.modalidad_oferta || 'Remota' });
  await recargar();
  const enlace = `${location.origin}/${RUTA_FIRMA(token)}`, texto = `Hola, aquí tienes la oferta ${q.name} de TECNI-VALLÈS con el contrato y la documentación técnica. Puedes revisarla y firmarla desde el móvil o el ordenador: ${enlace}`;
  abrirCajon('Enlace de firma', `
   <p class="lead" style="margin:0">Envía este enlace privado al cliente. Verá la oferta, el contrato y la documentación técnica y podrá firmar. Cuando firme, la firma se guarda en la oferta y se te propone crear el pedido.</p>
   <label>Enlace<textarea rows="2" readonly>${esc(enlace)}</textarea></label>
   <div class="bar"><a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(texto)}">WhatsApp</a><a class="btn" href="mailto:?subject=${encodeURIComponent('Firma de la oferta ' + q.name)}&body=${encodeURIComponent(texto)}">Email</a><a class="btn" href="${esc(enlace)}" target="_blank" rel="noopener">Abrir</a></div>`,
  `<button type="button" data-cerrar>Cerrar</button><button class="pri" type="submit">Copiar enlace</button>`,
  async () => { try { await navigator.clipboard.writeText(enlace); toast('Enlace copiado'); } catch { toast('Copia el enlace del recuadro', true); } });
}
function formPdfFirmado(nombre) {
  abrirCajon('Subir PDF firmado', `
   <p class="lead" style="margin:0">Para ofertas firmadas en papel: sube el PDF escaneado con la firma del cliente.</p>
   <div class="dos"><label>Firmado por<input name="nombre" required></label><label>DNI / NIF<input name="dni"></label></div>
   <label>Fecha de la firma<input name="fecha" type="date" value="${hoy}" required></label>
   <label>PDF firmado<input name="pdf" type="file" accept="application/pdf,image/*" required></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar</button>`,
  async f => {
    const q = D.ofertas.find(x => x.name === nombre), r = resumenFirma(q);
    const url = await subirArchivo(f.pdf.files[0], 'Quotation', nombre, 'pdf_firmado', true);
    await fijar('Quotation', nombre, { estado_firma: 'Firmada', metodo_firma: 'PDF firmado', firmante_nombre: f.nombre.value.trim(), firmante_dni: f.dni.value.trim().toUpperCase(), fecha_firma: f.fecha.value + ' 12:00:00', pdf_firmado: url, firma_huella: await huella(r), firma_resumen: JSON.stringify(r, null, 1) });
    await recargar(); toast('Oferta marcada como firmada'); setTimeout(() => aceptarOferta(nombre), 60);
  });
}
async function procesarFirmasRemotas() {
  // Firmas llegadas por enlace (formulario sin cuenta): se comprueban contra la oferta y se guardan en ella.
  let n = 0;
  for (const fr of (D.firmasPendientes || [])) {
    const q = D.ofertas.find(x => x.name === fr.oferta && x.firma_token && x.firma_token === fr.token);
    if (!q) continue;
    const completa = await leer('TV Firma', fr.name);
    const r = resumenFirma(q), h = await huella(r);
    await aplicarFirma(q.name, { metodo: 'Enlace remoto', nombre: fr.nombre, dni: (fr.dni || '').toUpperCase(), fecha: fr.creation.slice(0, 19), png: completa.firma_png, huella: fr.huella || h,
      resumen: { ...r, aceptaciones: { oferta: !!fr.acepta_oferta, contrato: !!fr.acepta_contrato, documentacion: !!fr.acepta_docs }, email_firmante: fr.email || '', navegador: fr.navegador || '', huella_coincide: !fr.huella || fr.huella === h } });
    await fijar('TV Firma', fr.name, { procesada: 1 });
    const pg = await lista('Web Page', ['name'], [['route', '=', RUTA_FIRMA(fr.token)]], 'creation asc', 1);
    if (pg.length) await fijar('Web Page', pg[0].name, { published: 0 });
    n++; toast(`Firma recibida: ${fr.nombre} ha firmado la oferta ${q.name}${fr.huella && fr.huella !== h ? ' (la oferta cambió después de enviarla: revisa)' : ''}`);
  }
  return n;
}
function verResumen(nombre) {
  leer('Quotation', nombre).then(q => abrirCajon('Resumen firmado', `<p class="lead" style="margin:0">Exactamente lo que firmó el cliente. Huella SHA-256:</p><code style="word-break:break-all">${esc(q.firma_huella || '')}</code><pre style="white-space:pre-wrap;font-size:12px;background:var(--soft);padding:10px">${esc(q.firma_resumen || '')}</pre>`, `<button type="button" data-cerrar>Cerrar</button>`, async () => {}));
}
// Página pública de firma remota (/firma/<token>)
function paginaFirma(root) {
  let datos = null; try { datos = JSON.parse(document.getElementById('tv-firma-data').textContent); } catch {}
  root.classList.add('comprador');
  if (!datos) { root.innerHTML = `<header class="top"><b>TECNI-VALLÈS</b></header><main id="tv-main"><h1>Enlace no válido</h1><p class="lead">Este enlace de firma ya se ha usado o no existe. Contacta con TECNI-VALLÈS.</p></main>`; return; }
  root.innerHTML = `<header class="top"><b>TECNI-VALLÈS</b><span class="lead" style="margin:0">Firma de oferta</span></header><main id="tv-main"><h1>Revisa y firma tu oferta</h1><p class="lead">Lee la oferta, el contrato y la documentación técnica. Al firmar aceptas las condiciones; recibirás la proforma del 50 % para empezar.</p><form id="tv-firma" novalidate>${camposFirma(datos.resumen)}<label>Email <small>para enviarte la copia</small><input name="email" type="email" autocomplete="email"></label><div class="bar"><button class="pri grande" type="submit">✍ Firmar oferta</button></div></form></main>`;
  const f = $('#tv-firma'), pad = padFirma($('canvas.pad', f));
  f.addEventListener('click', e => { if (e.target.matches('[data-borrarfirma]')) pad.borrar(); });
  f.addEventListener('submit', async e => {
    e.preventDefault(); if (!f.reportValidity()) return; if (pad.vacia()) return toast('Falta la firma', true);
    const b = $('button[type=submit]', f); b.disabled = true; b.textContent = 'Enviando…';
    try {
      await enviarFormularioWeb('firma-de-oferta-tecni-vallès', { doctype: 'TV Firma', token: datos.token, oferta: datos.oferta, nombre: f.nombre.value.trim(), dni: f.dni.value.trim(), email: f.email.value.trim(),
        acepta_oferta: f.acepta_oferta.checked ? 1 : 0, acepta_contrato: f.acepta_contrato?.checked ? 1 : 0, acepta_docs: f.acepta_docs?.checked ? 1 : 0, huella: await huella(datos.resumen), navegador: navigator.userAgent.slice(0, 140), firma_png: pad.png() });
      $('#tv-main').innerHTML = `<h1>¡Oferta firmada!</h1><p class="lead">Gracias, ${esc(f.nombre.value.trim())}. Hemos recibido tu firma de la oferta ${esc(datos.oferta)}. Te enviaremos la proforma del 50 % para empezar el proyecto.</p>`;
    } catch (err) { toast(err.message, true); b.disabled = false; b.textContent = '✍ Firmar oferta'; }
  });
}
async function enviarFormularioWeb(webForm, datos) {
  const body = new URLSearchParams({ web_form: webForm, data: JSON.stringify(datos) });
  const r = await fetch('/api/method/frappe.website.doctype.web_form.web_form.accept', { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'X-Frappe-CSRF-Token': csrf() }, body });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(errorTexto(j) || 'No se pudo enviar');
  return j.message;
}

function formOferta(previo = {}, nombre) {
  const q = nombre ? D.ofertas.find(x => x.name === nombre) : null;
  let lineas = q ? q.lineas.map(l => ({ item_code: l.item_code, qty: l.qty, dto: l.discount_percentage || 0 })) : (previo.lineas || []);
  if (!lineas.length) lineas = [{ item_code: '', qty: 1, dto: 0 }];
  const opts = sel => `<option value="">Elige producto…</option>${D.familias.map(f => `<optgroup label="${esc(f)}">${D.productos.filter(p => p.item_group === f && p.is_sales_item).map(p => `<option value="${esc(p.item_code)}" ${p.item_code === sel ? 'selected' : ''}>${esc(p.item_name)} · ${eur(p.precio)}</option>`).join('')}</optgroup>`).join('')}`;
  const filas = () => lineas.map((l, i) => `<div class="lin" data-i="${i}"><select name="it${i}" data-lin="item">${opts(l.item_code)}</select><input name="q${i}" type="number" min="1" step="1" value="${l.qty}" data-lin="qty" aria-label="Unidades"><input name="d${i}" type="number" min="0" max="100" step="0.5" value="${l.dto}" data-lin="dto" aria-label="Descuento %"><button type="button" data-quitar="${i}" aria-label="Quitar línea">×</button></div>`).join('');
  const totales = () => { const base = lineas.reduce((s, l) => { const p = D.productos.find(x => x.item_code === l.item_code); return s + (p ? p.precio * l.qty * (1 - l.dto / 100) : 0); }, 0); return `<span>Base</span><span>${eur(base)}</span><span>IVA 21 %</span><span>${eur(base * IVA)}</span><span><b>Total</b></span><b>${eur(base * (1 + IVA))}</b>`; };
  const cliente = q ? q.party_name : (previo.cliente || '');
  abrirCajon(q ? 'Editar oferta ' + q.name : 'Nueva oferta', `
   <label>Cliente <small>elige uno o escribe un nombre nuevo y se crea</small><input name="cliente" required list="tv-clientes" value="${esc(cliente)}" autocomplete="off"><datalist id="tv-clientes">${D.clientes.map(c => `<option value="${esc(c.name)}">`).join('')}</datalist></label>
   <div><div class="lin" style="font-size:12px;color:#666;font-weight:600"><span>Producto</span><span>Ud.</span><span>Dto. %</span><span></span></div><div id="tv-lineas">${filas()}</div>
   <button type="button" data-addlin style="margin-top:6px">+ Línea</button></div>
   <div class="dos"><label>Válida hasta<input name="valid_till" type="date" value="${q?.valid_till || iso(addD(HOY, 30))}"></label><label>Forma de pago<input value="50 % · 40 % · 10 %" disabled></label></div>
   ${(() => { const libres = (D.visitas || []).filter(v => !v.oferta && v.estado !== 'Cancelada' || v.name === previo.visita); const sugerida = previo.visita || (libres.find(v => norm(sinDemo(v.nombre)) === norm(sinDemo(cliente))) || {}).name || '';
     return q ? '' : `<label>Visita técnica de la que sale la oferta <small>toda oferta va ligada a una visita</small><select name="visita"><option value="">Sin visita previa (se registra como realizada hoy)</option>${libres.map(v => `<option value="${esc(v.name)}" ${v.name === sugerida ? 'selected' : ''}>${esc(sinDemo(v.nombre))} · ${esc(estadoVisita(v))}${v.fecha ? ' · ' + fmt(v.fecha) : ''} (${esc(v.name)})</option>`).join('')}</select></label>`; })()}
   <fieldset class="bomset"><legend>Obra</legend>
    <div class="dos"><label>Modalidad<select name="modalidad_oferta"><option ${(q?.modalidad_oferta || previo.modalidad) === 'Remota' ? '' : 'selected'}>Presencial</option><option ${(q?.modalidad_oferta || previo.modalidad) === 'Remota' ? 'selected' : ''}>Remota</option></select></label><label>Inicio previsto<input name="inicio_previsto" type="date" value="${esc(q?.inicio_previsto || '')}"></label></div>
    <div class="dos"><label>Dirección de la obra<input name="direccion_obra" value="${esc(q?.direccion_obra || previo.direccion || '')}"></label><label>Población<input name="poblacion_obra" value="${esc(q?.poblacion_obra || previo.poblacion || '')}"></label></div>
    <label>Plazo de ejecución (semanas)<input name="plazo_semanas" type="number" min="1" step="1" value="${q?.plazo_semanas || 6}"></label>
    <p class="lead" style="margin:0;font-size:12px">El contrato y la documentación técnica se adjuntan en la oferta, antes de enviarla a firmar.</p></fieldset>
   ${previo.solicitud ? '<p class="lead" style="margin:0;font-size:12px">El origen (canal y campaña) se copia de la solicitud.</p>' : `<label>Canal de captación <small>para el CAC; vacío = directo</small><input name="canal" list="tv-canales3" value="${esc(q?.utm_source || '')}" placeholder="google, meta, recomendación…"><datalist id="tv-canales3">${(D.canales || []).map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>`}
   <div class="tot" id="tv-tot">${totales()}</div>`,
  `<button type="button" data-cerrar>Cancelar</button><button type="submit" name="modo" value="borrador">Guardar borrador</button><button class="pri" type="submit" name="modo" value="validar">Guardar y validar</button>`,
  async (f, modo) => {
    const nombreCli = f.cliente.value.trim();
    const ls = lineas.filter(l => l.item_code && l.qty > 0);
    if (!ls.length) throw new Error('Añade al menos un producto');
    const party = await asegurarCliente(nombreCli);
    const tax = await leer('Sales Taxes and Charges Template', CFG.impuestos).catch(() => null);
    const sol = previo.solicitud ? D.solicitudes.find(y => y.name === previo.solicitud) : null;
    const utm = await asegurarUTM(sol || (f.canal && f.canal.value ? { utm_source: norm_canal(f.canal.value) } : (q ? { utm_source: q.utm_source, utm_medium: q.utm_medium, utm_campaign: q.utm_campaign } : {})));
    const obra = { modalidad_oferta: f.modalidad_oferta.value, direccion_obra: f.direccion_obra.value, poblacion_obra: f.poblacion_obra.value, plazo_semanas: +f.plazo_semanas.value || null, inicio_previsto: f.inicio_previsto.value || null };
    const doc = { ...utm, ...obra, doctype: 'Quotation', quotation_to: 'Customer', party_name: party, company: CFG.empresa, transaction_date: q?.transaction_date || hoy, valid_till: f.valid_till.value, selling_price_list: CFG.tarifa, currency: 'EUR', order_type: 'Sales',
      payment_terms_template: CFG.plantillaPagos,
      items: ls.map(l => ({ item_code: l.item_code, qty: +l.qty, discount_percentage: +l.dto || 0 })) };
    if (tax) { doc.taxes_and_charges = tax.name; doc.taxes = tax.taxes.map(t => ({ charge_type: t.charge_type, account_head: t.account_head, description: t.description, rate: t.rate, cost_center: t.cost_center, included_in_print_rate: t.included_in_print_rate })); }
    let guardada;
    if (q) { const actual = await leer('Quotation', q.name); Object.assign(actual, doc, { items: doc.items }); guardada = await call('frappe.client.save', { doc: actual }); }
    else guardada = await crear(doc);
    if (modo === 'validar') await validar(guardada);
    if (!q) {
      const vis = f.visita && f.visita.value;
      if (vis) { const v = D.visitas.find(x => x.name === vis); await fijar('TV Visita', vis, { oferta: guardada.name, cliente: party, ...(v && v.estado !== 'Realizada' ? { estado: 'Realizada', fecha: v.fecha || ahoraHHMM() } : {}) }); if (v?.lead) await fijar('Lead', v.lead, { status: 'Quotation' }).catch(() => null); }
      else await crear({ doctype: 'TV Visita', estado: 'Realizada', origen: sol ? 'Web' : 'Manual', fecha: ahoraHHMM(), nombre: nombreCli, cliente: party, oferta: guardada.name, solicitud: previo.solicitud || null, direccion: f.direccion_obra.value || null, poblacion: f.poblacion_obra.value || null, resultado: 'Registrada al preparar la oferta (sin visita previa en el sistema).', utm_source: utm.utm_source || null });
    }
    if (previo.solicitud) await fijar('TV Solicitud', previo.solicitud, { oferta: guardada.name, cliente: party, estado: previo.aceptar ? 'En curso' : 'Convertida' });
    st.oferta = guardada.name; await recargar(); ir('ofertas');
    if (previo.aceptar && modo === 'validar') setTimeout(() => aceptarOferta(guardada.name), 50);
    toast(`Oferta ${guardada.name} ${modo === 'validar' ? 'validada' : 'guardada'} en ERPNext`);
  }, cajon => {
    const repintar = () => { $('#tv-lineas', cajon).innerHTML = filas(); $('#tv-tot', cajon).innerHTML = totales(); };
    cajon.addEventListener('input', e => { const fila = e.target.closest('.lin[data-i]'); if (!fila || !e.target.dataset.lin) return; const l = lineas[+fila.dataset.i], k = e.target.dataset.lin;
      if (k === 'item') { l.item_code = e.target.value; const p = D.productos.find(x => x.item_code === l.item_code); l.dto = p?.descuento_catalogo || 0; repintar(); } else { l[k] = +e.target.value || 0; $('#tv-tot', cajon).innerHTML = totales(); } });
    cajon.addEventListener('click', e => { if (e.target.matches('[data-addlin]')) { lineas.push({ item_code: '', qty: 1, dto: 0 }); repintar(); } else if (e.target.dataset.quitar) { lineas.splice(+e.target.dataset.quitar, 1); if (!lineas.length) lineas.push({ item_code: '', qty: 1, dto: 0 }); repintar(); } });
  });
}
async function asegurarCliente(nombre) {
  const ex = D.clientes.find(c => c.name === nombre || norm(c.customer_name) === norm(nombre));
  if (ex) return ex.name;
  // Cliente que ya estaba en Onlevel (fichas en reserva, desactivadas): se reactiva y conserva su subcuenta 430.
  const res = (await lista('Customer', ['name', 'customer_name', 'customer_type', 'email_id', 'mobile_no'], [['disabled', '=', 1], ['customer_name', '=', nombre.trim()]], null, 1).catch(() => []))[0];
  if (res) { await fijar('Customer', res.name, { disabled: 0 }); D.clientes.push(res); toast(`${res.customer_name}: cliente de Onlevel reactivado con su subcuenta`); return res.name; }
  const ind = /^(fam[ií]lia|sr|sra|d\.|dña)\b/i.test(nombre);
  const c = await crear({ doctype: 'Customer', customer_name: nombre, customer_type: ind ? 'Individual' : 'Company', customer_group: ind ? 'Individual' : 'Commercial', territory: 'Spain' });
  D.clientes.push(c); return c.name;
}
function aceptarOferta(nombre) {
  const q = D.ofertas.find(x => x.name === nombre);
  abrirCajon('Oferta aceptada', `
   <p class="lead" style="margin:0">${esc(sinDemo(q.customer_name || q.party_name))} · ${esc(q.name)} · ${eur(q.grand_total)} con IVA</p>
   <p style="margin:0">Se creará en ERPNext:</p>
   <ul style="margin:0 0 4px 18px;padding:0"><li>el <b>pedido de venta</b> con cobros 50 % · 40 % · 10 %,</li><li>la <b>orden de cobro del anticipo</b> (transferencia).</li></ul>
   <p class="lead" style="margin:0;font-size:13px">La producción (proyecto, Gantt y pedidos de compra a ON LEVEL, albañil, pintor y montaje) se lanza al <b>validar el cobro del 50 %</b>.</p>
   <label>Fecha de entrega prevista<input type="date" name="fecha" required value="${iso(addD(HOY, 45))}" min="${hoy}"></label>
   <label class="chk"><input type="checkbox" name="reserva"> Es una <b>reserva</b>: aún no se pide al proveedor y el 50 % no es exigible hasta confirmar el pedido</label>
   <label>Aceptación del cliente <small>adjúntala después al pedido en ERPNext (email, WhatsApp o PDF firmado)</small><select name="via"><option>Email</option><option>WhatsApp</option><option>PDF firmado</option><option>Teléfono (confirmar por escrito)</option></select></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Crear pedido y plan</button>`,
  async f => {
    const fecha = f.fecha.value;
    // Si un intento anterior ya creó el pedido, no se duplica: solo se completa el plan.
    const previo = await lista('Sales Order Item', ['parent'], [['prevdoc_docname', '=', nombre], ['docstatus', '=', 1]], 'creation asc', 1, 'Sales Order');
    if (previo.length) {
      const soV = await leer('Sales Order', previo[0].parent);
      const plan = await crearPlan(soV);
      const sol = (D.solicitudes || []).find(x => x.oferta === nombre);
      if (sol) await fijar('TV Solicitud', sol.name, { pedido: soV.name, estado: 'Convertida' });
      st.oferta = nombre; await recargar(); ir('ofertas');
      return toast(`Pedido ${soV.name} ya existía · plan completado: ${plan.compras.length} pedido(s) de compra`);
    }
    const so = await call('erpnext.selling.doctype.quotation.quotation.make_sales_order', { source_name: nombre });
    so.delivery_date = fecha; so.transaction_date = hoy; (so.items || []).forEach(i => i.delivery_date = fecha);
    so.payment_terms_template = CFG.plantillaPagos; so.payment_schedule = [];
    if (f.reserva?.checked) so.reserva = 1;
    so.po_no = `Aceptación ${nombre} · ${f.via.value}`; so.po_date = hoy;
    if (q) ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach(k => { if (!so[k] && q[k]) so[k] = q[k]; });
    let soG; try { soG = await crear(so); } catch (e) { so.payment_terms_template = null; so.payment_schedule = []; soG = await crear(so); toast('Pedido creado sin plantilla 50/40/10: ' + e.message, true); }
    const soV = await validar(soG);
    const sol = (D.solicitudes || []).find(x => x.oferta === nombre);
    if (sol) await fijar('TV Solicitud', sol.name, { pedido: soV.name, estado: 'Convertida' });
    st.oferta = nombre; await recargar();
    const vis = (D.visitas || []).find(x => x.oferta === nombre); if (vis) ir('expediente', { exp: vis.name }); else ir('ofertas');
    toast(`Pedido ${soV.name} creado. Siguiente paso: registrar el cobro del 50 % por transferencia`);
  });
}
async function crearPlan(so) {
  const ex = await lista('Project', ['name'], [['sales_order', '=', so.name]], 'creation asc', 1);
  let proyecto = ex[0]?.name;
  if (!proyecto) {
    const prod = (so.items[0] || {}).item_name || 'Instalación';
    const p = await crear({ doctype: 'Project', project_name: `${prod} · ${so.customer_name || so.customer} · ${so.name}`, customer: so.customer, company: so.company, sales_order: so.name, expected_start_date: hoy, project_template: CFG.plantillaProyecto });
    proyecto = p.name;
  }
  const ya = await lista('Purchase Order', ['name'], [['project', '=', proyecto], ['docstatus', '<', 2]], 'creation asc', 50);
  if (ya.length) return { proyecto, compras: ya.map(x => x.name) };
  const qn = (so.items || []).map(i => i.prevdoc_docname).find(Boolean), qd = qn && await leer('Quotation', qn).catch(() => null);
  if (qd?.configuracion) return planDesdeCfg(so, proyecto, JSON.parse(qd.configuracion));
  // Plan de compra: la lista de materiales de cada producto, agrupada por proveedor (ON LEVEL, albañil, pintor, montaje…).
  // Sin lista de materiales, el equipo completo se pide a ON LEVEL con precio a confirmar.
  const porProv = {};
  const add = (prov, l) => (porProv[prov] = porProv[prov] || []).push(l);
  for (const i of so.items) {
    const p = D.productos.find(x => x.item_code === i.item_code);
    if (p?.bom?.lineas.length) p.bom.lineas.forEach(l => add(l.proveedor || CFG.proveedorFabrica, { item_code: l.item_code, qty: l.qty * i.qty, rate: l.rate || 0 }));
    else if (CFG.familiasProducto.includes(i.item_group)) add(CFG.proveedorFabrica, { item_code: i.item_code, qty: i.qty, rate: 0 });
    else if (/^TV-SRV-/.test(i.item_code)) {
      // Servicio vendido sin configurador: se encarga a la subcontrata habitual de esa partida, al coste de la opción equivalente del configurador.
      const pt = partidaDe(i.item_code, i.item_name), o = (D.opciones || []).find(x => x.proveedor && x.precio > 0 && partidaDe(x.articulo || x.articulo_compra || '', x.nombre) === pt && /obra|servicio/i.test(x.grupo || ''));
      if (o) add(o.proveedor, { item_code: i.item_code, qty: i.qty, rate: Math.round((i.amount || i.rate * i.qty) * (o.coste || 0) / o.precio / (i.qty || 1) * 100) / 100 });
    }
  }
  const compras = [];
  for (const [prov, ls] of Object.entries(porProv)) {
    const f = iso(addD(HOY, prov === CFG.proveedorFabrica ? 26 : 40));
    const po = await crear({ doctype: 'Purchase Order', supplier: prov, company: so.company, transaction_date: hoy, schedule_date: f, project: proyecto, buying_price_list: CFG.tarifaCostes, currency: 'EUR',
      items: ls.map(l => ({ item_code: l.item_code, qty: l.qty, rate: l.rate, schedule_date: f, project: proyecto, sales_order: so.name })) });
    compras.push(po.name);
  }
  return { proyecto, compras };
}

// Plan de compras desde la configuración vendida: el equipo (modelo + opciones de fábrica) a ON LEVEL y cada servicio a su subcontrata,
// al coste de cada opción. Así el presupuesto de coste de cada partida sale de lo que se vendió.
const PARTIDAS = ['Mano de obra propia', 'Equipo y fabricación', 'Montaje e instalación', 'Proyecto y licencias', 'Albañilería', 'Pintura', 'Instalación eléctrica', 'Desmontaje', 'Otros'];
function partidaDe(code, name = '') {
  // Por código de artículo (servicios TV-SRV-*, subcontratas OLQ-ALB / OLQ-MONT); el resto es equipo de fábrica.
  const c = String(code || '').toUpperCase(), n = norm(name);
  if (/^TV-SRV-(PROY|LIC)/.test(c)) return 'Proyecto y licencias';
  if (/^TV-SRV-ALB|^OLQ-ALB/.test(c) || /^(obra civil|albañil)/.test(n)) return 'Albañilería';
  if (/^TV-SRV-PINT/.test(c) || /^pintura/.test(n)) return 'Pintura';
  if (/^TV-SRV-ELEC/.test(c)) return 'Instalación eléctrica';
  if (/^TV-SRV-DESM/.test(c)) return 'Desmontaje';
  if (/^TV-SRV-MONT|^OLQ-MONT/.test(c) || /^(servicio de )?montaje/.test(n)) return 'Montaje e instalación';
  return 'Equipo y fabricación'; }
const FASE_PARTIDA = { 'Equipo y fabricación': [/fabricaci/i, '04 · Fabricación', 'Producción', 120], 'Albañilería': [/obra civil|alba/i, '06 · Obra civil y preparación del hueco', 'Montaje', 24], 'Pintura': [/pintur/i, '08b · Pintura y acabados', 'Montaje', 12],
  'Montaje e instalación': [/montaje (mec|del|e inst)/i, '08 · Montaje mecánico y eléctrico', 'Montaje', 32], 'Instalación eléctrica': [/^\d+\w? · Instalación eléctrica/i, '08c · Instalación eléctrica', 'Montaje', 8],
  'Proyecto y licencias': [/proyecto de arquitectura|licencia de obra/i, '00 · Proyecto de arquitectura y licencia de obras', 'Gestión', 40], 'Desmontaje': [/desmontaje/i, '05b · Desmontaje del equipo existente', 'Montaje', 8] };
async function planDesdeCfg(so, proyecto, c) {
  const it = D.productos.find(p => p.item_code === c.item); if (!it) return { proyecto, compras: [] };
  const coste = (await lista('Item Price', ['price_list_rate'], [['price_list', '=', CFG.tarifaCostes], ['item_code', '=', it.item_code]], null, 1))[0]?.price_list_rate || 0;
  let articuloFab = CFG.compraFamilia[it.item_group] || 'OLQ-ASC-FAB'; const fab = [`${it.item_name} (${it.item_code})`], porProv = {}; let costeFab = coste;
  const add = (prov, l) => (porProv[prov] = porProv[prov] || []).push(l);
  gruposCfg(it).forEach(g => g.ops.forEach(o => {
    if (g.eleccion !== 'Automática' && !(c.sel[g.nombre] || []).includes(o.name)) return;
    const q = o.parametro ? Math.max(0, (c.val[o.parametro] ?? o.incluido ?? 0) - (o.incluido || 0)) : 1;
    const venta = (c.imp?.[o.name] ?? o.precio ?? 0) * q, cst = o.precio ? Math.round(venta * (o.coste || 0) / o.precio) : (o.coste || 0) * q;
    if (o.articulo_compra) articuloFab = o.articulo_compra;
    if (!o.articulo) { if (g.eleccion !== 'Automática') fab.push(`${g.nombre}: ${o.codigo ? o.codigo + ' ' : ''}${o.nombre}`); else if (q) fab.push(`${o.nombre}: ${fmtN(c.val[o.parametro])}`); costeFab += cst; }
    else if (cst > 0) add(o.proveedor || CFG.proveedorFabrica, { item_code: o.articulo, qty: 1, rate: cst, description: o.nombre });
  }));
  add(CFG.proveedorFabrica, { item_code: articuloFab, qty: 1, rate: Math.round(costeFab), description: fab.join('<br>') });
  const fabTask = D.tareas.find(t => t.project === proyecto && /fabricaci/i.test(t.subject));
  const compras = [], porPartida = {};
  for (const [prov, ls] of Object.entries(porProv)) {
    const f = prov === CFG.proveedorFabrica ? (fabTask?.exp_end_date || iso(addD(HOY, 26))).slice(0, 10) : iso(addD(HOY, 40));
    const po = await crear({ doctype: 'Purchase Order', supplier: prov, company: so.company, transaction_date: hoy, schedule_date: f, project: proyecto, buying_price_list: CFG.tarifaCostes, currency: 'EUR',
      items: ls.map(l => ({ item_code: l.item_code, qty: l.qty, rate: l.rate, price_list_rate: l.rate, description: l.description, schedule_date: f, project: proyecto, sales_order: so.name })) });
    compras.push(po.name);
    ls.forEach(l => { const pt = partidaDe(l.item_code); porPartida[pt] = (porPartida[pt] || 0) + l.rate * l.qty; });
  }
  await presupuestarFases(proyecto, porPartida);
  return { proyecto, compras };
}
async function presupuestarFases(proyecto, porPartida) {
  const ts = await lista('Task', ['name', 'subject', 'type', 'exp_start_date', 'exp_end_date', 'expected_time'], [['project', '=', proyecto]], 'exp_start_date asc', 100);
  for (const [pt, importe] of Object.entries(porPartida)) {
    const [re, nombre, tipo, horas] = FASE_PARTIDA[pt] || []; if (!re) continue;
    let t = ts.find(x => re.test(x.subject));
    if (!t) { const ref = pt === 'Proyecto y licencias' ? null : ts.find(x => /montaje (mec|del)/i.test(x.subject)) || ts[ts.length - 1];
      const ini = ref ? (ref.exp_start_date || '').slice(0, 10) : hoy, fin = pt === 'Proyecto y licencias' ? masDias(hoy, 20) : (ref.exp_end_date || ref.exp_start_date || '').slice(0, 10);
      t = await crear({ doctype: 'Task', project: proyecto, subject: nombre, type: tipo, exp_start_date: ini, exp_end_date: fin, expected_time: horas, coste_previsto: Math.round(importe), status: 'Open' }); ts.push(t); continue; }
    await fijar('Task', t.name, { coste_previsto: Math.round(importe), ...(t.expected_time ? {} : { expected_time: horas }) });
  }
}
// Pedido a fábrica confirmado → ON LEVEL lo registra como pedido de venta y orden de fabricación en su empresa (mismo ERPNext).
async function crearOrdenFabrica(po) {
  if (po.supplier !== CFG.proveedorFabrica || po.pedido_fabrica) return null;
  const fecha = (po.schedule_date || iso(addD(HOY, 26))).slice(0, 10);
  const tax = await leer('Sales Taxes and Charges Template', CFG.olq.impuestos).catch(() => null);
  const so = { doctype: 'Sales Order', company: CFG.olq.empresa, customer: CFG.olq.cliente, transaction_date: hoy, delivery_date: fecha, po_no: po.name, po_date: hoy, selling_price_list: CFG.olq.tarifa, currency: 'EUR', set_warehouse: CFG.olq.fg, order_type: 'Sales',
    items: po.items.map(i => ({ item_code: i.item_code, qty: i.qty, rate: i.rate, price_list_rate: i.rate, delivery_date: fecha, warehouse: CFG.olq.fg, description: i.description })) };
  if (tax) { so.taxes_and_charges = tax.name; so.taxes = tax.taxes.map(t => ({ charge_type: t.charge_type, account_head: t.account_head, description: t.description, rate: t.rate, cost_center: t.cost_center })); }
  const sov = await validar(await crear(so));
  let wo = null; const i = po.items[0], proy = po.project;
  const bom = (await lista('BOM', ['name'], [['item', '=', i.item_code], ['company', '=', CFG.olq.empresa], ['is_default', '=', 1], ['docstatus', '=', 1]], null, 1))[0];
  const fab = D.tareas.find(t => t.project === proy && /fabricaci/i.test(t.subject));
  if (bom) { wo = await validar(await crear({ doctype: 'Work Order', company: CFG.olq.empresa, production_item: i.item_code, bom_no: bom.name, qty: i.qty, sales_order: sov.name, planned_start_date: ((fab?.exp_start_date || hoy).slice(0, 10)) + ' 08:00:00', expected_delivery_date: fecha,
    wip_warehouse: CFG.olq.wip, fg_warehouse: CFG.olq.fg, source_warehouse: CFG.olq.src, description: `${po.name} · ${proy} · ${(i.description || '').replace(/<br>/g, ' · ').slice(0, 300)}` })).catch(e => { console.warn('WO', e); return null; }); }
  await fijar('Purchase Order', po.name, { pedido_fabrica: sov.name, ...(wo ? { orden_fabricacion: wo.name } : {}) });
  if (fab && wo) await fijar('Task', fab.name, { orden_fabricacion: wo.name });
  return { so: sov.name, wo: wo?.name };
}
// Partes y órdenes de fábrica → horas reales, avance y estado de cada fase; compras y facturas → coste real de cada fase.
// Presupuesto de coste de la obra = los pedidos a proveedor del lanzamiento (la app los crea todos a la vez al lanzar la obra).
// Un pedido creado más tarde (trabajo no previsto) es coste real fuera de presupuesto: sale como desviación y, si supera el límite, como sobrecoste.
function lanzamientoObra(pr) { const fs = (pr.compras || []).filter(po => po.docstatus < 2 && po.creation && !po.fuera_presupuesto).map(po => Date.parse(String(po.creation).replace(' ', 'T'))).sort((a, b) => a - b); return fs[0] || null; }
const fueraDePresupuesto = (pr, po) => { if (po.fuera_presupuesto) return true; const l = lanzamientoObra(pr); return !!(l && po.creation && Date.parse(String(po.creation).replace(' ', 'T')) > l + 2 * 3600e3); };
function costesProyecto(pr) {
  // previsto = pedidos de compra del lanzamiento · comprometido = pedidos confirmados aún sin recibir ni facturar · real = recepciones y facturas confirmadas
  const r = {};
  const P = pt => (r[pt] = r[pt] || { previsto: 0, real: 0, cierre: 0, comprometido: 0, borrador: 0, fuera: 0, docs: [] });
  pr.compras.forEach(po => {
    const fuera = fueraDePresupuesto(pr, po);
    (po.lineas || []).forEach(l => { const x = P(partidaDe(l.item_code, l.item_name)); if (fuera) x.fuera += l.amount || 0; else x.previsto += l.amount || 0; });
    // Real = todas las facturas confirmadas (abonos en negativo) + lo recibido que aún no se ha facturado; igual que el libro mayor.
    const R = resumenFacturasPO(po), porPt = ls => ls.reduce((m, l) => { const pt = partidaDe(l.item_code, l.item_name); m[pt] = (m[pt] || 0) + (l.amount || 0); return m; }, {});
    const inv = porPt(R.ok.flatMap(f => f.lineas || [])), nr = porPt(R.nr.flatMap(f => f.lineas || [])), rec = porPt(po.lineasRec || []);
    const pts = new Set(), claves = [...new Set([...Object.keys(inv), ...Object.keys(rec)])];
    if (claves.length) { const hecho = {}; claves.forEach(pt => { const v = (inv[pt] || 0) + Math.max(0, (rec[pt] || 0) - (nr[pt] || 0)), x = P(pt); x.real += v; x.cierre += v; hecho[pt] = Math.max(nr[pt] || 0, rec[pt] || 0); pts.add(pt); });
      // Pedido aún abierto (recepción o factura parcial): lo que falta sigue comprometido y cuenta para el cierre, sin duplicar lo ya real.
      if (po.docstatus === 1 && !['Closed', 'Completed'].includes(po.status)) { const ped = {}; (po.lineas || []).forEach(l => { const pt = partidaDe(l.item_code, l.item_name); ped[pt] = (ped[pt] || 0) + (l.amount || 0); });
        Object.entries(ped).forEach(([pt, v]) => { const falta = v - (hecho[pt] || 0); if (falta > 0.5) { const x = P(pt); x.comprometido += falta; x.cierre += falta; pts.add(pt); } }); } }
    else (po.lineas || []).forEach(l => { const x = P(partidaDe(l.item_code, l.item_name)); x.cierre += l.amount || 0; if (po.docstatus === 1) x.comprometido += l.amount || 0; else x.borrador += l.amount || 0; pts.add(partidaDe(l.item_code, l.item_name)); });
    pts.forEach(pt => { const d = P(pt).docs; d.push(['Purchase Order', po.name]); (po.recepciones || []).forEach(n => d.push(['Purchase Receipt', n])); (po.facturas || []).forEach(f => d.push(['Purchase Invoice', f.name])); });
  });
  // Gasto directo: facturas de proveedor sin pedido imputadas a la obra. Confirmadas = real; en borrador solo cuentan para la previsión al cierre.
  (D.facturasProv || []).filter(f => !f.pedidoCompra && f.proyecto === pr.name && f.docstatus < 2).forEach(f => (f.lineas || []).filter(l => !l.project || l.project === pr.name).forEach(l => {
    const x = P(partidaDe(l.item_code, l.item_name)), v = l.amount || 0; if (f.docstatus === 1) x.real += v; else x.borrador += v; x.cierre += v; x.docs.push(['Purchase Invoice', f.name]); }));
  // Material de almacén entregado a la obra (no comprado para ella): su valor de salida es coste real.
  (pr.salidasMaterial || []).forEach(se => { const v = (se.lineas || []).filter(l => !ES_EQUIPO.test(l.item_code)).reduce((t, l) => t + (l.amount || 0), 0) || (se.lineas?.length ? 0 : se.total_outgoing_value || 0); if (!v) return;
    const x = P('Otros'); x.real += v; x.cierre += v; x.docs.push(['Stock Entry', se.name]); });
  return r;
}
async function sincronizarLeads() {
  // El estado del lead en ERPNext sigue al expediente: visita → Interesado, oferta → Presupuesto, pedido → Convertido (lead enlazado al cliente).
  let n = 0;
  for (const e of expedientes()) {
    const l = e.v.lead && D.leads.find(x => x.name === e.v.lead); if (!l || ['Do Not Contact', 'Converted'].includes(l.status)) continue;
    const quiere = e.so ? 'Converted' : e.etapa === 'Perdido' ? (e.q ? 'Lost Quotation' : null) : e.q ? 'Quotation' : ['Agendada', 'Realizada'].includes(e.v.estado) ? 'Interested' : null;
    if (!quiere || quiere === l.status) continue;
    if (quiere === 'Converted' && e.so.customer) await fijar('Customer', e.so.customer, { lead_name: l.name }).catch(() => null);
    await fijar('Lead', l.name, { status: quiere }).catch(() => null); n++;
  }
  return n;
}
async function sincronizarObras() {
  let n = 0;
  for (const pr of D.proyectos.filter(p => p.status !== 'Completed')) {
    const cs = costesProyecto(pr);
    for (const t of pr.tareas) {
      const c = {}, ps = (D.partes || []).filter(x => x.tarea === t.name), wo = t.orden_fabricacion && (D.ordenes || []).find(o => o.name === t.orden_fabricacion);
      const ptT = Object.entries(FASE_PARTIDA).find(([, v]) => v[0].test(t.subject))?.[0];
      // Con partes, las horas reales son las de los partes (el adicional facturado ya está en ellos); sin partes, previstas + adicional facturado.
      if (ps.length) { const h = ps.reduce((a, x) => a + (x.horas || 0), 0); if (Math.abs(h - (t.horas_reales || 0)) > 0.01) c.horas_reales = h;
        const av = Math.max(...ps.map(x => x.avance || 0)); if (av && av !== t.progress) c.progress = av; }
      const fin = ps.some(x => x.hito === 'Fin de producción') || wo?.status === 'Completed', ini = ps.length || ['In Process', 'Completed'].includes(wo?.status);
      if (fin && t.status !== 'Completed') { c.status = 'Completed'; c.progress = 100; } else if (ini && !fin && t.status === 'Open') c.status = 'Working';
      const pt = Object.entries(FASE_PARTIDA).find(([, v]) => v[0].test(t.subject))?.[0];
      if (puede('costes') && pt && cs[pt]?.real && Math.abs(cs[pt].real - (t.coste_real || 0)) > 0.5) c.coste_real = Math.round(cs[pt].real);
      if (Object.keys(c).length) { await fijar('Task', t.name, c).catch(() => null); n++; }
    }
  }
  return n;
}
function bloqueFabrica(t) {
  const wo = t.orden_fabricacion && (D.ordenes || []).find(o => o.name === t.orden_fabricacion), ps = (D.partes || []).filter(x => x.tarea === t.name);
  const EST = { 'Not Started': 'Sin empezar', 'In Process': 'En producción', 'Completed': 'Terminada', 'Stopped': 'Parada', 'Cancelled': 'Cancelada' };
  return `<fieldset class="bomset"><legend>${wo ? 'Fabricación en ON LEVEL' : 'Partes de trabajo'}</legend>
   ${wo ? `<p style="margin:0">Orden ${enlaceErp('work-order/' + encodeURIComponent(wo.name), wo.name)} · <b>${esc(EST[wo.status] || wo.status)}</b>${wo.actual_start_date ? ' · empezó ' + fmt(wo.actual_start_date) : ''} · prevista ${fmt(wo.planned_start_date)} → ${fmt(wo.expected_delivery_date)}</p>` : ''}
   ${ps.length ? `<table>${ps.map(x => `<tr><td>${fmt(x.fecha)}</td><td>${esc(x.hito || '')} ${esc(x.descripcion || '')}<br><small>${esc(x.operario || x.proveedor || '')}</small></td><td class="n">${x.horas || 0} h</td><td class="n">${x.avance || 0} %</td><td>${verPdf(x.adjunto)}</td></tr>`).join('')}
    <tr><td colspan="2" class="n">Total partes</td><td class="n"><b>${ps.reduce((a, x) => a + (x.horas || 0), 0)} h</b></td><td></td><td></td></tr></table>` : '<p class="lead" style="margin:0;font-size:12px">Sin partes todavía. ON LEVEL los registra en su ERPNext (TV Parte) o los apuntamos aquí.</p>'}
   <button type="button" data-parte="${esc(t.name)}">+ Parte de trabajo</button></fieldset>`;
}
function formParte(tid) {
  const t = D.tareas.find(x => x.name === tid), fab = !!t.orden_fabricacion || /fabricaci/i.test(t.subject);
  abrirCajon(`Parte · ${sinNum(t.subject)}`, `
   <div class="dos"><label>Fecha<input name="fecha" type="date" required value="${hoy}" max="${hoy}"></label><label>Hito<select name="hito"><option value="Avance">Avance</option><option>Inicio de producción</option><option>Fin de producción</option><option>Incidencia</option></select></label></div>
   ${fab ? `<div class="dos"><label>Proveedor<input name="quien" value="${esc(CFG.proveedorFabrica)}"></label><label>Operario<input name="operario"></label></div>`
     : `<label>Técnico <small>su coste por hora va al coste de la obra</small><select name="empleado" required><option value="">—</option>${(D.empleados || []).map(e => `<option value="${esc(e.name)}" ${norm(e.employee_name).startsWith(norm(t.tecnico || '-')) ? 'selected' : ''}>${esc(sinDemo(e.employee_name))}${puede('costes') && e.coste_hora ? ' · ' + eur(e.coste_hora) + '/h' : ''}</option>`).join('')}</select></label>`}
   <div class="dos"><label>Horas<input name="horas" type="number" step="0.5" min="0" value="8"></label><label>Avance de la fase %<input name="avance" type="number" min="0" max="100" value="${t.progress || 0}"></label></div>
   <label>Descripción<textarea name="descripcion" rows="3" required></textarea></label>
   <label>Foto o PDF <small>opcional</small><input name="pdf" type="file" accept="application/pdf,image/*"></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar parte</button>`,
  async f => { const d = Object.fromEntries(new FormData(f)); const prov = fab ? CFG.proveedorFabrica : null;
    const emp = !fab && (D.empleados || []).find(e => e.name === d.empleado);
    let ts = null;
    if (emp && +d.horas > 0) {
      const coste = emp.coste_hora || costeHoraMedio();
      ts = await validar(await crear({ doctype: 'Timesheet', company: CFG.empresa, employee: emp.name, parent_project: t.project, note: d.descripcion,
        time_logs: [{ activity_type: 'Trabajo en obra', from_time: d.fecha + ' 08:00:00', hours: +d.horas, to_time: d.fecha + ' ' + String(8 + Math.min(15, Math.ceil(+d.horas))).padStart(2, '0') + ':00:00', project: t.project, task: t.name, costing_rate: coste, is_billable: 0, description: d.descripcion }] })).catch(e => { toast('Parte guardado, pero no el parte de horas: ' + e.message, true); return null; });
    }
    const g = await crear({ doctype: 'TV Parte', empresa: fab ? CFG.olq.empresa : CFG.empresa, proveedor: prov, orden_fabricacion: t.orden_fabricacion || null, proyecto: t.project, tarea: t.name, fecha: d.fecha, operario: emp ? emp.employee_name : (d.operario || d.quien || null), empleado: emp ? emp.name : null, timesheet: ts?.name || null, horas: +d.horas || 0, avance: +d.avance || 0, hito: d.hito, descripcion: d.descripcion });
    if (f.pdf.files[0]) { const url = await subirArchivo(f.pdf.files[0], 'TV Parte', g.name, 'adjunto', true); await fijar('TV Parte', g.name, { adjunto: url }); }
    await recargar(); await sincronizarObras(); await recargar(); toast('Parte guardado: horas y avance actualizados en el Gantt'); });
}

// ---------------------------------------------------------------- GANTT
const TIPOS = ['Producción', 'Entrega', 'Montaje', 'Gestión'];
const TCLS = { 'Producción': 't-prod', 'Entrega': 't-ent', 'Montaje': 't-mon', 'Gestión': 't-ges' };
const ESTADOS = [['Open', 'Planificada'], ['Working', 'En curso'], ['Completed', 'Hecha'], ['Overdue', 'Retrasada']];
const estadoTxt = s => (ESTADOS.find(e => e[0] === s) || [s, s])[1];
function vGantt() {
  const ps = D.proyectos.filter(p => p.tareas.length && !['Completed'].includes(p.status));
  if (!ps.length) return `<h1>Gantt de compañía</h1><p class="vacio">No hay proyectos en curso. Se crean al aceptar una oferta.</p>`;
  const vis = t => st.tipo === 'Todo' || (t.type || 'Gestión') === st.tipo;
  const ts = ps.flatMap(p => p.tareas);
  const lo = addD(pd(ts.reduce((m, t) => t.exp_start_date < m ? t.exp_start_date : m, '9999')), -3);
  const hi = addD(pd(ts.reduce((m, t) => (t.exp_end_date || t.exp_start_date) > m ? (t.exp_end_date || t.exp_start_date) : m, '0000')), 3);
  const span = (hi - lo) / 864e5 + 1, x = s => ((pd(s) - lo) / 864e5) / span * 100;
  st.escalaGantt = { lo: iso(lo), span };
  const ticks = []; for (let d = new Date(lo); d <= hi; d = addD(d, 7)) ticks.push(iso(d));
  return `<h1>Gantt de compañía</h1><p class="lead"><b>Arrastra una barra</b> para moverla o <b>estira su borde derecho</b> para cambiar la duración; al retrasar una fase te propone mover las siguientes. Pulsa una barra para editar estado o responsable. Los cobros del 40 % y 10 % siguen a la entrega y a la revisión. Todo se guarda en ERPNext.</p>
  <div class="bar">${['Todo', ...TIPOS].map(t => `<button data-tipo="${t}" class="${st.tipo === t ? 'on' : ''}">${t === 'Todo' ? 'Todo' : `<span class="sw ${TCLS[t]}"></span>${t}`}</button>`).join('')}<button data-plantilla>Editar plantilla de producción</button><a class="btn" href="${erp('task/view/gantt')}" target="_blank" rel="noopener">Gantt en ERPNext ↗</a></div>
  <div class="scroll"><div class="gantt"><div class="grow" style="min-height:24px"><span></span><div class="gtr" style="height:24px">${ticks.map(t => `<span class="gtick" style="left:${x(t)}%">${fmt(t)}</span>`).join('')}</div></div>
  ${ps.map(p => `<div class="grow" id="g-${esc(p.name)}"><div class="glab"><b>${esc(sinDemo(p.customer))}</b><small>${enlaceErp('project/' + encodeURIComponent(p.name), p.name)} · ${esc(p.project_name.split(' · ')[0])}${p.compras.length ? ' · ' + p.compras.length + ' compra(s)' : ''} · <button class="lnk" data-nuevafase="${esc(p.name)}">+ fase</button></small></div>
   <div class="gtr">${p.tareas.filter(vis).map(t => { const fin = (t.exp_end_date || t.exp_start_date).slice(0, 10); return `<button class="gbar ${TCLS[t.type] || 't-ges'} ${t.status === 'Completed' ? 'done' : ''}" data-tarea="${esc(t.name)}" title="${esc(sinNum(t.subject))}${t.tecnico ? ' · ' + esc(t.tecnico) : ''}: ${fmt(t.exp_start_date)} – ${fmt(fin)} · ${estadoTxt(t.status)}" style="left:${x(t.exp_start_date)}%;width:${Math.max(.7, x(fin) - x(t.exp_start_date) + 100 / span)}%"></button>`; }).join('')}<span class="ghoy" style="left:${x(hoy)}%"></span></div></div>`).join('')}
  </div></div>
  <div class="bar" style="margin-top:12px;font-size:13px;color:#666">${TIPOS.map(t => `<span><span class="sw ${TCLS[t]}"></span>${t}</span>`).join('')}<span>Rayado: hecha · Línea roja: hoy</span></div>`;
}
function formTarea(id) {
  const t = D.tareas.find(x => x.name === id); if (!t) return;
  const p = D.proyectos.find(x => x.name === t.project);
  abrirCajon('Fase del plan', `
   <p class="lead" style="margin:0">${esc(sinDemo(p?.customer))} · ${enlaceErp('project/' + encodeURIComponent(t.project), t.project)} · ${enlaceErp('task/' + encodeURIComponent(t.name), t.name)}</p>
   <div class="dos"><label>Nombre de la fase<input name="subject" required value="${esc(t.subject)}"></label><label>Tipo<select name="type">${TIPOS.map(x => `<option ${t.type === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
   <div class="dos"><label>Inicio<input type="date" name="exp_start_date" value="${t.exp_start_date.slice(0, 10)}" required></label><label>Fin<input type="date" name="exp_end_date" value="${(t.exp_end_date || t.exp_start_date).slice(0, 10)}" required></label></div>
   <div class="dos"><label>Estado<select name="status">${ESTADOS.map(([k, v]) => `<option value="${k}" ${t.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
   <label>${t.type === 'Entrega' ? 'Transporte' : 'Técnico / responsable'}<input name="tecnico" value="${esc(t.tecnico || '')}" list="tv-tecs"><datalist id="tv-tecs">${[...new Set(D.tareas.map(x => x.tecnico).filter(Boolean))].map(x => `<option>${esc(x)}</option>`).join('')}</datalist></label></div>
   <fieldset class="bomset"><legend>Previsto y real</legend>
    <div class="dos"><label>Horas previstas<input name="expected_time" type="number" min="0" step="0.5" value="${t.expected_time || 0}"></label><label>Horas reales<input name="horas_reales" type="number" min="0" step="0.5" value="${t.horas_reales || 0}"></label></div>
    ${puede('costes') ? `<div class="dos"><label>Coste previsto (€)<input name="coste_previsto" type="number" min="0" step="1" value="${t.coste_previsto || 0}"></label><label>Coste real (€)<input name="coste_real" type="number" min="0" step="1" value="${t.coste_real || 0}"></label></div>
    <p class="lead" style="margin:0;font-size:12px">${desvTxt(t)}</p>` : ''}</fieldset>${bloqueFabrica(t)}`,
  `<button type="button" data-borrarfase="${esc(t.name)}" class="peligro">Eliminar fase</button><button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar en ERPNext</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f));
    if (d.exp_end_date < d.exp_start_date) throw new Error('La fecha de fin es anterior al inicio');
    await moverTarea(t, d.exp_start_date, d.exp_end_date, { subject: d.subject.trim(), type: d.type, status: d.status, tecnico: d.tecnico || null, progress: d.status === 'Completed' ? 100 : t.progress,
      expected_time: +d.expected_time || 0, horas_reales: +d.horas_reales || 0, ...(puede('costes') ? { coste_previsto: +d.coste_previsto || 0, coste_real: +d.coste_real || 0 } : {}) });
  });
}

function formNuevaFase(proyecto) {
  const p = D.proyectos.find(x => x.name === proyecto); if (!p) return;
  const ult = p.tareas.slice().sort((a, b) => (b.exp_end_date || '').localeCompare(a.exp_end_date || ''))[0];
  const ini = ult ? (ult.exp_end_date || ult.exp_start_date).slice(0, 10) : hoy;
  abrirCajon('Nueva fase', `
   <p class="lead" style="margin:0">${esc(sinDemo(p.customer))} · ${esc(p.name)}</p>
   <div class="dos"><label>Nombre<input name="subject" required placeholder="Revisión de la memoria técnica"></label><label>Tipo<select name="type">${TIPOS.map(x => `<option>${x}</option>`).join('')}</select></label></div>
   <div class="dos"><label>Inicio<input name="ini" type="date" required value="${ini}"></label><label>Fin<input name="fin" type="date" required value="${masDias(ini, 1)}"></label></div>
   <div class="dos"><label>Responsable<input name="tecnico" list="tv-tecs2"><datalist id="tv-tecs2">${[...new Set(D.tareas.map(x => x.tecnico).filter(Boolean))].map(x => `<option>${esc(x)}</option>`).join('')}</datalist></label><label>Horas previstas<input name="horas" type="number" min="0" step="0.5" value="0"></label></div>
   <label>Coste previsto (€)<input name="coste" type="number" min="0" step="1" value="0"></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Añadir fase</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f)); if (d.fin < d.ini) throw new Error('La fecha de fin es anterior al inicio');
    if (p.expected_start_date && d.ini < p.expected_start_date.slice(0, 10)) await fijar('Project', p.name, { expected_start_date: d.ini });
    await crear({ doctype: 'Task', project: p.name, subject: d.subject.trim(), type: d.type, exp_start_date: d.ini, exp_end_date: d.fin, tecnico: d.tecnico || null, expected_time: +d.horas || 0, coste_previsto: +d.coste || 0, status: 'Open' });
    await tras(p.name); toast('Fase añadida al plan');
  });
}
async function borrarFase(id, boton) {
  if (boton.dataset.confirmar !== '1') { boton.dataset.confirmar = '1'; boton.textContent = '¿Seguro? Pulsa otra vez'; return; }
  const t = D.tareas.find(x => x.name === id);
  if (t && (t.horas_reales || t.coste_real)) throw new Error('Esta fase ya tiene horas o costes reales: márcala como hecha en vez de eliminarla');
  await call('frappe.client.delete', { doctype: 'Task', name: id });
  cerrarCajon(); await tras(t?.project); toast('Fase eliminada del plan');
}
// Plantilla de producción: las fases que se crean en cada proyecto nuevo
async function cargarPlantilla() {
  const tpl = await leer('Project Template', CFG.plantillaProyecto);
  const ts = await lista('Task', ['name', 'subject', 'type', 'start', 'duration', 'expected_time'], [['name', 'in', tpl.tasks.map(t => t.task)]], 'start asc', 200);
  D.plantilla = { doc: tpl, fases: tpl.tasks.map(r => ts.find(t => t.name === r.task)).filter(Boolean).sort((a, b) => a.start - b.start || a.subject.localeCompare(b.subject)) };
}
function vPlantilla() {
  if (!D.plantilla) { cargarPlantilla().then(pintar).catch(e => { D.plantilla = { fases: [], error: e.message }; pintar(); }); return '<h1>Plantilla de producción</h1><p class="vacio">Cargando…</p>'; }
  const fs = D.plantilla.fases, fin = fs.reduce((m, t) => Math.max(m, (+t.start || 0) + (+t.duration || 0)), 0);
  return `<h1>Plantilla de producción</h1><p class="lead">Las fases con las que nace cada proyecto al firmar una oferta. Los cambios afectan a los proyectos <b>nuevos</b>; los que ya existen se editan en el Gantt. Día 0 = día de la firma. Duración total: <b>${fin} días</b>.</p>
  ${D.plantilla.error ? `<p class="aviso">${esc(D.plantilla.error)}</p>` : ''}
  <div class="bar"><button class="pri" data-act="fase-plantilla">+ Fase en la plantilla</button><button data-v="gantt">← Volver al Gantt</button></div>
  <div class="scroll"><table class="ctl-t"><tr><th>Fase</th><th>Tipo</th><th class="n">Empieza el día</th><th class="n">Dura (días)</th><th class="n">Horas previstas</th><th></th></tr>
  ${fs.map(t => `<tr><td><input class="pl" data-pl="subject" data-t="${esc(t.name)}" value="${esc(t.subject)}" style="min-width:260px"></td>
   <td><select class="pl" data-pl="type" data-t="${esc(t.name)}">${TIPOS.map(x => `<option ${t.type === x ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
   <td class="n"><input class="pl ctl" data-pl="start" data-t="${esc(t.name)}" type="number" min="0" step="1" value="${t.start || 0}"></td>
   <td class="n"><input class="pl ctl" data-pl="duration" data-t="${esc(t.name)}" type="number" min="0" step="1" value="${t.duration || 0}"></td>
   <td class="n"><input class="pl ctl" data-pl="expected_time" data-t="${esc(t.name)}" type="number" min="0" step="0.5" value="${t.expected_time || 0}"></td>
   <td><button class="lnk" data-quitarpl="${esc(t.name)}">Quitar</button></td></tr>`).join('')}</table></div>
  <div class="tl">${fs.map(t => `<div class="tl-f"><span class="tl-n">${esc(sinNum(t.subject))}</span><span class="tl-b ${TCLS[t.type] || 't-ges'}" style="margin-left:${fin ? (t.start / fin * 100) : 0}%;width:${fin ? Math.max(1, (t.duration || 0) / fin * 100) : 0}%"></span></div>`).join('')}</div>`;
}
function formFasePlantilla() {
  abrirCajon('Nueva fase en la plantilla', `
   <div class="dos"><label>Nombre<input name="subject" required placeholder="Revisión con el cliente"></label><label>Tipo<select name="type">${TIPOS.map(x => `<option>${x}</option>`).join('')}</select></label></div>
   <div class="dos"><label>Empieza el día <small>desde la firma</small><input name="start" type="number" min="0" step="1" value="0" required></label><label>Dura (días)<input name="duration" type="number" min="0" step="1" value="1" required></label></div>
   <label>Horas previstas<input name="expected_time" type="number" min="0" step="0.5" value="0"></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Añadir</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f));
    const t = await crear({ doctype: 'Task', subject: d.subject.trim(), type: d.type, is_template: 1, start: +d.start, duration: +d.duration, expected_time: +d.expected_time || 0 });
    const tpl = await leer('Project Template', CFG.plantillaProyecto); tpl.tasks.push({ task: t.name, subject: t.subject });
    await call('frappe.client.save', { doc: tpl }); D.plantilla = null; pintar(); toast('Fase añadida a la plantilla');
  });
}
async function quitarFasePlantilla(id) {
  const tpl = await leer('Project Template', CFG.plantillaProyecto); tpl.tasks = tpl.tasks.filter(r => r.task !== id);
  await call('frappe.client.save', { doc: tpl }); D.plantilla = null; pintar(); toast('Fase quitada de la plantilla');
}

// ---------------------------------------------------------------- PREVISTO VS REAL
const pct = (r, p) => p ? Math.round((r - p) / p * 100) : null;
function desvTxt(t) {
  const h = pct(t.horas_reales || 0, t.expected_time || 0), c = pct(t.coste_real || 0, t.coste_previsto || 0);
  if (!t.horas_reales && !t.coste_real) return 'Sin datos reales todavía.';
  return [t.horas_reales && t.expected_time ? `Horas: ${t.horas_reales} h de ${t.expected_time} h previstas (${h > 0 ? '+' : ''}${h} %)` : '', t.coste_real && t.coste_previsto ? `Coste: ${eur(t.coste_real)} de ${eur(t.coste_previsto)} (${c > 0 ? '+' : ''}${c} %)` : ''].filter(Boolean).join(' · ');
}
const claseDesv = v => v == null ? '' : v > 10 ? 'desv-mal' : v < -10 ? 'desv-bien' : '';
function celdaDesv(r, p, fmtv) { const v = pct(r, p); return `<td class="n ${r ? claseDesv(v) : ''}">${r && p ? `${v > 0 ? '+' : ''}${v} %` : '—'}</td>`; }
// Previsto vs real, en gráfico: por fase, por persona y por causa. Las horas reales salen de los partes (TV Parte);
// se apuntan con «Registrar horas» (obra → fase → persona → horas → incidencia), que enseña al momento cómo queda la fase.
const COL_DESV = v => v == null ? '#9aa4b2' : v > 25 ? '#c62828' : v > 10 ? '#e08e0b' : v < -10 ? '#2e7d32' : '#3d7bd9';
const TXT_DESV = v => v == null ? 'sin dato' : v > 25 ? 'muy desviada' : v > 10 ? 'algo desviada' : v < -10 ? 'por debajo' : 'en lo previsto';
// Barra bala: el trazo gris es lo previsto; la barra de color, lo real; la línea negra marca el 100 %.
function bala(real, prev, max, alto = 14, abierta = false) {
  const w = x => max ? Math.min(100, x / max * 100) : 0, v = abierta && real <= prev ? 0 : pct(real, prev);
  return `<div class="bala" style="height:${alto}px" title="${fmtN(real)} h reales de ${fmtN(prev)} h previstas"><span class="bala-p" style="width:${w(prev)}%"></span><span class="bala-r" style="width:${w(real)}%;background:${COL_DESV(real ? v : null)}"></span>${prev ? `<span class="bala-m" style="left:${w(prev)}%"></span>` : ''}</div>`;
}
const etiquetaDesv = (real, prev, abierta) => { const v = pct(real, prev), d = real - prev; if (abierta && real && prev && real <= prev) return `<b style="color:#3d7bd9">en curso</b> <small>quedan ${fmtN(prev - real)} h</small>`; return !real ? '<small style="color:var(--mut)">sin horas</small>' : !prev ? `<b>${fmtN(real)} h</b> <small>sin previsión</small>` : `<b style="color:${COL_DESV(v)}">${d > 0 ? '+' : ''}${fmtN(d)} h · ${v > 0 ? '+' : ''}${v} %</b>`; };
function vControl() {
  const M = st.ctlM || 'tarea', P = st.ctlP || '90', desde = P === 'todo' ? '0000' : masDias(hoy, -(+P));
  const ps = D.proyectos.filter(p => p.tareas.length && p.status !== 'Cancelled' && (!st.proyCtl || p.name === st.proyCtl));
  const partes = (D.partes || []).filter(x => f10(x.fecha) >= desde && (!st.proyCtl || x.proyecto === st.proyCtl) && (x.horas || 0) > 0);
  const tareas = ps.flatMap(p => p.tareas.map(t => ({ ...t, p }))).filter(t => (t.expected_time || 0) > 0 || (t.horas_reales || 0) > 0);
  // Una fase sin acabar solo cuenta si ya se ha pasado de lo previsto: si no, aún no se sabe cómo acabará.
  const cuenta = t => t.status === 'Completed' || (t.horas_reales || 0) > (t.expected_time || 0);
  const conReal = tareas.filter(t => t.horas_reales > 0 && cuenta(t)), hP = conReal.reduce((a, t) => a + (t.expected_time || 0), 0), hR = conReal.reduce((a, t) => a + t.horas_reales, 0), vG = pct(hR, hP);
  const desv = conReal.filter(t => pct(t.horas_reales, t.expected_time) > 10), muy = conReal.filter(t => pct(t.horas_reales, t.expected_time) > 25);
  const tab = (m, t) => `<button class="${M === m ? 'on' : ''}" data-ctlm="${m}">${t}</button>`;
  let cuerpo = '';
  if (M === 'tarea') {
    const xs = tareas.slice().sort((a, b) => ((pct(b.horas_reales, b.expected_time) ?? -999) - (pct(a.horas_reales, a.expected_time) ?? -999)));
    const max = Math.max(1, ...xs.map(t => Math.max(t.expected_time || 0, t.horas_reales || 0)));
    cuerpo = xs.length ? `<div class="ctl-lista">${xs.map(t => { const pp = (D.partes || []).filter(x => x.tarea === t.name), quien = [...new Set(pp.map(x => x.montador || x.operario).filter(Boolean))], causas = pp.filter(x => x.causa);
      return `<div class="ctl-fila"><div class="ctl-nom"><button class="lnk" data-tarea="${esc(t.name)}"><b>${esc(sinNum(t.subject))}</b></button><small>${esc(sinDemo(t.p.customer || t.p.name))}${quien.length ? ' · ' + esc(quien.join(', ')) : t.tecnico ? ' · ' + esc(t.tecnico) : ''}</small></div>
        <div class="ctl-bar">${bala(t.horas_reales || 0, t.expected_time || 0, Math.max(t.horas_reales || 0, t.expected_time || 0) * 1.15 || max, 14, !cuenta(t))}<small>${fmtN(t.horas_reales || 0)} de ${fmtN(t.expected_time || 0)} h${causas.length ? ` · <span style="color:var(--red)">⚠ ${esc([...new Set(causas.map(x => x.causa))].join(', '))}</span>` : ''}</small></div>
        <div class="ctl-val">${etiquetaDesv(t.horas_reales || 0, t.expected_time || 0, !cuenta(t))}</div><div><button data-horas="${esc(t.name)}" title="Apuntar horas en esta fase">+ Horas</button></div></div>`; }).join('')}</div>` : '<p class="vacio">No hay fases con horas previstas.</p>';
  } else if (M === 'persona') {
    const per = {}; partes.forEach(x => { const n = x.montador || x.operario || 'Sin nombre', o = per[n] = per[n] || { n, h: 0, inc: 0, dias: {}, tar: new Set(), obras: {} }; o.h += x.horas; if (x.causa) o.inc++; o.dias[f10(x.fecha)] = (o.dias[f10(x.fecha)] || 0) + x.horas; if (x.tarea) o.tar.add(x.tarea); const ob = sinDemo(D.proyectos.find(p => p.name === x.proyecto)?.customer || x.proyecto || '—'); o.obras[ob] = (o.obras[ob] || 0) + x.horas; });
    const todasT = D.proyectos.flatMap(p => p.tareas);
    const xs = Object.values(per).map(o => { const ts = [...o.tar].map(n => todasT.find(t => t.name === n)).filter(t => t && t.expected_time && t.horas_reales && (t.status === 'Completed' || t.horas_reales > t.expected_time)), prev = ts.reduce((a, t) => a + t.expected_time, 0), real = ts.reduce((a, t) => a + t.horas_reales, 0); return { ...o, prev, real, v: pct(real, prev), nt: ts.length }; }).sort((a, b) => b.h - a.h);
    const maxH = Math.max(1, ...xs.map(o => o.h)), dias = [...Array(14)].map((_, i) => masDias(hoy, i - 13)), maxD = Math.max(8, ...xs.flatMap(o => Object.values(o.dias)));
    const COLS = ['#3d7bd9', '#7b5ea7', '#2a9d8f', '#e9a03b', '#d1495b', '#6c757d'];
    cuerpo = xs.length ? `<div class="ctl-per">${xs.map(o => { const obras = Object.entries(o.obras).sort((a, b) => b[1] - a[1]);
      return `<div class="box ctl-pcard"><div class="bar" style="margin:0;justify-content:space-between"><b style="font-size:16px">${esc(o.n)}</b><span class="tag" style="background:${COL_DESV(o.v)};color:#fff">${o.v == null ? 'sin previsión' : (o.v > 0 ? '+' : '') + o.v + ' % en sus fases'}</span></div>
        <div class="ctl-kp"><span><b>${fmtN(o.h)} h</b><small>apuntadas</small></span><span><b>${o.nt}</b><small>fases cerradas o pasadas</small></span><span><b ${o.inc ? 'style="color:var(--red)"' : ''}>${o.inc}</b><small>incidencias</small></span></div>
        <small style="color:var(--mut)">Horas por obra</small><div class="ctl-stack" style="width:${Math.max(8, o.h / maxH * 100)}%">${obras.map(([ob, h], i) => `<span style="flex:${h};background:${COLS[i % COLS.length]}" title="${esc(ob)}: ${fmtN(h)} h"></span>`).join('')}</div>
        <div class="ctl-ley">${obras.slice(0, 4).map(([ob, h], i) => `<span><i style="background:${COLS[i % COLS.length]}"></i>${esc(ob)} ${fmtN(h)} h</span>`).join('')}</div>
        <small style="color:var(--mut)">Últimos 14 días <span style="color:#e08e0b">■</span> más de 8 h</small><div class="ctl-dias">${dias.map(d => { const h = o.dias[d] || 0; return `<span title="${fmt(d)}: ${fmtN(h)} h" style="height:${h ? Math.max(8, h / maxD * 100) : 3}%;background:${h > 8 ? '#e08e0b' : h ? '#3d7bd9' : 'var(--rule)'}"></span>`; }).join('')}</div>
        ${o.prev ? `<small style="color:var(--mut)">Sus fases: previsto frente a real</small>${bala(o.real, o.prev, Math.max(o.real, o.prev))}<small>${fmtN(o.real)} h reales de ${fmtN(o.prev)} h previstas</small>` : ''}</div>`; }).join('')}</div>` : '<p class="vacio">Nadie ha apuntado horas en este periodo. Usa «Registrar horas».</p>';
  } else if (M === 'mat') {
    // Materiales por unidades: lo pedido para la obra frente a lo recibido y a lo que ha salido del almacén hacia ella.
    if (!D.stock) cargarStock().then(pintar).catch(() => { D.stock = []; });
    const esStock = c => !D.stock || !D.stock.length || D.stock.some(i => i.item_code === c); // solo artículos con stock: los servicios no se reciben ni se entregan
    const obras = ps.filter(p => (p.compras || []).length || (p.salidasMaterial || []).length || p.entrega);
    const bloques = obras.map(p => { const m = {}, it = (c, n) => m[c] = m[c] || { c, n, ped: 0, rec: 0, ent: 0, u: '' };
      (p.compras || []).filter(po => po.docstatus === 1).forEach(po => { (po.lineas || []).forEach(l => { const x = it(l.item_code, l.item_name); x.ped += l.qty || 0; x.u = l.uom || x.u; }); (po.lineasRec || []).forEach(l => { it(l.item_code, l.item_name).rec += l.qty || 0; }); });
      [p.entrega, ...(p.salidasMaterial || [])].filter(Boolean).forEach(se => (se.lineas || []).forEach(l => { const x = it(l.item_code, l.item_name); x.ent += l.qty || 0; x.u = x.u || l.uom; }));
      const xs = Object.values(m).filter(x => (x.ped || x.ent) && esStock(x.c));
      return { p, xs, extra: xs.filter(x => x.ent > x.ped + 0.001), falta: xs.filter(x => x.ped && x.rec < x.ped - 0.001) }; }).filter(b => b.xs.length)
      .sort((a, b) => b.extra.length - a.extra.length || b.falta.length - a.falta.length);
    cuerpo = bloques.length ? bloques.map(({ p, xs, extra, falta }) => `<details class="sec" ${extra.length ? 'open' : ''}><summary><b>${esc(sinDemo(p.customer || p.name))}</b> <small style="color:var(--mut)">${xs.length} artículo(s)${extra.length ? ` · <span style="color:var(--red)">${extra.length} con más consumo del pedido</span>` : ''}${falta.length ? ` · ${falta.length} sin recibir del todo` : ''}</small></summary>
      <div class="ctl-lista">${xs.map(x => { const ref = Math.max(x.ped, x.rec, x.ent, 1) * 1.15; return `<div class="ctl-fila" style="grid-template-columns:minmax(150px,1.3fr) 3fr minmax(140px,auto)"><div class="ctl-nom"><b>${esc(x.n || x.c)}</b><small>${esc(x.c)}</small></div>
        <div class="ctl-bar">${bala(x.ent || x.rec, x.ped, ref)}<small>pedido ${fmtN(x.ped)} · recibido ${fmtN(x.rec)} · entregado en obra ${fmtN(x.ent)} ${esc(x.u || '')}</small></div>
        <div class="ctl-val">${x.ent > x.ped + 0.001 ? `<b style="color:var(--red)">+${fmtN(x.ent - x.ped)} ${esc(x.u || 'ud.')} de más</b>` : x.ped && x.rec < x.ped - 0.001 ? `<b style="color:#e08e0b">faltan ${fmtN(x.ped - x.rec)} por recibir</b>` : x.rec > x.ent + 0.001 ? `<b style="color:var(--mut)">${fmtN(x.rec - x.ent)} en almacén por entregar</b>` : '<b style="color:#3d7bd9">cuadra</b>'}</div></div>`; }).join('')}</div></details>`).join('')
      + '<p class="lead" style="font-size:13px">Pedido: unidades de los pedidos a proveedor de la obra. Recibido: lo que ha llegado. Entregado en obra: lo que ha salido del almacén hacia la obra (equipo y material de stock). En euros está en Rentabilidad → Costes teóricos vs reales.</p>'
      : '<p class="vacio">Ninguna obra con pedidos o salidas de material en este filtro.</p>';
  } else if (M === 'desp') {
    // Desplazamientos por obra: lo previsto (días de obra × km de la obra × tarifa + dietas previstas) frente a lo apuntado en los partes.
    const po = {}; partes.forEach(x => { const k = x.proyecto || '—', o = po[k] = po[k] || { k, km: 0, vh: 0, die: 0, pea: 0, dias: new Set(), quien: {} }; o.km += x.km || 0; o.vh += x.viaje_horas || 0; o.die += x.dietas || 0; o.pea += x.peajes || 0; if (x.km || x.viaje_horas) o.dias.add(f10(x.fecha)); const q = x.montador || x.operario || '—'; o.quien[q] = (o.quien[q] || 0) + costeDesp(x); });
    const filas = Object.values(po).filter(o => o.km || o.vh || o.die || o.pea).map(o => { const p = D.proyectos.find(x => x.name === o.k), dPrev = p ? Math.max(1, Math.ceil(p.tareas.filter(t => /montaje/i.test(t.subject)).reduce((a, t) => a + (t.expected_time || 0), 0) / 8)) : 0;
      const real = o.km * tarifaKm() + o.vh * costeHoraMedio() + o.die + o.pea, prev = p?.km_obra ? dPrev * (p.km_obra * tarifaKm() + dietaDia()) : 0; return { ...o, p, real, prev, dPrev }; }).sort((a, b) => b.real - a.real);
    const max = Math.max(1, ...filas.map(o => Math.max(o.real, o.prev)));
    const sinKm = D.proyectos.filter(p => p.status === 'Open' && p.tareas.length && !p.km_obra && !p.sin_montaje).length;
    cuerpo = `${filas.length ? `<div class="ctl-lista">${filas.map(o => `<div class="ctl-fila"><div class="ctl-nom"><b>${esc(sinDemo(o.p?.customer || o.k))}</b><small>${fmtN(o.km)} km · ${fmtN(o.vh)} h de viaje · ${o.dias.size} día(s)${o.die ? ' · dietas ' + eur(o.die) : ''}${o.pea ? ' · peajes ' + eur(o.pea) : ''}</small></div>
      <div class="ctl-bar">${bala(o.real, o.prev, Math.max(o.real, o.prev) * 1.15 || max)}<small>${eur(o.real)} reales${o.prev ? ` de ${eur(o.prev)} previstos (${o.dPrev} días × ${fmtN(o.p.km_obra)} km)` : ' · sin previsión: falta la distancia de la obra'} · ${Object.entries(o.quien).map(([q, v]) => `${esc(q)} ${eur(v)}`).join(', ')}</small></div>
      <div class="ctl-val">${etiquetaDesv(o.real, o.prev)}</div><div></div></div>`).join('')}</div>` : '<p class="vacio">Nadie ha apuntado desplazamientos en este periodo. Se apuntan en el parte («Desplazamiento») o en «Registrar horas».</p>'}
    <p class="lead" style="font-size:13px">Coste = km × ${eur(tarifaKm())} + horas de viaje × ${eur(costeHoraMedio())}/h + dietas + peajes.${puede('ajustes') ? ` Tarifa por km <input data-ajnum="tarifa_km" type="number" min="0" step="0.01" value="${tarifaKm()}" style="width:70px"> € · dieta prevista por día <input data-ajnum="dieta_dia" type="number" min="0" step="1" value="${dietaDia()}" style="width:60px"> €.` : ''}${sinKm ? ` <b>${sinKm} obra(s) abiertas sin distancia</b>: se guarda la primera vez que alguien apunta los km.` : ''} Es un análisis de gestión: el gasto contable (tickets de peajes, dietas, combustible) entra por sus facturas.</p>`;
  } else {
    const cs = {}; partes.filter(x => x.causa).forEach(x => { const c = cs[x.causa] = cs[x.causa] || { c: x.causa, n: 0, h: 0, obras: new Set() }; c.n++; c.h += x.horas || 0; c.obras.add(sinDemo(D.proyectos.find(p => p.name === x.proyecto)?.customer || x.proyecto)); });
    const ret = D.proyectos.flatMap(p => p.tareas.filter(t => t.causa_retraso).map(t => t.causa_retraso)); ret.forEach(c => { (cs[c] = cs[c] || { c, n: 0, h: 0, obras: new Set() }).n++; });
    const xs = Object.values(cs).sort((a, b) => b.n - a.n), max = Math.max(1, ...xs.map(c => c.n));
    cuerpo = xs.length ? `<div class="ctl-lista">${xs.map(c => `<div class="ctl-fila" style="grid-template-columns:minmax(160px,1.2fr) 3fr auto"><div class="ctl-nom"><b>${esc(c.c)}</b><small>${esc([...c.obras].filter(Boolean).slice(0, 3).join(', '))}</small></div><div class="ctl-bar"><div class="bala" style="height:16px"><span class="bala-r" style="width:${c.n / max * 100}%;background:#c62828"></span></div></div><div class="ctl-val"><b>${c.n}</b> <small>vez/veces${c.h ? ` · ${fmtN(c.h)} h` : ''}</small></div></div>`).join('')}</div>
      <p class="lead" style="font-size:13px">Las causas salen de las incidencias de los partes y de los montajes que acabaron tarde. La lista se cambia en Ajustes → Montadores y parámetros.</p>` : '<p class="vacio">Sin incidencias en este periodo.</p>';
  }
  return `<div class="bar" style="margin:0"><h1 style="margin:0">Previsto vs real</h1><button class="pri" data-horas="" style="margin-left:auto">+ Registrar horas</button></div>
  <p class="lead">Cada fase tiene unas horas previstas; los partes dicen las reales. Gris: lo previsto · color: lo real (azul en lo previsto o en curso, naranja +10 %, rojo +25 %, verde: acabó por debajo). Una fase sin acabar solo cuenta como desviada cuando ya se ha pasado.</p>
  <div class="kpis"><div class="kpi"><small>Desviación global</small><b style="color:${COL_DESV(vG)}">${vG == null ? '—' : (vG > 0 ? '+' : '') + vG + ' %'}</b><span>${fmtN(hR)} h reales de ${fmtN(hP)} h previstas</span></div>
   <div class="kpi"><small>Fases desviadas</small><b ${desv.length ? 'style="color:#e08e0b"' : ''}>${desv.length} <small style="font-size:14px">de ${conReal.length}</small></b><span>${muy.length} muy desviada(s), más del 25 %</span></div>
   <div class="kpi"><small>Horas apuntadas</small><b>${fmtN(partes.reduce((a, x) => a + x.horas, 0))} h</b><span>${partes.length} partes · ${P === 'todo' ? 'todo' : 'últimos ' + P + ' días'}</span></div>
   <div class="kpi"><small>Incidencias</small><b ${partes.some(x => x.causa) ? 'style="color:var(--red)"' : ''}>${partes.filter(x => x.causa).length}</b><span>en los partes</span></div></div>
  <div class="bar" style="margin-top:12px"><div class="tabs" style="margin:0">${tab('tarea', 'Por fase')}${tab('persona', 'Por persona')}${tab('causa', 'Por causa')}${tab('desp', 'Desplazamientos')}${tab('mat', 'Materiales')}</div>
   <select data-proyctl style="max-width:280px;margin-left:auto"><option value="">Todas las obras</option>${D.proyectos.filter(p => p.tareas.length).map(p => `<option value="${esc(p.name)}" ${st.proyCtl === p.name ? 'selected' : ''}>${esc(sinDemo(p.customer))} · ${esc(p.name)}</option>`).join('')}</select>
   <select data-ctlp>${[['30', 'Último mes'], ['90', 'Últimos 3 meses'], ['365', 'Último año'], ['todo', 'Todo']].map(([v, t]) => `<option value="${v}" ${P === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
  ${cuerpo}`;
}
// Registrar horas: todo con toques grandes (sirve en el móvil). Muestra cómo queda la fase antes de guardar y pide la causa si se pasa.
function formHoras(tid) {
  const t0 = tid && D.proyectos.flatMap(p => p.tareas).find(x => x.name === tid);
  const obras = D.proyectos.filter(p => p.status === 'Open' && p.tareas.length);
  const s = { obra: t0?.project || st.proyCtl || '', tarea: t0?.name || '', quien: t0?.tecnico || yoMontador()?.nombre || '', horas: 0 };
  const chips = (k, xs, cls = '') => `<div class="chips ${cls}">${xs.map(([v, txt]) => `<button type="button" class="chip ${s[k] === v ? 'on' : ''}" data-hsel="${k}" data-hval="${esc(v)}">${txt}</button>`).join('')}</div>`;
  const pinta = () => {
    const p = D.proyectos.find(x => x.name === s.obra), t = p?.tareas.find(x => x.name === s.tarea), nuevo = (t?.horas_reales || 0) + s.horas, v = pct(nuevo, t?.expected_time || 0);
    const c = document.querySelector('.cajon form'); if (!c) return;
    c.querySelector('[data-hp="obra"]').innerHTML = chips('obra', obras.map(x => [x.name, esc(sinDemo(x.customer || x.name))]));
    c.querySelector('[data-hp="tarea"]').innerHTML = p ? chips('tarea', p.tareas.filter(x => x.status !== 'Cancelled').map(x => [x.name, esc(sinNum(x.subject)) + (x.expected_time ? ` <small>${fmtN(x.horas_reales || 0)}/${fmtN(x.expected_time)} h</small>` : '')])) : '<small style="color:var(--mut)">Elige primero la obra</small>';
    c.querySelector('[data-hp="quien"]').innerHTML = chips('quien', (D.montadores || []).filter(m => m.activo).map(m => [m.nombre, esc(m.nombre)]));
    c.querySelector('[data-hp="horas"]').innerHTML = chips('horas', [0.5, 1, 2, 4, 6, 8, 10].map(h => [h, fmtN(h) + ' h']), 'grandes');
    c.querySelector('[data-hp="prev"]').innerHTML = t ? `<b>${esc(sinNum(t.subject))}</b>: ${fmtN(t.horas_reales || 0)} h + ${fmtN(s.horas)} h = <b>${fmtN(nuevo)} h</b> de ${fmtN(t.expected_time || 0)} previstas ${bala(nuevo, t.expected_time || 0, Math.max(nuevo, t.expected_time || 0, 1), 18, t.status !== 'Completed')}${t.status !== 'Completed' && t.expected_time && nuevo <= t.expected_time ? `<span style="color:#3d7bd9;font-weight:700">En curso · quedan ${fmtN(t.expected_time - nuevo)} h de lo previsto</span>` : `<span style="color:${COL_DESV(t.expected_time ? v : null)};font-weight:700">${t.expected_time ? `${v > 0 ? '+' : ''}${v} % · ${TXT_DESV(v)}` : 'sin horas previstas'}</span>`}` : '';
    const causa = c.querySelector('[data-hp="causa"]'); causa.hidden = !(t && t.expected_time && v > 10);
    const dp = c.querySelector('[data-hp="desp"]'); if (dp.dataset.obra !== s.obra) { dp.dataset.obra = s.obra; dp.innerHTML = p ? camposDesp(p) : ''; }
    c.querySelector('[name=horas_otro]').value = [0.5, 1, 2, 4, 6, 8, 10].includes(s.horas) ? '' : (s.horas || '');
  };
  abrirCajon('Registrar horas', `<h3 style="margin:0 0 6px">1 · Obra</h3><div data-hp="obra"></div><h3 style="margin:12px 0 6px">2 · Fase</h3><div data-hp="tarea"></div>
   <h3 style="margin:12px 0 6px">3 · Quién</h3><div data-hp="quien"></div><h3 style="margin:12px 0 6px">4 · Horas</h3><div data-hp="horas"></div>
   <div class="dos"><label>Otra cantidad<input name="horas_otro" type="number" min="0" max="16" step="0.25" inputmode="decimal"></label><label>Día<input name="fecha" type="date" value="${hoy}" max="${hoy}"></label></div>
   <div class="ctl-prev" data-hp="prev"></div>
   <div data-hp="causa" hidden><h3 style="margin:12px 0 6px">5 · ¿Qué ha pasado? <small style="font-weight:400">la fase se pasa de lo previsto</small></h3><select name="causa"><option value="">Nada especial</option>${causasRetraso().map(c => `<option>${esc(c)}</option>`).join('')}</select></div>
   <label>Qué se ha hecho <small>opcional</small><select name="actividad">${ACTIVIDADES.map(a => `<option>${a}</option>`).join('')}</select></label>
   <label>Nota <small>opcional; obligatoria si hay causa</small><textarea name="nota" rows="2"></textarea></label>
   <div data-hp="desp"></div>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar horas</button>`,
  async f => { const p = D.proyectos.find(x => x.name === s.obra), t = p?.tareas.find(x => x.name === s.tarea), h = +f.horas_otro.value || s.horas;
    if (!t) throw new Error('Elige la obra y la fase'); if (!s.quien) throw new Error('Elige quién ha trabajado'); if (!h) throw new Error('Elige las horas');
    if (f.causa.value && !f.nota.value.trim()) throw new Error('Cuenta en la nota qué ha pasado');
    await crearParte({ t, mon: montadorDe(s.quien), fecha: f.fecha.value || hoy, horas: h, actividad: f.actividad.value, causa: f.causa.value, nota: f.nota.value, origen: 'App · ' + (USUARIO.nombre || USUARIO.id), desp: await leerDesp(f, p) });
    await recargar(); await sincronizarObras(); await recargar(); toast(`${fmtN(h)} h apuntadas en ${sinNum(t.subject)}`); },
  cajon => { pinta(); cajon.addEventListener('click', e => { const b = e.target.closest('[data-hsel]'); if (!b) return; const k = b.dataset.hsel; s[k] = k === 'horas' ? +b.dataset.hval : b.dataset.hval; if (k === 'obra') s.tarea = ''; pinta(); });
    cajon.querySelector('[name=horas_otro]').addEventListener('input', e => { s.horas = +e.target.value || 0; const c = cajon.querySelector('[data-hp="prev"]'); pinta(); cajon.querySelector('[name=horas_otro]').focus(); }); });
}
// Rellena el presupuesto que falte: horas desde la plantilla; coste desde la lista de materiales del producto.
const HORAS_POR_FASE = [[/^01|firma/i, 2], [/^02|pedido a f/i, 3], [/^03|ingenier/i, 12], [/^04|fabricaci/i, 0], [/^05|control de calidad/i, 2], [/^06|obra civil/i, 24], [/^07|entrega/i, 4], [/^08b|pintura/i, 12], [/^08|montaje (mec|del)/i, 32], [/^09|puesta en marcha/i, 6], [/^10|legalizaci/i, 6], [/visita t/i, 3]];
function productoDeProyecto(p) {
  const so = p.sales_order && D.pedidos.find(s => s.name === p.sales_order);
  const deSO = so && so.lineas.map(l => D.productos.find(x => x.item_code === l.item_code)).find(x => x?.bom);
  if (deSO) return { prod: deSO, uds: so.lineas.find(l => l.item_code === deSO.item_code)?.qty || 1 };
  const n = norm(p.project_name.split(' · ')[0]); const prod = D.productos.find(x => x.bom && norm(x.item_name) === n);
  return prod ? { prod, uds: 1 } : null;
}
function faseDeLinea(l) { const n = norm(l.item_name + ' ' + l.item_code); return /pintur/.test(n) ? /pintura/i : /montaje/.test(n) ? /montaje (mec|del)/i : /alba|obra civil/.test(n) ? /obra civil/i : /fabricaci/i; }
async function completarPresupuestos() {
  let n = 0;
  for (const p of D.proyectos.filter(x => x.status !== 'Completed' && x.tareas.length)) {
    const pb = productoDeProyecto(p);
    // fase de pintura si el producto lleva pintor y el proyecto no la tiene
    if (pb && pb.prod.bom.lineas.some(l => /pintur/.test(norm(l.item_name + ' ' + l.item_code))) && !p.tareas.some(t => /pintura/i.test(t.subject))) {
      const m = p.tareas.find(t => /montaje (mec|del)/i.test(t.subject));
      if (m) { const f = (m.exp_end_date || m.exp_start_date).slice(0, 10); await crear({ doctype: 'Task', project: p.name, subject: '08b · Pintura y acabados', type: 'Montaje', exp_start_date: f, exp_end_date: masDias(f, 1), expected_time: 12, tecnico: (pb.prod.bom.lineas.find(l => /pintur/.test(norm(l.item_name + ' ' + l.item_code))) || {}).proveedor || null }).catch(() => null); n++; }
    }
    const costes = {};
    if (pb) pb.prod.bom.lineas.forEach(l => { const re = faseDeLinea(l), t = p.tareas.find(x => re.test(x.subject)); if (t) costes[t.name] = (costes[t.name] || 0) + (l.rate || 0) * (l.qty || 1) * pb.uds; });
    for (const t of p.tareas) {
      const c = {};
      if (!t.expected_time) { const h = (HORAS_POR_FASE.find(([re]) => re.test(sinNum(t.subject)) || re.test(t.subject)) || [])[1]; if (h) c.expected_time = h; }
      if (!t.coste_previsto && costes[t.name]) c.coste_previsto = Math.round(costes[t.name]);
      if (Object.keys(c).length) { await fijar('Task', t.name, c).catch(() => null); n++; }
    }
  }
  return n;
}

// ---------------------------------------------------------------- MOVER TAREAS: cascada y cobros
const dias = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const masDias = (f, n) => iso(addD(pd(f), n));
async function guardarFechas(t, ini, fin, extra = {}) {
  // ERPNext no acepta tareas antes del inicio del proyecto: si hace falta, se adelanta el inicio del proyecto.
  const p = D.proyectos.find(x => x.name === t.project);
  if (p?.expected_start_date && ini < p.expected_start_date.slice(0, 10)) { await fijar('Project', p.name, { expected_start_date: ini }); p.expected_start_date = ini; }
  await fijar('Task', t.name, { exp_start_date: ini, exp_end_date: fin, ...extra });
}
async function moverTarea(t, ini, fin, extra = {}) {
  const viejoFin = (t.exp_end_date || t.exp_start_date).slice(0, 10), viejoIni = t.exp_start_date.slice(0, 10);
  await guardarFechas(t, ini, fin, extra);
  const delta = dias(viejoFin, fin);
  const siguientes = delta ? D.tareas.filter(x => x.project === t.project && x.name !== t.name && x.status !== 'Completed' && x.exp_start_date && x.exp_start_date.slice(0, 10) >= viejoFin).sort((a, b) => a.exp_start_date.localeCompare(b.exp_start_date)) : [];
  if (!siguientes.length) { await tras(t.project); return toast(delta || dias(viejoIni, ini) ? 'Fechas guardadas en ERPNext' : 'Tarea actualizada en ERPNext'); }
  abrirCajon(delta > 0 ? `Retraso de ${delta} día(s)` : `Adelanto de ${-delta} día(s)`, `
   <p class="lead" style="margin:0">«${esc(sinNum(t.subject))}» ahora termina el <b>${fmt(fin, { day: 'numeric', month: 'long' })}</b>. Estas fases empezaban después; ¿las ${delta > 0 ? 'retraso' : 'adelanto'} también ${Math.abs(delta)} día(s)?</p>
   <table><tr><th>Fase</th><th>Ahora</th><th>Quedaría</th></tr>${siguientes.map(x => `<tr><td>${esc(sinNum(x.subject))}${x.type ? `<br><small style="color:#666">${esc(x.type)}</small>` : ''}</td><td>${fmt(x.exp_start_date)} – ${fmt(x.exp_end_date || x.exp_start_date)}</td><td><b>${fmt(masDias(x.exp_start_date, delta))} – ${fmt(masDias(x.exp_end_date || x.exp_start_date, delta))}</b></td></tr>`).join('')}</table>
   <p class="lead" style="margin:0;font-size:12px">Si alguna es la entrega o la revisión, sus vencimientos de cobro (40 % y 10 %) se actualizan solos.</p>`,
  `<button type="button" data-cerrar data-solo-esta>Solo esta</button><button class="pri" type="submit">Mover también ${siguientes.length} fase(s)</button>`,
  async () => {
    for (const x of siguientes) await guardarFechas(x, masDias(x.exp_start_date, delta), masDias(x.exp_end_date || x.exp_start_date, delta));
    await tras(t.project); toast(`${siguientes.length + 1} fases desplazadas ${Math.abs(delta)} día(s)`);
  }, cajon => { cajon.querySelector('[data-solo-esta]').addEventListener('click', () => { tras(t.project).then(() => toast('Solo se ha movido esta fase')); }); });
}
async function tras(proyecto) { await recargar(); const n = await sincronizarCobros(proyecto).catch(e => { toast('Fechas guardadas, pero no se pudieron actualizar los cobros: ' + e.message, true); return 0; }); if (n) { await recargar(); toast(`Fechas guardadas · ${n} vencimiento(s) de cobro actualizados`); } }
function hitosCobro(p) {
  const ts = p.tareas.filter(t => t.exp_start_date);
  const ent = ts.filter(t => t.type === 'Entrega').sort((a, b) => a.exp_start_date.localeCompare(b.exp_start_date))[0];
  const rev = ts.filter(t => t.type === 'Montaje' && /revisi|puesta en marcha|inspecci/i.test(t.subject)).sort((a, b) => (b.exp_end_date || '').localeCompare(a.exp_end_date || ''))[0];
  const f = t => t && (t.exp_end_date || t.exp_start_date).slice(0, 10);
  const x = estadoMontaje(p); if (x.ini) return { entrega: x.ini, revision: x.fin ? sigLaborable(x.fin) : f(rev) };
  return { entrega: f(ent), revision: f(rev) };
}
function cambiosCobro(p) {
  const so = p.sales_order && D.pedidos.find(s => s.name === p.sales_order); if (!so) return [];
  const h = hitosCobro(p), out = [];
  so.plazos.forEach(pl => {
    const txt = `${pl.payment_term || ''} ${pl.description || ''}`;
    const destino = /entrega/i.test(txt) || +pl.invoice_portion === 40 ? h.entrega : /revisi|instalaci/i.test(txt) || +pl.invoice_portion === 10 ? h.revision : null;
    if (destino && !(pl.paid_amount > 0) && pl.due_date !== destino && destino >= so.transaction_date) out.push({ fila: pl.name, de: pl.due_date, a: destino, so: so.name, tramo: pl.payment_term || pl.description });
  });
  return out;
}
async function sincronizarCobros(proyecto) {
  const ps = proyecto ? D.proyectos.filter(p => p.name === proyecto) : D.proyectos;
  let n = 0;
  for (const p of ps) {
    const cs = cambiosCobro(p); if (!cs.length) continue;
    const so = await leer('Sales Order', cs[0].so);
    cs.forEach(c => { const r = so.payment_schedule.find(x => x.name === c.fila); if (r) r.due_date = c.a; });
    try { await call('frappe.client.save', { doc: so }); n += cs.length; }
    catch (e) { for (const c of cs) { await call('frappe.client.set_value', { doctype: 'Payment Schedule', name: c.fila, fieldname: 'due_date', value: c.a }); n++; } }
  }
  return n;
}
function arrastreGantt(root) {
  let drag = null;
  const etiqueta = () => { let e = $('#tv-drag'); if (!e) { e = document.createElement('div'); e.id = 'tv-drag'; $('#tv').append(e); } return e; };
  const fechas = d => d.modo === 'fin' ? [d.ini, masDias(d.fin, Math.max(d.dd, dias(d.fin, d.ini)))] : [masDias(d.ini, d.dd), masDias(d.fin, d.dd)];
  root.addEventListener('pointermove', e => {
    const b = e.target.closest && e.target.closest('.gbar');
    if (!drag && b) { const r = b.getBoundingClientRect(); b.style.cursor = r.width >= 24 && e.clientX > r.right - 8 ? 'ew-resize' : 'grab'; }
    if (!drag) return;
    const dx = e.clientX - drag.x; if (Math.abs(dx) > 3) drag.movido = true;
    drag.dd = Math.round(dx / drag.ancho * drag.span);
    if (drag.modo === 'fin') drag.bar.style.width = Math.max(.7, drag.w0 + drag.dd / drag.span * 100) + '%';
    else drag.bar.style.left = (drag.l0 + drag.dd / drag.span * 100) + '%';
    const [ini, fin] = fechas(drag);
    const l = etiqueta(); l.textContent = `${sinNum(drag.t.subject)}: ${fmt(ini)} – ${fmt(fin)}${drag.dd ? ` (${drag.dd > 0 ? '+' : ''}${drag.dd} d)` : ''}`; l.style.left = e.clientX + 12 + 'px'; l.style.top = e.clientY - 34 + 'px'; l.style.display = 'block';
  });
  root.addEventListener('pointerdown', e => {
    const b = e.target.closest && e.target.closest('.gbar[data-tarea]'); if (!b || e.button !== 0) return;
    const t = D.tareas.find(x => x.name === b.dataset.tarea); if (!t || !st.escalaGantt) return;
    const r = b.getBoundingClientRect(), tr = b.parentElement.getBoundingClientRect();
    drag = { t, bar: b, x: e.clientX, ancho: tr.width, span: st.escalaGantt.span, l0: parseFloat(b.style.left), w0: parseFloat(b.style.width), modo: r.width >= 24 && e.clientX > r.right - 8 ? 'fin' : 'mover', ini: t.exp_start_date.slice(0, 10), fin: (t.exp_end_date || t.exp_start_date).slice(0, 10), dd: 0, movido: false };
    try { b.setPointerCapture(e.pointerId); } catch {} b.classList.add('arrastrando');
  });
  const soltar = async () => {
    if (!drag) return; const d = drag; drag = null; d.bar.classList.remove('arrastrando'); const l = $('#tv-drag'); if (l) l.style.display = 'none';
    if (!d.movido) return;
    st.arrastre = Date.now();
    if (!d.dd) { pintar(); return; }
    const [ini, fin] = fechas(d);
    await accion(() => moverTarea(d.t, ini, fin));
  };
  root.addEventListener('pointerup', soltar); root.addEventListener('pointercancel', () => { if (drag) { drag = null; pintar(); } });
}

// ---------------------------------------------------------------- ENTREGAS
function entregas() {
  return D.proyectos.flatMap(p => p.tareas.filter(t => t.type === 'Entrega').map(t => { const real = p.entrega?.posting_date || (t.status === 'Completed' ? (t.act_end_date || '').slice(0, 10) : '');
    return { id: t.name, fecha: t.exp_start_date.slice(0, 10), real, desvio: real ? Math.round((pd(real) - pd(t.exp_start_date.slice(0, 10))) / 864e5) : null, cliente: p.customer, producto: p.project_name.split(' · ')[0], proyecto: p.name, transporte: t.tecnico || 'Sin asignar', estado: t.status }; })).sort((a, b) => a.fecha.localeCompare(b.fecha));
}
function vEntregas() {
  const E = entregas();
  if (!st.mes) st.mes = (E.find(e => e.fecha >= hoy)?.fecha || hoy).slice(0, 7);
  const [y, m] = st.mes.split('-').map(Number), first = new Date(y, m - 1, 1), start = addD(first, -((first.getDay() + 6) % 7));
  const cells = []; for (let i = 0; i < 42; i++) cells.push(addD(start, i));
  return `<h1>Entregas</h1><p class="lead">Entregas de material en obra (hito del 40 %). Salen de las tareas «Entrega» de cada proyecto; pulsa una para cambiar fecha, transporte o marcarla entregada.</p>
  <div class="bar"><button data-mes="-1" aria-label="Mes anterior">←</button><b style="min-width:10em;text-align:center;text-transform:capitalize">${first.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}</b><button data-mes="1" aria-label="Mes siguiente">→</button></div>
  <div class="cal">${['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(d => `<div class="h">${d}</div>`).join('')}${cells.map(d => { const ds = iso(d), ev = E.filter(e => e.fecha === ds); return `<div class="${d.getMonth() !== m - 1 ? 'out' : ''} ${ds === hoy ? 'hoy' : ''}">${d.getDate()}${ev.map(e => `<button class="ev ${e.estado === 'Completed' ? 'done' : ''}" data-tarea="${esc(e.id)}" title="${esc(e.producto)} · ${esc(e.transporte)}">${esc(sinDemo(e.cliente))}</button>`).join('')}</div>`; }).join('')}</div>
  <h2>Todas las entregas</h2>${E.length ? `<div class="scroll"><table><tr><th>Prevista</th><th>Real</th><th>Cliente</th><th>Producto</th><th>Transporte</th><th>Estado</th><th></th></tr>${E.map(e => `<tr><td style="white-space:nowrap">${fmt(e.fecha, { weekday: 'short', day: 'numeric', month: 'short' })}</td><td style="white-space:nowrap">${e.real ? `${fmt(e.real, { day: 'numeric', month: 'short' })}${e.desvio ? `<br><small style="color:${e.desvio > 0 ? 'var(--red)' : 'var(--ok)'}">${e.desvio > 0 ? '+' : ''}${e.desvio} d</small>` : '<br><small>en fecha</small>'}` : e.fecha < hoy ? '<small style="color:var(--red)">pendiente, ya debería</small>' : '—'}</td><td>${esc(sinDemo(e.cliente))}</td><td>${esc(e.producto)}</td><td>${esc(e.transporte)}</td><td>${estadoTxt(e.estado)}</td><td>${e.estado !== 'Completed' ? `<button data-hecha="${esc(e.id)}">Entregada</button>` : ''}</td></tr>`).join('')}</table></div>` : '<p class="vacio">No hay entregas planificadas.</p>'}`;
}

// ---------------------------------------------------------------- TABLERO DE MONTAJES (particulares)
// Mandan las fechas: la columna de cada pedido se calcula con las fechas del proveedor y del montaje; nadie la mueve a mano.
const PARAM = () => ({ sobrecoste: +(D.ajustes?.sobrecoste_critico ?? 2000), aviso: +(D.ajustes?.aviso_proveedor_dias ?? 7), parado: +(D.ajustes?.parado_dias ?? 30), reclamar: +(D.ajustes?.reclamar_40_dias ?? 2), margen: +(D.ajustes?.margen_puntos ?? 2), mantenedora: D.ajustes?.mantenedora_defecto || 'ASPRAT' });
const laborable = d => { const x = pd(d), w = x.getDay(); return w !== 0 && w !== 6 && !(D.festivos || new Set()).has(d); };
const finLaborable = (ini, n) => { let d = ini, k = laborable(d) ? 1 : 0; while (k < Math.max(1, n)) { d = masDias(d, 1); if (laborable(d)) k++; } return d; };
const sigLaborable = d => { let x = masDias(d, 1); while (!laborable(x)) x = masDias(x, 1); return x; };
const f10 = x => (x || '').slice(0, 10);
const FASE1 = /^Montaje · (fase 1|de una vez)/i, FASE2 = /^Montaje · fase 2/i;
function fasesDe(pr) {
  const ts = pr.tareas || [];
  const f1 = ts.find(t => FASE1.test(t.subject)) || ts.find(t => t.type === 'Montaje' && /montaje (mec|del|e inst)/i.test(t.subject));
  const f2 = ts.find(t => FASE2.test(t.subject));
  return { f1, f2 };
}
const esServicio = c => /^TV-(SRV|OPC|ADIC)/.test(c || '');
const equipoPO = pr => (pr.compras || []).find(po => po.docstatus < 2 && (po.lineas || []).some(l => !esServicio(l.item_code)));
const fechaProv = po => po && f10(po.fecha_prevista || po.schedule_date);
const modeloDe = pr => { const so = D.pedidos.find(s => s.name === pr.sales_order); const l = (so?.lineas || []).find(x => !esServicio(x.item_code)); return l && D.productos.find(p => p.item_code === l.item_code); };
const pideMantenedora = pr => !!modeloDe(pr)?.requiere_mantenedora;
const poblacionDe = pr => { const e = expedientes().find(x => x.so?.name === pr.sales_order); return e?.v?.poblacion || ''; };
const comercialDe = pr => (D.pedidos.find(s => s.name === pr.sales_order) || {}).owner || '';
function ocupaciones(excepto) {
  return D.proyectos.filter(p => p.name !== excepto && !p.sin_montaje && p.status !== 'Cancelled').flatMap(p => { const { f1, f2 } = fasesDe(p); return [f1, f2].filter(t => t && t.tecnico && t.exp_start_date && t.exp_end_date).map(t => ({ p, t, quien: t.tecnico, ini: f10(t.exp_start_date), fin: f10(t.exp_end_date) })); });
}
const choques = (quien, ini, fin, excepto) => !quien || !ini ? [] : ocupaciones(excepto).filter(o => o.quien === quien && o.ini <= (fin || ini) && o.fin >= ini);
// % facturado del pedido (base): suma de las bases de sus facturas confirmadas ÷ base del pedido. Un hito se da por facturado al llegar a 50 / 90 / 100 % con el margen de los parámetros.
function facturadoPct(so) { const fs = (D.facturas || []).filter(f => f.docstatus === 1 && (f.pedido === so.name || so.plazos.some(p => p.name === f.tv_hito))); return so.net_total ? fs.reduce((t, f) => t + (f.net_total || 0), 0) / so.net_total * 100 : 0; }
// Facturación por pedido (etapa 2). Hitos en el orden del plan de cobros, con su % acumulado (50 / 90 / 100 por defecto, editable por pedido).
// Cuándo toca cada uno: el 1.º a la firma; el 2.º al empezar el montaje y el 3.º al día siguiente de acabarlo (si está programado), si no, su vencimiento.
// Un hito está facturado cuando las facturas confirmadas del pedido llegan a su % acumulado (con el margen de los parámetros).
const ordenPlazos = so => [...so.plazos].sort((a, b) => (a.idx || 0) - (b.idx || 0));
const acumHitos = so => { let a = 0; return ordenPlazos(so).map(p => (a += +(p.invoice_portion || 0))); };
function facturacionPedido(so) {
  const P = PARAM(), pr = D.proyectos.find(p => p.sales_order === so.name), x = pr && !pr.sin_montaje ? estadoMontaje(pr) : null, fac = facturadoPct(so), base = so.net_total || 0;
  const ps = ordenPlazos(so), ac = acumHitos(so);
  const hs = ps.map((p, k) => { const cuando = k === 0 ? (so.reserva ? null : f10(so.transaction_date)) : k === 1 && x?.ini ? x.ini : k === 2 && x?.fin ? sigLaborable(x.fin) : f10(p.due_date);
    const borrador = (D.facturas || []).find(f => f.docstatus === 0 && f.tv_hito === p.name), hecho = fac + 0.001 >= ac[k] - P.margen || base * (ac[k] - fac) / 100 <= 1, toca = !!cuando && cuando <= hoy;
    const estado = hecho ? 'facturado' : !toca ? (cuando ? 'pendiente' : 'sin fecha') : diasDesde(cuando) >= P.reclamar ? 'vencido' : 'falta';
    return { p, k, pct: +(p.invoice_portion || 0), acum: ac[k], cuando, toca, estado, borrador, dias: toca ? diasDesde(cuando) : 0 }; });
  const debePct = Math.max(0, ...hs.filter(h => h.toca).map(h => h.acum - fac)), sig = hs.find(h => h.estado !== 'facturado');
  const cobradoTodo = (so.grand_total || 0) - (so.cobrado || 0) <= 1, facTodo = fac >= 100 - P.margen || base * (100 - fac) / 100 <= 1;
  const estado = so.reserva ? 'RESERVA' : facTodo ? (cobradoTodo ? 'CERRADO' : 'POR COBRAR') : hs.some(h => h.estado === 'vencido') ? 'VENCIDO' : hs.some(h => h.estado === 'falta') ? 'FALTA' : 'AL DÍA';
  return { so, pr, x, fac, base, hs, sig, estado, debe: debePct > P.margen ? base * debePct / 100 : 0, resto: Math.max(0, base * (100 - fac) / 100), antig: Math.max(0, ...hs.filter(h => h.toca && h.estado !== 'facturado').map(h => h.dias)) };
}
const ORDEN_FP = { VENCIDO: 0, FALTA: 1, 'POR COBRAR': 2, 'AL DÍA': 3, RESERVA: 4, CERRADO: 5, FACTURADO: 5 }, CLS_FP = { VENCIDO: 'red', FALTA: 'amb', 'POR COBRAR': 'amb', 'AL DÍA': 'ok', RESERVA: 'mut', CERRADO: 'mut', FACTURADO: 'mut' };
function avisosAdministracion() { const av = avisosMontaje(montajesActivos()).filter(a => a.quien === 'Administración' && !/^Facturar|Cobro vencido/.test(a.tipo)); return av.length ? `<h2 style="margin-top:18px">Avisos</h2><table style="font-size:13px">${av.map(a => `<tr><td>${a.nivel === 3 ? `<span class="tag red">${esc(a.tipo)}</span>` : esc(a.tipo)}</td><td><button class="lnk" data-programar="${esc(a.pr.name)}">${esc(a.txt)}</button></td></tr>`).join('')}</table>` : ''; }
function bloqueFacturacionPedidos() {
  const todos = D.pedidos.filter(so => so.docstatus === 1 && so.status !== 'Closed' && so.plazos.length).map(facturacionPedido), F = st.ffped || 'pendientes';
  const xs = todos.filter(r => F === 'todos' ? r.estado !== 'CERRADO' : F === 'pendientes' ? ['VENCIDO', 'FALTA'].includes(r.estado) : F === 'cobro' ? r.estado === 'POR COBRAR' : F === 'aldia' ? ['AL DÍA', 'RESERVA'].includes(r.estado) : r.estado === 'CERRADO').sort((a, b) => ORDEN_FP[a.estado] - ORDEN_FP[b.estado] || b.antig - a.antig || b.debe - a.debe);
  const S = (fn, k = 'debe') => todos.filter(fn).reduce((t, r) => t + r[k], 0), n = fn => todos.filter(fn).length, fin = puede('finanzas');
  const celda = h => { const t = { facturado: `<span class="tag ok">✓ ${h.acum} %</span>`, vencido: `<span class="tag red">${h.acum} % · hace ${h.dias} d</span>`, falta: `<span class="tag amb">${h.acum} % · toca</span>`, pendiente: `<small>${h.acum} % · ${fmt(h.cuando)}</small>`, 'sin fecha': `<small>${h.acum} % · sin fecha</small>` }[h.estado];
    return `${t}${h.borrador ? `<br><small>${erpDoc('Sales Invoice', h.borrador.name)} en borrador</small>` : ''}`; };
  const accion = r => { const hb = r.hs.find(x => x.borrador); if (fin && hb) return `<button class="pri" data-confirmarfac="${esc(hb.borrador.name)}" title="Factura en borrador: no cuenta en ingresos ni en el IVA hasta confirmarla">Confirmar factura ${hb.pct} %</button>`;
    const h = r.sig; if (!fin || !h || !h.toca) return '';
    return h.p.factura || (D.facturas || []).some(f => f.docstatus === 1 && f.tv_hito === h.p.name) ? '' : `<button class="pri" data-facturar="${esc(r.so.name + '|' + h.p.name)}">Facturar ${h.pct} %</button>`; };
  return `<div class="kpis"><div class="kpi"><small>Vencido por facturar</small><b style="color:var(--red)">${eur(S(r => r.estado === 'VENCIDO'))}</b><span>${n(r => r.estado === 'VENCIDO')} pedido(s) · más de ${PARAM().reclamar} días</span></div>
   <div class="kpi"><small>Toca facturar</small><b>${eur(S(r => r.estado === 'FALTA'))}</b><span>${n(r => r.estado === 'FALTA')} pedido(s)</span></div>
   <div class="kpi"><small>Al día</small><b>${n(r => r.estado === 'AL DÍA')}</b><span>pedido(s) sin nada pendiente hoy</span></div>
   <div class="kpi"><small>Queda por facturar</small><b>${eur(S(r => !['CERRADO', 'POR COBRAR'].includes(r.estado), 'resto'))}</b><span>base imponible, todos los hitos</span></div></div>
  <div class="bar">${[['pendientes', 'Por facturar'], ['cobro', 'Por cobrar'], ['aldia', 'Al día y reservas'], ['todos', 'En curso'], ['facturados', 'Cerrados (100 % facturado y cobrado)']].map(([k, t]) => `<button data-ffped="${k}" class="${F === k ? 'on' : ''}">${t}</button>`).join('')}<small style="color:var(--mut);margin-left:auto">Base imponible · % acumulado facturado sobre el pedido</small></div>
  ${xs.length ? `<table style="font-size:13px"><tr><th>Pedido</th><th>Estado</th><th class="n">Facturado</th>${[0, 1, 2].map(k => `<th>${['Firma', 'Inicio montaje', 'Fin montaje'][k]}</th>`).join('')}<th class="n">Falta facturar hoy</th><th></th></tr>${xs.map(r => `<tr>
   <td><b>${esc(sinDemo(r.so.customer))}</b><br><small>${erpDoc('Sales Order', r.so.name)} · ${eur(r.base)}${r.x?.col && r.x.col !== 'proveedor' ? ` · <button class="lnk" data-programar="${esc(r.pr.name)}">montaje</button>` : ''}</small></td>
   <td><span class="tag ${CLS_FP[r.estado]}">${r.estado}</span></td><td class="n">${Math.round(r.fac)} %<br><small>${eur(r.base * r.fac / 100)}</small></td>
   ${[0, 1, 2].map(k => `<td>${r.hs[k] ? celda(r.hs[k]) : '—'}</td>`).join('')}${r.hs.length > 3 ? '' : ''}
   <td class="n">${r.debe ? `<b>${eur(r.debe)}</b>` : '—'}</td><td class="n" style="white-space:nowrap">${accion(r)} ${puedePct() ? `<button class="lnk" data-editpct="${esc(r.so.name)}" title="Cambiar los % de este pedido (dirección o jefe de proyectos)">%</button>` : ''}</td></tr>`).join('')}</table>` : '<p class="vacio">Nada en esta lista.</p>'}`;
}
const puedePct = () => (USUARIO.perfiles || []).some(p => ['direccion', 'proyectos'].includes(p));
function formPctPedido(son) {
  if (!puedePct()) return toast('Solo dirección o el jefe de proyectos pueden autorizar otros porcentajes', true);
  const so = D.pedidos.find(x => x.name === son), ps = ordenPlazos(so), fijo = p => p.paid_amount > 0 || (D.facturas || []).some(f => f.docstatus < 2 && f.tv_hito === p.name);
  abrirCajon(`% de facturación · ${sinDemo(so.customer)}`, `<p class="lead" style="margin:0">${esc(so.name)} · ${eur(so.grand_total)} con IVA. Los hitos ya cobrados o facturados no se pueden cambiar. Tienen que sumar 100 %.</p>
   <table><tr><th>Hito</th><th class="n">%</th><th class="n">Importe</th></tr>${ps.map((p, k) => `<tr><td>${esc(p.payment_term || nombreHito(p))}<br><small>${esc(p.description || '')}</small></td><td class="n"><input type="number" name="pct${k}" step="0.01" min="0" max="100" value="${+p.invoice_portion}" style="width:80px" ${fijo(p) ? 'readonly title="Ya cobrado o facturado"' : ''}></td><td class="n" data-imp="${k}">${eur(p.payment_amount)}</td></tr>`).join('')}
   <tr><td><b>Total</b></td><td class="n"><b data-suma>100 %</b></td><td></td></tr></table>
   <label>Motivo <small>queda en el historial del pedido</small><input name="motivo" required placeholder="p. ej. acordado con el cliente por obra en dos fases"></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar</button>`,
  async f => { const v = ps.map((p, k) => +f['pct' + k].value); if (Math.abs(v.reduce((a, b) => a + b, 0) - 100) > 0.001) throw new Error('Los % tienen que sumar 100');
    const doc = await leer('Sales Order', so.name), gt = doc.rounded_total || doc.grand_total;
    ps.forEach((p, k) => { const r = doc.payment_schedule.find(x => x.name === p.name); if (!r || +r.invoice_portion === v[k]) return; if (fijo(p)) throw new Error(`«${p.payment_term}» ya está cobrado o facturado`);
      r.invoice_portion = v[k]; r.payment_amount = Math.round(gt * v[k]) / 100; r.base_payment_amount = r.payment_amount; r.outstanding = r.payment_amount - (r.paid_amount || 0); r.base_outstanding = r.outstanding;
      if (r.description) r.description = r.description.replace(/\d+(?:[.,]\d+)?\s?%/, String(v[k]).replace('.', ',') + '%'); });
    const dif = Math.round((gt - doc.payment_schedule.reduce((t, r) => t + r.payment_amount, 0)) * 100) / 100; if (dif) { const r = doc.payment_schedule[doc.payment_schedule.length - 1]; r.payment_amount += dif; r.base_payment_amount = r.payment_amount; r.outstanding = r.payment_amount - (r.paid_amount || 0); r.base_outstanding = r.outstanding; }
    if (!f.motivo.value.trim()) throw new Error('Indica el motivo del cambio de porcentajes');
    await call('frappe.client.save', { doc }); await call('frappe.desk.form.utils.add_comment', { reference_doctype: 'Sales Order', reference_name: so.name, content: `Porcentajes de facturación cambiados a ${v.join(' / ')} por ${USUARIO.nombre || USUARIO.id}. Motivo: ${f.motivo.value.trim()}`, comment_email: USUARIO.id, comment_by: USUARIO.nombre || USUARIO.id }).catch(() => 0);
    await recargar(); toast('% del pedido guardados y anotados en su historial'); },
  cajon => { const f = $('form', cajon); cajon.addEventListener('input', () => { const v = ps.map((p, k) => +f['pct' + k].value || 0), t = v.reduce((a, b) => a + b, 0); $('[data-suma]', cajon).textContent = String(Math.round(t * 100) / 100).replace('.', ',') + ' %'; $('[data-suma]', cajon).style.color = Math.abs(t - 100) > 0.001 ? 'var(--red)' : ''; v.forEach((x, k) => { $(`[data-imp="${k}"]`, cajon).textContent = eur((so.grand_total) * x / 100); }); }); });
}
function estadoMontaje(pr) {
  const P = PARAM(), so = D.pedidos.find(s => s.name === pr.sales_order), { f1, f2 } = fasesDe(pr), dos = pr.fases_montaje === 'En 2 fases';
  const po = equipoPO(pr), fp = fechaProv(po), rec = (po?.recepciones || []).map(n => (D.recibos || []).find(r => r.name === n)?.posting_date).filter(Boolean).sort()[0], disp = f10(po?.disponible_fecha) || f10(rec), rojos = [], tv = pideMantenedora(pr);
  const r = { pr, so, f1, f2, dos, po, fp, disp, tv, rojos, col: 'proveedor' };
  if (pr.sin_montaje) return { ...r, col: 'sin' };
  if (['Completed', 'Cancelled'].includes(pr.status)) return { ...r, col: 'fuera' };
  const prog = !!(f1 && f1.tecnico && f1.exp_start_date);
  if (prog) {
    const ult = dos ? f2 : f1, ini = f10(f1.act_start_date) || f10(f1.exp_start_date), fin = f10(ult?.act_end_date) || f10(dos ? (f2?.exp_end_date || f1.exp_end_date) : f1.exp_end_date) || ini;
    Object.assign(r, { ini, fin, empezado: !!f1.act_start_date, acabadoReal: !!ult?.act_end_date });
    if (!f1.exp_end_date) rojos.push('Falta el día de fin');
    if (dos && !(f2 && f2.exp_start_date)) rojos.push('Falta fecha de la fase 2'); else if (dos && !f2.tecnico) rojos.push('Falta el montador de la fase 2');
    if (tv && !pr.entrega_mantenedora) rojos.push(`Falta día de entrega a ${pr.mantenedora || P.mantenedora}`);
    [f1, dos && f2].filter(t => t && t.tecnico && t.exp_start_date).forEach(t => choques(t.tecnico, f10(t.exp_start_date), f10(t.exp_end_date), pr.name).slice(0, 1).forEach(c => rojos.push(`${t.tecnico} ocupado ${fmt(c.ini)}–${fmt(c.fin)} en ${sinDemo(c.p.customer || c.p.name)}`)));
    if (hoy < ini) r.col = 'programado';
    else if (hoy <= fin && !r.acabadoReal) r.col = 'montando';
    else if (tv && !(pr.entrega_mantenedora && f10(pr.entrega_mantenedora) <= hoy)) r.col = 'acabado';
    else r.col = 'fuera';
    return r;
  }
  if (pr.reserva) return { ...r, col: 'proveedor', reserva: true };
  if (po && po.docstatus === 1 && !fp) r.sinFecha = true;
  if (disp || (fp && dias(hoy, fp) <= P.aviso)) {
    r.col = 'programar';
    if (disp && diasDesde(disp) >= P.parado && !pr.espera_acordada) rojos.push(`Parado ${diasDesde(disp)} días · mirar de facturar el 40 %`);
    if (!disp && fp && fp < hoy) rojos.push(`Proveedor retrasado ${diasDesde(fp)} días`);
  }
  return r;
}
const montajesActivos = () => D.proyectos.filter(p => p.sales_order).map(estadoMontaje);
function avisosMontaje(xs) {
  const P = PARAM(), out = [], add = (tipo, quien, txt, pr, nivel = 2) => out.push({ tipo, quien, txt, pr, nivel });
  xs.forEach(x => { const n = sinDemo(x.pr.customer || x.pr.name), so = x.so;
    if (x.col === 'programar') add('Programar el montaje', 'Comercial', `${n}: equipo ${x.disp ? 'disponible desde ' + fmt(x.disp) : 'del proveedor el ' + fmt(x.fp)} y sin fecha de montaje`, x.pr);
    if (!x.ini && x.fp && x.fp < hoy && !x.disp) add('Proveedor retrasado', 'Compras', `${n}: el proveedor tenía que tenerlo el ${fmt(x.fp)} (${diasDesde(x.fp)} días)`, x.pr, 3);
    if (x.sinFecha) add('Sin fecha del proveedor', 'Compras', `${n}: pedido ${x.po.name} sin fecha prevista de entrega`, x.pr);
    if (x.col === 'programar' && x.disp && diasDesde(x.disp) >= P.parado && !x.pr.espera_acordada) add('Equipo parado', 'Administración', `${n}: disponible hace ${diasDesde(x.disp)} días sin fecha de montaje · mirar de facturar el 40 %`, x.pr, 3);
    if (['programado', 'montando'].includes(x.col) && x.rojos.some(t => /^Falta (el día|fecha de la fase|el montador)/.test(t))) add('Programación incompleta', 'Comercial', `${n}: ${x.rojos.filter(t => /^Falta (el día|fecha de la fase|el montador)/.test(t)).join(', ').toLowerCase()}`, x.pr);
    if (x.ini && x.tv && !x.pr.entrega_mantenedora) add('Falta la entrega a la mantenedora', 'Comercial', `${n}: modelo con mantenedora sin día de entrega`, x.pr);
    x.rojos.filter(t => / ocupado /.test(t)).forEach(t => add('Montador ocupado', 'Comercial', `${n}: ${t}`, x.pr, 3));
    if (so && x.ini && x.ini <= hoy && facturadoPct(so) < (acumHitos(so)[1] ?? 90) - P.margen) { const d = diasDesde(x.ini); add(`Facturar el ${+(ordenPlazos(so)[1]?.invoice_portion ?? 40)} %`, 'Administración', `${n}: el montaje empezó el ${fmt(x.ini)}${d >= P.reclamar ? ` · hace ${d} días: reclamarla` : ''}`, x.pr, d >= P.reclamar ? 3 : 2); }
    if (so && x.fin && x.fin < hoy && facturadoPct(so) < (acumHitos(so)[2] ?? 100) - P.margen) add(`Facturar el ${+(ordenPlazos(so)[2]?.invoice_portion ?? 10)} %`, 'Administración', `${n}: el montaje acabó el ${fmt(x.fin)}`, x.pr, 3);
    if (so) { const venc = (D.facturas || []).filter(f => f.docstatus === 1 && f.outstanding_amount > 0.5 && (f.pedido === so.name || so.plazos.some(p => p.name === f.tv_hito)) && f.due_date && f.due_date < hoy); if (venc.length) add('Cobro vencido', 'Administración', `${n}: ${eur(venc.reduce((t, f) => t + f.outstanding_amount, 0))} vencidos`, x.pr, 3); }
    if (x.ini && x.ini < hoy && !x.empezado && !x.acabadoReal && ['montando', 'acabado'].includes(x.col)) add('Montaje sin confirmar', 'Comercial', `${n}: tenía que empezar el ${fmt(x.ini)} (${x.f1.tecnico}) y el montador no lo ha confirmado en «Mis montajes»`, x.pr);
    { const ay = (() => { let d = masDias(hoy, -1); while (!laborable(d)) d = masDias(d, -1); return d; })(); [x.f1, x.dos && x.f2].filter(t => t && t.tecnico && f10(t.exp_start_date) <= ay && (f10(t.act_end_date) || f10(t.exp_end_date)) >= ay && t.status !== 'Cancelled').forEach(t => { if (!(D.partes || []).some(p => p.tarea === t.name && f10(p.fecha) === ay)) add('Parte sin hacer', 'Comercial', `${n}: ${t.tecnico} no hizo el parte del ${fmt(ay)} en «Mis montajes»`, x.pr); }); }
    if (x.col === 'acabado') add('Acabado sin cerrar', 'Comercial', `${n}: montaje acabado el ${fmt(x.fin)}${x.tv ? ' · falta la entrega a la mantenedora' : ''}`, x.pr);
  });
  return out.sort((a, b) => b.nivel - a.nivel);
}
const COLS = [['programar', 'Por programar'], ['programado', 'Programado'], ['montando', 'Montando'], ['acabado', 'Acabado']];
function tarjetaMontaje(x) {
  const m = modeloDe(x.pr), pob = poblacionDe(x.pr), lin = x.col === 'programar' ? (x.disp ? `Disponible desde ${fmt(x.disp)}` : (x.fp ? `Proveedor: ${fmt(x.fp)} (${dias(hoy, x.fp) >= 0 ? 'en ' + dias(hoy, x.fp) + ' días' : 'hace ' + diasDesde(x.fp) + ' días'})` : 'Proveedor: sin fecha'))
    : x.col === 'acabado' ? `Acabado ${fmt(x.fin)}${x.acabadoReal ? ' ✓' : ''}` : `${x.empezado ? '✓ ' : ''}${x.f1.tecnico} · ${fmt(x.ini)} → ${fmt(x.f1.exp_end_date)}${x.dos ? ` · F2 ${x.f2?.exp_start_date ? fmt(x.f2.exp_start_date) + ' → ' + fmt(x.f2.exp_end_date) : '—'}` : ''}`;
  return `<button class="mtj" data-programar="${esc(x.pr.name)}"><b>${esc(x.so?.name || x.pr.name)} · ${esc(sinDemo(x.pr.customer || ''))}</b><small>${esc([pob, m?.item_code, x.dos ? '2 fases' : ''].filter(Boolean).join(' · '))}</small><span>${esc(lin)}</span>${x.rojos.length ? `<em>${x.rojos.map(esc).join('<br>')}</em>` : ''}</button>`;
}
const emailMontador = n => (D.montadores || []).find(a => a.nombre === n)?.email || null;
const lunes = d => { const x = pd(d), w = (x.getDay() + 6) % 7; return masDias(d, -w); };
function pestMontajes() { const V = st.mvista || 'tablero'; return `<div class="bar">${[['tablero', 'Tablero'], ['calendario', 'Calendario de montadores'], ['ocupacion', 'Ocupación real'], ['estandar', 'Estándar vs real'], ['indicadores', 'Indicadores']].map(([k, t]) => `<button data-mvista="${k}" class="${V === k ? 'on' : ''}">${t}</button>`).join('')}</div>`; }
// Calendario: montadores en filas, 2 semanas en columnas. Gris = no laborable. Pulsa una obra para abrirla.
function vCalendarioMontadores() {
  const ini = masDias(lunes(hoy), 7 * (st.msem || 0)), ds = Array.from({ length: 14 }, (_, k) => masDias(ini, k)), oc = ocupaciones(null);
  const quien = [...new Set([...(D.montadores || []).filter(a => a.activo).map(a => a.nombre), ...oc.map(o => o.quien)])];
  const corto = o => sinDemo(o.p.customer || o.p.name).split(/[\s-]+/).slice(0, 2).join(' ');
  return `<div class="bar"><button data-msem="-1">← semana</button><button data-msem="0">Hoy</button><button data-msem="1">semana →</button><small style="color:var(--mut);margin-left:auto">${fmt(ds[0])} – ${fmt(ds[13])}</small></div>
  <div class="scroll"><table class="cal"><tr><th>Montador</th>${ds.map(d => `<th class="${laborable(d) ? '' : 'nolab'} ${d === hoy ? 'hoy' : ''}">${pd(d).toLocaleDateString('es-ES', { weekday: 'short' }).slice(0, 2)}<br>${+d.slice(8)}</th>`).join('')}<th class="n">Días</th></tr>
  ${quien.map(q => { let n = 0; return `<tr><td><b>${esc(q)}</b></td>${ds.map(d => { const os = oc.filter(o => o.quien === q && o.ini <= d && o.fin >= d); if (os.length && laborable(d)) n++;
     return `<td class="${laborable(d) ? '' : 'nolab'} ${d === hoy ? 'hoy' : ''} ${os.length > 1 ? 'doble' : ''}">${os.map(o => `<button class="ocu" data-programar="${esc(o.p.name)}" title="${esc(sinDemo(o.p.customer || o.p.name) + ' · ' + o.t.subject)}">${esc(corto(o))}</button>`).join('')}</td>`; }).join('')}<td class="n">${n}/${ds.filter(laborable).length}</td></tr>`; }).join('')}</table></div>
  <p class="lead" style="font-size:12px">En rojo, un montador con dos obras el mismo día. «Días»: laborables ocupados de las dos semanas.</p>`;
}
function vIndicadoresMontaje() {
  const xs = D.proyectos.filter(p => p.sales_order && !p.sin_montaje && p.status !== 'Cancelled').map(estadoMontaje), desde = masDias(hoy, -90), med = a => a.length ? Math.round(a.reduce((t, x) => t + x, 0) / a.length) : null;
  const acab = xs.filter(x => x.fin && x.fin < hoy && x.fin >= desde), espera = xs.filter(x => x.disp && x.ini).map(x => dias(x.disp, x.ini));
  const prov = xs.filter(x => x.disp && x.po && (x.po.fecha_prevista_original || x.fp)), aTiempo = prov.filter(x => x.disp <= (f10(x.po.fecha_prevista_original) || x.fp)), retr = prov.filter(x => x.disp > (f10(x.po.fecha_prevista_original) || x.fp)).map(x => dias(f10(x.po.fecha_prevista_original) || x.fp, x.disp));
  const P = PARAM(), fp = D.pedidos.filter(so => so.docstatus === 1 && so.plazos.length).map(facturacionPedido), venc = fp.filter(r => r.estado === 'VENCIDO');
  const tFac = fp.filter(r => r.fac >= 100 - P.margen && r.x?.fin).map(r => { const u = (D.facturas || []).filter(f => f.docstatus === 1 && (f.pedido === r.so.name || r.so.plazos.some(p => p.name === f.tv_hito))).map(f => f.posting_date).sort().pop(); return u ? Math.max(0, dias(r.x.fin, u)) : null; }).filter(v => v !== null);
  const hasta = masDias(hoy, 27), labs = Array.from({ length: 28 }, (_, k) => masDias(hoy, k)).filter(laborable), act = (D.montadores || []).filter(a => a.activo), oc = ocupaciones(null);
  const ocupa = q => labs.filter(d => oc.some(o => o.quien === q && o.ini <= d && o.fin >= d)).length, totOc = act.reduce((t, a) => t + ocupa(a.nombre), 0);
  const K = (t, v, sub, rojo) => `<div class="kpi"><small>${t}</small><b ${rojo ? 'style="color:var(--red)"' : ''}>${v}</b><span>${sub}</span></div>`;
  return `<div class="kpis">${K('Montajes acabados', acab.length, 'últimos 90 días')}${K('En curso y programados', xs.filter(x => ['montando', 'programado'].includes(x.col)).length, `${xs.filter(x => x.col === 'programar').length} por programar`)}
   ${K('Equipo disponible → montaje', espera.length ? med(espera) + ' días' : '—', `media de ${espera.length} obra(s) · objetivo < ${P.parado}`)}${K('Proveedor a tiempo', prov.length ? Math.round(aTiempo.length / prov.length * 100) + ' %' : '—', retr.length ? `retraso medio ${med(retr)} días` : `${prov.length} equipo(s) recibido(s)`)}</div>
  <div class="kpis">${K('Ocupación de montadores', act.length && labs.length ? Math.round(totOc / (act.length * labs.length) * 100) + ' %' : '—', `próximas 4 semanas · ${act.length} activos`)}${K('Hitos vencidos sin facturar', venc.length, eur(venc.reduce((t, r) => t + r.debe, 0)), venc.length)}
   ${K('Fin de montaje → factura final', tFac.length ? med(tFac) + ' días' : '—', `media de ${tFac.length} pedido(s)`)}${K('Montajes sin confirmar', xs.filter(x => x.ini && x.ini < hoy && !x.empezado && !x.acabadoReal && ['montando', 'acabado'].includes(x.col)).length, 'el montador no ha pulsado «He empezado»')}</div>
  <h2>Montadores · próximas 4 semanas</h2><table style="font-size:13px"><tr><th>Montador</th><th>Tipo</th><th class="n">Días ocupados</th><th class="n">Ocupación</th><th>Próximo montaje</th></tr>${act.map(a => { const n = ocupa(a.nombre), sig = oc.filter(o => o.quien === a.nombre && o.fin >= hoy).sort((x, y) => x.ini.localeCompare(y.ini))[0];
    return `<tr><td>${esc(a.nombre)}</td><td><small>${esc(a.tipo || '')}</small></td><td class="n">${n} / ${labs.length}</td><td class="n">${labs.length ? Math.round(n / labs.length * 100) : 0} %</td><td>${sig ? `<button class="lnk" data-programar="${esc(sig.p.name)}">${esc(sinDemo(sig.p.customer || sig.p.name))}</button> <small>${fmt(sig.ini)}</small>` : '—'}</td></tr>`; }).join('')}</table>`;
}
// Mis montajes: la pantalla del montador en el móvil. Confirma inicio y fin; las fechas reales mueven el tablero y los hitos de facturación.
function vMisMontajes() {
  const yo = yoMontador(), todos = !yo && (puede('ajustes') || USUARIO.perfiles.includes('proyectos') || USUARIO.perfiles.includes('comercial'));
  const nom = yo ? yo.nombre : st.mmont || '', ts = D.proyectos.filter(p => p.status !== 'Cancelled' && !p.sin_montaje).flatMap(p => { const { f1, f2 } = fasesDe(p); return [f1, f2].filter(t => t && t.tecnico && t.exp_start_date).map(t => ({ p, t })); })
    .filter(({ t }) => (!nom || t.tecnico === nom) && (!t.act_end_date || f10(t.act_end_date) >= masDias(hoy, -7))).sort((a, b) => f10(a.t.exp_start_date).localeCompare(f10(b.t.exp_start_date)));
  if (!yo && !todos) return `<h1>Mis montajes</h1><p class="vacio">Tu usuario no está enlazado a ningún montador. Pide a dirección que lo enlace en Ajustes → Montadores y parámetros.</p>`;
  return `<h1>Mis montajes</h1><p class="lead">${yo ? `Hola, ${esc(yo.nombre)}.` : ''} Al llegar a la obra pulsa «He empezado» y al acabar «He acabado». Las fechas reales mueven el tablero y avisan a administración para facturar.</p>
  ${yo ? '' : `<div class="bar"><select data-mmont><option value="">Todos los montadores</option>${(D.montadores || []).map(a => `<option ${a.nombre === nom ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')}</select></div>`}
  ${(() => { const rs = (D.reparaciones || []).filter(r => ['Citada', 'En curso'].includes(r.estado) && (!nom || r.tecnico === nom) && (r.fecha_cita || '').slice(0, 10) <= masDias(hoy, 1)); return rs.length ? `<h2>Reparaciones</h2><div class="mm">${rs.map(r => `<div class="mmc ${(r.fecha_cita || '').slice(0, 10) <= hoy ? 'toca' : ''}"><b>${esc(sinDemo(r.nombre))}</b><small>${esc([r.direccion, r.poblacion].filter(Boolean).join(', '))}${r.telefono ? ` · <a href="tel:${esc(r.telefono)}">${esc(r.telefono)}</a>` : ''}</small><span>${esc(r.tipo)} · ${fmtHora(r.fecha_cita)}</span>${r.averia ? `<em>${esc(r.averia)}</em>` : ''}<div class="bar" style="margin:4px 0">${botonesFichaje({ reparacion: r.name, lugar: [r.direccion, r.poblacion].filter(Boolean).join(', ') })}<button class="pri" data-repparte="${esc(r.name)}">Parte y fotos</button></div></div>`).join('')}</div><h2>Montajes</h2>` : ''; })()}
  <div class="mm">${ts.map(({ p, t }) => { const so = D.pedidos.find(s => s.name === p.sales_order), m = modeloDe(p), hecho = !!t.act_end_date, emp = !!t.act_start_date, hoyToca = f10(t.exp_start_date) <= hoy;
    return `<div class="mmc ${hecho ? 'ok' : emp ? 'en' : hoyToca ? 'toca' : ''}"><b>${esc(sinDemo(p.customer || p.name))}</b><small>${esc([poblacionDe(p), m?.item_code, so?.name].filter(Boolean).join(' · '))}</small>
     <span>${esc(t.subject.replace('Montaje · ', ''))}${nom ? '' : ' · ' + esc(t.tecnico)}</span><span>${fmt(t.exp_start_date)} → ${fmt(t.exp_end_date)}</span>${p.nota_montaje ? `<em>${esc(p.nota_montaje)}</em>` : ''}
     ${hecho ? '' : `<div class="bar" style="margin:4px 0">${botonesFichaje({ proyecto: p.name, lugar: poblacionDe(p) || '' })}</div>`}
     <div>${hecho ? `<span class="tag ok">✓ Acabado ${fmt(t.act_end_date)}</span>` : emp ? `<span class="tag">Empezado ${fmt(t.act_start_date)}</span> <button class="pri" data-mmfin="${esc(t.name)}">He acabado</button>` : `<button class="${hoyToca ? 'pri' : ''}" data-mmini="${esc(t.name)}">He empezado</button>`}
     ${emp || hecho || hoyToca ? (() => { const ph = (D.partes || []).filter(x => x.tarea === t.name && f10(x.fecha) === hoy), h = ph.reduce((a, x) => a + (x.horas || 0), 0); const ext = montadorDe(t.tecnico)?.tipo === 'Externo' && (puede('finanzas') || puede('ajustes')); return (ext ? `<button data-parteext="${esc(t.name)}">Parte con foto</button> ` : '') + (ph.length ? `<span class="tag ok">Parte de hoy: ${h} h${ph.some(x => x.causa) ? ' · incidencia' : ''}</span> <button class="lnk" data-mmparte="${esc(t.name)}">+ otro</button>` : `<button class="pri" data-mmrapido="${esc(t.name)}" title="Guarda el parte de hoy con la jornada normal, sin incidencias">✓ Hoy ${jornadaHoras()} h, todo normal</button> <button data-mmparte="${esc(t.name)}">Otras horas o incidencia</button>`); })() : ''}</div></div>`; }).join('') || '<p class="vacio">No tienes montajes programados.</p>'}</div>`;
}
// Parte en un toque: jornada normal (TV Ajustes.jornada_horas, 8 h por defecto), sin incidencia y con los km de la obra si los tiene.
const jornadaHoras = () => +(D.ajustes?.jornada_horas) || 8;
async function parteRapido(tid) {
  const t = D.proyectos.flatMap(p => p.tareas).find(x => x.name === tid), pr = D.proyectos.find(p => p.name === t.project), mon = montadorDe(t.tecnico);
  if ((D.partes || []).some(x => x.tarea === tid && f10(x.fecha) === hoy)) throw new Error('Ya hay un parte de hoy en esta obra');
  await crearParte({ t, mon, fecha: hoy, horas: jornadaHoras(), actividad: ACTIVIDADES[0], causa: '', nota: '', origen: 'App · un toque · ' + (USUARIO.nombre || USUARIO.id), desp: { km: pr?.km_obra || 0, viaje_horas: 0, dietas: 0, peajes: 0 } });
  await recargar(); toast(`Parte guardado: ${jornadaHoras()} h hoy en ${sinDemo(pr?.customer || pr?.name || '')}`);
}
async function confirmarMontaje(nombre, fin, extra = {}) {
  const t = D.proyectos.flatMap(p => p.tareas).find(x => x.name === nombre); if (!t) throw new Error('No encuentro el montaje');
  const c = fin ? { act_end_date: hoy, exp_end_date: hoy, status: 'Completed', progress: 100, completed_on: hoy } : { act_start_date: hoy, status: 'Working', exp_start_date: hoy, ...(f10(t.exp_end_date) < hoy ? { exp_end_date: hoy } : {}) };
  if (fin && !t.act_start_date) Object.assign(c, { act_start_date: f10(t.exp_start_date) <= hoy ? f10(t.exp_start_date) : hoy }); if (fin && f10(t.exp_start_date) > hoy) c.exp_start_date = hoy;
  Object.assign(c, extra); await fijar('Task', nombre, c); await tras(t.project); toast(fin ? 'Montaje acabado: administración ya puede facturar' : 'Inicio confirmado');
}
// Avisos por email: notificaciones de ERPNext (diarias, por fecha). Se activan aquí; los destinatarios fijos salen de los parámetros.
const NOTIF = { 'TV · Montaje mañana': null, 'TV · Montaje sin confirmar': null, 'TV · Facturar al empezar el montaje': 'email_administracion', 'TV · Facturar al acabar el montaje': 'email_administracion', 'TV · Proveedor retrasado': 'email_compras' };
async function sincronizarAvisos(activo) {
  for (const [n, k] of Object.entries(NOTIF)) { const d = await leer('Notification', n); d.enabled = activo ? 1 : 0;
    if (k && D.ajustes?.[k]) { const r = d.recipients.find(x => x.cc); if (r) r.cc = D.ajustes[k]; else d.recipients.push({ cc: D.ajustes[k] }); }
    await call('frappe.client.save', { doc: d }); }
}
// ---------------------------------------------------------------- ETAPA 4 · parte diario del montador y pantallas de control (costes, márgenes, ocupación, estándares)
const ACTIVIDADES = ['Mecánica', 'Puertas', 'Cabina', 'Eléctrica', 'Puesta en marcha', 'Revisión', 'Desplazamiento', 'Espera'];
const NO_PRODUCTIVAS = ['Desplazamiento', 'Espera'];
const causasRetraso = () => String(D.ajustes?.causas_retraso || 'Falta material o pieza\nObra no preparada (hueco u obra civil)\nCliente ausente o cambia algo\nDefecto de fábrica\nError de medida\nClimatología\nOtro montaje urgente\nOtra').split('\n').map(x => x.trim()).filter(Boolean);
const diasLab = (a, b) => { if (!a || !b || b < a) return 0; let n = 0, d = a; while (d <= b) { if (laborable(d)) n++; d = masDias(d, 1); } return n; };
const partesDe = (montador, a, b) => (D.partes || []).filter(x => (x.montador || x.operario) === montador && (!a || f10(x.fecha) >= a) && (!b || f10(x.fecha) <= b));
const montadorDe = nombre => (D.montadores || []).find(a => a.nombre === nombre);
const costeHoraMontador = m => { const e = m?.empleado && (D.empleados || []).find(x => x.name === m.empleado); return e?.coste_hora || costeHoraMedio(); };
const mediana = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const barra = (v, max, color = '#4a6fa5') => `<span style="display:inline-block;height:10px;width:${max ? Math.max(2, Math.round(Math.abs(v) / max * 160)) : 0}px;background:${color};border-radius:2px;vertical-align:middle"></span>`;

// Montaje real frente a estándar: días laborables de cada fase (real si el montador confirmó, si no previsto) y la causa si se alargó.
function montajeReal(pr) {
  const { f1, f2 } = fasesDe(pr), dos = pr.fases_montaje === 'En 2 fases', m = modeloDe(pr); if (!f1 || !f1.exp_start_date) return null;
  const fs = [f1, dos && f2].filter(t => t && t.exp_start_date), ult = fs[fs.length - 1];
  const dur = t => diasLab(f10(t.act_start_date) || f10(t.exp_start_date), f10(t.act_end_date) || f10(t.exp_end_date) || f10(t.exp_start_date));
  const reales = fs.map(dur), real = reales.reduce((a, b) => a + b, 0);
  const estF = [+(m?.dias_montaje_f1 || 0), +(m?.dias_montaje_f2 || 0)], est = estF[0] + estF[1] || null;
  const fin = f10(ult.act_end_date) || f10(ult.exp_end_date), acabado = !!ult.act_end_date || ult.status === 'Completed' || (fin && fin < hoy);
  const causa = ult.causa_retraso || f1.causa_retraso || '', nota = ult.nota_retraso || f1.nota_retraso || '';
  const incid = (D.partes || []).filter(x => x.proyecto === pr.name && x.causa);
  return { pr, m, dos, f1, f2, ult, ini: f10(f1.act_start_date) || f10(f1.exp_start_date), fin, real, reales, est, estF, desv: est ? real - est : null, acabado, confirmado: !!ult.act_end_date, causa, nota, incid, montador: f1.tecnico || '' };
}
// Parte diario desde el móvil: horas, actividad e incidencia con su causa. Si el montador es propio y tiene empleado, sus horas van a ERPNext como parte de horas (coste de la obra).
// Desplazamiento del día: km ida y vuelta (se propone el de la obra), horas de viaje, dietas y peajes. Coste = km × tarifa + viaje × coste/hora + dietas + peajes.
const tarifaKm = () => +(D.ajustes?.tarifa_km) || 0.26, dietaDia = () => +(D.ajustes?.dieta_dia) || 0;
const costeDesp = x => (x.km || 0) * tarifaKm() + (x.viaje_horas || 0) * costeHoraMedio() + (x.dietas || 0) + (x.peajes || 0);
function camposDesp(pr) {
  return `<details class="sec" ${pr?.km_obra ? '' : 'open'}><summary><b>Desplazamiento</b> <small style="color:var(--mut)">${pr?.km_obra ? `obra a ${fmtN(pr.km_obra)} km ida y vuelta` : 'km, viaje, dietas y peajes'}</small></summary>
   <div class="dos"><label>Km ida y vuelta<input name="km" type="number" min="0" step="1" inputmode="numeric" value="${pr?.km_obra || ''}"></label><label>Horas de viaje<input name="viaje_horas" type="number" min="0" step="0.25" inputmode="decimal"></label></div>
   <div class="dos"><label>Dietas €<input name="dietas" type="number" min="0" step="0.01" inputmode="decimal"></label><label>Peajes y parking €<input name="peajes" type="number" min="0" step="0.01" inputmode="decimal"></label></div>
   ${pr && !pr.km_obra ? `<label class="chk"><input type="checkbox" name="guardar_km" checked> Guardar estos km como la distancia de la obra</label>` : ''}</details>`;
}
async function leerDesp(f, pr) {
  const d = { km: +f.km?.value || 0, viaje_horas: +f.viaje_horas?.value || 0, dietas: +f.dietas?.value || 0, peajes: +f.peajes?.value || 0 };
  if (pr && !pr.km_obra && d.km && f.guardar_km?.checked) { await fijar('Project', pr.name, { km_obra: d.km }); pr.km_obra = d.km; }
  return d;
}
function formParteMontador(tid) {
  const t = D.proyectos.flatMap(p => p.tareas).find(x => x.name === tid), pr = D.proyectos.find(p => p.name === t.project), mon = montadorDe(t.tecnico), emp = mon?.empleado && (D.empleados || []).find(e => e.name === mon.empleado);
  const hoyYa = (D.partes || []).filter(x => x.tarea === tid && f10(x.fecha) === hoy);
  abrirCajon(`Parte de hoy · ${sinDemo(pr.customer || pr.name)}`, `
   <p class="lead" style="margin:0">${esc(t.tecnico || '')} · ${esc(t.subject.replace('Montaje · ', ''))}${hoyYa.length ? ` · ya hay ${hoyYa.reduce((a, x) => a + (x.horas || 0), 0)} h hoy` : ''}</p>
   <div class="dos"><label>Fecha<input name="fecha" type="date" required value="${hoy}" max="${hoy}"></label><label>Horas<input name="horas" type="number" step="0.5" min="0" max="16" required value="8"></label></div>
   <label>Qué has hecho<select name="actividad">${ACTIVIDADES.map(a => `<option>${a}</option>`).join('')}</select></label>
   <label>¿Alguna incidencia?<select name="causa"><option value="">No, todo normal</option>${causasRetraso().map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
   <label>Nota <small>opcional, obligatoria si hay incidencia</small><textarea name="nota" rows="2"></textarea></label>
   ${camposDesp(pr)}
   <p class="lead" style="margin:0;font-size:12px">${emp ? 'Tus horas suman al coste de la obra en ERPNext.' : mon?.tipo === 'Externo' ? 'Montador externo: el coste va por su factura; el parte cuenta para la ocupación y los plazos.' : 'Este montador no está enlazado a un empleado: el parte cuenta para la ocupación, pero sus horas no suman coste en ERPNext. Enlázalo en Montadores y parámetros.'}</p>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar parte</button>`,
  async f => { const d = Object.fromEntries(new FormData(f)), h = +d.horas || 0; if (d.causa && !d.nota.trim()) throw new Error('Cuenta brevemente la incidencia en la nota');
    await crearParte({ t, mon, fecha: d.fecha, horas: h, actividad: d.actividad, causa: d.causa, nota: d.nota, origen: 'App · ' + (USUARIO.nombre || USUARIO.id), desp: await leerDesp(f, pr) });
    await recargar(); toast(d.causa ? 'Parte guardado con incidencia' : 'Parte guardado'); });
}
// Al acabar: si el montaje dura más que el estándar del modelo, se pide la causa (queda en la fase, para la pantalla de desviaciones).
function formAcabarMontaje(tid) {
  const t = D.proyectos.flatMap(p => p.tareas).find(x => x.name === tid), pr = D.proyectos.find(p => p.name === t.project), x = montajeReal(pr);
  const esUltima = x && x.ult.name === tid, realHoy = x ? x.real - x.reales[x.reales.length - 1] + diasLab(f10(t.act_start_date) || f10(t.exp_start_date), hoy) : 0;
  if (!esUltima || !x.est || realHoy <= x.est) return accion(() => confirmarMontaje(tid, true));
  abrirCajon(`Montaje acabado · ${sinDemo(pr.customer || pr.name)}`, `
   <p class="lead" style="margin:0">El ${esc(x.m?.item_code || 'modelo')} tiene un estándar de <b>${x.est} días</b> y este montaje ha llevado <b>${realHoy}</b> (+${realHoy - x.est}). ¿Por qué?</p>
   <label>Causa principal<select name="causa" required><option value="">Elige…</option>${causasRetraso().map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
   <label>Nota<textarea name="nota" rows="2"></textarea></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Acabado</button>`,
  async f => confirmarMontaje(tid, true, { causa_retraso: f.causa.value, nota_retraso: f.nota.value.trim() || null }));
}

// Pantalla 4 · duraciones estándar por modelo frente a las reales, por montador, y las causas.
function vEstandar() {
  const xs = D.proyectos.filter(p => p.sales_order && !p.sin_montaje && p.status !== 'Cancelled').map(montajeReal).filter(Boolean), ac = xs.filter(x => x.acabado), dir = puede('ajustes');
  const porModelo = {}; ac.forEach(x => { const k = x.m?.item_code || 'Sin modelo'; (porModelo[k] = porModelo[k] || []).push(x); });
  const porMont = {}; ac.forEach(x => { (porMont[x.montador || '—'] = porMont[x.montador || '—'] || []).push(x); });
  const causas = {}; ac.filter(x => x.causa).forEach(x => { causas[x.causa] = (causas[x.causa] || { n: 0, dias: 0, partes: 0 }); causas[x.causa].n++; causas[x.causa].dias += Math.max(0, x.desv || 0); });
  (D.partes || []).filter(p => p.causa).forEach(p => { causas[p.causa] = (causas[p.causa] || { n: 0, dias: 0, partes: 0 }); causas[p.causa].partes++; });
  const cmax = Math.max(1, ...Object.values(causas).map(c => c.n + c.partes)), med = a => a.length ? Math.round(a.reduce((s, v) => s + v, 0) / a.length * 10) / 10 : '—';
  const enPlazo = a => { const c = a.filter(x => x.est); return c.length ? Math.round(c.filter(x => x.desv <= 0).length / c.length * 100) + ' %' : '—'; };
  return `<p class="lead">Cada modelo tiene unos días estándar de montaje (Montadores y parámetros). Aquí se comparan con los reales, en días laborables, de los montajes acabados: los confirmados por el montador en «Mis montajes» y, si no, los programados.</p>
  <div class="kpis"><div class="kpi"><small>Montajes acabados</small><b>${ac.length}</b><span>${ac.filter(x => x.confirmado).length} confirmados por el montador</span></div>
   <div class="kpi"><small>En plazo</small><b>${enPlazo(ac)}</b><span>real ≤ estándar</span></div>
   <div class="kpi"><small>Desviación media</small><b>${med(ac.filter(x => x.est).map(x => x.desv))} d</b><span>días sobre el estándar</span></div>
   <div class="kpi"><small>Días perdidos</small><b style="color:var(--red)">${ac.reduce((t, x) => t + Math.max(0, x.desv || 0), 0)}</b><span>sobre el estándar</span></div></div>
  <h2>Por modelo</h2><table style="font-size:13px"><tr><th>Modelo</th><th class="n">Estándar</th><th class="n">Montajes</th><th class="n">Real medio</th><th class="n">Desviación media</th><th class="n">En plazo</th><th class="n">Sugerido</th><th></th></tr>${Object.entries(porModelo).map(([k, a]) => { const e = a[0].est, f1 = mediana(a.map(x => x.reales[0])), f2 = mediana(a.filter(x => x.dos).map(x => x.reales[1] || 0)), sug = Math.round(f1 || 0) + Math.round(f2 || 0);
    return `<tr><td>${esc(k)}${a[0].m ? `<br><small>${esc(a[0].m.item_name)}</small>` : ''}</td><td class="n">${e ? e + ' d' + (a[0].estF[1] ? ` <small>(${a[0].estF[0]} + ${a[0].estF[1]})</small>` : '') : '—'}</td><td class="n">${a.length}</td><td class="n">${med(a.map(x => x.real))} d</td><td class="n" style="${a.some(x => x.desv > 0) ? 'color:var(--red)' : ''}">${med(a.filter(x => x.est).map(x => x.desv))}</td><td class="n">${enPlazo(a)}</td>
     <td class="n">${a.length >= 3 ? sug + ' d' : '<small>con 3 o más</small>'}</td><td>${dir && a.length >= 3 && a[0].m && sug && sug !== e ? `<button class="lnk" data-usarest="${esc(k)}|${Math.round(f1 || 0)}|${Math.round(f2 || 0)}">usar como estándar</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="8" class="vacio">Aún no hay montajes acabados.</td></tr>'}</table>
  <h2>Por montador</h2><table style="font-size:13px"><tr><th>Montador</th><th class="n">Montajes</th><th class="n">Real medio</th><th class="n">Desviación media</th><th class="n">En plazo</th><th class="n">Incidencias en partes</th></tr>${Object.entries(porMont).map(([k, a]) => `<tr><td>${esc(k)}</td><td class="n">${a.length}</td><td class="n">${med(a.map(x => x.real))} d</td><td class="n">${med(a.filter(x => x.est).map(x => x.desv))}</td><td class="n">${enPlazo(a)}</td><td class="n">${partesDe(k).filter(p => p.causa).length}</td></tr>`).join('') || '<tr><td colspan="6" class="vacio">—</td></tr>'}</table>
  <h2>Causas</h2><p class="lead" style="font-size:13px;margin:0">Montajes que se alargaron (causa al pulsar «He acabado») e incidencias anotadas en los partes diarios.</p>
  <table style="font-size:13px"><tr><th>Causa</th><th class="n">Montajes retrasados</th><th class="n">Días perdidos</th><th class="n">Partes con incidencia</th><th></th></tr>${Object.entries(causas).sort((a, b) => (b[1].n + b[1].partes) - (a[1].n + a[1].partes)).map(([k, c]) => `<tr><td>${esc(k)}</td><td class="n">${c.n}</td><td class="n">${c.dias}</td><td class="n">${c.partes}</td><td>${barra(c.n + c.partes, cmax, '#c62828')}</td></tr>`).join('') || '<tr><td colspan="5" class="vacio">Sin causas registradas todavía.</td></tr>'}</table>
  <h2>Detalle</h2><table style="font-size:13px"><tr><th>Obra</th><th>Modelo</th><th>Montador</th><th>Fechas</th><th class="n">Estándar</th><th class="n">Real</th><th class="n">Desv.</th><th>Causa</th></tr>${xs.sort((a, b) => (b.fin || '').localeCompare(a.fin || '')).map(x => `<tr><td><button class="lnk" data-programar="${esc(x.pr.name)}">${esc(sinDemo(x.pr.customer || x.pr.name))}</button></td><td>${esc(x.m?.item_code || '—')}</td><td>${esc(x.montador)}</td><td><small>${fmt(x.ini)} → ${fmt(x.fin)}${x.acabado ? '' : ' · en curso'}${x.confirmado ? ' ✓' : ''}</small></td><td class="n">${x.est || '—'}</td><td class="n">${x.real}</td><td class="n" style="${x.desv > 0 ? 'color:var(--red);font-weight:600' : ''}">${x.desv == null ? '—' : (x.desv > 0 ? '+' : '') + x.desv}</td><td><small>${esc(x.causa || (x.desv > 0 && x.acabado ? 'sin causa' : ''))}${x.nota ? ' · ' + esc(x.nota) : ''}${x.incid.length ? ` · ${x.incid.length} incidencia(s) en partes` : ''}</small></td></tr>`).join('')}</table>`;
}
// Pantalla 3 · ocupación real de los montadores: días con parte frente a días laborables, horas productivas y coste.
function rangoOcup() { const k = st.ocper || 'mes', d = pd(hoy), y = d.getFullYear(), mth = d.getMonth(), z = n => String(n).padStart(2, '0');
  if (k === 'mesant') { const a = new Date(y, mth - 1, 1), b = new Date(y, mth, 0); return [iso(a), iso(b), 'Mes anterior']; }
  if (k === '3m') return [iso(new Date(y, mth - 2, 1)), hoy, 'Últimos 3 meses']; if (k === 'ano') return [`${y}-01-01`, hoy, 'Este año'];
  return [`${y}-${z(mth + 1)}-01`, hoy, 'Este mes']; }
function vOcupacion() {
  const [a, b, tit] = rangoOcup(), hasta = b > hoy ? hoy : b, labs = []; for (let d = a; d <= hasta; d = masDias(d, 1)) if (laborable(d)) labs.push(d);
  const oc = ocupaciones(null), ms = (D.montadores || []).filter(m => m.activo);
  const filas = ms.map(m => { const ps = partesDe(m.nombre, a, hasta), dP = new Set(ps.map(p => f10(p.fecha))), prog = labs.filter(d => oc.some(o => o.quien === m.nombre && o.ini <= d && o.fin >= d));
    const h = ps.reduce((t, p) => t + (p.horas || 0), 0), hp = ps.filter(p => !NO_PRODUCTIVAS.includes(p.actividad)).reduce((t, p) => t + (p.horas || 0), 0), sinParte = prog.filter(d => d < hoy && !dP.has(d)).length;
    return { m, dP: dP.size, prog: prog.length, h, hp, sinParte, inc: ps.filter(p => p.causa).length, coste: m.tipo === 'Propio' ? h * costeHoraMontador(m) : null, obras: new Set(ps.map(p => p.proyecto)).size }; });
  const L = labs.length || 1, T = k => filas.reduce((t, f) => t + (f[k] || 0), 0), pct = (x, y) => y ? Math.round(x / y * 100) + ' %' : '—';
  return `<p class="lead">Ocupación real a partir de los partes diarios de «Mis montajes»: días con parte frente a días laborables del periodo. «Programados» son los días que el tablero les tenía asignados.</p>
  <div class="bar">${[['mes', 'Este mes'], ['mesant', 'Mes anterior'], ['3m', 'Últimos 3 meses'], ['ano', 'Este año']].map(([k, t]) => `<button data-ocper="${k}" class="${(st.ocper || 'mes') === k ? 'on' : ''}">${t}</button>`).join('')}<small style="color:var(--mut);margin-left:auto">${tit}: ${fmt(a)} → ${fmt(hasta)} · ${labs.length} días laborables</small></div>
  <div class="kpis"><div class="kpi"><small>Ocupación real</small><b>${pct(T('dP'), L * (ms.length || 1))}</b><span>días con parte / laborables</span></div>
   <div class="kpi"><small>Programado</small><b>${pct(T('prog'), L * (ms.length || 1))}</b><span>según el tablero</span></div>
   <div class="kpi"><small>Horas productivas</small><b>${pct(T('hp'), T('h'))}</b><span>${T('h')} h registradas · sin desplazamiento ni espera</span></div>
   <div class="kpi"><small>Días programados sin parte</small><b style="${T('sinParte') ? 'color:var(--red)' : ''}">${T('sinParte')}</b><span>el montador no ha hecho el parte</span></div></div>
  <table style="font-size:13px"><tr><th>Montador</th><th>Tipo</th><th class="n">Días con parte</th><th class="n">Ocupación</th><th class="n">Programados</th><th class="n">Sin parte</th><th class="n">Horas</th><th class="n">Productivas</th><th class="n">Incidencias</th><th class="n">Obras</th>${puede('costes') ? '<th class="n">Coste horas</th>' : ''}</tr>
  ${filas.map(f => `<tr><td>${esc(f.m.nombre)}</td><td><small>${esc(f.m.tipo || '')}</small></td><td class="n">${f.dP} / ${labs.length}</td><td class="n">${barra(f.dP, L)} ${pct(f.dP, L)}</td><td class="n">${f.prog}</td><td class="n" style="${f.sinParte ? 'color:var(--red)' : ''}">${f.sinParte}</td><td class="n">${f.h}</td><td class="n">${pct(f.hp, f.h)}</td><td class="n">${f.inc}</td><td class="n">${f.obras}</td>${puede('costes') ? `<td class="n">${f.coste == null ? '<small>por factura</small>' : eur(f.coste)}</td>` : ''}</tr>`).join('')}</table>
  ${tablaPartes(a, hasta)}
  <p class="lead" style="font-size:12px">El coste de los propios es horas × coste/hora de su empleado (o el medio si no está enlazado). El de los externos va por la factura de su pedido de montaje.</p>`;
}
// Pantalla 2 · margen por tipo de producto: familia, modelo o canal.
function vMargenes() {
  const G = st.mgr || 'familia', E = st.mest || 'todas', obras = D.proyectos.filter(p => p.sales_order && p.status !== 'Cancelled' && (E === 'todas' || (E === 'abiertas' ? p.status === 'Open' : p.status === 'Completed'))).map(p => { const r = rentabilidad(p), m = modeloDe(p), so = r.so;
    return { p, m, venta: r.T.venta, pres: r.T.previsto, cierre: r.T.cierre, k: G === 'modelo' ? (m ? m.item_code + ' · ' + m.item_name : 'Sin modelo') : G === 'canal' ? (so ? canalDePedido(so) : '—') || 'Sin origen' : (m?.item_group || 'Sin familia') }; }).filter(o => o.venta > 0);
  const g = {}; obras.forEach(o => (g[o.k] = g[o.k] || []).push(o));
  const fil = Object.entries(g).map(([k, a]) => { const V = a.reduce((t, o) => t + o.venta, 0), C = a.reduce((t, o) => t + o.cierre, 0), P = a.reduce((t, o) => t + o.pres, 0), pm = o => (o.venta - o.cierre) / o.venta * 100, s = [...a].sort((x, y) => pm(y) - pm(x));
    return { k, a, V, M: V - C, pct: V ? (V - C) / V * 100 : 0, pPres: V ? (V - P) / V * 100 : 0, desv: P - C, mejor: s[0], peor: s[s.length - 1], pm }; }).sort((x, y) => y.V - x.V);
  const TV = fil.reduce((t, f) => t + f.V, 0), TM = fil.reduce((t, f) => t + f.M, 0), obj = CFG.margenObjetivo;
  return `<h1>Margen por producto</h1><p class="lead">Margen al cierre (venta − coste real o previsto al cierre, sin IVA) agrupado por tipo de producto. La línea de objetivo es el ${obj} %. Pulsa una obra para ver su detalle.</p>
  <div class="bar">${[['familia', 'Por familia'], ['modelo', 'Por modelo'], ['canal', 'Por canal']].map(([k, t]) => `<button data-mgr="${k}" class="${G === k ? 'on' : ''}">${t}</button>`).join('')}<span style="width:16px"></span>${[['todas', 'Todas'], ['abiertas', 'En curso'], ['cerradas', 'Terminadas']].map(([k, t]) => `<button data-mest="${k}" class="${E === k ? 'on' : ''}">${t}</button>`).join('')}</div>
  <div class="kpis"><div class="kpi"><small>Venta</small><b>${eur(TV)}</b><span>${obras.length} obra(s)</span></div><div class="kpi"><small>Margen al cierre</small><b style="${TV && TM / TV * 100 < obj ? 'color:var(--red)' : ''}">${eur(TM)}</b><span>${TV ? pc(TM / TV * 100) : '—'} · objetivo ${obj} %</span></div></div>
  <table style="font-size:13px"><tr><th>${G === 'modelo' ? 'Modelo' : G === 'canal' ? 'Canal' : 'Familia'}</th><th class="n">Obras</th><th class="n">Venta</th><th class="n">Margen</th><th>Margen % (│ objetivo)</th><th class="n">Presupuestado</th><th class="n">Desviación</th><th>Mejor · peor obra</th></tr>
  ${fil.map(f => `<tr><td><b>${esc(f.k)}</b></td><td class="n">${f.a.length}</td><td class="n">${eur(f.V)}</td><td class="n" style="${f.M < 0 ? 'color:var(--red)' : ''}">${eur(f.M)}</td>
   <td><span style="position:relative;display:inline-block;width:170px;height:12px;background:var(--soft);vertical-align:middle"><span style="position:absolute;left:0;top:0;bottom:0;width:${Math.max(0, Math.min(100, f.pct / 50 * 100))}%;background:${f.pct < obj ? '#c62828' : '#2e7d4f'}"></span><span style="position:absolute;left:${obj / 50 * 100}%;top:-2px;bottom:-2px;border-left:2px solid #111"></span></span> ${pc(f.pct)}</td>
   <td class="n">${pc(f.pPres)}</td><td class="n" style="${f.desv < 0 ? 'color:var(--red)' : ''}">${eur(f.desv)}</td>
   <td><small><button class="lnk" data-v="rentabilidad" data-rentp="${esc(f.mejor.p.name)}">${esc(sinDemo(f.mejor.p.customer || f.mejor.p.name))}</button> ${pc(f.pm(f.mejor))}${f.a.length > 1 ? ` · <button class="lnk" data-v="rentabilidad" data-rentp="${esc(f.peor.p.name)}">${esc(sinDemo(f.peor.p.customer || f.peor.p.name))}</button> ${pc(f.pm(f.peor))}` : ''}</small></td></tr>`).join('') || '<tr><td colspan="8" class="vacio">Sin obras.</td></tr>'}</table>`;
}
// Pantalla 1 · costes teóricos (escandallo del presupuesto por partida) frente a reales, pedido a pedido.
function vCostes() {
  const obras = D.proyectos.filter(p => p.sales_order && p.status !== 'Cancelled').map(p => ({ p, r: rentabilidad(p), m: modeloDe(p) })).filter(o => o.r.T.venta > 0).map(o => ({ ...o, desv: o.r.T.previsto - o.r.T.cierre })).sort((a, b) => a.desv - b.desv);
  const T = k => obras.reduce((t, o) => t + (o.r.T[k] || 0), 0), ab = st.costesExp;
  return `<h1>Costes teóricos vs reales</h1><p class="lead">Por pedido: el coste <b>teórico</b> es el escandallo del presupuesto (pedidos de compra del plan y horas previstas de nuestro equipo); el <b>real</b>, lo recibido, facturado y las horas de los partes; la <b>previsión al cierre</b> suma lo que falta por recibir. Primero los que más se desvían. Pulsa un pedido para ver sus partidas.</p>
  <div class="kpis"><div class="kpi"><small>Coste teórico</small><b>${eur(T('previsto'))}</b><span>${obras.length} pedido(s)</span></div><div class="kpi"><small>Real a hoy</small><b>${eur(T('real'))}</b><span>recibido, facturado y horas</span></div>
   <div class="kpi"><small>Previsión al cierre</small><b>${eur(T('cierre'))}</b><span>real + pendiente</span></div><div class="kpi"><small>Desviación</small><b style="${T('previsto') - T('cierre') < 0 ? 'color:var(--red)' : ''}">${eur(T('previsto') - T('cierre'))}</b><span>negativa = cuesta más de lo previsto</span></div></div>
  <table style="font-size:13px"><tr><th>Pedido</th><th>Modelo</th><th class="n">Venta</th><th class="n">Teórico</th><th class="n">Real a hoy</th><th class="n">Al cierre</th><th class="n">Desviación</th><th class="n">Sobrecoste</th><th class="n">Horas propias prev. / reales</th></tr>
  ${obras.map(o => { const hP = o.p.tareas.filter(t => !Object.values(FASE_PARTIDA).some(f => f[0].test(t.subject))).reduce((t, x) => t + (x.expected_time || 0), 0), hR = Math.max((D.horas || []).filter(h => h.project === o.p.name).reduce((t, h) => t + (h.hours || 0), 0), (D.partes || []).filter(x => x.proyecto === o.p.name && !x.orden_fabricacion).reduce((t, x) => t + (x.horas || 0), 0));
    return `<tr><td><button class="lnk" data-costesexp="${esc(o.p.name)}">${ab === o.p.name ? '▾' : '▸'} <b>${esc(sinDemo(o.p.customer || o.p.name))}</b></button><br><small>${esc(o.p.sales_order)}</small></td><td>${esc(o.m?.item_code || '—')}</td><td class="n">${eur(o.r.T.venta)}</td><td class="n">${eur(o.r.T.previsto)}</td><td class="n">${eur(o.r.T.real)}</td><td class="n">${eur(o.r.T.cierre)}</td>
     <td class="n" style="${o.desv < -0.5 ? 'color:var(--red);font-weight:600' : ''}">${eur(o.desv)}</td><td class="n" style="${o.desv < -0.5 ? 'color:var(--red)' : ''}">${o.r.T.previsto && o.desv < -0.5 ? '+' + pc(-o.desv / o.r.T.previsto * 100) : '—'}</td><td class="n">${Math.round(hP)} / ${Math.round(hR)} h</td></tr>
    ${ab === o.p.name ? `<tr><td colspan="9" style="background:var(--soft)"><table style="font-size:12px;margin:4px 0"><tr><th>Partida</th><th class="n">Venta</th><th class="n">Teórico</th><th class="n">Comprometido</th><th class="n">Real</th><th class="n">Al cierre</th><th class="n">Desviación</th><th>Documentos</th></tr>
      ${o.r.filas.map(f => `<tr><td>${esc(f.p)}${f.horas ? ` <small>${f.horas} h</small>` : ''}</td><td class="n">${eur(f.venta)}</td><td class="n">${eur(f.previsto)}</td><td class="n">${eur(f.comprometido || 0)}</td><td class="n">${eur(f.real)}</td><td class="n">${eur(f.cierre)}</td><td class="n" style="${f.previsto - f.cierre < -0.5 ? 'color:var(--red)' : ''}">${eur(f.previsto - f.cierre)}</td><td><small>${(f.docs || []).slice(0, 4).map(([dt, n]) => erpDoc(dt, n)).join(' ')}</small></td></tr>`).join('')}
      ${o.r.extras.map(e => `<tr><td colspan="8"><small>Adicional de ${esc(sinDemo(e.po.supplier))}: ${esc(e.extra_concepto || '')} · ${eur(e.extra_importe)}${e.extra_repercutido ? ' · repercutido' : ' · no repercutido'}</small></td></tr>`).join('')}
      </table><button class="lnk" data-v="rentabilidad" data-rentp="${esc(o.p.name)}">ver la obra completa en Rentabilidad</button></td></tr>` : ''}`; }).join('') || '<tr><td colspan="9" class="vacio">Sin pedidos.</td></tr>'}</table>
  <p class="lead" style="font-size:12px">El escandallo va por partidas. Para bajar a cada componente del equipo (cabina, puertas, maniobra, horas de fábrica) hace falta que ON LEVEL cargue el coste de cada componente en sus listas de materiales.</p>`;
}

// ---------------------------------------------------------------- PARTES: enlace personal del montador (sin usuario) y partes de externos con foto
// Un parte sale siempre de crearParte: queda como TV Parte en ERPNext y, si el montador es un empleado, sus horas como parte de horas (coste de la obra).
async function crearParte({ t, mon, fecha, horas, actividad, causa, nota, archivo, origen, desp }) {
  const emp = mon?.empleado && (D.empleados || []).find(e => e.name === mon.empleado), h = +horas || 0;
  const desc = [actividad, causa ? 'Incidencia: ' + causa : '', (nota || '').trim()].filter(Boolean).join(' · ');
  let ts = null;
  if (emp && h > 0) ts = await validar(await crear({ doctype: 'Timesheet', company: CFG.empresa, employee: emp.name, parent_project: t.project, note: desc,
    time_logs: [{ activity_type: 'Trabajo en obra', from_time: fecha + ' 08:00:00', hours: h, to_time: fecha + ' ' + String(8 + Math.min(15, Math.ceil(h))).padStart(2, '0') + ':00:00', project: t.project, task: t.name, costing_rate: emp.coste_hora || costeHoraMedio(), is_billable: 0, description: desc }] })).catch(e => { toast('Parte guardado, pero no el parte de horas: ' + e.message, true); return null; });
  const g = await crear({ doctype: 'TV Parte', empresa: CFG.empresa, proyecto: t.project, tarea: t.name, fecha, montador: mon?.nombre || t.tecnico, operario: mon?.nombre || t.tecnico, empleado: emp ? emp.name : null, timesheet: ts?.name || null, horas: h, avance: t.progress || 0, hito: causa ? 'Incidencia' : 'Avance', actividad, causa: causa || null, descripcion: desc || actividad, origen , ...(desp || {})});
  if (archivo) { const url = await subirArchivo(archivo, 'TV Parte', g.name, 'adjunto', true).catch(() => null); if (url) await fijar('TV Parte', g.name, { adjunto: url }); }
  return g;
}
const tareasMontaje = (montador, dias = 10) => D.proyectos.filter(p => p.status !== 'Cancelled' && !p.sin_montaje).flatMap(p => { const { f1, f2 } = fasesDe(p); return [f1, f2].filter(t => t && t.tecnico && t.exp_start_date && (!montador || t.tecnico === montador) && (!t.act_end_date || f10(t.act_end_date) >= masDias(hoy, -dias)) && f10(t.exp_start_date) <= masDias(hoy, 30)).map(t => ({ p, t })); }).sort((a, b) => f10(a.t.exp_start_date).localeCompare(f10(b.t.exp_start_date)));
const RUTA_PARTE = token => `parte/${token}`;
// Página personal: la crea o la actualiza con las obras que el montador tiene asignadas. Se rehace al programar montajes.
async function publicarEnlaceParte(nombre, nuevo) {
  const mon = await leer('TV Montador', nombre); let token = mon.token;
  if (!token || nuevo) { const a = new Uint8Array(18); crypto.getRandomValues(a); const viejo = token; token = [...a].map(x => x.toString(16).padStart(2, '0')).join('');
    if (viejo) { const ex = await lista('Web Page', ['name'], [['route', '=', RUTA_PARTE(viejo)]], null, 5); for (const w of ex) await fijar('Web Page', w.name, { published: 0 }); }
    await fijar('TV Montador', nombre, { token }); }
  const obras = tareasMontaje(mon.nombre, 15).map(({ p, t }) => ({ tarea: t.name, proyecto: p.name, nombre: sinDemo(p.customer || p.project_name || p.name), poblacion: poblacionDe(p), fase: t.subject.replace('Montaje · ', ''), ini: f10(t.exp_start_date), fin: f10(t.exp_end_date) }));
  const datos = JSON.stringify({ token, montador: mon.nombre, obras, causas: causasRetraso(), actividades: ACTIVIDADES, jornada: jornadaHoras(), actualizado: hoy }).replace(/</g, '\\u003c').replace(/\{\{/g, '{ {').replace(/\{%/g, '{ %');
  const html = `<div style="padding:40px;font:16px sans-serif">Cargando…</div><script type="application/json" id="tv-parte-data">${datos}</script>`;
  const pTV = (await lista('Web Page', ['name'], [['route', 'in', ['operativa', 'tv']]], null, 1))[0], jsTV = pTV ? (await leer('Web Page', pTV.name)).javascript : '';
  const ex = await lista('Web Page', ['name'], [['route', '=', RUTA_PARTE(token)]], 'creation asc', 1);
  if (ex.length) await fijar('Web Page', ex[0].name, { main_section_html: html, published: 1, javascript: cargador(fijadaDe(jsTV), pruebasDe(jsTV)) });
  else await crear({ doctype: 'Web Page', title: `Partes de ${mon.nombre}`, route: RUTA_PARTE(token), published: 1, content_type: 'HTML', full_width: 1, show_title: 0, main_section_html: html, javascript: cargador(fijadaDe(jsTV), pruebasDe(jsTV)), meta_title: 'Partes de trabajo · TECNI-VALLÈS' });
  return `${location.origin}/${RUTA_PARTE(token)}`;
}
async function refrescarEnlacesParte(nombres) { for (const n of [...new Set(nombres.filter(Boolean))]) { const m = montadorDe(n); if (m?.token) await publicarEnlaceParte(m.name).catch(e => console.warn('Enlace de partes', e)); } }
function formEnlaceParte(nombre) {
  accion(async () => { const m = (D.montadores || []).find(a => a.name === nombre), enlace = await publicarEnlaceParte(nombre); await recargar();
    const texto = `Hola ${m?.nombre || ''}, este es tu enlace para enviar los partes de trabajo de TECNI-VALLÈS desde el móvil (guárdalo en la pantalla de inicio): ${enlace}`;
    abrirCajon(`Enlace de partes · ${m?.nombre || nombre}`, `<p class="lead" style="margin:0">Enlace personal y privado: con él, ${esc(m?.nombre || '')} envía sus partes sin usuario ni contraseña. Ve las obras que tiene asignadas (se actualiza al programar). Si se pierde o lo tiene quien no debe, genera uno nuevo y el anterior deja de funcionar.</p>
     <label>Enlace<textarea rows="2" readonly>${esc(enlace)}</textarea></label>
     <div class="bar"><a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(texto)}">WhatsApp</a>${m?.email ? `<a class="btn" href="mailto:${esc(m.email)}?subject=${encodeURIComponent('Tu enlace de partes')}&body=${encodeURIComponent(texto)}">Email</a>` : ''}<a class="btn" href="${esc(enlace)}" target="_blank" rel="noopener">Abrir</a><button type="button" data-enlacenuevo="${esc(nombre)}">Generar uno nuevo</button></div>`,
    `<button type="button" data-cerrar>Cerrar</button><button class="pri" type="submit">Copiar enlace</button>`,
    async () => { try { await navigator.clipboard.writeText(enlace); toast('Enlace copiado'); } catch { toast('Copia el enlace del recuadro', true); } },
    cajon => cajon.querySelector('[data-enlacenuevo]').addEventListener('click', () => accion(async () => { await publicarEnlaceParte(nombre, true); cerrarCajon(); await recargar(); formEnlaceParte(nombre); toast('Enlace nuevo: el anterior ya no funciona'); }))); });
}
// La foto que llega sin usuario se vuelve a dibujar como JPEG nuevo: solo pasan píxeles, nunca el archivo original.
function recodificarFoto(u) { return new Promise((ok, ko) => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', 0.8)); }; img.onerror = () => ko(new Error('foto no válida')); img.src = u; }); }
const dataURLaArchivo = (u, nombre) => { const [cab, b64] = u.split(','), tipo = (cab.match(/data:([^;]+)/) || [])[1] || 'image/jpeg', bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new File([a], nombre, { type: tipo }); };
// Lo enviado desde los enlaces entra como TV Parte Web; al abrir la app, gestión lo convierte en parte si la clave es la del montador (si no, lo rechaza).
async function procesarPartesWeb() {
  const xs = await lista('TV Parte Web', ['name', 'token', 'montador', 'tarea', 'proyecto', 'fecha', 'horas', 'actividad', 'causa', 'nota', 'foto', 'estado'], [['estado', '=', 'Pendiente']], 'creation asc', 200).catch(() => []);
  let n = 0;
  const vistos = new Set();
  for (const x of xs.concat(await lista('TV Parte Web', ['name', 'token', 'montador', 'tarea', 'proyecto', 'fecha', 'horas', 'actividad', 'causa', 'nota', 'foto', 'estado'], [['estado', 'is', 'not set']], 'creation asc', 200).catch(() => []))) {
    if (vistos.has(x.name)) continue; vistos.add(x.name);
    const mon = (D.montadores || []).find(a => a.token && a.token === x.token), t = mon && D.proyectos.flatMap(p => p.tareas).find(tt => tt.name === x.tarea);
    if (!mon || !t || t.tecnico !== mon.nombre || !x.fecha || x.fecha > hoy || !(x.horas >= 0 && x.horas <= 16)) { await fijar('TV Parte Web', x.name, { estado: 'Rechazado', foto: null }); continue; }
    const foto = /^data:image\/(jpeg|png|webp);base64,/.test(x.foto || '') && x.foto.length < 6e6 ? await recodificarFoto(x.foto).catch(() => null) : null;
    const g = await crearParte({ t, mon, fecha: x.fecha, horas: x.horas, actividad: (x.actividad || '').slice(0, 40), causa: (x.causa || '').slice(0, 140), nota: (x.nota || '').slice(0, 1000), archivo: foto ? dataURLaArchivo(foto, `parte-${x.fecha}.jpg`) : null, origen: 'Enlace del montador' });
    await fijar('TV Parte Web', x.name, { estado: 'Procesado', parte: g.name, foto: null }); n++;
  }
  return n;
}
// Página del enlace (sin usuario): obras asignadas, horas, actividad, incidencia y foto opcional.
function paginaParte(root) {
  let datos = null; try { datos = JSON.parse(document.getElementById('tv-parte-data').textContent); } catch {}
  root.classList.add('comprador');
  if (!datos) { root.innerHTML = `<header class="top"><b>TECNI-VALLÈS</b></header><main id="tv-main"><h1>Enlace no válido</h1><p class="lead">Este enlace de partes ya no funciona. Pide uno nuevo en la oficina.</p></main>`; return; }
  const form = () => `<form id="tv-parte" novalidate style="display:grid;gap:12px;max-width:480px">
    <label>Obra<select name="tarea" required>${datos.obras.length ? datos.obras.map(o => `<option value="${esc(o.tarea)}" ${o.ini <= hoy && (o.fin || o.ini) >= hoy ? 'selected' : ''}>${esc(o.nombre)}${o.poblacion ? ' · ' + esc(o.poblacion) : ''} · ${esc(o.fase)} (${fmt(o.ini)}${o.fin && o.fin !== o.ini ? ' → ' + fmt(o.fin) : ''})</option>`).join('') : '<option value="">No tienes obras asignadas</option>'}</select></label>
    <div class="dos"><label>Fecha<input name="fecha" type="date" required value="${hoy}" max="${hoy}"></label><label>Horas<input name="horas" type="number" step="0.5" min="0" max="16" required value="8"></label></div>
    <label>Qué has hecho<select name="actividad">${(datos.actividades || ACTIVIDADES).map(a => `<option>${esc(a)}</option>`).join('')}</select></label>
    <label>¿Alguna incidencia?<select name="causa"><option value="">No, todo normal</option>${(datos.causas || []).map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
    <label>Nota <small>obligatoria si hay incidencia</small><textarea name="nota" rows="3"></textarea></label>
    <label>Foto <small>opcional: el parte firmado, la obra o la incidencia</small><input name="foto" type="file" accept="image/*" capture="environment"></label>
    <button class="pri" type="submit" style="font-size:18px;padding:14px">Enviar parte</button></form>`;
  const pinta = msg => { root.innerHTML = `<header class="top"><b>TECNI-VALLÈS</b><span class="lead" style="margin:0">Partes de ${esc(datos.montador)}</span></header><main id="tv-main">${msg || (() => { const hoyO = datos.obras.filter(o => o.ini <= hoy && (o.fin || o.ini) >= hoy), J = datos.jornada || 8;
      return `<h1>Parte de hoy</h1>${hoyO.length ? `<p class="lead">Si hoy ha sido un día normal, un toque y listo:</p>${hoyO.map(o => `<button class="pri" data-rapido="${esc(o.tarea)}" style="display:block;width:100%;max-width:480px;font-size:19px;padding:18px;margin:0 0 10px;text-align:left">✓ Hoy ${J} h en ${esc(o.nombre)}<br><small style="font-weight:400">${esc(o.fase)}${o.poblacion ? ' · ' + esc(o.poblacion) : ''} · sin incidencias</small></button>`).join('')}
       <details style="max-width:480px;margin-top:14px"><summary style="font-size:17px;padding:10px 0;cursor:pointer">Otras horas, otra obra o una incidencia</summary>${form()}</details>` : `<p class="lead">Rellénalo al acabar el día. Llega a la oficina y suma a la obra.</p>${form()}`}`; })()}</main>`;
    document.querySelectorAll('[data-rapido]').forEach(b => b.addEventListener('click', async () => { const o = datos.obras.find(x => x.tarea === b.dataset.rapido); b.disabled = true; b.textContent = 'Enviando…';
      try { await enviarFormularioWeb('parte-de-montador-tecni-vallès', { doctype: 'TV Parte Web', token: datos.token, montador: datos.montador, tarea: o.tarea, proyecto: o.proyecto, fecha: hoy, horas: datos.jornada || 8, actividad: (datos.actividades || ACTIVIDADES)[0], causa: null, nota: null, navegador: navigator.userAgent.slice(0, 140) });
        pinta(`<h1>¡Parte enviado!</h1><p class="lead">${esc(o.nombre)} · hoy · ${datos.jornada || 8} h. Gracias.</p><button class="pri" data-otro style="font-size:18px;padding:14px">Enviar otro parte</button>`);
      } catch (err) { toast(err.message, true); pinta(); } }));
    const f = $('#tv-parte'); if (!f) { $('[data-otro]')?.addEventListener('click', () => pinta()); return; }
    f.addEventListener('submit', async e => { e.preventDefault(); if (!f.reportValidity() || !f.tarea.value) return toast('Elige la obra', true);
      if (f.causa.value && !f.nota.value.trim()) return toast('Cuenta brevemente la incidencia en la nota', true);
      const b = $('button[type=submit]', f); b.disabled = true; b.textContent = 'Enviando…';
      try { const o = datos.obras.find(x => x.tarea === f.tarea.value), foto = f.foto.files[0] ? await reducirFoto(f.foto.files[0]) : null;
        await enviarFormularioWeb('parte-de-montador-tecni-vallès', { doctype: 'TV Parte Web', token: datos.token, montador: datos.montador, tarea: o.tarea, proyecto: o.proyecto, fecha: f.fecha.value, horas: +f.horas.value, actividad: f.actividad.value, causa: f.causa.value || null, nota: f.nota.value.trim() || null, foto, navegador: navigator.userAgent.slice(0, 140) });
        pinta(`<h1>¡Parte enviado!</h1><p class="lead">${esc(o.nombre)} · ${fmt(f.fecha.value)} · ${esc(f.horas.value)} h. Gracias.</p><button class="pri" data-otro style="font-size:18px;padding:14px">Enviar otro parte</button>`);
      } catch (err) { toast(err.message, true); b.disabled = false; b.textContent = 'Enviar parte'; } }); };
  pinta();
}
// Foto del móvil reducida a ~1280 px en JPEG para que el envío sea ligero.
function reducirFoto(file) { return new Promise((ok, ko) => { const img = new Image(), u = URL.createObjectURL(file); img.onload = () => { const k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL('image/jpeg', 0.7)); }; img.onerror = () => ko(new Error('No se pudo leer la foto')); img.src = u; }); }
// Parte de un externo: lo sube administración o el CFO con la foto del parte firmado, como los justificantes de los cobros.
function formParteExterno(pref) {
  const ms = (D.montadores || []).filter(a => a.activo), def = pref && D.proyectos.flatMap(p => p.tareas).find(t => t.name === pref), ini = def?.tecnico || (ms.find(a => a.tipo === 'Externo') || ms[0])?.nombre || '';
  const opts = m => tareasMontaje(m, 60).map(({ p, t }) => `<option value="${esc(t.name)}" ${t.name === pref ? 'selected' : ''}>${esc(sinDemo(p.customer || p.name))} · ${esc(t.subject.replace('Montaje · ', ''))} (${fmt(t.exp_start_date)})</option>`).join('') || '<option value="">Sin montajes de este montador</option>';
  abrirCajon('Parte con foto', `<p class="lead" style="margin:0">Para montadores externos (o cuando el parte llega en papel): sube la foto o el PDF del parte firmado. Queda en la obra con sus horas e incidencias, como el justificante de un cobro.</p>
   <label>Montador<select name="mon">${ms.map(a => `<option ${a.nombre === ini ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')}</select></label>
   <label>Obra<select name="tarea" required>${opts(ini)}</select></label>
   <div class="dos"><label>Fecha<input name="fecha" type="date" required value="${hoy}" max="${hoy}"></label><label>Horas<input name="horas" type="number" step="0.5" min="0" max="16" required value="8"></label></div>
   <label>Actividad<select name="actividad">${ACTIVIDADES.map(a => `<option>${a}</option>`).join('')}</select></label>
   <label>Incidencia<select name="causa"><option value="">Ninguna</option>${causasRetraso().map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
   <label>Nota<textarea name="nota" rows="2"></textarea></label>
   <label>Foto o PDF del parte firmado<input name="pdf" type="file" accept="application/pdf,image/*" required></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Guardar parte</button>`,
  async f => { const t = D.proyectos.flatMap(p => p.tareas).find(x => x.name === f.tarea.value); if (!t) throw new Error('Elige la obra'); if (!f.pdf.files[0]) throw new Error('Falta la foto o el PDF del parte');
    if (f.causa.value && !f.nota.value.trim()) throw new Error('Cuenta brevemente la incidencia en la nota');
    await crearParte({ t, mon: montadorDe(f.mon.value), fecha: f.fecha.value, horas: f.horas.value, actividad: f.actividad.value, causa: f.causa.value, nota: f.nota.value, archivo: f.pdf.files[0], origen: 'Subido por ' + (USUARIO.nombre || USUARIO.id) });
    await recargar(); toast('Parte guardado con su foto'); },
  cajon => { const f = $('form', cajon); f.mon.addEventListener('change', () => { f.tarea.innerHTML = opts(f.mon.value); }); });
}
function tablaPartes(a, b) {
  const ps = (D.partes || []).filter(x => x.montador && (!a || f10(x.fecha) >= a) && (!b || f10(x.fecha) <= b)).slice(0, 60), nomP = n => { const p = D.proyectos.find(x => x.name === n); return p ? sinDemo(p.customer || p.name) : n; };
  return `<h2 style="margin-top:20px">Partes del periodo ${puede('finanzas') || puede('ajustes') ? '<button class="lnk" data-parteext>+ parte con foto (externos o en papel)</button>' : ''}</h2>
  ${ps.length ? `<table style="font-size:13px"><tr><th>Fecha</th><th>Montador</th><th>Obra</th><th class="n">Horas</th><th>Actividad</th><th>Incidencia</th><th>Origen</th><th></th></tr>${ps.map(x => `<tr><td>${fmt(x.fecha)}</td><td>${esc(x.montador)}</td><td>${esc(nomP(x.proyecto))}</td><td class="n">${x.horas || 0}</td><td>${esc(x.actividad || '')}</td><td>${x.causa ? `<span class="tag red">${esc(x.causa)}</span>` : ''}</td><td><small>${esc(x.origen || 'App')}</small></td><td>${x.adjunto ? `<a href="${esc(x.adjunto)}" target="_blank" rel="noopener">${/\.(jpe?g|png|webp|heic|gif)$/i.test(x.adjunto) ? 'foto' : 'PDF'}</a>` : ''} ${erpDoc('TV Parte', x.name)}</td></tr>`).join('')}</table>` : '<p class="vacio">Sin partes en este periodo.</p>'}`;
}

// ---------------------------------------------------------------- UX BASE: buscador global, bandeja de Hoy, Pedidos con panel lateral y Balance
const nomP = so => sinDemo(so?.customer || '');
const pedidoDeFactura = f => f.pedido || (D.pedidos.find(so => so.plazos.some(p => p.name === f.tv_hito)) || {}).name || null;
// Buscador: clientes y expedientes, pedidos, obras, facturas, compras y leads. Máx. 12 resultados agrupados.
function resultadosBusqueda(q) {
  const n = norm(q || ''); if (n.length < 2) return '';
  const hay = (...xs) => norm(xs.filter(Boolean).join(' ')).includes(n), G = [];
  const add = (grupo, xs) => { if (xs.length) G.push(`<div class="bq-g">${grupo}</div>` + xs.slice(0, 4).join('')); };
  const it = (data, izq, der) => `<button class="bq-i" ${data}><span>${izq}</span><small>${der || ''}</small></button>`;
  add('Pedidos', D.pedidos.filter(so => hay(so.customer, so.name, (D.proyectos.find(p => p.sales_order === so.name) || {}).name)).map(so => it(`data-irped="${esc(so.name)}"`, `<b>${esc(nomP(so))}</b> · ${esc(so.name)}`, `${eur(so.net_total)} · ${Math.round((so.cobrado || 0) / (so.grand_total || 1) * 100)} % cobrado`)));
  add('Clientes y expedientes', (D.visitas || []).filter(v => hay(v.nombre, v.telefono, v.email, v.poblacion, v.name)).map(v => it(`data-exp="${esc(v.name)}"`, `<b>${esc(sinDemo(v.nombre))}</b>${v.poblacion ? ' · ' + esc(v.poblacion) : ''}`, esc(v.estado || ''))));
  add('Obras', D.proyectos.filter(p => hay(p.name, p.customer, p.project_name)).map(p => it(p.sales_order ? `data-irped="${esc(p.sales_order)}"` : `data-v="proyectos"`, `${esc(p.name)} · ${esc(sinDemo(p.customer || p.project_name))}`, p.sales_order ? esc(({ proveedor: 'Con el proveedor', programar: 'Por programar', programado: 'Programado', montando: 'Montando', acabado: 'Acabado', fuera: 'Entregado', sin: 'Sin montaje' })[estadoMontaje(p).col] || '') : '')));
  add('Facturas', (D.facturas || []).filter(f => hay(f.name, f.customer)).map(f => { const so = pedidoDeFactura(f); return it(so ? `data-irped="${esc(so)}"` : `data-v="facturacion"`, `${esc(f.name)} · ${esc(sinDemo(f.customer))}`, `${eur(f.grand_total)} · ${f.docstatus === 0 ? 'borrador' : f.outstanding_amount > 0.5 ? 'pendiente' : 'cobrada'}`); }));
  add('Compras', D.proyectos.flatMap(p => p.compras.map(po => ({ po, p }))).filter(({ po, p }) => hay(po.name, po.supplier, p.customer)).map(({ po, p }) => it(`data-v="compras"`, `${esc(po.name)} · ${esc(sinDemo(po.supplier))}`, `${eur(po.grand_total)} · ${esc(sinDemo(p.customer || ''))}`)));
  add('Leads', (D.leads || []).filter(l => hay(l.lead_name, l.company_name, l.name)).map(l => it(`data-v="leads"`, `${esc(sinDemo(l.company_name || l.lead_name))}`, esc(l.name))));
  return G.length ? G.join('') : `<div class="bq-g">Sin resultados para «${esc(q)}»</div>`;
}
const haceTxt = d => { if (!d) return ''; const s = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000)); return s < 60 ? `hace ${s} s` : s < 3600 ? `hace ${Math.round(s / 60)} min` : d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); };
const barraSuperior = () => (CANAL === 'pruebas' ? `<div class="aviso-pruebas">Estás en la <b>versión de pruebas</b> de la app: lo que hagas se guarda en los datos reales de ERPNext. <a href="?canal=produccion">Volver a la versión normal</a></div>` : '') + `<div class="topb"><button class="hamb" data-act="menu">☰ Menú</button><button class="hamb" data-act="bot">💬 Asistente</button>
  <div class="bq"><label for="tv-bq" class="vh">Buscar</label><input id="tv-bq" data-busca autocomplete="off" placeholder="Buscar cliente, pedido, factura u obra" value="${esc(st.bq || '')}"><span class="kbd">⌘K</span><div class="bq-res" ${st.bq && st.bqAbierto ? '' : 'hidden'}>${st.bqAbierto ? resultadosBusqueda(st.bq) : ''}</div></div>
  <span class="fresco"><i></i><span id="tv-fresco">Actualizado ${haceTxt(D.actualizado)}</span></span></div>`;
// Detección de cambios: cada minuto mira la última modificación de los documentos clave; si algo cambió en ERPNext, recarga sin perder la vista.
const DOCS_VIGILADOS = ['Sales Order', 'Sales Invoice', 'Payment Entry', 'Purchase Order', 'Purchase Invoice', 'Purchase Receipt', 'Project', 'Task', 'TV Parte', 'TV Visita', 'Quotation', 'Lead'];
async function marcaCambios() { const xs = await Promise.all(DOCS_VIGILADOS.map(dt => lista(dt, ['modified'], [], 'modified desc', 1).then(r => r[0]?.modified || '').catch(() => ''))); return xs.join('|'); }
async function vigilarCambios() {
  if (!USUARIO.empleado || !D.cargado || document.hidden) return;
  const m = await marcaCambios().catch(() => null); if (!m) return;
  if (!D.marca) { D.marca = m; return; }
  if (m !== D.marca) { const enUso = document.querySelector('.cajon') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || ''); if (enUso) return; D.marca = m; await refrescar('cambio'); }
}

// Bandeja de Hoy: lo que toca hacer, con su botón. Cada perfil ve lo suyo.
function bandejaHoy() {
  const fin = puede('finanzas'), mont = USUARIO.perfiles.some(p => ['direccion', 'administrador', 'comercial', 'proyectos', 'tecnico'].includes(p)), com = USUARIO.perfiles.some(p => ['direccion', 'administrador', 'comercial'].includes(p)), out = [];
  const add = (tipo, cls, txt, desde, boton, orden) => out.push({ tipo, cls, txt, desde, boton, orden });
  // Posventa (Helpdesk): tickets abiertos y los que han pasado su plazo de respuesta o de resolución.
  if ((D.tickets || []).length && !USUARIO.perfiles.every(p => p === 'consulta')) {
    const ahora = new Date(), tk = D.tickets, tarde = tk.filter(t => t.agreement_status === 'Failed' || (t.resolution_by && new Date(t.resolution_by.replace(' ', 'T')) < ahora) || (t.agreement_status === 'First Response Due' && t.response_by && new Date(t.response_by.replace(' ', 'T')) < ahora));
    add('Posventa', tarde.length ? 'red' : '', `${tk.length} ticket(s) de posventa abierto(s)${tarde.length ? ` · <b>${tarde.length} fuera de plazo</b>: ${tarde.slice(0, 3).map(t => esc(t.subject || t.name)).join(' · ')}` : ''}`, fmt(tk[0].opening_date), `<a class="btn${tarde.length ? ' pri' : ''}" href="#posventa">Ver tickets</a>`, tarde.length ? 0 : 5);
  }
  // Impagados: facturas vencidas a las que toca dar el siguiente paso de reclamación.
  if (fin) vencidas().filter(tocaReclamar).forEach(f => add('Impagado', f.dias > 60 ? 'red' : 'amb', `<b>${esc(sinDemo(f.customer))}</b> — ${eur(f.outstanding_amount)} vencidos hace ${f.dias} días${f.reclamacion_nivel ? ' · último: ' + esc(f.reclamacion_nivel) : ' · sin reclamar'}`, fmt(f.due_date), `<button data-reclamar="${esc(f.name)}">${esc((siguientePaso(f) || '').replace(/^\d · /, ''))}</button>`, f.dias > 60 ? 1 : 3));
  // Reparaciones: sin cita, citas de hoy y hechas sin facturar; material del almacén de repuestos bajo mínimo.
  if (puedeVer('reparaciones')) { const R = D.reparaciones || [], yoM = yoMontador()?.nombre;
    R.filter(r => r.estado === 'Pendiente de cita' && (!yoM || r.tecnico === yoM)).forEach(r => add('Reparación', diasDesde(r.creation) > 2 ? 'red' : 'amb', `<b>${esc(sinDemo(r.nombre))}</b> — sin cita${r.averia ? ': ' + esc(String(r.averia).slice(0, 80)) : ''}`, fmt(r.creation), `<button data-repcita="${esc(r.name)}">Dar cita</button>`, 3));
    R.filter(r => ['Citada', 'En curso'].includes(r.estado) && (r.fecha_cita || '').slice(0, 10) <= hoy && (!yoM || r.tecnico === yoM)).forEach(r => add('Reparación', (r.fecha_cita || '').slice(0, 10) < hoy ? 'red' : '', `<b>${esc(sinDemo(r.nombre))}</b> — cita ${fmtHora(r.fecha_cita)}${r.tecnico ? ' · ' + esc(r.tecnico) : ''}`, '', `<button class="pri" data-repparte="${esc(r.name)}">Parte</button>`, 2));
    if (fin) R.filter(r => r.estado === 'Hecha' && r.cobrar && !r.factura).forEach(r => add('Facturar', 'amb', `<b>${esc(sinDemo(r.nombre))}</b> — reparación hecha sin facturar`, '', `<button data-repfac="${esc(r.name)}">Preparar factura</button>`, 3));
    (D.stock || []).filter(i => i.minimo && i.rep < i.minimo).forEach(i => add('Stock', 'amb', `<b>${esc(i.item_name)}</b> — quedan ${fmtN(i.rep)} (mínimo ${fmtN(i.minimo)})`, '', `<button data-stpedir="${esc(i.item_code)}">Pedir</button>`, 5)); }
  if (fin) {
    const huer = facturasHuerfanas(), hN = new Set(huer.map(f => f.name)), borr = (D.facturas || []).filter(f => f.docstatus === 0 && !hN.has(f.name)), porPed = {};
    huer.forEach(f => add('Borrar', 'red', `<b>${esc(sinDemo(f.customer))}</b> — factura ${erpDoc('Sales Invoice', f.name)} en borrador (${eur(f.net_total)} sin IVA): su cobro se anuló. No la confirmes; bórrala o espera al cobro correcto`, fmt(f.posting_date), `<button class="${st.borrarFac === f.name ? 'pri' : ''}" data-borrarfac="${esc(f.name)}">${st.borrarFac === f.name ? 'Pulsa otra vez para borrar' : 'Borrar borrador'}</button>`, 0));
    borr.forEach(f => { const k = pedidoDeFactura(f) || f.customer; (porPed[k] = porPed[k] || []).push(f); });
    Object.entries(porPed).forEach(([k, fs]) => { const so = D.pedidos.find(s => s.name === k); add('Confirmar', 'amb', `<b>${esc(so ? nomP(so) : sinDemo(fs[0].customer))}</b> — ${fs.length} factura(s) en borrador · ${eur(fs.reduce((t, f) => t + (f.net_total || 0), 0))} sin IVA`, fmt(fs.map(f => f.posting_date).sort()[0]), fs.length > 1 ? `<button class="pri" data-confirmarvarias="${esc(fs.map(f => f.name).join(','))}">Confirmar las ${fs.length}</button>` : `<button class="pri" data-confirmarfac="${esc(fs[0].name)}">Confirmar</button>`, 1); });
    D.pedidos.filter(so => so.docstatus === 1 && so.plazos.length).map(facturacionPedido).filter(r => ['VENCIDO', 'FALTA'].includes(r.estado) && r.sig && !r.sig.borrador && r.sig.toca).forEach(r => add('Facturar', 'red', `<b>${esc(nomP(r.so))}</b> — toca el ${r.sig.pct} % (${['firma', 'inicio del montaje', 'fin del montaje'][r.sig.k] || 'hito'}) · ${eur(r.debe)}`, r.sig.dias ? `hace ${r.sig.dias} d` : 'hoy', `<button class="pri" data-facturar="${esc(r.so.name + '|' + r.sig.p.name)}">Facturar ${r.sig.pct} %</button>`, r.estado === 'VENCIDO' ? 0 : 1));
    D.pedidos.forEach(so => (so.cobros || []).filter(c => c.docstatus === 0).forEach(c => add('Validar cobro', 'amb', `<b>${esc(nomP(so))}</b> — cobro de ${eur(c.paid_amount)} registrado`, fmt(c.posting_date), `<button class="pri" data-validarcobro="${esc(c.name)}">Validar</button>`, 1)));
    D.pedidos.flatMap(so => plazosCobro(so)).filter(p => p.estado === 'Vencido' && p.factura?.docstatus === 1).forEach(p => add('Cobro vencido', 'red', `<b>${esc(nomP(p.so))}</b> — ${esc(nombreHito(p))}: ${eur(p.payment_amount)}`, fmt(p.due_date), `<button data-cobro="${esc(p.so.name + '|' + p.name)}">Registrar cobro</button>`, 0));
  }
  const vistos = new Set();
  if (fin && st.comprob?.r) st.comprob.r.filter(c => !c.ok && c.nivel === 'error').forEach(c => add('Descuadre', 'red', `<b>${esc(c.titulo)}</b>${c.detalle ? ' — ' + esc(String(c.detalle).slice(0, 160)) : ''}`, st.comprob.hora ? st.comprob.hora.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '', `<button data-v="comprobaciones">Ver</button>`, 0));
  const mioPr = pr => !soloLoSuyo() || (D.pedidos.find(x => x.name === pr?.sales_order) || {}).owner === USUARIO.id;
  if (mont) avisosMontaje(montajesActivos()).filter(a => mioPr(a.pr) && !/^Facturar|Cobro vencido/.test(a.tipo) && !(a.tipo === 'Montador ocupado' && !['programar', 'programado', 'montando'].includes(estadoMontaje(a.pr).col)) && !vistos.has(a.txt) && vistos.add(a.txt)).forEach(a => add(a.tipo, a.nivel === 3 ? 'red' : '', esc(a.txt), '', a.tipo === 'Parte sin hacer' ? `<button data-v="catalogos">Enlaces de partes</button>` : `<button data-programar="${esc(a.pr.name)}">${a.tipo === 'Programar el montaje' ? 'Programar' : 'Abrir'}</button>`, a.nivel === 3 ? 1 : 2));
  // Un comercial (tipo con «ve solo lo suyo») ve solo los expedientes que lleva él y sus pedidos con cobros pendientes.
  const mio = soloLoSuyo(), esMio = e => !mio || comercialExp(e) === USUARIO.id;
  if (com && mio) expedientes().filter(e => esMio(e) && e.so && e.etapa === 'Obra y cobros' && e.pendiente > 0.5).forEach(e => add('Mi pedido', e.alerta ? 'red' : '', `<b>${esc(e.nombre)}</b> — pendiente de cobro ${eur(e.pendiente)}${e.alerta ? ' · ' + esc(e.alerta) : ''}`, fmt(e.so.transaction_date), botonSig(e, 'sec'), e.alerta ? 2 : 6));
  if (com) expedientes().filter(e => esMio(e) && e.alerta && !['Obra y cobros', 'Cerrado', 'Perdido'].includes(e.etapa)).forEach(e => add(e.etapa, '', `<b>${esc(e.nombre)}</b> — ${esc(e.alerta)}`, e.dias ? `${e.dias} d` : '', e.sig ? botonSig(e, '') : `<button data-exp="${esc(e.v.name)}">Abrir</button>`, 2));
  if (puede('ajustes') && st.pendCfg?.r) st.pendCfg.r.forEach(x => add(x.grupo, 'amb', `${esc(x.txt)} <small style="color:var(--mut)">${esc(x.como)}</small>`, '', x.ok ? `<button data-cfgok="${esc(x.ok)}">Ya está hecho</button>` : `<button data-v="comprobaciones">Ver</button>`, 3));
  return out.sort((a, b) => a.orden - b.orden);
}
function vHoy() {
  if (puede('finanzas') && !st.comprob) { st.comprob = { cargando: true }; comprobar().then(x => { st.comprob = x; if (st.vista === 'hoy') pintar(); }).catch(e => { st.comprob = { error: e.message }; }); }
  pidePendientesCfg();
  const xs = bandejaHoy(), F = st.hoyf || '', ver = xs.filter(x => !F || x.tipo === F || (F === 'Configuración' && x.tipo === 'Usuarios')), d = new Date(), C = st.comprob;
  const estC = !puede('finanzas') ? '' : C?.cargando ? 'Comprobando la contabilidad…' : C?.error ? 'No se pudieron pasar las comprobaciones' : C?.r ? (C.r.some(c => !c.ok && c.nivel === 'error') ? `<span style="color:var(--red)">${C.r.filter(c => !c.ok && c.nivel === 'error').length} descuadre(s) con el libro mayor</span>` : '✓ La app cuadra con el libro mayor') + ` · ${C.r.length} comprobaciones a las ${C.hora.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}` : '';
  const hN = new Set(facturasHuerfanas().map(f => f.name)), borr = (D.facturas || []).filter(f => f.docstatus === 0 && !hN.has(f.name)), mon = montajesActivos();
  const K = (f, t, v, sub, rojo) => `<button class="kpi ${F === f ? 'sel' : ''}" data-hoyf="${esc(f)}"><small>${t}</small><b ${rojo ? 'style="color:var(--red)"' : ''}>${v}</b><span>${sub}</span></button>`;
  return `<h1>Hoy, ${d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}</h1><p class="lead">Lo que te toca hacer, por urgencia. Cada acción se hace desde aquí.</p>
  <div class="kpis">${puede('finanzas') ? K('Confirmar', 'Facturas por confirmar', borr.length, eur(borr.reduce((t, f) => t + (f.net_total || 0), 0)) + ' sin IVA', borr.length) + K('Facturar', 'Toca facturar', xs.filter(x => x.tipo === 'Facturar').length, 'hitos con su fecha cumplida') : ''}
   ${puede('ajustes') && st.pendCfg?.r ? K('Configuración', 'Configuración pendiente', st.pendCfg.r.length, 'configuración y usuarios', st.pendCfg.r.length) : ''}${K('', 'Montajes en curso', mon.filter(x => x.col === 'montando').length, 'según las fechas')}${K('Programar el montaje', 'Por programar', mon.filter(x => x.col === 'programar').length, 'equipo disponible o a punto')}</div>
  ${F ? `<p style="margin:0"><button class="lnk" data-hoyf="">Quitar el filtro «${esc(F)}»</button></p>` : ''}
  ${ver.length ? `<div class="tabla"><table><thead><tr><th style="width:16%">Tipo</th><th>Qué pasa</th><th style="width:12%">Desde</th><th style="width:20%" class="n">Acción</th></tr></thead><tbody>${ver.map(x => `<tr><td><span class="tag ${x.cls}">${esc(x.tipo)}</span></td><td>${x.txt}</td><td><small>${esc(x.desde || '')}</small></td><td class="n" style="white-space:nowrap">${x.boton}</td></tr>`).join('')}</tbody></table></div>` : '<p class="vacio">Nada pendiente. 👍</p>'}
  ${estC ? `<p class="lead" style="font-size:13px;margin:10px 0 0">${estC} · <button class="lnk" data-v="comprobaciones">Comprobaciones</button></p>` : ''}
  <details style="margin-top:14px;font-size:14px"><summary style="cursor:pointer;font-weight:600">Cómo se decide qué sale aquí</summary><ul style="margin:8px 0 0;line-height:1.6">
   <li><b>Confirmar</b>: toda factura de venta en borrador, venza cuando venza (en borrador no cuenta en ingresos ni en el IVA).</li>
   <li><b>Facturar</b>: un hito con su fecha cumplida (firma, inicio y fin del montaje) sin factura; en rojo si pasan más de ${PARAM().reclamar} días.</li>
   <li><b>Validar cobro</b>: cobros registrados con justificante y aún sin validar. <b>Cobro vencido</b>: hito facturado y vencido sin cobrar.</li>
   <li><b>Montajes</b>: los avisos del tablero (programar, proveedor retrasado, montador ocupado, parte sin hacer, mantenedora, acabado sin cerrar).</li>
   <li><b>Expedientes</b>: lead sin agendar, visita sin oferta, oferta sin validar o sin firmar, según los días de cada paso.</li>
   <li><b>Descuadre</b>: Comprobaciones no crea tareas, solo compara la app con el libro mayor de ERPNext; si algo no cuadra, aparece aquí arriba en rojo hasta que se corrija.</li>
   <li>Cada perfil ve lo suyo: administración lo de facturas y cobros, comerciales y jefes de proyecto lo de montajes y expedientes.</li></ul></details>
  <p class="lead" style="font-size:13px"><button class="lnk" data-v="panel">Ver el cuadro de mando</button></p>`;
}

// Pedidos: una fila por pedido con su estado y el siguiente paso; al pulsar, panel lateral con el historial completo.
const COL_TXT = { proveedor: 'Con el proveedor', programar: 'Por programar', programado: 'Programado', montando: 'Montando', acabado: 'Acabado', fuera: 'Entregado', sin: 'Sin montaje' };
function filaPedido(so) {
  const pr = D.proyectos.find(p => p.sales_order === so.name), x = pr ? estadoMontaje(pr) : null, fp = so.plazos.length ? facturacionPedido(so) : null, cob = so.grand_total ? (so.cobrado || 0) / so.grand_total * 100 : 0;
  const r = pr && puede('costes') ? rentabilidad(pr) : null, margen = r && r.T.venta ? (r.T.venta - r.T.cierre) / r.T.venta * 100 : null;
  const borr = (D.facturas || []).filter(f => f.docstatus === 0 && pedidoDeFactura(f) === so.name), porVal = (so.cobros || []).find(c => c.docstatus === 0), venc = plazosCobro(so).find(p => p.estado === 'Vencido');
  const estado = so.reserva ? 'Reserva' : !pr ? 'Pendiente del anticipo' : COL_TXT[x.col] || '—';
  let paso = '', pasoTxt = '';
  if (puede('finanzas') && borr.length) paso = borr.length > 1 ? `<button class="pri" data-confirmarvarias="${esc(borr.map(f => f.name).join(','))}">Confirmar ${borr.length}</button>` : `<button class="pri" data-confirmarfac="${esc(borr[0].name)}">Confirmar ${Math.round((borr[0].net_total || 0) / (so.net_total || 1) * 100)} %</button>`;
  else if (puede('finanzas') && porVal) paso = `<button class="pri" data-validarcobro="${esc(porVal.name)}">Validar cobro</button>`;
  else if (puede('finanzas') && fp?.sig?.toca && ['VENCIDO', 'FALTA'].includes(fp.estado)) paso = `<button class="pri" data-facturar="${esc(so.name + '|' + fp.sig.p.name)}">Facturar ${fp.sig.pct} %</button>`;
  else if (pr && x.col === 'programar') paso = `<button data-programar="${esc(pr.name)}">Programar</button>`;
  else if (puede('finanzas') && venc) paso = `<button data-cobro="${esc(so.name + '|' + venc.name)}">Registrar cobro</button>`;
  else pasoTxt = so.reserva ? 'Reserva: 50 % aún no exigible' : !pr ? 'Esperando el cobro del 50 %' : x.col === 'proveedor' ? (x.fp ? `Llega el ${fmt(x.fp)}` : 'Sin fecha del proveedor') : x.col === 'programado' ? `Montaje el ${fmt(x.ini)}` : cob >= 99.5 ? 'Cobrado' : '';
  return { so, pr, x, fp, cob, fac: fp ? fp.fac : 0, margen, estado, paso, pasoTxt, borr, r, riesgo: margen != null && margen < CFG.margenObjetivo };
}
function vPedidos() {
  const todos = D.pedidos.filter(so => so.docstatus === 1).map(filaPedido), F = st.pedf || '', Q = norm(st.pedq || '');
  const filtros = { '': () => true, facturar: r => r.paso && /data-(facturar|confirmar)/.test(r.paso), cobro: r => r.fp && r.cob < 99.5 && r.fp.hs.some(h => h.toca), riesgo: r => r.riesgo, proveedor: r => r.x?.col === 'proveedor' || !r.pr, montaje: r => ['programar', 'programado', 'montando'].includes(r.x?.col), acabados: r => ['acabado', 'fuera'].includes(r.x?.col) && r.cob < 99.5 };
  const xs = todos.filter(filtros[F] || filtros['']).filter(r => !Q || norm([r.so.customer, r.so.name, r.pr?.name, poblacionDe(r.pr || {})].join(' ')).includes(Q));
  const pend = todos.reduce((t, r) => t + Math.max(0, r.so.grand_total - (r.so.cobrado || 0)), 0), sel = st.pedSel && todos.find(r => r.so.name === st.pedSel);
  const K = (f, t, v, sub, rojo) => `<button class="kpi ${F === f ? 'sel' : ''}" data-pedf="${f}"><small>${t}</small><b ${rojo ? 'style="color:var(--red)"' : ''}>${v}</b><span>${sub}</span></button>`;
  const chip = (f, t) => `<button class="chip ${F === f ? 'on' : ''}" data-pedf="${f}">${t}</button>`;
  return `<div class="bar" style="margin:0"><h1 style="margin:0">Pedidos</h1><input data-pedq placeholder="Filtrar cliente, pedido o población" value="${esc(st.pedq || '')}" style="max-width:280px;margin-left:auto"></div>
  <div class="kpis">${K('', 'Pedidos', todos.length, eur(todos.reduce((t, r) => t + (r.so.net_total || 0), 0)) + ' sin IVA')}${K('facturar', 'Por facturar o confirmar', todos.filter(filtros.facturar).length, 'con el botón listo', todos.some(filtros.facturar))}${K('cobro', 'Pendiente de cobro', eur(pend), 'con IVA')}${puede('costes') ? K('riesgo', 'Margen en riesgo', todos.filter(filtros.riesgo).length, `bajo el ${CFG.margenObjetivo} %`, todos.some(filtros.riesgo)) : ''}</div>
  <div class="bar" style="margin:0">${chip('', 'Todos')}${chip('proveedor', 'Con el proveedor')}${chip('montaje', 'En montaje')}${chip('acabados', 'Acabados sin cobrar')}</div>
  <div class="ped-lay"><div class="tabla" style="flex:999 1 520px;min-width:0"><table><thead><tr><th style="width:30%">Cliente y pedido</th><th>Estado</th><th class="n">Base</th><th style="width:16%">Facturado · cobrado</th>${puede('costes') ? '<th class="n">Margen</th>' : ''}<th class="n">Siguiente paso</th></tr></thead><tbody>
  ${xs.map(r => `<tr class="clic ${sel && sel.so.name === r.so.name ? 'sel' : ''}" data-pedsel="${esc(r.so.name)}"><td><b>${esc(nomP(r.so))}</b><br><small>${esc(r.so.name)}${r.pr ? ' · ' + esc(poblacionDe(r.pr) || '') : ''}${r.pr && modeloDe(r.pr) ? ' · ' + esc(modeloDe(r.pr).item_code) : ''}</small></td><td>${esc(r.estado)}</td><td class="n">${eur(r.so.net_total)}</td>
   <td><small>${Math.round(r.fac)} % · ${Math.round(r.cob)} %</small><div class="pbar"><i style="width:${Math.min(100, r.cob)}%"></i></div></td>${puede('costes') ? `<td class="n" style="${r.riesgo ? 'color:var(--red);font-weight:700' : ''}">${r.margen == null ? '—' : pc(r.margen)}</td>` : ''}<td class="n" style="white-space:nowrap">${r.paso || `<small>${esc(r.pasoTxt)}</small>`}</td></tr>`).join('') || `<tr><td colspan="6" class="vacio">Ningún pedido en este filtro.</td></tr>`}</tbody></table></div>
  ${sel ? panelPedido(sel) : ''}</div>`;
}
const puedeReserva = () => (USUARIO.perfiles || []).some(p => ['direccion', 'administrador', 'comercial', 'administracion', 'proyectos'].includes(p));
async function cambiarReserva(son, on) {
  await call('frappe.client.set_value', { doctype: 'Sales Order', name: son, fieldname: 'reserva', value: on ? 1 : 0 });
  if (!on) { const so = D.pedidos.find(x => x.name === son), p0 = so && ordenPlazos(so)[0]; if (p0 && (!p0.due_date || p0.due_date < hoy)) await call('frappe.client.set_value', { doctype: 'Payment Schedule', name: p0.name, fieldname: 'due_date', value: hoy }).catch(() => 0); }
  await call('frappe.desk.form.utils.add_comment', { reference_doctype: 'Sales Order', reference_name: son, content: on ? `Marcado como reserva por ${USUARIO.nombre || USUARIO.id}: el 50 % no es exigible hasta confirmar.` : `Pedido confirmado por ${USUARIO.nombre || USUARIO.id}: se activa el hito del 50 % con fecha ${fmt(hoy)}.`, comment_email: USUARIO.id, comment_by: USUARIO.nombre || USUARIO.id }).catch(() => 0);
  await recargar(); toast(on ? 'Pedido en reserva: el 50 % no se exige' : 'Pedido confirmado: el 50 % ya es exigible');
}
function panelPedido(r) {
  const { so, pr, x } = r, q = D.ofertas.find(o => o.pedido === so.name), v = q && (D.visitas || []).find(y => y.oferta === q.name), ev = [];
  const e = (f, txt, rojo) => { if (f) ev.push({ f: f10(f), txt, rojo }); };
  if (v) e(v.creation || v.fecha, `Lead y visita${v.tecnico ? ' · ' + esc(v.tecnico) : ''}`);
  if (q) e(q.transaction_date, `Oferta ${esc(q.name)} · ${eur(q.grand_total)}${q.estado_firma === 'Firmada' ? ' · firmada' : ''}`);
  e(so.transaction_date, `Pedido ${esc(so.name)} · ${eur(so.grand_total)} con IVA · plan ${ordenPlazos(so).map(p => +p.invoice_portion).join(' / ')}`);
  (so.cobros || []).forEach(c => e(c.posting_date, `Cobro ${eur(c.paid_amount)} · ${c.docstatus === 1 ? 'validado' : 'por validar'}`, c.docstatus === 0));
  (D.facturas || []).filter(f => pedidoDeFactura(f) === so.name).forEach(f => e(f.posting_date, `Factura ${esc(f.name)} · ${eur(f.grand_total)} · ${f.docstatus === 0 ? 'en borrador' : f.outstanding_amount > 0.5 ? 'pendiente de cobro' : 'cobrada'}`, f.docstatus === 0));
  (pr?.compras || []).forEach(po => { e(po.transaction_date, `Compra ${esc(sinDemo(po.supplier))} · ${eur(po.grand_total)}${po.docstatus === 0 ? ' · borrador' : ''}`); (po.recepciones || []).forEach(n => { const rc = (D.recibos || []).find(y => y.name === n); if (rc) e(rc.posting_date, `Recibido de ${esc(sinDemo(po.supplier))}`); }); (po.facturas || []).forEach(f => e(f.posting_date, `Factura de ${esc(sinDemo(po.supplier))} · ${eur(f.grand_total)}${f.extra_importe ? ` · adicional ${eur(f.extra_importe)}` : ''}`, f.extra_importe > 0 && !f.extra_repercutido)); });
  if (pr?.entrega) e(pr.entrega_fecha || so.transaction_date, 'Equipo entregado en obra');
  if (x?.f1?.exp_start_date) e(x.ini, `Montaje${x.dos ? ' en 2 fases' : ''} · ${esc(x.f1.tecnico || '')}${x.empezado ? ' · confirmado' : ''}`);
  if (x?.fin && (x.acabadoReal || x.fin < hoy)) e(x.fin, `Montaje acabado${x.ult?.causa_retraso ? ' · ' + esc(x.ult.causa_retraso) : ''}`);
  if (pr?.entrega_mantenedora) e(pr.entrega_mantenedora, `Entrega a ${esc(pr.mantenedora || 'la mantenedora')}`);
  const np = (D.partes || []).filter(p => p.proyecto === pr?.name); if (np.length) e(np.map(p => p.fecha).sort().pop(), `${np.length} parte(s) · ${np.reduce((t, p) => t + (p.horas || 0), 0)} h${np.some(p => p.causa) ? ' · con incidencias' : ''}`, np.some(p => p.causa));
  ev.sort((a, b) => a.f.localeCompare(b.f));
  const m = r.r ? r.r.T.venta - r.r.T.cierre : null;
  return `<aside class="ped-panel" aria-label="Detalle del pedido"><div style="display:flex;gap:8px;align-items:flex-start"><div><small>${esc(so.name)}${pr ? ' · ' + esc(poblacionDe(pr) || '') : ''}</small><h2 style="margin:2px 0 0">${esc(nomP(so))}</h2><small>${esc(r.estado)}</small></div><button class="lnk" data-pedsel="" aria-label="Cerrar panel" style="margin-left:auto;font-size:20px">×</button></div>
   ${r.r ? `<div class="mini3"><div><small>Venta</small><b>${eur(r.r.T.venta)}</b></div><div><small>Coste al cierre</small><b>${eur(r.r.T.cierre)}</b></div><div class="${m < 0 || r.riesgo ? 'mal' : ''}"><small>Margen</small><b>${eur(m)}</b><small>${pc(r.margen)}</small></div></div>` : ''}
   <div class="mini3"><div><small>Facturado</small><b>${Math.round(r.fac)} %</b></div><div><small>Cobrado</small><b>${eur(so.cobrado || 0)}</b></div><div><small>Pendiente</small><b>${eur(Math.max(0, so.grand_total - (so.cobrado || 0)))}</b></div></div>
   ${so.reserva ? `<p class="lead" style="margin:0;font-size:13px">Reserva: no se pide ni se factura el 50 % hasta confirmar el pedido.</p>` : ''}
   <div class="bar" style="margin:0">${r.paso || ''}${puedeReserva() && !pr ? (so.reserva ? `<button class="pri" data-reserva="${esc(so.name)}|0">Confirmar pedido (activa el 50 %)</button>` : `<button data-reserva="${esc(so.name)}|1">Marcar como reserva</button>`) : ''}${pr ? `<button data-programar="${esc(pr.name)}">Montaje</button>` : ''}${v ? `<button data-exp="${esc(v.name)}">Expediente</button>` : ''}${pr && puede('costes') ? `<button data-v="rentabilidad" data-rentp="${esc(pr.name)}">Rentabilidad</button>` : ''}${puedePct() ? `<button data-editpct="${esc(so.name)}">% hitos</button>` : ''}</div>
   <div class="hist-t">Historial</div><ol class="hist">${ev.map(y => `<li class="${y.rojo ? 'rojo' : ''}"><b>${fmt(y.f)}</b> · ${y.txt}</li>`).join('')}</ol>
   <small>${erpDoc('Sales Order', so.name, 'Pedido en ERPNext')}${pr ? ' · ' + erpDoc('Project', pr.name, 'Obra en ERPNext') : ''}</small></aside>`;
}

// Balance de situación desde el libro mayor, comparado con el fin del mes anterior o el mismo día del año anterior.
async function cargarBalance() {
  const E = CFG.empresa, [cuentas, gl] = await Promise.all([lista('Account', ['name', 'root_type', 'account_type'], [['company', '=', E], ['is_group', '=', 0]], null, 3000), lista('GL Entry', ['account', 'debit', 'credit', 'posting_date'], [['company', '=', E], ['is_cancelled', '=', 0]], 'posting_date asc', 200000)]);
  D.balance = { cuentas: Object.fromEntries(cuentas.map(c => [c.name, c])), gl };
}
function saldosA(fecha) { const s = {}; (D.balance?.gl || []).forEach(e => { if (f10(e.posting_date) <= fecha) s[e.account] = (s[e.account] || 0) + e.debit - e.credit; }); return s; }
// Diario para la gestoría: CSV (separado por «;», decimales con coma) con cuentas de 9 dígitos. Clientes y proveedores van a su subcuenta
// (campo «Subcuenta contable» de la ficha: 430000001…, 400000001…); si no la tienen, a la cuenta general y se avisa.
async function diarioGestoria(ano) {
  const E = CFG.empresa, [gl, acc, cli, prov] = await Promise.all([
    lista('GL Entry', ['posting_date', 'account', 'debit', 'credit', 'party_type', 'party', 'voucher_type', 'voucher_no', 'remarks'], [['company', '=', E], ['is_cancelled', '=', 0], ['posting_date', 'between', [ano + '-01-01', ano + '-12-31']]], 'posting_date asc, creation asc', 0),
    lista('Account', ['name', 'account_name', 'account_number'], [['company', '=', E]], null, 3000),
    lista('Customer', ['name', 'customer_name', 'tax_id', 'subcuenta_contable'], [], null, 0), lista('Supplier', ['name', 'supplier_name', 'tax_id', 'subcuenta_contable'], [], null, 0)]);
  // Quien aún no tiene subcuenta recibe la siguiente libre (430000001…, 400000001…) y se guarda en su ficha: así el número no cambia nunca.
  for (const [dt, xs, raiz] of [['Customer', cli, '430'], ['Supplier', prov, '400']]) {
    let n = Math.max(0, ...xs.filter(x => String(x.subcuenta_contable || '').startsWith(raiz)).map(x => +String(x.subcuenta_contable).slice(3) || 0));
    for (const x of xs.filter(x => !x.subcuenta_contable && x.name !== E && gl.some(g => g.party === x.name))) { x.subcuenta_contable = raiz + String(++n).padStart(6, '0'); await fijar(dt, x.name, { subcuenta_contable: x.subcuenta_contable }); }
  }
  const A = Object.fromEntries(acc.map(a => [a.name, a])), T = { Customer: Object.fromEntries(cli.map(c => [c.name, c])), Supplier: Object.fromEntries(prov.map(c => [c.name, c])) };
  const nAs = {}, sinSub = new Set(), sinPgc = new Set(), num = x => (Math.round(x * 100) / 100).toFixed(2).replace('.', ','), q = x => /[;"\n]/.test(String(x ?? '')) ? `"${String(x).replace(/"/g, '""')}"` : String(x ?? '');
  const filas = [['Fecha', 'Asiento', 'Documento', 'Cuenta', 'Nombre de la cuenta', 'Tercero', 'NIF', 'Concepto', 'Debe', 'Haber']];
  gl.forEach(g => {
    const as = nAs[g.voucher_no] = nAs[g.voucher_no] || Object.keys(nAs).length + 1, t = g.party_type && T[g.party_type]?.[g.party];
    let cta = pgcDe(g.account); if (!cta) sinPgc.add(g.account);
    // La subcuenta del tercero va dentro de su cuenta: cliente 5 → 430000005 en clientes y 438000005 en anticipos; proveedor 3 → 400000003.
    // Clientes 430 y proveedores 400 / acreedores 410 (numeración de Onlevel): su subcuenta tal cual; anticipos (438 y 407) con el mismo número detrás.
    if (t && /^(43\d|40\d|41\d)/.test(cta) && !/^4009/.test(cta)) { const sc = String(t.subcuenta_contable || '');
      if (!sc) sinSub.add(g.party); else cta = /^(438|407)/.test(cta) ? cta.slice(0, 3) + sc.slice(3) : sc; }
    filas.push([g.posting_date.split('-').reverse().join('/'), as, g.voucher_no, cta, A[g.account]?.account_name || g.account, t ? (t.customer_name || t.supplier_name) : '', t?.tax_id || '', String(g.remarks || g.voucher_type).replace(/\s+/g, ' ').slice(0, 120), num(g.debit), num(g.credit)]);
  });
  const blob = new Blob(['\ufeff' + filas.map(f => f.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `diario-${ano}-TECNI-VALLES.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  const d = gl.reduce((t, g) => t + g.debit, 0), h = gl.reduce((t, g) => t + g.credit, 0);
  toast(`Diario ${ano}: ${Object.keys(nAs).length} asientos, ${gl.length} líneas · debe ${eur(d)} = haber ${eur(h)}${sinSub.size ? ` · ${sinSub.size} cliente(s)/proveedor(es) sin subcuenta` : ''}${sinPgc.size ? ` · ${sinPgc.size} cuenta(s) sin número PGC` : ''}`);
}
function vBalance() {
  if (!D.balance) { cargarBalance().then(pintar).catch(e => { D.balance = { cuentas: {}, gl: [], error: e.message }; pintar(); }); return '<h1>Balance de situación</h1><p class="vacio">Leyendo el libro mayor…</p>'; }
  const A = st.balF || hoy, d = pd(A), B = st.balC === 'ano' ? iso(new Date(d.getFullYear() - 1, d.getMonth(), d.getDate())) : iso(new Date(d.getFullYear(), d.getMonth(), 0));
  const sa = saldosA(A), sb = saldosA(B), C = D.balance.cuentas, rt = n => C[n]?.root_type, nombreC = n => n.replace(/ - [A-Z]+$/, '');
  const filas = tipo => [...new Set([...Object.keys(sa), ...Object.keys(sb)])].filter(n => rt(n) === tipo).map(n => ({ n, a: (tipo === 'Asset' ? 1 : -1) * (sa[n] || 0), b: (tipo === 'Asset' ? 1 : -1) * (sb[n] || 0) })).filter(f => Math.abs(f.a) > 0.5 || Math.abs(f.b) > 0.5).sort((x, y) => x.n.localeCompare(y.n));
  const res = s => -Object.entries(s).filter(([n]) => ['Income', 'Expense'].includes(rt(n))).reduce((t, [, v]) => t + v, 0);
  const act = filas('Asset'), pas = [...filas('Liability'), ...filas('Equity')], rA = res(sa), rB = res(sb), sum = (xs, k) => xs.reduce((t, f) => t + f[k], 0);
  const tA = sum(act, 'a'), tP = sum(pas, 'a'), banc = act.filter(f => ['Bank', 'Cash'].includes(C[f.n]?.account_type)).reduce((t, f) => t + f.a, 0), pasC = filas('Liability').reduce((t, f) => t + f.a, 0);
  const lnk = n => linkRep('General Ledger', `&account=${encodeURIComponent(JSON.stringify([n]))}&from_date=2000-01-01&to_date=${A}&group_by=Group%20by%20Voucher%20(Consolidated)`, esc(nombreC(n)));
  const tabla = (tit, xs, extra) => `<div class="tabla" style="flex:1 1 420px;min-width:0"><table><thead><tr><th>${tit}</th><th class="n">${fmt(A)}</th><th class="n">${fmt(B)}</th></tr></thead><tbody>${xs.map(f => `<tr><td>${lnk(f.n)}</td><td class="n">${eur(f.a)}</td><td class="n" style="color:var(--mut)">${eur(f.b)}</td></tr>`).join('')}${extra || ''}</tbody></table></div>`;
  const nota = (re, txt) => { const f = [...act, ...pas].find(x => re.test(x.n)); return f && Math.abs(f.a) > 0.5 ? `<p style="margin:0"><b>${eur(f.a)}</b> ${txt}</p>` : ''; };
  const notas = [nota(/^(2210|400900000)\b|recibido pero no facturado|albaranes pendientes/i, 'de material recibido sin factura del proveedor: al llegar la factura pasa a Proveedores.'), nota(/^(2130|438\d{6})\b|anticipo/i, 'cobrados por adelantado sin factura confirmada: confirma las facturas en borrador.'), nota(/^(VAT|477\d{6})\b|IVA repercutido/i, 'de IVA repercutido (ventas): se compensa con el soportado en el modelo 303.'), nota(/^472\d{6}\b|IVA soportado/i, 'de IVA soportado (compras) a deducir en el próximo modelo 303.'), nota(/^1310\b|deudores/i, 'pendientes de cobro de clientes.')].filter(Boolean).join('');
  return `<div class="bar" style="margin:0;align-items:flex-end"><div><h1 style="margin:0">Balance de situación</h1><p class="lead" style="margin:4px 0 0">${esc(CFG.empresa)} · desde el libro mayor de ERPNext · pulsa una cuenta para ver sus asientos</p></div>
   ${puede('finanzas') ? `<button data-act="diario-gestoria" title="Todos los asientos del año, con cuentas de 9 dígitos y la subcuenta de cada cliente y proveedor">Diario para la gestoría</button>` : ''}
   <label style="margin-left:auto">A fecha<input type="date" data-balf value="${A}"></label><label>Comparar con<select data-balc><option value="mes" ${st.balC !== 'ano' ? 'selected' : ''}>Fin del mes anterior</option><option value="ano" ${st.balC === 'ano' ? 'selected' : ''}>Mismo día del año anterior</option></select></label></div>
  ${D.balance.error ? `<p class="vacio">No se pudo leer el libro mayor: ${esc(D.balance.error)}</p>` : ''}
  <div class="kpis"><div class="kpi"><small>Activo</small><b>${eur(tA)}</b><span>${fmt(B)}: ${eur(sum(act, 'b'))}</span></div><div class="kpi"><small>Pasivo</small><b>${eur(pasC)}</b><span>deudas</span></div><div class="kpi"><small>Resultado del ejercicio</small><b style="color:${rA < 0 ? 'var(--red)' : 'var(--ok)'}">${eur(rA)}</b><span>${fmt(B)}: ${eur(rB)}</span></div><div class="kpi"><small>Liquidez inmediata</small><b>${pasC ? (banc / pasC).toFixed(2).replace('.', ',') : '—'}</b><span>bancos / deudas a corto</span></div></div>
  <div style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start">${tabla('Activo', act, `<tr class="tot"><td>Total activo</td><td class="n">${eur(tA)}</td><td class="n">${eur(sum(act, 'b'))}</td></tr>`)}
   ${tabla('Pasivo y patrimonio', pas, `<tr><td>Resultado del ejercicio</td><td class="n">${eur(rA)}</td><td class="n" style="color:var(--mut)">${eur(rB)}</td></tr><tr class="tot"><td>Total pasivo y patrimonio</td><td class="n">${eur(tP + rA)}</td><td class="n">${eur(sum(pas, 'b') + rB)}</td></tr>`)}</div>
  <p class="lead" style="font-size:13px">${Math.abs(tA - tP - rA) < 1 ? '✓ Cuadra: activo = pasivo + patrimonio + resultado.' : `<span style="color:var(--red)">Descuadre de ${eur(tA - tP - rA)}: revisa los asientos de apertura.</span>`} ${linkRep('Balance Sheet', `&period_start_date=${A.slice(0, 4)}-01-01&period_end_date=${A}&periodicity=Monthly&filter_based_on=Date%20Range`, 'Balance en ERPNext ↗')}</p>
  ${notas ? `<div class="tabla" style="padding:16px 20px;display:grid;gap:8px"><b>Para tener en cuenta</b>${notas}</div>` : ''}`;
}

// Enlaces a los artefactos de Claude del proyecto (pizarra y hoja). Son privados de quien los creó hasta que los comparte desde Claude.
const ARTEFACTOS = { circuito: 'https://claude.ai/artifact/JRmXTzpeCCZe8YvfBvUA2t', pruebas: 'https://claude.ai/artifact/HP3DqTpTPjEhExLax4a8mz' };
const nota_art = '<p class="lead" style="font-size:12px">Se abre en Claude, en otra pestaña. Solo lo ven las personas con las que se ha compartido desde Claude (botón Compartir).</p>';
function vCircuito() {
  return `<h1>Circuito (pizarra)</h1><p class="lead">Pizarra compartida con el recorrido completo, de la entrada del cliente a la obra cobrada: quién hace cada paso (comercial, administración, compras y fábrica, montaje), qué hace la app sola y las decisiones abiertas del documento de montajes, con una línea para responder cada una.</p>
  <div class="bar"><a class="btn pri" href="${ARTEFACTOS.circuito}" target="_blank" rel="noopener">Abrir la pizarra ↗</a></div>${nota_art}`;
}
function vPruebas() {
  if (!st.humo && !st.humoPidiendo) { st.humoPidiendo = true; estadoHumo().then(h => { st.humo = h || { ok: false, estado: 'sin datos', url: 'https://github.com/Demojssharo/tecnivalles-apps/actions', cuando: Date.now() }; if (st.vista === 'pruebas') pintar(); }); }
  return `<h1>Plan de pruebas y arranque</h1><p class="lead">Hoja compartida con dos pestañas: el <b>plan de pruebas</b> (los 4 ciclos y las comprobaciones, con resultado, fecha y quién) para repetirlo antes de cada versión, y los <b>datos para el arranque</b> (tarifa, montadores, festivos, IBAN…) con su estado.</p>
  
  <h2>Prueba automática</h2>
  <p class="lead" style="font-size:14px">Después de cada publicación en GitHub, un navegador sin sesión abre la app (pruebas y producción) y comprueba la entrada, el enlace «Entrar», que no haya errores ni respuestas 4xx/5xx, y el móvil. Si ha fallado, «Publicar versión» no deja pasar la versión a producción.</p>
  <p data-humo>${st.humo ? (st.humo.ok ? `<span class="tag ok">Superada</span> ${new Date(st.humo.cuando).toLocaleString('es-ES')}` : `<span class="tag red">Fallida</span> ${new Date(st.humo.cuando).toLocaleString('es-ES')}`) + ` · <a href="${esc(st.humo.url)}" target="_blank" rel="noopener">ver en GitHub ↗</a>` : 'Consultando la última ejecución…'}</p>
  <h2>Antes de cada versión</h2>
  <table style="font-size:13px"><tr><th>Ciclo</th><th>Qué se prueba</th><th>Dónde</th></tr>
   <tr><td>1–4</td><td>Venta, cobro por hitos, compras y montaje de principio a fin; que todo cuadre con el ERP.</td><td>Hoja compartida</td></tr>
   <tr><td>A</td><td>Un ascensor: cambio de % de hitos, retraso del proveedor, abono del proveedor, trabajo extra (sobrecoste), partes y banco.</td><td>Pedidos, Compras, Rentabilidad, Banco</td></tr>
   <tr><td>B</td><td>Dos ascensores: recepción y factura en dos partes, pago duplicado, cobro de más, cobro en un mes cerrado, almacén por obra y banco.</td><td>Compras, Comprobaciones, Banco, Cierre</td></tr>
   <tr><td>Costes</td><td>Material de almacén, horas, gasto directo sin pedido, borradores y anulación: vuelve exacto a la línea base.</td><td>Costes teóricos vs reales</td></tr>
   <tr><td>Acceso</td><td>Sin sesión: entrada de empleados, «Entrar» con la dirección completa, sin errores, móvil. Lo hace la prueba automática.</td><td>GitHub → Prueba de humo</td></tr>
   <tr><td>Ayuda</td><td>La «i» de cada pantalla y los 10 vídeos se abren. Para revisores externos: usuario revisor@tecnivalles.com, solo lectura (contraseña la pone dirección; desactivarlo al acabar).</td><td>Ayuda</td></tr>
   <tr><td>Cuadre</td><td>Comprobaciones «Todo cuadra» y cuadre independiente en verde.</td><td>Comprobaciones</td></tr></table>
  <div class="bar"><a class="btn pri" href="${ARTEFACTOS.pruebas}" target="_blank" rel="noopener">Abrir la hoja ↗</a><button data-v="comprobaciones">Ir a Comprobaciones</button><button data-v="versiones">Ir a Versiones</button></div>${nota_art}`;
}
function vMontajes() {
  if ((st.mvista || 'tablero') !== 'tablero') return `<h1>Montajes</h1>${pestMontajes()}${st.mvista === 'calendario' ? vCalendarioMontadores() : st.mvista === 'ocupacion' ? vOcupacion() : st.mvista === 'estandar' ? vEstandar() : vIndicadoresMontaje()}`;
  const todos = montajesActivos(), com = st.mcom || '', xs = todos.filter(x => !com || comercialDe(x.pr) === com);
  const coms = [...new Set(todos.map(x => comercialDe(x.pr)).filter(Boolean))];
  const prov = xs.filter(x => x.col === 'proveedor'), av = avisosMontaje(xs), mios = st.mmios ? av.filter(a => (USUARIO.perfiles.includes('comercial') && a.quien === 'Comercial') || (puede('finanzas') && ['Administración', 'Compras'].includes(a.quien))) : av;
  return `<h1>Montajes</h1>${pestMontajes()}<p class="lead">Cada pedido es una tarjeta y su columna la deciden las fechas. Pulsa una tarjeta para programar el montaje o marcar el equipo disponible. La línea roja dice qué falta.</p>
  <div class="bar"><label>Comercial <select data-mcom><option value="">Todos</option>${coms.map(c => `<option value="${esc(c)}" ${c === com ? 'selected' : ''}>${esc(c.split('@')[0])}</option>`).join('')}</select></label><small style="color:var(--mut);margin-left:auto">Hoy: ${fmt(hoy)}</small></div>
  <div class="mtj-cols">${COLS.map(([k, t]) => { const cs = xs.filter(x => x.col === k); return `<div class="mtj-col"><h3>${t} <span class="tag">${cs.length}</span></h3>${cs.map(tarjetaMontaje).join('') || '<p class="vacio" style="font-size:12px">—</p>'}</div>`; }).join('')}</div>
  <p class="lead" style="font-size:13px;margin-top:8px">Con el proveedor: ${prov.filter(x => !x.reserva).length} en curso · ${prov.filter(x => x.reserva).length} reserva(s) · ${prov.filter(x => x.sinFecha).length} sin fecha${xs.some(x => x.col === 'sin') ? ` · sin montaje: ${xs.filter(x => x.col === 'sin').length}` : ''} ${prov.length ? `<button class="lnk" data-mverprov="1">${st.mverprov ? 'ocultar' : 'ver'}</button>` : ''}</p>
  ${st.mverprov ? `<div style="display:flex;flex-wrap:wrap;gap:8px">${prov.map(x => tarjetaMontaje({ ...x, col: 'programar' })).join('')}</div>` : ''}
  <h2 style="margin-top:18px">Avisos <span class="tag ${av.some(a => a.nivel === 3) ? 'red' : ''}">${av.length}</span> <label class="chk" style="display:inline-flex;font-size:13px;font-weight:400;margin-left:10px"><input type="checkbox" data-mmios ${st.mmios ? 'checked' : ''}> solo lo mío</label></h2>
  ${mios.length ? `<table style="font-size:13px"><tr><th>Aviso</th><th>Qué pasa</th><th>Para</th></tr>${mios.slice(0, 40).map(a => `<tr><td>${a.nivel === 3 ? '<span class="tag red">' + esc(a.tipo) + '</span>' : esc(a.tipo)}</td><td><button class="lnk" data-programar="${esc(a.pr.name)}">${esc(a.txt)}</button></td><td><small>${esc(a.quien)}</small></td></tr>`).join('')}</table>` : '<p class="vacio">Nada pendiente.</p>'}`;
}
function formProgramar(nombre) {
  const pr = D.proyectos.find(p => p.name === nombre), x = estadoMontaje(pr), m = modeloDe(pr), P = PARAM(), ms = (D.montadores || []).filter(a => a.activo);
  const selM = (n, v) => `<select name="${n}"><option value="">Montador…</option>${ms.map(a => `<option ${a.nombre === v ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')}${v && !ms.some(a => a.nombre === v) ? `<option selected>${esc(v)}</option>` : ''}</select>`;
  const po = x.po;
  abrirCajon(`Programar · ${sinDemo(pr.customer || pr.name)}`, `
   <p class="lead" style="margin:0">${esc(x.so?.name || '')} · ${esc(m?.item_name || '')} · ${esc(poblacionDe(pr))}</p>
   ${po ? `<fieldset class="bomset"><legend>Equipo · ${esc(sinDemo(po.supplier))} · ${erpDoc('Purchase Order', po.name)}</legend>
    <div class="dos"><label>Fecha prevista del proveedor${po.fecha_prevista_original && po.fecha_prevista_original !== fechaProv(po) ? ` <small>original ${fmt(po.fecha_prevista_original)}</small>` : ''}<input name="fp" type="date" value="${esc(fechaProv(po) || '')}"></label>
    <label>Disponible${po.disponible_fecha ? ` <small>marcado por ${esc((po.disponible_por || '').split('@')[0])}</small>` : ''}<input name="disp" type="date" value="${esc(f10(po.disponible_fecha))}"></label></div></fieldset>` : ''}
   <div class="bar" style="margin:0"><label class="chk"><input type="radio" name="modo" value="De una vez" ${x.dos ? '' : 'checked'}> De una vez</label><label class="chk"><input type="radio" name="modo" value="En 2 fases" ${x.dos ? 'checked' : ''}> En 2 fases</label></div>
   <fieldset class="bomset"><legend data-f1leg>${x.dos ? 'Fase 1 · mecánica + puertas' : 'Montaje'}</legend><div class="dos">${selM('m1', x.f1?.tecnico)}<span></span></div>
    <div class="dos"><label>Inicio<input name="i1" type="date" value="${esc(x.f1?.tecnico ? f10(x.f1.exp_start_date) : '')}"></label><label>Fin <small>${m?.dias_montaje_f1 ? 'orientativo ' + m.dias_montaje_f1 + ' días laborables' : ''}</small><input name="e1" type="date" value="${esc(x.f1?.tecnico ? f10(x.f1.exp_end_date) : '')}"></label></div></fieldset>
   <fieldset class="bomset" data-f2 ${x.dos ? '' : 'hidden'}><legend>Fase 2 · cabina + eléctrica + puesta en marcha</legend><p class="lead" style="margin:0;font-size:12px">Entre fases, el paleta de la obra remata puertas y acabados.</p><div class="dos">${selM('m2', x.f2?.tecnico)}<span></span></div>
    <div class="dos"><label>Inicio<input name="i2" type="date" value="${esc(f10(x.f2?.exp_start_date))}"></label><label>Fin <small>${m?.dias_montaje_f2 ? 'orientativo ' + m.dias_montaje_f2 + ' días' : ''}</small><input name="e2" type="date" value="${esc(f10(x.f2?.exp_end_date))}"></label></div></fieldset>
   ${x.tv ? `<fieldset class="bomset"><legend>Entrega a la mantenedora</legend><div class="dos"><label>Empresa<select name="mant">${(D.mantenedoras || []).map(s => `<option ${s.name === (pr.mantenedora || P.mantenedora) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label><label>Día<input name="dman" type="date" value="${esc(f10(pr.entrega_mantenedora))}"></label></div>${selM('mman', pr.montador_entrega)}</fieldset>` : ''}
   <label>Nota<input name="nota" value="${esc(pr.nota_montaje || '')}"></label>
   ${!x.ini ? `<label>Espera acordada con el cliente <small>motivo; con esto no salta «equipo parado»</small><input name="espera" value="${esc(pr.espera_acordada || '')}" placeholder="p. ej. el cliente acaba la obra civil en febrero"></label>` : ''}
   ${!x.ini ? `<label class="chk"><input type="checkbox" name="reserva" ${pr.reserva ? 'checked' : ''}> Reserva: el cliente reserva y aún no se pide al proveedor</label>` : ''}
   ${pr.reserva && (pr.compras || []).some(po => po.docstatus === 0) && puede('finanzas') ? `<button type="button" class="pri" data-pedirprov="${esc(pr.name)}">Pedir al proveedor ahora</button>` : ''}
   <label class="chk"><input type="checkbox" name="sinm" ${pr.sin_montaje ? 'checked' : ''}> Sin montaje</label><label data-motivo ${pr.sin_montaje ? '' : 'hidden'}>Motivo<input name="motivo" value="${esc(pr.motivo_sin_montaje || '')}"></label>
   <p class="lead" style="margin:0;font-size:12px">Días laborables, sin festivos. Al guardar, la tarjeta cambia de columna sola y los vencimientos del 40 % y del 10 % pasan al inicio y al día siguiente del fin del montaje.</p>`,
  `<button type="button" data-cerrar>Cerrar</button><button class="pri" type="submit">Guardar</button>`,
  async f => guardarProgramacion(pr, x, f),
  cajon => { const f = $('form', cajon), dl = m || {};
    cajon.addEventListener('change', e => { const n = e.target.name;
      if (n === 'modo') { const dos = f.modo.value === 'En 2 fases'; $('[data-f2]', cajon).hidden = !dos; $('[data-f1leg]', cajon).textContent = dos ? 'Fase 1 · mecánica + puertas' : 'Montaje'; }
      if (n === 'sinm') $('[data-motivo]', cajon).hidden = !f.sinm.checked;
      if (n === 'i1' && f.i1.value && !f.e1.value) f.e1.value = finLaborable(f.i1.value, (f.modo.value === 'En 2 fases' ? dl.dias_montaje_f1 : (dl.dias_montaje_f1 || 0) + (dl.dias_montaje_f2 || 0)) || 1);
      if (n === 'i2' && f.i2.value && !f.e2.value) f.e2.value = finLaborable(f.i2.value, dl.dias_montaje_f2 || 1); });
    f.dataset.forzar = ''; firmaDocs(refsProgramar(pr, x)).then(o => { f._firma = o; }).catch(() => 0); });
}
const refsProgramar = (pr, x) => [['Project', pr.name], ['Task', x.f1?.name], ['Task', x.f2?.name], ['Purchase Order', x.po?.name]].filter(r => r[1]);
async function firmaDocs(refs) { const o = {}; for (const [dt, n] of refs) { const d = (await lista(dt, ['modified', 'modified_by'], [['name', '=', n]], null, 1))[0]; o[dt + '|' + n] = d ? d.modified + '|' + d.modified_by : ''; } return o; }
async function guardarProgramacion(pr, x, f) {
  const P = PARAM(), dos = f.modo.value === 'En 2 fases';
  // Si otra persona ha guardado la obra, sus fases o el pedido de compra desde que se abrió esta ventana, no se pisa sin avisar.
  if (f._firma && f.dataset.forzarConc !== '1') { const ahora = await firmaDocs(refsProgramar(pr, x)), dif = Object.keys(ahora).filter(k => f._firma[k] !== undefined && ahora[k] !== f._firma[k]);
    if (dif.length) { const [mod, por] = ahora[dif[0]].split('|'); f.dataset.forzarConc = '1'; throw new Error(`${(por || 'Otra persona').split('@')[0]} cambió ${dif.map(k => k.split('|')[1]).join(', ')} a las ${String(mod).slice(11, 16)} mientras tenías esto abierto. Cierra y vuelve a abrir para ver sus cambios, o pulsa «Guardar» otra vez para guardar lo tuyo encima.`); } }
  // Fechas de montaje en el pasado: mueven los hitos del 40 % y del 10 % y disparan avisos; se confirma con un segundo «Guardar».
  const retro = [f.i1?.value, dos && f.i2?.value].filter(Boolean).some(d => d < hoy && d !== f10(x.f1?.exp_start_date) && d !== f10(x.f2?.exp_start_date));
  if (retro && f.dataset.forzarRetro !== '1') { f.dataset.forzarRetro = '1'; throw new Error('Pones un montaje en una fecha pasada: el hito del 40 % (y el del 10 % si acaba) pasará a tocar ya y saltarán sus avisos. Si es correcto, pulsa «Guardar» otra vez.'); }
  if (f.sinm.checked) { if (!f.motivo.value.trim()) throw new Error('Indica el motivo de «sin montaje»'); await fijar('Project', pr.name, { sin_montaje: 1, motivo_sin_montaje: f.motivo.value.trim() }); await recargar(); return toast('Marcado sin montaje'); }
  // Equipo: fecha prevista (guardando la original) y disponible
  if (x.po) { const cambios = {}; const fp = f.fp.value || null;
    if (fp !== (fechaProv(x.po) || null)) { cambios.fecha_prevista = fp; if (!x.po.fecha_prevista_original && fechaProv(x.po)) cambios.fecha_prevista_original = fechaProv(x.po); else if (!x.po.fecha_prevista_original && fp) cambios.fecha_prevista_original = fp; }
    if ((f.disp.value || '') !== f10(x.po.disponible_fecha)) { cambios.disponible_fecha = f.disp.value || null; cambios.disponible_por = f.disp.value ? USUARIO.id : null; }
    if (Object.keys(cambios).length) await call('frappe.client.set_value', { doctype: 'Purchase Order', name: x.po.name, fieldname: cambios }); }
  const fs = [{ m: f.m1.value, i: f.i1.value, e: f.e1.value }, dos ? { m: f.m2.value, i: f.i2.value, e: f.e2.value } : null];
  const prog = fs[0].m || fs[0].i;
  if (prog) {
    if (!fs[0].m || !fs[0].i) throw new Error('Para programar: montador y día de inicio');
    fs.filter(Boolean).forEach((z, k) => { if (z.i && !laborable(z.i)) throw new Error(`El inicio de la ${dos ? 'fase ' + (k + 1) : 'montaje'} (${fmt(z.i)}) no es laborable`); if (z.e && z.e < z.i) throw new Error('El fin no puede ser antes del inicio'); });
    if (dos && fs[1].i && fs[1].i < (fs[0].e || fs[0].i)) throw new Error('La fase 2 empieza antes de acabar la fase 1');
    const cs = fs.filter(z => z && z.m && z.i).flatMap(z => choques(z.m, z.i, z.e || z.i, pr.name).map(c => `${z.m} ya está en ${sinDemo(c.p.customer || c.p.name)} del ${fmt(c.ini)} al ${fmt(c.fin)}`));
    if (cs.length && f.dataset.forzar !== '1') { f.dataset.forzar = '1'; throw new Error(cs.join(' · ') + '. Pulsa «Guardar» otra vez para guardarlo igualmente.'); }
    const minIni = fs.filter(z => z && z.i).map(z => z.i).sort()[0];
    if (minIni && pr.expected_start_date && minIni < f10(pr.expected_start_date)) await fijar('Project', pr.name, { expected_start_date: minIni });
    const { f1, f2 } = fasesDe(pr);
    const datos1 = { subject: dos ? 'Montaje · fase 1 · mecánica + puertas' : 'Montaje · de una vez', type: 'Montaje', tecnico: fs[0].m, aviso_email: emailMontador(fs[0].m), exp_start_date: fs[0].i, exp_end_date: fs[0].e || fs[0].i };
    if (f1) await fijar('Task', f1.name, datos1); else await crear({ doctype: 'Task', project: pr.name, status: 'Open', ...datos1 });
    if (dos && (fs[1].i || fs[1].m)) { const d2 = { subject: 'Montaje · fase 2 · cabina + eléctrica + puesta en marcha', type: 'Montaje', tecnico: fs[1].m || null, aviso_email: emailMontador(fs[1].m), exp_start_date: fs[1].i || null, exp_end_date: fs[1].e || fs[1].i || null };
      if (f2) await fijar('Task', f2.name, d2); else await crear({ doctype: 'Task', project: pr.name, status: 'Open', ...d2 }); }
    if (!dos && f2 && !(D.partes || []).some(p => p.tarea === f2.name)) await call('frappe.client.delete', { doctype: 'Task', name: f2.name }).catch(() => 0);
  }
  const campos = { fases_montaje: dos ? 'En 2 fases' : 'De una vez', sin_montaje: 0, nota_montaje: f.nota.value || null };
  if (f.espera) campos.espera_acordada = f.espera.value.trim() || null;
  if (f.reserva) campos.reserva = f.reserva.checked ? 1 : 0;
  if (f.mant) Object.assign(campos, { mantenedora: f.mant.value || null, entrega_mantenedora: f.dman.value || null, montador_entrega: f.mman.value || null });
  await fijar('Project', pr.name, campos);
  await tras(pr.name);
  refrescarEnlacesParte([f.m1?.value, f.m2?.value, x.f1?.tecnico, x.f2?.tecnico]).catch(() => 0);
  toast(prog ? 'Montaje programado' : 'Guardado');
}

function vCatalogos() {
  const P = PARAM(), dir = puede('ajustes'), mods = D.productos.filter(p => CFG.familiasProducto.slice(0, 5).includes(p.item_group) && p.is_sales_item);
  const num = (k, v, w = 70) => `<input type="number" data-param="${k}" value="${v}" style="width:${w}px" ${dir ? '' : 'disabled'}>`;
  return `<h1>Montadores y parámetros</h1><p class="lead">Catálogos del tablero de montajes, editables sin programador. Los cambios se guardan al salir de cada casilla y quedan en el historial de ERPNext.</p>
  <h2>Montadores <button class="lnk" data-addmontador>+ añadir</button></h2>
  <table><tr><th>Nombre</th><th>Email (avisos)</th><th>Usuario de la app</th><th>Empleado <small>(coste/hora)</small></th><th>Partes</th><th>Tipo</th><th>Activo</th><th>Montajes programados</th></tr>${(D.montadores || []).map(a => `<tr><td>${esc(a.nombre)}</td><td><input type="email" data-mont="${esc(a.name)}|email" value="${esc(a.email || '')}" style="width:190px" ${dir ? '' : 'disabled'}></td><td><input data-mont="${esc(a.name)}|usuario" value="${esc(a.usuario || '')}" placeholder="email de acceso" style="width:190px" ${dir ? '' : 'disabled'}></td><td><select data-mont="${esc(a.name)}|empleado" ${dir ? '' : 'disabled'} style="max-width:180px"><option value="">${a.tipo === 'Externo' ? '— (externo)' : '—'}</option>${(D.empleados || []).map(e => `<option value="${esc(e.name)}" ${e.name === a.empleado ? 'selected' : ''}>${esc(sinDemo(e.employee_name))}</option>`).join('')}</select></td><td>${dir ? `<button class="lnk" data-enlaceparte="${esc(a.name)}">${a.token ? 'enlace ✓' : 'crear enlace'}</button>` : (a.token ? '✓' : '—')}</td><td><select data-mont="${esc(a.name)}|tipo"><option ${a.tipo === 'Propio' ? 'selected' : ''}>Propio</option><option ${a.tipo === 'Externo' ? 'selected' : ''}>Externo</option></select></td><td><input type="checkbox" data-mont="${esc(a.name)}|activo" ${a.activo ? 'checked' : ''} style="width:auto"></td><td><small>${ocupaciones(null).filter(o => o.quien === a.nombre && o.fin >= hoy).map(o => `${fmt(o.ini)}–${fmt(o.fin)} ${esc(sinDemo(o.p.customer || ''))}`).join(' · ') || '—'}</small></td></tr>`).join('')}</table>
  <h2>Empresas mantenedoras <button class="lnk" data-addmant>+ añadir</button></h2><p>${(D.mantenedoras || []).map(m => `<span class="tag">${esc(m.name)}</span>`).join(' ') || '—'} <small style="color:var(--mut)">por defecto: ${esc(P.mantenedora)}</small></p>
  <h2>Modelos</h2><table style="font-size:13px"><tr><th>Modelo</th><th>Familia</th><th>Entrega a mantenedora</th><th class="n">Días fase 1</th><th class="n">Días fase 2</th></tr>${mods.map(p => `<tr><td>${esc(p.item_code)} · ${esc(p.item_name)}</td><td><small>${esc(p.item_group)}</small></td><td><input type="checkbox" data-modelo="${esc(p.item_code)}|requiere_mantenedora" ${p.requiere_mantenedora ? 'checked' : ''} style="width:auto" ${dir ? '' : 'disabled'}></td><td class="n"><input type="number" min="0" data-modelo="${esc(p.item_code)}|dias_montaje_f1" value="${p.dias_montaje_f1 || 0}" style="width:60px" ${dir ? '' : 'disabled'}></td><td class="n"><input type="number" min="0" data-modelo="${esc(p.item_code)}|dias_montaje_f2" value="${p.dias_montaje_f2 || 0}" style="width:60px" ${dir ? '' : 'disabled'}></td></tr>`).join('')}</table>
  <p class="lead" style="font-size:12px">Días orientativos: proponen la fecha de fin al programar. Valores iniciales provisionales: revísalos.</p>
  <h2>Parámetros de avisos ${dir ? '' : '<small style="font-weight:400">(los cambia dirección)</small>'}</h2>
  <table><tr><td>Pasar a «Por programar» antes de la fecha del proveedor</td><td>${num('aviso_proveedor_dias', P.aviso)} días</td></tr><tr><td>Equipo parado: disponible sin fecha de montaje</td><td>${num('parado_dias', P.parado)} días</td></tr><tr><td>Reclamar la factura del 40 % tras empezar el montaje</td><td>${num('reclamar_40_dias', P.reclamar)} días</td></tr><tr><td>Margen para dar un hito por facturado</td><td>${num('margen_puntos', P.margen)} puntos</td></tr><tr><td>Sobrecoste que hace crítica una obra aunque el margen siga por encima del objetivo (0 = no aplicar)</td><td>${num('sobrecoste_critico', P.sobrecoste, 90)} €</td></tr></table>
  <h2>Hitos de facturación por defecto ${dir ? '' : '<small style="font-weight:400">(los cambia dirección)</small>'}</h2>
  ${D.plantillaPagos ? `<p class="lead" style="font-size:13px;margin:0">Se aplican a los pedidos nuevos. Cada pedido se puede cambiar en Facturación (botón %).</p><table data-plantilla><tr><th>Hito</th><th class="n">%</th><th class="n">Acumulado</th></tr>${D.plantillaPagos.terms.map((r, k, a) => `<tr><td>${esc(r.payment_term)}</td><td class="n"><input type="number" step="0.01" min="0" max="100" data-plantpct="${k}" value="${+r.invoice_portion}" style="width:70px" ${dir ? '' : 'disabled'}></td><td class="n">${a.slice(0, k + 1).reduce((t, x) => t + +x.invoice_portion, 0)} %</td></tr>`).join('')}</table>${dir ? '<button data-act="guardar-plantilla">Guardar % por defecto</button>' : ''}` : '<p class="vacio">No encuentro la plantilla de cobros.</p>'}
  <h2>Causas de retraso e incidencias ${dir ? '' : '<small style="font-weight:400">(las cambia dirección)</small>'}</h2>
  <p class="lead" style="font-size:13px;margin:0">Las que elige el montador en su parte diario y al acabar un montaje que se ha alargado. Una por línea.</p>
  <textarea data-param="causas_retraso" rows="6" style="max-width:460px" ${dir ? '' : 'disabled'}>${esc(causasRetraso().join('\n'))}</textarea>
  <h2>Avisos por email ${dir ? '' : '<small style="font-weight:400">(los cambia dirección)</small>'}</h2>
  <p class="lead" style="font-size:13px;margin:0">Cada día ERPNext revisa las fechas y envía: «Montaje mañana» al montador y a quien lo programó, «Montaje sin confirmar» si nadie pulsó «He empezado», «Toca facturar» al empezar y al acabar el montaje (a administración) y «Proveedor retrasado» (a compras).</p>
  <table><tr><td>Avisos activos</td><td><label class="chk"><input type="checkbox" data-avisos ${D.ajustes?.avisos_email ? 'checked' : ''} ${dir ? '' : 'disabled'}> ${D.ajustes?.avisos_email ? 'Sí, se envían' : 'No, desactivados'}</label></td></tr>
   <tr><td>Email de administración</td><td><input type="email" data-param="email_administracion" value="${esc(D.ajustes?.email_administracion || '')}" style="width:240px" ${dir ? '' : 'disabled'}></td></tr>
   <tr><td>Email de compras</td><td><input type="email" data-param="email_compras" value="${esc(D.ajustes?.email_compras || '')}" style="width:240px" ${dir ? '' : 'disabled'}></td></tr></table>
  <p class="lead" style="font-size:12px">Para que el montador reciba sus avisos y use «Mis montajes» en el móvil, rellena su email y su usuario en la tabla de montadores.</p>
  <p class="lead" style="font-size:13px">Festivos: ${D.ajustes?.festivos ? `${enlaceErp('holiday-list/' + encodeURIComponent(D.ajustes.festivos), esc(D.ajustes.festivos))} · ${D.festivos.size} días no laborables (fines de semana y festivos de Cataluña y nacionales; añade los locales de cada municipio)` : 'sin calendario'}</p>`;
}
function formMontador() {
  abrirCajon('Nuevo montador', `<label>Nombre<input name="nombre" required></label><label>Tipo<select name="tipo"><option>Propio</option><option>Externo</option></select></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Crear</button>`,
  async f => { await crear({ doctype: 'TV Montador', nombre: f.nombre.value.trim(), tipo: f.tipo.value, activo: 1 }); await recargar(); toast('Montador creado'); });
}
function formMantenedora() {
  abrirCajon('Nueva empresa mantenedora', `<label>Nombre<input name="nombre" required></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Crear</button>`,
  async f => { await crear({ doctype: 'Supplier', supplier_name: f.nombre.value.trim(), supplier_group: 'Mantenedoras', supplier_type: 'Company', country: 'Spain' }); await recargar(); toast('Mantenedora creada'); });
}

// ---------------------------------------------------------------- MONTAJE
function montajes() {
  return D.proyectos.flatMap(p => p.tareas.filter(t => t.type === 'Montaje').map(t => ({ ...t, cliente: p.customer }))).sort((a, b) => a.exp_start_date.localeCompare(b.exp_start_date));
}
function vMontaje() {
  const M = montajes().filter(t => !st.tecnico || (t.tecnico || 'Sin asignar') === st.tecnico);
  const tecs = [...new Set(montajes().map(t => t.tecnico || 'Sin asignar'))].sort();
  return `<h1>Montaje</h1><p class="lead">Plan de montaje en obra por técnico. Salen de las tareas «Montaje» de cada proyecto; cambia el técnico o márcalas hechas y se guarda en ERPNext.</p>
  <div class="bar"><button data-tec="" class="${!st.tecnico ? 'on' : ''}">Todos</button>${tecs.map(t => `<button data-tec="${esc(t)}" class="${st.tecnico === t ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>
  ${M.length ? `<div class="scroll"><table><tr><th>Fechas</th><th>Tarea</th><th>Cliente</th><th>Técnico</th><th>Estado</th><th></th></tr>${M.map(t => `<tr><td style="white-space:nowrap">${fmt(t.exp_start_date)}${t.exp_end_date && t.exp_end_date.slice(0, 10) !== t.exp_start_date.slice(0, 10) ? ' – ' + fmt(t.exp_end_date) : ''}</td><td><button class="lnk" data-tarea="${esc(t.name)}">${esc(sinNum(t.subject))}</button></td><td>${esc(sinDemo(t.cliente))}</td><td>${esc(t.tecnico || 'Sin asignar')}</td><td>${estadoTxt(t.status)}</td><td>${t.status !== 'Completed' ? `<button data-hecha="${esc(t.name)}">Hecha</button>` : ''}</td></tr>`).join('')}</table></div>` : '<p class="vacio">No hay tareas de montaje.</p>'}`;
}

// ---------------------------------------------------------------- HOME (compradores)
const configurable = h => CFG.familiasProducto.slice(0, 5).includes(h.familia);
const comprable = h => h.precio && !configurable(h);
const precioTxt = (h, iva) => h.precio && configurable(h) ? `<small>desde</small> <b${iva ? ' style="font-size:26px"' : ''}>${eur(precioHome(h))}</b> <small>+ IVA · se configura a medida en la visita</small>` : h.precio ? `<b${iva ? ' style="font-size:26px"' : ''}>${eur(precioHome(h))}</b>${h.descuento ? ` <s>${eur(h.precio)}</s>${iva ? ` <span class="tag red">−${h.descuento}%</span>` : ''}` : ''} <small>+ IVA${iva ? ' · ' + eur(precioHome(h) * (1 + IVA)) + ' con IVA' : ''}</small>` : `<b${iva ? ' style="font-size:22px"' : ''}>Precio a consultar</b> <small>te preparamos una oferta a medida</small>`;
const precioHome = h => Math.round((h.precio || 0) * (1 - (h.descuento || 0) / 100) * 100) / 100;
const imgHome = h => h.imagen ? `<img src="${esc(h.imagen)}" alt="${esc(h.item_name)}" loading="lazy">` : `<svg viewBox="0 0 240 180" aria-hidden="true">${DIBUJO[h.familia] || DIBUJO['Mantenimiento y servicios']}</svg>`;
const ESTADO_SOL = { 'Nueva': ['Recibida', ''], 'En curso': ['En curso', ''], 'Convertida': ['Atendida', 'ok'], 'Descartada': ['Cerrada', 'mut'] };
function vHome() {
  const hs = (D.home || []).filter(h => h.publicado);
  const ordenF = f => { const i = CFG.familiasProducto.indexOf(f); return i < 0 ? 99 : i; };
  const fams = [...new Set(hs.map(h => h.familia))].sort((a, b) => ordenF(a) - ordenF(b));
  const mias = USUARIO.empleado ? [] : D.solicitudes;
  return `${USUARIO.empleado ? `<div class="aviso">Vista previa de la home de compradores: <b>${location.origin}/productos</b>. Solo muestra los productos marcados «Mostrar en la home» en el Catálogo (${hs.length}). Los compradores no ven nada más.</div>` : ''}
  <section class="hero"><h1>Ascensores, plataformas y salvaescaleras</h1><p class="lead">Elige un producto y pide una visita técnica, una oferta a medida o cómpralo directamente, sin registrarte. Instalación en Barcelona y el Vallès.</p>
   <div class="bar"><button class="pri grande" data-act="llamada">📞 Te llamamos</button><span class="lead" style="margin:0">Déjanos tu teléfono y te asesoramos sin compromiso, o llama gratis al <a href="tel:+34900182838"><b>900 18 28 38</b></a>. Fabricación propia, garantía y financiación hasta 5 años.</span></div></section>
  ${fams.map(f => `<h2>${esc(f)}</h2><div class="grid">${hs.filter(h => h.familia === f).map(h => `<article class="card" data-hprod="${esc(h.name)}" tabindex="0" role="button" aria-label="Ver ${esc(h.item_name)}">
    <div class="img">${imgHome(h)}</div><h3>${esc(h.item_name)}</h3><p style="margin:0;font-size:14px">${esc(h.descripcion)}</p>
    <div class="meta"><span>Zona: <b>${esc(h.zona || '—')}</b></span>${h.render ? '<span>Render 3D</span>' : ''}${h.video ? '<span>Vídeo</span>' : ''}</div>
    <div class="pr">${precioTxt(h)}</div>
    <div class="bar" style="margin:4px 0 0"><button data-pedir="Visita" data-h="${esc(h.name)}">Pedir visita</button><button ${comprable(h) ? '' : 'class="pri" '}data-pedir="Oferta" data-h="${esc(h.name)}">Pedir oferta</button>${comprable(h) ? `<button class="pri" data-pedir="Compra" data-h="${esc(h.name)}">Comprar</button>` : ''}<button class="lnk" data-llamar="${esc(h.name)}">📞 Te llamamos</button></div></article>`).join('')}</div>`).join('') || '<p class="vacio">Todavía no hay productos publicados.</p>'}
  ${!USUARIO.empleado && USUARIO.id && USUARIO.id !== 'Guest' ? `<h2 id="mis-solicitudes">Mis solicitudes</h2>${mias.length ? `<table><tr><th>Fecha</th><th>Solicitud</th><th>Producto</th><th>Estado</th></tr>${mias.map(x => `<tr><td>${fmt(x.creation)}</td><td>${esc(x.tipo === 'Compra' ? 'Compra' : x.tipo === 'Visita' ? 'Visita técnica' : 'Oferta')}</td><td>${esc(x.producto_nombre || '')}${x.cantidad > 1 ? ' × ' + x.cantidad : ''}</td><td><span class="tag ${ESTADO_SOL[x.estado]?.[1] || ''}">${ESTADO_SOL[x.estado]?.[0] || esc(x.estado)}</span></td></tr>`).join('')}</table>` : '<p class="vacio">Aún no has hecho ninguna solicitud.</p>'}` : ''}`;
}
function fichaHome(name) {
  const h = D.home.find(x => x.name === name); if (!h) return;
  abrirCajon(h.item_name, `<div class="img ficha">${imgHome(h)}</div>
   <p>${esc(h.descripcion)}</p>
   <div class="meta"><span>${esc(h.familia)}</span><span>Zona: <b>${esc(h.zona || '—')}</b></span></div>
   <div class="pr">${precioTxt(h, true)}</div>
   <div class="bar">${h.ficha ? `<a class="btn" href="${esc(h.ficha)}" target="_blank" rel="noopener">Ficha técnica (PDF)</a>` : ''}${h.render ? `<a class="btn" href="${esc(h.render)}" target="_blank" rel="noopener">Ver render 3D</a>` : ''}${h.video ? `<a class="btn" href="${esc(h.video)}" target="_blank" rel="noopener">Ver vídeo</a>` : ''}</div>
   <p class="lead" style="font-size:13px">${configurable(h) ? 'Precio de partida del equipo base. En la visita técnica configuramos contigo medidas, puertas, acabados y la obra necesaria, y te damos el precio cerrado al momento. Financiación hasta 5 años.' : h.precio ? 'Precio orientativo del equipo instalado. La obra civil depende del hueco; en la visita técnica lo concretamos.' : 'Cada instalación se hace a medida: tras la visita técnica te enviamos la oferta cerrada. Financiación hasta 5 años.'}</p>`,
  `<button type="button" data-llamar="${esc(h.name)}">📞 Te llamamos</button><button type="button" data-pedir="Visita" data-h="${esc(h.name)}">Pedir visita</button><button type="button" ${comprable(h) ? '' : 'class="pri" '}data-pedir="Oferta" data-h="${esc(h.name)}">Pedir oferta</button>${comprable(h) ? `<button type="button" class="pri" data-pedir="Compra" data-h="${esc(h.name)}">Comprar</button>` : ''}`, async () => {});
}
async function enviarSolicitud(doc) {
  const datos = { doctype: 'TV Solicitud', estado: 'Nueva', ...doc }; delete datos.t;
  if (USUARIO.id && USUARIO.id !== 'Guest') return crear(datos);
  const body = new URLSearchParams({ web_form: 'solicitud-tecni-vallès', data: JSON.stringify(datos) });
  const r = await fetch('/api/method/frappe.website.doctype.web_form.web_form.accept', { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'X-Frappe-CSRF-Token': csrf() }, body });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(errorTexto(j) || 'No se pudo enviar. Llámanos directamente.');
  return j.message;
}
function formLlamada(name) {
  const h = name ? D.home.find(x => x.name === name) : null;
  abrirCajon('Te llamamos', `
   <p class="lead" style="margin:0">Déjanos tu teléfono y te llamamos sin compromiso${h ? ` para hablar de <b>${esc(h.item_name)}</b>` : ''}.</p>
   <div class="dos"><label>Nombre<input name="nombre" required value="${esc(USUARIO.empleado ? '' : USUARIO.nombre)}" autocomplete="name"></label><label>Teléfono<input name="telefono" type="tel" required autocomplete="tel" inputmode="tel"></label></div>
   <label>¿Cuándo te va mejor?<select name="franja"><option>Mañana (9-13 h)</option><option>Mediodía (13-16 h)</option><option>Tarde (16-19 h)</option></select></label>
   ${h ? '' : `<label>¿Qué te interesa? <small>opcional</small><select name="producto"><option value="">No lo sé todavía</option>${(D.home || []).filter(x => x.publicado).map(x => `<option value="${esc(x.name)}">${esc(x.item_name)}</option>`).join('')}</select></label>`}
   <label>Población<input name="poblacion" autocomplete="address-level2"></label>
   <input name="web" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
   <p class="lead" style="margin:0;font-size:12px">Usaremos tus datos solo para llamarte por esta consulta.</p>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">📞 Llamadme</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f)); if (d.web) return; // trampa anti-robots
    await enviarSolicitud({ tipo: 'Llamada', producto: h ? h.name : (d.producto || null), nombre: d.nombre, telefono: d.telefono, franja: d.franja, poblacion: d.poblacion, cantidad: 1, ...origenGuardado() });
    try { window.posthog && posthog.capture('solicitud_creada', { tipo: 'Llamada', canal: origenGuardado().utm_source }); } catch {}
    if (USUARIO.empleado || (USUARIO.id && USUARIO.id !== 'Guest')) await recargar();
    toast('¡Gracias! Te llamamos ' + d.franja.toLowerCase().replace(/ \(.*\)/, '') + '.');
  });
}
function formSolicitud(tipo, name) {
  const h = D.home.find(x => x.name === name); if (!h) return;
  const T = { Visita: 'Pedir visita técnica', Oferta: 'Pedir oferta', Compra: 'Comprar' }[tipo];
  abrirCajon(`${T} · ${h.item_name}`, `
   ${tipo === 'Compra' ? `<div class="box"><b>${esc(h.item_name)}</b><br>${eur(precioHome(h))} + IVA por unidad.<br><small>Forma de pago: 50 % al confirmar el pedido (Bizum o transferencia), 40 % a la entrega del material y 10 % tras la revisión de la instalación. Te enviaremos la proforma del 50 %.</small></div>` : ''}
   <div class="dos"><label>Nombre y apellidos<input name="nombre" required value="${esc(USUARIO.nombre)}"></label><label>Teléfono<input name="telefono" type="tel" required></label></div>
   <label>Email<input name="email" type="email" value="${esc(USUARIO.empleado || USUARIO.id === 'Guest' ? '' : USUARIO.id)}"></label>
   <div class="dos"><label>Dirección de la obra<input name="direccion" ${tipo !== 'Oferta' ? 'required' : ''}></label><label>Población<input name="poblacion" required></label></div>
   ${tipo === 'Visita' ? `<label>Fecha preferida para la visita<input name="fecha_preferida" type="date" min="${iso(addD(HOY, 1))}"></label>` : `<label>Unidades<input name="cantidad" type="number" min="1" step="1" value="1" required></label>`}
   <label>${tipo === 'Visita' ? 'Cuéntanos tu caso' : 'Notas'} <small>opcional</small><textarea name="notas" rows="3" placeholder="${tipo === 'Visita' ? 'Plantas, tipo de escalera, medidas aproximadas…' : 'Medidas, plazo deseado, dudas…'}"></textarea></label>
   ${tipo === 'Compra' ? '<label class="chk"><input type="checkbox" name="acepto" required> Acepto el precio y la forma de pago indicados</label>' : ''}
   <input name="web" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
   <p class="lead" style="margin:0;font-size:12px">No hace falta registrarse. Usaremos tus datos solo para atender esta solicitud.</p>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">${tipo === 'Compra' ? 'Confirmar compra' : 'Enviar solicitud'}</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f));
    if (d.web) return;
    await enviarSolicitud({ tipo, producto: h.name, cantidad: +d.cantidad || 1, nombre: d.nombre, telefono: d.telefono, email: d.email, direccion: d.direccion, poblacion: d.poblacion, fecha_preferida: d.fecha_preferida || null, notas: d.notas, ...origenGuardado() });
    try { window.posthog && posthog.capture('solicitud_creada', { tipo, producto: h.item, canal: origenGuardado().utm_source }); } catch {}
    if (USUARIO.id && USUARIO.id !== 'Guest') await recargar();
    toast({ Visita: 'Solicitud de visita enviada. Te llamaremos para concretar el día.', Oferta: 'Solicitud de oferta enviada. Te la enviaremos en breve.', Compra: 'Compra registrada. Te enviaremos la proforma del 50 % para confirmarla.' }[tipo]);
  });
}

// ---------------------------------------------------------------- SOLICITUDES (empleados)
const FILTROS_SOL = [['abiertas', 'Abiertas'], ['Nueva', 'Nuevas'], ['En curso', 'En curso'], ['Convertida', 'Convertidas'], ['Descartada', 'Descartadas'], ['todas', 'Todas']];
const pasaSol = x => st.filtroSol === 'todas' || (st.filtroSol === 'abiertas' ? ['Nueva', 'En curso'].includes(x.estado) : x.estado === st.filtroSol);
const TIPO_SOL = { Visita: 'Visita técnica', Oferta: 'Oferta', Compra: 'Compra', Llamada: 'Te llamamos' };
function vSolicitudes() {
  const xs = D.solicitudes.filter(pasaSol), sel = xs.find(x => x.name === st.sol) || xs[0];
  return `<h1>Solicitudes</h1><p class="lead">Peticiones que llegan desde la home: visitas técnicas, ofertas y compras. Conviértelas en oportunidad, oferta o pedido en un clic.</p>${cajaAyuda('solicitudes')}
  <div class="bar">${FILTROS_SOL.map(([k, t]) => `<button data-fsol="${k}" class="${st.filtroSol === k ? 'on' : ''}">${t} (${D.solicitudes.filter(x => k === 'todas' || (k === 'abiertas' ? ['Nueva', 'En curso'].includes(x.estado) : x.estado === k)).length})</button>`).join('')}<button data-act="invitar">+ Invitar comprador</button></div>
  ${xs.length ? `<div class="split"><div class="list">${xs.map(x => `<button class="row ${x === sel ? 'sel' : ''}" data-sol="${esc(x.name)}"><span><b>${TIPO_SOL[x.tipo]}</b> · ${esc(x.nombre)}<br><small>${esc(x.producto_nombre || '')} · ${fmt(x.creation)}</small></span><span class="tag ${x.estado === 'Nueva' ? 'red' : x.estado === 'Convertida' ? 'ok' : x.estado === 'Descartada' ? 'mut' : ''}">${esc(x.estado)}</span></button>`).join('')}</div><div>${detalleSol(sel)}</div></div>` : '<p class="vacio">No hay solicitudes con ese filtro.</p>'}`;
}
function detalleSol(x) {
  if (!x) return '';
  const h = D.home.find(y => y.name === x.producto);
  const acc = x.estado === 'Descartada' || x.estado === 'Convertida' ? '' : x.tipo === 'Visita'
    ? `<button class="pri" data-solirvisita="${esc(x.name)}">Ver y agendar la visita</button>`
    : x.tipo === 'Llamada' ? `${x.telefono ? `<a class="btn pri" href="tel:${esc(x.telefono)}">📞 Llamar ${esc(x.telefono)}</a>` : ''}<button data-sollead="${esc(x.name)}">Crear lead</button><button data-soloferta="${esc(x.name)}">Preparar oferta</button>`
    : x.tipo === 'Oferta' ? `<button class="pri" data-soloferta="${esc(x.name)}">Preparar oferta</button>`
    : `<button class="pri" data-solcompra="${esc(x.name)}">Crear pedido y plan</button>`;
  return `<div class="box"><div class="bar" style="justify-content:space-between;margin:0"><h2 style="margin:0">${TIPO_SOL[x.tipo]} · ${esc(x.nombre)}</h2><span class="tag">${esc(x.estado)}</span></div>
   <p class="lead" style="margin:4px 0 12px">${enlaceErp('tv-solicitud/' + encodeURIComponent(x.name), x.name)} · ${fmt(x.creation, { day: 'numeric', month: 'long', year: 'numeric' })} · ${esc(x.owner)}</p>
   <table><tr><td>Producto</td><td>${esc(x.producto_nombre || '')}${x.cantidad > 1 ? ' × ' + x.cantidad : ''}${h ? ` · ${eur(precioHome(h))} + IVA` : ''}</td></tr>
   <tr><td>Teléfono</td><td>${x.telefono ? `<a href="tel:${esc(x.telefono)}">${esc(x.telefono)}</a> · <a href="https://wa.me/${esc(String(x.telefono).replace(/\D/g, '').replace(/^(?!34)(\d{9})$/, '34$1'))}" target="_blank" rel="noopener">WhatsApp</a>` : '—'}</td></tr>
   <tr><td>Email</td><td>${x.email ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : '—'}</td></tr>
   <tr><td>Obra</td><td>${esc([x.direccion, x.poblacion].filter(Boolean).join(', ') || '—')}</td></tr>
   ${x.franja ? `<tr><td>Llamar</td><td><b>${esc(x.franja)}</b></td></tr>` : ''}
   ${x.fecha_preferida ? `<tr><td>Fecha preferida</td><td>${fmt(x.fecha_preferida, { weekday: 'long', day: 'numeric', month: 'long' })}</td></tr>` : ''}
   ${x.notas ? `<tr><td>Notas</td><td>${esc(x.notas)}</td></tr>` : ''}
   <tr><td>Origen</td><td>${esc(norm_canal(x.utm_source))}${x.utm_medium ? ' / ' + esc(x.utm_medium) : ''}${x.utm_campaign ? ' · campaña ' + esc(x.utm_campaign) : ''}${x.gclid ? ' · clic Google Ads' : ''}${x.fbclid ? ' · clic Meta' : ''}</td></tr>
   ${x.oportunidad ? `<tr><td>Oportunidad</td><td>${enlaceErp('opportunity/' + encodeURIComponent(x.oportunidad), x.oportunidad)}</td></tr>` : ''}
   ${x.oferta ? `<tr><td>Oferta</td><td><button class="lnk" data-ofe="${esc(x.oferta)}">${esc(x.oferta)}</button></td></tr>` : ''}
   ${x.pedido ? `<tr><td>Pedido</td><td>${enlaceErp('sales-order/' + encodeURIComponent(x.pedido), x.pedido)}</td></tr>` : ''}</table>
   <div class="bar" style="margin-top:14px">${acc}${x.estado === 'Nueva' ? `<button data-solestado="En curso" data-s="${esc(x.name)}">Marcar en curso</button>` : ''}${!['Descartada', 'Convertida'].includes(x.estado) ? `<button data-solestado="Descartada" data-s="${esc(x.name)}">Descartar</button>` : ''}</div></div>`;
}
const lineaDeSol = x => { const h = D.home.find(y => y.name === x.producto); const p = h && D.productos.find(y => y.item_code === h.item); return p ? [{ item_code: p.item_code, qty: x.cantidad || 1, dto: p.descuento_catalogo || 0 }] : []; };
async function solLead(name) {
  const x = D.solicitudes.find(y => y.name === name);
  const utm = await asegurarUTM(x);
  const l = await crear({ doctype: 'Lead', ...utm, lead_name: x.nombre, mobile_no: x.telefono || null, email_id: x.email || null, city: x.poblacion || null, company: CFG.empresa, status: 'Lead' });
  await fijar('TV Solicitud', name, { estado: 'En curso' });
  await recargar(); toast(`Lead ${l.name} creado con su canal de origen`);
}
async function solVisita(name) {
  const x = D.solicitudes.find(y => y.name === name);
  const cli = await asegurarCliente(x.nombre);
  const h = D.home.find(y => y.name === x.producto);
  const utm = await asegurarUTM(x);
  const o = await crear({ doctype: 'Opportunity', ...utm, opportunity_from: 'Customer', party_name: cli, company: CFG.empresa, sales_stage: 'Visita técnica', opportunity_amount: h ? precioHome(h) * (x.cantidad || 1) : 0, currency: 'EUR', status: 'Open',
    contact_email: x.email || null, contact_mobile: x.telefono || null, expected_closing: x.fecha_preferida || null });
  await fijar('TV Solicitud', name, { oportunidad: o.name, cliente: cli, estado: 'En curso' });
  await recargar(); toast(`Oportunidad ${o.name} creada en etapa «Visita técnica»`);
}
function formInvitar() {
  abrirCajon('Invitar comprador', `
   <p class="lead" style="margin:0">Crea un usuario con perfil <b>Comprador TV</b>: solo verá la home (${location.origin}/productos) y sus propias solicitudes. Recibirá un email para elegir su contraseña.</p>
   <div class="dos"><label>Nombre<input name="first_name" required></label><label>Apellidos<input name="last_name"></label></div>
   <label>Email<input name="email" type="email" required></label>`,
  `<button type="button" data-cerrar>Cancelar</button><button class="pri" type="submit">Crear e invitar</button>`,
  async f => {
    const d = Object.fromEntries(new FormData(f));
    await crear({ doctype: 'User', email: d.email.trim().toLowerCase(), first_name: d.first_name, last_name: d.last_name, user_type: 'Website User', send_welcome_email: 1, enabled: 1, roles: [{ role: 'Comprador TV' }] });
    D.usuarios = null; pintar(); toast('Comprador creado. Si el email de bienvenida no llega, pon la contraseña desde «Contraseña y detalle».');
  });
}

// ---------------------------------------------------------------- cajón (formularios)
function abrirCajon(titulo, cuerpo, pie, alGuardar, alAbrir) {
  cerrarCajon();
  const velo = document.createElement('div'); velo.className = 'velo'; velo.dataset.cerrar = '1';
  const c = document.createElement('div'); c.className = 'cajon'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', titulo);
  c.innerHTML = `<header><h2>${esc(titulo)}</h2><button type="button" data-cerrar aria-label="Cerrar">×</button></header><form novalidate>${cuerpo}</form><footer>${pie}</footer>`;
  const f = $('form', c);
  $('footer', c).querySelectorAll('button[type=submit]').forEach(b => b.setAttribute('form', ''));
  c.addEventListener('click', async e => {
    const b = e.target.closest('button[type=submit]'); if (!b) return;
    e.preventDefault();
    if (!f.reportValidity()) return;
    const botones = c.querySelectorAll('footer button'); botones.forEach(x => x.disabled = true); const txt = b.textContent; b.textContent = 'Guardando…';
    try { await alGuardar(f, b.value); cerrarCajon(); } catch (err) { toast(err.message || String(err), true); } finally { botones.forEach(x => x.disabled = false); b.textContent = txt; }
  });
  f.addEventListener('submit', e => { e.preventDefault(); c.querySelector('footer button.pri')?.click(); });
  $('#tv').append(velo, c);
  if (alAbrir) alAbrir(c);
  setTimeout(() => f.querySelector('input:not([type=file]),select,textarea')?.focus(), 30);
}
function cerrarCajon() { document.querySelectorAll('#tv .cajon, #tv .velo').forEach(e => e.remove()); }

// ---------------------------------------------------------------- pintar
function pintar() {
  if (USUARIO.empleado && !puedeVer(st.vista)) st.vista = vistaInicial();
  const gr = grupoDe(st.vista);
  document.querySelectorAll('#tv nav a[data-g]').forEach(a => a.classList.toggle('on', a.dataset.g === gr[0]));
  const m = $('#tv-main');
  if (!D.cargado) { m.innerHTML = vCargando(); return; }
  const f = { hoy: vHoy, pedidos: vPedidos, balance: vBalance, costes: vCostes, margenes: vMargenes, circuito: vCircuito, pruebas: vPruebas, mismontajes: vMisMontajes, montajes: vMontajes, catalogos: vCatalogos, comprobaciones: vComprobaciones, versiones: vVersiones, equipo: vEquipo, caja: vCaja, proyectos: vProyectos, rentabilidad: vRentabilidad, pyg: vPyG, compras: vCompras, facturasprov: vFacturasProv, pagos: vPagosProv, banco: vBanco, configurador: vConfigurador, opciones: vOpciones, clientes: vClientes, expediente: vExpediente, dossier: vDossier, mensajes: vMensajes, impagados: vImpagados, impuestos: vImpuestos, calendario: vCalendario, reparaciones: vReparaciones, posventa: vPosventa, stock: vStock, facturacion: vFacturacion, captacion: vCaptacion, visitas: vVisitas, plantilla: vPlantilla, control: vControl, usuarios: vUsuarios, ayuda: vAyuda, home: vHome, solicitudes: vSolicitudes, panel: vPanel, empresa: vEmpresa, catalogo: vCatalogo, leads: vLeads, ofertas: vOfertas, gantt: vGantt, entregas: vEntregas, montaje: vMontaje }[st.vista];
  if (!USUARIO.empleado) { m.innerHTML = vHome(); return; }
  const tabsV = gr[3].filter(puedeVer);
  const tabs = tabsV.length > 1 ? `<div class="tabs" role="tablist">${tabsV.map(v => { const n = v === 'solicitudes' ? (D.solicitudes || []).filter(x => x.estado === 'Nueva').length : 0; return `<button role="tab" data-v="${v}" class="${v === st.vista || (v === 'clientes' && st.vista === 'expediente') ? 'on' : ''}">${esc(VISTAS.find(x => x[0] === v)[1])}${n ? ` <span class="bdg">${n}</span>` : ''}${GUIAS[v] ? `<span class="guia-i" data-guia="${v}" role="button" tabindex="0" aria-label="Cómo se usa ${esc(GUIAS[v].t)}" title="Cómo se usa">i</span>` : ''}</button>`; }).join('')}</div>` : '';
  const sola = tabsV.length > 1 ? '' : GUIAS[st.vista] ? `<div class="guia-sola">${botonGuia(st.vista)}<span>Cómo se usa</span></div>` : '';
  m.innerHTML = barraSuperior() + tabs + sola + f();
  const nb = $('#tv nav a[data-g=clientes]'); const nuevas = (D.solicitudes || []).filter(x => x.estado === 'Nueva').length + (D.visitas || []).filter(v => v.estado === 'Pendiente de agendar').length;
  if (nb) nb.dataset.badge = nuevas || '';
}
// Espera inicial: esqueleto con la forma de la pantalla (cabecera, indicadores y tabla) y, si tarda, aviso con reintento.
function vCargando() {
  if (!st.cargaIni) { st.cargaIni = Date.now(); setTimeout(() => { if (!D.cargado) pintar(); }, 6000); }
  const lento = Date.now() - st.cargaIni > 5500, V = VISTAS.find(v => v[0] === st.vista);
  return `<div class="sk" aria-busy="true" aria-live="polite"><h1>${esc(V ? V[1] : 'Operativa')}</h1>
   <p class="lead">${lento ? 'Está tardando más de lo normal: ERPNext tiene muchos datos que leer o la conexión va lenta.' : 'Leyendo de ERPNext pedidos, compras, cobros, obras y partes…'}</p>
   ${lento ? `<div class="bar"><a class="btn pri" href="${esc(location.pathname + location.search + location.hash)}" onclick="location.reload();return false">Reintentar</a></div>` : ''}
   <div class="sk-kpis">${'<div class="sk-b"></div>'.repeat(4)}</div>${'<div class="sk-l"></div>'.repeat(6)}</div>`;
}
async function recargar() { if (USUARIO.empleado) await cargar(); else await cargarComprador(); pintar(); }
// Refresco: al volver a la pestaña (si pasó más de 1 minuto) y cada 5 minutos con la pestaña visible; nunca con un formulario abierto.
let refrescando = false;
async function refrescar(motivo) {
  if (refrescando || !USUARIO.empleado || !D.cargado || document.querySelector('.cajon') || document.hidden) return;
  if (motivo === 'volver' && D.actualizado && Date.now() - D.actualizado.getTime() < 60000) return;
  refrescando = true; const y = window.scrollY;
  try { await cargar(); pintar(); window.scrollTo(0, y); } catch (e) { console.warn('Refresco', e); } finally { refrescando = false; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) refrescar('volver'); });
setInterval(() => vigilarCambios().catch(() => 0), 60000);
setInterval(() => { const e = document.getElementById('tv-fresco'); if (e && D.actualizado) e.textContent = 'Actualizado ' + haceTxt(D.actualizado); }, 10000);

// ---------------------------------------------------------------- eventos
async function accion(fn) { try { await fn(); } catch (e) { toast(e.message || String(e), true); } }
// Un botón de acción no admite un segundo clic mientras la primera acción sigue en marcha.
const enCurso = new Set();
async function unaVez(clave, boton, fn) { if (enCurso.has(clave)) return; enCurso.add(clave); if (boton) boton.disabled = true; try { await accion(fn); } finally { enCurso.delete(clave); if (boton && boton.isConnected) boton.disabled = false; } }
function eventos() {
  const root = $('#tv');
  root.addEventListener('click', e => {
    const t = e.target.closest('[data-cuadre],[data-cierre],[data-cmplimpiar],[data-cfgok],[data-reserva],[data-irped],[data-comsel],[data-cajsel],[data-pedsel],[data-pedf],[data-hoyf],[data-irv],[data-enlaceparte],[data-enlacenuevo],[data-parteext],[data-mmparte],[data-mmrapido],[data-ocper],[data-mgr],[data-mest],[data-costesexp],[data-usarest],[data-mvista],[data-msem],[data-mmini],[data-mmfin],[data-facmodo],[data-ffped],[data-editpct],[data-programar],[data-mverprov],[data-addmontador],[data-addmant],[data-pedirprov],[data-usarversion],[data-reparto],[data-altodas],[data-vfil],[data-rper],[data-rcanal],[data-aging],[data-pygver],[data-fprj],[data-editarpo],[data-confirmarfac],[data-borrarfac],[data-guia],[data-tipou],[data-tomadatos],[data-dossier],[data-calsem],[data-reclamar],[data-ctlm],[data-horas],[data-repedit],[data-tk],[data-tkf],[data-tkrep],[data-repcita],[data-repparte],[data-repfac],[data-repf],[data-recibirpo],[data-stpedir],[data-stajustar],[data-msgprueba],[data-msgdef],[data-fichar],[data-tipoedit],[data-tipoborrar],[data-vervideo],[data-videoedit],[data-irayuda],[data-confirmarvarias],[data-nota],[data-cfgpreset],[data-ffacv],[data-cerrarprj],[data-leadst],[data-entregar],[data-parte],[data-rentp],[data-recibir],[data-cobro],[data-validarcobro],[data-facturar],[data-confirmarpo],[data-facprov],[data-validarfacprov],[data-pagoprov],[data-validarpago],[data-fcompras],[data-cfgfam],[data-cfgitem],[data-cfgop],[data-configurar],[data-reconf],[data-exp],[data-ffac],[data-vercerrados],[data-fof],[data-revisar-of],[data-fvis],[data-visita],[data-visagendar],[data-visrealizada],[data-viscancelar],[data-visoferta],[data-solirvisita],[data-quitarpl],[data-adddoc],[data-quitardoc],[data-firmar],[data-firmaremota],[data-pdffirmado],[data-verresumen],[data-nuevafase],[data-borrarfase],[data-plantilla],[data-uact],[data-llamar],[data-sollead],[data-hprod],[data-pedir],[data-fcat],[data-fsol],[data-sol],[data-solvisita],[data-soloferta],[data-solcompra],[data-solestado],[data-v],[data-act],[data-per],[data-fam],[data-prod],[data-ofertar],[data-ofe],[data-ofcli],[data-enviar],[data-editar-of],[data-aceptar],[data-irgantt],[data-tipo],[data-tarea],[data-mes],[data-hecha],[data-tec],[data-copiar],[data-cerrar]');
    if (!t || t.closest('#tv-bot')) return;
    const ds = t.dataset;
    if (ds.cerrar !== undefined && (t.matches('.velo') || t.tagName === 'BUTTON')) { cerrarCajon(); return; }
    if (ds.irayuda !== undefined) { cerrarCajon(); ir('ayuda'); return; }
    if (ds.pedir) { e.stopPropagation(); cerrarCajon(); formSolicitud(ds.pedir, ds.h); return; }
    if (ds.llamar !== undefined) { e.stopPropagation(); cerrarCajon(); formLlamada(ds.llamar); return; }
    if (ds.act === 'llamada') { formLlamada(null); return; }
    if (ds.borrarfase) { accion(() => borrarFase(ds.borrarfase, t)); return; }
    if (t.hasAttribute('data-parte') && ds.parte) { formParte(ds.parte); return; }
    if (t.closest('.cajon')) return;
    if (ds.exp && !ds.v) { e.preventDefault(); ir('expediente', { exp: ds.exp }); return; }
    if (ds.v) { e.preventDefault(); ir(ds.v, ds.solir ? { sol: ds.solir, filtroSol: 'todas' } : ds.visita ? { visita: ds.visita, filtroVis: 'todas' } : ds.rentp ? { rentP: ds.rentp } : ds.pedsel ? { pedSel: ds.pedsel } : undefined); return; }
    else if (ds.act === 'menu') document.body.classList.toggle('tv-menu-open');
    else if (ds.act === 'recargar') accion(async () => { await recargar(); toast('Datos actualizados'); });
    else if (ds.act === 'nuevo-producto') formProducto(null);
    else if (ds.act === 'nueva-oferta') { st.cfg = {}; ir('configurador'); }
    else if (ds.act === 'oferta-libre') formOferta();
    else if (ds.act === 'nuevo-lead') formLead();
    else if (ds.act === 'invitar') formInvitar();
    else if (ds.act === 'nuevo-empleado') formEmpleado();
    else if (ds.act === 'compra-sin-obra') formCompraSinObra();
    else if (ds.act === 'nuevo-articulo') formArticulo();
    else if (ds.act === 'msg-guardar') accion(() => guardarPlantillas());
    else if (ds.act === 'diario-gestoria') accion(() => diarioGestoria((st.balF || hoy).slice(0, 4)));
    else if (ds.act === 'recargar-usuarios') { D.usuarios = null; D.errUsuarios = null; pintar(); }
    else if (ds.uact) accion(async () => { await fijar('User', ds.u, { enabled: ds.uact === 'on' ? 1 : 0 }); D.usuarios = null; pintar(); toast(ds.uact === 'on' ? 'Usuario activado' : 'Usuario desactivado'); });
    else if (ds.act === 'gasto') formGasto();
    else if (ds.act === 'nueva-visita') formVisita({});
    else if (ds.act === 'bot') { BOT.abierto = !BOT.abierto; botPintar(); }
    else if (ds.parte !== undefined && t.hasAttribute('data-parte')) formParte(ds.parte);
    else if (ds.reparto) accion(() => crearReparto(ds.reparto));
    else if (ds.act === 'nuevo-tecnico') formTecnico();
    else if (ds.act === 'comprobar') { st.comprob = null; accion(async () => { await recargar(); }); }
    else if (ds.act === 'publicar-version') { if (t.dataset.seguro) { t.disabled = true; t.textContent = 'Publicando…'; accion(publicarVersion); } else { t.dataset.seguro = '1'; t.textContent = 'Confirmar: todo el equipo pasará a esta versión'; } }
    else if (ds.usarversion) accion(() => fijarVersion(ds.usarversion));
    else if (t.hasAttribute('data-altodas')) { st.alTodas = !st.alTodas; pintar(); }
    else if (ds.vfil) { st.vfil = ds.vfil; pintar(); }
    else if (ds.rper) { st.rper = ds.rper; pintar(); }
    else if (ds.rcanal) { st.rcanal = ds.rcanal === '*' || st.rcanal === ds.rcanal ? '' : ds.rcanal; pintar(); }
    else if (ds.aging) { st.aging = ds.aging; pintar(); }
    else if (ds.pygver) { st.pygProy = ds.pygver; pintar(); }
    else if (t.hasAttribute('data-fprj')) { st.fprj = ds.fprj; pintar(); }
    else if (ds.editarpo) formEditarPO(ds.editarpo);
    else if (ds.tipou) formTipoUsuario(ds.tipou);
    else if (ds.ctlm) { st.ctlM = ds.ctlm; pintar(); }
    else if (ds.horas !== undefined && e.target.closest('[data-horas]')) formHoras(ds.horas);
    else if (ds.calsem) { st.calL = ds.calsem === 'hoy' ? lunesDe(hoy) : masDias(st.calL || lunesDe(hoy), +ds.calsem); pintar(); }
    else if (ds.reclamar) formReclamar(ds.reclamar);
    else if (ds.repedit) formReparacion(ds.repedit);
    else if (ds.repcita) formCitaRep(ds.repcita);
    else if (ds.repparte) accion(() => formParteRep(ds.repparte));
    else if (ds.repfac) accion(() => facturaReparacion(ds.repfac));
    else if (ds.repf) { st.repF = ds.repf; pintar(); }
    else if (ds.tk) formTicket(ds.tk);
    else if (ds.tkf) { st.tkF = ds.tkf; pintar(); }
    else if (ds.tkrep) ticketAReparacion(ds.tkrep);
    else if (ds.recibirpo) accion(() => recibirCompra(ds.recibirpo));
    else if (ds.stpedir) formCompraSinObra({ item: ds.stpedir, destino: 'Almacén' });
    else if (ds.stajustar) formRecuento(ds.stajustar);
    else if (ds.msgprueba) accion(() => enviarPruebaMsg(ds.msgprueba));
    else if (ds.msgdef) accion(() => guardarPlantillas(ds.msgdef));
    else if (ds.tomadatos) accion(() => formTomaDatos(ds.tomadatos));
    else if (ds.dossier) abrirDossier(ds.dossier);
    else if (ds.fichar) { const [tp, k] = ds.fichar.split('|'); accion(() => fichar(tp, JSON.parse(decodeURIComponent(k)))); }
    else if (ds.tipoedit) formTipo(ds.tipoedit);
    else if (ds.tipoborrar) accion(async () => { const aj = await leer('TV Ajustes', 'TV Ajustes'), g = jsonDe(aj.tipos_usuario); delete g[ds.tipoborrar]; await call('frappe.client.set_value', { doctype: 'TV Ajustes', name: 'TV Ajustes', fieldname: 'tipos_usuario', value: JSON.stringify(g) }); aplicarTipos({ ...aj, tipos_usuario: JSON.stringify(g) }); cerrarCajon(); pintar(); toast('Tipo borrado'); });
    else if (ds.guia) { e.preventDefault(); e.stopPropagation(); abrirGuia(ds.guia); }
    else if (ds.vervideo) verVideo(ds.vervideo);
    else if (ds.videoedit) formVideo(ds.videoedit);
    else if (ds.confirmarfac) { if (facturasHuerfanas().some(f => f.name === ds.confirmarfac)) toast(`${ds.confirmarfac} no se puede confirmar: su cobro se anuló. Bórrala desde Hoy`, true); else formConfirmarFactura(ds.confirmarfac); }
    else if (ds.borrarfac) { if (st.borrarFac !== ds.borrarfac) { st.borrarFac = ds.borrarfac; pintar(); } else accion(async () => { const f = facturasHuerfanas().find(x => x.name === ds.borrarfac); if (!f) throw new Error('Esta factura ya no está huérfana'); await call('frappe.client.delete', { doctype: 'Sales Invoice', name: f.name }); st.borrarFac = null; await recargar(); toast(`Borrador ${f.name} borrado`); }); }
    else if (ds.programar) formProgramar(ds.programar);
    else if (ds.mverprov) { st.mverprov = !st.mverprov; pintar(); }
    else if (ds.addmontador !== undefined) formMontador();
    else if (ds.facmodo) { st.facModo = ds.facmodo; pintar(); }
    else if (ds.mvista) { st.mvista = ds.mvista; pintar(); }
    else if (ds.msem !== undefined) { st.msem = ds.msem === '0' ? 0 : (st.msem || 0) + +ds.msem; pintar(); }
    else if (ds.mmini) unaVez('mmini|' + ds.mmini, t, () => confirmarMontaje(ds.mmini, false));
    else if (ds.mmfin) formAcabarMontaje(ds.mmfin);
    else if (ds.mmrapido) accion(() => parteRapido(ds.mmrapido));
    else if (ds.mmparte) formParteMontador(ds.mmparte);
    else if (ds.reserva) { const [n, v] = ds.reserva.split('|'); unaVez('reserva|' + n, t, () => cambiarReserva(n, v === '1')); }
    else if (ds.irped) { st.bqAbierto = false; ir('pedidos', { pedSel: ds.irped, pedf: '' }); }
    else if (ds.cuadre) unaVez('cuadre', t, async () => { st.cuadre = { ...(st.cuadre || {}), cargando: true }; pintar(); const c = await cuadreIndependiente(); st.cuadre = c; if (ds.cuadre === 'email') { const para = await enviarCuadre(c); toast('Cuadre enviado a ' + para.join(', ')); } pintar(); });
    else if (ds.cierre) { const [op, mes] = ds.cierre.split('|'); unaVez('cierre', t, async () => { if (op === 'cerrar' && st.cierreConfirmar !== mes) { st.cierreConfirmar = mes; toast(`Pulsa otra vez «Cerrar» para confirmar: el ERP no admitirá registros con fecha hasta el ${fmt(finDeMes(mes))} (salvo dirección).`, true); return; } st.cierreConfirmar = null; toast('Revisando ' + nombreMes(mes) + '…'); const x = op === 'cerrar' ? await cerrarMes(mes) : { r: await revisarCierreMes(mes), revision: true }; st.cierreRes = { ...x, mes }; if (x.cerrado) st.cierreInfo = null; pintar(); }); }
    else if (t.hasAttribute('data-cmplimpiar')) { st.cmpObra = st.cmpMes = st.comq = ''; pintar(); }
    else if (ds.cfgok) unaVez('cfgok', t, async () => { await call('frappe.client.set_value', { doctype: 'TV Ajustes', name: 'TV Ajustes', fieldname: ds.cfgok, value: 1 }); st.pendCfg = null; pidePendientesCfg(); toast('Marcado como hecho'); });
    else if (t.hasAttribute('data-comsel')) { st.comSel = ds.comsel || null; pintar(); }
    else if (t.hasAttribute('data-cajsel')) { st.cajSel = ds.cajsel || null; pintar(); }
    else if (t.hasAttribute('data-pedsel')) { st.pedSel = ds.pedsel || null; pintar(); }
    else if (t.hasAttribute('data-pedf')) { st.pedf = ds.pedf; pintar(); }
    else if (t.hasAttribute('data-hoyf')) { st.hoyf = ds.hoyf; pintar(); }
    else if (ds.enlaceparte) formEnlaceParte(ds.enlaceparte);
    else if (ds.enlacenuevo) accion(async () => { await publicarEnlaceParte(ds.enlacenuevo, true); cerrarCajon(); await recargar(); formEnlaceParte(ds.enlacenuevo); toast('Enlace nuevo: el anterior ya no funciona'); });
    else if (t.hasAttribute('data-parteext')) formParteExterno(ds.parteext || null);
    else if (ds.ocper) { st.ocper = ds.ocper; pintar(); }
    else if (ds.mgr) { st.mgr = ds.mgr; pintar(); }
    else if (ds.mest) { st.mest = ds.mest; pintar(); }
    else if (ds.costesexp) { st.costesExp = st.costesExp === ds.costesexp ? null : ds.costesexp; pintar(); }
    else if (ds.usarest) { const [it, a, b] = ds.usarest.split('|'); accion(async () => { await fijar('Item', it, { dias_montaje_f1: +a, dias_montaje_f2: +b }); await recargar(); toast(`Estándar de ${it}: ${a}${+b ? ' + ' + b : ''} días`); }); }
    else if (ds.ffped) { st.ffped = ds.ffped; pintar(); }
    else if (ds.editpct) formPctPedido(ds.editpct);
    else if (ds.act === 'guardar-plantilla') accion(async () => { const v = [...document.querySelectorAll('[data-plantpct]')].map(i => +i.value); if (Math.abs(v.reduce((a, b) => a + b, 0) - 100) > 0.001) throw new Error('Los % tienen que sumar 100');
      const doc = await leer('Payment Terms Template', CFG.plantillaPagos); doc.terms.forEach((r, k) => { r.invoice_portion = v[k]; if (r.description) r.description = r.description.replace(/\d+(?:[.,]\d+)?\s?%/, String(v[k]).replace('.', ',') + '%'); if (r.payment_term) {} });
      await call('frappe.client.save', { doc }); await recargar(); toast('% por defecto guardados: se aplican a los pedidos nuevos'); });
    else if (ds.addmant !== undefined) formMantenedora();
    else if (ds.pedirprov) accion(async () => { const pr = D.proyectos.find(p => p.name === ds.pedirprov); await fijar('Project', pr.name, { reserva: 0 }); const r = await confirmarCompras(pr.compras.filter(po => po.docstatus === 0).map(po => po.name)); await recargar(); toast(`${r.ok} pedido(s) enviados al proveedor`); });
    else if (ds.nota) formNota(ds.nota);
    else if (ds.confirmarvarias) { const hu = new Set(facturasHuerfanas().map(f => f.name)), ns = ds.confirmarvarias.split(',').filter(n => !hu.has(n)); if (ns.length < ds.confirmarvarias.split(',').length) toast('Las facturas cuyo cobro se anuló no se confirman: bórralas desde Hoy', true); if (ns.length) formConfirmarVarias(ns); }
    else if (ds.act === 'confirmar-sel') formConfirmarVarias(st.selFac || []);
    else if (ds.act === 'selfac-todas') { st.selFac = (D.facturas || []).filter(f => f.docstatus === 0).map(f => f.name); pintar(); }
    else if (t.hasAttribute('data-ffacv')) { st.ffacv = ds.ffacv; pintar(); }
    else if (ds.cerrarprj) unaVez('prj|' + ds.cerrarprj, t, async () => { const [n, est] = ds.cerrarprj.split('|');
      if (est === 'Completed') { const pr = D.proyectos.find(p => p.name === n), sinRec = (pr?.compras || []).filter(po => (po.facturas || []).some(f => f.docstatus === 1) && !(po.recepciones || []).length), enAlm = pr && !pr.entrega && (pr.compras || []).some(po => (po.recepciones || []).length && esEquipo(po));
        if (sinRec.length || enAlm) throw new Error(`No se puede terminar ${n}: ${[sinRec.length ? `compras facturadas sin su recepción (${sinRec.map(po => po.name).join(', ')})` : '', enAlm ? 'equipo recibido y aún no entregado en obra' : ''].filter(Boolean).join(' y ')}. Regístralo primero para que el coste real de la obra sea completo.`); } await fijar('Project', n, { status: est }); await recargar(); toast(`Proyecto ${n}: ${ESTADO_PRJ[est]}`); });
    else if (ds.entregar) unaVez('entregar|' + ds.entregar, t, () => entregarEnObra(ds.entregar));
    else if (t.hasAttribute('data-rentp')) { st.rentP = ds.rentp || null; pintar(); }
    else if (ds.recibir) formRecibir(ds.recibir);
    else if (ds.cobro) formCobro(ds.cobro);
    else if (ds.validarcobro) formValidarCobro(ds.validarcobro);
    else if (ds.facturar) unaVez('facturar|' + ds.facturar, t, async () => { const [son, pl] = ds.facturar.split('|'), so = D.pedidos.find(x => x.name === son), p = plazosCobro(so).find(x => x.name === pl); const fa = await facturarHito(so, p); await recargar(); toast(`Factura ${fa.name} del hito en borrador`); });
    else if (ds.confirmarpo) accion(async () => { await validar(await leer('Purchase Order', ds.confirmarpo)); await recargar(); toast('Pedido de compra confirmado'); });
    else if (ds.facprov) formFacturaProv(ds.facprov);
    else if (ds.validarfacprov) accion(() => validarSimple('Purchase Invoice', ds.validarfacprov, 'La factura'));
    else if (ds.pagoprov) formPagoProv(ds.pagoprov);
    else if (ds.validarpago) accion(() => validarSimple('Payment Entry', ds.validarpago, 'El pago'));
    else if (ds.fcompras) { st.filtroCompras = ds.fcompras; pintar(); }
    else if (ds.act === 'casar') accion(async () => { const n = await casarAutomatico(); await recargar(); toast(`${n} movimiento(s) casados`); });
    else if (ds.cfgfam) { st.cfg = { ...(st.cfg || {}), familia: ds.cfgfam }; pintar(); }
    else if (ds.cfgitem) { const c = st.cfg || {}; st.cfg = iniciarCfg(ds.cfgitem, { visita: c.visita, cliente: c.cliente, oferta: c.oferta, dto: c.dto }); pintar(); }
    else if (ds.cfgpreset !== undefined) { const c = st.cfg, it = D.productos.find(p => p.item_code === c.item), k = +ds.cfgpreset;
      // Gama: en cada elección única, la opción más barata, la del medio o la más cara (máxima capacidad y acabados premium); en la gama alta, todo el equipamiento.
      gruposCfg(it).forEach(g => { if (g.nombre === 'Ubicación') return; const os = g.ops.filter(o => o.activo !== 0).slice().sort((a, b) => (a.precio || 0) - (b.precio || 0)); if (!os.length) return;
        if (g.eleccion === 'Una') c.sel[g.nombre] = [os[k === 0 ? 0 : k === 2 ? os.length - 1 : Math.floor((os.length - 1) / 2)].name];
        else if (g.eleccion === 'Varias' && !/obra|servicio/i.test(g.nombre)) c.sel[g.nombre] = k === 2 ? os.map(o => o.name) : k === 1 ? os.slice(0, Math.ceil(os.length / 2)).map(o => o.name) : []; });
      pintar(); toast(`Gama ${['básica', 'media', 'alta'][k]} aplicada: revisa ubicación, medidas y obra`); }
    else if (ds.cfgop) { const c = st.cfg, g = ds.g, cur = c.sel[g] || []; c.sel[g] = ds.el === 'Una' ? [ds.cfgop] : cur.includes(ds.cfgop) ? cur.filter(x => x !== ds.cfgop) : [...cur, ds.cfgop]; pintar(); }
    else if (ds.configurar) abrirConfigurador(ds.configurar);
    else if (ds.reconf) reconfigurar(ds.reconf);
    else if (ds.act === 'cfg-crear') accion(guardarCfg);
    else if (ds.act === 'nueva-opcion') formOpcion();
    else if (ds.ffac) { st.filtroFac = ds.ffac; pintar(); }
    else if (t.hasAttribute('data-vercerrados')) { st.verCerrados = !st.verCerrados; pintar(); }
    else if (ds.fof) { st.filtroOf = ds.fof; st.oferta = null; pintar(); }
    else if (ds.revisarOf) formRevisarOferta(ds.revisarOf);
    else if (ds.fvis) { st.filtroVis = ds.fvis; st.visita = null; pintar(); }
    else if (ds.visagendar) formAgendar(ds.visagendar);
    else if (ds.visrealizada) formRealizada(ds.visrealizada);
    else if (ds.viscancelar) formCancelarVisita(ds.viscancelar);
    else if (ds.visoferta) ofertaDesdeVisita(ds.visoferta);
    else if (ds.solirvisita) accion(async () => { if (!(D.visitas || []).some(v => v.solicitud === ds.solirvisita)) { await conciliarVisitas(); await recargar(); } const v = D.visitas.find(x => x.solicitud === ds.solirvisita); ir('visitas', { visita: v?.name, filtroVis: 'todas' }); if (v && v.estado === 'Pendiente de agendar') formAgendar(v.name); });
    else if (ds.visita) { st.visita = ds.visita; if (st.vista !== 'visitas') ir('visitas', { filtroVis: 'todas' }); else pintar(); }
    else if (ds.act === 'fase-plantilla') formFasePlantilla();
    else if (ds.act === 'enlace-campana') formEnlace();
    else if (ds.act === 'salir') accion(async () => { await req('/api/method/logout', { method: 'POST' }); location.href = '/login?redirect-to=' + encodeURIComponent(location.pathname + location.search + location.hash); });
    else if (ds.act === 'mis') document.getElementById('mis-solicitudes')?.scrollIntoView({ behavior: 'smooth' });
    else if (ds.hprod) fichaHome(ds.hprod);
    else if (ds.fcat) { st.filtroCat = ds.fcat; pintar(); }
    else if (ds.fsol) { st.filtroSol = ds.fsol; st.sol = null; pintar(); }
    else if (ds.sol) { st.sol = ds.sol; pintar(); }
    else if (ds.solvisita) accion(() => solVisita(ds.solvisita));
    else if (ds.sollead) accion(() => solLead(ds.sollead));
    else if (ds.soloferta) { const x = D.solicitudes.find(y => y.name === ds.soloferta); formOferta({ cliente: x.nombre, lineas: lineaDeSol(x), solicitud: x.name, direccion: x.direccion, poblacion: x.poblacion }); }
    else if (ds.solcompra) { const x = D.solicitudes.find(y => y.name === ds.solcompra); formOferta({ cliente: x.nombre, lineas: lineaDeSol(x), solicitud: x.name, aceptar: true }); toast('Revisa la oferta y pulsa «Guardar y validar»: después se crea el pedido.'); }
    else if (ds.solestado) accion(async () => { await fijar('TV Solicitud', ds.s, { estado: ds.solestado }); await recargar(); toast('Solicitud: ' + ds.solestado); });
    else if (ds.per) { st.periodo = ds.per; try { localStorage.setItem('tv-periodo', ds.per); } catch {} pintar(); }
    else if (ds.fam) { st.familia = ds.fam; pintar(); }
    else if (ds.ofertar && tieneCfg(ds.ofertar)) { e.stopPropagation(); st.cfg = iniciarCfg(ds.ofertar); ir('configurador'); }
    else if (ds.ofertar) { e.stopPropagation(); formOferta({ lineas: [{ item_code: ds.ofertar, qty: 1, dto: D.productos.find(p => p.item_code === ds.ofertar)?.descuento_catalogo || 0 }] }); }
    else if (ds.prod) formProducto(ds.prod);
    else if (ds.ofe) ir('ofertas', { oferta: ds.ofe });
    else if (ds.ofcli) { st.cfg = { cliente: ds.ofcli }; ir('configurador'); }
    else if (ds.enviar) accion(async () => { const d = await leer('Quotation', ds.enviar); await validar(d); await recargar(); toast('Oferta validada: ya puedes enviar el PDF'); });
    else if (ds.editarOf) formOferta({}, ds.editarOf);
    else if (ds.aceptar) aceptarOferta(ds.aceptar);
    else if (ds.adddoc) formDocumento(ds.adddoc);
    else if (ds.quitardoc) accion(() => quitarDocumento(ds.q, ds.quitardoc));
    else if (ds.firmar) formFirmaPresencial(ds.firmar);
    else if (ds.firmaremota) accion(() => enviarFirmaRemota(ds.firmaremota));
    else if (ds.pdffirmado) formPdfFirmado(ds.pdffirmado);
    else if (ds.verresumen) verResumen(ds.verresumen);
    else if (ds.nuevafase) formNuevaFase(ds.nuevafase);
    else if (ds.borrarfase) accion(() => borrarFase(ds.borrarfase, t));
    else if (ds.plantilla !== undefined) ir('plantilla');
    else if (ds.quitarpl) accion(() => quitarFasePlantilla(ds.quitarpl));
    else if (ds.irgantt) { ir('gantt', { tipo: 'Todo' }); setTimeout(() => document.getElementById('g-' + ds.irgantt)?.scrollIntoView({ block: 'center' }), 50); }
    else if (ds.tipo) { st.tipo = ds.tipo; pintar(); }
    else if (ds.tarea) { if (Date.now() - (st.arrastre || 0) < 400) return; formTarea(ds.tarea); }
    else if (ds.mes) { const [y, m] = st.mes.split('-').map(Number); st.mes = iso(new Date(y, m - 1 + +ds.mes, 1)).slice(0, 7); pintar(); }
    else if (ds.hecha) accion(async () => { const t = D.tareas.find(x => x.name === ds.hecha); await fijar('Task', ds.hecha, { status: 'Completed', progress: 100 }); await tras(t?.project); toast('Marcada como hecha en ERPNext'); });
    else if (ds.tec !== undefined) { st.tecnico = ds.tec; pintar(); }
    else if (ds.copiar) accion(async () => { await navigator.clipboard.writeText(resumenDia()); toast('Copiado'); });
  });
  arrastreGantt(root);
  document.addEventListener('mousedown', e => { if (!e.target.closest('.bq')) { const r = $('.bq-res'); if (r && !r.hidden) { r.hidden = true; st.bqAbierto = false; } } });
  document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K') && USUARIO.empleado) { const i = $('#tv-bq'); if (i) { e.preventDefault(); i.focus(); i.select(); } } });
  root.addEventListener('focusin', e => { if (e.target.matches('[data-busca]') && (st.bq || '').length >= 2) { st.bqAbierto = true; const r = $('.bq-res'); if (r) { r.innerHTML = resultadosBusqueda(st.bq); r.hidden = false; } } });
  root.addEventListener('keydown', e => { if (e.target.matches('[data-busca]')) { if (e.key === 'Escape') { const r = $('.bq-res'); if (r) r.hidden = true; e.target.blur(); return; } if (e.key === 'Enter') { e.preventDefault(); $('.bq-res .bq-i')?.click(); return; } } if (e.key === 'Escape') cerrarCajon(); if (e.key === 'Enter' && e.target.matches('.card')) e.target.click(); });
  root.addEventListener('change', e => {
    if (e.target.matches('[data-pedq]')) { st.pedq = e.target.value; pintar(); return; }
    if (e.target.matches('[data-stq]')) { st.stq = e.target.value; pintar(); const i = document.querySelector('[data-stq]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } return; }
    if (e.target.matches('[data-comq]')) { st.comq = e.target.value; pintar(); return; }
    if (e.target.matches('[data-cmpobra]')) { st.cmpObra = e.target.value; pintar(); return; }
    if (e.target.matches('[data-cmpmes]')) { st.cmpMes = e.target.value; pintar(); return; }
    if (e.target.matches('[data-fuera]')) { const n = e.target.dataset.fuera, v = e.target.checked ? 1 : 0; accion(async () => { await fijar('Purchase Order', n, { fuera_presupuesto: v }); await recargar(); toast(v ? 'Marcado como trabajo no previsto: cuenta como sobrecoste' : 'Vuelve al presupuesto de la obra'); }); return; }
    if (e.target.matches('[data-cierremes]')) { st.cierreMes = e.target.value; st.cierreRes = null; pintar(); return; }
    if (e.target.matches('[data-balf]')) { st.balF = e.target.value || hoy; pintar(); return; }
    if (e.target.matches('[data-balc]')) { st.balC = e.target.value; pintar(); return; }
    if (false) {}
    if (e.target.matches('[data-impano]')) { st.impAno = e.target.value; pintar(); return; }
    if (e.target.matches('[data-ctlp]')) { st.ctlP = e.target.value; pintar(); return; }
    if (e.target.matches('[data-proyctl]')) { st.proyCtl = e.target.value; pintar(); return; }
    if (e.target.matches('[data-buscaof]')) { st.buscaOf = e.target.value; st.oferta = null; pintar(); const i = document.querySelector('[data-buscaof]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } return; }
    if (e.target.matches('[data-extracto]')) { const fl = e.target.files[0]; if (fl) accion(async () => { const r = await importarExtracto(fl); toast(`${r.total} movimientos leídos · ${r.nuevos} nuevos · ${r.casados} casados`); }); return; }
    if (e.target.matches('[data-casar]')) { const m = e.target.dataset.casar, pe = e.target.value; if (pe) accion(async () => { await fijar('Payment Entry', pe, { movimiento_banco: m }); const all = [...D.pedidos.flatMap(s => s.cobros), ...(D.pagos || [])].find(x => x.name === pe); if (all?.docstatus === 1) await conciliar(m, 'Payment Entry', pe, all.paid_amount).catch(() => 0); await recargar(); toast('Casado'); }); return; }
    if (e.target.matches('[data-leadst]')) { const n = e.target.dataset.leadst, v = e.target.value; accion(async () => { await fijar('Lead', n, { status: v }); await recargar(); toast(`Lead ${n}: ${ESTADO_LEAD[v]}`); }); return; }
    if (e.target.matches('[data-costehora]')) { const n = e.target.dataset.costehora, v = +e.target.value; accion(async () => { await fijar('Employee', n, { coste_hora: v }); const x = D.empleados.find(y => y.name === n); if (x) x.coste_hora = v; toast('Coste por hora guardado'); }); return; }
    if (e.target.matches('[data-mcom]')) { st.mcom = e.target.value; pintar(); return; }
    if (e.target.matches('[data-mmios]')) { st.mmios = e.target.checked; pintar(); return; }
    if (e.target.matches('[data-mmont]')) { st.mmont = e.target.value; pintar(); return; }
    if (e.target.matches('[data-avisos]')) { const on = e.target.checked; accion(async () => { const a = await leer('TV Ajustes', 'TV Ajustes'); a.avisos_email = on ? 1 : 0; await call('frappe.client.save', { doc: a }); D.ajustes = a; await sincronizarAvisos(on); await recargar(); toast(on ? 'Avisos por email activados' : 'Avisos por email desactivados'); }); return; }
    if (e.target.matches('[data-mont]')) { const [n, k] = e.target.dataset.mont.split('|'); accion(async () => { const v = e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : e.target.value.trim(); await fijar('TV Montador', n, { [k]: v });
      if (k === 'email') { const nom = (D.montadores || []).find(x => x.name === n)?.nombre; for (const t of D.proyectos.flatMap(p => p.tareas).filter(t => t.type === 'Montaje' && t.tecnico === nom && t.status !== 'Completed' && (t.aviso_email || '') !== v)) await fijar('Task', t.name, { aviso_email: v || null }); }
      await recargar(); toast('Guardado'); }); return; }
    if (e.target.matches('[data-param]')) { const k = e.target.dataset.param, v = e.target.type === 'number' ? +e.target.value : e.target.value; accion(async () => { const a = await leer('TV Ajustes', 'TV Ajustes'); a[k] = v; await call('frappe.client.save', { doc: a }); D.ajustes = a; if (/^email_/.test(k) && a.avisos_email) await sincronizarAvisos(true); toast('Parámetro guardado'); }); return; }
    if (e.target.matches('[data-modelo]')) { const [n, k] = e.target.dataset.modelo.split('|'); accion(async () => { await fijar('Item', n, { [k]: e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : +e.target.value }); const pp = D.productos.find(x => x.item_code === n); if (pp) pp[k] = e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : +e.target.value; toast('Modelo actualizado'); }); return; }
    if (e.target.matches('[data-asignarobra]')) { const [dt, n] = e.target.dataset.asignarobra.split('|'); if (e.target.value) accion(() => asignarObra(dt, n, e.target.value)); return; }
    if (e.target.matches('[data-estfac]')) { const n = e.target.dataset.estfac; if (e.target.value === '1') { e.target.value = '0'; formConfirmarFactura(n); } return; }
    if (e.target.matches('[data-selfac]')) { const n = e.target.dataset.selfac, a = new Set(st.selFac || []); e.target.checked ? a.add(n) : a.delete(n); st.selFac = [...a]; const b = document.querySelector('[data-act="confirmar-sel"]'); if (b) { b.disabled = !a.size; b.textContent = `Confirmar seleccionadas (${a.size})`; } return; }
    if (e.target.matches('[data-subirversion]')) { const f = e.target.files[0]; if (f) accion(async () => subirPruebas(await f.text())); return; }
    if (e.target.matches('[data-mesreparto]')) { st.mesReparto = e.target.value; pintar(); return; }
    if (e.target.matches('[data-rq]')) { st.rq = e.target.value; pintar(); const i = document.querySelector('[data-rq]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } return; }
    if (e.target.matches('[data-pygproy]')) { st.pygProy = e.target.value; pintar(); return; }
    if (e.target.matches('[data-ajnum]')) { const k = e.target.dataset.ajnum, v = +e.target.value || 0; accion(async () => { await call('frappe.client.set_value', { doctype: 'TV Ajustes', name: 'TV Ajustes', fieldname: k, value: v }); D.ajustes = { ...(D.ajustes || {}), [k]: v }; toast('Guardado'); }); return; }
    if (e.target.matches('[data-stmin]')) { const v = +e.target.value || 0; accion(() => fijarMinimo(e.target.dataset.stmin, v)); return; }
    if (e.target.matches('[data-avcfg]')) { accion(() => guardarAvisos({ [e.target.dataset.avcfg]: e.target.checked })); return; }
    if (e.target.matches('[data-avhora]')) { const hs = [...document.querySelectorAll('[data-avhora]')].filter(x => x.checked).map(x => +x.dataset.avhora); accion(() => guardarAvisos({ horas: hs })); return; }
    if (e.target.matches('[data-opcimg]')) { const o = (D.opciones || []).find(x => x.name === e.target.dataset.opcimg), fl = e.target.files[0]; if (o && fl) accion(async () => { const url = await subirArchivo(fl, 'TV Opcion', o.name, 'imagen', false); await fijar('TV Opcion', o.name, { imagen: url }); o.imagen = url; pintar(); toast('Imagen guardada: sale en el configurador y en el dossier'); }); return; }
    if (e.target.matches('[data-famopc]')) { st.famOpc = e.target.value; pintar(); return; }
    if (e.target.matches('[data-opc]')) { const o = (D.opciones || []).find(x => x.name === e.target.dataset.opc), k = e.target.dataset.campo, val = e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : +e.target.value;
      accion(async () => { await fijar('TV Opcion', o.name, { [k]: val }); o[k] = val; toast('Guardado en ERPNext'); }); return; }
    if (e.target.matches('[data-cfgval]')) { pintar(); return; }
    if (e.target.matches('[data-buscacli]')) { st.buscaCli = e.target.value; pintar(); return; }
    if (e.target.matches('[data-origencli]')) { st.origenCli = e.target.value; pintar(); return; }
    if (e.target.matches('[data-origenvis]')) { st.origenVis = e.target.value; st.visita = null; pintar(); return; }
    if (e.target.matches('.pl[data-pl]')) { const k = e.target.dataset.pl, v = ['start', 'duration', 'expected_time'].includes(k) ? (+e.target.value || 0) : e.target.value.trim();
      accion(async () => { await fijar('Task', e.target.dataset.t, { [k]: v }); if (k === 'subject') { const tpl = await leer('Project Template', CFG.plantillaProyecto); const r = tpl.tasks.find(x => x.task === e.target.dataset.t); if (r) { r.subject = v; await call('frappe.client.save', { doc: tpl }); } } D.plantilla = null; pintar(); toast('Plantilla actualizada'); }); return; }
    if (!e.target.matches('input.ctl')) return;
    const t = D.tareas.find(x => x.name === e.target.dataset.t), k = e.target.dataset.ctl, v = +e.target.value || 0;
    if (!t || +t[k] === v) return;
    accion(async () => { await fijar('Task', t.name, { [k]: v }); t[k] = v; const pr = D.proyectos.find(p => p.name === t.project)?.tareas.find(x => x.name === t.name); if (pr) pr[k] = v; pintar(); toast('Guardado en ERPNext'); });
  });
  root.addEventListener('input', e => {
    if (e.target.matches('[data-busca]')) { st.bq = e.target.value; st.bqAbierto = true; const r = $('.bq-res'); if (r) { r.innerHTML = resultadosBusqueda(st.bq); r.hidden = !st.bq || st.bq.length < 2; } return; }
    const cfgIn = e.target.closest('[data-cfgval],[data-cfgimp],[data-cfgdto],[data-cfgcli]');
    if (cfgIn && st.cfg) { const ds = cfgIn.dataset, v = cfgIn.value;
      if (ds.cfgval) { st.cfg.val[ds.cfgval] = +v; const lb = document.querySelector(`[data-cfgvalv="${window.CSS.escape(ds.cfgval)}"]`); if (lb) lb.textContent = fmtN(+v) + ' ' + (UNIDAD_PARAM[ds.cfgval] || ''); }
      else if (ds.cfgimp) st.cfg.imp[ds.cfgimp] = +v; else if (ds.cfgdto !== undefined) st.cfg.dto = +v; else st.cfg.cliente = v;
      if (!ds.cfgcli && !('cfgdto' in ds)) { const r = $('#cfg-res'); if (r) r.innerHTML = resumenCfg(); }
      else if ('cfgdto' in ds) { const r = $('#cfg-res'); if (r) { r.innerHTML = resumenCfg(); const i = r.querySelector('[data-cfgdto]'); i.focus(); try { i.setSelectionRange(i.value.length, i.value.length); } catch {} } }
      return; } if (e.target.matches('[data-buscar]')) { st.buscar = e.target.value; const pos = e.target.selectionStart; pintar(); const i = $('[data-buscar]'); i.focus(); i.setSelectionRange(pos, pos); } });
  window.addEventListener('hashchange', () => ir(location.hash.slice(1)));
}

// ---------------------------------------------------------------- ASISTENTE (texto y voz)
const BOT = { abierto: false, voz: false, rec: null, escuchando: false, hist: [] };
const SUGERENCIAS = ['¿Qué hay hoy?', 'Ventas este año', 'Pendiente de cobro', 'Entregas esta semana', 'Nueva oferta para Família Puig', 'Ir al Gantt', 'Ayuda'];
const AYUDA = `Puedo navegar, consultar y abrir formularios. Prueba:
• «ir a catálogo / ofertas / gantt / entregas / montaje / leads / panel»
• «nuevo producto Plataforma 2 m»
• «nueva oferta para Hotel Sitges con ascensor 2 paradas»
• «nuevo lead Marta de Clínica Sabadell»
• «ventas este mes», «ofertas abiertas», «pendiente de cobro»
• «entregas esta semana», «montajes de Marc», «qué hay hoy»
• «precio del montacargas»
Pulsa el micrófono para hablar.`;
function botMsg(txt, quien = 'b') {
  BOT.hist.push([quien, txt]); const box = $('#tv-bot .msgs'); if (!box) return;
  const d = document.createElement('div'); d.className = 'm ' + quien; d.textContent = txt; box.append(d); box.scrollTop = box.scrollHeight;
  if (quien === 'b' && BOT.voz && 'speechSynthesis' in window) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(txt.replace(/•/g, '')); u.lang = 'es-ES'; speechSynthesis.speak(u); }
}
function buscarProducto(t) {
  const q = norm(t).split(' ').filter(w => w.length > 2 && !['con', 'del', 'para', 'una', 'uno', 'los', 'las'].includes(w));
  let mejor = null, pts = 0;
  D.productos.forEach(p => { const n = norm(p.item_name + ' ' + p.item_code + ' ' + p.item_group); const s = q.reduce((a, w) => a + (n.includes(w) ? (w.length > 4 ? 2 : 1) : n.includes(w.slice(0, 5)) ? 1 : 0), 0); if (s > pts) { pts = s; mejor = p; } });
  return pts >= 1 ? mejor : null;
}
function buscarCliente(t) {
  const n = norm(t); if (!n) return null;
  return D.clientes.find(c => norm(c.customer_name) === n) || D.clientes.find(c => norm(sinDemo(c.customer_name)).includes(n) || n.includes(norm(sinDemo(c.customer_name)))) || null;
}
function periodoDe(t) { return /\bhoy\b|\bdia\b/.test(t) ? 'dia' : /\bmes\b/.test(t) ? 'mes' : 'ytd'; }
function responder(entrada) {
  const t = norm(entrada);
  if (!t) return;
  if (!D.cargado) return botMsg('Todavía estoy cargando los datos de ERPNext.');
  if (/^(ayuda|help|que puedes hacer|como funciona)/.test(t)) return botMsg(AYUDA);
  // crear
  let m;
  if ((m = t.match(/(nuevo|nueva|crea|crear|alta|anade|añade)( un| una| el)? (producto|articulo)\s*(.*)/))) {
    formProducto(null, { item_name: entrada.split(/producto|artículo|articulo/i).pop().trim().replace(/^[:,]\s*/, '') });
    return botMsg('Abro el formulario de producto nuevo. Completa familia y precio y pulsa «Crear producto».');
  }
  if ((m = t.match(/(nueva|nuevo|crea|crear|haz|hacer|prepara)( una| un)? (oferta|presupuesto)(.*)/))) {
    const resto = entrada.replace(/^.*?(oferta|presupuesto)/i, '');
    const [cliTxt, prodTxt] = resto.split(/\bcon\b/i);
    const cliLimpio = (cliTxt || '').replace(/^\s*(para|a|de)\s+/i, '').trim();
    const cli = buscarCliente(cliLimpio), prod = prodTxt ? buscarProducto(prodTxt) : null;
    ir('ofertas');
    if (!prod || tieneCfg(prod.item_code)) { st.cfg = prod ? iniciarCfg(prod.item_code, { cliente: cli ? cli.name : cliLimpio }) : { cliente: cli ? cli.name : cliLimpio }; ir('configurador'); }
    else formOferta({ cliente: cli ? cli.name : cliLimpio, lineas: [{ item_code: prod.item_code, qty: 1, dto: prod.descuento_catalogo || 0 }] });
    return botMsg(`Abro una oferta nueva${cli || cliLimpio ? ' para ' + sinDemo(cli ? cli.name : cliLimpio) + (cli ? '' : ' (cliente nuevo)') : ''}${prod ? ' con ' + prod.item_name : ''}. Revisa las líneas y pulsa «Guardar y validar».`);
  }
  if ((m = t.match(/(nuevo|nueva|crea|crear|alta)( un| una)? (lead|contacto|cliente potencial)\s*(.*)/))) {
    const resto = entrada.replace(/^.*?(lead|contacto|cliente potencial)/i, '').trim();
    const [nom, emp] = resto.split(/\bde\b/i);
    ir('leads'); formLead({ lead_name: (nom || '').trim(), company_name: (emp || '').trim() });
    return botMsg('Abro el formulario de lead nuevo.');
  }
  // consultas
  if (/(que hay hoy|resumen|como vamos|buenos dias)/.test(t)) { ir('panel'); return botMsg(resumenDia()); }
  if (/(venta|vendido|facturado)/.test(t)) {
    const per = periodoDe(t), a = kpis(per, HOY.getFullYear()), b = kpis(per, HOY.getFullYear() - 1);
    st.periodo = per; ir('panel');
    return botMsg(`Ventas firmadas ${({ dia: 'hoy', mes: 'este mes', ytd: 'este año' })[per]}: ${eur(a.ventas)} sin IVA en ${a.pedidos} pedido(s). Mismo periodo del año pasado: ${eur(b.ventas)}.${a.margen != null ? ` Rentabilidad ${a.margen.toFixed(1)} %.` : ''}`);
  }
  if (/(cobr|deben|pendiente de pago|impagad)/.test(t)) {
    const p = pendientesCobro(); ir('panel');
    return botMsg(p.length ? `Pendiente de cobro: ${eur(p.reduce((s, x) => s + x.pendiente, 0))} en ${p.length} pedido(s):\n${p.map(s => `• ${sinDemo(s.customer)}: ${eur(s.pendiente)}`).join('\n')}` : 'No hay pedidos pendientes de cobro.');
  }
  if (/(oferta|presupuesto)s? (abiert|pendient|enviad)/.test(t) || /cuantas ofertas/.test(t)) {
    const ab = D.ofertas.filter(q => q.docstatus === 0 || q.status === 'Open'); ir('ofertas');
    return botMsg(ab.length ? `${ab.length} oferta(s) abiertas por ${eur(ab.reduce((s, q) => s + q.net_total, 0))}:\n${ab.map(q => `• ${sinDemo(q.customer_name || q.party_name)}: ${eur(q.net_total)} (${ESTADO_OF(q)[0]})`).join('\n')}` : 'No hay ofertas abiertas.');
  }
  if (/entrega/.test(t)) {
    const dias = /hoy/.test(t) ? 0 : /mes/.test(t) ? 31 : 7, hasta = iso(addD(HOY, dias));
    const E = entregas().filter(e => e.fecha >= hoy && e.fecha <= hasta && e.estado !== 'Completed'); ir('entregas');
    return botMsg(E.length ? `Entregas ${dias === 0 ? 'hoy' : dias === 7 ? 'en los próximos 7 días' : 'en el próximo mes'}:\n${E.map(e => `• ${fmt(e.fecha, { weekday: 'short', day: 'numeric' })}: ${sinDemo(e.cliente)} · ${e.producto}`).join('\n')}` : `No hay entregas ${dias === 0 ? 'hoy' : 'en ese plazo'}.`);
  }
  const tec = [...new Set(D.tareas.map(x => x.tecnico).filter(Boolean))].find(x => t.includes(norm(x)));
  if (tec || /montaje|tecnico/.test(t)) {
    if (tec) st.tecnico = tec; ir('montaje');
    const M = montajes().filter(x => x.status !== 'Completed' && (!tec || x.tecnico === tec) && (x.exp_end_date || x.exp_start_date).slice(0, 10) >= hoy).slice(0, 6);
    return botMsg(M.length ? `Próximos montajes${tec ? ' de ' + tec : ''}:\n${M.map(x => `• ${fmt(x.exp_start_date)}: ${sinNum(x.subject)} · ${sinDemo(x.cliente)}${tec ? '' : ' (' + (x.tecnico || 'sin asignar') + ')'}`).join('\n')}` : 'No hay montajes pendientes.');
  }
  if (/(precio|cuesta|vale|tarifa)/.test(t)) {
    const p = buscarProducto(t.replace(/precio|cuesta|vale|tarifa|cuanto|del|de la|el|la/g, ' '));
    if (p) { ir('catalogo', { buscar: '' }); return botMsg(`${p.item_name}: ${eur(p.precio)} de tarifa${p.descuento_catalogo ? `, con el ${p.descuento_catalogo} % de descuento queda en ${eur(precioFinal(p))}` : ''} (sin IVA).`); }
    return botMsg('No he encontrado ese producto en el catálogo.');
  }
  // navegación
  if (/(que hace|que significa|para que sirve|explica).*(se vende|vende)/.test(t)) return botMsg('«Se vende»: ' + AYUDA_CAMPOS.vende);
  if (/(que hace|que significa|para que sirve|explica).*(home)/.test(t)) return botMsg('«Mostrar en la home»: ' + AYUDA_CAMPOS.home);
  if (/(que hace|que significa|para que sirve|explica).*(lista de materiales|materiales|bom)/.test(t)) return botMsg('Lista de materiales: ' + AYUDA_CAMPOS.bom);
  if (/visitas? (pendiente|por agendar|de hoy|esta semana|proxima)/.test(t)) { ir('visitas', { filtroVis: /pendiente|agendar/.test(t) ? 'pendientes' : 'agendadas' }); const V = (D.visitas || []).filter(v => /pendiente|agendar/.test(t) ? v.estado === 'Pendiente de agendar' : v.estado === 'Agendada'); return botMsg(V.length ? V.slice(0, 8).map(v => `• ${sinDemo(v.nombre)} · ${v.origen}${v.fecha ? ' · ' + fmtHora(v.fecha) : ''}`).join('\n') : 'No hay visitas en ese estado.'); }
  if (/(nueva|crear|alta) visita/.test(t)) { ir('visitas'); formVisita({}); return botMsg('Abro el formulario de visita: se crea el lead y su visita técnica.'); }
  const ex = (/^(abre|abrir|ver|busca|buscar|expediente( de)?)\s+/.test(t)) && expedientes().find(e => { const n = norm(e.nombre); const q = t.replace(/^(abre|abrir|ver|busca|buscar)\s+(el\s+)?(expediente\s+)?(de\s+)?/, '').trim(); return q.length > 2 && n.includes(q); });
  if (ex) { ir('expediente', { exp: ex.v.name }); return botMsg(`${ex.nombre}: ${ex.etapa}.${ex.sig ? ' Siguiente paso: ' + ex.sig[0] + '.' : ''}${ex.alerta ? ' ⚠ ' + ex.alerta : ''}`); }
  if (/(que|qué) (hay que|tengo que|toca) hacer|tareas|pendientes de hoy/.test(t)) { ir('panel'); const T = tareasHoy().slice(0, 6); return botMsg(T.length ? T.map(({ e }) => `• ${e.nombre}: ${e.alerta || e.sig[0]}`).join('\n') : 'Nada pendiente.'); }
  const NAV = [['configurador', /(configura|presupuesto en la visita)/], ['facturacion', /(factur|cobro|vencid)/], ['captacion', /(cac|captaci|campa)/], ['clientes', /(cliente|expediente|kanban)/], ['visitas', /visita/], ['control', /(previsto|presupuesto vs|desviaci|horas reales|budget)/], ['ayuda', /(ayuda general|manual|como esta organizad)/], ['home', /(home|escaparate|tienda|compradores)/], ['solicitudes', /(solicitud|peticion|visita)/], ['panel', /(panel|inicio|kpi|dashboard)/], ['catalogo', /(catalogo|producto|articulo)/], ['leads', /(lead|oportunidad|embudo|crm|pipeline)/], ['ofertas', /(oferta|presupuesto)/], ['gantt', /(gantt|produccion|proyecto|planificacion|fabrica)/], ['entregas', /(entrega|calendario|reparto)/], ['montaje', /(montaje|instalacion|tecnico)/]];
  if (/erpnext|escritorio/.test(t)) { window.open('/desk', '_blank'); return botMsg('Abro ERPNext en otra pestaña.'); }
  const n = NAV.find(([, re]) => re.test(t));
  if (n) { ir(n[0]); return botMsg('Vamos a ' + VISTAS.find(v => v[0] === n[0])[1] + '.'); }
  const p = buscarProducto(t); if (p) { ir('catalogo'); formProducto(p.item_code); return botMsg(`Te abro la ficha de ${p.item_name}.`); }
  const c = buscarCliente(entrada); if (c) { const q = D.ofertas.find(x => x.party_name === c.name); if (q) { ir('ofertas', { oferta: q.name }); return botMsg(`Te enseño la oferta ${q.name} de ${sinDemo(c.name)}.`); } }
  botMsg('No te he entendido. Escribe «ayuda» para ver lo que puedo hacer.');
}
function botPintar() {
  let b = $('#tv-bot');
  $('#tv')?.classList.toggle('con-bot', !!BOT.abierto); $('#tv-bot-btn')?.classList.toggle('on', !!BOT.abierto);
  if (!BOT.abierto) { b?.remove(); return; }
  if (b) return;
  b = document.createElement('div'); b.id = 'tv-bot'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', 'Asistente');
  const vozOk = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  b.innerHTML = `<header><b>Asistente</b><span><label style="display:inline-flex;gap:4px;align-items:center;font-weight:400;font-size:12px"><input type="checkbox" data-voz ${BOT.voz ? 'checked' : ''} style="width:auto"> responder en voz alta</label> <button type="button" data-botcerrar aria-label="Cerrar">×</button></span></header>
   <div class="msgs" aria-live="polite"></div><div class="sug">${SUGERENCIAS.map(s => `<button type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>
   <form><input placeholder="Escribe o pulsa el micro…" aria-label="Mensaje"><button type="button" class="mic" data-mic ${vozOk ? '' : 'disabled title="Este navegador no permite dictado; usa Chrome"'} aria-label="Hablar">🎤</button><button class="pri" type="submit">Enviar</button></form>`;
  $('#tv').append(b);
  BOT.hist.forEach(([q, txt]) => { const d = document.createElement('div'); d.className = 'm ' + q; d.textContent = txt; $('.msgs', b).append(d); });
  if (!BOT.hist.length) botMsg('Hola. Puedo llevarte a cualquier sección, responder consultas y abrir los formularios de producto, oferta o lead. Escribe o habla.');
  const inp = $('input:not([type=checkbox])', b);
  $('form', b).addEventListener('submit', e => { e.preventDefault(); const v = inp.value.trim(); if (!v) return; inp.value = ''; botMsg(v, 'u'); responder(v); });
  b.addEventListener('click', e => {
    if (e.target.dataset.sug) { botMsg(e.target.dataset.sug, 'u'); responder(e.target.dataset.sug); }
    else if (e.target.matches('[data-botcerrar]')) { BOT.abierto = false; botPintar(); }
    else if (e.target.closest('[data-mic]')) escuchar(e.target.closest('[data-mic]'));
  });
  b.addEventListener('change', e => { if (e.target.matches('[data-voz]')) { BOT.voz = e.target.checked; if (!BOT.voz && window.speechSynthesis) speechSynthesis.cancel(); } });
  setTimeout(() => inp.focus(), 30);
}
function escuchar(btn) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return toast('Este navegador no permite dictado por voz. Prueba con Chrome.', true);
  if (BOT.escuchando && BOT.rec) { BOT.rec.stop(); return; }
  const r = new SR(); BOT.rec = r; r.lang = 'es-ES'; r.interimResults = true; r.maxAlternatives = 1;
  const inp = $('#tv-bot form input:not([type=checkbox])');
  r.onstart = () => { BOT.escuchando = true; btn.classList.add('rec'); inp.placeholder = 'Te escucho…'; };
  r.onresult = e => { const txt = [...e.results].map(x => x[0].transcript).join(''); inp.value = txt; if (e.results[e.results.length - 1].isFinal) { inp.value = ''; botMsg(txt, 'u'); responder(txt); } };
  r.onerror = e => { if (e.error !== 'no-speech' && e.error !== 'aborted') toast('Micrófono: ' + (e.error === 'not-allowed' ? 'permiso denegado' : e.error), true); };
  r.onend = () => { BOT.escuchando = false; btn.classList.remove('rec'); inp.placeholder = 'Escribe o pulsa el micro…'; };
  r.start();
}

// ---------------------------------------------------------------- arranque
async function usuario() {
  // Sin sesión, Frappe deja la cookie user_id=Guest: así no se pide get_logged_user (respondería 403 en la consola).
  const ck = (document.cookie.match(/(?:^|;\s*)user_id=([^;]*)/) || [])[1]; if (!ck || decodeURIComponent(ck) === 'Guest') return 'Guest';
  try { return await req('/api/method/frappe.auth.get_logged_user').then(j => j.message); } catch { return 'Guest'; } }
function cookie(k) { const m = document.cookie.match(new RegExp('(?:^|; )' + k + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; }
function cargarPostHog() {
  const k = window.TV_POSTHOG_KEY || CFG.posthogKey; if (!k || window.posthog) return;
  const host = window.TV_POSTHOG_HOST || 'https://eu.i.posthog.com';
  const sc = document.createElement('script'); sc.async = true; sc.src = host.replace('.i.posthog.com', '-assets.i.posthog.com') + '/static/array.js';
  sc.onload = () => { try { posthog.init(k, { api_host: host, person_profiles: 'identified_only', capture_pageview: true }); } catch {} };
  document.head.append(sc);
}
async function iniciar() {
  capturarOrigen(); cargarPostHog();
  const s = document.createElement('style'); s.textContent = CSS; document.head.append(s);
  document.documentElement.classList.add('tv-on');
  const root = document.createElement('div'); root.id = 'tv';
  document.body.append(root);
  const u = await usuario();
  USUARIO.id = u; USUARIO.nombre = (cookie('full_name') || '').replace(/^"|"$/g, ''); USUARIO.empleado = cookie('system_user') === 'yes';
  if (/^\/firma\//.test(location.pathname) && !USUARIO.empleado) { paginaFirma(root); return; }
  if (/^\/parte\//.test(location.pathname)) { paginaParte(root); return; }
  const enHome = esCatalogo();
  if ((!u || u === 'Guest') && !enHome) {
    root.classList.add('comprador');
    root.innerHTML = `<header class="top"><b>TECNI-VALLÈS</b><a class="btn" href="${RUTA_CAT}">Ver productos</a></header><main id="tv-main"><h1>Área de empleados</h1><p class="lead">Entra con tu usuario de TECNI-VALLÈS.</p><a class="btn pri" id="tv-entrar" href="/login?redirect-to=${encodeURIComponent(location.pathname + location.search + location.hash)}">Entrar</a></main>`;
    // Si cambia el ancla antes de entrar, «Entrar» lleva a la nueva.
    addEventListener('hashchange', () => { const e = document.getElementById('tv-entrar'); if (e) e.href = '/login?redirect-to=' + encodeURIComponent(location.pathname + location.search + location.hash); });
    return;
  }
  if (!u || u === 'Guest') {
    // Visitante sin cuenta: home pública, puede pedir visita, oferta, comprar o que le llamemos.
    USUARIO.id = 'Guest'; root.classList.add('comprador');
    root.innerHTML = `<header class="top"><b>TECNI-VALLÈS</b><span class="bar" style="margin:0"><button class="pri" data-act="llamada">📞 Te llamamos</button><a class="lnk" href="/login?redirect-to=${encodeURIComponent(RUTA_CAT)}" style="font-size:13px">Entrar</a></span></header><main id="tv-main" tabindex="-1"></main><button class="tv-fab" data-act="llamada" aria-label="Te llamamos">📞 Te llamamos</button>`;
    eventos(); pintar();
    try { await cargarComprador(); } catch (e) { $('#tv-main').innerHTML = `<h1>No se pudo cargar</h1><p class="lead">${esc(e.message)}</p>`; return; }
    pintar(); return;
  }
  if (!USUARIO.empleado) {
    // Perfil comprador: solo la home y sus solicitudes. Sin menú interno ni asistente.
    root.classList.add('comprador');
    root.innerHTML = `<header class="top"><b>TECNI-VALLÈS</b><span class="bar" style="margin:0"><button class="lnk" data-act="mis">Mis solicitudes</button><span class="u">${esc(USUARIO.nombre || u)}</span><button data-act="salir">Salir</button></span></header><main id="tv-main" tabindex="-1"></main><button class="tv-fab" data-act="llamada" aria-label="Te llamamos">📞 Te llamamos</button>`;
    eventos(); pintar();
    try { await cargarComprador(); } catch (e) { $('#tv-main').innerHTML = `<h1>No se pudo cargar</h1><p class="lead">${esc(e.message)}</p>`; return; }
    pintar(); return;
  }
  try { const ud = await leer('User', u); USUARIO.roles = (ud.roles || []).map(r => r.role); } catch { USUARIO.roles = []; }
  if (u === 'Administrator') USUARIO.roles.push('System Manager');
  try { aplicarTipos(await leer('TV Ajustes', 'TV Ajustes')); } catch {}
  try { await resolverCuentas(); } catch {}
  const asig = (TIPOS_ASIGNADOS[u] || []).filter(t => PERFILES[t]);
  USUARIO.perfiles = asig.length ? asig : perfilesDe(USUARIO.roles);
  if (USUARIO.roles.includes('System Manager') && !USUARIO.perfiles.includes('direccion')) USUARIO.perfiles.unshift('direccion'); // quien administra el ERP nunca pierde Ajustes
  // Dirección puede previsualizar la app como otro perfil (solo cambia lo que se ve; los permisos de ERPNext siguen siendo los suyos).
  let verComo = null; try { verComo = sessionStorage.getItem('tv-vercomo'); } catch {}
  if (USUARIO.perfiles.includes('direccion') && verComo && PERFILES[verComo] && verComo !== 'direccion') { USUARIO.perfiles = [verComo]; USUARIO.simulado = verComo; USUARIO.puedeSimular = true; }
  else USUARIO.puedeSimular = USUARIO.perfiles.includes('direccion');
  root.innerHTML = `<aside><div class="marca"><b>TECNI-VALLÈS</b><small>Operativa · ERPNext</small></div>
   <nav aria-label="Secciones">${GRUPOS.map(([g, t, d, vs]) => [g, t, d, vs.filter(puedeVer)]).filter(x => x[3].length).map(([g, t, d, vs]) => `<a href="#${vs[0]}" data-v="${vs[0]}" data-g="${g}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${t}</a>`).join('')}
</nav>
   <button id="tv-bot-btn" type="button" aria-label="Abrir asistente"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>Asistente</button>
   <nav aria-label="ERPNext" class="nav-erp"><a href="/desk" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/></svg>ERPNext completo</a></nav>
   <div class="pie"><span id="tv-user"></span><span id="tv-perfil">Todo se lee y guarda en ERPNext en directo.</span></div></aside>
   <main id="tv-main" tabindex="-1"></main>`;
  eventos();
  $('#tv-bot-btn').addEventListener('click', () => { BOT.abierto = !BOT.abierto; botPintar(); });
  $('#tv-user').textContent = USUARIO.nombre || u;
  $('#tv-perfil').innerHTML = 'Perfil: ' + USUARIO.perfiles.map(p => esc(PERFILES[p].nombre)).join(' + ') + ' · datos en directo de ERPNext.' + (USUARIO.puedeSimular ? `<label style="display:block;margin-top:6px">Ver como<select data-vercomo style="margin-top:2px">${Object.entries(PERFILES).map(([k, v]) => `<option value="${k}" ${(USUARIO.simulado || 'direccion') === k ? 'selected' : ''}>${esc(v.nombre)}</option>`).join('')}</select></label>` : '');
  if (CANAL === 'pruebas' && (USUARIO.perfiles || []).length) document.body.insertAdjacentHTML('beforeend', `<a href="${RUTA_APP}?canal=produccion" style="position:fixed;right:12px;bottom:12px;z-index:60;background:#fde68a;color:#713f12;padding:6px 12px;border-radius:999px;font:600 12px system-ui;text-decoration:none">Versión de pruebas · volver a producción</a>`);
  if (USUARIO.simulado) { const b = document.createElement('div'); b.className = 'aviso'; b.style.cssText = 'position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:50;margin:0;padding:6px 14px'; b.innerHTML = `Viendo la app como <b>${esc(PERFILES[USUARIO.simulado].nombre)}</b>${USUARIO.simulado === 'tecnico' ? ` · montador <select data-vercomo-mont><option value="">— elige —</option></select>` : ''} · <button class="lnk" data-vercomo-salir>volver a Dirección</button>`;
    b.querySelector('[data-vercomo-mont]')?.addEventListener('change', e => { try { sessionStorage.setItem('tv-vercomo-montador', e.target.value); } catch {} location.reload(); }); document.body.append(b);
    b.querySelector('[data-vercomo-salir]').addEventListener('click', () => { try { sessionStorage.removeItem('tv-vercomo'); sessionStorage.removeItem('tv-vercomo-montador'); } catch {} location.reload(); }); }
  document.querySelector('[data-vercomo]')?.addEventListener('change', e => { try { sessionStorage.setItem('tv-vercomo', e.target.value); } catch {} location.hash = ''; location.reload(); });
  const h = location.hash.slice(1);
  st.vista = (h && VISTAS.some(v => v[0] === h)) ? h : (esCatalogo() ? 'home' : 'panel');
  if (!h && USUARIO.empleado && !esCatalogo()) st.vista = vistaInicial();
  if (!puedeVer(st.vista)) st.vista = vistaInicial();
  pintar();
  try { await cargar();
    const sm = document.querySelector('[data-vercomo-mont]'); if (sm) sm.insertAdjacentHTML('beforeend', (D.montadores || []).filter(a => a.activo !== 0).map(a => `<option ${a.nombre === SIM_MONTADOR ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')); } catch (e) { $('#tv-main').innerHTML = `<h1>No se pudieron cargar los datos</h1><p class="lead">${esc(e.message)}</p><button data-act="recargar">Reintentar</button>`; return; }
  pintar();
  const esGestion = puede('finanzas') || USUARIO.perfiles.includes('comercial');
  if (esGestion) sincronizarHome().then(n => { if (n) pintar(); }).catch(e => console.warn('Home', e));
  if (esGestion) conciliarVisitas().then(async n => { if (n) { await recargar(); toast(`${n} visita(s) técnica(s) creadas para leads y solicitudes que no la tenían`); } }).catch(e => console.warn('Visitas', e));
  sincronizarObras().then(async n => { const m = await sincronizarLeads().catch(() => 0); if (n || m) await recargar(); }).catch(e => console.warn('Obras', e));
  if (puede('finanzas') || puede('ajustes') || USUARIO.perfiles.includes('proyectos')) procesarPartesWeb().then(async n => { if (n) { await recargar(); toast(`${n} parte(s) de montadores recibidos por enlace`); } }).catch(e => console.warn('Partes', e));
  if (esGestion) procesarFirmasRemotas().then(async n => { if (n) { await recargar(); const q = D.ofertas.find(x => x.estado_firma === 'Firmada' && x.status === 'Open' && x.metodo_firma === 'Enlace remoto'); if (q) { st.oferta = q.name; ir('ofertas'); } } }).catch(e => console.warn('Firmas', e));
  completarPresupuestos().then(async n => { if (n) await recargar(); }).catch(e => console.warn('Presupuestos', e));
  cuadreSemanal().catch(e => console.warn('Cuadre semanal', e));
  if (puede('finanzas')) lanzarCobrosValidados().then(async n => { if (n) { await recargar(); toast(`${n} cobro(s) validados en ERPNext: facturas del hito y producción lanzadas`); } }).catch(e => console.warn('Cobros validados', e));
  if (puede('finanzas')) sincronizarCobros().then(async n => { if (n) { await recargar(); toast(`${n} vencimiento(s) de cobro ajustados a las fechas de entrega y revisión`); } }).catch(e => console.warn('Cobros', e));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
