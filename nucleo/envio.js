/**
 * Envío único de formularios.
 *
 * Por qué existe: el 2026-12-07 un presupuesto se creó "dos veces". Un doble
 * clic (o Enter más clic) en "Crear presupuesto" corrió `guardarPresu` dos
 * veces antes de que terminara la primera escritura. Las dos corridas
 * empujaron el MISMO objeto a `state.presupuestos`: en el repo quedó un solo
 * registro, pero la lista mostraba dos filas con el mismo número, se bajaron
 * dos .docx a la vez y anular "uno" anulaba los dos (eran el mismo objeto).
 * Con una alta que genera el id en cada corrida, el mismo doble clic crea dos
 * registros de verdad.
 *
 * Lógica pura: sin DOM ni fetch.
 */
(function (global) {
  "use strict";

  /**
   * Envuelve una función asíncrona para que no corra dos veces a la vez:
   * mientras la primera llamada está en curso, las siguientes devuelven la
   * misma promesa y no hacen nada. Al terminar (bien o con error) se puede
   * volver a llamar, así un error de red no deja el botón muerto.
   *
   * `alEmpezar` / `alTerminar` sirven para deshabilitar el botón.
   */
  function unaVez(fn, { alEmpezar, alTerminar } = {}) {
    let enCurso = null;
    return function (...args) {
      if (enCurso) return enCurso;
      try { alEmpezar && alEmpezar(); } catch { /* la UI no frena el guardado */ }
      enCurso = (async () => {
        try { return await fn.apply(this, args); }
        finally {
          enCurso = null;
          try { alTerminar && alTerminar(); } catch { /* idem */ }
        }
      })();
      return enCurso;
    };
  }

  /**
   * Alta idempotente por id: si el registro ya está en la lista, lo reemplaza
   * en vez de sumarlo otra vez. Es la red de seguridad del caso de arriba:
   * aunque algo vuelva a llamar dos veces al alta, la lista nunca tiene dos
   * entradas con el mismo id. Devuelve true si fue un alta nueva.
   */
  function altaPorId(lista, registro) {
    const i = lista.findIndex((x) => x && x.id === registro.id);
    if (i === -1) { lista.push(registro); return true; }
    lista[i] = registro;
    return false;
  }

  global.NEXO_ENVIO = { unaVez, altaPorId };
})(typeof window !== "undefined" ? window : globalThis);
