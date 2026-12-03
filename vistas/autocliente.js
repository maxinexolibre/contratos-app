/**
 * Autocompletado del cliente, para todos los formularios.
 *
 * Antes cada formulario tenía su campo de cliente suelto: el de propuestas
 * usaba un <datalist> (que en Safari casi no se ve y no precarga nada) y los
 * de ticket, presupuesto y contrato no sugerían nada. Había que tipear el
 * nombre exacto y volver a cargar contacto, localidad y razones sociales.
 *
 * Funciona por delegación, sin que cada pantalla lo conecte: cualquier input
 * con data-path="cliente.nombreComercial" o con el atributo data-autocliente
 * sugiere mientras se escribe. Al elegir, completa en el mismo formulario los
 * campos que encuentre:
 *   [data-path="cliente.contacto|localidad|provincia"] o [data-cliente-campo="…"]
 *   [data-path="pais"] o [data-cliente-campo="pais"]
 *   .rs-list (razones sociales, con rsRow de app/contratos.js)
 * y dispara input/change en el nombre, así el selector de tickets abiertos
 * del cliente se refresca solo. Además emite "cliente-elegido" con la ficha.
 *
 * Las fichas salen de NEXO_CLIENTES.fichasAutocompletar: el padrón más lo que
 * traen los documentos.
 */
(function (global) {
  "use strict";

  const SELECTOR = 'input[data-path="cliente.nombreComercial"], input[data-autocliente]';
  const CAMPOS = ["contacto", "localidad", "provincia"];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // Las fichas se recalculan solo si cambió alguna colección (se reemplazan
  // enteras al cargar o guardar), no en cada tecla.
  let cache = { firma: null, fichas: [] };
  function fichas() {
    const st = global.state || {};
    const cols = [st.clientes, st.tickets, st.presupuestos, st.data];
    if (cache.firma && cols.every((c, i) => c === cache.firma[i] && (c?.length ?? 0) === cache.largos[i])) return cache.fichas;
    cache = { firma: cols, largos: cols.map((c) => c?.length ?? 0),
      fichas: global.NEXO_CLIENTES.fichasAutocompletar({ clientes: st.clientes, tickets: st.tickets, presupuestos: st.presupuestos, data: st.data }) };
    return cache.fichas;
  }

  let abierto = null; // { input, lista, resultados, activo }

  function cerrar() {
    if (abierto) abierto.lista.remove();
    abierto = null;
  }

  function mostrar(input) {
    const res = global.NEXO_CLIENTES.buscarClientes(fichas(), input.value, 8);
    // Si lo escrito ya es exactamente el único resultado, no hace falta el menú.
    if (!res.length || (res.length === 1 && res[0].ficha.nombre === input.value.trim() && input.dataset.autoclienteElegido === res[0].ficha.nombre)) { cerrar(); return; }
    if (!abierto || abierto.input !== input) {
      cerrar();
      const lista = document.createElement("ul");
      lista.className = "autocliente";
      lista.setAttribute("role", "listbox");
      lista.id = "autocliente-lista";
      const caja = input.parentElement;
      if (getComputedStyle(caja).position === "static") caja.style.position = "relative";
      caja.appendChild(lista);
      lista.addEventListener("mousedown", (e) => {
        // mousedown y no click: con click el blur del input cierra el menú antes.
        const li = e.target.closest("li[data-i]");
        if (!li) return;
        e.preventDefault();
        elegir(input, abierto.resultados[+li.dataset.i].ficha);
      });
      input.setAttribute("aria-controls", lista.id);
      input.setAttribute("aria-autocomplete", "list");
      abierto = { input, lista, resultados: [], activo: -1 };
    }
    abierto.resultados = res;
    abierto.activo = -1;
    abierto.lista.style.top = `${input.offsetTop + input.offsetHeight + 2}px`;
    abierto.lista.style.left = `${input.offsetLeft}px`;
    abierto.lista.style.width = `${input.offsetWidth}px`;
    abierto.lista.innerHTML = res.map(({ ficha: f, coincide }, i) => {
      const det = [f.grupo && f.sede ? `${f.grupo} · ${f.sede}` : f.grupo, [f.bloque.localidad, f.bloque.provincia].filter(Boolean).join(", "), f.pais,
        f.bloque.razonesSociales[0]?.cuit].filter(Boolean);
      return `<li role="option" data-i="${i}" id="autocliente-op-${i}">
        <b>${esc(f.nombre)}</b>${coincide ? ` <span class="ac-alias">(${esc(coincide)})</span>` : ""}
        ${det.length ? `<small>${det.map(esc).join(" · ")}</small>` : ""}${f.id ? "" : `<small class="ac-doc">sale de documentos anteriores, todavía no está en el padrón</small>`}
      </li>`;
    }).join("");
  }

  function marcar(i) {
    if (!abierto) return;
    const n = abierto.resultados.length;
    abierto.activo = (i + n) % n;
    abierto.lista.querySelectorAll("li").forEach((li, j) => li.setAttribute("aria-selected", j === abierto.activo ? "true" : "false"));
    abierto.input.setAttribute("aria-activedescendant", `autocliente-op-${abierto.activo}`);
    abierto.lista.children[abierto.activo]?.scrollIntoView({ block: "nearest" });
  }

  function poner(el, valor) {
    if (!el) return;
    el.value = valor;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /**
   * Precarga el formulario con la ficha. Pisa lo que haya: elegir un cliente
   * es decir "estos son sus datos". Lo que la ficha no tiene se deja como
   * estaba, salvo que lo hubiera puesto un autocompletado anterior: si no, al
   * cambiar de cliente quedaba el contacto del primero.
   */
  function elegir(input, f) {
    cerrar();
    const ambito = input.closest("form, [data-autocliente-ambito], .card") || document;
    const campo = (k) => ambito.querySelector(`[data-path="cliente.${k}"], [data-cliente-campo="${k}"]`);
    for (const k of CAMPOS) {
      const el = campo(k);
      if (!el) continue;
      if (f.bloque[k]) { poner(el, f.bloque[k]); el.dataset.autoclienteLleno = "1"; }
      else if (el.dataset.autoclienteLleno) { poner(el, ""); delete el.dataset.autoclienteLleno; }
    }
    const pais = ambito.querySelector('[data-path="pais"], [data-cliente-campo="pais"]');
    if (pais && f.pais && [...(pais.options || [])].some((o) => o.value === f.pais)) poner(pais, f.pais);

    const rs = ambito.querySelector(".rs-list");
    if (rs && typeof global.rsRow === "function") {
      if (f.bloque.razonesSociales.length) {
        rs.innerHTML = f.bloque.razonesSociales.map((r) => global.rsRow({ ...r })).join("");
        rs.dataset.autoclienteLleno = "1";
      } else if (rs.dataset.autoclienteLleno) {
        rs.innerHTML = global.rsRow({ principal: true });
        delete rs.dataset.autoclienteLleno;
      }
    }

    input.dataset.autoclienteElegido = f.nombre;
    poner(input, f.nombre);
    input.dispatchEvent(new CustomEvent("cliente-elegido", { bubbles: true, detail: f }));
    if (typeof global.toast === "function") global.toast(`Cliente: ${f.nombre} · datos cargados`);
  }

  document.addEventListener("focusin", (e) => {
    const input = e.target.closest?.(SELECTOR);
    if (input) input.setAttribute("autocomplete", "off"); // el del navegador tapaba el nuestro
  });
  document.addEventListener("input", (e) => {
    const input = e.target.closest?.(SELECTOR);
    if (!input || !e.isTrusted) return; // los eventos que dispara elegir() no reabren el menú
    delete input.dataset.autoclienteElegido;
    mostrar(input);
  });
  document.addEventListener("keydown", (e) => {
    if (!abierto || e.target !== abierto.input) {
      // Flecha abajo con el campo enfocado abre las sugerencias aunque no se haya escrito.
      const input = e.target.closest?.(SELECTOR);
      if (input && e.key === "ArrowDown" && input.value.trim()) { mostrar(input); if (abierto) { e.preventDefault(); marcar(0); } }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); marcar(abierto.activo + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); marcar(abierto.activo - 1); }
    else if (e.key === "Enter" && abierto.activo >= 0) {
      // Sin esto Enter mandaba el formulario en vez de elegir el cliente.
      e.preventDefault();
      elegir(abierto.input, abierto.resultados[abierto.activo].ficha);
    } else if (e.key === "Escape") { e.preventDefault(); cerrar(); }
  });
  document.addEventListener("focusout", (e) => {
    if (abierto && e.target === abierto.input) setTimeout(() => { if (abierto && document.activeElement !== abierto.input) cerrar(); }, 120);
  });
  global.addEventListener("hashchange", cerrar);

  global.NEXO_AUTOCLIENTE = { elegir, cerrar };
})(window);
