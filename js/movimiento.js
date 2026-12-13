/* Apps de Mateo — movimiento.js 1.0.0
   Cargar con defer, después de apariencia.js:  <script src="js/movimiento.js?v=…" defer></script>
   Se activa solo: busca las clases mv-* en la página y en todo lo que la app pinte después.
   API en window.Movimiento: transicion, cambiarTema, entrada, contar, reordenar, quitar, ocultar,
   iniciar (para un panel con scroll propio) y nivel.
   Respeta el nivel de <html data-movimiento> (completo, suave o apagado). Sin dependencias. */
(function () {
  "use strict";
  if (window.Movimiento) return;
  var raiz = document.documentElement;
  var MAX_ESCALON = 10;

  function nivel() {
    var n = raiz.getAttribute("data-movimiento");
    if (n === "completo" || n === "suave" || n === "apagado") return n;
    return window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches ? "suave" : "completo";
  }
  function completo() { return nivel() === "completo"; }
  function apagado() { return nivel() === "apagado"; }
  function cada(lista, fn) { Array.prototype.forEach.call(lista, fn); }
  function seleccionar(base, sel) {
    var r = [];
    if (base.nodeType !== 1 && base.nodeType !== 9) return r;
    if (base.nodeType === 1 && base.matches(sel)) r.push(base);
    cada(base.querySelectorAll(sel), function (el) { r.push(el); });
    return r;
  }
  function enPantalla(el) {
    var r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < (window.innerHeight || raiz.clientHeight) && (r.width > 0 || r.height > 0);
  }
  if (!raiz.hasAttribute("data-movimiento")) raiz.setAttribute("data-movimiento", nivel());
  if (!apagado() && "IntersectionObserver" in window) raiz.classList.add("mv-js");

  /* ---------- Contar cifras ---------- */
  var formatos = {};
  function formateador(dec) {
    if (!formatos[dec]) formatos[dec] = new Intl.NumberFormat("es-CO", { minimumFractionDigits: dec, maximumFractionDigits: dec });
    return formatos[dec];
  }
  /* Cuenta de 0 (o `desde`) hasta `valor` dentro de el. opciones: decimales, prefijo, sufijo, duracion, desde. */
  function contar(el, valor, opciones) {
    if (!el) return;
    var o = opciones || {};
    var dec = o.decimales != null ? o.decimales : Number(el.getAttribute("data-mv-decimales") || 0);
    var pre = o.prefijo != null ? o.prefijo : (el.getAttribute("data-mv-prefijo") || "");
    var suf = o.sufijo != null ? o.sufijo : (el.getAttribute("data-mv-sufijo") || "");
    var fmt = formateador(dec);
    var fin = Number(valor);
    var escribir = function (n) { el.textContent = pre + fmt.format(n) + suf; };
    if (el._mvCuadro) cancelAnimationFrame(el._mvCuadro);
    if (o.instantaneo || !completo() || !isFinite(fin)) { if (isFinite(fin)) escribir(fin); return; }
    var ini = Number(o.desde || 0), dur = o.duracion || 1100, t0 = performance.now();
    var paso = function (t) {
      var x = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - x, 4);
      escribir(ini + (fin - ini) * e);
      if (x < 1) el._mvCuadro = requestAnimationFrame(paso); else el._mvCuadro = 0;
    };
    el._mvCuadro = requestAnimationFrame(paso);
  }

  /* ---------- Aparecer, llenar y contar al llegar ---------- */
  var SEL_VER = ".mv-aparece, .mv-llena, .mv-anillo, [data-mv-cuenta]";
  var arranque = performance.now();
  var lote = [];
  function marcarVisto(el, animar) {
    if (el.classList.contains("mv-visto")) return;
    if (!animar) {
      if (el.hasAttribute("data-mv-cuenta")) contar(el, el.getAttribute("data-mv-cuenta"), { instantaneo: true });
      el.classList.add("mv-sin-transicion", "mv-visto");
      requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.remove("mv-sin-transicion"); }); });
      return;
    }
    if (el.hasAttribute("data-mv-cuenta")) {
      contar(el, el.getAttribute("data-mv-cuenta"));
    }
    if (el.classList.contains("mv-aparece")) {
      lote.push(el);
      if (lote.length === 1) {
        requestAnimationFrame(function () {
          cada(lote, function (x, i) { x.style.transitionDelay = Math.min(i, 5) * 60 + "ms"; x.classList.add("mv-visto"); });
          var hechos = lote; lote = [];
          setTimeout(function () { cada(hechos, function (x) { x.style.transitionDelay = ""; }); }, 900);
        });
      }
      return;
    }
    el.classList.add("mv-visto");
  }
  var observadorVer = "IntersectionObserver" in window ? new IntersectionObserver(function (entradas) {
    entradas.forEach(function (en) {
      if (!en.isIntersecting) return;
      observadorVer.unobserve(en.target);
      marcarVisto(en.target, !apagado());
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.01 }) : null;

  function vigilarVer(el, recienPintado) {
    if (el._mvVer) return;
    el._mvVer = true;
    if (!observadorVer || apagado()) { marcarVisto(el, false); return; }
    /* Lo que la app repinta y ya está a la vista no se vuelve a animar en cada cambio:
       solo anima al abrir la app (primer segundo y medio) o al llegar bajando. */
    if (recienPintado && performance.now() - arranque > 1500 && enPantalla(el)) { marcarVisto(el, false); return; }
    observadorVer.observe(el);
  }

  /* ---------- Scroll: cabecera, barra de abajo, volver arriba, progreso en panel ---------- */
  var scrolls = [];   // { origen: window|elemento, cabeceras, barras, arriba, progreso, ultimoY }
  function registroDe(origen) {
    for (var i = 0; i < scrolls.length; i++) if (scrolls[i].origen === origen) return scrolls[i];
    var reg = { origen: origen, cabeceras: [], barras: [], arriba: [], progreso: [], ultimoY: 0, pendiente: false };
    scrolls.push(reg);
    origen.addEventListener("scroll", function () {
      if (reg.pendiente) return;
      reg.pendiente = true;
      requestAnimationFrame(function () { reg.pendiente = false; actualizarScroll(reg); });
    }, { passive: true });
    return reg;
  }
  function posicion(origen) {
    if (origen === window) return { y: window.scrollY || raiz.scrollTop, alto: window.innerHeight, total: raiz.scrollHeight };
    return { y: origen.scrollTop, alto: origen.clientHeight, total: origen.scrollHeight };
  }
  function actualizarScroll(reg) {
    var p = posicion(reg.origen), y = p.y, dy = y - reg.ultimoY;
    cada(reg.cabeceras, function (c) {
      var encogida = c.classList.contains("mv-encogida");
      if (!encogida && y > 32) c.classList.add("mv-encogida");
      else if (encogida && y < 12) c.classList.remove("mv-encogida");
    });
    cada(reg.barras, function (b) {
      if (apagado() || b.contains(document.activeElement)) { b.classList.remove("mv-oculta"); return; }
      var cercaDelFinal = y + p.alto >= p.total - 8;
      if (y < 80 || cercaDelFinal) b.classList.remove("mv-oculta");
      else if (dy > 8) b.classList.add("mv-oculta");
      else if (dy < -8) b.classList.remove("mv-oculta");
    });
    cada(reg.arriba, function (a) { a.classList.toggle("mv-visible", y > p.alto * 1.5); });
    cada(reg.progreso, function (barra) {
      var max = Math.max(1, p.total - p.alto);
      barra.style.scale = Math.min(1, Math.max(0, y / max)) + " 1";
    });
    if (Math.abs(dy) > 8 || y < 80) reg.ultimoY = y;
  }
  function origenDe(el) {
    var sel = el.getAttribute("data-mv-de");
    if (sel) { var x = document.querySelector(sel); if (x) return x; }
    var panel = el.closest("[data-mv-scroller]");
    return panel || window;
  }
  var soportaTimeline = window.CSS && CSS.supports && CSS.supports("animation-timeline: scroll()");

  function prepararScroll(el) {
    if (el._mvScroll) return;
    el._mvScroll = true;
    var reg = registroDe(origenDe(el));
    if (el.classList.contains("mv-cabecera")) reg.cabeceras.push(el);
    if (el.classList.contains("mv-barra-abajo")) reg.barras.push(el);
    if (el.classList.contains("mv-progreso") && (el.hasAttribute("data-mv-de") || !soportaTimeline)) reg.progreso.push(el);
    if (el.classList.contains("mv-arriba")) {
      reg.arriba.push(el);
      el.addEventListener("click", function () {
        var opciones = { top: 0, behavior: completo() ? "smooth" : "auto" };
        if (reg.origen === window) window.scrollTo(opciones); else reg.origen.scrollTo(opciones);
        var destino = (reg.origen === window ? document : reg.origen).querySelector("h1, [data-mv-inicio], main");
        if (destino) {
          if (!destino.hasAttribute("tabindex")) destino.setAttribute("tabindex", "-1");
          destino.focus({ preventScroll: true });
        }
      });
    }
    actualizarScroll(reg);
  }

  /* ---------- Títulos fijos: mv-pegado cuando quedan pegados arriba ---------- */
  var fijos = [];
  function prepararFijo(el) {
    if (el._mvFijo || !("IntersectionObserver" in window)) return;
    el._mvFijo = true;
    var arriba = parseFloat(getComputedStyle(el).top) || 0;
    var raizObs = el.closest("[data-mv-scroller]");
    var obs = new IntersectionObserver(function (en) {
      en.forEach(function (x) {
        var r = x.boundingClientRect, ref = x.rootBounds;
        var pegado = x.intersectionRatio < 1 && ref && r.top <= ref.top + 1 && r.bottom > ref.top;
        x.target.classList.toggle("mv-pegado", !!pegado);
      });
    }, { root: raizObs || null, rootMargin: "-" + (arriba + 1) + "px 0px 0px 0px", threshold: [1] });
    obs.observe(el);
    fijos.push(obs);
  }

  /* ---------- Índice que se marca solo ---------- */
  function prepararIndice(nav) {
    if (nav._mvIndice || !("IntersectionObserver" in window)) return;
    nav._mvIndice = true;
    var enlaces = [], secciones = [];
    cada(nav.querySelectorAll('a[href^="#"]'), function (a) {
      var id = decodeURIComponent(a.getAttribute("href").slice(1));
      var s = id && document.getElementById(id);
      if (s) { enlaces.push(a); secciones.push(s); }
    });
    if (!secciones.length) return;
    var visibles = new Set();
    var marcar = function () {
      var activa = -1;
      for (var i = 0; i < secciones.length; i++) if (visibles.has(secciones[i])) { activa = i; break; }
      if (activa < 0) return;
      enlaces.forEach(function (a, i) {
        if (i === activa) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
      });
      var a = enlaces[activa];
      if (a && nav.scrollWidth > nav.clientWidth) {
        var izq = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2;
        nav.scrollTo({ left: izq, behavior: completo() ? "smooth" : "auto" });
      }
    };
    var raizObs = nav.closest("[data-mv-scroller]") || null;
    var obs = new IntersectionObserver(function (en) {
      en.forEach(function (x) { if (x.isIntersecting) visibles.add(x.target); else visibles.delete(x.target); });
      marcar();
    }, { root: raizObs, rootMargin: "-20% 0px -55% 0px", threshold: 0 });
    secciones.forEach(function (s) { obs.observe(s); });
  }

  /* ---------- Revisar lo nuevo que pinta la app ---------- */
  function revisar(base, recienPintado) {
    seleccionar(base, SEL_VER).forEach(function (el) { vigilarVer(el, recienPintado); });
    seleccionar(base, ".mv-cabecera, .mv-barra-abajo, .mv-arriba, .mv-progreso").forEach(prepararScroll);
    seleccionar(base, ".mv-fijo").forEach(prepararFijo);
    seleccionar(base, "[data-mv-indice], .mv-indice").forEach(prepararIndice);
  }
  function iniciar(base) { revisar(base || document, false); }

  /* ---------- Entrada escalonada de nuevo (al cambiar de vista) ---------- */
  function entrada(contenedor) {
    if (!contenedor || apagado()) return;
    var items = contenedor.querySelectorAll(".mv-entra");
    cada(items, function (el, i) {
      if (!el.style.getPropertyValue("--i")) el.style.setProperty("--i", String(Math.min(i, MAX_ESCALON)));
      el.style.animation = "none";
    });
    void contenedor.offsetWidth;
    cada(items, function (el) { el.style.animation = ""; });
  }

  /* ---------- Cambio de vista con View Transitions ---------- */
  function transicion(cambio, opciones) {
    var o = opciones || {};
    if (apagado() || !document.startViewTransition || document.visibilityState === "hidden") {
      var r = cambio(); return Promise.resolve(r);
    }
    raiz.classList.add("mv-vt-vista");
    if (o.direccion === "atras") raiz.setAttribute("data-mv-direccion", "atras");
    var vt;
    try { vt = document.startViewTransition(function () { return cambio(); }); }
    catch (e) { raiz.classList.remove("mv-vt-vista"); raiz.removeAttribute("data-mv-direccion"); return Promise.resolve(cambio()); }
    var limpiar = function () { raiz.classList.remove("mv-vt-vista"); raiz.removeAttribute("data-mv-direccion"); };
    vt.finished.then(limpiar, limpiar);
    return vt.updateCallbackDone;
  }

  /* ---------- Cambio de tema: el color nuevo se extiende desde el botón ---------- */
  function cambiarTema(evento, cambio) {
    if (apagado() || !document.startViewTransition) { cambio(); return; }
    if (!completo()) { transicion(cambio); return; }
    var x = window.innerWidth / 2, y = window.innerHeight / 2;
    if (evento && evento.clientX != null && (evento.clientX || evento.clientY)) { x = evento.clientX; y = evento.clientY; }
    else if (evento && evento.currentTarget && evento.currentTarget.getBoundingClientRect) {
      var r = evento.currentTarget.getBoundingClientRect(); x = r.left + r.width / 2; y = r.top + r.height / 2;
    }
    var radio = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    raiz.classList.add("mv-vt-tema");
    var vt;
    try { vt = document.startViewTransition(cambio); } catch (e) { raiz.classList.remove("mv-vt-tema"); cambio(); return; }
    vt.ready.then(function () {
      raiz.animate({ clipPath: ["circle(0px at " + x + "px " + y + "px)", "circle(" + radio + "px at " + x + "px " + y + "px)"] },
        { duration: 480, easing: "cubic-bezier(.2,.8,.2,1)", pseudoElement: "::view-transition-new(root)" });
    }).catch(function () {});
    var limpiar = function () { raiz.classList.remove("mv-vt-tema"); };
    vt.finished.then(limpiar, limpiar);
  }

  /* ---------- Listas vivas (FLIP) ----------
     Movimiento.reordenar(lista, () => { …cambiar el DOM… })
     Los hijos se reconocen por data-mv-id (o data-id); sin él, por el mismo elemento. */
  function clave(el) { return el.getAttribute("data-mv-id") || el.getAttribute("data-id") || el; }
  function reordenar(lista, cambio) {
    if (!lista) { cambio(); return; }
    if (!completo()) { cambio(); return; }
    var antes = new Map();
    cada(lista.children, function (el) { antes.set(clave(el), el.getBoundingClientRect()); });
    cambio();
    cada(lista.children, function (el) {
      var r0 = antes.get(clave(el)), r1 = el.getBoundingClientRect();
      if (!r0) {
        el.animate([{ opacity: 0, scale: "0.98" }, { opacity: 1, scale: "1" }], { duration: 320, easing: "cubic-bezier(.2,.8,.2,1)" });
        return;
      }
      var dx = r0.left - r1.left, dy = r0.top - r1.top;
      if (!dx && !dy) return;
      el.animate([{ translate: dx + "px " + dy + "px" }, { translate: "0 0" }], { duration: 320, easing: "cubic-bezier(.2,.8,.2,1)" });
    });
  }

  /* ---------- Salidas: quitar del DOM u ocultar con animación ---------- */
  function salir(el, alTerminar) {
    if (!el) return;
    if (apagado()) { alTerminar(); return; }
    var hecho = false;
    var fin = function () { if (hecho) return; hecho = true; alTerminar(); };
    if (el.classList.contains("mv-aviso")) el.classList.add("mv-sale");
    else el.animate([{ opacity: 1 }, { opacity: 0, translate: "0 " + (completo() ? "8px" : "0") }],
      { duration: 200, easing: "cubic-bezier(.4,0,1,1)", fill: "forwards" });
    el.addEventListener("transitionend", fin, { once: true });
    setTimeout(fin, 260);
  }
  function quitar(el) { salir(el, function () { if (el.parentNode) el.parentNode.removeChild(el); }); }
  function ocultar(el) {
    salir(el, function () {
      el.hidden = true;
      el.classList.remove("mv-sale");
      el.getAnimations && el.getAnimations().forEach(function (a) { a.cancel(); });
    });
  }

  /* ---------- Entre páginas: si el movimiento está apagado, se salta la transición ---------- */
  window.addEventListener("pageswap", function (e) { if (e.viewTransition && apagado()) e.viewTransition.skipTransition(); });
  window.addEventListener("pagereveal", function (e) { if (e.viewTransition && apagado()) e.viewTransition.skipTransition(); });

  /* ---------- Arranque ---------- */
  function arrancar() {
    iniciar(document);
    if ("MutationObserver" in window) {
      new MutationObserver(function (cambios) {
        cambios.forEach(function (c) { cada(c.addedNodes, function (n) { if (n.nodeType === 1) revisar(n, true); }); });
      }).observe(document.body, { childList: true, subtree: true });
    }
  }
  document.addEventListener("apariencia:cambio", function () {
    if (apagado()) {
      cada(document.querySelectorAll(SEL_VER), function (el) { el.classList.add("mv-visto"); });
      scrolls.forEach(function (reg) { cada(reg.barras, function (b) { b.classList.remove("mv-oculta"); }); });
    }
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arrancar);
  else arrancar();

  window.Movimiento = {
    version: "1.0.0",
    nivel: nivel, iniciar: iniciar, entrada: entrada, transicion: transicion, cambiarTema: cambiarTema,
    contar: contar, reordenar: reordenar, quitar: quitar, ocultar: ocultar
  };
})();
