/* Apps de Mateo — apariencia.js 1.0.0
   Cargar en <head>, sin defer, justo después del script que pone data-estilo y data-modo:
     <script src="js/apariencia.js?v=…"></script>
   Pone en <html> data-tono (claves compartidas "apps:tono") y data-movimiento ("apps:movimiento")
   antes de pintar, para que no parpadee. Expone window.Apariencia para la pantalla de Ajustes.
   Script clásico (no módulo) a propósito: así corre antes del primer pintado. */
(function () {
  "use strict";
  var raiz = document.documentElement;
  var K_TONO = "apps:tono", K_MOV = "apps:movimiento";

  var TONOS = [
    { id: "grafito", nombre: "Grafito", color: "#6a6f76" },
    { id: "azul", nombre: "Azul", color: "#3f70ad" },
    { id: "turquesa", nombre: "Turquesa", color: "#2a797d" },
    { id: "verde", nombre: "Verde", color: "#457a51" },
    { id: "amarillo", nombre: "Amarillo", color: "#806e05" },
    { id: "naranja", nombre: "Naranja", color: "#a65c20" },
    { id: "rojo", nombre: "Rojo", color: "#ad5151" },
    { id: "rosa", nombre: "Rosa", color: "#9f5774" },
    { id: "morado", nombre: "Morado", color: "#7c61a8" },
    { id: "cafe", nombre: "Café", color: "#856851" },
    { id: "lila", nombre: "Lila", color: "#7c6695" },
    { id: "dorado", nombre: "Dorado", color: "#856b2f" }
  ];
  var TONO_POR_DEFECTO = "azul";
  var MOVIMIENTOS = [
    { id: "sistema", nombre: "Según el sistema" },
    { id: "completo", nombre: "Completo" },
    { id: "suave", nombre: "Suave" },
    { id: "apagado", nombre: "Apagado" }
  ];
  /* Entrada para la lista ESTILOS de cada app. fuentes: null = la fuente va dentro de la app
     (css/fuentes-sobrio.css), no se pide a Google Fonts. */
  var ESTILO_SOBRIO = {
    id: "sobrio", nombre: "Sobrio", muestra: ["#edf4fd", "#12161b", "#d4e6ff", "#ffffff"],
    letra: "'Plus Jakarta Sans', system-ui, sans-serif", peso: 700, fuentes: null
  };

  var reducir = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

  /* Si el navegador no deja guardar (modo privado estricto), lo elegido vale mientras la página esté abierta. */
  var memoria = {};
  function leer(k) { try { var v = localStorage.getItem(k); if (v != null) return v; } catch (e) {} return memoria[k] || null; }
  function guardar(k, v) { memoria[k] = v; try { localStorage.setItem(k, v); } catch (e) {} }
  function esTono(id) { for (var i = 0; i < TONOS.length; i++) if (TONOS[i].id === id) return true; return false; }
  function esMovimiento(id) { for (var i = 0; i < MOVIMIENTOS.length; i++) if (MOVIMIENTOS[i].id === id) return true; return false; }

  function tono() { var t = leer(K_TONO); return esTono(t) ? t : TONO_POR_DEFECTO; }
  /* Lo que eligió la persona: "sistema", "completo", "suave" o "apagado". */
  function movimiento() { var m = leer(K_MOV); return esMovimiento(m) ? m : "sistema"; }
  /* Lo que se aplica de verdad: "completo", "suave" o "apagado". */
  function nivel() {
    var m = movimiento();
    if (m !== "sistema") return m;
    return reducir && reducir.matches ? "suave" : "completo";
  }

  function aplicar() {
    var antes = raiz.getAttribute("data-tono") + "|" + raiz.getAttribute("data-movimiento");
    raiz.setAttribute("data-tono", tono());
    raiz.setAttribute("data-movimiento", nivel());
    var hayObservador = "IntersectionObserver" in window;
    raiz.classList.toggle("mv-js", nivel() !== "apagado" && hayObservador);
    var ahora = raiz.getAttribute("data-tono") + "|" + raiz.getAttribute("data-movimiento");
    if (antes !== ahora) {
      try { document.dispatchEvent(new CustomEvent("apariencia:cambio", { detail: { tono: tono(), movimiento: nivel() } })); } catch (e) {}
    }
  }

  function fijarTono(id) { if (!esTono(id)) return; guardar(K_TONO, id); aplicar(); }
  function fijarMovimiento(id) { if (!esMovimiento(id)) return; guardar(K_MOV, id); aplicar(); }

  function boton(texto, pulsado, punto) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ap-opcion";
    b.setAttribute("aria-pressed", String(pulsado));
    if (punto) {
      var p = document.createElement("span");
      p.className = "ap-punto";
      p.style.background = punto;
      p.setAttribute("aria-hidden", "true");
      b.appendChild(p);
    }
    b.appendChild(document.createTextNode(texto));
    return b;
  }

  /* Pinta los 12 tonos como botones dentro de `contenedor` (se vacía antes).
     alCambiar(id) se llama después de guardar, por si la app quiere repintar algo. */
  function pintarTonos(contenedor, alCambiar) {
    if (!contenedor) return;
    contenedor.textContent = "";
    contenedor.classList.add("ap-opciones");
    contenedor.setAttribute("role", "group");
    if (!contenedor.getAttribute("aria-label")) contenedor.setAttribute("aria-label", "Tono de Sobrio");
    var actual = tono();
    TONOS.forEach(function (t) {
      var b = boton(t.nombre, t.id === actual, t.color);
      b.addEventListener("click", function (e) {
        guardar(K_TONO, t.id);
        if (window.Movimiento && window.Movimiento.cambiarTema) window.Movimiento.cambiarTema(e, aplicar); else aplicar();
        pintarTonos(contenedor, alCambiar);
        var nuevo = contenedor.querySelector('[aria-pressed="true"]');
        if (nuevo) nuevo.focus();
        if (alCambiar) alCambiar(t.id);
      });
      contenedor.appendChild(b);
    });
  }

  /* Pinta "Según el sistema / Completo / Suave / Apagado". */
  function pintarMovimiento(contenedor, alCambiar) {
    if (!contenedor) return;
    contenedor.textContent = "";
    contenedor.classList.add("ap-opciones");
    contenedor.setAttribute("role", "group");
    if (!contenedor.getAttribute("aria-label")) contenedor.setAttribute("aria-label", "Movimiento");
    var actual = movimiento();
    MOVIMIENTOS.forEach(function (m) {
      var b = boton(m.nombre, m.id === actual);
      b.addEventListener("click", function () {
        fijarMovimiento(m.id);
        pintarMovimiento(contenedor, alCambiar);
        var nuevo = contenedor.querySelector('[aria-pressed="true"]');
        if (nuevo) nuevo.focus();
        if (alCambiar) alCambiar(m.id);
      });
      contenedor.appendChild(b);
    });
  }

  aplicar();
  /* Si movimiento.js no llega a cargar, nada se queda escondido esperando su animación. */
  window.addEventListener("load", function () {
    setTimeout(function () { if (!window.Movimiento) raiz.classList.remove("mv-js"); }, 1500);
  });
  /* Otra app del mismo sitio cambió el tono o el movimiento en otra pestaña. */
  window.addEventListener("storage", function (e) { if (e.key === K_TONO || e.key === K_MOV) aplicar(); });
  if (reducir) {
    var alCambiarSistema = function () { aplicar(); };
    if (reducir.addEventListener) reducir.addEventListener("change", alCambiarSistema);
    else if (reducir.addListener) reducir.addListener(alCambiarSistema);
  }

  window.Apariencia = {
    version: "1.0.0",
    TONOS: TONOS, MOVIMIENTOS: MOVIMIENTOS, ESTILO_SOBRIO: ESTILO_SOBRIO, TONO_POR_DEFECTO: TONO_POR_DEFECTO,
    tono: tono, movimiento: movimiento, nivel: nivel,
    fijarTono: fijarTono, fijarMovimiento: fijarMovimiento, aplicar: aplicar,
    pintarTonos: pintarTonos, pintarMovimiento: pintarMovimiento
  };
})();
