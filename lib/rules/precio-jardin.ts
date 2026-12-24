/**
 * Precio del jardín.
 *
 * Día suelto: tres tramos por tiempo (menos de 4 h, entre 4 y 8 h, más de
 * 8 h). Si el perro viene con plan, la jornada ya está pagada y solo consume
 * un día del pack.
 *
 * El retiro tarde depende de con qué vino: el plan cubre el horario del
 * jardín y paga por bloque desde el cierre; el día suelto alcanza hasta el
 * fin de la atención. Pasada esa hora cuesta lo mismo para todos. Ver
 * `calcularRecargoFueraDeHorario`.
 */

import { NEGOCIO } from "@/lib/config/negocio";
import { PRECIOS } from "@/lib/config/precios";
import {
  construirCotizacion,
  descuentoSegundoPerro,
  soloAplicables,
} from "@/lib/rules/descuentos";
import {
  fechaISO,
  formatearHora,
  horasEntre,
  instanteEn,
  minutosEntre,
} from "@/lib/utils/fecha";
import type {
  Cotizacion,
  InstanteISO,
  LineaCotizacion,
  OrigenEstadia,
} from "@/lib/types";

export interface EntradaPrecioJardin {
  inicio: InstanteISO;
  /** Programado al cotizar, real al cerrar la jornada. */
  fin: InstanteISO;
  origen: OrigenEstadia;
  /** Posición del perro en la reserva del dueño: 0 = primero, sin descuento. */
  indicePerro?: number;
  /**
   * La hora de retiro es una ESTIMACIÓN: el perro sigue en la casa.
   *
   * El recargo sale del retiro real, y uno que todavía no ocurre no tiene
   * recargo. Sin esto, el perro que entra sin reserva a las 20:48 con retiro
   * estimado a las 22:00 nacía con "3 h fuera de horario" por una hora que
   * alguien eligió de una lista.
   */
  retiroEstimado?: boolean;
}

/** El nombre de la línea del recargo: por él se la reconoce en un desglose. */
export const CONCEPTO_FUERA_DE_HORARIO = "Fuera de horario";

export type TipoJornada = "corta" | "media" | "larga";

/**
 * Tres tramos por tiempo, según el folleto:
 *   menos de 4 h            → corta
 *   entre 4 y 8 h inclusive → media
 *   más de 8 h              → larga
 */
export function clasificarJornada(
  inicio: InstanteISO,
  fin: InstanteISO,
): TipoJornada {
  const horas = Math.max(0, horasEntre(inicio, fin));
  if (horas < NEGOCIO.jardin.horasJornadaCorta) return "corta";
  if (horas <= NEGOCIO.jardin.horasJornadaMedia) return "media";
  return "larga";
}

const PRECIO_JORNADA: Record<TipoJornada, number> = {
  corta: PRECIOS.jardin.jornadaCorta,
  media: PRECIOS.jardin.jornadaMedia,
  larga: PRECIOS.jardin.jornadaLarga,
};

const DETALLE_JORNADA: Record<TipoJornada, string> = {
  corta: `Menos de ${NEGOCIO.jardin.horasJornadaCorta} h`,
  media: `Entre ${NEGOCIO.jardin.horasJornadaCorta} y ${NEGOCIO.jardin.horasJornadaMedia} h`,
  larga: `Más de ${NEGOCIO.jardin.horasJornadaMedia} h`,
};

export interface RecargoFueraDeHorario {
  monto: number;
  /** Minutos después de la hora desde la que corre el atraso (ver `desde`). */
  minutosDeAtraso: number;
  /**
   * Desde qué hora corre el atraso: "19:00" con plan, "21:00" en el día
   * suelto y el día de prueba. Es lo que se le dice al cuidador.
   */
  desde: string;
  /** Con plan: bloques de 30 minutos entre el cierre y el fin de la atención. */
  bloques: number;
  /** Si además se pasó del fin de la atención, que tiene su cargo fijo. */
  despuesDeAtencion: boolean;
}

const enPunto = (hora: number) => `${String(hora).padStart(2, "0")}:00`;

const SIN_RECARGO = (desde: string): RecargoFueraDeHorario => ({
  monto: 0,
  minutosDeAtraso: 0,
  desde,
  bloques: 0,
  despuesDeAtencion: false,
});

/**
 * Recargo por retiro tarde, desde la salida REAL. Lo definió la dueña el
 * 11-11-2026 y lo confirmó el 16-12:
 *
 * - **Con plan**: entre el cierre del jardín (19:00) y el fin de la
 *   atención (21:00), $500 por cada bloque de 30 minutos o fracción.
 *   Pasadas las 21:00 se suman $5.000 fijos.
 * - **Día suelto y día de prueba**: entre las 19:00 y las 21:00 no hay
 *   recargo. Pasadas las 21:00, los mismos $5.000.
 *
 * Por qué distinto: el plan sale más barato por día y lo que cubre es el
 * horario del jardín; el día suelto se paga a precio completo y alcanza
 * hasta el fin de la atención. Pasadas las 21:00 ya no se entrega ni se
 * retira, así que cuesta lo mismo para todos.
 *
 * Nunca se cobra solo: queda calculado para que Administración lo cobre o
 * lo perdone. Por eso no hay minutos de gracia: un minuto de más no le
 * llega a nadie sin que alguien lo decida.
 *
 * **Es del perro que vino en horario.** El que llegó cuando el jardín ya
 * había cerrado no se "pasó" de nada: paga las horas que estuvo, como un
 * día suelto, y si llegó de noche, el recargo por llegada
 * (`recargo-llegada.ts`).
 */
export function calcularRecargoFueraDeHorario(
  inicio: InstanteISO,
  finReal: InstanteISO,
  origen: OrigenEstadia,
): RecargoFueraDeHorario {
  const dia = fechaISO(inicio);
  const { horaCierre, horaFinAtencion, minutosBloqueRecargo, minutosGracia } =
    NEGOCIO.jardin;
  const cierre = instanteEn(dia, horaCierre * 60);
  const desde = enPunto(origen === "plan" ? horaCierre : horaFinAtencion);

  if (minutosEntre(cierre, inicio) >= 0) return SIN_RECARGO(desde);

  const pasadoDelCierre = minutosEntre(cierre, finReal);
  const pasadoDeAtencion = minutosEntre(
    instanteEn(dia, horaFinAtencion * 60),
    finReal,
  );
  const despuesDeAtencion = pasadoDeAtencion > minutosGracia;
  const fijo = despuesDeAtencion ? PRECIOS.jardin.recargoDespuesDeAtencion : 0;

  if (origen === "plan") {
    if (pasadoDelCierre <= minutosGracia) return SIN_RECARGO(desde);
    // Los bloques se cuentan solo hasta el fin de la atención: de ahí en
    // adelante manda el cargo fijo, no más bloques.
    const bloques = Math.ceil(
      Math.min(pasadoDelCierre, (horaFinAtencion - horaCierre) * 60) /
        minutosBloqueRecargo,
    );
    return {
      monto: bloques * PRECIOS.jardin.recargoPlanPorBloque + fijo,
      minutosDeAtraso: pasadoDelCierre,
      desde,
      bloques,
      despuesDeAtencion,
    };
  }

  if (!despuesDeAtencion) return SIN_RECARGO(desde);
  return {
    monto: fijo,
    minutosDeAtraso: pasadoDeAtencion,
    desde,
    bloques: 0,
    despuesDeAtencion,
  };
}

/** Las líneas de una jornada: el día y, si corresponde, el retiro tarde. */
function lineasDeJardin(entrada: EntradaPrecioJardin): LineaCotizacion[] {
  const lineas: LineaCotizacion[] = [];
  const jornada = clasificarJornada(entrada.inicio, entrada.fin);

  if (entrada.origen === "dia_de_prueba") {
    lineas.push({
      concepto: "Día de prueba",
      detalle: "Evaluación previa a la primera reserva",
      monto: PRECIOS.diaDePrueba,
    });
  } else if (entrada.origen === "plan") {
    lineas.push({
      concepto: "Jardín con plan",
      detalle: "Consume 1 día del pack",
      monto: 0,
    });
  } else {
    lineas.push({
      concepto: "Jardín día suelto",
      detalle: DETALLE_JORNADA[jornada],
      monto: PRECIO_JORNADA[jornada],
    });
  }

  if (entrada.retiroEstimado) return lineas;

  const recargo = calcularRecargoFueraDeHorario(
    entrada.inicio,
    entrada.fin,
    entrada.origen,
  );
  if (recargo.monto > 0) {
    lineas.push({
      concepto: CONCEPTO_FUERA_DE_HORARIO,
      detalle: `Retiro a las ${formatearHora(entrada.fin)}`,
      monto: recargo.monto,
    });
  }

  return lineas;
}

export function calcularPrecioJardin(
  entrada: EntradaPrecioJardin,
): Cotizacion {
  return construirCotizacion(
    lineasDeJardin(entrada),
    soloAplicables([descuentoSegundoPerro(entrada.indicePerro)]),
  );
}

/** Los descuentos de un desglose, como se piden para volver a aplicarlos. */
function descuentosDe(cotizacion: Cotizacion | undefined) {
  return (cotizacion?.descuentos ?? []).map(({ concepto, porcentaje }) => ({
    concepto,
    porcentaje,
  }));
}

/**
 * Vuelve a cotizar una jornada con otras horas, **conservando los descuentos
 * que ya tenía**.
 *
 * Es lo que hace el retiro, y también corregir una hora: cambian las horas,
 * y con ellas el tramo y el recargo. Lo que no cambia es a quién se le
 * prometió qué. Cotizar de cero acá perdía el descuento de segundo perro: se
 * decide al agendar, mirando quién más viene ese día, y a la hora del retiro
 * ya no hay cómo saber cuál de los dos era el segundo.
 */
export function recotizarJardin(
  anterior: Cotizacion | undefined,
  entrada: Omit<EntradaPrecioJardin, "indicePerro">,
): Cotizacion {
  return construirCotizacion(lineasDeJardin(entrada), descuentosDe(anterior));
}

/**
 * Lo que vale el DÍA, sin el retiro tarde.
 *
 * El desglose de una jornada cerrada trae las dos cosas, pero se cobran por
 * caminos distintos: el día se emite, y el recargo espera a que
 * Administración decida si lo cobra o lo perdona. Emitir el total entero era
 * cobrar el recargo sin que nadie lo decidiera — y, si después alguien lo
 * decidía, cobrarlo dos veces.
 */
export function totalDelDiaSinRecargo(cotizacion: Cotizacion): number {
  return cotizacionDelDiaSinRecargo(cotizacion).total;
}

/**
 * El desglose del día sin la línea del retiro tarde, con sus descuentos
 * vueltos a aplicar. Es lo que se le muestra al dueño en el cobro del día:
 * el retiro tarde, si se cobró, es otro cobro y tiene su propio detalle.
 */
export function cotizacionDelDiaSinRecargo(cotizacion: Cotizacion): Cotizacion {
  const delDia = cotizacion.lineas.filter(
    (linea) => linea.concepto !== CONCEPTO_FUERA_DE_HORARIO,
  );
  if (delDia.length === cotizacion.lineas.length) return cotizacion;
  return construirCotizacion(delDia, descuentosDe(cotizacion));
}

/* ── Cancelar un día ───────────────────────────────────────────────── */

export interface DevolucionJardin {
  devuelve: boolean;
  /** Horas que faltaban para la llegada. Negativo si el día ya empezó. */
  horasDeAviso: number;
  motivo: string;
}

/**
 * Cancelar un día de jardín.
 *
 * Misma forma que el hotel y el día de prueba —un corte en horas y después
 * no se devuelve nada—, con el corte del día de prueba y no el del hotel: es
 * un solo día. Pedir 48 horas de aviso para cancelar una jornada suelta
 * dejaría sin salida a cualquiera que se enferme la noche antes.
 *
 * Pasado el corte el día se pierde, y no por castigar: el cupo quedó tomado
 * y a esa altura ya no se alcanza a revender.
 */
export function calcularDevolucionJardin(
  inicioProgramado: InstanteISO,
  momentoCancelacion: InstanteISO,
): DevolucionJardin {
  return devolucionJardinConAviso(
    horasEntre(momentoCancelacion, inicioProgramado),
  );
}

/**
 * La misma regla, dado el aviso en horas.
 *
 * En la nube esas horas las mide la base con su reloj —el del navegador se
 * puede atrasar a mano—, y la pantalla explica lo que la base decidió.
 */
export function devolucionJardinConAviso(
  horasDeAviso: number,
): DevolucionJardin {
  const minimo = NEGOCIO.jardin.horasParaCancelarSinCosto;

  if (horasDeAviso >= minimo) {
    return {
      devuelve: true,
      horasDeAviso,
      motivo: `Cancelado con ${Math.floor(horasDeAviso)} h de aviso: no se cobra.`,
    };
  }

  return {
    devuelve: false,
    horasDeAviso,
    motivo:
      horasDeAviso < 0
        ? "El día ya empezó: se cobra completo."
        : `Cancelado con ${Math.floor(horasDeAviso)} h de aviso, menos de las ${minimo} necesarias: se cobra completo.`,
  };
}
