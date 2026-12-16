/**
 * El recargo por llegar fuera del horario de atención.
 *
 * Es otra cosa que el retiro tarde del jardín, y no se suman. El retiro
 * tarde es del perro que vino en horario y al que pasaron a buscar después
 * del cierre: se cobra por hora. Este es del que LLEGA de noche: un monto
 * fijo según la hora, porque lo que cuesta es abrirle la puerta a esa hora,
 * no cuánto rato se quede.
 *
 * Sale de la hora REAL de llegada, nunca de la agendada: un perro con
 * reserva a las 20:00 que aparece a las 22:10 llegó a las 22:10.
 */

import { PRECIOS } from "@/lib/config/precios";
import { minutosDelDia } from "@/lib/utils/fecha";
import type { InstanteISO } from "@/lib/types";

export interface RecargoPorLlegada {
  monto: number;
  /** El tramo en que cayó, para decirlo: "22:00 a 23:00". */
  tramo: string;
}

const hora = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;

/**
 * Lo que corresponde por la hora en que llegó, o `null` si no hay recargo.
 *
 * `null` y no un recargo en cero, a propósito: la mayoría de las llegadas no
 * tienen nada que decidir, y una cola llena de ceros se deja de mirar.
 */
export function calcularRecargoPorLlegada(
  llegadaReal: InstanteISO,
): RecargoPorLlegada | null {
  const tramos = PRECIOS.llegadaFueraDeHorario;
  const horaDeLlegada = minutosDelDia(llegadaReal) / 60;

  // De atrás hacia adelante: el primero cuyo inicio ya pasó es el suyo.
  for (let i = tramos.length - 1; i >= 0; i--) {
    if (horaDeLlegada >= tramos[i].desdeHora) {
      const hasta = tramos[i + 1]?.desdeHora ?? 24;
      return {
        monto: tramos[i].monto,
        tramo: `${hora(tramos[i].desdeHora)} a ${hora(hasta)}`,
      };
    }
  }
  return null;
}
