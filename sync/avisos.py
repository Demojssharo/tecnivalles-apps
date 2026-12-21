"""Mensajes automáticos por email (fase 3). Lo lanza GitHub Actions cada hora de 8 a 20 h (hora de Madrid).

Clientes (cada hora, si están activados en la app):
  solicitud  gracias al pedir visita o presupuesto
  visita     confirmación de la visita agendada (y si cambia la fecha)
  firma      gracias al firmar, con el detalle y la proforma del pedido en PDF
  vencimiento recordatorio de cobro: 3 días antes, el día y cada 7 días mientras esté vencida
  cobro      gracias al recibir el pago
Equipo (a las 8, 14 y 16 h):
  comercial  lo pendiente de cada comercial (sus visitas, ofertas y firmas)
  operario   a las 8 h, el montaje que le toca hoy

Todo se configura en la app: Ajustes → Mensajes y avisos (TV Ajustes: plantillas_mensajes, avisos_config).
En «modo prueba» todos los emails (clientes y empleados) van a email_direccion con el destinatario real en el asunto;
solo los alias de prueba de esa dirección (nombre+algo@) reciben los avisos de empleado directamente.
Cada envío se apunta en avisos_enviados para no repetirlo, y queda en la línea de tiempo del documento en ERPNext.

Variables: ERPNEXT_URL, ERPNEXT_API_KEY, ERPNEXT_API_SECRET. Opcional: FORZAR_HORA (pruebas), SOLO_MOSTRAR=1 (no envía).
"""
import json
import os
import sys
from urllib.parse import urlparse
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import requests

URL = os.environ.get("ERPNEXT_URL", "").strip().rstrip("/")
_K, _S = (os.environ.get("ERPNEXT_API_KEY") or "").strip(), (os.environ.get("ERPNEXT_API_SECRET") or "").strip()
S = requests.Session()
S.headers["Authorization"] = f"token {_K}:{_S}"


def diagnostico():
    """Sin enseñar las claves: longitudes, espacios, a qué servidor apunta y quién es el usuario de la clave."""
    from urllib.parse import urlparse
    raw = {k: os.environ.get(k) or "" for k in ("ERPNEXT_URL", "ERPNEXT_API_KEY", "ERPNEXT_API_SECRET")}
    print("Diagnóstico de acceso:")
    for k, v in raw.items():
        print(f"  {k}: longitud {len(v)}{' (tenía espacios o saltos de línea al principio o al final)' if v != v.strip() else ''}")
    u = urlparse(URL)
    print(f"  servidor: {u.scheme}://{'*' * 3}{u.netloc[-16:]}{u.path or ''}")
    r = S.get(f"{URL}/api/method/frappe.auth.get_logged_user", timeout=30)
    print(f"  respuesta: {r.status_code} {r.text[:120]}")
    if r.status_code == 401:
        r2 = requests.get(f"{URL}/api/method/frappe.auth.get_logged_user", headers={"Authorization": f"token {_S}:{_K}"}, timeout=30)
        print(f"  con clave y secreto intercambiados: {r2.status_code}" + (" → ESTÁN AL REVÉS en GitHub" if r2.status_code == 200 else " (tampoco)"))
    return r.status_code == 200
S.headers["Accept"] = "application/json"
EMPRESA = "TECNI-VALLES ASCENSORES, SL"
APP = f"{URL}/operativa"
SOLO_MOSTRAR = os.environ.get("SOLO_MOSTRAR") == "1"

DEFECTO = {
    "solicitud": {"asunto": "Hemos recibido tu solicitud · TECNI-VALLÈS",
                  "cuerpo": "Hola {nombre},\n\nGracias por contactar con TECNI-VALLÈS. Hemos recibido tu solicitud{producto_txt} y te llamaremos en menos de 24 horas laborables para concertar la visita técnica, que es gratuita.\n\nSi lo prefieres, responde a este correo y te contestamos.\n\nUn saludo,\nEl equipo de TECNI-VALLÈS"},
    "visita": {"asunto": "Tu visita técnica: {fecha_visita}",
               "cuerpo": "Hola {nombre},\n\nTe confirmamos la visita técnica el {fecha_visita} en {direccion_obra}. Nuestro técnico tomará las medidas y fotos del espacio y te explicará las opciones.\n\nSi necesitas cambiar la hora, responde a este correo.\n\nUn saludo,\nEl equipo de TECNI-VALLÈS"},
    "firma": {"asunto": "Gracias por confiar en TECNI-VALLÈS · pedido {pedido}",
              "cuerpo": "Hola {nombre},\n\nMuchas gracias por confiar en nosotros. Hemos recibido tu oferta firmada y ya hemos abierto el pedido {pedido} por {total} (IVA incluido).\n\nTe adjuntamos la factura proforma del anticipo. En cuanto lo recibamos, encargamos el equipo y te diremos la fecha prevista de montaje.\n\nForma de pago: 50 % a la aceptación, 40 % a la entrega del material y 10 % tras la revisión de la instalación.\n\nUn saludo,\nEl equipo de TECNI-VALLÈS"},
    "factura": {"asunto": "Tu factura {factura} · TECNI-VALLÈS",
                "cuerpo": "Hola {nombre},\n\nTe adjuntamos la factura {factura} por {importe_factura}{vence_txt}.\n\n{estado}\n\nPuedes pagarla por transferencia o Bizum indicando el número de factura.\n\nUn saludo,\nAdministración de TECNI-VALLÈS"},
    "vencimiento": {"asunto": "Recordatorio de pago · factura {factura}",
                    "cuerpo": "Hola {nombre},\n\nTe recordamos que la factura {factura} por {importe} {vence_txt}. Te la adjuntamos de nuevo.\n\n{estado}\n\nPuedes pagarla por transferencia o Bizum indicando el número de factura. Si ya la has pagado, gracias y disculpa este aviso.\n\nUn saludo,\nAdministración de TECNI-VALLÈS"},
    "cobro": {"asunto": "Hemos recibido tu pago · gracias",
              "cuerpo": "Hola {nombre},\n\nHemos recibido tu pago de {importe}{concepto_txt}. Muchas gracias.\n\n{estado}\n\nUn saludo,\nAdministración de TECNI-VALLÈS"},
}


def api(metodo, ruta, **kw):
    r = S.request(metodo, f"{URL}{ruta}", timeout=60, **kw)
    if r.status_code >= 400:
        raise RuntimeError(f"{metodo} {ruta}: {r.status_code} {r.text[:300]}")
    return r.json()


def lista(doctype, campos, filtros=None, orden="modified desc", limite=500, padre=None):
    datos = {"doctype": doctype, "fields": campos, "filters": filtros or [], "order_by": orden, "limit_page_length": limite}
    if padre:
        datos["parent"] = padre
    return api("POST", "/api/method/frappe.client.get_list", json=datos)["message"]


def leer(doctype, nombre):
    return api("GET", f"/api/resource/{doctype}/{requests.utils.quote(nombre, safe='')}")["data"]


def fijar_ajuste(campo, valor):
    api("PUT", "/api/resource/TV Ajustes/TV Ajustes", json={campo: valor})


def jsn(t, defecto):
    try:
        return json.loads(t) if t else defecto
    except ValueError:
        return defecto


def eur(x):
    return f"{x:,.2f} €".replace(",", "X").replace(".", ",").replace("X", ".").replace(",00 €", " €")


def fmt(d):
    meses = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
    d = d if isinstance(d, (date, datetime)) else datetime.fromisoformat(str(d))
    txt = f"{d.day} de {meses[d.month - 1]}"
    return txt + (f" a las {d:%H:%M}" if isinstance(d, datetime) and (d.hour or d.minute) else "")


class Rellena(dict):
    def __missing__(self, k):
        return ""


def html(texto, asunto=""):
    """Email con el aspecto de la app (negro, gris y rojo TECNI-VALLÈS), solo HTML y estilos en línea: sin imágenes que cargar.
    Párrafos = bloques separados por línea en blanco; líneas «• …» = filas de lista; «texto: https://…» = botón;
    «(+N %)» se marca en rojo (desviación) y «(-N %)» en verde."""
    import re
    from html import escape
    INK, MUT, RULE, SOFT, RED, OK = "#111111", "#666666", "#e2e2e2", "#f4f4f2", "#e4002b", "#0a7d3e"
    FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"

    def marca(t):
        t = escape(t)
        t = re.sub(r"\((\+\d+[.,]?\d* ?%)\)", lambda m: f'<span style="background:{RED};color:#fff;border-radius:999px;padding:1px 8px;font-weight:700;font-size:12px;white-space:nowrap">{m.group(1)}</span>', t)
        t = re.sub(r"\((-\d+[.,]?\d* ?%)\)", lambda m: f'<span style="background:{OK};color:#fff;border-radius:999px;padding:1px 8px;font-weight:700;font-size:12px;white-space:nowrap">{m.group(1)}</span>', t)
        t = re.sub(r"(incidencia: [^·]+)", lambda m: f'<span style="color:{RED};font-weight:600">{m.group(1)}</span>', t)
        return t

    bloques = []
    for par in [x for x in texto.strip().split("\n\n") if x.strip()]:
        lineas = par.split("\n")
        url = re.match(r"^(.*?):?\s*(https?://\S+)\s*$", lineas[-1]) if len(lineas) == 1 else None
        if url:
            etiqueta = url.group(1).strip().rstrip(":") or "Abrir"
            bloques.append(f'<tr><td style="padding:8px 0 4px"><a href="{escape(url.group(2))}" style="display:inline-block;background:{INK};color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 20px;border-radius:6px">{escape(etiqueta)} →</a></td></tr>')
            continue
        filas = [l for l in lineas if l.startswith("• ")]
        cabecera = [l for l in lineas if not l.startswith("• ")]
        html_par = ""
        if cabecera:
            html_par += "".join(f'<p style="margin:0 0 6px;font-size:15px;line-height:1.55;color:{INK}">{marca(l)}</p>' for l in cabecera)
        if filas:
            items = "".join(f'<tr><td style="padding:9px 12px;border-top:1px solid {RULE};font-size:14px;line-height:1.5;color:{INK}">{marca(l[2:])}</td></tr>' for l in filas)
            html_par += f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:{SOFT};border-left:4px solid {RED};margin:4px 0 0">{items}</table>'
        bloques.append(f'<tr><td style="padding:0 0 14px">{html_par}</td></tr>')

    titulo = escape(re.sub(r"^\[PRUEBA[^\]]*\]\s*", "", asunto)) if asunto else ""
    aviso = ""
    m = re.match(r"^\[PRUEBA · para ([^\]]+)\]", asunto or "")
    if m:
        aviso = f'<tr><td style="background:#fff7d6;border:1px solid #f1d27a;color:#6b4e00;font-size:12px;padding:8px 12px;border-radius:6px">Modo prueba · este email iría a <b>{escape(m.group(1))}</b></td></tr><tr><td style="height:14px"></td></tr>'
    return f"""<div style="background:{SOFT};padding:24px 12px;font-family:{FONT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid {RULE};border-top:6px solid {INK};border-collapse:separate">
<tr><td style="padding:18px 24px 14px;border-bottom:1px solid {RULE}">
  <div style="font-weight:800;font-size:20px;letter-spacing:.02em;color:{INK}">TECNI-VALLÈS</div>
  <div style="font-size:12px;color:{MUT};margin-top:2px">Ascensores, elevadores y salvaescaleras</div>
</td></tr>
<tr><td style="padding:22px 24px 8px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
  {aviso}{f'<tr><td style="padding:0 0 14px;font-size:21px;font-weight:800;line-height:1.25;color:{INK}">{titulo}</td></tr>' if titulo else ''}
  {''.join(bloques)}
  </table>
</td></tr>
<tr><td style="padding:14px 24px 18px;border-top:1px solid {RULE};font-size:12px;line-height:1.5;color:{MUT}">
  TECNI-VALLÈS · <a href="tel:+34900182838" style="color:{MUT}">900 18 28 38</a> (llamada gratuita) · Lunes a jueves 8:00–16:30, viernes 8:00–15:30<br>
  Mensaje automático de la app de operaciones.
</td></tr>
</table></div>"""


def main():
    if not URL:
        sys.exit("Falta ERPNEXT_URL")
    aj = leer("TV Ajustes", "TV Ajustes")
    cfg = jsn(aj.get("avisos_config"), {})
    plant = {**DEFECTO, **{k: {**DEFECTO.get(k, {}), **v} for k, v in jsn(aj.get("plantillas_mensajes"), {}).items()}}
    enviados = jsn(aj.get("avisos_enviados"), {})
    ahora = datetime.now(ZoneInfo("Europe/Madrid"))
    hora = int(os.environ.get("FORZAR_HORA") or ahora.hour)
    hoy = ahora.date()
    prueba = cfg.get("modo_prueba", True)
    dir_email = aj.get("email_direccion")
    desde = cfg.get("desde") or hoy.isoformat()
    log = []
    # Remitente: el del ERP (notifications@<servidor>), que sí está autorizado a enviar. Con «tu» Gmail como remitente,
    # Gmail lo trata como suplantación y no llega. Cuando haya cuenta de correo de la empresa, se pone en TV Ajustes.email_remitente.
    remitente = aj.get("email_remitente") or f'"TECNI-VALLÈS" <notifications@{urlparse(URL).hostname}>'

    def enviar(clave, para, asunto, cuerpo, ref=None, adjunto=None, cliente=True):
        # Los de prueba se apuntan aparte: al pasar a envío real, la app pone «desde» = hoy y solo salen los nuevos.
        clave = ("prueba:" if cliente and prueba else "") + clave
        if clave in enviados:
            return
        if not para:
            log.append(f"sin email: {clave}")
            return
        real = para
        # En modo prueba no sale nada a nadie más: clientes y empleados van a email_direccion (o a sus alias «+» de prueba).
        def es_alias(e):
            if not (e and dir_email and "@" in e and "@" in dir_email):
                return False
            u, d = e.lower().split("@", 1); u0, d0 = dir_email.lower().split("@", 1)
            return d == d0 and u.split("+")[0] == u0 and not cliente
        redirigido = prueba and not es_alias(para) and para != dir_email
        if redirigido:
            para, asunto = dir_email, f"[PRUEBA · para {real}] {asunto}"
        datos = {"recipients": para, "subject": asunto, "content": html(cuerpo, asunto), "send_email": 1, "communication_medium": "Email", "sender": remitente}
        if ref:
            datos.update({"doctype": ref[0], "name": ref[1]})
        if adjunto:
            datos.update({"attach_document_print": 1, **({"print_format": adjunto} if isinstance(adjunto, str) else {})})
        if SOLO_MOSTRAR:
            print(f"--- {clave} → {para}\n{asunto}\n{cuerpo}\n")
        else:
            api("POST", "/api/method/frappe.core.doctype.communication.email.make", json=datos)
        enviados[clave] = hoy.isoformat()
        log.append(f"{clave} → {real}{' (prueba → ' + para + ')' if redirigido else ''}")

    def plantilla(k, datos):
        p = plant[k]
        return p["asunto"].format_map(Rellena(datos)), p["cuerpo"].format_map(Rellena(datos))

    activa = lambda k: cfg.get("clientes_activo") and plant.get(k, {}).get("activa", True)

    def estado_cliente(cliente):
        """Resumen de los pedidos abiertos del cliente: total, facturado, pendiente de pago y por facturar."""
        sos = lista("Sales Order", ["name", "grand_total", "advance_paid"], [["customer", "=", cliente], ["docstatus", "=", 1], ["status", "not in", ["Closed", "Cancelled"]]], limite=20)
        sis = lista("Sales Invoice", ["name", "grand_total", "outstanding_amount", "due_date"], [["customer", "=", cliente], ["docstatus", "=", 1], ["is_return", "=", 0]], "due_date asc", 100)
        if not sos and not sis:
            return ""
        tot = sum(x["grand_total"] for x in sos); fac = sum(x["grand_total"] for x in sis); pend = sum(x["outstanding_amount"] for x in sis)
        lin = ["Estado de tu cuenta con nosotros:"]
        if tot:
            lin.append(f"• Importe del pedido: {eur(tot)}")
        lin += [f"• Facturado: {eur(fac)}", f"• Pagado: {eur(fac - pend)}", f"• Pendiente de pago: {eur(pend)}"]
        if tot and tot - fac > 1:
            lin.append(f"• Por facturar (próximos hitos): {eur(tot - fac)}")
        prox = [x for x in sis if x["outstanding_amount"] > 0.5]
        if prox:
            lin.append("Facturas pendientes: " + "; ".join(f"{x['name']} {eur(x['outstanding_amount'])} (vence el {fmt(date.fromisoformat(x['due_date']))})" for x in prox[:5]))
        return "\n".join(lin)

    # ---------------- clientes
    if cfg.get("clientes_activo"):
        visitas = lista("TV Visita", ["name", "nombre", "email", "estado", "fecha", "direccion", "poblacion", "producto_nombre", "creation"],
                        [["creation", ">=", desde]], "creation asc", 500)
        for v in visitas:
            d = {"nombre": (v["nombre"] or "").split(" ")[0], "producto_txt": f" de {v['producto_nombre'].lower()}" if v.get("producto_nombre") else "",
                 "direccion_obra": ", ".join(x for x in [v.get("direccion"), v.get("poblacion")] if x) or "la obra"}
            if activa("solicitud") and v["estado"] != "Cancelada":
                enviar(f"solicitud:{v['name']}", v.get("email"), *plantilla("solicitud", d), ref=("TV Visita", v["name"]))
            if activa("visita") and v["estado"] == "Agendada" and v.get("fecha") and v["fecha"][:10] >= hoy.isoformat():
                d["fecha_visita"] = fmt(datetime.fromisoformat(v["fecha"]))
                enviar(f"visita:{v['name']}:{v['fecha'][:16]}", v.get("email"), *plantilla("visita", d), ref=("TV Visita", v["name"]))
        if activa("firma"):
            for q in lista("Quotation", ["name", "party_name", "customer_name", "contact_email", "estado_firma", "fecha_firma", "grand_total"],
                           [["company", "=", EMPRESA], ["estado_firma", "=", "Firmada"], ["fecha_firma", ">=", desde]], "fecha_firma asc", 200):
                so = lista("Sales Order Item", ["parent"], [["prevdoc_docname", "=", q["name"]], ["docstatus", "=", 1]], limite=1, padre="Sales Order")
                if not so:
                    continue  # aún sin pedido: se envía cuando exista, con su proforma
                email = q.get("contact_email") or (leer("Customer", q["party_name"]).get("email_id") if q.get("party_name") else None)
                d = {"nombre": (q.get("customer_name") or "").split(" ")[0], "pedido": so[0]["parent"], "oferta": q["name"], "total": eur(q["grand_total"])}
                enviar(f"firma:{q['name']}", email, *plantilla("firma", d), ref=("Sales Order", so[0]["parent"]), adjunto="Factura proforma TECNI-VALLÈS")
        if activa("factura"):
            for f in lista("Sales Invoice", ["name", "customer", "customer_name", "contact_email", "due_date", "grand_total", "outstanding_amount"],
                           [["company", "=", EMPRESA], ["docstatus", "=", 1], ["is_return", "=", 0], ["modified", ">=", desde]], "modified asc", 300):
                email = f.get("contact_email") or leer("Customer", f["customer"]).get("email_id")
                d = {"nombre": (f.get("customer_name") or "").split(" ")[0], "factura": f["name"], "importe_factura": eur(f["grand_total"]),
                     "vence_txt": f", con vencimiento el {fmt(date.fromisoformat(f['due_date']))}" if f["outstanding_amount"] > 0.5 else " (ya pagada, gracias)", "estado": estado_cliente(f["customer"])}
                enviar(f"factura:{f['name']}", email, *plantilla("factura", d), ref=("Sales Invoice", f["name"]), adjunto=True)
        if activa("vencimiento") and hora >= 8:
            for f in lista("Sales Invoice", ["name", "customer", "customer_name", "contact_email", "due_date", "outstanding_amount", "grand_total"],
                           [["company", "=", EMPRESA], ["docstatus", "=", 1], ["outstanding_amount", ">", 0.5], ["is_return", "=", 0]], "due_date asc", 500):
                dias = (hoy - date.fromisoformat(f["due_date"])).days
                etapa = "pre" if dias == -3 else "hoy" if dias == 0 else f"v{dias}" if dias > 0 and dias % 7 == 0 else None
                if not etapa:
                    continue
                email = f.get("contact_email") or leer("Customer", f["customer"]).get("email_id")
                vence = {"pre": f"vence el {fmt(date.fromisoformat(f['due_date']))}", "hoy": "vence hoy"}.get(etapa, f"venció el {fmt(date.fromisoformat(f['due_date']))} y sigue pendiente")
                d = {"nombre": (f.get("customer_name") or "").split(" ")[0], "factura": f["name"], "importe": eur(f["outstanding_amount"]), "vence_txt": vence, "estado": estado_cliente(f["customer"])}
                enviar(f"vencimiento:{f['name']}:{etapa}", email, *plantilla("vencimiento", d), ref=("Sales Invoice", f["name"]), adjunto=True)
        if activa("cobro"):
            for p in lista("Payment Entry", ["name", "party", "party_name", "contact_email", "paid_amount", "reference_no", "posting_date"],
                           [["company", "=", EMPRESA], ["docstatus", "=", 1], ["payment_type", "=", "Receive"], ["party_type", "=", "Customer"], ["creation", ">=", desde]], "creation asc", 300):
                email = p.get("contact_email") or leer("Customer", p["party"]).get("email_id")
                d = {"nombre": (p.get("party_name") or "").split(" ")[0], "importe": eur(p["paid_amount"]), "concepto_txt": "", "estado": estado_cliente(p["party"])}
                enviar(f"cobro:{p['name']}", email, *plantilla("cobro", d), ref=("Payment Entry", p["name"]))

    # ---------------- equipo
    if cfg.get("internos_activo") and hora in cfg.get("horas", [8, 14, 16]):
        franja = f"{hoy.isoformat()}:{hora}"
        tipos = jsn(aj.get("tipos_usuario"), {})
        solo = {"comercial"} | {k for k, t in tipos.items() if t.get("soloLoSuyo")}
        comerciales = [u for u, ts in jsn(aj.get("usuarios_tipo"), {}).items() if set(ts) & solo]
        if comerciales:
            vis = lista("TV Visita", ["name", "nombre", "estado", "fecha", "oferta", "comercial", "owner", "creation", "poblacion"], [["estado", "!=", "Cancelada"]], "creation desc", 500)
            ofs = {q["name"]: q for q in lista("Quotation", ["name", "docstatus", "status", "estado_firma", "transaction_date", "modified", "owner"], [["company", "=", EMPRESA], ["docstatus", "<", 2]], "modified desc", 500)}
            for u in comerciales:
                items = []
                for v in vis:
                    if (v.get("comercial") or v.get("owner")) != u:
                        continue
                    q = ofs.get(v.get("oferta"))
                    n = v["nombre"] + (f" ({v['poblacion']})" if v.get("poblacion") else "")
                    if v["estado"] == "Agendada" and (v.get("fecha") or "")[:10] == hoy.isoformat():
                        items.append(f"Visita hoy a las {v['fecha'][11:16]}: {n}")
                    elif v["estado"] == "Pendiente de agendar":
                        items.append(f"Llamar para agendar la visita: {n}")
                    elif not q and v["estado"] == "Realizada":
                        items.append(f"Hacer el presupuesto: {n}")
                    elif q and q["docstatus"] == 0:
                        items.append(f"Validar la oferta {q['name']}: {n}")
                    elif q and q["status"] == "Open" and q.get("estado_firma") != "Firmada" and (hoy - date.fromisoformat(q["transaction_date"])).days > 7:
                        items.append(f"Oferta sin firmar desde el {fmt(date.fromisoformat(q['transaction_date']))}: {n}")
                if items:
                    enviar(f"comercial:{u}:{franja}", u, f"Tus pendientes de hoy ({hora} h) · {len(items)}",
                           "Esto es lo que tienes pendiente:\n\n" + "\n".join(f"• {x}" for x in items[:25]) + f"\n\nÁbrelo en la app: {APP}#hoy", cliente=False)
        if hora == 8:
            hace7 = (hoy - timedelta(days=7)).isoformat()
            partes = lista("TV Parte", ["name", "fecha", "montador", "operario", "horas", "proyecto", "tarea", "causa"], [["fecha", ">=", hace7]], "fecha asc", 2000)
            fases = {t["name"]: t for t in lista("Task", ["name", "subject", "project", "expected_time", "horas_reales", "status"],
                                                 [["name", "in", list({x["tarea"] for x in partes if x.get("tarea")}) or ["-"]]], limite=1000)}
            proys = {p["name"]: p for p in lista("Project", ["name", "customer", "project_name"], [["name", "in", list({x["proyecto"] for x in partes if x.get("proyecto")}) or ["-"]]], limite=500)}
            obra = lambda n: (proys.get(n, {}).get("customer") or proys.get(n, {}).get("project_name") or n or "—")
            def horas_por_fase(xs):
                out = {}
                for x in xs:
                    k = x.get("tarea") or x.get("proyecto"); out.setdefault(k, {"h": 0, "p": x.get("proyecto"), "c": set()}); out[k]["h"] += x.get("horas") or 0
                    if x.get("causa"):
                        out[k]["c"].add(x["causa"])
                lin = []
                for k, o in out.items():
                    t = fases.get(k, {}); prev, real = t.get("expected_time") or 0, t.get("horas_reales") or 0
                    desv = f" · fase: {real:g} de {prev:g} h previstas" + (f" (+{round((real - prev) / prev * 100)} %)" if prev and real > prev else "") if prev else ""
                    lin.append(f"• {obra(o['p'])} · {t.get('subject', 'sin fase')}: {o['h']:g} h{desv}" + (f" · incidencia: {', '.join(o['c'])}" if o["c"] else ""))
                return lin
            monts = lista("TV Montador", ["name", "nombre", "email", "usuario", "activo"], [["activo", "=", 1]])
            tareas = lista("Task", ["name", "subject", "project", "exp_start_date", "exp_end_date", "status", "tecnico"],
                           [["exp_start_date", "<=", hoy.isoformat()], ["exp_end_date", ">=", hoy.isoformat()], ["status", "not in", ["Completed", "Cancelled"]], ["tecnico", "is", "set"]], limite=500)
            for m in monts:
                para = m.get("email") or m.get("usuario")
                ts = [t for t in tareas if t["tecnico"] == m["nombre"]]
                if not (para and ts):
                    continue
                lin = []
                for t in ts:
                    p = leer("Project", t["project"]) if t.get("project") else {}
                    lin.append(f"• {t['subject']} · {p.get('customer') or p.get('project_name') or t.get('project')}" + (f"\n  Nota: {p['nota_montaje']}" if p.get("nota_montaje") else ""))
                mias = [x for x in partes if (x.get("montador") or x.get("operario")) == m["nombre"]]
                horas = horas_por_fase(mias)
                enviar(f"operario:{m['name']}:{hoy.isoformat()}", para, f"Tu trabajo de hoy · {fmt(hoy)}",
                       f"Buenos días, {m['nombre']}.\n\nHoy te toca:\n\n" + "\n".join(lin) +
                       (f"\n\nTus horas apuntadas en los últimos 7 días ({sum(x.get('horas') or 0 for x in mias):g} h):\n" + "\n".join(horas) if horas else "\n\nNo tienes horas apuntadas en los últimos 7 días.") +
                       f"\n\nTu zona en la app (fichar, partes y horas): {APP}#mismontajes", cliente=False)
            # Responsables de obra (jefe de proyectos, dirección, administrador): horas apuntadas ayer por obra y fase, con lo que se desvía.
            resp = [u for u, ts in jsn(aj.get("usuarios_tipo"), {}).items() if set(ts) & {"proyectos", "direccion", "administrador"}] or [dir_email]
            ayer = [x for x in partes if x["fecha"][:10] == (hoy - timedelta(days=1)).isoformat()]
            if ayer:
                quien = {}
                for x in ayer:
                    quien[x.get("montador") or x.get("operario") or "—"] = quien.get(x.get("montador") or x.get("operario") or "—", 0) + (x.get("horas") or 0)
                cuerpo = (f"Horas apuntadas ayer: {sum(quien.values()):g} h\n\nPor persona:\n" + "\n".join(f"• {k}: {v:g} h" for k, v in sorted(quien.items(), key=lambda i: -i[1])) +
                          "\n\nPor obra y fase:\n" + "\n".join(horas_por_fase(ayer)) + f"\n\nVer previsto frente a real: {APP}#control")
                for u in resp:
                    enviar(f"horas:{u}:{hoy.isoformat()}", u, f"Horas de ayer por obra · {fmt(hoy - timedelta(days=1))}", cuerpo, cliente=False)

    # limpieza: se guardan 120 días
    corte = (hoy - timedelta(days=120)).isoformat()
    enviados = {k: v for k, v in enviados.items() if v >= corte}
    if not SOLO_MOSTRAR and log:
        fijar_ajuste("avisos_enviados", json.dumps(enviados, ensure_ascii=False))
    ultimo = {"hora": ahora.strftime("%Y-%m-%d %H:%M"), "enviados": log[:40]}
    if not SOLO_MOSTRAR:
        fijar_ajuste("avisos_ultimo", json.dumps(ultimo, ensure_ascii=False))
    print(json.dumps(ultimo, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
