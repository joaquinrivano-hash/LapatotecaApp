/**
 * Todo el tiempo del negocio ocurre en America/Santiago.
 *
 * Nunca uses `new Date().getHours()` ni `toLocaleDateString()` sueltos en la
 * app: la hora del navegador no es la hora de La Patoteca, y un check-out a
 * las 19:30 define un cobro.
 */

import { TZDate } from "@date-fns/tz";
import { differenceInMinutes, format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { NEGOCIO } from "@/lib/config/negocio";
import type { FechaISO, InstanteISO } from "@/lib/types";

export const ZONA_HORARIA = NEGOCIO.zonaHoraria;

export type EntradaFecha = Date | string | number;

function aDate(valor: EntradaFecha): Date {
  if (valor instanceof Date) return valor;
  if (typeof valor === "number") return new Date(valor);
  return parseISO(valor);
}

/** Una fecha sin hora: "2026-09-21". */
const SOLO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** El mismo instante, leído con el reloj de Santiago. */
export function enZona(valor: EntradaFecha): TZDate {
  // "2026-09-21" no es un instante: es un día del calendario de Santiago. Si
  // se lo deja leer como ISO, se entiende como medianoche del reloj de quien
  // mira, y desde cualquier zona al este de Chile (un servidor en UTC, un
  // dueño de viaje en Madrid) el día se corre al anterior.
  //
  // Se ancla al mediodía, no a la medianoche: en Chile el cambio de horario
  // de verano ocurre a las 24:00, así que hay días cuya medianoche no existe.
  if (typeof valor === "string" && SOLO_FECHA.test(valor)) {
    return new TZDate(instanteEn(valor, 12 * 60), ZONA_HORARIA);
  }
  return new TZDate(aDate(valor), ZONA_HORARIA);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/* ── Día del calendario ────────────────────────────────────────────── */

/** El día de Santiago al que pertenece este instante: "2026-09-21". */
export function fechaISO(valor: EntradaFecha): FechaISO {
  return format(enZona(valor), "yyyy-MM-dd");
}

/** El mes al que pertenece: "2026-09". */
export function mesISO(valor: EntradaFecha): string {
  return format(enZona(valor), "yyyy-MM");
}

export function hoyISO(ahora: EntradaFecha = new Date()): FechaISO {
  return fechaISO(ahora);
}

/**
 * Aritmética de calendario pura (en UTC a propósito: sumar días no debe
 * moverse por cambios de horario de verano).
 */
export function primerDiaDelMes(fecha: FechaISO): FechaISO {
  return `${fecha.slice(0, 7)}-01`;
}

/**
 * Cuenta con `Date.UTC` y no con la zona de Santiago a propósito: cuántos días
 * tiene un mes no depende del huso, y usar UTC evita que un cambio de horario
 * se meta en una cuenta de calendario.
 */
export function ultimoDiaDelMes(fecha: FechaISO): FechaISO {
  const [anio, mes] = fecha.split("-").map(Number);
  const dias = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return `${fecha.slice(0, 7)}-${String(dias).padStart(2, "0")}`;
}

export function sumarDias(fecha: FechaISO, dias: number): FechaISO {
  const [a, m, d] = fecha.split("-").map(Number);
  const r = new Date(Date.UTC(a, m - 1, d) + dias * 86_400_000);
  return `${r.getUTCFullYear()}-${pad(r.getUTCMonth() + 1)}-${pad(r.getUTCDate())}`;
}

export function diasEntre(desde: FechaISO, hasta: FechaISO): number {
  const t = (f: FechaISO) => {
    const [a, m, d] = f.split("-").map(Number);
    return Date.UTC(a, m - 1, d);
  };
  return Math.round((t(hasta) - t(desde)) / 86_400_000);
}

/** Lista inclusiva de días entre dos fechas. */
export function rangoFechas(desde: FechaISO, hasta: FechaISO): FechaISO[] {
  const dias: FechaISO[] = [];
  for (let f = desde; diasEntre(f, hasta) >= 0; f = sumarDias(f, 1)) {
    dias.push(f);
  }
  return dias;
}

/** 0 = domingo … 6 = sábado, según el calendario de Santiago. */
export function diaDeSemana(fecha: FechaISO): number {
  return enZona(instanteEn(fecha, 12 * 60)).getDay();
}

export function esFinDeSemana(fecha: FechaISO): boolean {
  const dia = diaDeSemana(fecha);
  return dia === 0 || dia === 6;
}

/* ── Hora del día ──────────────────────────────────────────────────── */

/** Minutos transcurridos desde la medianoche de Santiago. 07:30 → 450. */
export function minutosDelDia(valor: EntradaFecha): number {
  const z = enZona(valor);
  return z.getHours() * 60 + z.getMinutes();
}

/** "07:30" → 450. */
export function minutosDesdeHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** 450 → "07:30". */
export function hhmmDesdeMinutos(minutos: number): string {
  const m = ((minutos % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/**
 * Construye el instante exacto que corresponde a una hora local de Santiago.
 * `instanteEn("2026-09-21", 450)` = las 07:30 de ese día en Providencia.
 */
export function instanteEn(fecha: FechaISO, minutosDelDia: number): InstanteISO {
  const [a, m, d] = fecha.split("-").map(Number);
  const z = TZDate.tz(
    ZONA_HORARIA,
    a,
    m - 1,
    d,
    Math.floor(minutosDelDia / 60),
    minutosDelDia % 60,
    0,
    0,
  );
  return new Date(z.getTime()).toISOString();
}

/** Igual que `instanteEn`, pero con la hora escrita: ("2026-09-21", "07:30"). */
export function instanteEnHora(fecha: FechaISO, hhmm: string): InstanteISO {
  return instanteEn(fecha, minutosDesdeHHMM(hhmm));
}

/* ── Diferencias ───────────────────────────────────────────────────── */

export function minutosEntre(desde: EntradaFecha, hasta: EntradaFecha): number {
  return differenceInMinutes(aDate(hasta), aDate(desde));
}

export function horasEntre(desde: EntradaFecha, hasta: EntradaFecha): number {
  return minutosEntre(desde, hasta) / 60;
}

/* ── Formato para la UI ────────────────────────────────────────────── */

function fmt(valor: EntradaFecha, patron: string): string {
  return format(enZona(valor), patron, { locale: es });
}

/** "21-09-2026" */
export function formatearFechaCorta(valor: EntradaFecha): string {
  return fmt(valor, "dd-MM-yyyy");
}

/** "21 de septiembre" */
export function formatearFecha(valor: EntradaFecha): string {
  return fmt(valor, "d 'de' MMMM");
}

/** "domingo 21 de septiembre", sin el año: para algo que pasó hace poco. */
export function formatearDiaLargo(valor: EntradaFecha): string {
  return fmt(valor, "EEEE d 'de' MMMM");
}

/** "domingo 21 de septiembre de 2026" */
export function formatearFechaLarga(valor: EntradaFecha): string {
  return fmt(valor, "EEEE d 'de' MMMM 'de' yyyy");
}

/**
 * El día dicho como lo diría una persona, mirado desde `hoy`:
 * "hoy jueves 22 de octubre", "mañana viernes 23 de octubre",
 * "el próximo jueves 29 de octubre" (dentro de la semana que viene) y
 * "el jueves 5 de noviembre" más allá. Sin año: lo que está cerca no lo
 * necesita, y "2026-10-22" obliga a quien lee a hacer la cuenta.
 */
export function describirDia(fecha: FechaISO, hoy: FechaISO): string {
  const dia = fmt(fecha, "EEEE d 'de' MMMM");
  const faltan = diasEntre(hoy, fecha);
  if (faltan === 0) return `hoy ${dia}`;
  if (faltan === 1) return `mañana ${dia}`;
  if (faltan > 1 && faltan <= 7) return `el próximo ${dia}`;
  return `el ${dia}`;
}

/** "dom 21 sep" */
export function formatearDiaMes(valor: EntradaFecha): string {
  return fmt(valor, "EEE d MMM");
}

/** "lun". Para la tira de días del calendario, donde no cabe más. */
export function formatearDiaSemanaCorto(valor: EntradaFecha): string {
  return fmt(valor, "EEE");
}

/** "28", el número del día dentro del mes. */
export function formatearNumeroDeDia(valor: EntradaFecha): string {
  return fmt(valor, "d");
}

/** "21 sep", sin el día de la semana. Para ejes de gráficos. */
export function formatearDiaMesCorto(valor: EntradaFecha): string {
  return fmt(valor, "d MMM");
}

/** "07:30" */
export function formatearHora(valor: EntradaFecha): string {
  return fmt(valor, "HH:mm");
}

/** "07:30 a 19:00" */
export function formatearRangoHoras(
  desde: EntradaFecha,
  hasta: EntradaFecha,
): string {
  return `${formatearHora(desde)} a ${formatearHora(hasta)}`;
}

/** "septiembre 2026" */
export function formatearMes(valor: EntradaFecha): string {
  return fmt(valor, "MMMM yyyy");
}

/** "3 h 30 min", "45 min", "5 h" */
export function formatearDuracion(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = Math.round(minutos % 60);
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}
