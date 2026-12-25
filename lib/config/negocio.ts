/**
 * Parámetros operativos de La Patoteca, tomados del folleto de agosto 2026.
 * Los montos viven en `precios.ts`; acá están las reglas que no son plata:
 * capacidad, horarios, umbrales, vigencias y requisitos.
 *
 * Todo esto es editable: cambia el valor y las reglas lo respetan.
 */

export const NEGOCIO = {
  zonaHoraria: "America/Santiago",

  capacidad: {
    /**
     * Máximo de perros SIMULTÁNEOS, compartido entre hotel y jardín.
     * No son 25 de cada uno: es un solo espacio físico.
     */
    maximoSimultaneo: 25,
    /**
     * Granularidad con la que se valida el traslape. Con 30 minutos, un perro
     * que sale a las 13:00 libera el cupo para otro que entra a las 13:30.
     */
    minutosPorSlot: 30,
  },

  jardin: {
    horaApertura: 7,
    horaCierre: 19,
    /**
     * Tramos de la tarifa por tiempo, en horas:
     *   menos de 4 h            → jornada corta
     *   entre 4 y 8 h inclusive → jornada media
     *   más de 8 h              → jornada larga
     */
    horasJornadaCorta: 4,
    horasJornadaMedia: 8,
    /**
     * Hasta dónde se entrega y se retira, según el folleto. Pasada esta hora
     * el retiro tarde cuesta un cargo fijo, con plan o sin plan.
     */
    horaFinAtencion: 21,
    /** Con plan, entre el cierre y el fin de la atención se cobra por bloque. */
    minutosBloqueRecargo: 30,
    /**
     * Margen antes de empezar a contar el retiro tarde. En cero desde el
     * 16-12-2026: la dueña prefiere ver cada retiro tarde y perdonarlo ella,
     * en vez de que la app regale minutos sola. El recargo nunca se cobra
     * solo, así que un minuto de más no le llega a nadie sin que ella lo
     * decida.
     */
    minutosGracia: 0,
    /**
     * Cancelando con al menos estas horas de aviso, el día se devuelve: el
     * cobro se anula y, si venía de un plan, el día vuelve al pack.
     *
     * Son 24 y no las 48 del hotel porque es un solo día: pedir dos días de
     * aviso para cancelar una jornada suelta deja sin salida a cualquiera
     * que se enferme el día antes. Con menos aviso el cupo ya no se alcanza
     * a revender, así que el día se pierde.
     */
    horasParaCancelarSinCosto: 24,
  },

  asistencia: {
    /**
     * Hasta cuántos minutos de desfase entre lo que pasó y cuándo se marcó
     * se considera "al día".
     *
     * Marcar exactamente en el instante es imposible con un perro en brazos,
     * así que un par de minutos no es un atraso: es la vida real. Avisar de
     * eso sería enseñarle a la pantalla a quejarse de nada, y una pantalla
     * que se queja de nada se deja de mirar.
     */
    minutosDeMarcaAlDia: 5,
    /**
     * Margen antes de llamar "temprano" o "tarde" a una llegada o un retiro.
     *
     * Un perro que llega diez minutos antes de lo agendado no llegó
     * temprano: llegó. Sin este margen, el análisis diría que casi nadie es
     * puntual, que es una manera elegante de no decir nada.
     */
    minutosDePuntualidad: 15,
  },

  diaDePrueba: {
    /**
     * Media jornada de un día de jardín normal: el jardín abre 12 horas
     * (7:00-19:00) y el día de prueba es la mitad.
     */
    horasDeEstadia: 6,
    /**
     * Primera y última hora a la que puede llegar, en HH:MM.
     *
     * Van en HH:MM y no en horas enteras porque la primera entrada es a las
     * 8:30: con un número redondo habría que elegir entre ofrecer las 8:00,
     * que no se recibe, o partir a las 9:00 y perder media hora de agenda.
     */
    primeraEntrada: "08:30",
    ultimaEntrada: "13:00",
    /**
     * Las llegadas se espacian: dos perros nuevos entrando juntos es una
     * presentación que nadie alcanza a acompañar.
     */
    minutosEntreEntradas: 30,
    /** Cuántos días de prueba se aceptan en un mismo bloque de llegada. */
    maximoPorBloque: 1,
    /** Cancelando con al menos estas horas de aviso no se cobra nada. */
    horasParaCancelarSinCosto: 24,
  },

  hotel: {
    horasPorBloque: 24,
    /** Atraso perdonado en el check-out antes de cobrar horas extra. */
    horasToleranciaCheckout: 2,
    /** Descuentos por duración: umbrales INCLUSIVOS ("desde N noches"). */
    nochesParaDescuento10: 7,
    nochesParaDescuento15: 14,
    /** Fracción del total que se paga al reservar. */
    fraccionAbono: 0.5,
    /** Cancelando con al menos estas horas de aviso, el abono se devuelve entero. */
    horasParaDevolucion: 48,
  },

  planes: {
    /** Mínimo de días que se puede contratar en un plan. */
    minimoDias: 5,
    /**
     * Los planes son MENSUALES y se pagan por adelantado: valen hasta el
     * último día del mes en que se compran. Los días no usados no pasan al mes
     * siguiente.
     */
    vigenciaHastaFinDeMes: true,
    /** Los días del plan se usan de lunes a viernes. */
    soloDiasHabiles: true,
  },

  /**
   * Lo que se le exige a una ficha nueva, por defecto.
   *
   * Es un punto de partida: la configuración de verdad vive en el
   * repositorio (`Configuracion`) para que Administración la cambie
   * sin tocar código. Esto es lo que se usa la primera vez y cuando alguien
   * aprieta "volver a lo de siempre".
   *
   * Un campo entra en esta lista recién cuando el formulario sabe pedirlo:
   * exigir algo que no se puede llenar deja el alta trancada sin explicación.
   */
  altaDePerro: {
    camposObligatorios: [
      "fechaNacimiento",
      "foto",
      "carnetVacunas",
      "alimentacion",
    ],
  },

  admision: {
    /**
     * Sin excepción (lo definió la dueña el 25-12-2026): un perro que pasa
     * de este peso no se inscribe ni reserva. Hasta ese día Administración
     * podía habilitarlo mirando al perro.
     */
    pesoMaximoKg: 20,
    /**
     * Las hembras no tienen requisito de esterilización.
     *
     * Para los machos tampoco hay excepción, ni por edad: hasta el
     * 25-12-2026 no se le exigía al cachorro de menos de 7 meses.
     */
    esterilizacionObligatoriaEnMachos: true,
    vacunasObligatorias: ["octuple", "antirrabica", "kc"],
    /**
     * Cuánto dura cada vacuna desde que se pone.
     *
     * Al dueño se le pide **cuándo se la pusieron**, no hasta cuándo vale: la
     * primera fecha está en el carnet y la segunda es una cuenta. Son valores
     * editables desde Administración porque los protocolos cambian y la KC
     * según la marca dura entre 6 y 12 meses.
     */
    duracionVacunasMeses: { octuple: 12, antirrabica: 12, kc: 12 },
    /** Desparasitación interna y externa al día. */
    exigeDesparasitacion: true,
    /** El perro tiene que ser 100% sociable. */
    exigeSociabilidad: true,
  },

  antiparasitario: {
    /** Lo que dura un antiparasitario según el formato. En meses. */
    duracionesEnMeses: [1, 3],
  },

  /** Un cliente está "activo" si tiene plan vigente con saldo o estadía reciente. */
  clienteActivo: {
    diasDesdeUltimaEstadia: 30,
  },

  spa: {
    /** Perro pequeño: bajo este peso. */
    pesoChicoBajoKg: 10,
    /**
     * Mediano: desde el corte de arriba y hasta este peso, inclusive. Por
     * encima es grande, sin tope: el afiche dice "> 20 kg".
     */
    pesoMedianoHastaKg: 20,
  },

  traslado: {
    /** Tramos en hora local de Santiago, formato HH:MM. */
    horariosPunta: [
      { desde: "07:00", hasta: "09:00" },
      { desde: "17:00", hasta: "20:00" },
    ],
  },

  reportes: {
    /** Ventanas en que se mandan los 2 o 3 reportes del día. */
    ventanas: [
      { desde: "08:00", hasta: "10:30" },
      { desde: "13:00", hasta: "15:00" },
      { desde: "18:00", hasta: "19:30" },
    ],
  },

  /**
   * Datos para transferir de fábrica. Van vacíos a propósito: son de la
   * cuenta real del negocio y los completa Administración en
   * /admin/configuracion (`Configuracion.transferencia`). Mientras estén
   * vacíos, la app dice que los datos llegan por WhatsApp.
   */
  transferencia: {
    titular: "",
    rut: "",
    banco: "",
    tipoDeCuenta: "",
    numero: "",
    email: "",
  },

  /**
   * Dónde está la casa: Providencia, cerca de Diagonal Oriente con Manuel
   * Montt. El buscador de direcciones prioriza lo que queda cerca de acá,
   * así "Italia 1500" sugiere la avenida de Ñuñoa y no una calle de Arica.
   *
   * También es contra lo que se mide si alguien fichó en la casa, así que
   * tiene que ser el punto exacto de la puerta y no el de la esquina: un
   * punto corrido 200 metros haría que todos los fichajes salieran lejos.
   */
  ubicacion: {
    lat: -33.4436,
    lng: -70.6189,
    /** Hasta dónde se prioriza, en metros. Más lejos igual aparece. */
    radioSugerenciasM: 25_000,
  },

  /**
   * La tienda está escondida: no aparece en la navegación y su ruta manda
   * a Reservar.
   *
   * Es un interruptor y no un borrado porque el código sirve y vuelve: la
   * pantalla, el carrito y la compra siguen enteros, y encenderla es
   * cambiar este `false`. Borrarla obligaría a escribirla de nuevo.
   */
  tienda: {
    visible: false,
    /**
     * Cuántas compras sin pagar puede tener un cliente antes de que la
     * siguiente espere a que se concilie alguna.
     *
     * No es una regla comercial, es un tope contra un script: cada orden
     * descuenta stock al nacer, así que sin esto una cuenta podía vaciar
     * la vitrina con órdenes que nadie paga. La vive también la base
     * (`comprar_en_tienda`).
     */
    ordenesSinPagarMaximas: 3,
  },

  /** Lo que acota la agenda, mirando a quien no es de la casa. */
  agenda: {
    /**
     * Hasta cuántos días adelante puede agendar un dueño.
     *
     * Tampoco es una regla comercial: es lo que impide que una cuenta se
     * tome un cupo todos los días durante años con cobros que nunca paga.
     * Medio año cubre cualquier vacación que se reserve con tiempo. La
     * vive también la base (`lo_que_cuida_la_casa`).
     */
    diasMaximosDeAnticipacion: 180,
  },

  cobroMensual: {
    /** Día del mes en que se emite la cuenta unificada. */
    diaDelMes: 1,
  },

  /** La planilla de turnos. */
  turnos: {
    /**
     * Las horas que la planilla tiene que cubrir.
     *
     * Son las de atención del folleto, no las 24 del día. La casa funciona
     * 24/7 y de noche quedan los perros de hotel durmiendo, pero eso no es
     * una pregunta de planilla: la dueña vive ahí. Marcar cada noche como
     * descubierta haría que el aviso rojo apareciera los siete días y
     * entonces se deja de mirar, justo cuando aparezca el que importa.
     */
    horasQueSeCubren: { desde: "07:00", hasta: "21:00" },
    /** Fichar al minuto exacto no lo hace nadie. */
    minutosDeTolerancia: 10,
    /**
     * Hasta dónde un fichaje cuenta como "en la casa", en metros. No es
     * cero porque el GPS adentro de una casa se corre unas decenas de
     * metros, y una planilla que acusa a todos de fichar en la calle se
     * deja de mirar.
     */
    radioDeLaCasaM: 150,
    /**
     * Con menos precisión que esto, el celular no sabe dónde está: un
     * punto de ±2 km sacado de la antena no dice ni sí ni no.
     */
    precisionMaximaM: 150,
  },

  /**
   * Las comidas que se dan en la casa.
   *
   * La hora dice **a quién le toca**: come el perro que está en la casa a
   * esa hora. El de jardín que viene de 9 a 18 almuerza acá, aunque su
   * ficha diga que en su casa también desayuna y cena.
   *
   * Son las mismas horas de las tareas sugeridas. Las puso una sesión el
   * 16-12-2026: hay que ajustarlas a como come la casa.
   */
  comidas: {
    horas: { desayuno: "08:00", almuerzo: "13:00", cena: "19:30" },
    /**
     * Cuánto después de su hora una comida sigue siendo "la que viene".
     * Con veinte perros el almuerzo de las 13:00 se termina de servir a
     * las 13:40, y la pantalla no puede saltar a la cena a las 13:01.
     */
    minutosDeMargen: 45,
  },

  /** Las tareas diarias del equipo. */
  tareasDiarias: {
    /** Lo que se puede elegir en "cada cuántas semanas". */
    opcionesDeSemanas: [1, 2, 3, 4],
    /**
     * Cuánto después de su hora una tarea sin marcar se muestra como
     * pasada. La hora es recomendada, así que hay margen: una lista que se
     * pone en ámbar a las 9:01 se deja de mirar.
     */
    minutosDeMargen: 45,
    /**
     * Un punto de partida para la casa que todavía no cargó ninguna. Es una
     * sugerencia que Administración carga con un botón y después ajusta:
     * las horas de los reportes son las ventanas del folleto, y el resto es
     * lo que se repite en cualquier jornada con perros.
     */
    sugeridas: [
      {
        titulo: "Desayuno",
        instrucciones: "Revisa la ración de cada perro en su ficha y anota quién no comió.",
        diasDeLaSemana: [0, 1, 2, 3, 4, 5, 6],
        horasRecomendadas: ["08:00"],
        cadaSemanas: 1,
      },
      {
        titulo: "Recoger cacas y cambiar las aguas",
        diasDeLaSemana: [0, 1, 2, 3, 4, 5, 6],
        horasRecomendadas: ["09:00", "14:00", "19:00"],
        cadaSemanas: 1,
      },
      {
        titulo: "Mandar el reporte a los dueños",
        instrucciones: "Con foto, desde la pestaña Reporte.",
        diasDeLaSemana: [0, 1, 2, 3, 4, 5, 6],
        horasRecomendadas: ["09:30", "14:00", "18:30"],
        cadaSemanas: 1,
      },
      {
        titulo: "Almuerzo",
        diasDeLaSemana: [0, 1, 2, 3, 4, 5, 6],
        horasRecomendadas: ["13:00"],
        cadaSemanas: 1,
      },
      {
        titulo: "Cena",
        diasDeLaSemana: [0, 1, 2, 3, 4, 5, 6],
        horasRecomendadas: ["19:30"],
        cadaSemanas: 1,
      },
      {
        titulo: "Barrer y trapear",
        diasDeLaSemana: [0, 1, 2, 3, 4, 5, 6],
        horasRecomendadas: ["11:00"],
        cadaSemanas: 1,
      },
      {
        titulo: "Lavar el patio",
        diasDeLaSemana: [2],
        horasRecomendadas: ["10:30"],
        cadaSemanas: 1,
      },
      {
        titulo: "Lavar camas y mantas",
        diasDeLaSemana: [5],
        horasRecomendadas: ["15:00"],
        cadaSemanas: 2,
      },
    ],
  },
} as const;

export type TipoVacuna = (typeof NEGOCIO.admision.vacunasObligatorias)[number];
