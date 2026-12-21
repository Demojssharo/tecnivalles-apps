"""Tres ciclos de prueba completos en ERPNext (venta → compra → almacén → horas → facturas → cobros/pagos),
la comprobación de que todo cuadra y el borrado de todos sus documentos y asientos.

ACCION=crear   guarda la foto del libro mayor (línea base), monta los 3 ciclos y comprueba.
ACCION=borrar  anula y borra todo lo de los ciclos y comprueba que el libro mayor vuelve exacto a la línea base.
ACCION=todo    las dos cosas seguidas.

Todo lo creado lleva «(Prueba)» en el nombre del cliente, proveedor u obra.
  Ciclo 1 · Ascensor unifamiliar: anticipo 50 % → compra de cabina y guías (albarán + factura) → pago al proveedor →
            salida de almacén a la obra → montaje subcontratado → 16 h de montador → factura con anticipo aplicado →
            cobro 40 % → cobro 10 %.
  Ciclo 2 · Dos plataformas: compra con dos recepciones y dos facturas parciales → transporte facturado dos veces
            y su abono → dos facturas de venta parciales → el cliente paga de más → el exceso se aplica a un trabajo extra.
  Ciclo 3 · Reparación: compra de un motor para el almacén de repuestos → salida a la reparación → factura de servicio →
            cobro parcial por banco → abono del 20 % por queja → resto cobrado en caja.
"""
import json
import os
import sys
from datetime import date, datetime, timedelta

sys.path.insert(0, os.path.dirname(__file__))
from avisos import URL, api, lista, leer, diagnostico  # noqa: E402

EMPRESA = "TECNI-VALLES ASCENSORES, SL"
HOY = date.today().isoformat()
MARCA = "(Prueba)"
BASE_FILE = "ciclos-prueba-base.json"
INFORME = []


def log(*a):
    t = " ".join(str(x) for x in a)
    print(t)
    INFORME.append(t)


def m(metodo, **datos):
    return api("POST", f"/api/method/{metodo}", json=datos)["message"]


def insertar(doc, enviar=True):
    if enviar:
        doc["docstatus"] = 1
    return m("frappe.client.insert", doc=doc)


def existe(dt, nombre):
    return bool(lista(dt, ["name"], [["name", "=", nombre]], limite=1))


# ---------------------------------------------------------------- datos maestros
def cfg():
    co = leer("Company", EMPRESA)
    stv = lista("Sales Taxes and Charges Template", ["name"], [["company", "=", EMPRESA], ["disabled", "=", 0]], limite=5)
    ptv = lista("Purchase Taxes and Charges Template", ["name"], [["company", "=", EMPRESA], ["disabled", "=", 0]], limite=5)
    c = {
        "cc": co["cost_center"], "gasto": co["default_expense_account"], "banco": co["default_bank_account"], "caja": co["default_cash_account"],
        "venta_tpl": leer("Sales Taxes and Charges Template", stv[0]["name"]), "compra_tpl": leer("Purchase Taxes and Charges Template", ptv[0]["name"]),
        "alm": "Almacén equipos - TV", "rep": "Almacén repuestos - TV",
    }
    return c


def impuestos(tpl):
    return {"taxes_and_charges": tpl["name"], "taxes": [{k: t.get(k) for k in ("charge_type", "account_head", "description", "rate", "cost_center", "category", "add_deduct_tax", "included_in_print_rate") if t.get(k) is not None} for t in tpl["taxes"]]}


def cliente(nombre):
    if not existe("Customer", nombre):
        insertar({"doctype": "Customer", "customer_name": nombre, "customer_type": "Individual", "customer_group": "Individual", "territory": "Spain"}, enviar=False)
    return nombre


def proveedor(nombre):
    if not existe("Supplier", nombre):
        insertar({"doctype": "Supplier", "supplier_name": nombre, "supplier_group": "Proveedores", "supplier_type": "Company", "country": "Spain"}, enviar=False)
    return nombre


def obra(nombre, cli):
    ya = lista("Project", ["name"], [["project_name", "=", nombre]], limite=1)
    if ya:
        return ya[0]["name"]
    return insertar({"doctype": "Project", "project_name": nombre, "company": EMPRESA, "customer": cli, "status": "Open"}, enviar=False)["name"]


# ---------------------------------------------------------------- piezas de los ciclos
def pedido_venta(c, cli, pr, lineas):
    return insertar({"doctype": "Sales Order", "customer": cli, "company": EMPRESA, "transaction_date": HOY, "delivery_date": HOY, "project": pr,
                     "items": [{"item_code": i, "qty": q, "rate": r, "delivery_date": HOY} for i, q, r in lineas], **impuestos(c["venta_tpl"])})


def cobro(dt, dn, importe, cuenta, ref):
    pe = m("erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry", dt=dt, dn=dn, party_amount=importe, bank_account=None)
    pe.update({"paid_to": cuenta, "paid_amount": importe, "received_amount": importe, "reference_no": ref, "reference_date": HOY, "posting_date": HOY})
    pe.pop("paid_to_account_currency", None)
    # Repartir el importe en las referencias (el exceso queda como anticipo sin asignar)
    resto = importe
    for r in pe.get("references", []):
        deuda = pendiente(r["reference_doctype"], r["reference_name"]) if r["reference_doctype"] in ("Sales Invoice", "Purchase Invoice") else float(r.get("allocated_amount") or 0)
        r["allocated_amount"] = round(min(resto, deuda), 2)
        resto = round(resto - r["allocated_amount"], 2)
    return insertar(pe)


def pago(dt, dn, cuenta, ref):
    pe = m("erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry", dt=dt, dn=dn)
    pe.update({"paid_from": cuenta, "reference_no": ref, "reference_date": HOY, "posting_date": HOY})
    return insertar(pe)


def pedido_compra(c, sup, pr, lineas, alm=None):
    return insertar({"doctype": "Purchase Order", "supplier": sup, "company": EMPRESA, "transaction_date": HOY, "schedule_date": HOY, "project": pr,
                     "items": [{"item_code": i, "qty": q, "rate": r, "schedule_date": HOY, "warehouse": alm or c["alm"], "project": pr} for i, q, r in lineas],
                     **impuestos(c["compra_tpl"])})


def albaran(po, cantidades=None):
    d = m("erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_receipt", source_name=po)
    d["posting_date"] = HOY
    if cantidades:
        d["items"] = [dict(it, qty=cantidades[it["item_code"]]) for it in d["items"] if cantidades.get(it["item_code"])]
    return insertar(d)


def factura_de_albaran(pr, ref):
    d = m("erpnext.stock.doctype.purchase_receipt.purchase_receipt.make_purchase_invoice", source_name=pr)
    d.update({"posting_date": HOY, "bill_no": ref, "bill_date": HOY, "set_posting_time": 1})
    return insertar(d)


def factura_de_pedido_compra(po, ref):
    d = m("erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_invoice", source_name=po)
    d.update({"posting_date": HOY, "bill_no": ref, "bill_date": HOY, "set_posting_time": 1})
    return insertar(d)


def salida(c, alm, pr, lineas):
    return insertar({"doctype": "Stock Entry", "stock_entry_type": "Material Issue", "company": EMPRESA, "posting_date": HOY, "project": pr,
                     "items": [{"item_code": i, "qty": q, "s_warehouse": alm, "expense_account": c["gasto"], "cost_center": c["cc"], "project": pr} for i, q in lineas]})


def montador():
    ya = lista("Employee", ["name"], [["employee_name", "=", f"Montador ciclos {MARCA}"]], limite=1)
    if ya:
        return ya[0]["name"]
    return insertar({"doctype": "Employee", "first_name": "Montador ciclos", "last_name": MARCA, "company": EMPRESA, "status": "Active",
                     "gender": "Male", "date_of_birth": "1990-01-01", "date_of_joining": "2026-01-01"}, enviar=False)["name"]


_dias_horas = [0]


def horas(pr, h, coste):
    # Cada parte de horas en días distintos hacia atrás para que no se solapen
    emp = [{"name": montador()}]
    _dias_horas[0] += 3
    ini = datetime.combine(date.today() - timedelta(days=_dias_horas[0]), datetime.min.time()) + timedelta(hours=8)
    return insertar({"doctype": "Timesheet", "company": EMPRESA, "employee": emp[0]["name"], "parent_project": pr,
                     "time_logs": [{"activity_type": "Trabajo en obra", "from_time": ini.strftime("%Y-%m-%d %H:%M:%S"), "hours": h, "project": pr, "is_billable": 0, "costing_rate": coste}]})


def factura_de_pedido(so, cantidades=None, extra=None):
    d = m("erpnext.selling.doctype.sales_order.sales_order.make_sales_invoice", source_name=so)
    d.update({"posting_date": HOY, "set_posting_time": 1, "allocate_advances_automatically": 1, "due_date": HOY})
    if cantidades is not None:
        d["items"] = [dict(it, qty=cantidades.get(it["item_code"], it["qty"])) for it in d["items"]]
        d["items"] = [it for it in d["items"] if it["qty"]]
    if extra:
        d.update(extra)
    return insertar(d)


def factura_suelta(c, cli, pr, lineas, anticipos=True):
    return insertar({"doctype": "Sales Invoice", "customer": cli, "company": EMPRESA, "posting_date": HOY, "set_posting_time": 1, "due_date": HOY, "project": pr,
                     "allocate_advances_automatically": 1 if anticipos else 0,
                     "items": [{"item_code": i, "qty": q, "rate": r, "cost_center": c["cc"], "project": pr} for i, q, r in lineas], **impuestos(c["venta_tpl"])})


def abono_venta(si, factor):
    d = m("erpnext.accounts.doctype.sales_invoice.sales_invoice.make_sales_return", source_name=si)
    for it in d["items"]:
        it["rate"] = round(it["rate"] * factor, 2)
    d.update({"posting_date": HOY, "set_posting_time": 1, "update_outstanding_for_self": 0})
    return insertar(d)


def abono_compra(pi):
    d = m("erpnext.accounts.doctype.purchase_invoice.purchase_invoice.make_debit_note", source_name=pi)
    d.update({"posting_date": HOY, "set_posting_time": 1, "bill_no": "ABONO-" + pi, "bill_date": HOY, "update_outstanding_for_self": 0})
    return insertar(d)


def cobro_con_abono(si, ab, cuenta, ref):
    """Cobra el resto de una factura descontando su abono en el mismo cobro (el abono queda aplicado a la factura)."""
    deuda, credito = pendiente("Sales Invoice", si), pendiente("Sales Invoice", ab)
    neto = round(deuda + credito, 2)
    pe = m("erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry", dt="Sales Invoice", dn=si, party_amount=neto, bank_account=None)
    pe.update({"paid_to": cuenta, "paid_amount": neto, "received_amount": neto, "reference_no": ref, "reference_date": HOY, "posting_date": HOY})
    pe.pop("paid_to_account_currency", None)
    pe["references"] = [{"reference_doctype": "Sales Invoice", "reference_name": si, "allocated_amount": deuda},
                        {"reference_doctype": "Sales Invoice", "reference_name": ab, "allocated_amount": credito}]
    return insertar(pe)


def pendiente(dt, dn):
    return float(leer(dt, dn)["outstanding_amount"])


# ---------------------------------------------------------------- los tres ciclos
def ciclo1(c):
    log("\n== Ciclo 1 · Ascensor unifamiliar (hitos 50/40/10) ==")
    cli, sup1, sup2 = cliente(f"Ciclo 1 · Ascensor Sabadell {MARCA}"), proveedor(f"Cabinas ciclos {MARCA}"), proveedor(f"Montajes ciclos {MARCA}")
    pr = obra(f"Ciclo 1 · Ascensor Sabadell {MARCA}", cli)
    so = pedido_venta(c, cli, pr, [("TV-ASC-2P", 1, 22000), ("TV-OPC", 1, 1500)])
    tot = so["grand_total"]; log("pedido", so["name"], tot)
    a1 = cobro("Sales Order", so["name"], round(tot * .5, 2), c["banco"], "C1-ANTICIPO"); log("anticipo 50 %", a1["name"])
    po = pedido_compra(c, sup1, pr, [("OLQ-C-CAB", 1, 6200), ("OLQ-C-RAIL", 4, 310)]); log("compra", po["name"])
    alb = albaran(po["name"]); log("albarán", alb["name"])
    fp = factura_de_albaran(alb["name"], "C1-CAB-001"); log("factura proveedor", fp["name"], fp["grand_total"])
    p1 = pago("Purchase Invoice", fp["name"], c["banco"], "C1-PAGO-CAB"); log("pago proveedor", p1["name"])
    se = salida(c, c["alm"], pr, [("OLQ-C-CAB", 1), ("OLQ-C-RAIL", 4)]); log("salida a obra", se["name"])
    po2 = pedido_compra(c, sup2, pr, [("OLQ-MONT", 1, 1800)]); fm = factura_de_pedido_compra(po2["name"], "C1-MONT-001")
    pm = pago("Purchase Invoice", fm["name"], c["banco"], "C1-PAGO-MONT"); log("montaje subcontratado", po2["name"], fm["name"], pm["name"])
    ts = horas(pr, 16, 28); log("horas montador", ts and ts["name"])
    si = factura_de_pedido(so["name"]); log("factura venta (con anticipo aplicado)", si["name"], si["grand_total"], "pendiente", pendiente("Sales Invoice", si["name"]))
    c40 = cobro("Sales Invoice", si["name"], round(tot * .4, 2), c["banco"], "C1-COBRO-40"); log("cobro 40 %", c40["name"])
    c10 = cobro("Sales Invoice", si["name"], pendiente("Sales Invoice", si["name"]), c["banco"], "C1-COBRO-10"); log("cobro 10 %", c10["name"])
    return {"clientes": [cli], "proveedores": [sup1, sup2], "obras": [pr]}


def ciclo2(c):
    log("\n== Ciclo 2 · Dos plataformas (entregas parciales, factura duplicada y cobro de más) ==")
    cli, sup1, sup2 = cliente(f"Ciclo 2 · Plataformas Terrassa {MARCA}"), proveedor(f"Cabinas ciclos {MARCA}"), proveedor(f"Transportes ciclos {MARCA}")
    pr = obra(f"Ciclo 2 · Plataformas Terrassa {MARCA}", cli)
    so = pedido_venta(c, cli, pr, [("TV-PLA-03", 2, 9800)]); log("pedido", so["name"], so["grand_total"])
    a1 = cobro("Sales Order", so["name"], round(so["grand_total"] * .3, 2), c["banco"], "C2-ANTICIPO"); log("anticipo 30 %", a1["name"])
    po = pedido_compra(c, sup1, pr, [("OLQ-C-PLAT-BASE", 2, 3900)]); log("compra", po["name"])
    r1 = albaran(po["name"], {"OLQ-C-PLAT-BASE": 1}); f1 = factura_de_albaran(r1["name"], "C2-PLAT-001")
    r2 = albaran(po["name"], {"OLQ-C-PLAT-BASE": 1}); f2 = factura_de_albaran(r2["name"], "C2-PLAT-002")
    log("dos recepciones y dos facturas parciales", r1["name"], r2["name"], f1["name"], f2["name"])
    for f in (f1, f2):
        pago("Purchase Invoice", f["name"], c["banco"], "PAGO-" + f["name"])
    po2 = pedido_compra(c, sup2, pr, [("OLQ-LOG", 1, 450)])
    t1 = factura_de_pedido_compra(po2["name"], "C2-TR-001")
    t2 = insertar({"doctype": "Purchase Invoice", "supplier": sup2, "company": EMPRESA, "posting_date": HOY, "set_posting_time": 1, "bill_no": "C2-TR-001-DUP", "bill_date": HOY, "project": pr,
                   "items": [{"item_code": "OLQ-LOG", "qty": 1, "rate": 450, "project": pr, "cost_center": c["cc"]}], **impuestos(c["compra_tpl"])})
    ab = abono_compra(t2["name"]); log("transporte, factura duplicada y su abono", t1["name"], t2["name"], ab["name"])
    pago("Purchase Invoice", t1["name"], c["banco"], "C2-PAGO-TR")
    se = salida(c, c["alm"], pr, [("OLQ-C-PLAT-BASE", 2)]); log("salida a obra", se["name"])
    ts = horas(pr, 10, 28); log("horas montador", ts and ts["name"])
    s1 = factura_de_pedido(so["name"], {"TV-PLA-03": 1}); log("factura venta 1ª plataforma", s1["name"], s1["grand_total"])
    s2 = factura_de_pedido(so["name"], {"TV-PLA-03": 1}); log("factura venta 2ª plataforma", s2["name"], s2["grand_total"])
    p1 = cobro("Sales Invoice", s1["name"], pendiente("Sales Invoice", s1["name"]), c["banco"], "C2-COBRO-1")
    debe = pendiente("Sales Invoice", s2["name"])
    p2 = cobro("Sales Invoice", s2["name"], round(debe + 242, 2), c["banco"], "C2-COBRO-2-DE-MAS"); log("cobros (el 2º con 242 € de más)", p1["name"], p2["name"])
    ex = factura_suelta(c, cli, pr, [("TV-SRV-ALB", 1, 200)]); log("trabajo extra 200 + IVA = 242 € pagado con el exceso", ex["name"], "pendiente", pendiente("Sales Invoice", ex["name"]))
    return {"clientes": [cli], "proveedores": [sup1, sup2], "obras": [pr]}


def ciclo3(c):
    log("\n== Ciclo 3 · Reparación (repuesto de almacén, abono por queja, cobro en caja) ==")
    cli, sup = cliente(f"Ciclo 3 · Reparación Sitges {MARCA}"), proveedor(f"Motores ciclos {MARCA}")
    pr = obra(f"Ciclo 3 · Reparación Sitges {MARCA}", cli)
    po = pedido_compra(c, sup, None, [("OLQ-C-MOT", 1, 640)], alm=c["rep"]); alb = albaran(po["name"]); f = factura_de_albaran(alb["name"], "C3-MOT-001")
    pago("Purchase Invoice", f["name"], c["banco"], "C3-PAGO-MOT"); log("motor al almacén de repuestos", po["name"], alb["name"], f["name"])
    se = salida(c, c["rep"], pr, [("OLQ-C-MOT", 1)]); log("salida a la reparación", se["name"])
    ts = horas(pr, 3, 28); log("horas técnico", ts and ts["name"])
    si = factura_suelta(c, cli, pr, [("TV-REP", 1, 3 * 45 + 640 * 1.3)], anticipos=False); log("factura reparación", si["name"], si["grand_total"])
    c1 = cobro("Sales Invoice", si["name"], round(si["grand_total"] * .5, 2), c["banco"], "C3-COBRO-50"); log("cobro 50 % por banco", c1["name"])
    ab = abono_venta(si["name"], .2); log("abono 20 % por queja", ab["name"], ab["grand_total"])
    c2 = cobro_con_abono(si["name"], ab["name"], c["caja"], "C3-CAJA"); log("resto en caja (descontado el abono)", c2["name"], c2["paid_amount"])
    return {"clientes": [cli], "proveedores": [sup], "obras": [pr]}


# ---------------------------------------------------------------- comprobaciones
def mayor():
    """Saldo (debe - haber) de cada cuenta y totales, solo asientos vivos de la empresa."""
    filas = api("POST", "/api/method/frappe.client.get_list", json={"doctype": "GL Entry", "fields": ["account", {"SUM": "debit"}, {"SUM": "credit"}],
                "filters": [["company", "=", EMPRESA], ["is_cancelled", "=", 0]], "group_by": "account", "limit_page_length": 0})["message"]
    out = {}
    for f in filas:
        vals = [v for k, v in f.items() if k != "account"]
        out[f["account"]] = round(float(vals[0] or 0) - float(vals[1] or 0), 2)
    return out


def guardar_base(base):
    nombre = lista("File", ["name"], [["file_name", "=", BASE_FILE]], limite=1)
    if nombre:
        api("DELETE", f"/api/resource/File/{nombre[0]['name']}")
    m("frappe.client.insert", doc={"doctype": "File", "file_name": BASE_FILE, "is_private": 1, "content": json.dumps(base)})


def leer_base():
    f = lista("File", ["name", "file_url"], [["file_name", "=", BASE_FILE]], limite=1)
    if not f:
        return None
    from avisos import S
    return S.get(URL + f[0]["file_url"], timeout=60).json()


def comprobar(datos, base):
    ok_total = True

    def ok(cond, txt):
        nonlocal ok_total
        ok_total &= bool(cond)
        log(("  ✔ " if cond else "  ✘ ") + txt)

    log("\n== ¿Cuadra? ==")
    ahora = mayor()
    suma = round(sum(ahora.values()), 2)
    ok(abs(suma) < 0.01, f"El libro mayor entero cuadra: debe − haber = {suma:.2f} €")
    delta = {k: round(ahora.get(k, 0) - base.get(k, 0), 2) for k in set(ahora) | set(base) if abs(ahora.get(k, 0) - base.get(k, 0)) >= 0.01}
    log("  Movimiento neto que han dejado los ciclos, por cuenta:")
    for k, v in sorted(delta.items()):
        log(f"     {k:<60} {v:>12,.2f}")
    ok(abs(sum(delta.values())) < 0.01, "Lo que añaden los ciclos también cuadra (debe = haber)")
    for cli in datos["clientes"]:
        s = sum(float(x["outstanding_amount"]) for x in lista("Sales Invoice", ["outstanding_amount"], [["customer", "=", cli], ["docstatus", "=", 1]], limite=0))
        ok(abs(s) < 0.01, f"{cli}: facturas cobradas del todo (pendiente {s:.2f} €)")
        adv = lista("Payment Entry", ["unallocated_amount"], [["party", "=", cli], ["docstatus", "=", 1]], limite=0)
        sa = sum(float(x["unallocated_amount"] or 0) for x in adv)
        ok(abs(sa) < 0.01, f"{cli}: ningún cobro sin aplicar (sin aplicar {sa:.2f} €)")
    for sup in sorted(set(datos["proveedores"])):
        s = sum(float(x["outstanding_amount"]) for x in lista("Purchase Invoice", ["outstanding_amount"], [["supplier", "=", sup], ["docstatus", "=", 1]], limite=0))
        ok(abs(s) < 0.01, f"{sup}: facturas pagadas o abonadas (pendiente {s:.2f} €)")
    for cuenta, nombre in (("400900000", "albaranes pendientes de factura"), ("300000000", "existencias (todo lo comprado salió a obra)"), ("438000000", "anticipos de clientes aplicados")):
        v = sum(val for k, val in delta.items() if k.startswith(cuenta))
        ok(abs(v) < 0.01, f"Cuenta {cuenta} ({nombre}): movimiento neto {v:.2f} €")
    iva_v = sum(float(x["total_taxes_and_charges"]) for cli in datos["clientes"] for x in lista("Sales Invoice", ["total_taxes_and_charges"], [["customer", "=", cli], ["docstatus", "=", 1]], limite=0))
    iva_c = sum(float(x["total_taxes_and_charges"]) for sup in set(datos["proveedores"]) for x in lista("Purchase Invoice", ["total_taxes_and_charges"], [["supplier", "=", sup], ["docstatus", "=", 1]], limite=0))
    d477 = -sum(v for k, v in delta.items() if k.startswith("477")); d472 = sum(v for k, v in delta.items() if k.startswith("472"))
    ok(abs(d477 - iva_v) < 0.02, f"IVA repercutido (477): {d477:.2f} € = IVA de las facturas de venta {iva_v:.2f} €")
    ok(abs(d472 - iva_c) < 0.02, f"IVA soportado (472): {d472:.2f} € = IVA de las facturas de compra {iva_c:.2f} €")
    for pr in datos["obras"]:
        p = leer("Project", pr)
        gl = lista("GL Entry", ["account", "debit", "credit"], [["project", "=", pr], ["is_cancelled", "=", 0]], limite=0)
        ing = sum(float(g["credit"]) - float(g["debit"]) for g in gl if g["account"].startswith("7"))
        gas = sum(float(g["debit"]) - float(g["credit"]) for g in gl if g["account"].startswith("6"))
        hrs = float(p.get("total_costing_amount") or 0)
        log(f"  Obra {p['project_name']}: ingresos {ing:,.2f} · gastos {gas:,.2f} · horas {hrs:,.2f} · margen {ing - gas - hrs:,.2f} €")
    return ok_total


# ---------------------------------------------------------------- borrado
def borrar():
    log("\n== Borrado de los ciclos ==")
    # Solo los nombres exactos que crea este script (nunca por parecido: hay otros datos de prueba con nombres similares)
    CLIS = [f"Ciclo 1 · Ascensor Sabadell {MARCA}", f"Ciclo 2 · Plataformas Terrassa {MARCA}", f"Ciclo 3 · Reparación Sitges {MARCA}"]
    SUPS = [f"{x} ciclos {MARCA}" for x in ("Cabinas", "Montajes", "Transportes", "Motores")]
    clis = [x["name"] for x in lista("Customer", ["name"], [["customer_name", "in", CLIS]], limite=0)]
    sups = [x["name"] for x in lista("Supplier", ["name"], [["supplier_name", "in", SUPS]], limite=0)]
    obras = [x["name"] for x in lista("Project", ["name"], [["project_name", "in", CLIS]], limite=0)]
    log("clientes", clis, "proveedores", sups, "obras", obras)
    partes = clis + sups
    # Que al borrar un documento anulado se borren también sus asientos (y se deja como estaba al acabar)
    antes = leer("Accounts Settings", "Accounts Settings").get("delete_linked_ledger_entries")
    m("frappe.client.set_value", doctype="Accounts Settings", name="Accounts Settings", fieldname="delete_linked_ledger_entries", value=1)
    orden = [
        ("Payment Entry", [["party", "in", partes or ["-"]]]),
        ("Sales Invoice", [["customer", "in", clis or ["-"]], ["is_return", "=", 1]]),
        ("Sales Invoice", [["customer", "in", clis or ["-"]]]),
        ("Purchase Invoice", [["supplier", "in", sups or ["-"]], ["is_return", "=", 1]]),
        ("Purchase Invoice", [["supplier", "in", sups or ["-"]]]),
        ("Stock Entry", [["project", "in", obras or ["-"]]]),
        ("Purchase Receipt", [["supplier", "in", sups or ["-"]]]),
        ("Timesheet", [["parent_project", "in", obras or ["-"]]]),
        ("Purchase Order", [["supplier", "in", sups or ["-"]]]),
        ("Sales Order", [["customer", "in", clis or ["-"]]]),
    ]
    vistos = []
    for dt, fil in orden:
        for d in lista(dt, ["name", "docstatus"], fil, orden="creation desc", limite=0):
            try:
                if d["docstatus"] == 1:
                    m("frappe.client.cancel", doctype=dt, name=d["name"])
                vistos.append((dt, d["name"]))
            except RuntimeError as e:
                log(f"  ✘ no se pudo anular {dt} {d['name']}: {str(e)[:200]}")
    log(f"  anulados {len(vistos)} documentos")
    # Borrar en el mismo orden (pagos primero)
    borrados = 0
    for dt, n in vistos:
        try:
            api("DELETE", f"/api/resource/{dt}/{n}"); borrados += 1
        except RuntimeError as e:
            if "DoesNotExistError" not in str(e):  # los abonos se borran junto con su factura
                log(f"  ✘ no se pudo borrar {dt} {n}: {str(e)[:200]}")
    emps = [x["name"] for x in lista("Employee", ["name"], [["employee_name", "=", f"Montador ciclos {MARCA}"]], limite=0)]
    for dt, ns in (("Project", obras), ("Customer", clis), ("Supplier", sups), ("Employee", emps)):
        for n in ns:
            try:
                api("DELETE", f"/api/resource/{dt}/{n}"); borrados += 1
            except RuntimeError as e:
                log(f"  ✘ no se pudo borrar {dt} {n}: {str(e)[:200]}")
    log(f"  borrados {borrados} documentos y fichas")
    nombres = [n for _, n in vistos]
    restos = lista("GL Entry", ["name"], [["voucher_no", "in", nombres or ["-"]]], limite=0) if nombres else []
    log(f"  asientos que quedan de esos documentos en el libro mayor: {len(restos)}")
    m("frappe.client.set_value", doctype="Accounts Settings", name="Accounts Settings", fieldname="delete_linked_ledger_entries", value=antes or 0)
    return vistos


def main():
    if not diagnostico():
        sys.exit("ERPNext no acepta la clave")
    accion = (os.environ.get("ACCION") or "crear").strip()
    if accion in ("crear", "todo"):
        base = mayor(); guardar_base(base); log(f"Línea base del libro mayor guardada ({len(base)} cuentas, suma {sum(base.values()):.2f} €)")
        c = cfg(); datos = {"clientes": [], "proveedores": [], "obras": []}
        for fn in (ciclo1, ciclo2, ciclo3):
            d = fn(c)
            for k in datos:
                datos[k] += d[k]
        ok = comprobar(datos, base)
        log("\nRESULTADO CICLOS: " + ("TODO CUADRA" if ok else "HAY DESCUADRES (ver ✘)"))
    if accion in ("borrar", "todo"):
        base = leer_base()
        borrar()
        if base is not None:
            ahora = mayor()
            dif = {k: round(ahora.get(k, 0) - base.get(k, 0), 2) for k in set(ahora) | set(base) if abs(ahora.get(k, 0) - base.get(k, 0)) >= 0.01}
            log("\n== Tras borrar: ¿vuelve el libro mayor a la línea base? ==")
            log("  ✔ Sí, todas las cuentas tienen exactamente el mismo saldo que antes de los ciclos" if not dif else f"  ✘ Diferencias: {dif}")
    with open(os.environ.get("INFORME", "informe-ciclos.txt"), "w") as f:
        f.write("\n".join(INFORME))


if __name__ == "__main__":
    main()
