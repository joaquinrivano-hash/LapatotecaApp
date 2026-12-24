"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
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

  // Con un subtotal o un ajuste, el último número no es la suma de las
  // líneas, y decirle "Total" lo confundiría con el de la estadía.
  const hayPasos = Boolean(detalle.subtotal) || detalle.ajustes.length > 0;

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
          <div
            id={idPanel}
            className="border-border/60 space-y-3 border-t p-3 text-sm"
          >
            {detalle.cuando && (
              <p className="text-muted-foreground text-pretty">
                {detalle.cuando}
              </p>
            )}

            <dl className="space-y-1.5">
              {detalle.lineas.map((linea, i) => (
                <Fila
                  key={`linea-${i}`}
                  concepto={linea.concepto}
                  detalle={linea.detalle}
                  monto={linea.monto}
                />
              ))}

              {detalle.descuentos.map((descuento) => (
                <Fila
                  key={descuento.concepto}
                  concepto={`${descuento.concepto} (${Math.round(descuento.porcentaje * 100)}%)`}
                  monto={-descuento.monto}
                  className="text-success"
                />
              ))}

              {detalle.subtotal && (
                <Fila
                  concepto={detalle.subtotal.etiqueta}
                  monto={detalle.subtotal.monto}
                  className="border-border/60 border-t pt-1.5 font-semibold"
                />
              )}

              {detalle.ajustes.map((ajuste, i) => (
                <Fila
                  key={`ajuste-${i}`}
                  concepto={ajuste.concepto}
                  detalle={ajuste.detalle}
                  monto={ajuste.monto}
                />
              ))}

              <div className="border-border/60 flex items-baseline justify-between gap-3 border-t pt-2">
                <dt className="font-display font-bold">
                  {hayPasos ? "Este cobro" : "Total"}
                </dt>
                <dd>
                  <PrecioCLP monto={pago.monto} tamano="lg" />
                </dd>
              </div>
            </dl>

            {detalle.notas.length > 0 && (
              <ul className="text-muted-foreground space-y-1 text-pretty">
                {detalle.notas.map((nota) => (
                  <li key={nota}>{nota}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Fila({
  concepto,
  detalle,
  monto,
  className,
}: {
  concepto: string;
  detalle?: string;
  monto: number;
  className?: string;
}) {
  return (
    <div className={cn("flex justify-between gap-3", className)}>
      <dt className="min-w-0 text-pretty">
        {concepto}
        {detalle && (
          <span className="text-muted-foreground block text-xs">{detalle}</span>
        )}
      </dt>
      <dd className="shrink-0 tabular-nums">
        <PrecioCLP monto={monto} tamano="sm" className="font-[inherit]" />
      </dd>
    </div>
  );
}
