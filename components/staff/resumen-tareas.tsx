"use client";

import Link from "next/link";
import { ChevronRight, ClipboardList } from "lucide-react";
import { useConsulta } from "@/lib/hooks/use-consulta";
import { cargarTareasDelDia } from "@/lib/servicios/tareas-diarias";
import { cn } from "@/lib/utils";
import type { FechaISO } from "@/lib/types";

/**
 * Las tareas diarias, en una línea, para la pantalla Hoy.
 *
 * Dice cuántas van y cuál sigue, que es lo que se quiere saber de un
 * vistazo; la lista entera vive en su pestaña.
 *
 * **Se esconde sola** cuando hoy no hay tareas, y también si la consulta
 * falla: Hoy es la pantalla con la que se reciben los perros, y una tarjeta
 * de tareas que no cargó no puede ser lo que la tape. El error se ve —y se
 * explica— al entrar a la pestaña.
 */
export function ResumenTareas({ hoy }: { hoy: FechaISO }) {
  const dia = useConsulta((repo) => cargarTareasDelDia(repo, hoy), [hoy]);

  const resumen = dia.datos?.resumen;
  if (!resumen || resumen.total === 0) return null;

  const { siguiente } = resumen;
  const listo = resumen.hechas === resumen.total;

  return (
    <Link
      href="/staff/tareas"
      className="bg-card flex items-center gap-3 rounded-2xl border border-border/70 p-4 shadow-sm"
    >
      <span
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-full",
          listo
            ? "bg-success/15 text-success"
            : resumen.pasadas > 0
              ? "bg-warning/15 text-warning"
              : "bg-primary/10 text-primary",
        )}
      >
        <ClipboardList className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-display block font-bold">
          Tareas diarias:{" "}
          <span className="tabular-nums">
            {resumen.hechas} de {resumen.total}
          </span>
        </span>
        <span className="text-muted-foreground block truncate text-sm">
          {listo || !siguiente
            ? "Todo hecho por hoy"
            : `Sigue: ${siguiente.hora ? `${siguiente.hora} · ` : ""}${siguiente.tarea.titulo}`}
        </span>
        {resumen.pasadas > 0 && (
          <span className="text-warning block text-xs font-semibold">
            {resumen.pasadas === 1
              ? "1 ya pasó su hora"
              : `${resumen.pasadas} ya pasaron su hora`}
          </span>
        )}
      </span>
      <ChevronRight className="text-muted-foreground size-5 shrink-0" aria-hidden />
    </Link>
  );
}
