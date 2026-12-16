"use client";

import Link from "next/link";
import { ChevronRight, Clock } from "lucide-react";
import { PerroAvatar } from "@/components/shared/perro-avatar";
import { MarcarComida } from "@/components/staff/marcar-comida";
import { useConsulta } from "@/lib/hooks/use-consulta";
import { NOMBRE_DE_COMIDA, comidasPendientes } from "@/lib/rules/comidas";
import { cargarComidasDelDia } from "@/lib/servicios/comidas";
import type { FechaISO } from "@/lib/types";

/**
 * Las comidas que quedaron pendientes, en la lista de tareas.
 *
 * "Dejar pendiente" es dejarla como tarea, así que tiene que aparecer
 * donde se miran las tareas: si viviera solo en la pantalla de comidas,
 * habría que acordarse de volver ahí, y lo que hay que acordarse es
 * justamente lo que se olvida.
 *
 * Se cierra acá mismo, con los mismos botones. **Se esconde sola** cuando
 * no hay ninguna, y también si la consulta falla: las tareas del día no
 * pueden depender de esto.
 */
export function ComidasPendientes({ hoy }: { hoy: FechaISO }) {
  const dia = useConsulta((repo) => cargarComidasDelDia(repo, hoy), [hoy]);

  const pendientes = dia.datos ? comidasPendientes(dia.datos) : [];
  if (pendientes.length === 0) return null;

  return (
    <section className="space-y-2" aria-labelledby="comidas-pendientes">
      <div className="flex items-center justify-between gap-3">
        <h2
          id="comidas-pendientes"
          className="font-display text-warning flex items-center gap-2 text-lg font-bold"
        >
          <Clock className="size-5" aria-hidden />
          {pendientes.length === 1
            ? "1 comida pendiente"
            : `${pendientes.length} comidas pendientes`}
        </h2>
        <Link
          href="/staff/comidas"
          className="text-muted-foreground flex shrink-0 items-center text-sm font-semibold"
        >
          Ver comidas <ChevronRight className="size-4" aria-hidden />
        </Link>
      </div>
      <ul className="space-y-2">
        {pendientes.map(({ comida, plato }) => (
          <li
            key={`${plato.perro.id}-${comida}`}
            className="bg-card border-warning/40 flex items-start gap-3 rounded-2xl border p-4 shadow-sm"
          >
            <PerroAvatar
              id={plato.perro.id}
              nombre={plato.perro.nombre}
              fotoUrl={plato.perro.fotoUrl}
            />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-display text-base font-bold">
                {plato.perro.nombre}
                <span className="text-muted-foreground font-sans text-sm font-semibold">
                  {" "}
                  · {NOMBRE_DE_COMIDA[comida]}
                </span>
              </p>
              <p className="text-sm text-pretty">{plato.queServir}</p>
              <MarcarComida plato={plato} comida={comida} fecha={hoy} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
