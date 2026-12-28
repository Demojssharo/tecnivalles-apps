"""Copia autosuficiente de tecnivalles.com en ERPNext (para sustituir el WordPress el día del lanzamiento).

Recorre la web (castellano, catalán y páginas legales), descarga todo lo que la web carga de su propio servidor
(CSS, JS, imágenes y fuentes de wp-content / wp-includes), lo sube a ERPNext como archivos públicos (/files/…)
y publica cada página como Web Page con la misma ruta que tenía en WordPress (/nosotros, /contacto, /ca/…).
Los formularios de contacto pasan a crear la solicitud en el ERP (web/home/comun.js).

Variables:
  ERPNEXT_URL, ERPNEXT_API_KEY, ERPNEXT_API_SECRET
  LANZADA=1   el día del lanzamiento: se deja indexar a Google, se mantienen Analytics/GTM y el aviso de cookies,
              y los enlaces a la portada apuntan a «/» (antes, a «/home», con noindex y sin estadísticas).
  SOLO_DESCARGAR=1  no sube nada (para revisar lo descargado).
"""
import hashlib
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup, Comment

RAIZ = Path(__file__).resolve().parent.parent
ORIGEN = "https://tecnivalles.com"
HOST = "tecnivalles.com"
URL = os.environ.get("ERPNEXT_URL", "").strip().rstrip("/")
LANZADA = os.environ.get("LANZADA") == "1"
SOLO_DESCARGAR = os.environ.get("SOLO_DESCARGAR") == "1"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"
MANIFIESTO = RAIZ / "web/sitio/manifiesto.json"
COMUN = (RAIZ / "web/home/comun.js").read_text(encoding="utf-8")
INICIO = ["/", "/ca/", "/aviso-legal/", "/politica-de-privacidad/", "/politica-de-cookies/"]
MAX_PAGINAS = 90

web = requests.Session(); web.headers["User-Agent"] = UA
erp = requests.Session(); erp.headers["Authorization"] = f"token {(os.environ.get('ERPNEXT_API_KEY') or '').strip()}:{(os.environ.get('ERPNEXT_API_SECRET') or '').strip()}"


def api(metodo, ruta, **kw):
    r = erp.request(metodo, f"{URL}{ruta}", timeout=120, **kw)
    if r.status_code >= 400:
        raise RuntimeError(f"{metodo} {ruta}: {r.status_code} {r.text[:300]}")
    return r.json()


# ---------------------------------------------------------------- 1. páginas
def es_pagina(u):
    p = urlparse(u)
    if p.netloc not in (HOST, "www." + HOST) or p.query or re.search(r"\.[a-z0-9]{2,5}$", p.path, re.I):
        return False
    return not re.match(r"^/(wp-|feed|comments|xmlrpc|author|tag|category/.*/feed|.*/feed/?$)", p.path)


def limpia_path(p):
    p = re.sub(r"^/index\.php(?=/|$)", "", p or "/") or "/"
    return p if p.endswith("/") else p + "/"


def ruta_de(path):
    r = path.strip("/")
    return r or "home"


ALIAS = {}  # rutas que en WordPress redirigen a otra


def recorrer():
    pendientes, vistas, paginas = list(INICIO), set(), {}
    while pendientes and len(paginas) < MAX_PAGINAS:
        path = limpia_path(urlparse(urljoin(ORIGEN, pendientes.pop(0))).path)
        if path in vistas:
            continue
        vistas.add(path)
        r = web.get(ORIGEN + path, timeout=60)
        if r.status_code != 200 or "text/html" not in r.headers.get("content-type", ""):
            print(f"  · {path}: {r.status_code}")
            continue
        final = limpia_path(urlparse(r.url).path)
        if final != path:  # redirección de WordPress: el enlace viejo lleva a la página buena
            ALIAS[path] = final; vistas.add(final)
            if final in paginas:
                continue
            path = final
        paginas[path] = r.text
        for a in BeautifulSoup(r.text, "html.parser").find_all("a", href=True):
            u = urljoin(ORIGEN + path, a["href"].split("#")[0])
            if es_pagina(u):
                pendientes.append(urlparse(u).path)
    print(f"{len(paginas)} páginas: {', '.join(sorted(paginas))}")
    return paginas


# ---------------------------------------------------------------- 2. archivos propios de la web (wp-content / wp-includes)
man = json.loads(MANIFIESTO.read_text()) if MANIFIESTO.exists() else {}
ASSET = re.compile(r"""(?:(?:https?:)?(?:\\?/){2}(?:www\.)?tecnivalles\.com|(?<![A-Za-z0-9.:\-]))(?:\\?/)wp-(?:content|includes)(?:\\?/)[^"'\s)<>,\\]+(?:\\/[^"'\s)<>,\\]+)*""")


HECHOS = set()  # CSS ya revisados en esta ejecución


def nombre_archivo(u):
    base = re.sub(r"[^A-Za-z0-9._-]", "-", urlparse(u).path.rsplit("/", 1)[-1])[-60:] or "archivo"
    return f"tvw-{hashlib.md5(u.encode()).hexdigest()[:8]}-{base}"


def subir(u, contenido):
    sha = hashlib.sha1(contenido).hexdigest()
    if u in man and man[u]["sha"] == sha:
        return man[u]["url"]
    if SOLO_DESCARGAR:
        man[u] = {"url": "/files/" + nombre_archivo(u), "sha": "prueba"}
        return man[u]["url"]
    r = api("POST", "/api/method/upload_file", files={"file": (nombre_archivo(u), contenido)},
            data={"is_private": "0", "folder": "Home", "file_name": nombre_archivo(u)})
    man[u] = {"url": r["message"]["file_url"], "sha": sha}
    return man[u]["url"]


def archivo(u, desde=None):
    """Devuelve la ruta /files/… de un archivo de la web; lo descarga y sube si hace falta (los CSS, con sus url() ya cambiadas)."""
    u = urljoin(desde or ORIGEN + "/", u.replace("\\/", "/"))
    u = u.replace("://www." + HOST, "://" + HOST).split("#")[0]
    if u in man and (not man[u].get("css") or u in HECHOS):
        return man[u]["url"]
    HECHOS.add(u)
    r = web.get(u, timeout=60)
    if r.status_code != 200:
        print(f"  ✘ {u}: {r.status_code}")
        return u
    datos = r.content
    if urlparse(u).path.endswith(".css"):
        css = r.text
        def cambia(m):
            ref = m.group(2).strip()
            if ref.startswith(("data:", "#")) or (urlparse(ref).netloc and HOST not in urlparse(ref).netloc):
                return m.group(0)
            return f"url({m.group(1)}{archivo(ref, u)}{m.group(1)})"
        css = re.sub(r"url\(\s*(['\"]?)([^'\")]+)\1\s*\)", cambia, css)
        css = re.sub(r"@import\s+(['\"])([^'\"]+)\1", lambda m: f"@import {m.group(1)}{archivo(m.group(2), u)}{m.group(1)}" if HOST in urljoin(u, m.group(2)) else m.group(0), css)
        datos = css.encode()
        res = subir(u, datos); man[u]["css"] = True
        return res
    return subir(u, datos)


def cambia_archivos(texto):
    def f(m):
        s = m.group(0); esc = "\\/" in s
        nuevo = archivo(s)
        return nuevo.replace("/", "\\/") if esc else nuevo
    return ASSET.sub(f, texto)


# ---------------------------------------------------------------- 3. limpiar y publicar
QUITAR_SRC = ["contact-form-7", "turnstile", "handl-utm", "sitepress-multilingual", "wp-consent-api", "popup-maker", "pum-site", "wp-emoji"]
QUITAR_ID = ["handl-utm-grabber-js-extra", "wpml-browser-redirect-js-extra", "wpml-cookie-js-extra", "contact-form-7-js-translations", "contact-form-7-js-before",
             "cloudflare-turnstile-js-after", "popup-maker-site-js-extra", "wp-consent-api-js-extra"]
ESTADISTICAS = ["cookieyes", "cookie-law-info", "googletagmanager", "google-site-kit", "googlesitekit"]


def limpiar(html, path, rutas):
    s = BeautifulSoup(html, "html.parser")
    for sc in s.find_all("script"):
        src, t, i = sc.get("src") or "", sc.string or "", sc.get("id") or ""
        quitar = any(x in src for x in QUITAR_SRC) or i in QUITAR_ID or sc.get("type") == "speculationrules" or "_wpemojiSettings" in t
        if not LANZADA and (any(x in src or x in i for x in ESTADISTICAS) or "gtm.start" in t or "gtag(" in t):
            quitar = True
        if quitar:
            sc.decompose()
    for n in s.find_all("noscript"):
        if LANZADA and "googletagmanager" in str(n):
            continue
        n.decompose()
    for c in s.find_all(string=lambda x: isinstance(x, Comment)):
        c.extract()
    for l in s.find_all("link"):
        if set(l.get("rel") or []) & {"dns-prefetch", "EditURI", "shortlink", "https://api.w.org/", "pingback", "preconnect"} or "wp-json" in (l.get("href") or "") or "/feed/" in (l.get("href") or ""):
            l.decompose()
    for d in s.select(".cf-turnstile, .wpcf7-turnstile, [class*=turnstile]"):
        d.decompose()
    # robots
    for m in s.find_all("meta", attrs={"name": "robots"}):
        m.decompose()
    if not LANZADA:
        s.head.append(s.new_tag("meta", attrs={"name": "robots", "content": "noindex, nofollow"}))
    # enlaces entre páginas: a las rutas de ERPNext
    portada = "/" if LANZADA else "/home"
    for a in s.find_all("a", href=True):
        u = urljoin(ORIGEN + path, a["href"])
        p = urlparse(u)
        if p.netloc in (HOST, "www." + HOST) and not ASSET.match(p.path):
            dest = ALIAS.get(limpia_path(p.path), limpia_path(p.path))
            if dest == path and p.fragment:
                a["href"] = "#" + p.fragment
            elif dest in rutas:
                r = ruta_de(dest)
                a["href"] = (portada if r == "home" else "/" + r) + (("#" + p.fragment) if p.fragment else "")
            elif dest == "/" and p.fragment:
                a["href"] = "#" + p.fragment
    sin_barra = lambda u: u if urlparse(u).path in ("", "/") else u.rstrip("/")
    for l in s.find_all("link", rel=["canonical", "alternate"]):
        if l.get("rel") == ["canonical"]:
            l["href"] = sin_barra(ORIGEN + path)
        elif HOST in (l.get("href") or "") and l.get("hreflang"):
            l["href"] = sin_barra(l["href"])
    for m in s.find_all("meta", attrs={"property": "og:url"}):
        m["content"] = sin_barra(ORIGEN + path)
    # formularios → solicitud en el ERP
    ren = {"your-name": "nombre", "your-email": "email", "localidad": "poblacion", "ciudad": "poblacion", "your-message": "notas", "your-subject": "notas"}
    for f in s.select("form.wpcf7-form"):
        f["data-tv-form"] = "1"; f["data-tipo"] = "Llamada"; f["action"] = "#"
        oculto = f.find("input", attrs={"name": "_wpcf7"}); unidad = f.find("input", attrs={"name": "_wpcf7_unit_tag"})
        if oculto: f["data-cf7-id"] = oculto.get("value", "")
        if unidad: f["data-cf7-unit"] = unidad.get("value", "")
        if "novalidate" in f.attrs:
            del f["novalidate"]
        acept = 0
        for i in f.find_all(["input", "textarea", "select"]):
            n = i.get("name") or ""
            if n.startswith("_wpcf7") or n.endswith("_cf7") or n == "handl_original_ref":
                i.decompose(); continue
            if n in ren:
                i["name"] = ren[n]
            elif n.startswith("tel-"):
                i["name"] = "telefono"
            elif n.startswith("acceptance-"):
                i["name"] = "acepto" if acept == 0 else "comerciales"; acept += 1
    if not s.find(id="all-symbols"):  # Frappe pinta sus iconos aquí; sin él da un error en la página
        d = s.new_tag("div", id="all-symbols"); d["hidden"] = ""; s.body.insert(0, d)
    sc = s.new_tag("script"); sc.string = COMUN + "\n" + POPUPS; s.body.append(sc)
    meta = lambda **a: (s.find("meta", attrs=a) or {}).get("content", "")
    titulo = s.title.string.strip() if s.title and s.title.string else ruta_de(path)
    extra = {"descripcion": meta(name="description") or meta(property="og:description"), "imagen": meta(property="og:image")}
    final = cambia_archivos(str(s))
    if extra["imagen"] and ASSET.search(extra["imagen"]):
        extra["imagen"] = cambia_archivos(extra["imagen"])
    return final, titulo, extra


# Ventanas emergentes de Popup Maker («Te llamamos»…) sin su plugin: se abren con sus mismos disparadores.
POPUPS = r"""(function(){document.querySelectorAll('.pum[data-popmake]').forEach(function(p){var c;try{c=JSON.parse(p.getAttribute('data-popmake'))}catch(e){return}
var sel=['.popmake-'+c.id,'.popmake-'+c.slug].concat((c.triggers||[]).filter(function(t){return t.type==='click_open'}).map(function(t){return (t.settings||{}).extra_selectors}).filter(Boolean)).join(',');
var box=p.querySelector('.pum-container'),d=(c.meta||{}).display||{},sz=d.size||'medium',mn=d.responsive_min_width||'',mx=d.responsive_max_width||d.custom_width||'640px';
function abre(e){if(e)e.preventDefault();p.classList.add('pum-active');p.style.cssText='display:block;opacity:1;position:fixed;inset:0;z-index:1999999999;overflow:auto';
if(box){box.classList.add('pum-responsive','pum-responsive-'+sz,'responsive','size-'+sz,'active','custom-position');box.style.cssText='display:block;opacity:1;position:relative;margin:60px auto;left:auto;top:auto;'+(mn?'min-width:'+mn+';':'')+'max-width:min('+mx+',94vw)';}document.body.classList.add('pum-open');}
function cierra(){p.style.display='none';p.classList.remove('pum-active');document.body.classList.remove('pum-open');}
document.addEventListener('click',function(e){if(e.target.closest(sel)&&!e.target.closest('.pum'))abre(e);else if(e.target.closest('.pum-close')||e.target===p)cierra();});});})();"""


LOADER = ("(function(){var e=document.getElementById('tv-pagina');if(!e)return;var h=JSON.parse(e.textContent);"
          "window.__tvcsrf=(window.frappe&&frappe.csrf_token)||window.csrf_token||'';function go(){setTimeout(function(){document.open();document.write(h);document.close();},0)}"
          "if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',go);else go();})();")


def publicar(ruta, titulo, html, extra):
    datos = json.dumps(html, ensure_ascii=False).replace("</", "<\\/")
    doc = {"title": titulo[:140], "meta_title": titulo[:140], "meta_description": (extra.get("descripcion") or "")[:300], "meta_image": extra.get("imagen") or None, "route": ruta, "published": 1, "content_type": "HTML", "full_width": 1, "show_title": 0,
           "main_section_html": f'<style>body{{visibility:hidden}}</style><script type="application/json" id="tv-pagina">{datos}</script>', "javascript": LOADER}
    ya = api("POST", "/api/method/frappe.client.get_list", json={"doctype": "Web Page", "fields": ["name"], "filters": [["route", "=", ruta]], "limit_page_length": 1})["message"]
    if ya:
        api("PUT", f"/api/resource/Web Page/{requests.utils.quote(ya[0]['name'], safe='')}", json=doc)
    else:
        api("POST", "/api/resource/Web Page", json={"doctype": "Web Page", **doc})


def main():
    if not URL and not SOLO_DESCARGAR:
        sys.exit("Falta ERPNEXT_URL")
    paginas = recorrer()
    rutas = set(paginas)
    salida = RAIZ / "web/sitio/paginas"; salida.mkdir(parents=True, exist_ok=True)
    resumen = []
    for path, html in sorted(paginas.items()):
        final, titulo, extra = limpiar(html, path, rutas)
        ruta = ruta_de(path)
        (salida / (ruta.replace("/", "__") + ".html")).write_text(final, encoding="utf-8")
        resto = sorted(set(re.findall(r"https?://(?:www\.)?tecnivalles\.com/wp-(?:content|includes)[^\"'\s)]+", final)))
        if not SOLO_DESCARGAR:
            publicar(ruta, titulo, final, extra)
        resumen.append({"ruta": "/" + ruta, "titulo": titulo, "bytes": len(final), "dependencias_wordpress": len(resto)})
        print(f"  ✔ /{ruta} · {titulo} · {len(final) // 1024} KB" + (f" · ✘ {len(resto)} referencias a WordPress" if resto else ""))
        if not SOLO_DESCARGAR:
            MANIFIESTO.parent.mkdir(parents=True, exist_ok=True); MANIFIESTO.write_text(json.dumps(man, indent=0, ensure_ascii=False))
    (RAIZ / "web/sitio/resumen.json").write_text(json.dumps({"lanzada": LANZADA, "paginas": resumen, "archivos": len(man)}, indent=1, ensure_ascii=False))
    print(f"\n{len(resumen)} páginas · {len(man)} archivos propios en ERPNext · lanzada={LANZADA}")


if __name__ == "__main__":
    main()
