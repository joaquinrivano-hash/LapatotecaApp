"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  Archive,
  ArchiveRestore,
  Check,
  ClipboardList,
  Pencil,
  Plus,
  Save,
  Sparkles,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { EstadoVacio } from "@/components/shared/estado-vacio";
import { NEGOCIO } from "@/lib/config/negocio";
import { useAccion, useConsulta } from "@/lib/hooks/use-consulta";
import {
  describirCuando,
  describirPeriodicidad,
  DIAS_DE_LA_SEMANA,
  lunesDe,
  proximaVez,
  revisarTareaDiaria,
  tocaEseDia,
  type DatosDeTareaDiaria,
  type TareaDeHoy,
} from "@/lib/rules/tareas-diarias";
import {
  archivarTareaDiaria,
  cargarTareasDelDia,
  cargarTareasSugeridas,
  crearTareaDiaria,
  editarTareaDiaria,
  listarTareasDiarias,
} from "@/lib/servicios/tareas-diarias";
import { cn } from "@/lib/utils";
import {
  describirDia,
  diaDeSemana,
  formatearFecha,
  formatearHora,
  hoyISO,
  sumarDias,
} from "@/lib/utils/fecha";
import type { FechaISO, TareaDiaria } from "@/lib/types";

const mensajeDe = (problema: unknown) =>
  problema instanceof Error ? problema.message : "Inténtalo de nuevo.";

/** "hoy miércoles 16 de diciembre" → "Hoy miércoles 16 de diciembre". */
const conMayuscula = (texto: string) =>
  texto.charAt(0).toUpperCase() + texto.slice(1);

/**
 * Las tareas diarias, del lado de quien las arma.
 *
 * Tres miradas de lo mismo, en el orden en que se preguntan: cómo va HOY,
 * qué toca cada día de la semana, y la lista entera para editarla. Lo que
 * se define acá es lo que el equipo ve en su pestaña Tareas.
 */
export default function TareasDeLaCasa() {
  const hoy = hoyISO();
  // `null` cerrado, "nueva" para agregar, o el id de la que se edita.
  const [editando, setEditando] = useState<string | null>(null);
  const { ocupado, ejecutar } = useAccion();

  const lista = useConsulta((repo) => listarTareasDiarias(repo), []);
  const dia = useConsulta((repo) => cargarTareasDelDia(repo, hoy), [hoy]);

  async function sugerir() {
    try {
      const creadas = await ejecutar((repo) => cargarTareasSugeridas(repo));
      toast.success(
        creadas.length === 0
          ? "Las sugeridas ya estaban cargadas"
          : `${creadas.length} tareas cargadas`,
        {
          description:
            creadas.length === 0
              ? undefined
              : "Son un punto de partida: ajusta los días y las horas a la casa.",
        },
      );
    } catch (problema) {
      toast.error("No pudimos cargar las sugeridas", {
        description: mensajeDe(problema),
      });
    }
  }

  if (lista.error && !lista.datos) {
    return (
      <EstadoVacio
        titulo="No pudimos cargar las tareas"
        descripcion={lista.error}
        icono={ClipboardList}
      />
    );
  }
  if (!lista.datos) return <Skeleton className="h-72" />;

  const todas = lista.datos;
  const activas = todas.filter((t) => t.activa);
  const archivadas = todas.filter((t) => !t.activa);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Tareas diarias</h1>
          <p className="text-muted-foreground max-w-prose text-sm text-pretty">
            Lo que el equipo tiene que hacer cada día. Elige los días de la
            semana, cada cuánto se repite y a qué hora conviene: aparece en su
            pestaña Tareas.
          </p>
        </div>
        <Button onClick={() => setEditando("nueva")}>
          <Plus />
          Nueva tarea
        </Button>
      </div>

      {activas.length === 0 ? (
        <EstadoVacio
          titulo="Todavía no hay tareas"
          descripcion="Crea la primera, o parte de una lista sugerida y ajústala a como trabaja la casa."
          icono={ClipboardList}
        >
          <Button variant="outline" disabled={ocupado} onClick={sugerir}>
            <Sparkles />
            Cargar las sugeridas
          </Button>
        </EstadoVacio>
      ) : (
        <>
          <AvanceDeHoy hoy={hoy} tareas={dia.datos?.tareas ?? null} />
          <LaSemana hoy={hoy} tareas={activas} />

          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Todas las tareas</CardTitle>
              <p className="text-muted-foreground text-sm">
                {activas.length} en uso. Toca una para cambiarla.
              </p>
            </CardHeader>
            <CardContent>
              <ul className="divide-border/60 divide-y">
                {activas.map((tarea) => (
                  <FilaTarea
                    key={tarea.id}
                    tarea={tarea}
                    hoy={hoy}
                    onEditar={() => setEditando(tarea.id)}
                  />
                ))}
              </ul>
            </CardContent>
          </Card>
        </>
      )}

      {archivadas.length > 0 && (
        <Archivadas
          tareas={archivadas}
          ocupado={ocupado}
          onReactivar={async (tarea) => {
            try {
              await ejecutar((repo) =>
                archivarTareaDiaria(repo, tarea.id, true),
              );
              toast.success(`"${tarea.titulo}" volvió a la lista`);
            } catch (problema) {
              toast.error("No pudimos reactivarla", {
                description: mensajeDe(problema),
              });
            }
          }}
        />
      )}

      <Sheet
        open={editando !== null}
        onOpenChange={(abierto) => !abierto && setEditando(null)}
      >
        <SheetContent>
          {editando !== null && (
            <EditorDeTarea
              // La clave lo reinicia al pasar de una tarea a otra.
              key={editando}
              tarea={todas.find((t) => t.id === editando)}
              hoy={hoy}
              onListo={() => setEditando(null)}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/* ── Cómo va hoy ───────────────────────────────────────────────────── */

function AvanceDeHoy({
  hoy,
  tareas,
}: {
  hoy: FechaISO;
  tareas: TareaDeHoy[] | null;
}) {
  if (!tareas) return <Skeleton className="h-32" />;

  const hechas = tareas.filter((t) => t.estado === "hecha").length;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>{conMayuscula(describirDia(hoy, hoy))}</CardTitle>
        <p className="text-muted-foreground text-sm">
          {tareas.length === 0 ? (
            "Hoy no toca ninguna tarea."
          ) : (
            <>
              <strong className="text-foreground tabular-nums">
                {hechas} de {tareas.length}
              </strong>{" "}
              hechas.
            </>
          )}
        </p>
      </CardHeader>
      {tareas.length > 0 && (
        <CardContent>
          <ul className="divide-border/60 divide-y">
            {tareas.map((item) => (
              <li
                key={item.clave}
                className="grid grid-cols-[3.25rem_1fr_auto] items-center gap-3 py-2"
              >
                <span className="text-muted-foreground text-sm font-semibold tabular-nums">
                  {item.hora || "—"}
                </span>
                <span className="min-w-0 truncate text-sm">
                  {item.tarea.titulo}
                </span>
                {item.estado === "hecha" && item.registro ? (
                  <Badge variant="success">
                    <Check className="size-3" aria-hidden />
                    {item.registro.autorStaff},{" "}
                    {formatearHora(item.registro.marcadoEn)}
                  </Badge>
                ) : item.pasoSuHora ? (
                  <Badge variant="warning">Pasó su hora</Badge>
                ) : (
                  <Badge variant="outline">Pendiente</Badge>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  );
}

/* ── Qué toca cada día de la semana ────────────────────────────────── */

/** El próximo día con ese día de la semana, contando hoy. */
function proximoDiaDeSemana(hoy: FechaISO, dia: number): FechaISO {
  const faltan = (dia - diaDeSemana(hoy) + 7) % 7;
  return sumarDias(hoy, faltan);
}

function LaSemana({ hoy, tareas }: { hoy: FechaISO; tareas: TareaDiaria[] }) {
  const [dia, setDia] = useState(() => diaDeSemana(hoy));
  const fecha = proximoDiaDeSemana(hoy, dia);

  // Las de ese día de la semana, toquen o no esta vez: una tarea quincenal
  // que esta semana descansa tiene que verse, o parece que se perdió.
  const deEseDia = tareas
    .filter((t) => t.diasDeLaSemana.includes(dia))
    .map((tarea) => ({ tarea, toca: tocaEseDia(tarea, fecha) }))
    .sort(
      (a, b) =>
        Number(b.toca) - Number(a.toca) ||
        (a.tarea.horasRecomendadas[0] ?? "99:99").localeCompare(
          b.tarea.horasRecomendadas[0] ?? "99:99",
        ) ||
        a.tarea.orden - b.tarea.orden,
    );

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>La semana</CardTitle>
        <p className="text-muted-foreground text-sm">
          Qué le toca al equipo cada día.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Día de la semana">
          {DIAS_DE_LA_SEMANA.map((d) => (
            <button
              key={d.dia}
              type="button"
              role="tab"
              aria-selected={d.dia === dia}
              aria-label={d.nombre}
              onClick={() => setDia(d.dia)}
              className={cn(
                "h-10 min-w-11 rounded-xl border px-2 text-sm font-semibold transition-colors",
                d.dia === dia
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              {d.corto}
            </button>
          ))}
        </div>

        <p className="text-sm font-semibold">
          {conMayuscula(describirDia(fecha, hoy))}
        </p>

        {deEseDia.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Ese día no hay tareas definidas.
          </p>
        ) : (
          <ul className="divide-border/60 divide-y">
            {deEseDia.map(({ tarea, toca }) => {
              const proxima = toca ? null : proximaVez(tarea, fecha);
              return (
                <li
                  key={tarea.id}
                  className={cn(
                    "grid grid-cols-[5.5rem_1fr] items-baseline gap-3 py-2",
                    !toca && "opacity-60",
                  )}
                >
                  <span className="text-muted-foreground text-sm font-semibold tabular-nums">
                    {tarea.horasRecomendadas.length > 0
                      ? tarea.horasRecomendadas.join(" · ")
                      : "Sin hora"}
                  </span>
                  <span className="min-w-0 text-sm">
                    {tarea.titulo}
                    {!toca && (
                      <span className="text-muted-foreground block text-xs">
                        Esta vez no toca ({describirPeriodicidad(tarea.cadaSemanas)}
                        ).
                        {proxima && ` Vuelve ${describirDia(proxima, hoy)}.`}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/* ── La lista ──────────────────────────────────────────────────────── */

function FilaTarea({
  tarea,
  hoy,
  onEditar,
}: {
  tarea: TareaDiaria;
  hoy: FechaISO;
  onEditar: () => void;
}) {
  const proxima = proximaVez(tarea, hoy);

  return (
    <li>
      <button
        type="button"
        onClick={onEditar}
        className="hover:bg-secondary/40 grid w-full grid-cols-[1fr_auto] items-center gap-3 rounded-lg px-1 py-2.5 text-left"
      >
        <span className="min-w-0">
          <span className="block font-semibold text-pretty">{tarea.titulo}</span>
          <span className="text-muted-foreground block text-sm">
            {describirCuando(tarea)}
          </span>
          {tarea.cadaSemanas > 1 && proxima && (
            <span className="text-muted-foreground block text-xs">
              Próxima vez: {describirDia(proxima, hoy)}
            </span>
          )}
        </span>
        <Pencil className="text-muted-foreground size-4 shrink-0" aria-hidden />
      </button>
    </li>
  );
}

function Archivadas({
  tareas,
  ocupado,
  onReactivar,
}: {
  tareas: TareaDiaria[];
  ocupado: boolean;
  onReactivar: (tarea: TareaDiaria) => void;
}) {
  const [abierto, setAbierto] = useState(false);

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setAbierto(!abierto)}
        aria-expanded={abierto}
        className="text-muted-foreground decoration-muted-foreground/40 text-sm underline decoration-dotted underline-offset-4"
      >
        {abierto ? "Ocultar" : "Ver"} las archivadas ({tareas.length})
      </button>
      {abierto && (
        <ul className="space-y-2">
          {tareas.map((tarea) => (
            <li
              key={tarea.id}
              className="bg-card/60 grid grid-cols-[1fr_auto] items-center gap-3 rounded-xl border border-border/70 p-3"
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold">
                  {tarea.titulo}
                </span>
                <span className="text-muted-foreground block text-sm">
                  {describirCuando(tarea)}
                </span>
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={ocupado}
                onClick={() => onReactivar(tarea)}
              >
                <ArchiveRestore />
                Reactivar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ── El editor ─────────────────────────────────────────────────────── */

const ATAJOS_DE_DIAS = [
  { etiqueta: "Todos los días", dias: [1, 2, 3, 4, 5, 6, 0] },
  { etiqueta: "Lunes a viernes", dias: [1, 2, 3, 4, 5] },
  { etiqueta: "Fin de semana", dias: [6, 0] },
];

function EditorDeTarea({
  tarea,
  hoy,
  onListo,
}: {
  tarea?: TareaDiaria;
  hoy: FechaISO;
  onListo: () => void;
}) {
  const { ocupado, ejecutar } = useAccion();
  const [borrador, setBorrador] = useState<DatosDeTareaDiaria>(() => ({
    titulo: tarea?.titulo ?? "",
    instrucciones: tarea?.instrucciones ?? "",
    diasDeLaSemana: tarea?.diasDeLaSemana ?? [],
    horasRecomendadas: tarea?.horasRecomendadas ?? [],
    cadaSemanas: tarea?.cadaSemanas ?? 1,
    desde: tarea?.desde ?? hoy,
  }));
  // Lo que falta se dice recién al intentar guardar: marcar en rojo lo que
  // todavía no se alcanza a escribir es hostil.
  const [faltas, setFaltas] = useState<string[]>([]);

  const cambiar = (cambios: Partial<DatosDeTareaDiaria>) =>
    setBorrador({ ...borrador, ...cambios });

  function alternarDia(dia: number) {
    const dias = borrador.diasDeLaSemana.includes(dia)
      ? borrador.diasDeLaSemana.filter((d) => d !== dia)
      : [...borrador.diasDeLaSemana, dia];
    cambiar({ diasDeLaSemana: dias });
  }

  function cambiarHora(indice: number, hora: string) {
    cambiar({
      horasRecomendadas: borrador.horasRecomendadas.map((h, i) =>
        i === indice ? hora : h,
      ),
    });
  }

  function cambiarPeriodicidad(cadaSemanas: number) {
    cambiar({
      cadaSemanas,
      // Al pasar de "todas las semanas" a otra cosa, la cuenta parte esta
      // semana: es lo que alguien espera al elegir "cada 2 semanas" un
      // miércoles, y el campo de abajo deja correrla.
      desde:
        borrador.cadaSemanas === 1 && cadaSemanas > 1 ? hoy : borrador.desde,
    });
  }

  // Una hora recién agregada y todavía vacía no es un error: no se guarda.
  const datos: DatosDeTareaDiaria = {
    ...borrador,
    horasRecomendadas: borrador.horasRecomendadas.filter((h) => h !== ""),
  };

  async function guardar() {
    const pendientes = revisarTareaDiaria(datos);
    setFaltas(pendientes);
    if (pendientes.length > 0) return;

    try {
      if (tarea) {
        await ejecutar((repo) => editarTareaDiaria(repo, tarea.id, datos));
        toast.success(`"${datos.titulo.trim()}" quedó actualizada`);
      } else {
        await ejecutar((repo) => crearTareaDiaria(repo, datos));
        toast.success(`"${datos.titulo.trim()}" ya está en la lista`);
      }
      onListo();
    } catch (problema) {
      toast.error("No pudimos guardarla", { description: mensajeDe(problema) });
    }
  }

  async function archivar() {
    if (!tarea) return;
    try {
      await ejecutar((repo) => archivarTareaDiaria(repo, tarea.id));
      toast(`"${tarea.titulo}" quedó archivada`, {
        description: "Deja de aparecer en el día. Lo ya marcado se conserva.",
      });
      onListo();
    } catch (problema) {
      toast.error("No pudimos archivarla", {
        description: mensajeDe(problema),
      });
    }
  }

  // Con lo que hay escrito, cuándo sería la próxima vez. Se calcula en el
  // render: cambia con cada día que se marca.
  const proxima =
    datos.diasDeLaSemana.length > 0
      ? proximaVez(
          {
            id: "borrador",
            activa: true,
            orden: 0,
            creadaEn: "",
            ...datos,
          },
          hoy,
        )
      : null;

  return (
    <>
      <SheetHeader>
        <SheetTitle>{tarea ? "Editar tarea" : "Nueva tarea"}</SheetTitle>
        <SheetDescription>
          El equipo la ve en su pestaña Tareas los días que toque.
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-5 overflow-y-auto px-5 pb-2">
        <div className="space-y-1.5">
          <Label htmlFor="tarea-titulo">Qué hay que hacer</Label>
          <Input
            id="tarea-titulo"
            value={borrador.titulo}
            onChange={(e) => cambiar({ titulo: e.target.value })}
            placeholder="Lavar el patio"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="tarea-instrucciones">Cómo (opcional)</Label>
          <Textarea
            id="tarea-instrucciones"
            value={borrador.instrucciones ?? ""}
            onChange={(e) => cambiar({ instrucciones: e.target.value })}
            placeholder="Con manguera y una tapita de detergente."
            rows={2}
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Qué días</legend>
          <div className="flex flex-wrap gap-1.5">
            {DIAS_DE_LA_SEMANA.map((d) => {
              const marcado = borrador.diasDeLaSemana.includes(d.dia);
              return (
                <button
                  key={d.dia}
                  type="button"
                  aria-pressed={marcado}
                  aria-label={d.nombre}
                  onClick={() => alternarDia(d.dia)}
                  className={cn(
                    "h-11 min-w-11 rounded-xl border px-2 text-sm font-semibold transition-colors",
                    marcado
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {d.corto}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {ATAJOS_DE_DIAS.map((atajo) => (
              <button
                key={atajo.etiqueta}
                type="button"
                onClick={() => cambiar({ diasDeLaSemana: atajo.dias })}
                className="text-primary text-xs font-semibold underline decoration-dotted underline-offset-4"
              >
                {atajo.etiqueta}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">
            A qué hora conviene (opcional)
          </legend>
          {borrador.horasRecomendadas.map((hora, indice) => (
            <div key={indice} className="flex items-center gap-2">
              <Input
                type="time"
                value={hora}
                aria-label={`Hora ${indice + 1}`}
                onChange={(e) => cambiarHora(indice, e.target.value)}
                className="max-w-40"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Quitar la hora ${indice + 1}`}
                onClick={() =>
                  cambiar({
                    horasRecomendadas: borrador.horasRecomendadas.filter(
                      (_, i) => i !== indice,
                    ),
                  })
                }
              >
                <X />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              cambiar({
                horasRecomendadas: [...borrador.horasRecomendadas, ""],
              })
            }
          >
            <Plus />
            {borrador.horasRecomendadas.length === 0
              ? "Agregar una hora"
              : "Agregar otra hora"}
          </Button>
          <p className="text-muted-foreground text-xs text-pretty">
            Si se hace más de una vez al día, agrega una hora por cada vez: el
            equipo marca cada una por separado. Sin hora, aparece al final de
            su lista.
          </p>
        </fieldset>

        <div className="space-y-1.5">
          <Label htmlFor="tarea-periodicidad">Cada cuánto</Label>
          <Select
            id="tarea-periodicidad"
            value={borrador.cadaSemanas}
            onChange={(e) => cambiarPeriodicidad(Number(e.target.value))}
          >
            {NEGOCIO.tareasDiarias.opcionesDeSemanas.map((semanas) => (
              <option key={semanas} value={semanas}>
                {conMayuscula(describirPeriodicidad(semanas))}
              </option>
            ))}
          </Select>
        </div>

        {borrador.cadaSemanas > 1 && (
          <div className="space-y-1.5">
            <Label htmlFor="tarea-desde">La primera semana que toca</Label>
            <Input
              id="tarea-desde"
              type="date"
              value={borrador.desde}
              onChange={(e) => cambiar({ desde: e.target.value })}
              className="max-w-52"
            />
            {/* El campo de fecha se ve en el formato del navegador, que
                puede no ser el chileno: por eso va escrita debajo. */}
            <p className="text-muted-foreground text-xs text-pretty">
              {/^\d{4}-\d{2}-\d{2}$/.test(borrador.desde) && (
                <>
                  La semana del lunes{" "}
                  {formatearFecha(lunesDe(borrador.desde))}.{" "}
                </>
              )}
              Cualquier día de esa semana sirve: desde ahí se cuenta.
            </p>
          </div>
        )}

        {proxima && (
          <p className="bg-secondary/50 rounded-xl p-3 text-sm text-pretty">
            Próxima vez:{" "}
            <strong className="font-semibold">
              {describirDia(proxima, hoy)}
            </strong>
            .
          </p>
        )}

        {faltas.length > 0 && (
          <ul
            role="alert"
            className="bg-destructive/10 text-destructive space-y-1 rounded-xl p-3 text-sm"
          >
            {faltas.map((falta) => (
              <li key={falta}>{falta}</li>
            ))}
          </ul>
        )}
      </div>

      <SheetFooter>
        <Button size="xl" disabled={ocupado} onClick={guardar}>
          {tarea ? <Save /> : <Plus />}
          {ocupado ? "Guardando…" : tarea ? "Guardar cambios" : "Crear tarea"}
        </Button>
        {tarea && (
          <Button variant="outline" disabled={ocupado} onClick={archivar}>
            <Archive />
            Archivar
          </Button>
        )}
      </SheetFooter>
    </>
  );
}
