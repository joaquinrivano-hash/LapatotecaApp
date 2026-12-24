/**
 * Lo que hace falta para explicar los cobros de un cliente.
 *
 * El detalle de un cobro no se guarda: se arma juntándolo con lo que lo
 * originó (`lib/rules/detalle-cobro.ts`). Esto trae todo eso de una vez,
 * para las pantallas de Administración que muestran cobros de un cliente
 * que no es el de la sesión.
 */

import type { RepositorioPatoteca } from "@/lib/repo";
import {
  detalleDeCobro,
  estaAnulado,
  type ContextoDeCobros,
  type DetalleDeCobro,
} from "@/lib/rules/detalle-cobro";
import { estaVencido } from "@/lib/servicios/cobranza";
import type { FechaISO, ID, Pago } from "@/lib/types";

/**
 * Las compras y las cuentas del mes solo sirven para el desglose, así que
 * si fallan el cobro se explica igual, sin sus líneas: una pantalla de
 * cobranza no se cae por el detalle de una boleta.
 */
export async function cargarContextoDeCobros(
  repo: RepositorioPatoteca,
  clienteId: ID,
): Promise<ContextoDeCobros> {
  const [perros, estadias, reservas, servicios, planes, pagos, ordenes, cuentas] =
    await Promise.all([
      repo.perros.porCliente(clienteId),
      repo.estadiasJardin.porCliente(clienteId),
      repo.reservasHotel.porCliente(clienteId),
      repo.servicios.porCliente(clienteId),
      repo.planes.porCliente(clienteId),
      repo.pagos.porCliente(clienteId),
      repo.ordenes.porCliente(clienteId).catch(() => []),
      repo.cuentasMensuales.porCliente(clienteId).catch(() => []),
    ]);
  return { perros, estadias, reservas, servicios, planes, pagos, ordenes, cuentas };
}

/** En qué quedó un cobro, dicho para quien lleva la cobranza. */
export type SituacionDeCobro =
  | "por_cobrar"
  | "vencido"
  | "pagado"
  | "por_devolver"
  | "devuelto"
  | "perdonado"
  | "anulado";

export function situacionDeCobro(pago: Pago, hoy: FechaISO): SituacionDeCobro {
  if (pago.estado === "pagado") return "pagado";
  if (pago.estado === "reembolsado") {
    // En cero es la constancia de algo que no se cobró: un recargo que se
    // perdonó, o un cobro que se anuló antes de pagarse.
    if (estaAnulado(pago)) {
      return pago.concepto.startsWith("recargo_") ? "perdonado" : "anulado";
    }
    return pago.devolucionTransferidaEn ? "devuelto" : "por_devolver";
  }
  return pago.estado === "vencido" || estaVencido(pago, hoy)
    ? "vencido"
    : "por_cobrar";
}

export interface CobroExplicado {
  pago: Pago;
  detalle: DetalleDeCobro;
  situacion: SituacionDeCobro;
}

/**
 * Todos los cobros de un cliente, del más nuevo al más viejo, cada uno con
 * su detalle escrito para Administración.
 *
 * Van TODOS, también los anulados y los perdonados: al dueño no se le
 * muestra un cobro en cero, pero para la casa es justamente la constancia
 * de que se decidió no cobrar.
 */
export async function cargarCobrosDeCliente(
  repo: RepositorioPatoteca,
  clienteId: ID,
  hoy: FechaISO,
): Promise<CobroExplicado[]> {
  const contexto = await cargarContextoDeCobros(repo, clienteId);
  return [...contexto.pagos]
    .sort((a, b) => b.emitidoEn.localeCompare(a.emitidoEn))
    .map((pago) => ({
      pago,
      detalle: detalleDeCobro(pago, contexto, "casa"),
      situacion: situacionDeCobro(pago, hoy),
    }));
}
