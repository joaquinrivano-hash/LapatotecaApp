import { PrecioCLP } from "@/components/shared/precio";
import { cn } from "@/lib/utils";
import type { DetalleDeCobro } from "@/lib/rules/detalle-cobro";

/**
 * El desglose de un cobro: cuándo fue, cada línea con su monto, los
 * descuentos por separado, lo que se resta o se ajusta, y las notas.
 *
 * Es el mismo para el dueño (Mi cuenta) y para Administración (Pagos y la
 * ficha del cliente): cambian las notas, que vienen escritas para quien lee
 * (`detalleDeCobro`), no la forma. Si las dos caras lo dibujaran cada una,
 * el día que el desglose gane una fila la ganaría en una sola.
 */
export function DesgloseDeCobro({
  detalle,
  monto,
  className,
}: {
  detalle: DetalleDeCobro;
  /** Lo que se cobró: es el último renglón, y lo que suman los de arriba. */
  monto: number;
  className?: string;
}) {
  // Con un subtotal o un ajuste, el último número no es la suma de las
  // líneas, y decirle "Total" lo confundiría con el de la estadía.
  const hayPasos = Boolean(detalle.subtotal) || detalle.ajustes.length > 0;

  return (
    <div className={cn("space-y-3 text-sm", className)}>
      {detalle.cuando && (
        <p className="text-muted-foreground text-pretty">{detalle.cuando}</p>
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
            <PrecioCLP monto={monto} tamano="lg" />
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
