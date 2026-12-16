"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarCheck,
  Moon,
  Search,
  Ticket,
  UserPlus,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { PerroAvatar } from "@/components/shared/perro-avatar";
import { motivoParaNoRecibirlo } from "@/lib/rules/admision";
import { calcularRecargoPorLlegada } from "@/lib/rules/recargo-llegada";
import { PrecioCLP } from "@/components/shared/precio";
import { useAccion, useConsulta } from "@/lib/hooks/use-consulta";
import {
  opcionesDeRetiro,
  registrarIngreso,
  registrarNocheSinReserva,
  revisarIngreso,
} from "@/lib/servicios/asistencia";
import { useSesion } from "@/lib/store/sesion";
import { cn } from "@/lib/utils";
import { hhmmDesdeMinutos } from "@/lib/utils/fecha";
import type { Perro } from "@/lib/types";

/**
 * El perro que llegó sin reserva.
 *
 * La decisión de aceptarlo la toma quien está mirando al perro. Lo que hace
 * esta pantalla es ponerle enfrente lo que necesita saber —cupo, vacunas,
 * plan con saldo, cuánto va a salir— y después registrar la realidad.
 */
export function AgregarPerro({ onListo }: { onListo?: () => void }) {
  const [abierto, setAbierto] = useState(false);

  return (
    <>
      <Button
        variant="outline"
        size="lg"
        className="w-full"
        onClick={() => setAbierto(true)}
      >
        <UserPlus />
        Llegó un perro sin reserva
      </Button>

      <Sheet open={abierto} onOpenChange={setAbierto}>
        <SheetContent className="max-h-[92svh]">
          {abierto && (
            <Contenido
              onListo={() => {
                setAbierto(false);
                onListo?.();
              }}
            />
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

function Contenido({ onListo }: { onListo: () => void }) {
  const [texto, setTexto] = useState("");
  const [perro, setPerro] = useState<Perro | null>(null);
  const [finMinutos, setFinMinutos] = useState<number | null>(null);
  const [seQueda, setSeQueda] = useState(false);

  const encontrados = useConsulta(
    (repo) => (texto.trim() ? repo.perros.buscar(texto) : Promise.resolve([])),
    [texto],
  );

  if (perro) {
    return (
      <Revision
        perro={perro}
        finMinutos={finMinutos}
        seQueda={seQueda}
        onCambiarRetiro={(minutos) => {
          setFinMinutos(minutos);
          setSeQueda(false);
        }}
        onQuedarse={() => setSeQueda(true)}
        onVolver={() => setPerro(null)}
        onListo={onListo}
      />
    );
  }

  // Los que ya son clientes arriba; los demás igual se muestran, con el
  // motivo al lado. Esconderlos haría que quien busca a un perro que sabe
  // que existe piense que la app se equivocó.
  const resultados = [...(encontrados.datos ?? [])].sort(
    (a, b) =>
      Number(motivoParaNoRecibirlo(a) !== null) -
      Number(motivoParaNoRecibirlo(b) !== null),
  );

  return (
    <>
      <SheetHeader>
        <SheetTitle>¿Quién llegó?</SheetTitle>
        <SheetDescription>
          Busca por el nombre del perro o el de su dueño.
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-3 overflow-y-auto px-5 pb-4">
        <div className="relative">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2" />
          <Input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Pelusa, o la Javiera…"
            className="h-14 pl-12"
            autoFocus
          />
        </div>

        {!texto.trim() ? (
          <p className="text-muted-foreground py-6 text-center text-sm text-pretty">
            Solo perros que ya son clientes. Uno nuevo necesita su día de
            prueba antes de quedarse.
          </p>
        ) : encontrados.cargando ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : resultados.length === 0 ? (
          <p className="text-muted-foreground py-6 text-center text-sm">
            No encontramos a nadie con ese nombre.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {resultados.slice(0, 20).map((candidato) => {
              const motivo = motivoParaNoRecibirlo(candidato);
              const cuerpo = (
                <>
                  <PerroAvatar
                    id={candidato.id}
                    nombre={candidato.nombre}
                    fotoUrl={candidato.fotoUrl}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {candidato.nombre}
                    </span>
                    {/* La raza se trunca sin perder nada; el motivo NO, que
                        es justo el dato por el que ese perro está apagado.
                        Truncado se leía "Su día de prueba está agenda…". */}
                    <span
                      className={cn(
                        "text-muted-foreground block text-sm",
                        motivo ? "text-pretty" : "truncate",
                      )}
                    >
                      {motivo ?? `${candidato.raza} · ${candidato.pesoKg} kg`}
                    </span>
                  </span>
                </>
              );

              return (
                <li key={candidato.id}>
                  {motivo ? (
                    /* Sin día de prueba aprobado no se puede recibir, y esto
                       no se fuerza: la jornada completa en la casa es lo que
                       el día de prueba evalúa. Va apagado y con el motivo,
                       no escondido. */
                    <div
                      aria-disabled
                      className="flex w-full items-start gap-3 rounded-xl p-2 text-left opacity-55"
                    >
                      {cuerpo}
                      <Badge variant="outline" className="mt-0.5 shrink-0">
                        No es cliente
                      </Badge>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPerro(candidato)}
                      className="hover:bg-secondary/70 flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors"
                    >
                      {cuerpo}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {/* Una lista entera de filas apagadas deja a quien busca sin saber
            qué hacer. El día de prueba lo agenda el dueño desde su cuenta y
            lo aprueba Administración, así que eso es lo que hay que decirle
            —no es algo que se resuelva en la puerta. */}
        {resultados.length > 0 &&
          resultados.every((p) => motivoParaNoRecibirlo(p) !== null) && (
            <p className="text-muted-foreground px-2 pb-2 text-sm text-pretty">
              Ninguno puede quedarse todavía. El día de prueba lo agenda el
              dueño desde su cuenta y lo aprueba Administración.
            </p>
          )}
      </div>
    </>
  );
}

function Revision({
  perro,
  finMinutos,
  seQueda,
  onCambiarRetiro,
  onQuedarse,
  onVolver,
  onListo,
}: {
  perro: Perro;
  finMinutos: number | null;
  /** Se queda a dormir: entra como noche de hotel. */
  seQueda: boolean;
  onCambiarRetiro: (minutos: number) => void;
  onQuedarse: () => void;
  onVolver: () => void;
  onListo: () => void;
}) {
  const { ocupado, ejecutar } = useAccion();
  const yo = useSesion((s) => s.usuarioId);
  const opciones = opcionesDeRetiro();
  // `opcionesDeRetiro` garantiza al menos una opción, y siempre posterior a
  // ahora. El `19 * 60` que había acá era un precio de negocio hardcodeado
  // —el cierre— y además producía una estadía que terminaba antes de
  // empezar cuando el perro llegaba después de esa hora.
  const retiro = finMinutos ?? opciones[opciones.length - 1].minutos;

  const revision = useConsulta(
    (repo) =>
      revisarIngreso(repo, {
        perroId: perro.id,
        finEstimadoMinutos: retiro,
        seQuedaADormir: seQueda,
      }),
    [perro.id, retiro, seQueda],
  );

  async function registrar() {
    const forzar = !(revision.datos?.sinReparos ?? false);
    // Registrarlo es marcar su llegada: lleva la firma de quien lo hizo.
    const registrada = await ejecutar(async (repo) =>
      seQueda
        ? (
            await registrarNocheSinReserva(repo, {
              perroId: perro.id,
              forzar,
              marcadoPor: yo,
            })
          ).revision
        : (
            await registrarIngreso(repo, {
              perroId: perro.id,
              finEstimadoMinutos: retiro,
              forzar,
              marcadoPor: yo,
            })
          ).revision,
    );
    // Fuera del horario de atención se avisa, sin el monto: el recargo por
    // llegada lo decide Administración, no quien abre la puerta.
    const fueraDeHorario =
      calcularRecargoPorLlegada(registrada.inicio) !== null;
    const notas = [
      seQueda ? "Se queda a dormir: entra como noche de hotel." : null,
      forzar ? "Registrado con reparos: quedó anotado en el día." : null,
      fueraDeHorario
        ? "Llegó fuera de horario: queda anotado para Administración."
        : null,
    ].filter(Boolean);
    toast.success(`${perro.nombre} quedó adentro`, {
      description: notas.length > 0 ? notas.join(" ") : undefined,
    });
    onListo();
  }

  const datos = revision.datos;
  const yaEsta = datos
    ? datos.estadiaExistente !== null || datos.reservaExistente !== null
    : false;

  return (
    <>
      <SheetHeader>
        <div className="flex items-center gap-3">
          <PerroAvatar
            id={perro.id}
            nombre={perro.nombre}
            fotoUrl={perro.fotoUrl}
            tamano="lg"
          />
          <div className="min-w-0">
            <SheetTitle>{perro.nombre}</SheetTitle>
            <SheetDescription>
              {datos?.cliente
                ? `${datos.cliente.nombre} ${datos.cliente.apellido}`
                : perro.raza}
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>

      <div className="space-y-3 overflow-y-auto px-5 pb-4">
        {revision.cargando && !datos ? (
          <Skeleton className="h-40" />
        ) : !datos ? null : yaEsta ? (
          <p className="bg-secondary flex items-start gap-2 rounded-xl p-3 text-sm">
            <CalendarCheck className="mt-0.5 size-4 shrink-0" />
            <span>
              {datos.reservaExistente
                ? `${perro.nombre} ya tiene hotel en esas horas.`
                : `${perro.nombre} ya está agendado hoy.`}{" "}
              Márcale la llegada desde la lista de Hoy.
            </span>
          </p>
        ) : (
          <>
            <div className="space-y-2">
              <p className="text-sm font-semibold">¿Hasta qué hora se queda?</p>
              <div className="grid grid-cols-2 gap-2">
                {opciones.map((opcion) => (
                  <button
                    key={opcion.minutos}
                    type="button"
                    onClick={() => onCambiarRetiro(opcion.minutos)}
                    className={cn(
                      "rounded-xl border-2 px-3 py-3 text-sm font-semibold transition-all",
                      !seQueda && retiro === opcion.minutos
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground",
                    )}
                  >
                    {opcion.etiqueta}
                    <span className="block text-xs font-normal">
                      hasta {hhmmDesdeMinutos(opcion.minutos)}
                    </span>
                  </button>
                ))}
                {/* El que se queda a dormir paga noche de hotel, no horas de
                    jardín (lo decidió la dueña el 16-12-2026). Va siempre a
                    la vista: de noche es la pregunta que más importa. */}
                <button
                  type="button"
                  onClick={onQuedarse}
                  className={cn(
                    "col-span-2 flex items-center justify-center gap-2 rounded-xl border-2 px-3 py-3 text-sm font-semibold transition-all",
                    seQueda
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground",
                  )}
                >
                  <Moon className="size-4 shrink-0" />
                  <span>
                    Se queda a dormir
                    <span className="block text-xs font-normal">
                      noche de hotel, hasta mañana
                    </span>
                  </span>
                </button>
              </div>
            </div>

            <div className="bg-secondary/50 flex items-center justify-between gap-3 rounded-xl p-3">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Users className="size-4 shrink-0" />
                Cupos libres
              </span>
              <Badge
                variant={datos.cuposDisponibles > 0 ? "success" : "destructive"}
              >
                {datos.cuposDisponibles} de 25
              </Badge>
            </div>

            <div className="bg-secondary/50 flex items-center justify-between gap-3 rounded-xl p-3">
              <span className="flex items-center gap-2 text-sm font-semibold">
                {datos.linea === "hotel" ? (
                  <Moon className="size-4 shrink-0" />
                ) : (
                  <Ticket className="size-4 shrink-0" />
                )}
                {datos.linea === "hotel"
                  ? "Noche de hotel"
                  : datos.planDisponible
                    ? "Con plan vigente"
                    : "Día suelto"}
              </span>
              {datos.planDisponible ? (
                <Badge variant="jardin">
                  quedan{" "}
                  {datos.planDisponible.diasTotales -
                    datos.planDisponible.diasUsados}{" "}
                  días
                </Badge>
              ) : (
                <PrecioCLP monto={datos.cotizacionEstimada.total} />
              )}
            </div>

            {datos.admision.problemas.map((problema) => (
              <p
                key={problema.motivo}
                className="bg-warning/12 text-warning flex items-start gap-2 rounded-xl p-3 text-sm"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>{problema.mensaje}</span>
              </p>
            ))}

            {!datos.capacidad.hayCupo && (
              <p className="bg-destructive/10 text-destructive flex items-start gap-2 rounded-xl p-3 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>
                  A esta hora ya hay 25 perros. Si lo dejas entrar, el día
                  queda sobre el máximo.
                </span>
              </p>
            )}
          </>
        )}
      </div>

      <SheetFooter>
        {!yaEsta && (
          <Button
            size="xl"
            disabled={ocupado || revision.cargando || !datos}
            variant={datos?.sinReparos === false ? "destructive" : "default"}
            onClick={registrar}
          >
            <UserPlus />
            {datos?.sinReparos === false
              ? "Registrar de todas formas"
              : `Dejar entrar a ${perro.nombre}`}
          </Button>
        )}
        <Button variant="ghost" size="lg" onClick={onVolver}>
          Buscar otro perro
        </Button>
      </SheetFooter>
    </>
  );
}
