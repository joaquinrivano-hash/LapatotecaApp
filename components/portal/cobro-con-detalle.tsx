"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { DesgloseDeCobro } from "@/components/shared/desglose-de-cobro";
import { PrecioCLP } from "@/components/shared/precio";
import { cn } from "@/lib/utils";
import { formatearFecha } from "@/lib/utils/fecha";
import type { DetalleDeCobro } from "@/lib/rules/detalle-cobro";
import type { Pago } from "@/lib/types";

/**
 * Un cobro de Mi cuenta, que se abre para mostrar de dónde sale.
 *
 * Cerrado dice lo de siempre —qué es, de cuándo, en qué quedó y cuánto—, y
 * al tocarlo aparece el desglose: de qué estadía o servicio es, cada línea
 * con su monto, los descuentos por separado y lo que explica el número.
 *
 * La fila entera es el botón, y no un "ver detalle" chico a un lado: en el
 * celular se toca con el pulgar, y un blanco de una palabra se erra.
 *
 * El detalle llega armado (`detalleDeCobro`): acá no se calcula nada.
 */
export function CobroConDetalle({
  pago,
  detalle,
  insignia,
}: {
  pago: Pago;
  detalle: DetalleDeCobro;
  /** La insignia de estado: "Por pagar", "Pagado", "Te lo devolvemos". */
  insignia: ReactNode;
}) {
  const [abierto, setAbierto] = useState(false);
  const idPanel = useId();

  return (
    <Card>
      <CardContent className="p-0">
        <button
          type="button"
          aria-expanded={abierto}
          aria-controls={idPanel}
          onClick={() => setAbierto((a) => !a)}
          className="hover:bg-secondary/40 flex w-full items-center gap-2.5 rounded-[inherit] p-3 text-left transition-colors"
        >
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 font-semibold text-pretty">
              {detalle.titulo}
            </span>
            <span className="text-muted-foreground block truncate text-sm">
              {formatearFecha(pago.emitidoEn)}
            </span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1">
            <PrecioCLP monto={pago.monto} />
            {insignia}
          </span>
          <ChevronDown
            aria-hidden
            className={cn(
              "text-muted-foreground size-4 shrink-0 transition-transform",
              abierto && "rotate-180",
            )}
          />
          <span className="sr-only">
            {abierto ? "Ocultar el detalle" : "Ver el detalle"}
          </span>
        </button>

        {abierto && (
          <div id={idPanel} className="border-border/60 border-t p-3">
            <DesgloseDeCobro detalle={detalle} monto={pago.monto} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
