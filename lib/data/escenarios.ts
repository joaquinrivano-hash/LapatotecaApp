/**
 * El punto de entrada a los datos de ejemplo: elige el escenario.
 *
 * Vive aparte de los dos seeds para que ninguno tenga que importar al otro.
 */

import { generarSeed, type DatosPatoteca, type Escenario } from "@/lib/data/seed";
import { generarSeedDeCasos } from "@/lib/data/seed-casos";
import { hoyISO } from "@/lib/utils/fecha";
import type { FechaISO } from "@/lib/types";

export type { Escenario };

/** Con qué arranca la demo la primera vez. */
export const ESCENARIO_DE_LA_DEMO: Escenario = "casos";

export function generarDatos(
  escenario: Escenario,
  hoy: FechaISO = hoyISO(),
  semilla?: number,
): DatosPatoteca {
  return escenario === "casos"
    ? generarSeedDeCasos(hoy)
    : generarSeed(hoy, semilla);
}
