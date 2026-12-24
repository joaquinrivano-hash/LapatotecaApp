/**
 * Servicios spot: spa, paseos sueltos y traslados.
 *
 * Spa y paseos tienen -20% para clientes activos. Los traslados no: su precio
 * depende de la distancia y del horario, no de la relación con el cliente.
 */

import { NEGOCIO } from "@/lib/config/negocio";
import { PASEOS_POR_PACK, PRECIOS } from "@/lib/config/precios";
import {
  construirCotizacion,
  descuentoSegundoPerro,
  soloAplicables,
} from "@/lib/rules/descuentos";
import {
  formatearDuracion,
  minutosDelDia,
  minutosDesdeHHMM,
} from "@/lib/utils/fecha";
import { formatearCLP } from "@/lib/utils/moneda";
import type {
  Cotizacion,
  DuracionPaseo,
  InstanteISO,
  LineaCotizacion,
  NivelSpa,
} from "@/lib/types";

/** "6,5", con coma y a lo más un decimal: así se lee un peso o una distancia. */
const UN_DECIMAL = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 });

export type TamanoSpa = "chico" | "mediano" | "grande";

/**
 * Los tres tamaños del afiche: bajo 10 kg, de 10 a 20 kg y sobre 20 kg.
 *
 * Los 20 kg justos son medianos: el afiche dice "10 - 20 kg" y "> 20 kg".
 */
export function tamanoSpa(pesoKg: number): TamanoSpa {
  if (pesoKg < NEGOCIO.spa.pesoChicoBajoKg) return "chico";
  return pesoKg <= NEGOCIO.spa.pesoMedianoHastaKg ? "mediano" : "grande";
}

export const NOMBRE_TAMANO_SPA: Record<TamanoSpa, string> = {
  chico: "pequeño",
  mediano: "mediano",
  grande: "grande",
};

export interface EntradaSpa {
  pesoKg: number;
  /** Pelo corto o largo: es lo que decide el precio, con el tamaño. */
  nivel: NivelSpa;
  indicePerro?: number;
}

/**
 * El baño, con los precios del afiche.
 *
 * **No lleva descuento de cliente.** Los seis valores del afiche son los
 * finales: antes el 20% existía solo en el premium porque el express era un
 * precio de entrada, y ese par dejó de existir. Sigue el descuento por
 * segundo perro, que es de la casa y no del afiche.
 */
export function cotizarSpa(entrada: EntradaSpa): Cotizacion {
  const tamano = tamanoSpa(entrada.pesoKg);

  return construirCotizacion(
    [
      {
        concepto: `Baño ${NOMBRE_PELO[entrada.nivel]}`,
        detalle: `Perro ${NOMBRE_TAMANO_SPA[tamano]} (${UN_DECIMAL.format(entrada.pesoKg)} kg)`,
        monto: PRECIOS.spa[entrada.nivel][tamano],
      },
    ],
    soloAplicables([descuentoSegundoPerro(entrada.indicePerro)]),
  );
}

export const NOMBRE_PELO: Record<NivelSpa, string> = {
  peloCorto: "pelo corto",
  peloLargo: "pelo largo",
};

export interface EntradaPaseo {
  duracionMin: DuracionPaseo;
  /** Cuántos se compran de una vez. Por omisión, uno. */
  cantidad?: number;
  indicePerro?: number;
}

/**
 * Los paseos se compran por cantidad y el equipo los reparte durante la
 * estadía: el dueño no elige el día y la hora de cada uno, porque el paseo
 * se hace cuando el perro está acá y cuando el día lo permite.
 *
 * **Cada tres sale la promo del flyer**, y por eso el cálculo no es una
 * multiplicación: cinco paseos son un pack de tres más dos sueltos. El
 * ahorro va en su propia línea porque es lo que hace comprar tres en vez
 * de uno, y en un total no se ve.
 *
 * Los precios del flyer son los finales, así que no llevan descuento de
 * cliente. Sigue el de segundo perro, que es de la casa.
 */
export function cotizarPaseo(entrada: EntradaPaseo): Cotizacion {
  const cantidad = Math.max(1, Math.round(entrada.cantidad ?? 1));
  return construirCotizacion(
    lineasDePaseos(cantidad, entrada.duracionMin),
    soloAplicables([descuentoSegundoPerro(entrada.indicePerro)]),
  );
}

/**
 * Las líneas de N paseos de una duración: los packs de tres a precio de
 * promo y el resto sueltos.
 *
 * La usan el paseo suelto y el hotel, porque el folleto no distingue: tres
 * paseos de media hora son $10.000 los pida quien los pida. Antes el hotel
 * multiplicaba, y tres paseos durante la estadía salían $12.000.
 */
export function lineasDePaseos(
  cantidad: number,
  duracionMin: DuracionPaseo,
): LineaCotizacion[] {
  const packs = Math.floor(cantidad / PASEOS_POR_PACK);
  const sueltos = cantidad % PASEOS_POR_PACK;
  const suelto = PRECIOS.paseo[duracionMin];
  const lineas: LineaCotizacion[] = [];

  if (sueltos > 0) {
    lineas.push({
      concepto: sueltos === 1 ? "Paseo" : `${sueltos} paseos`,
      detalle: formatearDuracion(duracionMin),
      monto: sueltos * suelto,
    });
  }
  if (packs > 0) {
    const porPack = PRECIOS.paseoPack3[duracionMin];
    lineas.push({
      concepto:
        packs === 1
          ? `Promo ${PASEOS_POR_PACK} paseos`
          : `${packs} packs de ${PASEOS_POR_PACK} paseos`,
      detalle: `${formatearDuracion(duracionMin)} · ahorras ${formatearCLP(
        packs * (PASEOS_POR_PACK * suelto - porPack),
      )}`,
      monto: packs * porPack,
    });
  }
  return lineas;
}

/** Horario punta según los tramos configurados, en hora de Santiago. */
export function esHorarioPunta(instante: InstanteISO): boolean {
  const minutos = minutosDelDia(instante);
  return NEGOCIO.traslado.horariosPunta.some(
    ({ desde, hasta }) =>
      minutos >= minutosDesdeHHMM(desde) && minutos < minutosDesdeHHMM(hasta),
  );
}

export interface EntradaTraslado {
  km: number;
  fechaHora: InstanteISO;
  /** Ida y vuelta: la misma distancia dos veces. */
  conRegreso?: boolean;
}

/**
 * Traslado: se cobra por kilómetro, con una tarifa en horario normal y otra
 * en punta, tal como el afiche. No hay tramos ni tope de distancia.
 *
 * El afiche dice "por distancia recorrida según Waze": los kilómetros de
 * verdad se saben el día del viaje, así que esto es la estimación con la
 * distancia que la app midió o que el dueño escribió. El valor final lo
 * confirma la casa, como en todos los servicios.
 *
 * Ida y vuelta son DOS viajes de la misma distancia, así que son dos veces
 * el precio. El horario se mira una sola vez, el de la hora agendada: la
 * vuelta podría caer en otra banda, pero de esa hora no sabemos nada todavía
 * y adivinarla sería cobrar por un supuesto.
 *
 * El afiche no define un mínimo, así que la app tampoco cobra uno: un viaje
 * de un kilómetro vale un kilómetro.
 */
export function cotizarTraslado(entrada: EntradaTraslado): Cotizacion {
  const enPunta = esHorarioPunta(entrada.fechaHora);
  const porKm = enPunta
    ? PRECIOS.traslado.porKm.punta
    : PRECIOS.traslado.porKm.normal;
  const km = Math.max(0, entrada.km);
  const viajes = entrada.conRegreso ? 2 : 1;

  const distancia = `${UN_DECIMAL.format(km)} km`;
  const tarifa = `${formatearCLP(porKm)} por km en horario ${enPunta ? "punta" : "normal"}`;

  return construirCotizacion([
    {
      concepto: entrada.conRegreso ? "Traslado ida y vuelta" : "Traslado",
      detalle: entrada.conRegreso
        ? `${distancia} · ${tarifa} · 2 viajes`
        : `${distancia} · ${tarifa}`,
      // Montos enteros: 4,27 km a $1.500 no puede dejar un cobro con
      // decimales.
      monto: Math.round(km * porKm) * viajes,
    },
  ]);
}
