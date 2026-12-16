"use client";

import Link from "next/link";
import { AlertTriangle, ChevronLeft, UtensilsCrossed } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EstadoVacio } from "@/components/shared/estado-vacio";
import { PerroAvatar } from "@/components/shared/perro-avatar";
import { MarcarComida } from "@/components/staff/marcar-comida";
import { useConsulta } from "@/lib/hooks/use-consulta";
import {
  NOMBRE_DE_COMIDA,
  comidaQueViene,
  resumenDeComidas,
  totalDePlatos,
  type ComidaDelDia,
  type Plato,
  type VisitaDelDia,
} from "@/lib/rules/comidas";
import { hoyDelStaff } from "@/lib/servicios/asistencia";
import { cargarComidasDelDia } from "@/lib/servicios/comidas";
import { cn } from "@/lib/utils";
import { formatearHora } from "@/lib/utils/fecha";
import type { Comida, FechaISO, Perro } from "@/lib/types";

/**
 * Las comidas del día: qué hay que servirle a cada perro, comida por comida.
 *
 * Es la ficha dada vuelta. La ficha dice qué come un perro; a la hora de
 * almuerzo la pregunta es al revés —quiénes comen ahora y cuánto— y abrir
 * quince fichas con los platos en la mano no es una respuesta.
 *
 * Cada fila dice el plato de ESA comida, no la línea entera: "½ taza", no
 * "½ taza en desayuno y 1 taza en cena". Las alergias van en la misma
 * fila, porque es donde se va a mirar con la comida en la mano.
 *
 * Lo que come cada perro lo anota su dueño en la ficha y lo corrige
 * Administración. Lo que se marca acá es otra cosa: si se lo comió, si
 * comió una parte, o si queda pendiente para volver a ofrecérsela
 * (`MarcarComida`). El orden de la lista no cambia al marcar: una fila que
 * salta de lugar justo cuando se toca hace marcar la de al lado.
 */
export default function Comidas() {
  const hoy = hoyDelStaff();
  const dia = useConsulta((repo) => cargarComidasDelDia(repo, hoy), [hoy]);

  if (dia.error && !dia.datos) {
    return (
      <EstadoVacio
        titulo="No pudimos cargar las comidas"
        descripcion={`${dia.error} Mientras tanto, lo que come cada perro está en su ficha.`}
        icono={UtensilsCrossed}
      />
    );
  }

  if (!dia.datos) return <Skeleton className="h-72" />;

  const datos = dia.datos;
  // Se decide en el render, con la hora de ahora: quien deja la pantalla
  // abierta toda la mañana tiene que ver marcada la comida que viene.
  const viene = comidaQueViene(datos, new Date().toISOString());
  const resumen = resumenDeComidas(datos);
  const nadaQueMostrar =
    totalDePlatos(datos) === 0 &&
    datos.porPreguntar.length === 0 &&
    datos.noComenAca.length === 0;

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <Link
          href="/staff"
          className="text-muted-foreground -ml-1 inline-flex items-center gap-0.5 text-sm font-semibold"
        >
          <ChevronLeft className="size-4" aria-hidden /> Hoy
        </Link>
        <h1 className="font-display text-2xl font-bold">Comidas de hoy</h1>
        <p className="text-muted-foreground text-sm text-pretty">
          Lo que le toca a cada perro que está en la casa a esa hora, según su
          ficha.
        </p>
        {datos.sePuedeMarcar && resumen.total > 0 && (
          <p className="text-sm">
            <strong className="tabular-nums">
              {resumen.resueltos} de {resumen.total}
            </strong>{" "}
            <span className="text-muted-foreground">anotadas</span>
            {resumen.pendientes > 0 && (
              <span className="text-warning font-semibold">
                {" · "}
                {resumen.pendientes === 1
                  ? "1 pendiente"
                  : `${resumen.pendientes} pendientes`}
              </span>
            )}
          </p>
        )}
      </header>

      {nadaQueMostrar ? (
        <EstadoVacio
          titulo="Hoy no hay comidas que servir"
          descripcion="Cuando haya perros en la casa, acá sale qué come cada uno."
          icono={UtensilsCrossed}
        />
      ) : (
        <>
          {datos.comidas.map((comida) => (
            <SeccionDeComida
              key={comida.comida}
              comida={comida}
              esLaQueViene={viene?.comida === comida.comida}
              fecha={hoy}
              sePuedeMarcar={datos.sePuedeMarcar}
            />
          ))}

          {datos.porPreguntar.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-display flex items-center gap-2 text-lg font-bold">
                <AlertTriangle className="text-warning size-5" aria-hidden />
                Pregúntale a su dueño
              </h2>
              <p className="text-muted-foreground text-sm text-pretty">
                Están hoy en la casa y su ficha no dice qué darles ni en qué
                comidas.
              </p>
              <ul className="space-y-2">
                {datos.porPreguntar.map(({ perro, visita, texto }) => (
                  <FilaDePerro key={perro.id} perro={perro} visita={visita}>
                    <p className="text-muted-foreground text-sm text-pretty">
                      {texto}
                    </p>
                  </FilaDePerro>
                ))}
              </ul>
            </section>
          )}

          {datos.noComenAca.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-display text-lg font-bold">No comen acá</h2>
              <p className="text-muted-foreground text-sm text-pretty">
                Su dueño pidió que no se les sirva.
              </p>
              <ul className="space-y-2">
                {datos.noComenAca.map(({ perro, visita }) => (
                  <FilaDePerro key={perro.id} perro={perro} visita={visita} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function SeccionDeComida({
  comida,
  esLaQueViene,
  fecha,
  sePuedeMarcar,
}: {
  comida: ComidaDelDia;
  esLaQueViene: boolean;
  fecha: FechaISO;
  sePuedeMarcar: boolean;
}) {
  const cuantos = comida.platos.length;

  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display flex items-center gap-2 text-lg font-bold">
          {NOMBRE_DE_COMIDA[comida.comida]}
          <span className="text-muted-foreground text-sm font-semibold tabular-nums">
            {comida.hora}
          </span>
          {esLaQueViene && (
            <span className="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-xs font-bold">
              La que viene
            </span>
          )}
        </h2>
        <span className="text-muted-foreground shrink-0 text-sm tabular-nums">
          {cuantos === 0
            ? "Nadie"
            : cuantos === 1
              ? "1 perro"
              : `${cuantos} perros`}
        </span>
      </div>

      {cuantos === 0 ? (
        <p className="text-muted-foreground bg-secondary/60 rounded-2xl px-4 py-3 text-sm">
          Ningún perro come a esta hora.
        </p>
      ) : (
        <ul className="space-y-2">
          {comida.platos.map((plato) => (
            <FilaDePlato
              key={plato.perro.id}
              plato={plato}
              comida={comida.comida}
              fecha={fecha}
              sePuedeMarcar={sePuedeMarcar}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function FilaDePlato({
  plato,
  comida,
  fecha,
  sePuedeMarcar,
}: {
  plato: Plato;
  comida: Comida;
  fecha: FechaISO;
  sePuedeMarcar: boolean;
}) {
  return (
    <FilaDePerro perro={plato.perro} visita={plato.visita}>
      <p className="text-base leading-snug font-semibold text-pretty">
        {plato.queServir}
      </p>
      {plato.notas && (
        <p className="text-muted-foreground text-sm text-pretty">
          {plato.notas}
        </p>
      )}
      {plato.alergias && (
        <p className="text-warning flex items-start gap-1.5 text-sm font-semibold text-pretty">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>Alergias: {plato.alergias}</span>
        </p>
      )}
      {/* Al que todavía no llega no se le puede dar de comer: se marca
          cuando esté en la casa. */}
      {sePuedeMarcar && plato.visita.situacion !== "por_llegar" && (
        <MarcarComida plato={plato} comida={comida} fecha={fecha} />
      )}
    </FilaDePerro>
  );
}

/** "Llega a las 09:00", "Ya se fue", o nada si está en la casa. */
function describirSituacion(visita: VisitaDelDia): string | null {
  if (visita.situacion === "por_llegar") {
    return `Llega a las ${formatearHora(visita.desde)}`;
  }
  if (visita.situacion === "ya_se_fue") return "Ya se fue";
  return null;
}

function FilaDePerro({
  perro,
  visita,
  children,
}: {
  perro: Perro;
  visita: VisitaDelDia;
  children?: React.ReactNode;
}) {
  const situacion = describirSituacion(visita);

  return (
    <li
      className={cn(
        "bg-card flex items-start gap-3 rounded-2xl border border-border/70 p-4 shadow-sm",
        // El que ya se fue queda en su sitio, apagado: es lo que se sirvió.
        visita.situacion === "ya_se_fue" && "opacity-60",
      )}
    >
      <PerroAvatar id={perro.id} nombre={perro.nombre} fotoUrl={perro.fotoUrl} />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-base font-bold">
            {perro.nombre}
          </span>
          {situacion && (
            <span className="text-muted-foreground text-xs font-semibold">
              {situacion}
            </span>
          )}
        </p>
        {children}
      </div>
    </li>
  );
}
