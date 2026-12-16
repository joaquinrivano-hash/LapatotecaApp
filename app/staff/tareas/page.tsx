"use client";

import { toast } from "sonner";
import { Check, ClipboardList, Clock } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EstadoVacio } from "@/components/shared/estado-vacio";
import { ComidasPendientes } from "@/components/staff/comidas-pendientes";
import { useAccion, useConsulta } from "@/lib/hooks/use-consulta";
import type { TareaDeHoy } from "@/lib/rules/tareas-diarias";
import { hoyDelStaff } from "@/lib/servicios/asistencia";
import { cargarTareasDelDia, marcarTarea } from "@/lib/servicios/tareas-diarias";
import { useSesion } from "@/lib/store/sesion";
import { cn } from "@/lib/utils";
import { formatearHora } from "@/lib/utils/fecha";

/**
 * Las tareas diarias del equipo.
 *
 * Es una lista y nada más, a propósito: se mira con el perro en brazos, así
 * que cada fila dice a qué hora conviene, qué hay que hacer y tiene UN
 * botón grande. El orden es el del día y no cambia al marcar: una fila que
 * salta de lugar justo cuando se toca hace marcar la de al lado.
 *
 * La hora es recomendada. Cuando ya pasó se avisa en ámbar, sin drama.
 */
export default function TareasDiarias() {
  const hoy = hoyDelStaff();
  const { staff, usuarioId } = useSesion();
  const { ocupado, ejecutar } = useAccion();
  const dia = useConsulta((repo) => cargarTareasDelDia(repo, hoy), [hoy]);

  async function alternar(item: TareaDeHoy) {
    const hecha = item.estado !== "hecha";
    try {
      await ejecutar((repo) =>
        marcarTarea(repo, {
          tareaId: item.tarea.id,
          fecha: hoy,
          hora: item.hora,
          hecha,
          // Quien administra también cubre turnos, y no tiene nombre de
          // equipo: firma como Administración.
          autorStaff: staff ?? "Administración",
          autorId: usuarioId,
        }),
      );
      if (hecha) toast.success(`Listo: ${item.tarea.titulo}`);
    } catch (problema) {
      toast.error("No pudimos guardar la tarea", {
        description:
          problema instanceof Error ? problema.message : "Inténtalo de nuevo.",
      });
    }
  }

  if (dia.error && !dia.datos) {
    return (
      <EstadoVacio
        titulo="No pudimos cargar las tareas"
        descripcion={`${dia.error} Avísale a Administración.`}
        icono={ClipboardList}
      />
    );
  }
  if (!dia.datos) return <Skeleton className="h-72" />;

  const { tareas, resumen } = dia.datos;

  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <h1 className="font-display text-2xl font-bold">Tareas diarias</h1>
        {resumen.total > 0 && (
          <>
            <p className="text-muted-foreground text-sm">
              {resumen.hechas === resumen.total ? (
                <>Todo hecho por hoy. ¡Buen trabajo!</>
              ) : (
                <>
                  <strong className="text-foreground tabular-nums">
                    {resumen.hechas} de {resumen.total}
                  </strong>{" "}
                  hechas. Las horas son recomendadas.
                </>
              )}
            </p>
            <div
              className="bg-secondary h-2 overflow-hidden rounded-full"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={resumen.total}
              aria-valuenow={resumen.hechas}
              aria-label="Tareas hechas"
            >
              <div
                className="bg-success h-full rounded-full transition-[width]"
                style={{ width: `${(resumen.hechas / resumen.total) * 100}%` }}
              />
            </div>
          </>
        )}
      </header>

      {/* Lo que quedó pendiente al dar de comer es una tarea más, y va
          arriba: un perro sin comer no espera a que se barra. */}
      <ComidasPendientes hoy={hoy} />

      {tareas.length === 0 ? (
        <EstadoVacio
          titulo="Hoy no hay tareas"
          descripcion="Las tareas las arma Administración. Cuando definan alguna para hoy, aparece acá con su hora."
          icono={ClipboardList}
        />
      ) : (
        <ul className="space-y-2">
          {tareas.map((item) => (
            <Fila
              key={item.clave}
              item={item}
              ocupado={ocupado}
              onAlternar={() => alternar(item)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function Fila({
  item,
  ocupado,
  onAlternar,
}: {
  item: TareaDeHoy;
  ocupado: boolean;
  onAlternar: () => void;
}) {
  const hecha = item.estado === "hecha";

  return (
    <li
      className={cn(
        "bg-card flex items-center gap-3 rounded-2xl border border-border/70 p-3 shadow-sm",
        hecha && "bg-card/60",
      )}
    >
      <div
        className={cn(
          "flex w-14 shrink-0 flex-col items-center rounded-xl py-2",
          hecha
            ? "bg-secondary text-muted-foreground"
            : item.pasoSuHora
              ? "bg-warning/15 text-warning"
              : "bg-primary/10 text-primary",
        )}
      >
        {item.hora ? (
          <span className="font-display text-base leading-tight font-bold tabular-nums">
            {item.hora}
          </span>
        ) : (
          <>
            <Clock className="size-4" aria-hidden />
            <span className="text-[0.65rem] leading-tight font-semibold">
              hoy
            </span>
          </>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "font-semibold text-pretty",
            hecha && "text-muted-foreground line-through",
          )}
        >
          {item.tarea.titulo}
        </p>
        {item.tarea.instrucciones && !hecha && (
          <p className="text-muted-foreground text-sm text-pretty">
            {item.tarea.instrucciones}
          </p>
        )}
        {hecha && item.registro ? (
          <p className="text-muted-foreground text-xs">
            {item.registro.autorStaff}, a las{" "}
            {formatearHora(item.registro.marcadoEn)}
          </p>
        ) : (
          item.pasoSuHora && (
            <p className="text-warning text-xs font-semibold">
              Ya pasó su hora
            </p>
          )
        )}
      </div>

      <button
        type="button"
        onClick={onAlternar}
        disabled={ocupado}
        aria-pressed={hecha}
        aria-label={
          hecha
            ? `Desmarcar ${item.tarea.titulo}`
            : `Marcar como hecha: ${item.tarea.titulo}`
        }
        className={cn(
          "flex size-14 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
          "focus-visible:ring-primary/40 focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60",
          hecha
            ? "border-success bg-success text-success-foreground"
            : "border-border text-muted-foreground/40 hover:border-success hover:text-success",
        )}
      >
        <Check className="size-7" strokeWidth={3} aria-hidden />
      </button>
    </li>
  );
}
