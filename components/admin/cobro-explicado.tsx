"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DesgloseDeCobro } from "@/components/shared/desglose-de-cobro";
import { PrecioCLP } from "@/components/shared/precio";
import { cn } from "@/lib/utils";
import type { DetalleDeCobro } from "@/lib/rules/detalle-cobro";
import type { SituacionDeCobro } from "@/lib/servicios/detalle-cobros";
import type { Pago } from "@/lib/types";

const SITUACION: Record<
  SituacionDeCobro,
  { texto: string; variante: "default" | "success" | "warning" | "destructive" | "outline" }
> = {
  por_cobrar: { texto: "Por cobrar", variante: "default" },
  vencido: { texto: "Vencido", variante: "destructive" },
  pagado: { texto: "Pagado", variante: "success" },
  por_devolver: { texto: "Por devolver", variante: "warning" },
  devuelto: { texto: "Devuelto", variante: "outline" },
  perdonado: { texto: "Perdonado", variante: "outline" },
  anulado: { texto: "Anulado", variante: "outline" },
};

export function InsigniaDeSituacion({
  situacion,
}: {
  situacion: SituacionDeCobro;
}) {
  const { texto, variante } = SITUACION[situacion];
  return <Badge variant={variante}>{texto}</Badge>;
}

/**
 * Un cobro en las pantallas de Administración, que se abre para ver de
 * dónde sale: el mismo desglose que ve el dueño en Mi cuenta, con las notas
 * escritas para la casa.
 *
 * Sirve para dos cosas distintas. Antes de marcarlo cobrado, para saber qué
 * se está cobrando; y cuando el dueño escribe preguntando por un monto, para
 * contestarle mirando lo mismo que él tiene en su pantalla.
 *
 * El título y la fecha son el botón que abre; la acción (marcar cobrado) va
 * AL LADO y no adentro: un botón dentro de otro es HTML inválido, y tocar
 * "Cobrado" no puede además abrir el detalle.
 */
export function CobroExplicadoFila({
  pago,
  detalle,
  situacion,
  bajada,
  accion,
}: {
  pago: Pago;
  detalle: DetalleDeCobro;
  situacion?: SituacionDeCobro;
  /** La línea de abajo del título: cuándo se emitió, cuándo vence. */
  bajada: string;
  accion?: ReactNode;
}) {
  const [abierto, setAbierto] = useState(false);
  const idPanel = useId();

  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          aria-expanded={abierto}
          aria-controls={idPanel}
          onClick={() => setAbierto((a) => !a)}
          className="hover:bg-secondary/40 -mx-1.5 flex min-w-0 flex-1 basis-48 items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors"
        >
          <ChevronDown
            aria-hidden
            className={cn(
              "text-muted-foreground size-4 shrink-0 transition-transform",
              abierto && "rotate-180",
            )}
          />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 font-semibold text-pretty">
              {detalle.titulo}
            </span>
            <span className="text-muted-foreground block text-sm">{bajada}</span>
          </span>
          <span className="sr-only">
            {abierto ? "Ocultar el detalle" : "Ver el detalle"}
          </span>
        </button>

        {situacion && <InsigniaDeSituacion situacion={situacion} />}
        <PrecioCLP monto={pago.monto} />
        {accion}
      </div>

      {abierto && (
        <DesgloseDeCobro
          detalle={detalle}
          monto={pago.monto}
          className="bg-secondary/40 mt-2 rounded-xl p-3"
        />
      )}
    </li>
  );
}
