"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, Clock, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAccion } from "@/lib/hooks/use-consulta";
import {
  FRACCIONES_DE_COMIDA,
  NOMBRE_DE_COMIDA,
  describirResultado,
  type Plato,
} from "@/lib/rules/comidas";
import { formatearCantidad } from "@/lib/rules/perro";
import { marcarComida } from "@/lib/servicios/comidas";
import { useSesion } from "@/lib/store/sesion";
import { cn } from "@/lib/utils";
import { formatearHora } from "@/lib/utils/fecha";
import type { Comida, FechaISO, ResultadoDeComida } from "@/lib/types";

/**
 * Marcar cómo le fue a un perro con una comida.
 *
 * **Comió es un toque**, porque es lo que pasa casi siempre y se marca con
 * el plato en la otra mano. Lo demás va detrás de "No comió", que abre las
 * tres salidas: dejarla pendiente —queda como tarea, para volver a
 * ofrecérsela—, anotar que comió solo una parte, o que no comió nada.
 *
 * Ya marcado, la fila dice qué pasó y quién lo anotó, y se puede cambiar:
 * el que quedó pendiente al almuerzo y comió a las tres se corrige acá
 * mismo. La pendiente sigue mostrando el botón grande de "Comió", que es
 * como se la cierra.
 */
export function MarcarComida({
  plato,
  comida,
  fecha,
}: {
  plato: Plato;
  comida: Comida;
  fecha: FechaISO;
}) {
  const { staff, usuarioId } = useSesion();
  const { ocupado, ejecutar } = useAccion();
  const [abierto, setAbierto] = useState(false);

  const { perro, registro } = plato;
  const pendiente = registro?.resultado === "pendiente";

  async function marcar(resultado: ResultadoDeComida, fraccion?: number) {
    try {
      await ejecutar((repo) =>
        marcarComida(repo, {
          perroId: perro.id,
          fecha,
          comida,
          resultado,
          fraccion,
          // Quien administra también cubre turnos, y no tiene nombre de
          // equipo: firma como Administración.
          autorStaff: staff ?? "Administración",
          autorId: usuarioId,
        }),
      );
      setAbierto(false);
      if (resultado === "pendiente") {
        toast(`${perro.nombre} queda pendiente`, {
          description: "Lo dejamos en las tareas, para volver a ofrecérsela.",
        });
      } else {
        toast.success(
          `${perro.nombre}: ${describirResultado({ resultado, fraccion }).toLowerCase()}`,
        );
      }
    } catch (problema) {
      toast.error("No pudimos guardarlo", {
        description:
          problema instanceof Error ? problema.message : "Inténtalo de nuevo.",
      });
    }
  }

  return (
    <div className="space-y-2 pt-1">
      {registro && (
        <p
          className={cn(
            "flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold",
            registro.resultado === "comio" && "text-success",
            (pendiente || registro.resultado === "comio_parte") && "text-warning",
            registro.resultado === "no_comio" && "text-foreground",
          )}
        >
          <span className="flex items-center gap-1.5">
            {registro.resultado === "comio" && (
              <Check className="size-4" strokeWidth={3} aria-hidden />
            )}
            {pendiente && <Clock className="size-4" aria-hidden />}
            {registro.resultado === "no_comio" && (
              <X className="size-4" strokeWidth={3} aria-hidden />
            )}
            {pendiente
              ? "Pendiente: hay que volver a ofrecérsela"
              : describirResultado(registro)}
          </span>
          <span className="text-muted-foreground text-xs font-normal">
            {registro.autorStaff} · {formatearHora(registro.marcadoEn)}
          </span>
        </p>
      )}

      {!abierto && (!registro || pendiente) && (
        <div className="flex gap-2">
          <Button
            className="h-12 flex-1"
            disabled={ocupado}
            onClick={() => marcar("comio")}
            aria-label={`${perro.nombre} comió su ${NOMBRE_DE_COMIDA[comida].toLowerCase()}`}
          >
            <Check strokeWidth={3} /> Comió
          </Button>
          <Button
            variant="outline"
            className="h-12 flex-1"
            disabled={ocupado}
            onClick={() => setAbierto(true)}
          >
            {pendiente ? "Otra respuesta" : "No comió"}
          </Button>
        </div>
      )}

      {!abierto && registro && !pendiente && (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground -ml-3"
          disabled={ocupado}
          onClick={() => setAbierto(true)}
        >
          <Pencil /> Cambiar
        </Button>
      )}

      {abierto && (
        <div className="bg-secondary/60 space-y-3 rounded-2xl p-3">
          {/* "Comió todo" se ofrece acá solo al corregir: sin marca, es el
              botón grande de afuera. */}
          {registro && !pendiente && registro.resultado !== "comio" && (
            <Button
              className="h-12 w-full"
              disabled={ocupado}
              onClick={() => marcar("comio")}
            >
              <Check strokeWidth={3} /> Comió todo
            </Button>
          )}

          {!pendiente && (
            <div className="space-y-1">
              <Button
                variant="outline"
                className="h-12 w-full"
                disabled={ocupado}
                onClick={() => marcar("pendiente")}
              >
                <Clock /> Dejar pendiente
              </Button>
              <p className="text-muted-foreground px-1 text-xs text-pretty">
                Queda en las tareas, para volver a ofrecérsela más tarde.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="px-1 text-sm font-semibold">Comió solo una parte</p>
            <div className="grid grid-cols-3 gap-2">
              {FRACCIONES_DE_COMIDA.map((fraccion) => (
                <Button
                  key={fraccion}
                  variant="outline"
                  className="font-display h-12 text-xl"
                  disabled={ocupado}
                  onClick={() => marcar("comio_parte", fraccion)}
                  aria-label={`Comió ${formatearCantidad(fraccion)} del plato`}
                >
                  {formatearCantidad(fraccion)}
                </Button>
              ))}
            </div>
          </div>

          <Button
            variant="outline"
            className="h-12 w-full"
            disabled={ocupado}
            onClick={() => marcar("no_comio")}
          >
            <X strokeWidth={3} /> No comió nada
          </Button>
          {/* Abajo y a todo el ancho: al lado de "No comió nada" no cabía
              en un teléfono angosto y quedaba pegado al borde. */}
          <Button
            variant="ghost"
            className="text-muted-foreground h-11 w-full"
            disabled={ocupado}
            onClick={() => setAbierto(false)}
          >
            Cancelar
          </Button>
        </div>
      )}
    </div>
  );
}
