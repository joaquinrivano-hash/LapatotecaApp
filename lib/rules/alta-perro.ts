/**
 * Qué le falta a una ficha nueva y qué le impide entrar.
 *
 * Es distinto de `admision.ts`: eso decide si el perro puede quedarse en la
 * casa un día concreto; esto decide si el formulario está completo y si vale
 * la pena seguir. Un perro puede tener la ficha impecable y no ser admitido, y
 * al revés.
 *
 * Qué es obligatorio lo decide Administración (`Configuracion`), así que las
 * reglas la reciben en vez de leerla: siguen siendo puras y se pueden probar
 * con cualquier combinación.
 */

import { NEGOCIO } from "@/lib/config/negocio";
import {
  excedePeso,
  faltaCastracion,
  nombreVacuna,
} from "@/lib/rules/admision";
import {
  vigenciaAntiparasitario,
  vigenciaVacuna,
} from "@/lib/rules/perro";
import {
  MARCAS_ANTIPARASITARIO,
  MARCAS_COMIDA,
  RAZAS_FRECUENTES,
} from "@/lib/data/catalogos";
import { diasEntre } from "@/lib/utils/fecha";
import type {
  Alimentacion,
  Antiparasitario,
  CampoDeAlta,
  Configuracion,
  FechaISO,
  Sexo,
  TipoVacuna,
} from "@/lib/types";

export interface VacunaDeclarada {
  tipo: TipoVacuna;
  /** Cuándo se la pusieron, que es lo que está escrito en el carnet. */
  fechaAplicacion?: FechaISO;
}

/**
 * La ficha como viene del formulario: todo puede faltar, incluido
 * `esterilizado`, que arranca sin elegir a propósito.
 */
export interface BorradorDePerro {
  nombre?: string;
  raza?: string;
  pesoKg?: number;
  sexo?: Sexo;
  esterilizado?: boolean;
  fechaNacimiento?: FechaISO;
  fotoUrl?: string;
  carnetVacunasUrls?: string[];
  vacunas?: VacunaDeclarada[];
  antiparasitario?: Antiparasitario;
  alimentacion?: Alimentacion;
}

export interface FaltanteDeAlta {
  /** Para que la pantalla marque el campo que falta. */
  campo: string;
  mensaje: string;
}

/** La configuración de fábrica, para la primera vez y para "volver a lo de siempre". */
export function configuracionPorDefecto(
  ahora: string = new Date().toISOString(),
): Configuracion {
  return {
    vacunasObligatorias: [...NEGOCIO.admision.vacunasObligatorias],
    duracionVacunasMeses: { ...NEGOCIO.admision.duracionVacunasMeses },
    camposObligatorios: [...NEGOCIO.altaDePerro.camposObligatorios],
    catalogos: {
      razas: [...RAZAS_FRECUENTES],
      marcasComida: [...MARCAS_COMIDA],
      marcasAntiparasitario: [...MARCAS_ANTIPARASITARIO],
    },
    whatsappDeContacto: "",
    transferencia: { ...NEGOCIO.transferencia },
    actualizadoEn: ahora,
  };
}

function exige(configuracion: Configuracion, campo: CampoDeAlta): boolean {
  return configuracion.camposObligatorios.includes(campo);
}

function alimentacionCompleta(alimentacion: Alimentacion | undefined): boolean {
  if (!alimentacion) return false;

  // Que no coma acá es una respuesta, no un campo en blanco: el equipo
  // necesita leerla tanto como leería la ración. Exigirle además la marca y
  // las tazas sería exigirle datos de una comida que no va a servir.
  if (alimentacion.noComeAca) return true;

  // Sin pellet lo que vale es con qué se reemplaza. Pedirle igual la marca
  // del pellet dejaría el alta trancada sin salida.
  if (alimentacion.noComePellet) {
    return Boolean(alimentacion.mezclarCon?.trim());
  }

  if (!alimentacion.unidad) return false;

  // Con "otra" lo cuenta todo con sus palabras, y la marca va ahí dentro si
  // importa ("un sobre de Pedigree…"). Exigirle además elegir una del
  // catálogo —que la pantalla ni siquiera le muestra, porque no hay
  // cantidades que mostrar— dejaría el alta trancada pidiendo algo que no
  // se puede llenar.
  if (alimentacion.unidad === "otra") {
    return (
      Boolean(alimentacion.queCome?.trim()) &&
      (alimentacion.raciones ?? []).some((r) => r.comidas.length > 0)
    );
  }

  if (!alimentacion.marca?.trim()) return false;

  const raciones = alimentacion.raciones ?? [];
  // Todas las raciones tienen que estar completas, no solo la primera: media
  // ración anotada es peor que ninguna, porque parece que está.
  return (
    raciones.length > 0 &&
    raciones.every(
      (racion) =>
        racion.cantidad !== undefined &&
        racion.cantidad > 0 &&
        racion.comidas.length > 0,
    )
  );
}

/* ── Lo que falta llenar ───────────────────────────────────────────── */

export function revisarAltaDePerro(
  borrador: BorradorDePerro,
  configuracion: Configuracion,
  hoy: FechaISO,
): FaltanteDeAlta[] {
  const faltan: FaltanteDeAlta[] = [];

  if (!borrador.nombre?.trim()) {
    faltan.push({ campo: "nombre", mensaje: "Falta su nombre." });
  }
  if (!borrador.raza?.trim()) {
    faltan.push({ campo: "raza", mensaje: "Falta la raza." });
  }
  if (!borrador.pesoKg || borrador.pesoKg <= 0) {
    faltan.push({ campo: "pesoKg", mensaje: "Falta el peso." });
  }
  if (!borrador.sexo) {
    faltan.push({ campo: "sexo", mensaje: "Falta decir si es macho o hembra." });
  }

  // Sin valor por defecto: que el dueño lo elija, no que acepte el nuestro.
  if (borrador.esterilizado === undefined) {
    faltan.push({
      campo: "esterilizado",
      mensaje: "Falta decir si está castrado.",
    });
  }

  if (exige(configuracion, "fechaNacimiento") && !borrador.fechaNacimiento) {
    faltan.push({
      campo: "fechaNacimiento",
      mensaje: "Falta la fecha de nacimiento.",
    });
  }
  if (borrador.fechaNacimiento && borrador.fechaNacimiento > hoy) {
    faltan.push({
      campo: "fechaNacimiento",
      mensaje: "La fecha de nacimiento no puede ser futura.",
    });
  }

  if (exige(configuracion, "foto") && !borrador.fotoUrl) {
    faltan.push({ campo: "fotoUrl", mensaje: "Falta la foto del perrito." });
  }

  if (
    exige(configuracion, "carnetVacunas") &&
    (borrador.carnetVacunasUrls ?? []).length === 0
  ) {
    faltan.push({
      campo: "carnetVacunasUrls",
      mensaje: "Faltan las fotos del carnet de vacunación.",
    });
  }

  for (const tipo of configuracion.vacunasObligatorias) {
    const declarada = borrador.vacunas?.find((v) => v.tipo === tipo);
    if (!declarada?.fechaAplicacion) {
      faltan.push({
        campo: `vacuna-${tipo}`,
        mensaje: `Falta cuándo le pusieron la ${nombreVacuna(tipo)}.`,
      });
    } else if (declarada.fechaAplicacion > hoy) {
      faltan.push({
        campo: `vacuna-${tipo}`,
        mensaje: `La ${nombreVacuna(tipo)} no puede tener fecha futura.`,
      });
    }
  }

  if (exige(configuracion, "antiparasitario") && !borrador.antiparasitario) {
    faltan.push({
      campo: "antiparasitario",
      mensaje: "Falta el antiparasitario: cuándo se lo diste y cuánto le dura.",
    });
  }

  if (
    exige(configuracion, "alimentacion") &&
    !alimentacionCompleta(borrador.alimentacion)
  ) {
    faltan.push({
      campo: "alimentacion",
      mensaje: "Falta la comida: marca, cuánto y en qué comidas.",
    });
  }

  return faltan;
}

/* ── Lo que impide entrar, y lo que solo avisa ─────────────────────── */

export interface ReparoDeAlta {
  mensaje: string;
  /**
   * `true` cuando no tiene vuelta y por eso impide crear la cuenta.
   *
   * Son dos, y ninguno tiene excepción (lo definió la dueña el 25-12-2026):
   * el peso sobre el máximo y el macho sin castrar. Hasta ese día el peso
   * se conversaba —la cuenta se creaba y Administración podía habilitar al
   * perro— y al cachorro de menos de 7 meses no se le pedía la castración.
   *
   * Una vacuna o un antiparasitario vencidos tienen vuelta —se renuevan
   * antes de venir—, así que avisan y dejan seguir: rechazar ahí sería
   * perder a un cliente por algo que se arregla en una visita al
   * veterinario.
   */
  bloquea: boolean;
}

/**
 * Lo que no deja inscribir a un perro, sin vuelta y sin excepción.
 *
 * Va aparte de `reparosDeAlta` porque vale para TODA alta, también la que
 * hace Administración desde Clientes, que no pasa por el formulario largo
 * ni tiene vacunas que revisar. La regla es la misma que después revisa la
 * admisión al reservar (`excedePeso`, `faltaCastracion`): si el alta dejara
 * pasar a un perro que nunca va a poder agendar, sería una cuenta que no
 * sirve para nada.
 */
export function impedimentosDeInscripcion(perro: {
  pesoKg?: number;
  sexo?: BorradorDePerro["sexo"];
  esterilizado?: boolean;
}): string[] {
  const impedimentos: string[] = [];

  if (excedePeso(perro)) {
    impedimentos.push(
      `Recibimos perritos de hasta ${NEGOCIO.admision.pesoMaximoKg} kg, así que no podemos inscribirlo.`,
    );
  }

  if (faltaCastracion(perro)) {
    impedimentos.push(
      "Los machos tienen que estar castrados para inscribirse, también los cachorros.",
    );
  }

  return impedimentos;
}

export function reparosDeAlta(
  borrador: BorradorDePerro,
  configuracion: Configuracion,
  hoy: FechaISO,
): ReparoDeAlta[] {
  const reparos: ReparoDeAlta[] = [];

  reparos.push(
    ...impedimentosDeInscripcion(borrador).map((mensaje) => ({
      mensaje,
      bloquea: true,
    })),
  );

  const vencidas = vacunasVencidas(borrador, configuracion, hoy);
  if (vencidas.length > 0) {
    reparos.push({
      mensaje: `Según esa fecha, la ${vencidas.map(nombreVacuna).join(" y la ")} ${vencidas.length === 1 ? "está vencida" : "están vencidas"}. Puedes crear la cuenta igual, pero sin ponerla al día no podemos recibirlo el día de prueba.`,
      bloquea: false,
    });
  }

  if (
    NEGOCIO.admision.exigeDesparasitacion &&
    borrador.antiparasitario?.ultimaAplicacion &&
    diasEntre(hoy, vigenciaAntiparasitario(borrador.antiparasitario)) < 0
  ) {
    reparos.push({
      mensaje:
        "Según esa fecha, el antiparasitario está vencido. Puedes crear la cuenta igual, pero sin ponerlo al día no podemos recibirlo el día de prueba.",
      bloquea: false,
    });
  }

  return reparos;
}

/** Vacunas obligatorias cuya vigencia ya pasó, según lo que declaró el dueño. */
export function vacunasVencidas(
  borrador: BorradorDePerro,
  configuracion: Configuracion,
  hoy: FechaISO,
): TipoVacuna[] {
  return configuracion.vacunasObligatorias.filter((tipo) => {
    const declarada = borrador.vacunas?.find((v) => v.tipo === tipo);
    if (!declarada?.fechaAplicacion) return false;

    const vence = vigenciaVacuna(
      declarada.fechaAplicacion,
      configuracion.duracionVacunasMeses[tipo],
    );
    return diasEntre(hoy, vence) < 0;
  });
}
