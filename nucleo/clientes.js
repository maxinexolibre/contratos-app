/**
 * Padrón de clientes: grupos con sedes, duplicados y fusión.
 *
 * El padrón se armó de a poco, a partir de nombres escritos a mano en la
 * planilla y en los documentos. Un mismo cliente quedó con dos o tres nombres
 * ("Ejemplo", "Sanatorio Ejemplo") y las redes con varias sedes quedaron como
 * clientes sueltos. Este módulo detecta los parecidos, agrupa por sede y arma
 * —sin escribir nada— el plan para fusionar dos registros que son el mismo.
 *
 * Lógica pura: recibe listas y devuelve listas. No toca DOM ni red.
 */
(function (global) {
  "use strict";

  const E = global.NEXO_ESQUEMA;
  const clave = (s) => E.claveCliente(s);

  /** Nombre con el que el cliente suma en reportes: su grupo, o él mismo. */
  const nombreGrupo = (c) => c.grupo || c.nombreComercial || c.razonSocial || "";

  /**
   * Clientes agrupados: [{ nombre, clave, clientes: [...] }], ordenados por nombre.
   * Un cliente sin grupo es un grupo de uno.
   */
  function agrupar(clientes) {
    const m = new Map();
    for (const c of clientes || []) {
      const n = nombreGrupo(c);
      const k = clave(n);
      if (!m.has(k)) m.set(k, { nombre: n, clave: k, clientes: [] });
      m.get(k).clientes.push(c);
    }
    for (const g of m.values()) {
      g.clientes.sort((a, b) => (a.sede || a.nombreComercial).localeCompare(b.sede || b.nombreComercial, "es"));
    }
    return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }

  /** Grupos existentes, para ofrecerlos al cargar una sede. */
  const nombresDeGrupo = (clientes) =>
    [...new Set((clientes || []).map((c) => c.grupo).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));

  // Similitud por distancia de edición: 1 menos la proporción de letras a
  // cambiar. Con bigramas, dos nombres cortos que difieren en una letra daban 0,6 por ser palabras cortas;
  // así da 0,75 y una sola letra de diferencia se detecta igual.
  function similitud(a, b) {
    if (a === b) return 1;
    const m = a.length, n = b.length;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return 1 - prev[n] / Math.max(m, n, 1);
  }
  const distancia = (a, b) => Math.round((1 - similitud(a, b)) * Math.max(a.length, b.length));

  // Palabras que no distinguen a un cliente de otro: dos "Sanatorio X" no se
  // parecen por ser sanatorios.
  const GENERICAS = new Set(["sanatorio", "clinica", "centro", "medico", "hospital", "instituto",
    "diagnostico", "imagenes", "salud", "de", "del", "la", "el", "los", "y", "s", "a", "srl", "sa"]);
  const nucleoNombre = (s) => clave(s).split(" ").filter((w) => w && !GENERICAS.has(w)).join(" ");

  /**
   * Pares de clientes que podrían ser el mismo o del mismo grupo.
   * No mira los que ya comparten grupo. Devuelve [{a, b, motivo}] de mayor a menor parecido.
   */
  function parecidos(clientes, umbral = 0.8) {
    const lista = (clientes || []).filter((c) => c.nombreComercial);
    const out = [];
    for (let i = 0; i < lista.length; i++) {
      for (let j = i + 1; j < lista.length; j++) {
        const a = lista[i], b = lista[j];
        if (a.grupo && clave(a.grupo) === clave(b.grupo)) continue;
        const ka = clave(a.nombreComercial), kb = clave(b.nombreComercial);
        const na = nucleoNombre(a.nombreComercial), nb = nucleoNombre(b.nombreComercial);
        let motivo = null, puntaje = 0;
        if (ka === kb) { motivo = "Mismo nombre"; puntaje = 1; }
        else if (na && nb && na === nb) { motivo = "Mismo nombre sin el tipo de institución"; puntaje = 0.95; }
        else if (na.length >= 4 && nb.length >= 4 && (` ${nb} `.includes(` ${na} `) || ` ${na} `.includes(` ${nb} `))) {
          motivo = "Un nombre contiene al otro (¿sede?)"; puntaje = 0.9;
        } else if (na && nb) {
          const s = similitud(na, nb);
          if (s >= umbral || (Math.min(na.length, nb.length) >= 4 && distancia(na, nb) === 1)) { motivo = "Nombres muy parecidos (¿error de tipeo?)"; puntaje = s; }
        }
        if (motivo) out.push({ a, b, motivo, puntaje });
      }
    }
    return out.sort((x, y) => y.puntaje - x.puntaje);
  }

  /**
   * Plan para fusionar `origen` en `destino` (son el mismo cliente).
   *
   * Los registros en forma vieja (presupuestos, tickets, contratos) no llevan
   * id de cliente: lo resuelve el adaptador por nombre al guardar. Por eso se
   * les cambia el nombre al del destino, y el destino se queda con los nombres
   * del origen como alias: un documento viejo con el nombre anterior sigue cayendo en
   * el cliente correcto. Las entidades nativas llevan clienteId y se cambia ese.
   *
   * @param {object} estado { presupuestos, tickets, data (contratos), propuestas, leads, comisiones }
   * @returns {{ destino, quitar, cambios: {store: [registros]}, cuenta }}
   */
  function planFusion(origen, destino, estado = {}) {
    if (!origen || !destino || origen.id === destino.id) throw new Error("Elegí dos clientes distintos");
    const claves = clavesDe(origen);
    const nuevoDestino = E.ENTIDADES.clientes.normalizar({
      ...destino,
      alias: [...new Set([...(destino.alias || []), origen.nombreComercial, origen.razonSocial, ...(origen.alias || [])]
        .filter((a) => a && clave(a) !== clave(destino.nombreComercial)))],
    });
    // Lo que el destino no tiene y el origen sí, se completa. Nunca se pisa.
    for (const k of ["cuit", "localidad", "provincia", "contacto", "email", "telefono", "grupo", "sede"]) {
      if (!nuevoDestino[k] && origen[k]) nuevoDestino[k] = origen[k];
    }

    const cambios = {};
    const viejos = { presupuestos: "presupuestos", tickets: "tickets", data: "contratos" };
    for (const [clv, store] of Object.entries(viejos)) {
      const tocados = (estado[clv] || [])
        .filter((r) => claves.has(clave(r.cliente?.nombreComercial)))
        .map((r) => ({ ...r, cliente: { ...r.cliente, nombreComercial: destino.nombreComercial } }));
      if (tocados.length) cambios[store] = tocados;
    }
    for (const store of ["propuestas", "leads", "comisiones"]) {
      const tocados = (estado[store] || []).filter((r) => r.clienteId === origen.id)
        .map((r) => ({ ...r, clienteId: destino.id }));
      if (tocados.length) cambios[store] = tocados;
    }
    const cuenta = Object.fromEntries(Object.entries(cambios).map(([k, v]) => [k, v.length]));
    return { destino: nuevoDestino, quitar: origen.id, cambios, cuenta };
  }

  // --------------------------------------------------------------------------
  // Autocompletado de formularios
  // --------------------------------------------------------------------------

  const lleno = (v) => typeof v === "string" ? v.trim() !== "" : v != null;
  const razonesLlenas = (rs) => (rs || []).filter((r) => lleno(r?.razonSocial) || lleno(r?.cuit));
  // Fecha con la que se ordena un documento viejo: el más reciente manda.
  const fechaDoc = (r) => r?.fecha || r?.fechas?.firmado || r?.fechas?.enviado || r?.fechas?.creado || "";

  /**
   * Fichas para autocompletar el cliente en cualquier formulario.
   *
   * El padrón solo tiene un CUIT y no tiene domicilio; los documentos viejos
   * (tickets, presupuestos, contratos) llevan el bloque completo, con todas las
   * razones sociales. Se juntan las dos fuentes: el padrón manda en lo que
   * tiene cargado y el último documento completa lo que falta. Un cliente que
   * figura en documentos pero todavía no en el padrón también se ofrece: si no,
   * el autocompletado no encontraba clientes con años de historia.
   *
   * @param {object} estado { clientes, tickets, presupuestos, data|contratos }
   * @returns {Array<{id, nombre, alias, grupo, sede, pais, ultimo, bloque}>}
   *   `bloque` tiene la forma vieja del cliente: lo que precarga el formulario.
   */
  function fichasAutocompletar(estado = {}) {
    const porClave = new Map();
    const fichas = [];
    const registrar = (f, nombres) => {
      for (const n of nombres) { const k = clave(n); if (k && !porClave.has(k)) porClave.set(k, f); }
    };
    const nueva = (nombre) => ({ id: null, nombre, alias: [], grupo: "", sede: "", cuit: "", pais: "", ultimo: "",
      bloque: { nombreComercial: nombre, contacto: "", localidad: "", provincia: "", razonesSociales: [] } });

    for (const c of estado.clientes || []) {
      if (!c?.nombreComercial) continue;
      const f = nueva(c.nombreComercial);
      Object.assign(f, { id: c.id || null, alias: [...(c.alias || [])], grupo: c.grupo || "", sede: c.sede || "",
        cuit: c.cuit || "", pais: c.pais || "", email: c.email || "", telefono: c.telefono || "" });
      f.padron = { contacto: c.contacto, localidad: c.localidad, provincia: c.provincia, razonSocial: c.razonSocial, cuit: c.cuit };
      fichas.push(f);
      registrar(f, [c.nombreComercial, c.razonSocial, ...(c.alias || [])]);
    }

    const docs = [...(estado.tickets || []), ...(estado.presupuestos || []), ...(estado.data || estado.contratos || [])]
      .filter((r) => r?.cliente?.nombreComercial)
      .sort((a, b) => String(fechaDoc(a)).localeCompare(String(fechaDoc(b))));
    for (const r of docs) {
      const b = r.cliente;
      const nombre = b.nombreComercial.trim();
      let f = porClave.get(clave(nombre));
      if (!f) { f = nueva(nombre); fichas.push(f); registrar(f, [nombre]); }
      // En orden de fecha: cada documento pisa con lo que trae, así queda lo último.
      for (const k of ["contacto", "localidad", "provincia"]) if (lleno(b[k])) f.bloque[k] = b[k];
      if (razonesLlenas(b.razonesSociales).length) f.bloque.razonesSociales = razonesLlenas(b.razonesSociales).map((x) => ({ ...x }));
      if (lleno(r.pais)) f.paisDoc = r.pais;
      if (fechaDoc(r) > f.ultimo) f.ultimo = fechaDoc(r);
      if (clave(nombre) !== clave(f.nombre) && !f.alias.some((a) => clave(a) === clave(nombre))) f.alias.push(nombre);
    }

    for (const f of fichas) {
      const p = f.padron;
      if (p) {
        for (const k of ["contacto", "localidad", "provincia"]) if (lleno(p[k])) f.bloque[k] = p[k];
        // Si el CUIT del padrón no está entre las razones de los documentos, va primero.
        if (lleno(p.cuit) && !f.bloque.razonesSociales.some((r) => r.cuit === p.cuit)) {
          f.bloque.razonesSociales = [{ razonSocial: p.razonSocial || f.nombre, cuit: p.cuit, domicilio: "", principal: true },
            ...f.bloque.razonesSociales.map((r) => ({ ...r, principal: false }))];
        }
        delete f.padron;
      }
      f.pais = f.pais || f.paisDoc || "";
      delete f.paisDoc;
      if (f.bloque.razonesSociales.length && !f.bloque.razonesSociales.some((r) => r.principal)) f.bloque.razonesSociales[0].principal = true;
    }
    return fichas;
  }

  /**
   * Fichas que coinciden con lo que se va escribiendo, de la más a la menos
   * parecida. Busca en el nombre, los alias, las razones sociales, el grupo y
   * el CUIT, sin tildes ni mayúsculas. Con la misma coincidencia, primero el
   * cliente con el documento más reciente.
   * @returns {Array<{ficha, coincide}>} `coincide`: el nombre por el que apareció si no es el comercial.
   */
  function buscarClientes(fichas, texto, limite = 8) {
    const q = clave(texto);
    if (!q) return [];
    const palabrasQ = q.split(" ");
    const digitos = String(texto || "").replace(/\D/g, "");
    const puntuar = (nombre) => {
      const k = clave(nombre);
      if (!k) return 0;
      if (k === q) return 100;
      if (k.startsWith(q)) return 80;
      const pal = k.split(" ");
      if (palabrasQ.every((w) => pal.some((p) => p.startsWith(w)))) return 60;
      if (k.includes(q)) return 40;
      return 0;
    };
    const out = [];
    for (const f of fichas || []) {
      let mejor = puntuar(f.nombre), coincide = null;
      const otros = [...f.alias, ...f.bloque.razonesSociales.map((r) => r.razonSocial), f.grupo].filter(Boolean);
      for (const n of otros) {
        const s = puntuar(n) - 5; // un poco menos que el nombre comercial
        if (s > mejor) { mejor = s; coincide = n; }
      }
      if (digitos.length >= 4) {
        const cuit = [f.cuit, ...f.bloque.razonesSociales.map((r) => r.cuit)].find((c) => String(c || "").replace(/\D/g, "").includes(digitos));
        if (cuit && 50 > mejor) { mejor = 50; coincide = `CUIT ${cuit}`; }
      }
      if (mejor > 0) out.push({ ficha: f, coincide, puntaje: mejor });
    }
    out.sort((a, b) => b.puntaje - a.puntaje || String(b.ficha.ultimo).localeCompare(String(a.ficha.ultimo))
      || a.ficha.nombre.localeCompare(b.ficha.nombre, "es"));
    return out.slice(0, limite).map(({ ficha, coincide }) => ({ ficha, coincide }));
  }

  /** Todos los nombres con los que un registro en forma vieja puede apuntar al cliente. */
  const clavesDe = (c) => new Set([c.nombreComercial, c.razonSocial, ...(c.alias || [])].filter(Boolean).map(clave));

  // Dónde puede colgar un cliente. Los de forma vieja lo nombran; los nativos
  // llevan su id. La clave es la del estado de la app (los contratos están en `data`).
  const POR_NOMBRE = { tickets: "tickets", presupuestos: "presupuestos", data: "contratos" };
  const POR_ID = ["propuestas", "leads", "marcasComision", "comisiones"];

  /**
   * Qué registros cuelgan de un cliente: { cuenta: {store: n}, total, ejemplos: {store: [id|numero]} }.
   * Mira el nombre, la razón social y los alias, igual que la fusión.
   */
  function vinculos(cliente, estado = {}) {
    const claves = clavesDe(cliente);
    const cuenta = {}, ejemplos = {};
    const anotar = (store, regs) => {
      if (!regs.length) return;
      cuenta[store] = regs.length;
      ejemplos[store] = regs.slice(0, 5).map((r) => r.numero || r.id);
    };
    for (const [k, store] of Object.entries(POR_NOMBRE)) {
      anotar(store, (estado[k] || []).filter((r) => claves.has(clave(r.cliente?.nombreComercial))));
    }
    for (const store of POR_ID) anotar(store, (estado[store] || []).filter((r) => r.clienteId === cliente.id));
    const total = Object.values(cuenta).reduce((a, b) => a + b, 0);
    return { cuenta, total, ejemplos };
  }

  /**
   * ¿Se puede borrar este cliente? Solo si no tiene nada colgado.
   *
   * No hay borrado "en cascada" ni "dejando huérfanos" a propósito: los
   * presupuestos, tickets y contratos guardan el cliente por nombre, y al
   * volver a guardarse cualquiera de ellos el repositorio da de alta otra vez
   * a un cliente que no encuentra (`_asegurarCliente`). Borrarlo con registros
   * vivos lo haría reaparecer solo, y las propuestas que lo tenían por id
   * quedarían sin dueño. Si es un duplicado, lo que corresponde es unificar.
   */
  function planBorrado(cliente, estado = {}) {
    if (!cliente?.id) throw new Error("Falta el cliente");
    const v = vinculos(cliente, estado);
    return { quitar: cliente.id, ...v, puede: v.total === 0 };
  }

  /**
   * La confirmación escrita: el nombre tal cual, sin importar mayúsculas,
   * tildes ni espacios de más. Un clic de más no alcanza para borrar.
   */
  const confirmaNombre = (cliente, escrito) =>
    !!clave(escrito) && clave(escrito) === clave(cliente?.nombreComercial);

  global.NEXO_CLIENTES = { agrupar, nombresDeGrupo, nombreGrupo, parecidos, planFusion, planBorrado, vinculos,
    confirmaNombre, similitud, fichasAutocompletar, buscarClientes };
})(typeof window !== "undefined" ? window : globalThis);
