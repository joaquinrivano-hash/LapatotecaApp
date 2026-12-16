"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { DoorOpen, PawPrint, Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CumpleanosDeHoy } from "@/components/shared/cumpleanos";
import { EstadoVacio } from "@/components/shared/estado-vacio";
import { OcupacionFranjas } from "@/components/shared/ocupacion-franjas";
import { Tile } from "@/components/shared/tile";
import {
  FilaAsistencia,
  type ItemAsistencia,
} from "@/components/staff/fila-asistencia";
import { FicharTurno } from "@/components/staff/fichar-turno";
import { ResumenComidas } from "@/components/staff/resumen-comidas";
import { ResumenTareas } from "@/components/staff/resumen-tareas";
import { useSesion } from "@/lib/store/sesion";
import { AgregarPerro } from "@/components/staff/agregar-perro";
import { avisarLlegada } from "@/components/staff/aviso-llegada";
import { FichaPerro } from "@/components/staff/ficha-perro";
import { itemsDelDia } from "@/components/staff/items";
import { useAccion, useConsulta } from "@/lib/hooks/use-consulta";
import {
  cargarDiaDeStaff,
  deshacerLlegadaJardin,
  hoyDelStaff,
  registrarLlegadaHotel,
  registrarLlegadaJardin,
  registrarSalidaHotel,
  registrarSalidaJardin,
} from "@/lib/servicios/asistencia";
import { formatearCLP } from "@/lib/utils/moneda";
import { formatearDuracion, hhmmDesdeMinutos } from "@/lib/utils/fecha";

export default function Hoy() {
  const hoy = hoyDelStaff();
  // Quién está marcando. Firma cada llegada y cada salida, y es lo que
  // después deja ver en la planilla que el turno tuvo actividad.
  const yo = useSesion((s) => s.usuarioId);
  const dia = useConsulta((repo) => cargarDiaDeStaff(repo, hoy), [hoy]);
  const { ocupado, ejecutar } = useAccion();
  /** Qué perro tiene la ficha abierta. Se guarda el id, no el item: después
      de un check-in el item cambia y el guardado quedaría viejo. */
  const [fichaDe, setFichaDe] = useState<string | null>(null);

  const items = useMemo(
    () => (dia.datos ? itemsDelDia(dia.datos) : []),
    [dia.datos],
  );

  const ficha = items.find((i) => i.perro.id === fichaDe);

  const porLlegar = items.filter((i) => i.estado === "esperado");
  const adentro = items.filter((i) => i.estado === "presente");
  const cerrados = items.filter(
    (i) => i.estado === "cerrado" || i.estado === "no_llego",
  );

  async function llego(item: ItemAsistencia) {
    const ahora = new Date().toISOString();
    await ejecutar(async (repo) => {
      // `yo` firma la marca. En el prototipo no hay cuentas, así que va sin
      // firma y la planilla lo muestra como "no se sabe" — que es la verdad.
      if (item.linea === "hotel") {
        await registrarLlegadaHotel(repo, item.id, ahora, ahora, yo);
      } else {
        await registrarLlegadaJardin(repo, item.id, ahora, ahora, yo);
      }
    });
    avisarLlegada(item.perro.nombre, ahora);
  }

  async function seFue(item: ItemAsistencia) {
    if (item.linea === "hotel") {
      const ahora = new Date().toISOString();
      const resultado = await ejecutar((repo) =>
        registrarSalidaHotel(repo, item.id, ahora, ahora, yo),
      );
      toast.success(`Se fue ${item.perro.nombre}`, {
        description:
          resultado.saldoPorCobrar > 0
            ? `Queda por cobrar ${formatearCLP(resultado.saldoPorCobrar)}.`
            : "Sin saldo pendiente.",
      });
      return;
    }

    const ahora = new Date().toISOString();
    const resultado = await ejecutar((repo) =>
      registrarSalidaJardin(repo, item.id, ahora, ahora, yo),
    );

    // El atraso se avisa en el momento, porque es lo que hay que conversar
    // con el dueño que está ahí parado. El monto NO: el recargo no se cobra
    // solo y la decisión no es de quien está entregando al perro. Poner un
    // precio en esta pantalla convertiría la entrega en una negociación.
    if (resultado.minutosDeAtraso > 0) {
      toast.warning(`Se fue ${item.perro.nombre}, fuera de horario`, {
        description: `${formatearDuracion(resultado.minutosDeAtraso)} después de las ${resultado.atrasoDesde}. Queda anotado.`,
      });
    } else {
      toast.success(`Se fue ${item.perro.nombre}`);
    }
  }

  /**
   * Corrige la hora real de una llegada o un retiro ya marcados.
   *
   * Vuelve a llamar al mismo servicio con la hora de verdad: el retiro del
   * jardín tiene que VOLVER A COTIZAR, porque de la hora real sale el tramo
   * del día y el recargo. Escribir el campo a mano habría dejado la hora
   * corregida y el cobro con el número viejo.
   */
  async function ajustarHora(
    item: ItemAsistencia,
    que: "llegada" | "retiro",
    nueva: string,
  ) {
    const ahora = new Date().toISOString();
    await ejecutar(async (repo) => {
      if (que === "llegada") {
        return item.linea === "hotel"
          ? registrarLlegadaHotel(repo, item.id, ahora, nueva)
          : registrarLlegadaJardin(repo, item.id, ahora, nueva);
      }
      return item.linea === "hotel"
        ? registrarSalidaHotel(repo, item.id, ahora, nueva)
        : registrarSalidaJardin(repo, item.id, ahora, nueva);
    });
    toast.success(`Hora corregida`, {
      description: `${item.perro.nombre}, ${que} a las ${nueva.slice(11, 16)}.`,
    });
  }

  async function deshacer(item: ItemAsistencia) {
    if (item.linea === "hotel") return;
    await ejecutar((repo) => deshacerLlegadaJardin(repo, item.id));
    toast(`${item.perro.nombre} volvió a "por llegar"`);
  }

  if (dia.cargando && !dia.datos) return <CargandoHoy />;
  if (!dia.datos) return null;

  const { ocupacion, capacidad, esperados, presentes } = dia.datos;

  return (
    <div className="space-y-4">
      <CumpleanosDeHoy hoy={hoy} />

      <div className="grid grid-cols-3 gap-2">
        <Tile etiqueta="Adentro" valor={presentes} icono={PawPrint} />
        <Tile
          etiqueta="Por llegar"
          valor={esperados}
          icono={DoorOpen}
          acento={esperados > 0 ? "neutro" : "neutro"}
        />
        <Tile
          etiqueta="Cupos"
          valor={`${ocupacion.pico}/${capacidad}`}
          icono={Users}
          acento={ocupacion.pico >= capacidad ? "alerta" : "neutro"}
        />
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Cómo se llena el día</CardTitle>
          {/* Sin nadie en la casa no hay hora del peak que nombrar. La
              versión anterior decía "0 a las 00:00", que es una hora
              inventada: el minuto cero es lo que devuelve la cuenta cuando
              no encontró nada, no un momento en que pasó algo. */}
          <p className="text-muted-foreground text-sm text-pretty">
            El cupo se mide por el momento más lleno, no por cuántos perros
            pasaron.{" "}
            {ocupacion.pico === 0 ? (
              <>Hoy todavía no hay nadie en la casa.</>
            ) : (
              <>
                Hoy el peak son{" "}
                <strong className="text-foreground">{ocupacion.pico}</strong> a
                las {hhmmDesdeMinutos(ocupacion.picoMinutoDelDia)}, con{" "}
                {ocupacion.perrosDistintos} perros distintos en el día.
              </>
            )}
          </p>
        </CardHeader>
        <CardContent>
          <OcupacionFranjas ocupacion={ocupacion} capacidad={capacidad} />
        </CardContent>
      </Card>

      <FicharTurno />

      <ResumenTareas hoy={hoy} />

      <ResumenComidas hoy={hoy} />

      <AgregarPerro />

      <Tabs defaultValue="por-llegar">
        <TabsList>
          <TabsTrigger value="por-llegar" className="px-2 min-[360px]:px-4">
            Por llegar
            {porLlegar.length > 0 && (
              <span className="bg-primary/15 text-primary rounded-full px-1.5 text-xs tabular-nums">
                {porLlegar.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="adentro" className="px-2 min-[360px]:px-4">
            Adentro
            {adentro.length > 0 && (
              <span className="bg-success/15 text-success rounded-full px-1.5 text-xs tabular-nums">
                {adentro.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="se-fueron" className="px-2 min-[360px]:px-4">
            Se fueron
          </TabsTrigger>
        </TabsList>

        <TabsContent value="por-llegar" className="mt-3 space-y-2">
          {porLlegar.length === 0 ? (
            /* "Ya llegaron todos" solo es cierto si alguien estaba
               esperado. En un día sin nadie agendado —una casa recién
               abierta, un feriado— decirlo suena a que el equipo se perdió
               algo. */
            <EstadoVacio
              titulo={
                adentro.length + cerrados.length > 0
                  ? "Ya llegaron todos"
                  : "No hay nadie agendado para hoy"
              }
              descripcion={
                adentro.length + cerrados.length > 0
                  ? "No queda nadie por marcar. Buen día."
                  : "Cuando haya reservas para hoy, van a aparecer acá para marcar la llegada."
              }
            />
          ) : (
            porLlegar.map((item) => (
              <FilaAsistencia
                key={`${item.linea}-${item.id}`}
                item={item}
                ocupado={ocupado}
                onLlego={llego}
                onAbrir={(i) => setFichaDe(i.perro.id)}
              />
            ))
          )}
        </TabsContent>

        <TabsContent value="adentro" className="mt-3 space-y-2">
          {adentro.length === 0 ? (
            <EstadoVacio
              titulo="No hay perros adentro"
              descripcion="Cuando marques una llegada, va a aparecer acá."
            />
          ) : (
            adentro.map((item) => (
              <FilaAsistencia
                key={`${item.linea}-${item.id}`}
                item={item}
                ocupado={ocupado}
                onSeFue={seFue}
                onDeshacer={item.linea === "jardin" ? deshacer : undefined}
                onAbrir={(i) => setFichaDe(i.perro.id)}
              />
            ))
          )}
        </TabsContent>

        <TabsContent value="se-fueron" className="mt-3 space-y-2">
          {cerrados.length === 0 ? (
            <EstadoVacio
              titulo="Todavía no se va nadie"
              descripcion="Acá queda el registro de los que ya salieron hoy."
            />
          ) : (
            cerrados.map((item) => (
              <FilaAsistencia
                key={`${item.linea}-${item.id}`}
                item={item}
                onAbrir={(i) => setFichaDe(i.perro.id)}
              />
            ))
          )}
        </TabsContent>
      </Tabs>

      <Sheet
        open={ficha !== undefined}
        onOpenChange={(v) => !v && setFichaDe(null)}
      >
        <SheetContent>
          {ficha && (
            <FichaPerro
              perro={ficha.perro}
              cliente={ficha.cliente}
              item={ficha}
              hoy={hoy}
              ocupado={ocupado}
              onAjustarHora={(que, nueva) => ajustarHora(ficha, que, nueva)}
              onAccion={(accion) => {
                setFichaDe(null);
                if (accion === "llego") void llego(ficha);
                else void seFue(ficha);
              }}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function CargandoHoy() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-56" />
      <Skeleton className="h-12" />
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-24" />
      ))}
    </div>
  );
}
