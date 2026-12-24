"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CobroExplicadoFila } from "@/components/admin/cobro-explicado";
import { PrecioCLP } from "@/components/shared/precio";
import { useConsulta } from "@/lib/hooks/use-consulta";
import { cargarCobrosDeCliente } from "@/lib/servicios/detalle-cobros";
import { formatearFecha } from "@/lib/utils/fecha";

/** Cuántos se muestran antes de pedir el resto. */
const A_LA_VISTA = 6;

/**
 * Los cobros de un cliente, en su ficha: todo lo que se le cobró, del más
 * nuevo al más viejo, y cada uno se abre para ver de dónde sale.
 *
 * Pagos muestra lo que está POR COBRAR, agrupado por dueño. Esto es lo
 * otro: la historia de una persona —lo pagado, lo devuelto, lo perdonado—,
 * que es lo que hay que mirar cuando escribe preguntando por un cobro. Por
 * eso van también los que quedaron en cero: para la casa son la constancia
 * de que se decidió no cobrar.
 *
 * Parte con unos pocos a la vista: un cliente de plan tiene decenas, y la
 * ficha es además donde se editan sus perros.
 */
export function CobrosDeCliente({
  clienteId,
  hoy,
}: {
  clienteId: string;
  hoy: string;
}) {
  const [todos, setTodos] = useState(false);
  const cobros = useConsulta(
    (repo) => cargarCobrosDeCliente(repo, clienteId, hoy),
    [clienteId, hoy],
  );

  if (cobros.cargando && !cobros.datos) return <Skeleton className="h-24" />;

  const lista = cobros.datos ?? [];
  const porCobrar = lista
    .filter((c) => c.situacion === "por_cobrar" || c.situacion === "vencido")
    .reduce((suma, c) => suma + c.pago.monto, 0);
  const visibles = todos ? lista : lista.slice(0, A_LA_VISTA);

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display font-bold">
          Sus cobros
          <span className="text-muted-foreground ml-2 text-sm font-normal">
            {lista.length}
          </span>
        </h3>
        {porCobrar > 0 && (
          <span className="text-sm">
            Por cobrar <PrecioCLP monto={porCobrar} tamano="sm" />
          </span>
        )}
      </div>

      {lista.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Todavía no se le ha cobrado nada.
        </p>
      ) : (
        <>
          <p className="text-muted-foreground text-sm">
            Toca un cobro para ver de dónde sale.
          </p>
          <ul className="divide-border/60 divide-y">
            {visibles.map(({ pago, detalle, situacion }) => (
              <CobroExplicadoFila
                key={pago.id}
                pago={pago}
                detalle={detalle}
                situacion={situacion}
                bajada={`Emitido el ${formatearFecha(pago.emitidoEn)}`}
              />
            ))}
          </ul>
          {lista.length > A_LA_VISTA && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setTodos((v) => !v)}
            >
              {todos ? "Ver menos" : `Ver los ${lista.length} cobros`}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
