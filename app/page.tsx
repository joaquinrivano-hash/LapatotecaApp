import Image from "next/image";
import {
  Bath,
  Car,
  Check,
  Clock,
  Footprints,
  MapPin,
  Moon,
  Sun,
  Tag,
  Ticket,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PRECIOS_DEL_AFICHE } from "@/components/shared/tabla-precios";
import { InterruptorDelPrototipo } from "@/components/shared/interruptor-prototipo";
import { Card, CardContent } from "@/components/ui/card";
import {
  AccionesPortada,
  BotonAgendar,
  CabeceraPublica,
} from "@/components/shared/cabecera-publica";
import { NEGOCIO } from "@/lib/config/negocio";
import { PRECIOS } from "@/lib/config/precios";
import { formatearCLP } from "@/lib/utils/moneda";

/**
 * Las fotos son de perros reales de la casa, no de un banco de imágenes.
 * Las de las tarjetas las eligió la casa (carpeta "FOTOS APP LAPATOTECA /
 * PAGINA INICIO" de su Drive, 4-12-2026) y viven en `public/fotos/portada`,
 * en JPG y sin los datos del celular: dos venían en HEIC, que la mayoría de
 * los navegadores no muestra, y el EXIF de una foto de iPhone trae dónde se
 * sacó. Las demás son del folleto de agosto 2026.
 */
interface Servicio {
  icono: LucideIcon;
  titulo: string;
  foto: string;
  alt: string;
  /**
   * Dónde se ancla el recorte. Las tarjetas son apaisadas y una foto
   * vertical se recorta al centro, que en un perro sentado es el pecho:
   * "top" deja la cara, que es lo que hace mirar la tarjeta.
   */
  encuadre?: string;
  bajada: string;
  /**
   * Etiqueta y monto, o etiqueta y DOS montos cuando el precio depende de
   * algo más —el horario, en los traslados—. Con dos montos hay que dar
   * `columnas`, que los encabeza.
   */
  filas: readonly (readonly [string, number] | readonly [string, number, number])[];
  /** Encabezados de las dos columnas de precio. */
  columnas?: readonly [string, string];
  /** Beneficios que no son un precio, destacados bajo la lista. */
  descuentos?: readonly string[];
  nota?: string;
}

const SERVICIOS: Servicio[] = [
  {
    icono: Sun,
    titulo: "Jardín de día",
    foto: "/fotos/jardin.jpg",
    alt: "Dos perros jugando en el pasto frente al muro de colores de la casa",
    bajada: `Guardería de ${NEGOCIO.jardin.horaApertura}:00 a ${NEGOCIO.jardin.horaCierre}:00. Perfecto para que pase el día acompañado.`,
    filas: [
      [`Menos de ${NEGOCIO.jardin.horasJornadaCorta} h`, PRECIOS.jardin.jornadaCorta],
      [
        `De ${NEGOCIO.jardin.horasJornadaCorta} a ${NEGOCIO.jardin.horasJornadaMedia} h`,
        PRECIOS.jardin.jornadaMedia,
      ],
      [`Más de ${NEGOCIO.jardin.horasJornadaMedia} h`, PRECIOS.jardin.jornadaLarga],
    ] as const,
  },
  {
    icono: Ticket,
    titulo: "Planes de jardín",
    foto: "/fotos/portada/planes.jpg",
    alt: "Un grupo de perros sentados en el piso de la casa, mirando a la cámara",
    // Primero para qué sirve, después la regla: "mensuales y por
    // adelantado" no le dice a nadie si esto es para su perro.
    bajada:
      "Para que tu perrito venga seguido: eliges cuántos días al mes y, mientras más sean, menos cuesta cada uno. Si viene todos los días, el pase libre.",
    // Los tramos salen de la config: el día que cambie un precio, la tarjeta
    // cambia sola. Un monto escrito acá sería un precio que se desactualiza
    // sin que nadie se entere.
    filas: [
      ...PRECIOS.planes.tramosPorDia.map(
        (t) =>
          [
            t.hastaDias === null
              ? `Más de ${t.desdeDias - 1} días, por día`
              : `De ${t.desdeDias} a ${t.hastaDias} días, por día`,
            t.precioPorDia,
          ] as const,
      ),
      ["Pase libre, al mes", PRECIOS.planes.paseLibre] as const,
    ],
    nota: `Mínimo ${NEGOCIO.planes.minimoDias} días, de lunes a viernes. Se pagan por adelantado y valen hasta fin de mes: los días que no use no pasan al siguiente.`,
  },

  {
    icono: Moon,
    titulo: "Hotel",
    foto: "/fotos/portada/hotel.jpg",
    alt: "Perros descansando en las camas y los cojines de una pieza de la casa",
    bajada: "¡Estadía por una o varias noches!",
    filas: [
      ["Por hora", PRECIOS.hotel.horaExtra],
      ["24 horas", PRECIOS.hotel.bloque24h],
    ] as const,
    descuentos: [
      `Desde ${NEGOCIO.hotel.nochesParaDescuento10} noches, 10% de descuento`,
      `Desde ${NEGOCIO.hotel.nochesParaDescuento15} noches, 15% de descuento`,
    ],
    nota: `Reserva con ${Math.round(NEGOCIO.hotel.fraccionAbono * 100)}% de abono.`,
  },
  {
    icono: Bath,
    titulo: "Spa",
    foto: "/fotos/portada/spa.jpg",
    encuadre: "object-top",
    alt: "Perro recién bañado con un pañuelo de huellas, sentado sobre una manta rosada",
    bajada: "Te lo entregamos limpiecito.",
    // El afiche es una matriz de pelo por tamaño, así que la tarjeta
    // también: con "precios desde" el dueño no sabe cuál es el suyo. Las
    // filas salen de `PRECIOS_DEL_AFICHE`, que es la misma tabla que ve
    // quien está agendando en el portal.
    columnas: PRECIOS_DEL_AFICHE.spa.columnas,
    filas: PRECIOS_DEL_AFICHE.spa.filas,
    nota: PRECIOS_DEL_AFICHE.spa.nota,
  },
  {
    icono: Footprints,
    titulo: "Paseos",
    foto: "/fotos/portada/paseos.jpg",
    alt: "Perro blanco con arnés rosado, feliz en su paseo por la vereda",
    bajada:
      "Puedes incluir paseos a la estadía de tu perrito. Sector Providencia.",
    filas: PRECIOS_DEL_AFICHE.paseo.filas,
    descuentos: PRECIOS_DEL_AFICHE.paseo.extras,
    nota: PRECIOS_DEL_AFICHE.paseo.nota,
  },
  {
    icono: Car,
    titulo: "Traslados",
    foto: "/fotos/portada/traslados.jpg",
    // Las orejas llegan casi al borde de arriba: al centro se cortan.
    encuadre: "object-top",
    alt: "Perro con arnés y cinturón de seguridad, sentado en el asiento del auto",
    bajada:
      "Cada perrito viaja solo, junto a su debido cinturón de seguridad.",
    // La tarifa de punta no es letra chica: es el doble de información que
    // el dueño necesita para saber cuánto le va a salir. Decir solo "en
    // punta sube" lo obliga a preguntar.
    columnas: PRECIOS_DEL_AFICHE.traslado.columnas,
    filas: PRECIOS_DEL_AFICHE.traslado.filas,
    nota: `${PRECIOS_DEL_AFICHE.traslado.nota} Cubrimos parte de Providencia, Ñuñoa, Las Condes, La Reina, Peñalolén, Vitacura y Macul.`,
  },
];

const REQUISITOS = [
  `Hasta ${NEGOCIO.admision.pesoMaximoKg} kg`,
  "Machos esterilizados",
  "Vacunas óctuple, antirrábica y KC al día",
  "Desparasitación interna y externa al día",
  "Sociable",
  `Día de prueba aprobado (${formatearCLP(PRECIOS.diaDePrueba)})`,
];

/**
 * Los tres beneficios de la portada.
 *
 * El emoji viene con el texto y hace de icono: no se le suma uno de la
 * librería encima, que sería decir lo mismo dos veces.
 */
const PROMESAS = [
  {
    emoji: "🏠",
    titulo: "Sin jaulas ni caniles",
    texto:
      "Los perritos andan libres por la casa y el patio, con acceso a sillones, camas y zonas de descanso.",
  },
  {
    emoji: "💗",
    titulo: "Siempre acompañados",
    texto:
      "Tenemos un equipo dedicado que los acompaña durante toda la jornada: nunca quedan solos y siempre hay alguien cuidándolos.",
  },
  {
    emoji: "💬",
    titulo: "Reportes diarios",
    texto: "Te mandamos fotos y novedades por WhatsApp, dos o tres veces al día.",
  },
];

export default function Landing() {
  return (
    <>
      <CabeceraPublica />

      <main className="flex-1">
        {/* ── Portada ─────────────────────────────────────────────── */}
        <section className="mx-auto grid w-full max-w-5xl items-center gap-8 px-4 pt-8 pb-12 lg:grid-cols-2 lg:gap-12 lg:pt-14">
          <div className="flex flex-col items-center gap-5 text-center lg:items-start lg:text-left">
            {/* Solo dónde estamos. "Sin jaulas" ya lo dice el primer
                beneficio, y repetirlo acá arriba le quitaba a la etiqueta lo
                único que aporta de un vistazo: la comuna. */}
            <Badge variant="secondary" className="gap-1.5">
              <MapPin className="size-3.5" />
              Providencia
            </Badge>
            <h1 className="font-display text-4xl font-bold text-balance sm:text-5xl">
              ¡El segundo hogar de tu peludo!
            </h1>
            <p className="text-muted-foreground max-w-xl text-lg text-pretty">
              Somos un hotel y guardería canina enfocados en brindar un cuidado
              hogareño, cercano y personalizado 🐾. Nuestra casa está
              completamente adaptada para los perritos, con cómodas zonas de
              descanso, camas, sillones, amplios espacios de juego y patio para
              que disfruten y se sientan como en casa 💛
            </p>
            <AccionesPortada />
          </div>

          {/* Collage: la foto grande manda y la chica se asoma encima. El
              círculo rosa es el del logo, puesto como fondo decorativo. */}
          <div className="relative mx-auto w-full max-w-md lg:max-w-none">
            <div
              aria-hidden
              className="bg-marca-rosa/25 absolute -top-6 -right-4 size-40 rounded-full blur-2xl"
            />
            <div className="relative aspect-4/3 overflow-hidden rounded-[2rem] shadow-lg">
              <Image
                src="/fotos/jugando.jpg"
                alt="Dos perros jugando con un juguete de cuerda en el patio de La Patoteca"
                fill
                priority
                sizes="(min-width: 1024px) 480px, 100vw"
                className="object-cover"
              />
            </div>
            <div className="border-background absolute -bottom-6 -left-2 aspect-square w-28 overflow-hidden rounded-3xl border-4 shadow-lg sm:w-36 lg:-left-8">
              <Image
                src="/fotos/hotel.jpg"
                alt="Perro tapado con una manta en una cama"
                fill
                sizes="144px"
                className="object-cover"
              />
            </div>
          </div>
        </section>

        {/* ── Promesas ────────────────────────────────────────────── */}
        <section className="mx-auto grid w-full max-w-5xl gap-4 px-4 pt-6 pb-12 sm:grid-cols-3">
          {PROMESAS.map(({ emoji, titulo, texto }) => (
            <div key={titulo} className="flex flex-col items-center gap-2 text-center">
              <span
                aria-hidden
                className="bg-secondary rounded-full p-3 text-2xl leading-none"
              >
                {emoji}
              </span>
              <h2 className="font-display text-lg font-bold">{titulo}</h2>
              <p className="text-muted-foreground text-sm text-pretty">{texto}</p>
            </div>
          ))}
        </section>

        {/* ── Servicios ───────────────────────────────────────────── */}
        <section className="mx-auto w-full max-w-5xl space-y-5 px-4 py-12">
          <div className="space-y-1">
            <h2 className="font-display text-3xl font-bold">
              Conoce nuestros servicios
            </h2>
            <p className="text-muted-foreground">
              Precios al día de hoy, sin letra chica.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {SERVICIOS.map(
              ({
                icono: Icono,
                titulo,
                foto,
                alt,
                encuadre,
                bajada,
                columnas,
                filas,
                descuentos,
                nota,
              }) => (
                <Card key={titulo} className="overflow-hidden pt-0">
                  <div className="relative aspect-5/3">
                    <Image
                      src={foto}
                      alt={alt}
                      fill
                      sizes="(min-width: 1024px) 340px, (min-width: 768px) 45vw, 100vw"
                      className={`object-cover ${encuadre ?? ""}`}
                    />
                  </div>
                  <CardContent className="space-y-3 p-5">
                    <div className="flex items-center gap-2">
                      <span className="bg-secondary text-primary rounded-full p-2">
                        <Icono className="size-5" />
                      </span>
                      <h3 className="font-display text-lg font-bold">{titulo}</h3>
                    </div>
                    <p className="text-muted-foreground text-sm text-pretty">
                      {bajada}
                    </p>
                    <dl className="divide-border/60 divide-y text-sm">
                      {columnas && (
                        <div className="text-muted-foreground grid grid-cols-[1fr_auto_auto] gap-x-3 pb-1 text-[11px] font-semibold tracking-wide uppercase">
                          <span />
                          <span className="text-right">{columnas[0]}</span>
                          <span className="text-right">{columnas[1]}</span>
                        </div>
                      )}
                      {filas.map((fila) => {
                        const [etiqueta, monto, punta] = fila;
                        return (
                          <div
                            key={etiqueta}
                            className={
                              punta === undefined
                                ? "flex justify-between gap-3 py-1.5"
                                : "grid grid-cols-[1fr_auto_auto] gap-x-3 py-1.5"
                            }
                          >
                            <dt>{etiqueta}</dt>
                            <dd className="text-right font-semibold tabular-nums">
                              {formatearCLP(monto)}
                            </dd>
                            {punta !== undefined && (
                              // El fucsia es el color de ACCIÓN de la marca:
                              // pintar con él un precio lo hace parecer un
                              // aviso, y "mediano" o "punta" no son alertas.
                              // La columna la distingue su encabezado.
                              <dd className="text-right font-semibold tabular-nums">
                                {formatearCLP(punta)}
                              </dd>
                            )}
                          </div>
                        );
                      })}
                    </dl>
                    {/* Los descuentos no son un precio, así que no entran
                        en la lista de arriba; y son lo que hace elegir, así
                        que tampoco pueden quedar en la letra chica. */}
                    {descuentos && (
                      <ul className="space-y-1">
                        {descuentos.map((d) => (
                          <li
                            key={d}
                            className="flex items-center gap-1.5 text-sm font-semibold"
                          >
                            <Tag className="text-accent size-3.5 shrink-0" />
                            {d}
                          </li>
                        ))}
                      </ul>
                    )}
                    {nota && (
                      <p className="text-muted-foreground text-xs text-pretty">
                        {nota}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ),
            )}
          </div>
        </section>

        {/* ── Requisitos y datos ──────────────────────────────────── */}
        <section className="mx-auto grid w-full max-w-5xl gap-4 px-4 pb-12 md:grid-cols-2">
          <Card>
            <CardContent className="space-y-3 p-5">
              <h2 className="font-display text-xl font-bold">
                Requisitos
              </h2>
              <ul className="space-y-2 text-sm">
                {REQUISITOS.map((requisito) => (
                  <li key={requisito} className="flex items-start gap-2">
                    <Check className="text-accent mt-0.5 size-4 shrink-0" />
                    {requisito}
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground text-xs text-pretty">
                No recibimos perritos con ansiedad por separación severa,
                ladrido excesivo, agresividad, miedo excesivo, tendencia a
                escaparse o juego brusco.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-4 p-5">
              <h2 className="font-display text-xl font-bold">
                Horarios y dirección
              </h2>
              <p className="flex items-start gap-2 text-sm">
                <MapPin className="text-primary mt-0.5 size-4 shrink-0" />
                Providencia, cerca de Av. Diagonal Oriente con Manuel Montt.
              </p>
              {/* Los dos horarios son distintos y confundirlos cuesta plata:
                  el de atención dice cuándo se puede entrar a la casa, el del
                  jardín cuándo empieza a correr el retiro tarde. Por eso van
                  los dos a la vista y no en letra chica al final. */}
              <div className="space-y-3 text-sm">
                <p className="flex items-start gap-2">
                  <Clock className="text-primary mt-0.5 size-4 shrink-0" />
                  <span>
                    <strong>Entregas y retiros</strong>
                    <br />
                    Lunes a viernes de 07:00 a 21:00
                    <br />
                    Sábado y domingo de 08:30 a 21:00
                    <br />
                    <span className="text-muted-foreground text-pretty">
                      La casa funciona 24/7, pero fuera de ese horario no
                      hacemos entregas ni retiros.
                    </span>
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <Sun className="text-primary mt-0.5 size-4 shrink-0" />
                  <span>
                    <strong>Jardín</strong>
                    <br />
                    Todos los días de {NEGOCIO.jardin.horaApertura}:00 a{" "}
                    {NEGOCIO.jardin.horaCierre}:00
                    <br />
                    {/* El retiro tarde se dice entero: con plan se cobra
                        por bloque hasta el fin de la atención, y desde ahí
                        es un cargo fijo para todos. */}
                    <span className="text-muted-foreground text-pretty">
                      Retiro tarde: con plan,{" "}
                      {formatearCLP(PRECIOS.jardin.recargoPlanPorBloque)} cada{" "}
                      {NEGOCIO.jardin.minutosBloqueRecargo} minutos entre las{" "}
                      {NEGOCIO.jardin.horaCierre}:00 y las{" "}
                      {NEGOCIO.jardin.horaFinAtencion}:00. Pasadas las{" "}
                      {NEGOCIO.jardin.horaFinAtencion}:00 se suman{" "}
                      {formatearCLP(PRECIOS.jardin.recargoDespuesDeAtencion)},
                      con plan o sin él.
                    </span>
                  </span>
                </p>
              </div>
              <BotonAgendar size="lg" className="w-full">
                Reservar ahora
              </BotonAgendar>
            </CardContent>
          </Card>
        </section>

        <InterruptorDelPrototipo />
      </main>
    </>
  );
}
