import { toast } from "sonner";
import { calcularRecargoPorLlegada } from "@/lib/rules/recargo-llegada";
import type { InstanteISO } from "@/lib/types";

/**
 * El aviso al marcar una llegada.
 *
 * Si fue fuera del horario de atención se dice, y **sin el monto**: es lo
 * mismo que con el retiro tarde. Quien recibe al perro en la puerta tiene
 * que saber que quedó anotado, pero el recargo lo decide Administración, y
 * un precio en esta pantalla convertiría la entrega en una negociación.
 */
export function avisarLlegada(nombre: string, llegada: InstanteISO) {
  if (calcularRecargoPorLlegada(llegada)) {
    toast.warning(`Llegó ${nombre}, fuera de horario`, {
      description: "Queda anotado para Administración.",
    });
    return;
  }
  toast.success(`Llegó ${nombre}`);
}
