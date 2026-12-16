/**
 * Precio del hotel.
 *
 * Se cobra por bloques de 24 horas ($24.000). El check-out tiene 2 horas de
 * tolerancia: pasada esa gracia, cada hora INICIADA cuesta $1.000. Las horas
 * extra nunca llegan a costar más que un bloque nuevo (22 < 24), así que
 * alargarse siempre sale más barato que reservar un día de más.
 */

import { NEGOCIO } from "@/lib/config/negocio";
import { DESCUENTOS, PRECIOS } from "@/lib/config/precios";
import { lineasDePaseos } from "@/lib/rules/servicios";
import {
  construirCotizacion,
  descuentoSegundoPerro,
  soloAplicables,
  type DescuentoSolicitado,
} from "@/lib/rules/descuentos";
import { horasEntre } from "@/lib/utils/fecha";
import { redondearCLP } from "@/lib/utils/moneda";
import type {
  Cotizacion,
  InstanteISO,
  LineaCotizacion,
  Pago,
  ReservaHotel,
} from "@/lib/types";

export interface EntradaPrecioHotel {
  inicio: InstanteISO;
  /** Programado al cotizar, real al cerrar la estadía. */
  fin: InstanteISO;
  /** Paseos de media hora. Cada tres, la promo del folleto. */
  paseosContratados?: number;
  /** Paseos de 15 minutos, con la misma promo. */
  paseosCortosContratados?: number;
  /** Posición del perro en la reserva del dueño: 0 = primero, sin descuento. */
  indicePerro?: number;
}

export interface DesgloseEstadiaHotel {
  horasTotales: number;
  /** Bloques de 24 h cobrados. Toda estadía paga al menos uno. */
  bloques: number;
  /** Horas que sobran por encima de los bloques cobrados. */
  horasSobrantes: number;
  /** Horas efectivamente cobradas, ya descontada la tolerancia. */
  horasExtraCobradas: number;
}

/**
 * Cuántos bloques y horas extra tiene una estadía, sin mirar precios.
 *
 * El mínimo es un bloque: dejar al perro tres horas es una noche de hotel, no
 * tres horas sueltas. El cobro por hora existe solo para el que se pasa de un
 * bloque ya empezado, y por eso las horas sobrantes se miden contra los
 * bloques COBRADOS, no contra la división entera.
 */
export function desglosarEstadiaHotel(
  inicio: InstanteISO,
  fin: InstanteISO,
): DesgloseEstadiaHotel {
  const horasTotales = Math.max(0, horasEntre(inicio, fin));

  if (horasTotales <= 0) {
    return {
      horasTotales: 0,
      bloques: 0,
      horasSobrantes: 0,
      horasExtraCobradas: 0,
    };
  }

  const bloques = Math.max(
    1,
    Math.floor(horasTotales / NEGOCIO.hotel.horasPorBloque),
  );
  const horasSobrantes = Math.max(
    0,
    horasTotales - bloques * NEGOCIO.hotel.horasPorBloque,
  );

  const excedente = horasSobrantes - NEGOCIO.hotel.horasToleranciaCheckout;
  const horasExtraCobradas = excedente > 0 ? Math.ceil(excedente) : 0;

  return { horasTotales, bloques, horasSobrantes, horasExtraCobradas };
}

/**
 * Descuento por duración. Son tramos EXCLUYENTES: el de 14 noches reemplaza al
 * de 7, no se suman entre sí.
 *
 * Los umbrales son INCLUSIVOS: el folleto dice "desde 7 noches", así que 7
 * noches justas ya llevan el 10%.
 */
export function descuentoPorDuracion(
  bloques: number,
): DescuentoSolicitado | null {
  if (bloques >= NEGOCIO.hotel.nochesParaDescuento15) {
    return {
      concepto: conceptoDeDuracion(NEGOCIO.hotel.nochesParaDescuento15),
      porcentaje: DESCUENTOS.hotelDesde14Noches,
    };
  }
  if (bloques >= NEGOCIO.hotel.nochesParaDescuento10) {
    return {
      concepto: conceptoDeDuracion(NEGOCIO.hotel.nochesParaDescuento10),
      porcentaje: DESCUENTOS.hotelDesde7Noches,
    };
  }
  return null;
}

/** El nombre del descuento por duración: por él se lo reconoce guardado. */
function conceptoDeDuracion(noches: number): string {
  return `Desde ${noches} noches`;
}

/**
 * Si un descuento de un desglose guardado es el de duración.
 *
 * Se reconoce por la forma del nombre y no por los umbrales de hoy: si algún
 * día "desde 7 noches" pasa a ser "desde 5", una reserva guardada con el
 * nombre viejo tiene que seguir reconociéndose, o al retiro llevaría los dos.
 */
function esDescuentoDeDuracion(concepto: string): boolean {
  return /^Desde \d+ noches$/.test(concepto);
}

/** Las líneas de una estadía y sus noches: lo que sale de las horas. */
function lineasDeHotel(entrada: Omit<EntradaPrecioHotel, "indicePerro">): {
  lineas: LineaCotizacion[];
  bloques: number;
} {
  const { bloques, horasExtraCobradas } = desglosarEstadiaHotel(
    entrada.inicio,
    entrada.fin,
  );

  const lineas: LineaCotizacion[] = [];

  if (bloques > 0) {
    lineas.push({
      concepto: "Alojamiento",
      detalle: `${bloques} ${bloques === 1 ? "noche" : "noches"} de 24 h`,
      monto: bloques * PRECIOS.hotel.bloque24h,
    });
  }

  if (horasExtraCobradas > 0) {
    lineas.push({
      concepto: "Horas adicionales",
      detalle: `${horasExtraCobradas} h después de la tolerancia de ${NEGOCIO.hotel.horasToleranciaCheckout} h`,
      monto: horasExtraCobradas * PRECIOS.hotel.horaExtra,
    });
  }

  // Las dos duraciones van en líneas separadas: juntas en una sola, "3
  // paseos $11.000" no se puede comprobar mirándolo. Y cada tres entra la
  // promo del folleto, en su propia línea, igual que el paseo suelto.
  lineas.push(
    ...lineasDePaseos(entrada.paseosCortosContratados ?? 0, 15),
    ...lineasDePaseos(entrada.paseosContratados ?? 0, 30),
  );

  return { lineas, bloques };
}

export function calcularPrecioHotel(entrada: EntradaPrecioHotel): Cotizacion {
  const { lineas, bloques } = lineasDeHotel(entrada);

  // El plan de jardín ya no descuenta el hotel: el folleto no lo da, y la
  // dueña lo confirmó el 11-11-2026.
  const cotizacion = construirCotizacion(
    lineas,
    soloAplicables([
      descuentoPorDuracion(bloques),
      descuentoSegundoPerro(entrada.indicePerro),
    ]),
  );

  return { ...cotizacion, abono: calcularAbono(cotizacion.total) };
}

/** La fracción del total que se paga al reservar. */
export function calcularAbono(total: number): number {
  return redondearCLP(total * NEGOCIO.hotel.fraccionAbono);
}

/* ── El retiro: la estadía con sus horas de verdad ─────────────────── */

/**
 * Vuelve a cotizar una estadía con otras horas, **conservando lo que se
 * acordó al reservar**.
 *
 * Es lo que hace el retiro, y también corregir una hora. De las horas sale
 * lo que se recalcula: las noches, las horas adicionales y el descuento por
 * duración —quien reservó seis noches y se quedó siete se lo ganó, y al
 * revés lo pierde—. Lo demás no cambia:
 *
 *   · Los **otros descuentos**, que en la práctica es el de segundo perro.
 *     Se decide al reservar, mirando quién más viene ese día, y al retiro ya
 *     no hay cómo saber cuál de los dos era el segundo. Cotizar de cero acá
 *     se lo quitaba.
 *   · El **abono**. Es el 50% de lo que se cotizó AL RESERVAR, que es lo que
 *     se le cobró al dueño; no el 50% de lo que terminó costando. La primera
 *     versión lo recalculaba, y el saldo salía contra un abono que nadie
 *     había pagado.
 *
 * El orden de la cascada se mantiene: duración primero, después el resto.
 * Y es repetible: cotizar dos veces con las mismas horas da lo mismo, que es
 * lo que deja corregir una hora las veces que haga falta.
 */
export function recotizarHotel(
  anterior: Cotizacion,
  entrada: Omit<EntradaPrecioHotel, "indicePerro">,
): Cotizacion {
  const { lineas, bloques } = lineasDeHotel(entrada);

  const acordados = anterior.descuentos
    .filter((d) => !esDescuentoDeDuracion(d.concepto))
    .map(({ concepto, porcentaje }) => ({ concepto, porcentaje }));

  const cotizacion = construirCotizacion(lineas, [
    ...soloAplicables([descuentoPorDuracion(bloques)]),
    ...acordados,
  ]);

  return anterior.abono === undefined
    ? cotizacion
    : { ...cotizacion, abono: anterior.abono };
}

/**
 * Lo que vale una estadía según cuándo se fue el perro.
 *
 * La usan el retiro y la cola de saldos, y por eso recibe la reserva entera:
 * cuando cada uno armaba su entrada, los dos se olvidaron de los paseos de
 * 15 minutos.
 */
export function cotizarSalidaHotel(
  reserva: Pick<
    ReservaHotel,
    | "cotizacion"
    | "inicioProgramado"
    | "inicioReal"
    | "paseosContratados"
    | "paseosCortosContratados"
  >,
  fin: InstanteISO,
): Cotizacion {
  return recotizarHotel(reserva.cotizacion, {
    inicio: reserva.inicioReal ?? reserva.inicioProgramado,
    fin,
    paseosContratados: reserva.paseosContratados,
    paseosCortosContratados: reserva.paseosCortosContratados,
  });
}

/**
 * Lo que ya se le cobró al dueño como abono de esta reserva.
 *
 * La fuente es **el cobro**, no la cotización: el abono existe en `pagos`
 * desde que se reservó, con el monto que el dueño vio y transfirió, y nada
 * de lo que pase después con la estadía lo cambia. La cotización guardada sí
 * cambia —el retiro la vuelve a escribir—, y durante un tiempo eso incluyó
 * su `abono`: las estadías cerradas antes de este arreglo lo tienen pisado
 * con la mitad del total REAL. Leyendo el cobro, esas también salen bien.
 *
 * Cuenta el abono pagado **y el que sigue pendiente**: ese cobro se debe por
 * su cuenta, así que restarlo del saldo es lo que evita cobrarlo dos veces.
 * El reembolsado no cuenta: esa plata volvió, o está por volver.
 *
 * Si no se ve ningún cobro de abono se toma el de la cotización, que ya no
 * se pisa. No es un caso raro: el cuidador no ve los abonos —la base le
 * muestra solo los cobros de su turno—, y el aviso que recibe al marcar la
 * salida se calcula con lo que tiene a la vista.
 */
export function abonoCobrado(
  reserva: Pick<ReservaHotel, "id" | "cotizacion">,
  pagos: readonly Pago[],
): number {
  const abonos = pagos.filter(
    (p) => p.concepto === "abono_hotel" && p.referenciaId === reserva.id,
  );
  if (abonos.length === 0) return reserva.cotizacion.abono ?? 0;

  return abonos
    .filter((p) => p.estado !== "reembolsado")
    .reduce((suma, p) => suma + p.monto, 0);
}

/**
 * Lo que falta por cobrar: el total real menos el abono ya cobrado.
 *
 * Nunca es negativo. Si el perro se fue antes y el abono cubre más que la
 * estadía, acá no nace una devolución. La dueña lo dio por cerrado el
 * 16-12-2026: el abono es la mitad y el resto se paga al retiro, así que
 * solo pasa si el perro se va antes de la mitad de lo reservado.
 */
export function saldoHotel(totalReal: number, abono: number): number {
  return Math.max(0, totalReal - abono);
}

export interface ResultadoDevolucion {
  devuelve: boolean;
  monto: number;
  horasDeAviso: number;
  motivo: string;
}

/**
 * Cancelación: con 48 horas o más de aviso se devuelve el abono completo.
 * Con menos, no se devuelve nada.
 */
export function calcularDevolucion(
  inicioReserva: InstanteISO,
  momentoCancelacion: InstanteISO,
  abonoPagado: number,
): ResultadoDevolucion {
  const horasDeAviso = horasEntre(momentoCancelacion, inicioReserva);
  const minimo = NEGOCIO.hotel.horasParaDevolucion;

  if (horasDeAviso >= minimo) {
    return {
      devuelve: true,
      monto: abonoPagado,
      horasDeAviso,
      motivo: `Cancelada con ${Math.floor(horasDeAviso)} h de aviso: se devuelve el abono completo.`,
    };
  }

  return {
    devuelve: false,
    monto: 0,
    horasDeAviso,
    motivo:
      horasDeAviso < 0
        ? "La estadía ya había empezado: el abono no se devuelve."
        : `Cancelada con ${Math.floor(horasDeAviso)} h de aviso, menos de las ${minimo} h requeridas: el abono no se devuelve.`,
  };
}
