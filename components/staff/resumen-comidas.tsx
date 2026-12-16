"use client";

import Link from "next/link";
import { ChevronRight, UtensilsCrossed } from "lucide-react";
import { useConsulta } from "@/lib/hooks/use-consulta";
import {
  NOMBRE_DE_COMIDA,
  comidaQueViene,
  resumenDeComidas,
  totalDePlatos,
} from "@/lib/rules/comidas";
import { cargarComidasDelDia } from "@/lib/servicios/comidas";
import type { FechaISO } from "@/lib/types";

/**
 * Las comidas del día, en una línea, para la pantalla Hoy.
 *
 * Dice cuál viene y a cuántos perros: es lo que se quiere saber antes de ir
 * a buscar los platos. La lista entera vive en su pantalla.
 *
 * Va como tarjeta y no como pestaña porque la barra de abajo ya tiene
 * cinco: con seis, "Incidentes" no cabe en un teléfono de 360 de ancho.
 *
 * **Se esconde sola** cuando no hay nada que servir ni que preguntar, y
 * también si la consulta falla, igual que la de tareas: Hoy es la pantalla
 * con la que se reciben los perros y esto no puede taparla.
 */
export function ResumenComidas({ hoy }: { hoy: FechaISO }) {
  const dia = useConsulta((repo) => cargarComidasDelDia(repo, hoy), [hoy]);

  const datos = dia.datos;
  if (!datos) return null;

  const platos = totalDePlatos(datos);
  const porPreguntar = datos.porPreguntar.length;
  if (platos === 0 && porPreguntar === 0) return null;

  const viene = comidaQueViene(datos, new Date().toISOString());
  const { pendientes } = resumenDeComidas(datos);

  return (
    <Link
      href="/staff/comidas"
      className="bg-card flex items-center gap-3 rounded-2xl border border-border/70 p-4 shadow-sm"
    >
      <span className="bg-primary/10 text-primary flex size-11 shrink-0 items-center justify-center rounded-full">
        <UtensilsCrossed className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-display block font-bold">Comidas de hoy</span>
        <span className="text-muted-foreground block truncate text-sm">
          {viene
            ? `Viene: ${viene.hora} · ${NOMBRE_DE_COMIDA[viene.comida]}, ${
                viene.platos.length === 1
                  ? "1 perro"
                  : `${viene.platos.length} perros`
              }`
            : platos > 0
              ? "Ya no quedan comidas por hoy"
              : "Mira qué come cada uno"}
        </span>
        {pendientes > 0 && (
          <span className="text-warning block text-xs font-semibold">
            {pendientes === 1
              ? "1 comida pendiente: hay que volver a ofrecerla"
              : `${pendientes} comidas pendientes: hay que volver a ofrecerlas`}
          </span>
        )}
        {porPreguntar > 0 && (
          <span className="text-warning block text-xs font-semibold">
            {porPreguntar === 1
              ? "1 perro sin comida anotada"
              : `${porPreguntar} perros sin comida anotada`}
          </span>
        )}
      </span>
      <ChevronRight className="text-muted-foreground size-5 shrink-0" aria-hidden />
    </Link>
  );
}
