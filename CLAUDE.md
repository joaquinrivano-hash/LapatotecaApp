# La Patoteca — Prototipo navegable

Hotel y jardín canino en Providencia, Santiago de Chile. Empezó como un
**prototipo navegable** con datos mock en localStorage, y ese modo sigue
existiendo para demos y desarrollo. **En producción (`lapatoteca.cl`) corre
sobre Supabase**, con login real: el interruptor es
`NEXT_PUBLIC_ORIGEN_DATOS` (ver "La nube" y "Dónde vive cada cosa").

---

## 1. El negocio

La Patoteca cuida perros en una casa, **sin jaulas** — eso es la marca, no un
detalle. El tono de toda la UI (copy, colores, ilustraciones) debe sentirse
cálido y hogareño. Si una pantalla parece un ERP corporativo, está mal.

Tres líneas de ingreso:

- **Jardín** (guardería de día, 7:00–19:00): el volumen. ~15-18 perros por día
  entre semana, ~3 los fines de semana.
- **Hotel** (alojamiento): ~3-4 perros entre semana, 6-7 los fines de semana.
- **Servicios spot y tienda**: spa, paseos, traslados, productos.

Hotel y jardín **comparten el mismo espacio físico**: hay 25 cupos simultáneos
en total, no 25 de cada uno. Esa restricción compartida es la regla más
importante del sistema.

### Idioma, moneda, zona horaria

- Español de Chile en toda la UI. Trato de "tú".
- Montos en CLP con punto de miles y sin decimales: `$18.000`.
- Zona horaria `America/Santiago` **siempre**. Nunca uses la del navegador ni
  UTC para lógica de negocio: un check-out a las 19:30 de Santiago define un
  cobro.

---

## 2. Reglas de negocio

Todas viven en `/lib/rules` como **funciones puras con tests**. Ningún
componente calcula precios ni valida capacidad por su cuenta.
Todos los montos viven en `/lib/config/precios.ts` y los parámetros
operativos en `/lib/config/negocio.ts`. **Un precio hardcodeado en un
componente es un bug.**

### Capacidad

- Máximo **25 perros simultáneos**, compartidos entre hotel y jardín.
- Se valida **por franja horaria**, en slots de 30 minutos: un perro de jardín
  que sale a las 13:00 libera el cupo para otro que entra a las 14:00.
- El hotel ocupa slots de forma continua desde su check-in hasta su check-out,
  cruzando días.
- Si alguna franja del rango solicitado llega a 25, **la reserva se bloquea**.
  El error debe decir qué franja y qué día chocaron, no un "no hay cupo" pelado.
- Ojo: el cupo de un día es el **máximo** de las franjas, no la suma de perros
  del día. Son números distintos y el calendario debe mostrar el correcto.

### Requisitos de admisión

Se validan antes de permitir cualquier reserva:

- Peso **hasta 20 kg**, **sin excepción**: un perro que pasa no se
  inscribe ni reserva.
- **Machos esterilizados**, **sin excepción y a cualquier edad** (las
  hembras no tienen este requisito).
- **Vacunas al día**: **óctuple, antirrábica y KC**, vigentes y sin vencer al
  día del servicio.
- **Desparasitación interna y externa al día.** Sin registro se avisa pero no
  se bloquea: los perros cargados antes de que existiera el campo no tienen por
  qué quedar rechazados de golpe.
- **100% sociable.** Sin evaluar no bloquea; evaluado como no sociable, sí.
- **Día de prueba aprobado** ($10.000) antes de la *primera* reserva del perro,
  sea de hotel o de jardín.

### Jardín

- Horario **7:00–19:00**.
- Tarifa por tiempo, tres tramos: **menos de 4 h $10.000**, **entre 4 y 8 h
  inclusive $16.000**, **más de 8 h $18.000**.
- **Retiro tarde**, calculado desde el **check-out real** registrado por
  staff. Lo definió la dueña el 11-11-2026 y lo confirmó el 16-12, cuando
  hubo que elegir entre esta regla y la de $1.000 por hora que estaba
  publicada:
  - **Con plan**: $500 por cada bloque de 30 minutos o fracción entre las
    19:00 y las 21:00. Pasadas las 21:00 se suman **$5.000** fijos.
  - **Día suelto y día de prueba**: nada entre las 19:00 y las 21:00.
    Pasadas las 21:00, los mismos $5.000.
  - **Sin minutos de gracia.** Con plan, salir a las 19:01 ya es un bloque:
    la dueña prefiere ver cada retiro tarde y perdonarlo ella.
  - Por qué distinto: el plan sale más barato por día y cubre el horario
    del jardín; el día suelto se paga a precio completo y alcanza hasta el
    fin de la atención.
  **No se cobra solo**: queda calculado esperando que Administración decida
  si lo cobra o lo perdona. Ver "Quién cobra, y cuándo".
  **Es del perro que vino en horario**: el que llegó con el jardín ya
  cerrado paga las horas que estuvo, como un día suelto, y no este recargo.
  Los montos viven en `PRECIOS.jardin` (`recargoPlanPorBloque`,
  `recargoDespuesDeAtencion`), las horas en `NEGOCIO.jardin`
  (`horaFinAtencion`, `minutosBloqueRecargo`, `minutosGracia`) y la regla
  en `calcularRecargoFueraDeHorario`, que recibe con qué vino el perro. No
  tocó la base: el retiro no pasa por SQL.

### Llegar fuera del horario de atención

Lo definió la dueña el 2-12-2026. Es otra cosa que el retiro tarde, y no se
suman: aquel es por hora y es del que vino en horario; este es un monto fijo
según **la hora real de llegada**, porque lo que cuesta es abrir la puerta a
esa hora y no cuánto rato se quede el perro.

| Llega entre | Recargo |
|---|---|
| 21:00 y 22:00 | $5.000 |
| 22:00 y 23:00 | $8.000 |
| 23:00 y 00:00 | $12.000 |

- **Vale para cualquier perro**: con reserva o sin ella, de jardín o de
  hotel. Mira la llegada real, nunca la agendada.
- **Entre las 19:00 y las 21:00 no hay recargo.** El perro sin reserva que
  llega a las 20:48 paga su día por horas y nada más.
- **De medianoche a la apertura no hay tarifa definida**, así que ahí la app
  no cobra nada sola. Ponerle el último tramo habría cobrado $12.000 al que
  deja a su perro a las 6:50 para un jardín que abre a las 7.
- Los montos viven en `PRECIOS.llegadaFueraDeHorario` y la regla en
  `lib/rules/recargo-llegada.ts`.
- **Tampoco se cobra solo**: es una decisión de Administración, igual que el
  retiro tarde (ver "Quién cobra, y cuándo").

**El perro sin reserva que se queda a dormir paga noche de hotel**
(decidido por la dueña el 16-12-2026). Antes la app lo trataba como un día
de jardín por horas. Ahora el cuidador lo registra con **"Se queda a
dormir"** en "Llegó un perro sin reserva", y entra como una estadía de
**hotel** ya en curso (`registrarNocheSinReserva`, en
`lib/servicios/asistencia.ts`):

- **Sin abono y sin cobro.** Nadie reservó, así que no hay nada que
  restar: cuando se va, el retiro re-cotiza con la hora real y la noche
  entera aparece en los saldos de hotel de `/admin/pagos`, igual que el día
  del perro sin reserva aparece en los días por cobrar.
- **Toda estadía paga al menos un bloque**, así que se estima que se queda
  24 horas: es lo que paga, y un retiro antes sale al mismo precio. Si se
  pasa del bloque, paga las horas como cualquier hotel.
- **El plan de jardín no la cubre** y no se le descuenta un día.
- **El cupo se revisa también mañana**, porque la noche cruza el día.
- **Es hotel desde que entra**, no un día de jardín que se convierte al
  irse: el jardín no cruza días, así que una jornada abierta no aparece en
  el Hoy de mañana y el cupo de la noche quedaría sin contar.
- **El recargo por llegar de noche sigue siendo una decisión**, como en
  cualquier hotel: aparece en la cola de llegadas y se cobra o se perdona.
  La dueña dijo "solo le cobraría hotel", que se puede leer como "en vez
  del jardín" o "sin recargo"; queda en la cola, y si no corresponde se
  perdona ahí.

No necesitó migración: el equipo ya podía insertar en `reservas_hotel`, y
`lo_que_cuida_la_casa` solo frena al dueño. La prueba de aislamiento lo
verifica. **Publicado el 16-12** (`e41cfb1`), con permiso de la dueña.

### Planes de jardín

Son **mensuales y se pagan por adelantado**: valen hasta el último día del mes
en que se compran. Los días no usados **no pasan al mes siguiente** y se usan
**de lunes a viernes**.

- Se cobran **por día**, y el precio por día baja según cuántos se contraten:
  **5 a 10 días $15.000/día**, **más de 10 días $14.000/día**.
- **Pase libre: $220.000 al mes**, todos los días hábiles.
- Mínimo 5 días.

El pase libre se modela con `diasTotales` igual a los días hábiles que le
quedan al mes: es el máximo que se puede usar de verdad, y así el saldo, el
consumo y los avisos de vencimiento funcionan igual que en cualquier plan.

**Comprado no es activado** (30-11-2026, decidido por la dueña el 11-11).
El plan nace con su cobro pendiente —no hay pasarela— y hasta acá se podía
usar desde ese momento: un mes de jardín sin haber transferido. Ahora nace
`porConfirmar` y se activa cuando Administración marca el cobro pagado,
como la reserva de hotel con su abono.

- La regla vive en `planVigente` (`lib/rules/planes.ts`), y no en cada
  pantalla, a propósito: todo lo que pregunta "¿tiene plan?" —el día que se
  agenda, el ingreso sin reserva del equipo, el cliente activo— pasa por
  ahí. `planEnPie` es lo otro: que el plan exista para ese día, pagado o
  no. Es lo que se muestra en Mi cuenta y lo que una compra nueva cierra.
- **El dueño lo ve y sabe por qué.** Mi cuenta lo lista con "Por confirmar:
  se activa cuando recibamos tu pago", y al reservar un día dice que el
  plan espera el pago y que ese día se cobra aparte. Sin eso, quien compró
  ayer ve un precio y cree que la compra no entró.
- **Cambiar de plan antes de pagar anula el cobro del primero.** Nunca se
  pudo usar, así que cobrarlo sería cobrar dos planes a quien pensó "mejor
  diez días que cinco". Queda reembolsado en cero. El de un plan ya pagado
  no se toca: comprar otro lo cierra, y esa plata entró.
- **Lo activa la base**, con el disparador `confirmar_el_plan_pagado` sobre
  `pagos`. Por eso la migración `plan_por_confirmar` no está acoplada: con
  el código viejo, marcar el pago igual activa el plan; y el código nuevo
  sin la migración se comporta como antes.
- **Los planes que ya existían no cambian**, aunque su cobro esté
  pendiente, y los que renueva la cuenta del día 1 tampoco nacen por
  confirmar. Aplicarles la regla sería dejar a alguien sin plan a mitad de
  mes; la línea para hacerlo igual está en el encabezado de la migración.

### Hotel

- **$24.000 por bloque de 24h**, con **2 horas de tolerancia** en el check-out;
  pasada la tolerancia se cobra **$1.000 por hora iniciada**.
- **Toda estadía paga al menos un bloque.** Dejar al perro tres horas es una
  noche de hotel, no tres horas sueltas: el cobro por hora existe solo para el
  que se pasa de un bloque ya empezado. Por construcción el recargo nunca llega
  a costar más que una noche (22h × $1.000 < $24.000), así que alargarse
  siempre sale más barato que reservar un día de más.
- Descuentos por duración, umbrales **inclusivos** ("desde N noches"):
  **desde 7 noches -10%**, **desde 14 noches -15%**. Son excluyentes entre sí.
- **El plan de jardín no descuenta el hotel.** Hasta el 11-11-2026 la app
  sumaba un 10% a quien tuviera plan vigente; la dueña dijo que no aplica, y
  el folleto no lo ofrece.
- Paseos opcionales: **$2.000 de 15 min y $4.000 de 30 min**, y **cada tres
  entra la promo del folleto** ($5.000 y $10.000), igual que el paseo suelto:
  tres paseos de media hora valen lo mismo los pida quien los pida. El
  reparto en packs es `lineasDePaseos`, compartido por los dos.
- La pantalla de reserva muestra el folleto **antes** de elegir fechas
  (`<TablaPrecios tipo="hotel" />`), y los paseos van con un contador de
  menos y más **siempre a la vista**: con un "Agregar paseo" y el menos
  escondido hasta tener uno, no se entendía que se podía sacar.
- Reserva con **abono del 50%**.
- **Devolución solo si se cancela con ≥48h de aviso**: devuelve el abono
  completo. Con menos de 48h, no se devuelve nada.

### Servicios spot

Los precios son los de los afiches "Spa" y "Traslados" que mandó la dueña
el 21-12-2026. Los montos viven en `PRECIOS.spa` y `PRECIOS.traslado`, los
cortes de peso en `NEGOCIO.spa`, y la regla en `lib/rules/servicios.ts`.

- **Baño**: lo deciden el **peso** y el **largo del pelo**. No hay express
  ni premium.

  | | Pelo corto | Pelo largo |
  |---|---|---|
  | Menos de 10 kg | $18.000 | $25.000 |
  | 10 a 20 kg | $25.000 | $30.000 |
  | Más de 20 kg | $30.000 | $35.000 |

  Los 20 kg justos son medianos. El tramo de más de 20 kg **se queda en la
  tabla** porque está en el afiche (lo decidió la dueña el 25-12), pero
  desde esa fecha no hay perros de más de 20 kg en la app: esos baños se
  coordinan por fuera. **Sin descuento de cliente**: los seis valores son los finales.
  Sigue el de segundo perro, que es de la casa.
- **Paseos sueltos**: $2.000 de 15 min y $4.000 de 30 min, y cada tres
  entra la promo ($5.000 y $10.000). Sin descuento de cliente.
- **Traslados**: **por kilómetro**. $1.500 en horario normal y $2.000 en
  punta (7:00–9:00 y 17:00–20:00). Hasta el 21-12 era una matriz de tramos
  (0 a 5 km y 5 a 10 km) con precio fijo.
  - El afiche dice "por distancia recorrida según Waze": la app cotiza con
    los kilómetros que midió o que escribió el dueño, y el valor lo
    confirma la casa, como en todos los servicios.
  - **Sin mínimo y sin tope**: el afiche no los define, y la dueña confirmó
    el 25-12-2026 que no hay cobro mínimo. Un viaje de un kilómetro vale
    $1.500.
  - **Se cobra por tramo**, así que ida y vuelta son dos viajes de la misma
    distancia y valen el doble (confirmado por la dueña el 25-12-2026).
  - El monto se redondea al peso: 4,27 km no dejan un cobro con decimales.

No tocó la base: la cotización de los servicios no se compara en SQL. Un
servicio que ya estaba pedido conserva la cotización que vio el dueño.

**Cliente activo** = tiene un plan vigente con saldo, o registró una estadía en
los últimos 30 días.

### Descuentos

- **Segundo perro del mismo dueño: -20%.**
- Los descuentos son **acumulables en cascada**, aplicados en orden: duración,
  segundo perro, cliente activo.
  Ejemplo: hotel 15 noches $360.000 → -15% = $306.000 → -20% = $244.800.
- El desglose que ve el cliente debe mostrar cada descuento por separado con su
  monto, nunca un total sin explicación.

### Cobro del día 1

El día 1 de cada mes se emite **un solo documento por cliente** que junta:

1. La **renovación de los planes recurrentes** (suscripciones activas: se
   recarga el pack y se cobra).
2. El **consolidado de consumos sueltos del mes anterior** (días sueltos, spa,
   paseos, traslados, saldos de hotel pendientes).

Los packs comprados puntualmente se pagan al momento de comprarlos y no entran
en la renovación.

---

## 3. Stack y arquitectura

- **Next.js 14+ (App Router) + TypeScript strict + Tailwind + shadcn/ui +
  lucide-react**
- **Vitest** para los tests de `/lib/rules`
- **PWA** instalable: manifest + service worker básico
- **zustand + persist** para el estado que sobrevive al refresh

### Una app, tres caras

| Ruta | Quién | Foco |
|---|---|---|
| `/` | Cliente | Landing, reservas, tienda, mis reservas |
| `/staff` | Staff | Celular, botones grandes, check-in/out de un toque |
| `/admin` | Admin | Backoffice: clientes, calendario, pagos, planes, KPIs |

Con `NEXT_PUBLIC_ORIGEN_DATOS=supabase` (producción) se entra con correo y
contraseña, y el rol lo decide la base. Con `local` (el prototipo) el rol se
elige en un **login mock** con selector, que en producción no aparece.

### Capa de repositorio — la regla que no se rompe

`/lib/repo` define **interfaces** (`ClienteRepo`, `PerroRepo`, `ReservaRepo`,
`PagoRepo`…) con una implementación `LocalRepo` que lee el seed y persiste las
mutaciones en localStorage.

- **Toda la UI consume `repo.*`**. Ningún componente importa el seed directo.
- **Todos los métodos son `async`** desde ahora, aunque hoy resuelvan al
  instante. Así la firma no cambia cuando entre Supabase.
- Cambiar a Supabase debe ser: escribir `SupabaseRepo`, cambiar el factory en
  `/lib/repo/index.ts`, **cero cambios en componentes**.

Si para implementar una pantalla necesitas saltarte el repo, el que está mal es
el repo: agrégale el método.

### shadcn/ui sin CLI

El entorno remoto no alcanza `ui.shadcn.com`, así que los primitivos de
`components/ui` están **escritos a mano sobre Radix + cva**, con la misma API
y los mismos nombres de archivo que generaría el CLI. `components.json` está
configurado, así que desde una máquina con red `npx shadcn add <componente>`
funciona normal y se integra sin conflictos.

### Estructura

```
app/
  (portal)/    landing · reservar (hotel, jardín, planes, servicios)
               dia-de-prueba · tienda · mi-cuenta
  crear-cuenta/  alta del dueño · equipo/ (alta del personal)
               · equipo/bienvenida/ (donde llega el correo de invitación)
  ingresar/    login (correo y contraseña, o el selector en el prototipo)
               · clave/ (contraseña nueva desde el correo)
  staff/       Hoy · tareas · comidas · buscar · reportes · incidentes
  admin/       KPIs · calendario · clientes · pagos · planes · inventario
               tareas (las tareas diarias del equipo)
               configuracion (qué se le pide a una ficha, listas, WhatsApp
               y cuenta de la casa) · equipo (turnos y accesos) · datos
  offline/     pantalla de caída del service worker
  api/integraciones/whatsapp/   enviar · webhook
  api/equipo/invitaciones/      el correo de invitación (llave de servicio)
proxy.ts       quién entra a cada cara, decidido en el servidor
components/
  ui/          shadcn escrito a mano
  shared/      PrecioCLP, PerroAvatar, EstadoBadge, LogoPatoteca, PWA
               FormularioPerro (el alta, igual en las tres caras),
               ContactoCasa, ComoPagar, DatosTransferencia…
  staff/ admin/ portal/ ingresar/
lib/
  config/      precios.ts · negocio.ts   ← única fuente de constantes
  types.ts
  rules/       funciones puras + *.test.ts colocados
  servicios/   reglas + repositorio (asistencia, reservas, panel, cobranza…)
  repo/        interfaces + impl local + impl Supabase + factory
  auth/        identidad: mock o Supabase, puertas, enlaces de correo
  integraciones/  mensajería · direcciones (Google) · equipo (invitaciones)
  data/        seed determinista
  store/       zustand + persist
  hooks/       useConsulta · useAccion · useMontado
  utils/       fecha (America/Santiago) · formato CLP · teléfono · imagen
public/        manifest.webmanifest · sw.js · marca/ (logo e íconos)
```

### Modelo de datos

`Cliente` · `Perro` (con `Vacuna[]`, `diaDePrueba`, `alimentacion`,
`antiparasitario`, `medicamentos`, `alergias`, `indicaciones` y `notas`) ·
`ConfiguracionAdmision` · `Notificacion` · `ReservaHotel` ·
`EstadiaJardin` · `PlanComprado` · `Suscripcion` · `ServicioAgendado` ·
`Pago` · `Producto` · `OrdenTienda` · `Reporte` · `Incidente`

`EstadiaJardin` es la unidad de asistencia y tiene estados
`esperada → presente → finalizada`, guardando las **horas reales** de check-in
y check-out (de ahí sale el cobro fuera de horario).

Hotel y jardín se consultan juntos a través de una vista unificada
`OcupacionDia`, que es lo que usan capacidad, calendario y KPIs. Cuando
agregues una línea de servicio nueva que ocupe espacio, tiene que aportar ahí.

### Integraciones externas

`/lib/integraciones` sigue el mismo criterio que el repositorio: la app habla
con una interfaz, nunca con el proveedor.

**Los reportes se mandan por WhatsApp Business.** Eso trae reglas que no son
negociables y que ya están modeladas:

- Para escribirle PRIMERO a un cliente (fuera de la ventana de 24 h desde su
  último mensaje) **no se puede mandar texto libre**: hay que usar una
  plantilla aprobada en WhatsApp Manager. Las plantillas viven en
  `mensajeria/plantillas.ts` con parámetros posicionales `{{1}}`, `{{2}}`, y
  hay que darlas de alta con el mismo nombre e idioma en el panel de Meta.
- Los teléfonos se normalizan a E.164 (`+56912345678`) antes de salir.
- Un reporte que cubre varios perros manda **un mensaje por dueño**, con sus
  perros nombrados. Nadie recibe tres WhatsApps porque su vecino salió en la
  foto.
- **Todo mensaje se guarda antes de intentar enviarlo.** Si falla, queda en la
  bandeja con su motivo y se puede reintentar; nunca se pierde un reporte
  porque se cayó la red.

Dos cosas que solo aparecen cuando se manda de verdad, y que ya están
resueltas en el código:

- **El idioma de la plantilla tiene que coincidir exacto.** Meta tiene una
  lista cerrada de idiomas y el español chileno no está en ella. Con un código
  que no existe el envío falla con "template name does not exist in the
  translation" aunque el nombre esté perfecto, que es un error que no se
  entiende leyéndolo. Por eso el idioma es una constante única,
  `IDIOMA_PLANTILLAS`, y no cuatro literales sueltos.
- **La foto del reporte se sube antes de mandar el mensaje.** El equipo la saca
  en el celular y se guarda como data URL; el encabezado de imagen de WhatsApp
  pide un link HTTPS que descarga **el servidor de Meta**, y un data URL no lo
  es. La ruta de envío la sube a la API de medios y el mensaje la nombra por
  id. Si algún día las fotos viven en un bucket público, el link vuelve a
  servir y el código ya lo distingue solo.

El canal se elige con `NEXT_PUBLIC_CANAL_MENSAJERIA`: `simulado` (por defecto,
no toca la red, sirve para demos sin cuenta de Meta) o `whatsapp`. El token es
secreto y vive solo en el servidor, detrás de
`/api/integraciones/whatsapp/enviar`. Ver `.env.example`.

El webhook (`/api/integraciones/whatsapp/webhook`) traduce los estados de
entrega de Meta, pero **no los persiste**: la bandeja vive en el localStorage
del navegador y el servidor no la alcanza. El punto de enganche para cuando
exista base de datos está marcado en el archivo.

### Capa de servicios

`/lib/servicios` junta las reglas puras con el repositorio. Las reglas siguen
sin saber que existe el almacenamiento y las pantallas siguen sin calcular
precios: piden una acción y reciben el resultado ya cotizado.

Ahí vive, por ejemplo, que el check-out del jardín **vuelve a cotizar con la
hora real** (de ahí sale el recargo fuera de horario) y que cerrar dos veces
corrige el cobro en vez de duplicarlo.

Sobre los planes: el día del pack se descuenta cuando se **agenda** la
estadía, no cuando el perro llega. El check-in no toca el saldo. En un ingreso
no planificado agendar y llegar son el mismo momento, así que ahí sí se
descuenta al registrar.

### Quién cobra, y cuándo

**El cuidador no toca plata.** Marca llegada y salida y nada más: ni emite
cobros ni perdona atrasos. Lo que su turno produce es información —la hora
real de salida—, y de ahí sale el dinero después, decidido por otra persona.

El motivo es el mismo por el que no ve la cobranza: quien está entregando un
perro en la puerta, con el dueño enfrente, no debería tener que decidir si le
cobra los $2.000 del atraso. Esa conversación no es suya.

Entonces, cuándo nace cada cobro:

| | Cuándo se paga |
|---|---|
| Plan de jardín | Al comprarlo, por adelantado (nace pendiente: no hay pasarela) |
| Día suelto reservado | Al agendarlo, por adelantado |
| Día de prueba | Al agendarlo |
| Hotel | **50% al reservar**, saldo al retiro según la salida real |
| Recargo fuera de horario | **Nunca solo**: lo decide Administración |
| Llegada fuera del horario de atención | **Nunca sola**: lo decide Administración, con la visita ya cerrada |
| Ingreso no planificado | Lo emite Administración después |
| Servicio spot (spa, paseo, traslado) | **Nunca al agendarlo**: la casa confirma el valor y ahí lo emite |
| Tienda | Al comprar, por adelantado (nace pendiente: no hay pasarela) |

Y como el día de jardín ahora está pagado antes de usarse, **cancelarlo tiene
consecuencia**: `cancelarDiaDeJardin` aplica la política y, cuando devuelve,
anula el cobro marcándolo reembolsado en cero y le devuelve el día al pack. Un
perro que ya llegó no se cancela —eso es un retiro, y lo registra el equipo—.

La condición se muestra **antes de confirmar**, con las horas que quedan, y se
recalcula en el render y no al montar: si alguien deja la pestaña abierta toda
la tarde, lo que ve tiene que ser la condición de ahora y no la de cuando
abrió.

#### Devolver la plata no es lo mismo que anular el cobro

Cancelar dentro de plazo tiene **dos caminos distintos**, y confundirlos sería
prometer una transferencia que nunca llega:

- **El cobro estaba pendiente** → anularlo YA es la devolución. No hay plata
  que mover: queda reembolsado en cero y no se le pide ninguna cuenta.
- **El dueño alcanzó a pagar** → la plata está en la casa y hay que
  devolverla. El cobro queda reembolsado **conservando el monto**, que es
  justamente lo que se le debe, y ahí sí se le piden los datos de
  transferencia.

Por eso el formulario de cuenta aparece **solo cuando hay algo que devolver**,
y nunca cuando se cancela fuera de plazo. Ofrecerle una transferencia a alguien
que nunca pagó, o a alguien que canceló tarde, es ofrecerle algo que no llega.

Los datos se guardan en la **ficha del cliente**, no en el cobro: nadie se sabe
su número de cuenta de memoria y pedírselo de nuevo en cada devolución es la
manera de que la devolución quede a medias. El RUT es **del titular**, que
puede no ser el cliente —hay cuentas a nombre de la pareja— y el banco rechaza
la transferencia si el nombre no calza.

#### Y la cancelación en sí llega a la bandeja

Una cancelación sin aviso es **invisible**: el día desaparece del calendario y
nadie se entera de quién avisó ni cuándo. Para la dueña eso importa — un cupo
que se libera con dos días es otra cosa que uno que se libera a las nueve de
la noche.

Por eso cada cancelación deja una `Notificacion` por el mismo canal que las
correcciones de ficha, en `/admin`. Una bandeja aparte sería una bandeja que
se deja de abrir.

El aviso dice el día, **con cuánta anticipación avisó** y en qué terminó el
cobro, que son los tres finales posibles: anulado porque no alcanzó a pagarlo,
pendiente de devolución porque sí pagó, o en pie porque canceló fuera de plazo.

**El aviso sale siempre, también fuera de plazo** — y ese es el que más
importa. La primera versión no lo mandaba en ese caso, porque esa rama volvía
antes; justamente la cancelación sobre la hora, que es la que deja un cupo que
ya no se alcanza a ofrecer.

Y como el día y la anticipación son **hechos y no cambios**, van sin `antes`:
la bandeja escribe la línea sola, sin el tachado ni la flecha que sí
corresponden a "9 kg → 12 kg".

Y la otra mitad: `/admin/pagos` tiene su propia tarjeta **"Por devolver"**, con
la cuenta completa a la vista para copiarla. Va aparte de los cobros pendientes
porque es al revés —ahí entra plata, acá sale— y juntarlas haría fácil
confundir cobrarle a alguien con devolverle. Una promesa que no aparece en
ninguna pantalla es una promesa que no se cumple.

`lib/servicios/cobros-pendientes.ts` junta las colas que quedan
esperando en el backoffice, y **no son la misma cosa**:

- El **recargo fuera de horario** es una DECISIÓN. El pack cubre el día, no
  que lo pasen a buscar a las ocho y media; pero si el dueño se quedó pegado
  en el Costanera una vez, la dueña puede perdonarlo. Dos acciones: cobrarlo
  o perdonarlo.
- El **saldo de hotel** es una EMISIÓN, no una decisión: el hotel se paga
  según la salida real y lo que falta contra el abono se debe. Lo único que
  cambió es quién lo emite.
- Los **días sin cobrar** son la red de seguridad: en la práctica son los
  ingresos no planificados, porque un día reservado desde el portal ya trae
  su cobro desde que se agendó. Si una jornada se registró y nunca se cobró,
  aparece acá hasta que alguien la emita.

**El día y el retiro tarde se cobran por caminos distintos** (2-12-2026).
El desglose de una jornada cerrada trae las dos líneas, pero el día por
cobrar emite **solo el día** (`totalDelDiaSinRecargo`). Con el total entero,
el perro sin reserva que se iba tarde pagaba el recargo adentro del día
—sin que nadie lo decidiera— y otra vez si alguien tocaba "cobrar" en la
cola del recargo; perdonarlo tampoco lo sacaba del día.

Y **el perro que sigue en la casa todavía no tiene precio**: su día no se
ofrece para cobrar hasta que se marca la salida, porque el tramo sale de
las horas que estuvo. Por lo mismo, la estimación que se guarda al
registrarlo no lleva recargo (`retiroEstimado`): el retiro es una hora
elegida de una lista, y uno que no ha ocurrido no llega tarde. Si nadie
cierra la jornada, al día siguiente aparece igual: esa es la red.

**La llegada de noche es la cuarta cola** (`llegadasPorDecidir`), y es una
DECISIÓN como el retiro tarde: cobrar o perdonar, y perdonada deja su cobro
en cero. Se ofrece recién con la visita cerrada —del jardín o del hotel—,
porque mientras el perro está en la casa la llegada todavía se puede
corregir y un cobro emitido no se corrige solo. Son dos conceptos de cobro,
`recargo_llegada_jardin` y `recargo_llegada_hotel`, y no uno, para que el
tablero sepa a qué línea sumarlo. No necesitó migración: `pagos.concepto` es
texto libre y lo emite Administración.

En `/staff` se avisa al marcar la llegada ("Llegó Fliki, fuera de horario.
Queda anotado para Administración") y **sin el monto**, por lo mismo que el
retiro tarde.

**El saldo de hotel se calcula contra el abono que se cobró, no contra el
de la cotización** (3-12-2026). Marcar la salida vuelve a cotizar y
reescribe `reserva.cotizacion`, y durante un tiempo eso incluyó su `abono`:
quedaba en el 50% del total REAL, y la cola restaba ese número. Reservó una
noche ($24.000, abonó $12.000), se quedó dos ($48.000), y Pagos ofrecía
emitir $24.000 cuando el saldo es $36.000; al revés, al que se iba antes le
cobraba de más. Corregir la hora lo empeoraba, porque la segunda vez la
cotización "original" ya era la pisada.

- **La fuente es el cobro** (`abonoCobrado`, en `lib/rules/precio-hotel.ts`):
  el `abono_hotel` de esa reserva en `pagos`, que nace con ella y que nada
  de lo que pase después con la estadía mueve. Por eso sirve también para
  las estadías que **ya estaban cerradas** con el abono pisado: no hubo que
  migrar nada.
- **Cuenta el abono pagado y el que sigue pendiente.** Ese cobro se debe
  por su cuenta, así que restarlo es lo que evita cobrarlo dos veces —una
  como abono y otra adentro del saldo—. El reembolsado no cuenta.
- **Sin ningún cobro a la vista se toma el de la cotización**, que ya no se
  pisa. No es un caso raro: el cuidador no ve los abonos —la base le
  muestra solo los cobros de su turno—, y el aviso "Queda por cobrar" que
  recibe al marcar la salida sale de lo que tiene a la vista. Para una
  estadía cerrada antes del arreglo, ese aviso puede seguir saliendo mal si
  el cuidador le corrige la hora; lo que emite Pagos, no.
- **El retiro re-cotiza, no cotiza de cero** (`recotizarHotel`, la gemela
  de `recotizarJardin`). De las horas sale lo que se recalcula: noches,
  horas adicionales y el descuento por duración —quien reservó seis noches
  y se quedó siete se lo gana, y al revés lo pierde—. Se conserva lo que se
  acordó al reservar: el descuento de segundo perro, que al retiro ya no
  hay cómo volver a decidir, y el abono. Y entran los paseos de 15 minutos,
  que el retiro se saltaba: `cotizarSalidaHotel` recibe la reserva entera
  justamente para que el retiro y la cola no armen cada uno su entrada.
- **Corregir la llegada de una estadía cerrada también vuelve a cotizar**,
  igual que en el jardín: el desglose guardado tiene que decir lo mismo que
  se va a cobrar.
- **El saldo nunca es negativo.** Si el perro se va antes y el abono cubre
  más que la estadía, la cola no ofrece nada y **no nace una devolución**:
  el folleto solo habla de cancelar con 48 horas, no de irse antes. La
  dueña lo dio por cerrado el 16-12-2026 ("como el hotel se abona parcial
  primero y se paga al cerrar la salida, no debería pasar eso"), así que
  se queda así. Solo pasa si el perro se va antes de la mitad de lo
  reservado: reservó cuatro noches ($96.000, abonó $48.000) y se fue
  después de una ($24.000).

El retiro no pasa por SQL —`reservar_hotel` es la gemela del precio **al
reservar**—, así que esto no tocó la base. Lo que no se recupera: una
estadía de segundo perro cerrada antes del arreglo perdió su descuento en
la cotización guardada, y de ahí no se puede reconstruir.

**Perdonar deja rastro.** Un recargo perdonado nace como cobro en cero y
marcado reembolsado, igual que la anulación del día de prueba. Borrarlo sería
más limpio de mirar y dejaría la cobranza del mes sin poder explicarse: un
cobro que desaparece no deja constancia de que existió ni de que alguien
decidió perdonarlo.

Y por eso **"¿ya se decidió?" se contesta con "¿existe un cobro de este
concepto para esta estadía?"**: perdonar deja un cobro en cero, no deja un
vacío, así que la cola no lo vuelve a ofrecer.

La tarjeta vive en `/admin/pagos` y **se esconde sola cuando no hay nada**: un
negocio al día no necesita mirar una tarjeta vacía todos los días. Muestra
cinco dueños y resume el resto, porque un fin de semana largo puede dejar
quince y quince bloques con botones no se leen, se barren.

**Se agrupa por dueño, no por perro.** No es una preferencia de diseño: el
cobro se le hace a una persona. Dos perros de la misma casa que salieron tarde
el mismo día son UNA conversación y una transferencia; con las filas sueltas
por perro, quien cobra tiene que ir juntando mentalmente cuáles son del mismo
dueño antes de poder escribirle. Por eso cada dueño trae su total y un "Cobrar
todo" cuando tiene más de uno.

Los dueños salen ordenados por **lo que lleva más tiempo esperando**, no por
monto: lo que se añeja es lo que se termina no cobrando.

Y "Perdonar" aparece **solo en el recargo**. Un saldo de hotel o un día ya
usado no son una decisión, son una deuda.

En `/staff` el cierre avisa el atraso **en tiempo, sin el monto** —"40 min
después de las 19:00" con plan, "después de las 21:00" en el día suelto—:
hay que conversarlo con el dueño que está ahí parado, pero poner un precio
en esa pantalla convertiría la entrega del perro en una negociación con
alguien que no tiene nada que decidir. Sin recargo no hay aviso: el día
suelto que se va a las 20:00 es un retiro normal. En Pagos la fila dice la
hora ("Retiro tarde, a las 21:20"), que es lo que se mira para perdonar.

El seed emite los dos cobros por separado y **deja los retiros tarde del
pasado ya decididos** —uno de cada seis perdonado—, porque la cola es para lo
que pasó recién y no para 60 días de historia esperando a alguien. Un día
suelto futuro también nace cobrado: se paga al agendarlo, no al llegar.

#### Emitir un cobro es avisarlo

Un cobro que aparece sin explicación es la manera segura de que el dueño
escriba preguntando qué es. Por eso `cobrarPendiente` emite **y avisa**, en la
misma llamada: si fueran dos, el día que alguien agregue otra pantalla que
cobre se le va a olvidar la segunda.

Lo que el dueño **agenda desde el portal no avisa**: ya vio el precio cotizado
antes de confirmar, y mandarle un mensaje sería contarle algo que acaba de
hacer. El aviso es para lo otro — el recargo que decidió Administración, el
saldo que salió de la hora real de salida, el día que se registró en la puerta.

Va por la capa de mensajería, así que con el canal `simulado` no toca la red y
el mensaje **queda igual en la bandeja**: el día que se enchufe WhatsApp, eso
mismo sale de verdad sin tocar una línea. Y **sin canal el cobro se emite
igual**: un mensaje que no sale no puede ser motivo para no cobrar.

En la app el dueño lo ve en la pestaña **Cobros** de Mi cuenta, con el total
por pagar arriba y cada cobro con su estado. Un cobro **reembolsado en cero no
se muestra**: es la constancia de algo que se anuló, y al dueño le diría "te
cobramos $0". Uno reembolsado **con monto** sí, pero dice "te lo devolvemos",
porque es plata que la casa le debe y no un cobro suyo.

#### Y el cobro se abre para ver de dónde sale

`lib/rules/detalle-cobro.ts` y `components/portal/cobro-con-detalle.tsx`.
Lo pidió la dueña el 24-12-2026: "que el cliente pueda ver el detalle de lo
que se le cobró". La pestaña Cobros mostraba el concepto, la fecha y el
monto —"Saldo de hotel, $36.000"—, que no explica nada, y un cobro que no
se entiende es un WhatsApp preguntando qué es.

Cada cobro es ahora una fila que se toca y se abre:

- **El título dice de quién y de qué es**: "Día de jardín de Maia", "Hotel
  de Simón: abono para reservar", en vez de la etiqueta seca del concepto.
- **Cuándo fue**, con las horas REALES si las hay: "llegó a las 09:10 y se
  fue a las 18:05". Es lo que explica por qué un día vale un tramo y no otro.
- **Cada línea con su monto y cada descuento por separado**, igual que al
  reservar.
- **Lo que explica el número**: por qué se cobra un día cancelado tarde,
  que el abono es la mitad y el resto va al retiro, cuántos días del plan
  lleva usados, y si está pagado o se le va a devolver.

El detalle no se guarda: se arma juntando el cobro con lo que lo originó
(`referenciaId`), que es donde quedó el desglose. Es una función pura.

**Lo que se muestra siempre suma lo que se cobró** (`totalMostrado`). El
desglose guardado puede no calzar con el monto, y en esos casos se dice la
diferencia en vez de mostrar una suma que no da:

- **El abono y el saldo del hotel** muestran la estadía entera, el total, y
  después lo que se resta: "Queda para pagar al retiro" o "Abono al
  reservar". Por eso el último renglón dice "Este cobro" y no "Total".
- **Un abono cuya estadía terminó siendo otra** —reservó una noche y se
  quedó dos— ya no es la mitad del desglose guardado, así que se muestra
  solo como abono; el detalle final está en el cobro del saldo.
- **Un servicio al que la casa le confirmó otro valor** muestra el de
  referencia y el "Ajuste al confirmar el valor".
- **Un retiro tarde cobrado con la regla anterior** ($1.000 por hora) no da
  lo que daría la de hoy: se muestra el monto y la hora, sin inventarle la
  cuenta. Con la regla vigente sí va bloque por bloque.
- **Sin lo que lo originó** —una referencia que no se encuentra— el cobro
  igual dice qué es y cuánto.

El test lo verifica con **todos los cobros de los dos escenarios de la
demo**, además de un caso por concepto.

Tres detalles:

- **El día no arrastra el retiro tarde**: son dos cobros, y cada uno
  explica lo suyo (`cotizacionDelDiaSinRecargo`).
- **El cargo del día de prueba se reconoce por el monto**: los cobros de
  un día de prueba comparten concepto y referencia, y el cargo por avisar
  tarde no tiene uno propio.
- **Las compras y las cuentas del mes se piden aparte y pueden fallar**:
  sin ellas el cobro se muestra sin su desglose. Mi cuenta no se cae por el
  detalle de una boleta.

No tocó la base: el dueño ya podía leer sus estadías, reservas, planes,
servicios, compras y cuentas.

**Administración ve el mismo detalle** (24-12, lo pidió la dueña horas
después), en dos lugares que contestan preguntas distintas:

- **`/admin/pagos`**: cada cobro pendiente de un cliente se abre antes de
  marcarlo "Cobrado". Lo que explica los cobros se pide recién al abrir la
  tarjeta del cliente, no para las treinta cerradas; mientras llega, la
  fila muestra el concepto y el monto, y marcar no espera al desglose.
- **La ficha del cliente** (`components/admin/cobros-de-cliente.tsx`):
  "Sus cobros", toda su historia del más nuevo al más viejo, con seis a la
  vista. Es lo que se mira cuando alguien escribe preguntando por un monto.
  **Van también los que quedaron en cero** —al dueño no se le muestran—:
  para la casa son la constancia de que se decidió no cobrar. Salen como
  "Perdonado" (un recargo) o "Anulado", y no se les arma un desglose con un
  ajuste que los lleve a cero: se dice qué eran y que no se cobraron.

El desglose es UN componente (`components/shared/desglose-de-cobro.tsx`)
para las dos caras; lo que cambia es la voz de las notas.
`detalleDeCobro` recibe para quién escribe: al dueño le dice "lo
cancelaste" y a la casa "lo canceló", y a la casa le agrega por dónde
entró la plata. Un test recorre todos los cobros de la demo y falla si a
Administración se le habla de tú.

Las situaciones que ve la casa (`situacionDeCobro`): por cobrar, vencido,
pagado, por devolver, devuelto, perdonado y anulado.

### La hora que pasó y la hora en que se marcó

`lib/rules/marca-de-asistencia.ts`. El cuidador marca de un toque, y a veces
marca después: el perro llegó a las 8:00 y él alcanzó a tocar el botón a las
8:40, con las manos ocupadas. Las dos horas son verdad y sirven para cosas
distintas.

- **`inicioReal` / `finReal` es lo que pasó**, y es lo único que cobra. De ahí
  salen el tramo del día y el recargo.
- **`inicioMarcadoEn` / `finMarcadoEn` es cuándo se apretó el botón.** No toca
  un peso: dice qué tan al día se está marcando, que es información sobre la
  operación y no sobre el perro.

Confundirlas sería cobrarle a un dueño por lo ocupado que estuvo el equipo.

**El check-in sigue siendo de un toque**: por omisión las dos horas son el
mismo instante, que es el caso normal. Corregir es volver a llamar al mismo
servicio con la hora de verdad — y eso importa porque el retiro del jardín
**vuelve a cotizar**: escribir el campo a mano habría dejado la hora corregida
y el cobro con el número viejo.

**La hora de marca se anota solo la primera vez.** Si ya había una llegada,
corregirla es arreglar un dato, no marcar de nuevo: ponerle "ahora" le
inventaría un atraso a quien solo ordenó el registro. Y una estadía vieja, que
nunca tuvo marca, se queda sin ella — "no se sabe" es la respuesta correcta, no
la hora en que alguien la editó.

**Corregir la llegada también vuelve a cotizar** (2-12-2026), no solo el
retiro: de la llegada sale el tramo del día. Se vio en producción con un
perro sin reserva registrado a las 20:48 y corregido a la hora en que había
llegado de verdad: el día seguía valiendo "menos de 4 h". La primera marca
de un día agendado no toca lo cotizado —es lo que el dueño vio—; una
corrección sí, porque cambia justamente las horas. Y se **re**-cotiza
(`recotizarJardin`), conservando los descuentos que el día ya tenía: cotizar
de cero al retiro perdía el de segundo perro, que se decide al agendar.

**Corregir la llegada de un perro que ya se fue no lo trae de vuelta.** La
primera versión ponía "presente" siempre, así que arreglar la hora de una
jornada cerrada la reabría: el perro volvía a "Adentro" y el cobro se
quedaba con el número de antes. Vale igual para el hotel.

**Registrar a un perro sin reserva ES marcar su llegada**, así que deja
`inicioMarcadoEn` y quién lo hizo. Antes quedaban vacíos, y al corregir la
hora ya no se sabía cuándo se había apretado el botón.

`describirDesfase` devuelve `null` bajo los
`NEGOCIO.asistencia.minutosDeMarcaAlDia`: marcar en el instante exacto es
imposible con un perro en brazos, así que un par de minutos no es un atraso, es
la vida real. Una pantalla que se queja de nada se deja de mirar.

**Dónde se corrige: en la ficha, no en la tarjeta.** La tarjeta tiene dos
blancos —el cuerpo abre la ficha, el botón grande marca— y un tercero los pone
a pelear. Probándolo se vio literal: tocar la hora abría la hoja de ajuste *y*
la ficha encima. Además el cuerpo de la tarjeta **es un `<button>`**, así que
otro botón adentro era HTML inválido.

### La ficha del perro

`components/shared/detalle-perro.tsx` es **una sola ficha para las tres
caras**: el staff la abre desde Hoy y Buscar, el admin la ve dentro de la ficha
del cliente. Mismo orden, mismos bloques. Quien usa las dos caras no tiene por
qué aprender dos formatos, y editar es lo que agrega el admin, no otra manera
de mirar los datos.

En el staff se abre tocando el cuerpo de la tarjeta; el botón grande de la
derecha sigue siendo la acción del día, así que marcar una llegada nunca abre
la ficha.

**La foto la sube el dueño** cuando crea la cuenta, no el equipo con el perro
en brazos. El admin la cambia desde la ficha del cliente si quedó mala.

El orden es el de las preguntas que aparecen con el perro en brazos: quién es,
qué come, qué cuidado especial tiene y si ya pasó algo antes. Por eso
`alimentacion` e `indicaciones` son campos propios y no un párrafo dentro de
`notas`: a la hora de almuerzo nadie lee un párrafo buscando la ración.

Los incidentes se muestran como historial de los últimos 6 meses, con el conteo
arriba ("2 anotados, 1 sobre leve") y los últimos cuatro en detalle.

### Lo que se calcula y lo que se pide

Tres datos de la ficha se **derivan** en vez de preguntarse, porque pedirlos
sería pedirle al dueño que haga una cuenta que la app puede hacer sola:

- La **edad** sale de `fechaNacimiento`, y el cumpleaños también.
- `desparasitadoHasta` sale del **antiparasitario**: el dueño dice la marca,
  cuándo se lo dio y si el formato dura 1 o 3 meses. La vigencia la calcula
  `vigenciaAntiparasitario`. `desparasitadoHasta` se conserva porque es lo que
  mira la admisión, que no tiene por qué saber de duraciones.
- El **vencimiento de cada vacuna** sale de la fecha en que se puso más la
  duración que Administración tenga configurada. Al dueño se le pide solo la
  primera: está escrita en el carnet, la otra es una cuenta.
- La **comida** dejó de ser un párrafo: son marca, medida y una o más
  raciones. `describirAlimentacion` la arma en una línea para la ficha. Lo que
  estaba escrito antes no se tira, queda como `notas`.

### Qué es obligatorio lo decide Administración

`ConfiguracionAdmision`, en el repositorio, no en `NEGOCIO`. La constante sirve
para lo que no cambia nunca —los 25 cupos—, no para algo que la dueña quiera
ajustar un martes.

`revisarAltaDePerro` (en `lib/rules/alta-perro.ts`) recibe esa configuración en
vez de leerla, así que sigue siendo una función pura y se puede probar con
cualquier combinación. La valida `crearCuenta`, no el formulario: la pantalla
adelanta el aviso, pero la que no deja pasar una ficha incompleta es la capa de
servicios, que es por donde entra todo el mundo.

**Un campo entra en `camposObligatorios` recién cuando el formulario sabe
pedirlo.** Exigir algo que no se puede llenar deja el alta trancada sin
explicación.

Y `esterilizado` no tiene valor por defecto en el formulario: predeterminarlo
en "sí" hace que un macho sin castrar pase sin que nadie lo note, y en "no" que
la mitad de las fichas nazcan mal.

### La comida se pregunta en el orden en que se piensa

Primero **con qué se mide** la porción (medida, gramos o taza), después
**cuánto y en qué comidas**, y recién entonces **la marca** y la instrucción
especial. Cada paso aparece cuando el anterior está contestado: diez campos de
golpe hacen que el dueño llene cualquier cosa para salir del paso.

La cantidad acepta **fracciones**: "1/2", "½" y "0,5" son todas correctas para
quien las escribe, y rechazar una por no ser la que esperaba el campo es
culpar a la persona de una limitación nuestra. `parsearCantidad` las entiende
y el campo escribe abajo lo que entendió ("½ taza"), para que nadie se quede
con la duda hasta guardar.

Media taza va en **singular**: "½ tazas" no lo dice nadie, así que la
pluralización mira `cantidad <= 1`, no `cantidad === 1`.

Las **raciones son varias** porque hay perros que desayunan media taza y cenan
una entera. La pantalla parte con una sola —que es el caso normal— y el "+"
vive al lado de las comidas, que es donde se nota la diferencia. La **medida**
es una sola para todas: un perro no come media taza en la mañana y 200 gramos
en la noche.

Una comida ya tomada por otra ración se muestra apagada: nadie come dos veces
al almuerzo, y dejar elegirlo produce una ficha que se contradice sola.

Y la sección dice "dinos cómo le gusta comer a tu perrito", no "lo que el
equipo mira a la hora de almuerzo": al dueño le estamos preguntando por su
perro, no explicándole nuestra operación.

### Las listas las mantiene Administración

Razas, marcas de comida y marcas de antiparasitario viven en
`Configuracion.catalogos` y se editan desde `/admin/configuracion`. Una raza
nueva no puede depender de que alguien toque el código.

Toda lista lleva **"Otra (escríbela)"**, que no es parte del catálogo sino una
opción del formulario: ninguna lista está completa y el dueño nunca puede
quedar trancado porque su raza no esté. Por eso tampoco se puede borrar.

Los desplegables son `<select>` **nativos**. En el celular abren la rueda del
sistema, que se usa con una mano y trae la accesibilidad gratis; veinte razas
en chips no caben y una lista dibujada a mano se pelea con el teclado de iOS.

### El peso y la castración no tienen excepción

Lo definió la dueña el 25-12-2026, con estas palabras: "un perro que supera
el peso límite (no se aceptan perros de más de 20 kg)" y "validar que no se
registren machos sin esterilizar, no hay opción". Se acabaron las dos
excepciones que había:

- **La habilitación por peso.** Hasta ese día la cuenta se creaba igual, a
  Administración le llegaba un aviso y podía recibir al perro desde la
  ficha del cliente ("Recibirlo igual con 24 kg"). Ya no existe el botón ni
  el servicio (`habilitarPeso`). Preguntada, eligió eliminarla **del todo**:
  un perro que ya estaba habilitado deja de poder reservar.
- **La edad de castración.** Al macho de menos de 7 meses no se le exigía,
  porque el veterinario todavía no la indica. Preguntada, eligió
  **ninguno sin castrar**, tenga la edad que tenga.

Las reglas son `excedePeso` y `faltaCastracion`, en `lib/rules/admision.ts`,
y las usan las dos puertas:

- **El alta** (`impedimentosDeInscripcion`, en `alta-perro.ts`): bloquea la
  cuenta. Vale también para el "Nuevo cliente" de Administración, que no
  pasa por el formulario largo: por eso va aparte de `reparosDeAlta`.
- **La admisión al reservar** (`evaluarAdmision`): bloquea a los que ya
  estaban. Un perro que **sube de peso después** sigue pudiendo corregir su
  ficha —es un hecho, y la ficha tiene que decirlo—, pero con más de 20 kg
  no agenda.

**No se ofrece el WhatsApp al lado del peso.** Poner "escríbenos" junto a
algo que no tiene excepción es prometer una. Lo único que tiene vuelta es
un peso mal anotado, y eso lo corrige el dueño en la ficha: Mi cuenta y el
día de prueba lo dicen así. En la castración de un perro **ya inscrito** sí
va, porque el dueño no puede marcarla solo: cuando lo castre nos avisa.

`excepcion_peso` sigue existiendo como columna —hay fichas que la traen y
`proteger_ficha_de_la_casa` la nombra— pero la app dejó de leerla
(`SOLO_EN_LA_BASE`, en `esquema.test.ts`).

En la base lo cuida `20261225120000_admision_sin_excepciones`:
`revisar_admision` redefinida, y el disparador
`solo_se_inscribe_lo_que_se_recibe`, que no deja al dueño inscribir un
perro con sobrepeso ni un macho sin castrar escribiendo por fuera. Solo al
dueño y solo al inscribir: restaurar un respaldo tiene que poder traer a un
perro que subió de peso después.

### Lo que bloquea el alta y lo que solo avisa

`reparosDeAlta` separa las dos cosas, igual que `evaluarAdmision`:

- **Bloquea** lo que no tiene vuelta: el peso sobre 20 kg y el macho sin
  castrar (ver arriba).
- **Avisa** una vacuna o un antiparasitario vencidos. Se renuevan antes de
  venir, así que rechazar ahí sería perder un cliente por algo que se arregla
  en una visita al veterinario. El mensaje dice claro que sin ponerlos al día
  no lo podemos recibir el día de prueba.

"Escríbenos" sin un número es una puerta pintada. `<ContactoCasa />` pone el
WhatsApp de la casa, que es `Configuracion.whatsappDeContacto` y se edita en
`/admin/configuracion`. Vacío, promete lo único que se puede cumplir: que le
escribimos nosotros.

### Lo que impide agendar se ve antes de elegir hora

`/dia-de-prueba` revisa la admisión apenas se elige el perro y el día, no
después de tocar una hora. Si falta algo que el dueño arregla solo (vacuna,
antiparasitario) le abre su ficha ahí mismo para corregir la fecha; si pasa
por la casa (la castración, la sociabilidad), le pone el WhatsApp; y si es
el peso, le dice que no lo podemos recibir y que corrija la ficha si quedó
mal anotado, sin WhatsApp. Y siempre hay un
"Volver a mi cuenta": una pantalla que dice "no puedes" sin decir qué hacer es
la que ya nos reportaron.

### Los datos guardados se migran, no se botan

`normalizarDatos()` pone al día lo que ya está en `localStorage` y **lo vuelve
a escribir**. Si la migración viviera solo en memoria, cada carga la repetiría
y un respaldo descargado saldría con la forma vieja.

Cada paso tiene que poder correr dos veces sin hacer daño: esto se ejecuta en
cada carga. Y nunca se cambia la clave del almacén para "empezar limpio" — los
datos que alguien tiene en su celular son su demo.

### El perro que llega sin reserva

Pasa: el dueño se complicó y aparece en la puerta. La app **no bloquea** el
registro, aunque falten requisitos o no quede cupo. Muestra los reparos y pide
un toque explícito ("Registrar de todas formas").

El motivo: si el sistema se niega, el perro igual está adentro y la ocupación
del día queda mal contada. Eso es peor que el problema que el bloqueo intenta
evitar. La decisión la toma quien está mirando al perro; la app le pone
enfrente lo que necesita saber —cupos libres, vacunas vencidas, plan con
saldo, cuánto sale— y después registra la realidad.

Lo único que sí se bloquea es registrar dos veces al mismo perro el mismo día:
eso no es una decisión, es un error. Desde el 16-12 cuenta también una
reserva de hotel que se pisa con esas horas: ese perro no llegó sin
reserva, le falta marcar la llegada.

Si **se queda a dormir**, entra como noche de hotel y no como día de
jardín (ver "Llegar fuera del horario de atención").

Solo aplica a perros que ya son clientes. Uno nuevo necesita su día de prueba
antes de quedarse, así que no puede entrar por esta vía. **Y eso no se
fuerza**: todo lo demás sí, porque el perro ya está en la puerta y la decisión
es de quien lo está mirando, pero la jornada completa en la casa es
exactamente lo que el día de prueba evalúa. Dejarlo entrar sería saltarse la
evaluación, no decidir sobre ella. Lo cuida `registrarIngreso`, no la
pantalla, que es por donde entra todo el mundo.

La primera versión escribía la regla en la pantalla —"solo perros que ya son
clientes"— y ofrecía a cualquiera igual, y `forzar` saltaba el reparo del día
de prueba junto con los demás. Una pantalla que enuncia una regla y la
incumple es peor que una que no la menciona.

En la lista el perro que no es cliente **igual se muestra**, apagado y con el
motivo al lado. Esconderlo haría que quien está buscando a un perro que sabe
que existe piense que la app se equivocó; y si ninguno de los resultados puede
quedarse, abajo dice qué hacer —el día de prueba lo agenda el dueño y lo
aprueba Administración—, porque no es algo que se resuelva en la puerta.

### El portal del cliente

`/lib/servicios/reservas.ts`. Todo pasa por la misma puerta: se **cotiza**
primero —con capacidad y admisión ya revisadas— y recién después se confirma.
Así la pantalla muestra el precio en vivo y los reparos sin haber creado nada.

A diferencia del ingreso no planificado del staff, acá **sí se bloquea**: el
cliente reserva a futuro y no hay ningún perro en la puerta que registrar.

- El día suelto de jardín **se paga por adelantado**, al agendarlo. Lo que se
  descuenta al agendar, si el perro tiene plan, es el día del pack.
- **Cancelarlo sigue la misma forma que el hotel**: con 24 horas o más de
  aviso no se cobra —y el día del pack vuelve al saldo—; con menos, el día se
  pierde. Son 24 y no las 48 del hotel porque es un solo día: pedir dos días
  de aviso para cancelar una jornada dejaría sin salida a cualquiera que se
  enferme la noche antes. Pasado el corte el cupo ya no se alcanza a
  revender, así que el día se cobra igual.
- La reserva de hotel queda **por confirmar** con el cobro del abono del 50%
  **pendiente**: no hay pasarela, el dueño transfiere y la reserva se
  confirma cuando Administración marca el abono pagado (`marcarPagado`). El
  cupo queda tomado desde que reserva —una reserva pendiente ocupa—, porque
  si no dos dueños podrían transferir por el mismo lugar. El saldo se cobra
  al retiro.
- **Cómo se paga se dice donde se paga.** `<ComoPagar />` va junto al abono,
  al día suelto y al total "Por pagar" de Mi cuenta: "transferencia" abre
  los datos ahí mismo y "escríbenos" / "avísanos" abren el WhatsApp de la
  casa con el mensaje escrito. Los datos de la cuenta son
  `Configuracion.transferencia`, se editan en `/admin/configuracion`, y
  vacíos dicen que llegan por WhatsApp.
- La tienda, si un producto no alcanza, **compra lo que hay y lo avisa**, en
  vez de fallar la orden entera: en una tienda de mostrador eso es lo que pasa.
- El desglose que ve el cliente muestra **cada descuento por separado**.
- **"Lo que viene" es lo que todavía no termina.** Un día finalizado, o al
  que el perro no llegó, ya pasó aunque sea de hoy, y no aparece ahí.
  "Cancelar" se ofrece solo en un día **esperado**: si el perro ya llegó es
  un retiro, y lo registra el equipo. Se vio en producción el 22-10: un
  ingreso sin reserva ya cerrado salía como si fuera una reserva, ofrecía
  cancelarlo, y al tocar fallaba con un "no pudimos" sin motivo.
- **Cuando algo falla, la pantalla dice por qué.** Un `catch` que muestra
  "no pudimos" a secas deja al dueño sin saber si reintentar o escribirnos,
  y a quien revisa sin pista. El motivo sale del servicio
  (`ReservaRechazada`, `RegistroRechazado`) o del mensaje de la base.

Los `input type="date"` se ven en el formato del navegador, que puede no ser el
chileno. Por eso llevan la fecha escrita debajo.

### Los servicios spot se piden, no se compran

`agendarServicio` en `lib/servicios/reservas.ts`, `serviciosPorConfirmar` en
`cobros-pendientes.ts`, y la tarjeta de `/admin/pagos`.

Los tres servicios sueltos tienen algo en común que el hotel y el jardín no
tienen: **el precio depende de algo que se verifica con el perro acá**. El
baño, del pelo y del peso; el traslado, de los kilómetros de verdad y de si
la hora cae en punta. El número que ve el dueño en el portal es el del
afiche, y el afiche es una matriz, no un precio.

Por eso el flujo no es comprar sino pedir:

- Se muestra **la tabla del afiche completa**, no solo la línea que le tocó
  (`<TablaPrecios />`). Con "precios desde" el dueño no sabe cuál es el
  suyo, y viendo el cuadro entiende por qué su valor puede moverse.
- La pantalla promete, antes del botón y no detrás de un enlace: **"Te
  hablaremos en breve para confirmar el valor."**
- El servicio nace en `por_confirmar` y **sin cobro**. Esa promesa no
  convive con un cobro ya emitido por un monto exacto: sería decirle que lo
  conversamos mientras ya le cobramos.
- Administración le pone precio y lo emite desde **"Servicios por
  confirmar"**, en `/admin/pagos`. Es la otra mitad de la promesa: sin esa
  cola, un servicio pedido desde el portal no se cobra nunca.

**La cotización no se reescribe al confirmar.** Es lo que el dueño VIO, y por
eso quedó guardada; el valor final vive en el cobro, igual que en el hotel,
donde la cotización es una cosa y el saldo que se emite al retiro es otra.
Pisarla dejaría el desglose sin cuadrar con su propio total y borraría de qué
se habló.

La cola va en su propia tarjeta y no en la de cobros pendientes porque **la
pregunta es otra**. En el recargo se decide si se cobra; en el saldo y en el
día, cuándo se emite. Acá falta el monto, y sale de una conversación que la
app no tuvo — por eso el campo viene con lo cotizado escrito y se puede
cambiar: es el punto de partida, no el resultado.

#### El carrito

Dos botones, porque son dos intenciones: **"Agendar servicio"** para el que
viene por una sola cosa, y **"Agregar al carrito"** para el que quiere baño y
traslado y no tiene por qué agendar dos veces ni recibir dos conversaciones.

Cada ítem guarda **su entrada completa, con SU día y SU hora**, no solo el
tipo. Guardarlos contra los campos del formulario los haría cambiar solos
cuando el dueño mueve la fecha para elegir el siguiente, y un baño del sábado
se volvería un baño del lunes sin que nadie lo tocara.

El total del carrito dice **"Total referencial"**, por lo mismo que la nota.

**Un toque, un pedido** (16-12). A diferencia del día y del hotel, que la
base rechaza repetidos, dos servicios iguales son dos servicios: nada los
ataja. El botón se apagaba recién después de cargar el módulo de reservas
con un `await import(...)`, y en ese rato un segundo toque pedía el baño dos
veces. Ahora el módulo va importado arriba y una marca (`useRef`) corta el
segundo toque sin esperar el render: medido con dos clics en el mismo
instante, antes nacían dos servicios y ahora uno.

#### Y el dueño lo ve

En "Lo que viene" de Mi cuenta, con la insignia **Servicio** y la línea
"Te hablamos en breve para confirmar el valor". Antes de esto los servicios
no aparecían en ninguna pantalla del dueño —lo único que los delataba era el
cobro—, así que al dejar de nacer cobrados habrían desaparecido del todo.

Por eso `porConfirmar` dejó de ser una bandera y pasó a ser la frase: en el
hotel falta el abono, en un servicio falta que la casa confirme el valor, y
no son lo mismo.

#### El afiche vive en un solo lugar

`components/shared/tabla-precios.tsx`. Los mismos números los muestran la
landing (para quien todavía no es cliente) y el portal (para quien está
agendando). Los montos salían de `PRECIOS` en los dos lados, así que no se
iban a desincronizar por un valor; se iban a desincronizar por una **fila**:
una tabla gana un tramo y la otra no.

#### Esto no necesitó migración

`servicios.estado` es `text` sin `check`, y la política de inserción del dueño
solo verifica su `cliente_id`. El estado nuevo entra tal cual en la base que
ya está corriendo.

Con una consecuencia conocida, de la misma familia que el monto (ver "Lo que
RLS no puede cuidar"): **el dueño puede insertar un servicio ya `agendado`**
desde la consola, y así saltarse la cola y no aparecer nunca para cobrar. Hoy
el daño está acotado —son pocos servicios y la casa los ve en la agenda— y se
cierra igual que los otros: un disparador que fuerce `por_confirmar` en lo que
inserta el dueño, como `lo_que_agenda_el_dueno` hace con las estadías.

### La puerta de entrada del portal

`/lib/servicios/registro.ts` y las pantallas `/crear-cuenta` y
`/dia-de-prueba`.

Para un visitante sin cuenta, **"reservar" significa crear la cuenta**: la casa
exige el día de prueba antes de la primera estadía, así que no hay nada que
reservar todavía. El botón de la landing lo lleva a `/crear-cuenta`, no a la
pantalla de roles —esa es el interruptor del prototipo y vive al final de la
portada, con letra chica—.

El alta pide los datos del dueño y del perro, incluidos los **vencimientos de
las vacunas**: el día de prueba ya es una jornada completa en la casa con otros
perros, así que la admisión se aplica igual. Lo único que impide crear la
cuenta es lo que no tiene vuelta: el peso sobre 20 kg y la esterilización
de los machos (ver "El peso y la castración no tienen excepción").

#### Si no deja crearla, dice por qué

El botón "Crear cuenta" **no se apaga** cuando falta algo. Apagado no decía
por qué: el dueño llenaba el formulario, tocaba el botón y no pasaba nada —
lo reportó la dueña el 06-11—. Y la ficha del perro avisaba solo lo
**primero** que faltaba, en un aviso flotante que se iba solo.

Ahora el toque responde siempre. Si falta algo, abajo del botón aparece
**todo** lo que falta, separado en "Tus datos", "La ficha de Trufa" y, aparte,
lo que no tiene vuelta (el peso y la castración), y la pantalla baja hasta ahí. Cada
grupo trae "Ir a corregirlo", porque el formulario es largo y un campo en
rojo tres pantallas más arriba no se ve. El aviso se recalcula en cada render:
se achica a medida que se corrige y desaparece cuando ya se puede crear.

Lo del dueño lo revisa `revisarDatosDelDueno` (`lib/rules/alta-cuenta.ts`),
igual que `revisarAltaDePerro` revisa al perro: antes era un sí/no suelto en
la pantalla, que alcanzaba para apagar el botón y no para decir qué faltaba.
Ahora también ataja un email sin arroba, que antes llegaba hasta Supabase.

Sigue valiendo que lo que falta se marca **recién al intentar**: ir marcando
en rojo lo que todavía no alcanza a escribir es hostil. La excepción son el
WhatsApp y las contraseñas, que ya avisaban apenas tenían algo escrito.

### La dirección se elige, no se escribe

`components/shared/campo-direccion.tsx` y `lib/integraciones/direcciones/`.
El alta pide la **dirección** con sugerencias de Google Places, limitadas a
Chile y priorizando lo que queda cerca de la casa (`NEGOCIO.ubicacion`). La
**comuna sale de lo que eligió**: no se le pregunta aparte.

- Es válida recién cuando se **elige de la lista** y trae **número**. Un
  texto escrito a mano puede no existir, y eso se descubre el día del
  traslado. Editar después de elegir la deja sin confirmar.
- La comuna es `administrative_area_level_3`, no `locality`: en el centro
  Google dice "Santiago" para direcciones de comunas vecinas.
- Se usa la API de datos y no el widget de Google, que dibuja su caja en un
  shadow DOM sin los estilos de la marca. Sugerencias y detalle van con el
  mismo token de sesión, que Google cobra como una sola búsqueda.
- **Sin `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, o si el script no carga**, el campo
  vuelve a ser dirección y comuna escritas. El alta nunca se tranca por
  nosotros. La llave es pública y se protege con restricción de dominio y de
  API en Google Cloud (ver `.env.example`).

Las contraseñas llevan **el ojo para verlas** (`InputClave`): en el celular se
escribe con el pulgar, y una mal tecleada se descubre recién cuando el login
la rechaza. Parte oculta, por si hay alguien mirando.

### "Olvidé mi contraseña": la sesión tiene que ser la del enlace

`/ingresar/clave`. La primera versión dejaba cambiar la contraseña con
**cualquier sesión abierta** en ese navegador. Y el enlace casi siempre se
abre en otro aparato que el que lo pidió: se pide en el computador y se abre
desde el correo del teléfono. Ahí Supabase no lo puede usar —le falta la
mitad (`code_verifier`) que quedó guardada donde se pidió— y, a propósito,
**no borra la sesión que había**. La pantalla veía esa sesión, mostraba el
formulario y le cambiaba la contraseña a la cuenta abierta en ese navegador,
no a la del correo. **Pasó probándolo el 22-10**: se pidió para la cuenta de
prueba, la pantalla dijo que el cambio había salido bien, la contraseña nueva
no entraba y la antigua sí — el cambio cayó en la cuenta abierta en el
navegador donde se abrió el enlace. Con el arreglo publicado se repitió la
prueba en un solo navegador y funcionó.

Ahora pregunta `sesionDelEnlaceDeClave`, que solo acepta la sesión si la
librería **usó** el enlace. La señal es que, al usarlo, la librería borra el
`code` de la barra; si sigue ahí, no se pudo usar y la sesión es ajena. Por
eso la pantalla lee la dirección en el render, antes de que nada la limpie.
Y dice **de qué cuenta** es la contraseña antes de guardarla.

#### Y el enlace tiene que servir donde se abra

Una versión anterior de este archivo decía que abrir el enlace en otro
aparato "es el límite del flujo con `code_verifier` (PKCE), no un error".
Eso estaba **mal**: es el límite de ESE flujo, no de recuperar contraseña.
Y el caso raro no era: **la mayoría abre el correo en el celular**, y Gmail
y Outlook abren su propio navegador interno, que para efectos de
almacenamiento es otro navegador. O sea que el camino "bueno" fallaba casi
siempre. Pasó con la cuenta de administración el 26-10 y hubo que arreglarla
por SQL.

El arreglo es el otro formato de enlace que Supabase ofrece: el correo trae
un **`token_hash`** y la app lo canjea con `verifyOtp`. No necesita nada
guardado en el navegador, así que el enlace sirve donde se abra.

`sesionDelEnlaceDeClave` entiende **los dos**, y eso no es por simetría:

- `?token_hash=…&type=recovery` → `verifyOtp`. Que responda bien ES la
  prueba de que la sesión salió del enlace — una garantía más fuerte que la
  del camino viejo, donde había que deducirlo mirando si la librería había
  limpiado la barra.
- `?code=…` → el camino PKCE de antes. Se mantiene porque los correos ya
  mandados lo usan y porque **la plantilla se cambia a mano en Supabase**:
  hasta que alguien la cambie, este es el único enlace que llega. Por eso el
  código se puede publicar solo, sin coordinar con nada — lo contrario de
  `planes_y_dia_de_prueba`.

Solo se acepta `type=recovery`. Un token de otro tipo tiene su propia puerta,
y escribir una contraseña no es lo que proponía ese correo.

**Y cuando no sirve, la pantalla dice POR QUÉ.** Antes había un solo mensaje
—"se abre donde lo pediste"— para tres causas, así que a quien se le había
gastado el enlace lo mandaba a repetir justo lo que no iba a funcionar. Son
tres salidas distintas: `vencido` (pide otro), `otro_navegador` (ábrelo
donde lo pediste) y `sin_enlace` (pídelo en ingreso). El mensaje de vencido
menciona que **algunos correos abren los enlaces solos para revisarlos** y
los gastan: explica el caso en que falla al primer clic, que si no parece
cosa de brujas.

El token se borra de la barra apenas se usa, como ya hacía la bienvenida del
equipo con el suyo.

### El día de prueba

Es **media jornada** de un día de jardín normal —6 horas, la mitad de las 12
que abre el jardín— con **hora de llegada a elección en bloques de 30
minutos**. Por bloque entra **un solo perro nuevo**, aparte del cupo de 25 de
la casa: dos primerizos llegando juntos es una presentación que nadie alcanza
a acompañar.

El calendario muestra disponibilidad de verdad. Dejar elegir cualquier día y
fallar al confirmar es peor que mostrar el día lleno desde el principio.

A diferencia del día suelto de jardín, **se cobra al agendar**: es la
evaluación de un perro que todavía no es cliente y el cupo queda tomado desde
ese momento. El cobro nace **pendiente** —no hay pasarela, y en la realidad los
primeros meses se paga por transferencia—; Administración lo marca pagado desde
la pantalla de pagos.

Se agenda como una `EstadiaJardin` con `origen: "dia_de_prueba"` y deja al
perro en `diaDePrueba.estado = "agendado"`.

**Se anuncia en palabras y con la hora**: "Día de prueba el próximo jueves 29
de octubre a las 09:00". `describirDia` (en `lib/utils/fecha.ts`) dice "hoy",
"mañana", "el próximo…" dentro de la semana que viene y "el jueves 5 de
noviembre" más allá; "2026-10-22" obliga al dueño a hacer la cuenta. La hora
no está en el perro sino en la estadía, así que `alertasDePerro` la recibe
de quien la tenga a mano.

En Mi cuenta el día agendado **no es una alerta**: es lo que se esperaba que
hiciera. Va en verde, sin triángulo, y cierra con "¡Te esperamos!". En el
backoffice sí sigue siendo alerta, porque el perro todavía no es cliente.

**Y cambia con el día** (16-12), porque decía "¡Te esperamos!" también
después de la visita. `diaDePruebaParaElDueno` (`lib/servicios/evaluacion.ts`)
lo dice en tres momentos: antes, el día, la hora y la invitación; con el
perro en la casa, "Chispa está con nosotros en su día de prueba"; y
pasado, "Su día de prueba fue el martes 15 de diciembre. Te contamos cómo
le fue apenas lo revisemos". "Pasado" es lo mismo que la cola del veredicto
(`situacionDelDiaDePrueba`): lo que Administración ya puede decidir es lo
que el dueño ya hizo. No dice "vino", porque si nadie marcó la llegada la
app no lo sabe. Y toma la jornada con `diaDePruebaVigente`, igual que la
cola: antes buscaba la que calzara con la fecha de la ficha.

**Cancelar y reprogramar**, con 24 horas de corte:

| | Cancelar | Cambiar la fecha |
|---|---|---|
| Con 24 h o más | El cobro se anula; si ya pagó, se le devuelve entero | Sin costo |
| Con menos de 24 h | El cobro pasa a $5.000; si ya pagó, se le devuelve el resto | Se suma un cargo de $5.000 |

Si el cobro está pendiente, **anularlo es la devolución**: no hay plata que
devolver, hay un cobro que dejar de existir. Y no se borra, se marca
reembolsado en cero: un cobro que desaparece no deja rastro de que existió, y
la cobranza del mes tiene que poder explicarse.

**Si ya lo pagó, la plata está en la casa y vuelve**, igual que en el día de
jardín (ver "Devolver la plata no es lo mismo que anular el cobro"). A tiempo,
el cobro queda reembolsado **conservando el monto** y aparece en "Por
devolver". Tarde, la casa se queda con el cargo y devuelve el resto: el cobro
se **reparte** —el mismo queda pagado por $5.000 y los otros $5.000 van en un
cobro aparte, reembolsado, con la fecha de emisión y de pago del original—.
Se reparte y no se suma un cobro de devolución porque el tablero suma
montos: uno nuevo inflaría el ingreso del día, y lo que entró tiene que
seguir sumando lo que entró. La primera versión solo miraba el cobro
pendiente: quien había transferido y cancelaba a tiempo se quedaba sin su
plata y sin que nada lo mostrara.

Quien paga antes no puede salir peor parado que quien no pagó: el que no
transfirió y cancela tarde debe $5.000, así que el que transfirió los
$10.000 recupera $5.000. Una versión anterior de las condiciones decía "no
hay devolución" para el aviso tardío. Desde el 06-11, a pedido de la dueña,
las condiciones que se ven antes de pagar dicen **solo el cargo**: "con menos
de 24 horas, cancelar o cambiar la fecha cuesta $5.000", sin el porqué ni la
devolución del resto. La regla es la misma; que el resto vuelve se dice al
cancelar, en la pantalla del día de prueba, que es cuando le toca.

La pantalla del día de prueba muestra la condición **antes** de cancelar,
recalculada en el render, y si algo vuelve pide la cuenta ahí mismo con el
mismo formulario del día de jardín (`components/portal/cuenta-para-devolver.tsx`),
que se guarda en la ficha del cliente.

**Cada aviso tardío se cobra por su cuenta.** El cargo por mover el día
encima de la hora es un cobro aparte, y cancelar después a tiempo anula el
cobro DEL DÍA —el primero que se emitió— pero no ese cargo: el cupo que se
perdió con el cambio ya se perdió. Moverlo tarde y cancelarlo tarde son dos
cupos perdidos y dos cargos. La primera versión los juntaba en uno, y un
cambio tardío seguido de una cancelación a tiempo salía gratis.

Cancelar y mover le dejan un aviso a Administración, igual que el día de
jardín: el día, con cuánta anticipación avisó y en qué quedó el cobro. Al
mover, el día va con su antes y su después, porque eso sí cambió.

#### Y alguien tiene que cerrarlo

`lib/servicios/evaluacion.ts` y la tarjeta de `/admin`. El día de prueba es
una evaluación, y hasta que no tiene veredicto el perro **no puede reservar**
— o sea, un cliente que no vuelve.

El estado ya se podía cambiar desde la ficha del perro, con dos problemas que
lo hacían inservible: no se encontraba —había que acordarse de qué perro vino,
buscar a su dueño y entrar a editar, sin que nada avisara que faltaba una
decisión— y pasaba por la validación de la ficha completa, así que a un perro
al que le faltaba un dato no se le podía dar el veredicto. Aprobar es un
juicio sobre cómo se portó, no sobre si el formulario está lleno.

Ahora es su propia acción, con su propia cola en el tablero, ordenada por el
que lleva más tiempo esperando: lo que se añeja es lo que se termina no
decidiendo. Se esconde sola cuando no hay nada.

**Aprobar es un toque; rechazar pide el motivo.** Casi todos se aprueban, y un
rechazo sin explicación no le sirve a nadie el día que alguien lo lea. La nota
se guarda también al aprobar: "le costó la primera hora pero después jugó
bien" es justo lo que el equipo quiere leer cuando el perro llegue.

Hasta el 16-12 eso era cierto en el servicio y no en la pantalla: la fila
pedía nota solo para rechazar. Ahora el campo está a la vista y es
opcional —aprobar sigue siendo un toque—, y lo escrito pasa a ser el
motivo si al final no se aprueba. **Y se lee en la ficha**, que antes no
la mostraba en ningún lado: `DatosPerro` la agrega con `paraLaCasa`, que
ponen la ficha del equipo y la del cliente en `/admin`. **La del dueño no
la muestra**, por lo mismo que Mi cuenta no le escribe el motivo del
rechazo.

Solo entran los días que **ya pasaron**: uno agendado para el jueves no se
evalúa el martes. Y la fecha que manda es la de la jornada, no la de la ficha:
si lo reprogramaron, la estadía es la que quedó.

**Y mira si el perro vino, no solo la fecha** (30-11). La primera versión
comparaba `fecha <= hoy`, así que a las ocho de la mañana ya ofrecía aprobar
a un perro que llegaba a las diez. `situacionDelDiaDePrueba` lo decide: el
día de hoy entra recién cuando el equipo marca la **salida**; mientras
tanto sigue en "agendados", que dice "está en la casa" si ya llegó. Uno que
ya pasó entra siempre, porque si nadie marcó nada alguien tiene que
cerrarlo, y la tarjeta dice qué se sabe: "nadie marcó su llegada" o "llegó,
y nadie marcó su salida". `resolverDiaDePrueba` rechaza lo mismo, porque la
ficha del cliente también llega al servicio.

**La jornada que vale es la última que no se canceló**
(`diaDePruebaVigente`). Antes se tomaba la primera que aparecía: un perro
que canceló el día 10 y agendó para el 22 salía el 15 "por evaluar", con la
fecha de un día al que nunca vino.

**Y "no llegó" se puede marcar**, desde la misma fila y solo cuando nadie
marcó la llegada de un día que ya pasó (`marcarQueNoLlegoAlDiaDePrueba`).
La jornada queda `no_show` y el perro vuelve a `pendiente`, que es lo que
lo deja agendar otro día; en ese orden, para que repetirlo termine lo que
faltó. **El cobro no se toca**: el día se reservó y el cupo se perdió, y
perdonarlo es decisión de Administración, en Pagos. Va como enlace y con
confirmación porque es la salida rara; con la llegada marcada no se ofrece
—ese perro vino—. Lo decidió una sesión; falta que la dueña confirme qué
se cobra cuando un perro no llega a su día de prueba.

#### Y los que vienen, en la misma tarjeta

Esa regla —solo los que ya pasaron— es correcta para un veredicto y dejó un
agujero: un día de prueba recién agendado **no aparecía en ningún lado** del
backoffice. La cola no lo miraba, y el calendario de ocupación muestra un
número, no quién. La casa se enteraba el día que el perro aparecía en la
puerta, que es la primera vez que ese dueño le pide algo: justo el que no
puede pasar desapercibido.

`diasDePruebaQueVienen` llena la otra mitad, en la misma tarjeta y sin
botones: todavía no pasó nada que decidir. El veredicto va arriba porque es
lo que tranca a un cliente. La tarjeta se esconde cuando no hay ninguna de
las dos cosas.

Los lista **por la estadía**, no por `perro.diaDePrueba.fecha`, así que
reprogramar los mueve; y sin tope por arriba, porque un rango de "los
próximos siete días" dejaría invisible al que agendó para el mes que viene,
que es exactamente el problema que esto viene a arreglar.

**Y el dueño se entera.** Al aprobar, lo único que cambiaba en su pantalla
era que DESAPARECÍA un aviso, y la ausencia de una advertencia no se nota: el
dueño pagó, vino, y se quedaba sin saber que ya podía reservar.
`<YaPuedeReservar />` lo dice arriba de todo en Mi cuenta, con el botón.

No hay bandeja ni estado de "leído": la condición ES el estado —aprobado y
sin ninguna reserva todavía— así que el aviso se apaga solo cuando reserva,
que es justo cuando deja de hacer falta. El día de prueba mismo no cuenta
como reserva, y la de un hermano tampoco: el aviso es por perro.

Y el **rechazo** abre una conversación en vez de dar un portazo. El motivo se
escribió para la ficha —"se puso brusco con los chicos"— y leerlo así, sin
nadie al lado, es duro y no deja hacer nada; la pantalla pone el WhatsApp de
la casa. El hecho lo dice la línea de alerta, con su triángulo, y el bloque
de abajo solo ofrece la salida: decirlo dos veces en dos tonos es decirlo dos
veces.

Las condiciones se muestran **antes de pagar**, no detrás de un enlace.
Enterarse después es la manera segura de que se sientan letra chica.

#### Y el que ya era cliente no lo hace

`aprobarSinDiaDePrueba`, en `lib/servicios/evaluacion.ts`. Hay clientes que
vienen hace años y entran a la app por primera vez: el alta les crea el perro
con el día de prueba pendiente, como a cualquiera, y pedirle una evaluación
—y $10.000— a un perro que la casa conoce de memoria es tratarlo como a un
desconocido.

Administración lo aprueba **sin que venga y sin cobrarle**. El perro queda
`aprobado` con `yaEraCliente: true`, y eso es lo único que cambia: la
castración, las vacunas y el peso se siguen revisando al reservar, igual que
para todos. Saltarse el día de prueba no es saltarse la admisión.

**Es decisión de la casa, no del dueño.** El alta sigue naciendo pendiente
para todos, y en Supabase el dueño no puede tocar `dia_de_prueba`
(`proteger_el_dia_de_prueba`). Administración pasa los disparadores, así que
esto **no necesitó migración**.

Si el cliente de antes **alcanzó a agendar** su día de prueba, se cancela y
sus cobros se perdonan enteros (`perdonarCobrosDelDiaDePrueba`): lo
pendiente se anula —reembolsado en cero— y lo pagado queda reembolsado con
su monto, en "Por devolver". **Sin política de aviso**, aunque el día sea
mañana: no canceló él, la casa decidió que no le hacía falta. Por lo mismo
también se perdona el cargo por haberlo movido tarde.

Antes de confirmar, el panel dice qué va a pasar: si hay un día que se
cancela y si queda plata por devolver. Enterarse de eso después, en Pagos,
es enterarse tarde.

Tres cosas que no se dejan:

- **Saltarse un rechazo.** La casa ya lo miró y dijo que no; si fue un
  error, se corrige a mano en la ficha.
- **Saltarse un día que ya pasó.** Si ya vino, lo que falta es el
  veredicto, no saltárselo. Y si está en la casa ahora, también.
- **Aprobar dos veces.**

Se puede **repetir sin hacer daño**, y por eso el orden: primero los cobros,
después el día, al final el perro. En Supabase son llamadas separadas; si
algo falla a mitad de camino, volver a tocar el botón termina lo que faltó
sin volver a tocar lo ya hecho.

**Dónde está el botón.** En la tarjeta de días de prueba del tablero hay una
sección nueva, **"inscritos sin día de prueba"**, que es donde aparece el
cliente de antes apenas crea su cuenta: así no hay que ir a buscarlo a
Clientes. Muestra cinco, los más recientes primero, y al aprobar uno sube el
siguiente. Sirve también para ver al cliente nuevo que se inscribió y no
agendó, que es alguien a quien escribirle. En los agendados va como enlace
discreto ("¿Ya era cliente?") y no como botón en cada fila, porque casi
todos los que agendan son clientes nuevos. Y en la ficha del cliente.

En la fila del tablero el botón va **debajo** del texto, no al lado: al lado
cortaba el nombre del dueño, que es justo como se reconoce a un cliente de
antes. Se vio así al abrirlo en un celular.

**El dueño se entera** por el mismo `<YaPuedeReservar />` de siempre, pero
sin felicitarlo por pasar una prueba que no hizo: "¡Todo listo para Pituca!
Como ya nos conocemos, no necesita día de prueba".

Y un arreglo que vino con esto: la ficha del admin guardaba el estado del
día de prueba que tenía **al abrirse**, así que aprobar con el botón y
después editar la ficha lo devolvía a pendiente. Ahora se recarga al
empezar a editar, y cambiarlo a mano le quita el `yaEraCliente`.

### El dueño corrige su ficha, y Administración se entera

`lib/servicios/perros.ts`. El dueño puede cambiar los datos de su perro sin
pedir permiso —son suyos y nadie los conoce mejor—, pero cada cambio deja una
`Notificacion` con el **antes y el después de cada campo**.

"Cambió la ficha" no le sirve a nadie: un peso que sube de 8 a 21 kg o una
castración que se desmarca cambian si el perro puede quedarse. Por eso la
comparación es en palabras (`"9 kg"` → `"12 kg"`, `"sí"` → `"no"`) y no entre
propiedades: lo que importa es lo que cambió a la vista.

**Menos el sexo y la castración.** Son los que deciden si un macho entra, y
desmarcarlos después de reservar le da la vuelta a la admisión. En la ficha
del dueño se ven pero no se tocan (`sexoYCastracionFijos`), y
`actualizarPerroComoDueno` los descarta aunque lleguen: la regla vive en la
capa de servicios, no en la pantalla. En Supabase la cuida además un trigger
(`proteger_ficha_de_la_casa`), porque ahí el dueño tiene la API a mano. Si
cambiaron de verdad, los corrige Administración.

Dos detalles que costaron un bug cada uno:

- Las fechas se comparan con `formatearFechaCorta`, que **lleva el año**. Con
  `formatearFecha` una vacuna renovada al año siguiente se veía idéntica y el
  cambio no generaba aviso.
- Guardar sin cambiar nada **no avisa**. Una bandeja con avisos vacíos se deja
  de leer, y entonces el que importa también pasa de largo.

### Avisar no es bloquear

`evaluarAdmision` distingue `problemas` (todo lo que hay que saber) de
`bloqueos` (lo que impide de verdad), y `admitido` mira solo los segundos. Hoy
el único aviso que no bloquea es la desparasitación **sin registro**; vencida sí
bloquea. Estaba escrito así en el comentario de la regla desde la etapa 1, pero
el código la contaba como impedimento y dejaba fuera a cualquier perro sin el
campo.

### El backoffice y sus definiciones

`/lib/servicios/panel.ts`, `calendario.ts`, `cobranza.ts` y `clientes.ts`.
Tres definiciones que se confunden fácil y están fijadas ahí:

- **Ocupación** se mide contra el PICO simultáneo del día, no contra los
  perros que pasaron. Un día con 22 perros que nunca coincidieron más de 17
  está al 68%, no al 88%.
- **Ingreso por cupo disponible** divide por los 25 cupos, no por los
  ocupados. Es el RevPAR del negocio: cuánto rinde el espacio que tienes.
- **Renovación de planes** es recompra: de los planes comprados en el periodo,
  cuántos son de un perro que ya había comprado antes.

El ingreso se cuenta cuando se **emite** el cobro, no cuando se paga. Y
`cuenta_mensual` no es una línea de ingreso: es una consolidación de cobros que
ya están contados, sumarla los duplicaría.

**Lo devuelto no es ingreso** (`cuentaComoIngreso`, 16-12). Un cobro
`reembolsado` no suma, tenga el monto que tenga: con monto es plata que la
casa devuelve o ya devolvió, y hasta esa fecha inflaba el ingreso del día,
el ingreso por cupo y el reparto por línea. El día de prueba cancelado tarde
y ya pagado sale bien solo: su cobro se reparte en uno pagado por el cargo y
otro reembolsado por el resto, así que cuenta lo que la casa se quedó. La
cobranza y la cuenta del día 1 no dependían de esto: miran solo lo
pendiente.

**La cuenta del día 1 es idempotente.** Emitir dos veces el mismo periodo sería
cobrarle dos veces al cliente, así que si el periodo ya existe no se vuelve a
emitir. Los cobros sueltos que entran en una cuenta quedan marcados con
`cuentaMensualId` y dejan de ser cobrables por separado.

### Un rango que termina antes de empezar

`aMs`, en `lib/rules/capacidad.ts`. Pasa por **tres causas, y dos son
normales** — no es solo un dato corrupto:

- **La llegada tarde**, que es la común y no tiene arreglo en el registro: un
  perro agendado de 9 a 15 que entra a las 16. La ocupación mira `inicioReal`
  y, mientras no haya retiro, `finProgramado`, que para entonces ya pasó. El
  perro llegó tarde y está adentro; lo que no puede pasar es que por eso
  desaparezca del calendario.
- **El retiro después de medianoche** guardado en el día de la llegada.
- Un **ingreso sin reserva con una hora de retiro ya ocurrida.** Ese sí tenía
  un bug propio y está arreglado en su origen: `opcionesDeRetiro` devolvía
  lista **vacía** pasado el cierre, y quien llamaba se inventaba una hora de
  retiro —el cierre, ya ocurrido—, así que la estadía nacía terminando antes
  de empezar. Ahora nunca devuelve vacío: pasado el cierre ofrece la hora
  siguiente, que es la estimación honesta para un perro que llegó fuera de
  horario. Un test afirmaba el bug ("pasado el cierre la lista queda vacía");
  lo reemplazó la invariante, barrida minuto a minuto.

Lo que hacía antes era desaparecer. El rango invertido no cae en ninguna
franja, así que el pico del día daba **0** y el calendario mostraba la casa
vacía con el perro adentro — mientras la lista de "quién está ese día" sí lo
mostraba, porque esa no mira las franjas. Se vio en producción justo así: el
número grande en 0 y el perro listado abajo.

Ahora se trata como "llegó y no sabemos cuándo se fue": ocupa hasta el final
de su día. Es lo único cierto que queda, y es el lado seguro para
equivocarse — contar de menos deja sobrevender un cupo, contar de más a lo
sumo bloquea una reserva que alguien puede revisar.

Sigue siendo una **red** y no el arreglo de las dos primeras causas, pero ya
no es una red a ciegas: se sabe qué la dispara. Si aparece por un camino que
no es la llegada tarde ni el cruce de medianoche, hay algo nuevo escribiendo
mal y conviene encontrarlo.

### Gráficos de barras apiladas: el error que ya se cometió dos veces

El alto de un segmento se mide contra **la barra**, no contra el techo de la
escala. La barra ya está escalada (`pico / techo`), así que usar el mismo
porcentaje adentro divide dos veces y el segmento de abajo sale achicado.

```
// mal:  height: (hotel / techo) * 100%
// bien: height: (hotel / total) * 100%
```

### Grillas: `grid` sin columnas explícitas desborda

Una `div.grid gap-2 lg:grid-cols-2` sin `grid-cols-1` deja la columna implícita
en `auto`, que se resuelve a **max-content**: basta una tarjeta con texto
`truncate` (que es `nowrap`) para que la columna mida 618 px dentro de un
contenedor de 358 y toda la página gane scroll horizontal. `min-w-0` en el hijo
no alcanza.

Siempre `grid-cols-1` junto al variante del breakpoint:

```
// mal:  <div className="grid gap-2 lg:grid-cols-2">
// bien: <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
```

El chequeo es de una línea en el navegador:
`document.documentElement.scrollWidth > clientWidth`.

### A qué hora llegan y a qué hora los buscan

`lib/rules/horarios.ts` y `lib/servicios/horarios.ts`. El calendario dice qué
tan lleno estuvo cada día; esto dice **a qué hora pasa el movimiento** dentro
del día, y cuánto se parece a lo agendado.

**Son dos paneles, no dos series en un mismo gráfico.** El tablero ya tiene
arriba un gráfico donde el ámbar es jardín y el marino es hotel; meter dos
colores para llegadas y retiros haría que alguien leyera "ámbar = jardín" sin
querer. Con un panel por pregunta cada uno tiene **una sola serie**, el título
dice cuál es, y no hay identidad de color que malinterpretar.

Los dos **comparten la escala vertical**: si cada uno se escalara solo, un
panel con 3 retiros se vería igual de alto que otro con 30 y la forma del día
—llegadas amontonadas en la mañana, retiros en la tarde— se perdería, que es
justo lo que se quiere ver.

La distribución devuelve **solo las horas entre la primera y la última con
movimiento**. Las 24 completas dejan quince barras vacías a los lados y el
movimiento real apretado en el medio.

El número va **solo en el pico**: uno en cada barra es ruido y no cabe en un
teléfono. Y el contenedor lleva `pt-4` para reservarle el espacio — sin eso la
barra más alta llega al techo y el número queda ENCIMA de ella. Se vio así al
abrirlo; el panel con el pico más bajo no lo notaba, que es exactamente por lo
que un gráfico hay que mirarlo y no solo escribirlo.

#### El detalle: cuánto se parece a lo agendado

Detrás de un toque, porque es la segunda pregunta y no la primera. Son
**porcentajes, no una serie en el tiempo**, así que van como números: un
gráfico de tres barras para tres cifras es decorar.

`clasificarPuntualidad` usa el margen de
`NEGOCIO.asistencia.minutosDePuntualidad`. Un perro que llega diez minutos
antes de lo agendado no llegó temprano: llegó. Sin margen el análisis diría que
casi nadie es puntual, que es una manera elegante de no decir nada.

Y hay una cifra que no es sobre los perros sino **sobre cuánto creerle a todo
lo demás**: cuántos registros se marcaron a destiempo. Si la mitad se marcó
horas después, las horas que se están analizando son las que el equipo alcanzó
a anotar, no las que pasaron. Se muestra solo cuando hay algo que advertir.

Solo entran jornadas y estadías **cerradas**. Una en curso no tiene hora de
retiro, y contarla como "retiro a las 00:00" sería inventar un dato.

### La planilla de turnos

`lib/rules/turnos.ts`, `lib/servicios/turnos.ts` y la pestaña **Turnos** de
`/admin/equipo`. Equipo tiene dos pestañas porque son dos trabajos distintos
con la misma gente: quién **puede** entrar (accesos) y quién **está** cuando
hay perros (turnos).

**Dos vistas de lo mismo, porque son dos preguntas distintas.** La primera
versión era solo la segunda, con el argumento de que una grilla obliga a
desplazarse de lado en el celular. El argumento sigue siendo cierto y no
alcanza: armar la semana es comparar días entre sí, y eso pide verlos lado
a lado.

- **Grilla** (`components/admin/grilla-turnos.tsx`): una columna por turno
  —"Turno 1", "Turno 2"— y una fila por media hora, con el bloque de cada
  persona pintado a lo largo de las filas que cubre. Para ARMAR la semana y
  ver dónde queda un hueco.
- **Por día**: cómo le fue a cada turno —el fichaje, los rastros, el
  atraso—, que es una lectura de a uno y no entra en una celda. Tocar un
  bloque de la grilla abre ese mismo detalle debajo.

**"Turno 1" y "Turno 2" son el ORDEN en que empiezan, no un campo.**
Guardarlo obligaría a elegir la etiqueta al asignar y a corregirla cuando
alguien entra antes. `ordenarTurnosDelDia` lo decide; a igual hora de
entrada manda el que se va antes, para que dos turnos que empiezan juntos
no bailen de columna entre una carga y otra.

Las columnas son **siempre al menos dos**, aunque la semana esté vacía: una
grilla sin columnas no se entiende, y las columnas vacías son justo las que
muestran el día que nadie cubre. Y las filas **se estiran** más allá de las
horas de atención si hay un turno fuera de ellas: una planilla que recorta
al que entra a las 6 lo deja sin existir en la pantalla donde se revisa la
planilla.

Dos cosas que solo se vieron abriéndola en el navegador:

- **Un ítem de grilla con `position: sticky` no se queda.** La columna de
  las horas estaba dentro de la grilla con `sticky left-0` y se desplazaba
  igual que todo lo demás —medido: se iba a `x = -78`—, porque el bloque
  contenedor de un ítem de grilla es su propia celda. Ahora vive FUERA del
  contenedor que se desplaza, y por eso las alturas de las filas son fijas
  y no automáticas: las dos columnas tienen que calzar fila por fila.
- **Un `<button>` centra su contenido vertical por omisión.** El nombre
  quedaba flotando en la mitad del bloque en vez de arriba, donde empieza
  el turno.

El color es una AYUDA y no el dato: el nombre va escrito en el bloque. Si
el color fuera lo único, la planilla no se podría leer en blanco y negro ni
con daltonismo, y acá se mira para decidir quién viene mañana. Se reparte
por **orden de aparición** y no por un hash del id: con un hash, dos
personas de la misma semana pueden caer en el mismo color, y entonces la
grilla dice que cubre la misma persona cuando son dos.

**Lo real llega por dos caminos y nunca se mezclan.** El fichaje
(`entradaReal` / `salidaReal`) es la hora que la persona declaró. Los
**rastros** —reportes e incidentes, que llevan su nombre y su hora— son un
PISO, no la presencia: si llegó a las 7 y el primer perro a las 8, su primer
rastro es a las 8. Por eso la pantalla escribe "Entró 07:22" para el fichaje
y *"activo desde 13:40"* en itálica para el rastro. Decirlos igual
convertiría una deducción en un hecho, y eso después se usa para conversar
sobre puntualidad. Sin ninguno de los dos, la respuesta es "no se sabe".

Los rastros son **las marcas de asistencia** —cada llegada y cada salida que
esa persona apretó— más los reportes e incidentes. Las marcas son el grueso:
marcar llegadas es lo que más se hace en un turno.

Se juntan por dos llaves distintas, y no es por gusto. Las marcas llevan el
id de la cuenta (`inicioMarcadoPor` / `finMarcadoPor`), así que calzan
exacto. Los reportes y los incidentes solo llevan `autorStaff`, que es el
NOMBRE con el que se firmó: frágil —dos personas que se llamen igual se
mezclan— y es lo que hay hasta que esos registros guarden el id.

**La firma la pone la base, no el navegador.** El equipo ya puede actualizar
esas filas, así que sin el disparador `firmar_la_marca` podría atribuirle una
marca a otra persona escribiendo otro id desde la consola, y la planilla diría
que alguien estuvo trabajando cuando no vino — peor que no tener el dato. El
valor que manda la app es una conveniencia. Administración sí puede escribir
cualquiera: corrige registros viejos.

Y la firma va con la hora de marca, por el mismo motivo: corregir un dato no
es marcar de nuevo, así que se queda con la de la primera vez. Si no, quien
ordena un registro viejo aparecería trabajando ese día.

**El turno planificado no lo puede tocar quien lo cubre.** RLS sabe acotar
filas, no columnas, así que la política que deja fichar dejaría también
reescribir el propio horario — y entonces el que llegó tarde quedaría
puntual. Lo cuida el disparador `proteger_turno_planificado`, misma idea que
`proteger_ficha_de_la_casa`.

**La cobertura se mide solo en las horas de atención**
(`NEGOCIO.turnos.horasQueSeCubren`, 07:00–21:00 del folleto), no en las 24.
De noche quedan los perros de hotel durmiendo y eso no es una pregunta de
planilla: la dueña vive en la casa. Marcar cada noche como descubierta haría
que el aviso rojo apareciera los siete días y entonces se deja de mirar,
justo antes de que aparezca el que importa.

Por lo mismo, con la planilla vacía **no se listan los huecos**: sería "nadie
cubre de 00:00 a 24:00" repetido siete veces. Ese caso lo dice una sola
línea, y en rojo solo si ese día hubo perros.

Dos detalles chicos que costaron un rato: el final del día es `"24:00"` y no
`"00:00"` —el minuto 1440 da la vuelta al reloj y un hueco de un día entero
se leía como que no dura nada—, y el botón de fichar aparece **solo si hay
turno asignado para hoy**: pedirle a alguien que fiche algo que nadie
planificó es pedirle que invente el dato.

El seed no inventa turnos. Sesenta días de planilla que nadie escribió es
llenar la pantalla de datos falsos.

**En el turno puede estar cualquiera menos un cliente.** Staff y
Administración por igual: la dueña vive en la casa y cubre horas como
cualquiera —de hecho es la que más cubre—. Dejarla fuera haría que sus horas
salieran en rojo como "sin nadie" todos los días, que es la manera segura de
que el rojo se deje de mirar. El rol dice qué PUEDE hacer en la app, no
quién está con los perros.

**En el prototipo el equipo son los cuatro del selector de ingreso**, más
Administración (`ADMIN_DEL_PROTOTIPO`), para que la demo diga lo mismo que
producción. Antes
`equipo.miembros()` devolvía una lista vacía y con eso la planilla no se
podía usar en modo demo: no había a quién asignarle un turno, así que la
pantalla existía y no se podía probar. Listar a los que YA entran por el
selector no promete nada que no exista —es `invitar` lo que no se puede
simular, porque haría creer que alguien tiene una cuenta con la que no
podría entrar, y eso sigue dando error—. El id sale del nombre
(`idDeStaff`) y el selector lo guarda como `usuarioId`, así que la llegada
que marque en `/staff` cae en SU turno; con el id sorteado, regenerar el
seed habría dejado el turno del lunes sin dueño.

#### Dónde se fichó

`lib/rules/ubicacion.ts` y `lib/utils/geolocalizacion.ts`. Al tocar
"Llegué" o "Me voy", el celular manda dónde estaba y queda en el turno
(`entradaUbicacion` / `salidaUbicacion`): el punto con su precisión, o el
motivo por el que no lo dio. La hora sola no dice si quien fichó estaba en
la casa; esto da una pista. **Una pista, no una prueba**: un GPS se puede
falsear, y se lee como lo que es.

Lo decidió la dueña el 26-10, con cuatro respuestas que explican el
diseño: en el **fichaje del turno** y no en la llegada de cada perro —que
casi siempre es en la casa y no diría nada—; en la **entrada y la
salida**; se guarda **el punto** y no solo un sí/no, para poder revisarlo;
y **sin ubicación se ficha igual**.

Eso último es la regla de siempre: un GPS que falla no puede dejar a
alguien sin su entrada, igual que un perro sin reserva se registra
igual. `ubicacionActual` **nunca falla**: sin permiso, sin señal o sin
respuesta devuelve el motivo, y la planilla dice "sin ubicación: el
celular no dio permiso". El motivo importa porque no dio permiso y no
encontró señal no se conversan igual. Y el aviso al fichar lo dice en el
momento, para que se arregle antes del próximo turno.

Tres detalles que no son obvios:

- **La hora es la del toque**, no la de cuando el GPS contesta. Buscar
  señal adentro de una casa puede tardar segundos, y esa espera no es un
  atraso de nadie.
- **El `timeout` del navegador no cuenta el aviso de permiso abierto.** Si
  nadie lo toca, el botón quedaba pegado para siempre; por eso hay un tope
  propio de 15 segundos que se rinde con "tardó demasiado".
- **La distancia se calcula al mostrar, no se guarda.** Si se corrige el
  punto de la casa, los fichajes viejos se vuelven a medir contra el bueno.

**Qué cuenta como "en la casa"** lo decide `dondeFicho`, y la precisión
manda antes que la distancia, en las dos direcciones. **Lejos** es solo
cuando ni el error alcanza a la casa: un punto a 280 m con ±140 m puede
estar en la puerta, y acusar a alguien de fichar en la calle por un GPS
movido es peor que no decir nada. **En la casa** pide además una
precisión razonable (`NEGOCIO.turnos.precisionMaximaM`): con ±2 km sacados
de la antena cualquier punto del barrio calza. Lo de en medio es
**poco precisa**. El radio (`radioDeLaCasaM`) es de 150 m porque adentro
de una casa el GPS se corre unas decenas de metros.

El punto de la casa es `NEGOCIO.ubicacion`, el mismo que usa el buscador
de direcciones. **Hasta el 26-10 era aproximado** —la esquina de Diagonal
Oriente con Manuel Montt, que alcanza para priorizar sugerencias— y para
esto tiene que ser la puerta: corrido 200 m, todos los fichajes salen
lejos. Ver el paso 12 de "Lo que falta hacer afuera".

En la planilla va al lado de la hora: "Entró 07:22 en la casa", o "a 3 km
de la casa (ver mapa)" en ámbar. El mapa aparece solo cuando hay algo que
mirar —lejos o dudosa—; al lado de cada "en la casa" sería un enlace que
nadie toca. Lo fichado antes de existir esto no dice nada, que es lo
cierto. El rastro tampoco: es deducido, no tiene celular detrás.

**A quien se le registra la ubicación hay que contárselo**, y la tarjeta
de fichar lo dice: "Al fichar guardamos dónde estás, para saber que
fichaste en la casa". Es un dato personal del equipo; esconderlo sería
la manera segura de que se sienta como vigilancia.

En la base son dos columnas `jsonb` en `turnos`
(`20261026120000_ubicacion_del_fichaje.sql`). No hizo falta tocar
`proteger_turno_planificado`, que cuida solo el horario planificado: la
ubicación la escribe quien ficha, igual que la hora. La prueba de
aislamiento lo verifica.

### Las tareas diarias

`lib/rules/tareas-diarias.ts`, `lib/servicios/tareas-diarias.ts`,
`/staff/tareas`, la tarjeta de Hoy (`components/staff/resumen-tareas.tsx`)
y `/admin/tareas`. Lo pidió la dueña el 16-12-2026, con esta forma:
Administración define **qué días de la semana**, **cada cuánto** y **a qué
hora conviene**; el cuidador ve su lista del día y la va marcando.

Una `TareaDiaria` tiene `diasDeLaSemana`, `horasRecomendadas`,
`cadaSemanas` y `desde`. Lo marcado es un `RegistroDeTareaDiaria`, uno por
tarea, día y hora.

- **La hora es recomendada.** Ordena la lista y, pasado un margen
  (`NEGOCIO.tareasDiarias.minutosDeMargen`), avisa en ámbar "ya pasó su
  hora". No bloquea ni castiga: con veinte perros el desayuno se da cuando
  se puede, y una lista que retara por diez minutos se dejaría de abrir.
- **Varias horas es varias veces al día.** "Cambiar las aguas" a las 9, a
  las 14 y a las 19 son tres filas y se marcan por separado. Sin hora, la
  tarea va al final: "en algún momento" no compite con "a las nueve".
- **La periodicidad se cuenta por semanas del calendario**, de lunes a
  domingo, desde la semana de `desde`. Contando días, una tarea de martes y
  viernes cada dos semanas creada un miércoles tocaría el viernes de una
  semana y el martes de la siguiente. `tocaEseDia` es la regla y
  `proximaVez` la dice en palabras; el editor la muestra antes de guardar,
  porque "cada 2 semanas" sin saber cuál de las dos no dice nada.
- **Desmarcar no borra**: deja el registro en `pendiente`. Con un borrado,
  lo que marcó José y desmarca Flo dependería de quién puede borrar qué;
  con un cambio de estado vale el último que tocó, y queda dicho quién fue.
- **La lista la arma Administración, nunca el turno.** Si el turno pudiera
  editarla, una tarea sin hacer se arreglaría borrándola. Y las tareas se
  **archivan**, no se borran: lo ya marcado sigue teniendo de qué.
- **El orden de la lista no cambia al marcar.** Una fila que salta de lugar
  justo cuando se toca hace marcar la de al lado; lo hecho se apaga en su
  sitio.
- **La tarjeta de Hoy se esconde sola** cuando no hay tareas, y también si
  la consulta falla: Hoy es la pantalla con la que se reciben los perros y
  una tarjeta que no cargó no puede taparla. El error se explica al entrar
  a la pestaña.
- **Producción parte sin tareas.** `/admin/tareas` ofrece cargar las
  sugeridas (`NEGOCIO.tareasDiarias.sugeridas`): compara por nombre, así
  que se puede tocar dos veces y no pisa una que la casa ya ajustó. Las
  horas de los reportes son las ventanas del folleto; **las demás las puso
  una sesión** y hay que ajustarlas a como trabaja la casa.
- **La demo parte con las sugeridas ya cargadas** (16-12-2026, lo pidió la
  dueña). Es el escenario de casos (`seed-casos.ts`); la historia de 60
  días sigue sin tareas, porque es la que usan los tests del resto de la
  app. Van **sin nada marcado**: qué está hecho depende de la hora en que
  se abra la demo. Un navegador que ya tenía datos no las ve hasta
  reiniciar en `/admin/datos`. Entró a `main` minutos después, con la
  publicación de las fotos de la portada (`2b1fa02`).
- **La firma la pone la base** (`firmar_el_registro_de_tarea_diaria`),
  igual que `firmar_la_marca`. Quien administra y cubre un turno firma como
  "Administración", porque no tiene nombre de equipo.

Lo que **no** es: la rama `claude/tareas-del-dia` (28-10), que sigue sin
fusionar. Aquella salió de leer el grupo de WhatsApp y trae rondas fijas
por comida, encargos que se arrastran, remedios y el reporte para el grupo.
La dueña pidió el 16-12 hacer **solo esto** y dejar lo otro guardado. Las
tablas llevan otro nombre (`tareas_diarias`, `registros_de_tareas_diarias`)
a propósito: si algún día se trae aquella rama, sus `tareas` y
`registros_de_tareas` no chocan con estas.

### Las comidas del día

`lib/rules/comidas.ts`, `lib/servicios/comidas.ts`, `/staff/comidas` y la
tarjeta de Hoy (`components/staff/resumen-comidas.tsx`). Lo pidió la dueña
el 16-12-2026: "una sección en cuidador, donde salgan las comidas que debe
dar". Es la ficha dada vuelta: la ficha dice qué come UN perro, y a la hora
de almuerzo la pregunta es quiénes comen ahora y cuánto.

- **Una lista por comida** —desayuno, almuerzo y cena, siempre las tres— con
  el plato de ESA comida: "½ taza", no "½ taza en desayuno y 1 taza en
  cena" (`describirPlato`). Leer la línea entera con el plato en la mano es
  la cuenta que esto ahorra.
- **Come el que está en la casa a esa hora.** La ficha cuenta cómo come el
  perro en su vida, no en su visita: el de jardín que viene de 9 a 18
  almuerza acá aunque también desayune y cene. Las horas son
  `NEGOCIO.comidas.horas` (08:00, 13:00 y 19:30, las mismas de las tareas
  sugeridas): **las puso una sesión** y hay que ajustarlas a la casa.
- **Quién está** sale de `visitasDelDia`: el que no llega cuenta con sus
  horas agendadas ("Llega a las 10:00"); el que está, desde que llegó y
  hasta su retiro agendado **o hasta ahora, lo que sea más tarde** —el que
  debía irse a las 18:00 y sigue acá a las 19:40 también cena—; el que ya
  se fue queda apagado en lo que alcanzó a comer.
- **Las alergias van en la misma fila**, en ámbar: es donde se mira con la
  comida en la mano.
- **"No come acá" es una respuesta, no un vacío**: va en su propia lista,
  para que nadie le sirva por las dudas.
- **La ficha que no alcanza se dice.** Sin comida anotada, o con comida
  pero sin decir en qué comidas, el perro no cabe en ninguna lista:
  esconderlo sería dejarlo sin comer. Va en "Pregúntale a su dueño", con lo
  que la ficha sí diga, y la tarjeta de Hoy lo avisa.
- **"La que viene"** se decide en el render y con un margen
  (`minutosDeMargen`): a las 13:20 sigue siendo el almuerzo.
- **Qué come no se edita acá**: lo anota el dueño en la ficha y lo corrige
  Administración. Lo que sí se marca es cómo le fue (ver abajo).
- **Va como tarjeta en Hoy y no como pestaña**: la barra de abajo tiene
  cinco, y con seis "Incidentes" no cabe en un teléfono de 360 de ancho.
  Mientras se mira, la pestaña marcada sigue siendo Hoy.
- En la demo, Luna y Simón (hotel) desayunan y cenan, Maia almuerza con su
  alergia al pollo, y Chispa —en su día de prueba— no tiene comida anotada.

#### Marcar si comió

Lo pidió la dueña el 16-12, horas después de la pantalla: "poder marcar si
comió o no; si no come, elegir si dejar pendiente como tarea o anotar si
comió solo fracción". `RegistroDeComida`, `marcarComida` y
`components/staff/marcar-comida.tsx`.

- **Comió es un toque**, con un botón grande: es lo que pasa casi siempre
  y se marca con el plato en la otra mano. Lo demás va detrás de **"No
  comió"**, que abre las tres salidas:
  - **Dejar pendiente**: queda como tarea, para volver a ofrecérsela.
  - **Comió solo una parte**: ¼, ½ o ¾ (`FRACCIONES_DE_COMIDA`). Son tres
    y no un número libre: con el plato en la mano nadie distingue un 40%
    de un 50%.
  - **No comió nada**: la respuesta final, cuando ya no se le va a ofrecer.
- **La pendiente es una tarea de verdad**: sale arriba en la pestaña Tareas
  (`components/staff/comidas-pendientes.tsx`) y la tarjeta de Hoy la
  cuenta en ámbar. Si viviera solo en la pantalla de comidas habría que
  acordarse de volver, y eso es justo lo que se olvida. Se cierra desde
  cualquiera de los dos lados, con los mismos botones.
- **Un registro por perro, día y comida.** Marcar de nuevo **corrige** el
  que había —el que quedó pendiente al almuerzo y comió a las tres pasa a
  "comió", firmado por quien lo cerró— y la fracción se borra cuando el
  resultado deja de ser "una parte". En la base lo cuida un `unique`.
- **No hay "desmarcar"**: lo marcado se cambia por otra respuesta
  ("Cambiar"). El equipo no borra registros, igual que en las tareas.
- **Al que todavía no llega no se le marca nada**: no se le puede dar de
  comer. Los botones aparecen cuando está en la casa (o ya se fue).
- **El orden de la lista no cambia al marcar**, por lo mismo que en las
  tareas.
- **No hace arrastre**: una comida pendiente de ayer no aparece hoy. Un
  almuerzo que no se comió ayer no se ofrece hoy.
- **La firma la pone la base** (`firmar_el_registro_de_comida`).
- **Si la tabla no existe, la lista sale igual** (`sePuedeMarcar`): qué
  darle de comer a un perro no puede depender de una tabla que sirve para
  anotar si se lo comió. Sin la migración solo se esconden los botones.
- **Lo ve el equipo y nadie más.** El dueño no ve si su perro comió, ni
  Administración tiene todavía una pantalla que lo resuma: es lo que
  falta si la dueña quiere mirarlo después o contárselo al dueño.

La migración es `20261216130000_registros_de_comidas`, y no está acoplada:
se corre ANTES de publicar. Corrió el 16-12-2026.

### El calendario y su semáforo

En la tira de días el color va al revés de un semáforo de alerta: **verde desde
80% de ocupación, amarillo desde 50%, rojo bajo 50%**. Es la lectura de
negocio: en el backoffice el día vacío es el problema, no el día lleno. Por eso
la tira lleva leyenda; el color solo nunca explica esa inversión.

Las tarjetas de los días tienen todas las filas de alto fijo. "28 sep" en una
línea se corta en los teléfonos angostos y desalinea la tira completa, así que
la fecha va en dos líneas ("lun" sobre "28") y el mes vive en el encabezado.

### La nube: las reglas viven pegadas a los datos

`supabase/migrations/`. Archivos que se pegan en el editor SQL de Supabase,
en orden, y que se pueden correr de nuevo sin hacer daño. Los dos primeros
son la base: `_esquema` crea las tablas y `_permisos` define quién ve qué;
los demás agregan lo que fue apareciendo. **Cuáles ya corrieron en
producción** no se puede saber leyendo el repo: está anotado en "Dónde vive
cada cosa".

La carpeta se llama `migrations` y los archivos llevan **marca de tiempo**
(`20261014120000_esquema.sql`) aunque el resto del repo esté en español: es
la ruta y el formato que la integración de Supabase con GitHub espera, y se
aplican **en orden alfabético**, que con marca de tiempo es el orden
cronológico. Una migración que depende de otra anterior siempre lleva marca
posterior. Pelear con la convención de una herramienta para ganar
consistencia de nombres sale caro el día que se quiera encender la
integración.

Esto es lo que reemplaza al selector de rol. En el prototipo el rol vive en
el navegador: cualquiera abre las herramientas de desarrollo, lo cambia a
`admin` y ve la cobranza completa. Con **RLS** las reglas quedan pegadas a
los datos, así que no hay pantalla que saltarse: si un dueño pide los pagos
de otro, la base devuelve cero filas. Una pantalla que esconde un dato lo
está escondiendo; la base que no lo entrega lo está protegiendo.

Tres alcances:

| | Ve |
|---|---|
| Dueño | Lo suyo. Sus perros, sus reservas, sus cobros. |
| Equipo | La agenda, las fichas, los reportes y los cobros **de su turno**. |
| Admin | Todo. |

**El dueño no solo mira: agenda y compra.** Puede crear sus reservas, sus
estadías, sus servicios y sus órdenes —siempre con su propio `cliente_id`,
que es lo que verifica el `with check`—. Agendar además le crea el cobro, y
ahí hay dos condiciones que no son decorativas: nace **pendiente** y **sin
fecha de pago**. Nadie se da por pagado solo; eso sigue siendo de
Administración, que es quien mira la transferencia.

Lo que toca plata o el saldo del pack **no lo escribe directo**: comprar un
plan, usar un día del plan, agendar el día de prueba, cancelar y mover pasan
por funciones de la base (ver "Cancelar sin poder tocar el cobro" y "El saldo
del plan y el día de prueba"). Directo agenda solo un día suelto o una reserva
de hotel por confirmar.

La frontera del equipo se corrigió una vez. "El equipo no ve la plata" era
una buena idea en abstracto y choca con la operación real: el check-out del
jardín vuelve a cotizar con la hora real —de ahí sale el recargo fuera de
horario— y tiene que crear, corregir o borrar ese cobro. En vez de abrirle
los pagos enteros, se le abren los **tres conceptos que nacen de su turno**
(`dia_suelto`, `dia_de_prueba`, `saldo_hotel`). La deuda del cliente, los
planes, los abonos y la cuenta del mes siguen siendo de Administración: el
equipo ve lo que acaba de pasar en la casa, no lo que el dueño debe.

#### Qué puede el cuidador, exactamente

Verificado una por una en la prueba de aislamiento, no supuesto:

| Puede | No puede |
|---|---|
| Ver la agenda de hoy y la de los días que vienen | Marcar un cobro como pagado |
| Marcar llegada y salida | Tocar un cobro ya conciliado |
| Mandar reportes y anotar incidentes | Ver la cuenta del mes de un cliente |
| Abrir la ficha de cualquier perro | Sumar las ganancias |
| Cobrar el día que acaba de cerrar | Emitir una cuenta mensual |
| | Cambiar el precio de la vitrina |

La línea que separa las dos columnas: **generar el cobro es consecuencia de
cerrar la jornada; darlo por pagado es conciliar una transferencia.** Lo
primero sale del turno, lo segundo lo mira Administración. Por eso un cobro
ya pagado queda **fuera de su alcance**: no lo puede modificar ni borrar, y
el intento de marcarlo pagado no falla en silencio sino con error.

Y por eso "sumar las ganancias" da cero: los conceptos que no nacen del
turno —planes, abonos, servicios, tienda, cuenta mensual— no los ve, así que
no hay nada que sumar.

#### Lo que RLS no podía cuidar: el monto y el cupo

Una política verifica **quién** escribe y **en qué estado** nace la fila. No
puede verificar **cuánto** ni **contar franjas de 30 minutos**. Durante
semanas el monto lo calculó el navegador —alguien con la consola abierta se
creaba un cobro de $0— y la capacidad se revisó en la app: entre cotizar y
escribir no había nada que impidiera que entrara otro, y
`lib/servicios/capacidad-multiusuario.test.ts` lo midió: 30 reservas
simultáneas entraban las 30.

Las dos cosas se cerraron el 6-11-2026 con
`20261106120000_lo_que_el_dueno_no_se_salta.sql`; ver "Lo que el dueño no
se salta". El test de concurrencia sigue, porque describe al **prototipo**:
el repositorio local no tiene candado, y la nube sí.

#### Lo que el dueño no se salta, aunque abra la consola

`20261106120000_lo_que_el_dueno_no_se_salta.sql`, con sus gemelas en
`lib/repo/agenda-local.ts` y sus casos en `aislamiento.sh`. Salió de un
**hackeo ético**: ponerse en el lugar de un cliente —o de un script con su
sesión y la llave pública— y probar qué escribe en la base saltándose la
app. Lo que entraba, antes de ese archivo:

| Por dónde | Qué conseguía |
|---|---|
| `descontar_stock` | La llamaba cualquiera con cualquier producto: la tienda entera en cero en un segundo. |
| `insert into pagos` | Cualquier concepto y monto. Con un `recargo_jardin` de $0 la cola de Administración daba el recargo por **decidido** y nunca lo cobraba; con un `saldo_hotel` de $0, lo mismo con el saldo. |
| `insert into estadias_jardin` / `reservas_hotel` | Sin admisión, sin cupo, con la cotización que quisiera. Y 30 a la vez. |
| `insert into servicios` | Nacía `agendado` y se saltaba la cola que le pone precio: un servicio que nunca se cobra. |
| `insert into ordenes` | Nacía `pagada` con total 0. |

Lo que distingue a un script de una persona es la velocidad y el volumen,
así que no bastaba con cerrar cada puerta: había que **acotar el daño** de
lo que sí se puede hacer.

La respuesta es la de siempre en este repo. **Lo que toca plata o cupo pasa
por funciones** que saben hacer una sola cosa entera y en una transacción:

- `agendar_dia_suelto` → el precio por tramo y el segundo perro los calcula
  la base y los compara con la cotización que vio el dueño: si no calzan,
  rechaza. Día y cobro, juntos.
- `reservar_hotel` → la cascada completa (duración y segundo perro), las
  horas extra, los paseos con su promo y el abono, igual. Reserva y abono,
  juntos.
- `comprar_en_tienda` → el precio lo pone la vitrina, lo que no alcanza se
  ajusta y se avisa, y la orden nace **pendiente** como todo lo demás. Esto
  además **arregla la tienda en la nube**: antes nacía "pagada" por un Webpay
  que no existe, la base rechazaba el cobro, y la compra fallaba con el stock
  ya descontado.

**Y disparadores que no dejan hacer lo mismo por fuera**:

- `lo_que_cuida_la_casa`, en cada día y cada reserva que agenda un dueño
  —directo o a través de cualquier función, también `agendar_dia_con_plan`
  y `agendar_dia_de_prueba`, que así quedaron cubiertas sin reescribirlas—:
  el perro es suyo, la hora no pasó, la **admisión** (los bloqueos de
  `evaluarAdmision`, leídos de la ficha), un perro por día y sin reservas
  que se pisen, hasta **180 días** adelante, un perro nuevo por bloque, y el
  **cupo** contado por la base **bajo un candado de transacción**
  (`pg_advisory_xact_lock`): dos dueños confirmando en el mismo instante
  entran uno después del otro.
- El dueño ya **no inserta** en `pagos`, `ordenes` ni `suscripciones`, ni
  días ni reservas directo. La política "agendo y queda pendiente" se borró:
  los cobros nacen adentro de las funciones.
- Un servicio nace `por_confirmar` y el dueño no lo toca después.
- `descontar_stock` es del equipo; la compra descuenta adentro de su función.
- Hasta **3 compras sin pagar** por cliente: cada orden descuenta stock al
  nacer, y sin tope una cuenta vaciaba la vitrina con órdenes que nadie paga.

**El equipo queda como estaba.** El cuidador que registra un perro en la
puerta con la casa llena lo hace a propósito ("Registrar de todas formas"),
y la prueba lo verifica: con 25 adentro, el 26 del dueño no entra y el del
cuidador sí.

Tres decisiones que conviene saber:

- **`es_dueno()` mira la identidad, no `current_user`.** Adentro de una
  función `security definer` el usuario es la dueña de la función, pero
  `auth.uid()` sigue siendo el del que llamó: así el disparador cubre
  también lo que entra por las funciones. Y es nulo-seguro: en el editor
  SQL y en las migraciones `auth.uid()` es nulo y nada de esto dispara.
- **El andamio de la prueba limpia la identidad en lo que arma la casa.**
  `prueba.uid` queda puesto en la transacción, y con él puesto los
  disparadores habrían bloqueado las preparaciones. En el editor SQL real
  `auth.uid()` es nulo, y `como_la_casa` ahora lo imita.
- **Dos parámetros nuevos en `NEGOCIO` que no son reglas comerciales**:
  `agenda.diasMaximosDeAnticipacion` (180) y
  `tienda.ordenesSinPagarMaximas` (3). Son topes contra un script, viven
  también en SQL y entran en `reglas-en-la-base.test.ts`. Si la dueña
  quiere otros números, se cambian en los dos lados.

Lo que sigue abierto, a propósito: la **cotización de los servicios** no se
compara (el precio lo confirma la casa, así que no vale nada todavía), y un
dueño puede seguir corrigiendo su ficha —peso, vacunas— porque son sus
datos; la admisión se revisa contra lo que diga la ficha al agendar, y
Administración recibe el aviso de cada cambio.

#### Descontar stock sin poder tocar el precio

La tentación era darle `update` sobre `productos` al dueño para que la
compra descontara stock. Sería un error: con `update` podría cambiarle el
**precio** a un producto, y ese precio lo leen todos los demás. Un permiso
que se pide para restar uno al stock no puede venir con la capacidad de
reescribir la vitrina.

Por eso `descontar_stock()`, una función `security definer` que se salta RLS
sobre `productos` y lo único que sabe hacer es **restar**, nunca bajo cero.
Es la misma regla que `ajustarStock` ya tenía en el repositorio local,
puesta donde no se puede evitar.

#### Cancelar sin poder tocar el cobro

Cancelar un día toca dos cosas: el día y su cobro. El dueño podía escribir el
día y **no el cobro** —en `pagos` solo crea—, así que en producción la
cancelación quedaba **a medias**: el día cancelado (y fuera del calendario de
admin y staff), el cobro todavía pendiente y, en el día de prueba, el perro
marcado "agendado" para un día que ya no existía, sin poder tomar otro. En el
prototipo no se veía porque el repositorio local no tiene RLS.

Darle `update` sobre `pagos` habría sido el mismo error que darle `update`
sobre `productos`: se dejaría cualquier cobro en $0 desde la consola. Así que
se hizo como `descontar_stock()`: tres funciones `security definer`
(`20261022150000_cambios_de_agenda.sql`) que hacen el cambio **entero y en
una transacción** —el día, el cobro, el pack, el perro—:
`cancelar_dia_de_prueba`, `reprogramar_dia_de_prueba` y
`cancelar_dia_de_jardin`. La app llega a ellas por `repo.agenda`, que en el
prototipo es `lib/repo/agenda-local.ts`, la misma secuencia escrita sobre las
colecciones. **Si cambias una, cambia la otra.** `cancelar_dia_de_prueba`
vive hoy en `20261022170000_devolver_el_dia_de_prueba.sql`, que la redefine
para devolver lo ya pagado: la versión de `cambios_de_agenda` es la vieja.

Cuatro cosas que no son obvias:

- **El aviso se mide con el reloj de la base**, no con el del navegador. Si
  contara la hora del teléfono, atrasarlo sería cancelar gratis. `ahora` en
  `repo.agenda` solo existe para el prototipo y los tests.
- **Las reglas están escritas dos veces**: el corte de 24 h y los $5.000
  viven en `lib/config` y también en el SQL. Cada constante SQL lleva arriba
  el nombre de su gemela (`-- NEGOCIO.jardin.horasParaCancelarSinCosto`) y
  `lib/repo/supabase/reglas-en-la-base.test.ts` las compara. Cambiar una sin
  la otra hace caer `npm test`.
- **Lo agendado no se reescribe por fuera.** RLS acota filas, no columnas, y
  la política "el equipo opera" dejaba al dueño actualizar cualquier columna
  de sus estadías y reservas: podía correr la hora de llegada para que una
  cancelación tardía pareciera a tiempo, o darse por confirmada una reserva
  de hotel. El disparador `proteger_lo_agendado` rechaza todo `update`
  directo del dueño; las funciones pasan porque corren como su dueña y no
  como `authenticated`, y el equipo pasa porque marcar llegadas es su
  trabajo. La app ya no le pide al dueño ningún `update` sobre esas tablas.
- **El `coalesce` de la verificación de dueño no es decorativo.** Para el
  cuidador `mi_cliente_id()` es nulo, `not (nulo)` también, y un `if` nulo no
  entra: la primera versión dejaba al cuidador cancelar el día de cualquiera.
  Lo pilló la prueba de aislamiento.

Y otro agujero de la misma familia, en los avisos: el dueño puede
**insertar** en `notificaciones` pero no leerlas, y `crear` del repositorio
pedía la fila de vuelta (`.select()`, que es `insert … returning`). Postgres
exige la política de **lectura** para devolverla, así que el insert permitido
fallaba: el dueño corregía la ficha de su perro, se guardaba, y le salía un
error. `NotificacionesSupabase.crear` inserta sin pedirla, con el id puesto
por el navegador — elegir la llave de una fila que uno mismo no puede ver no
sirve de nada.

Por lo mismo, el aviso de una cancelación sale con `dejarAviso`
(`lib/servicios/avisos.ts`), que no tranca: la cancelación ya quedó hecha en
la base, y si un aviso que no sale hiciera decir "no pudimos cancelar", el
dueño lo intentaría de nuevo sobre algo que sí se canceló.

#### El saldo del plan y el día de prueba

`20261022160000_planes_y_dia_de_prueba.sql`. Dos agujeros más de la misma
familia, y uno de ellos ya estaba pasando:

- **Comprar un plan desde el portal no funcionaba en la nube.** El cobro
  nacía "pagado" por Webpay —que no existe—, la base lo rechazaba porque el
  dueño solo crea cobros pendientes, y para entonces el plan **ya estaba
  creado y se podía usar sin cobro**. Ahora nace pendiente, como el abono
  del hotel: el dueño transfiere y Administración lo marca pagado.
- **El dueño podía escribir `planes` y el día de prueba de su perro.** Con
  eso se bajaba `dias_usados` a cero, se armaba un plan de 99 días por $0 o
  se marcaba el día de prueba como aprobado sin venir.

Bloquear el `update` no alcanzaba: el dueño también podía **insertar** un
plan, un perro que naciera aprobado, un día "con plan" que nunca se
descontó —para cancelarlo a tiempo y que el pack le devolviera un día— o un
día de prueba sin cobro para después "moverlo" y quedar agendado gratis.
Así que:

- **Comprar, usar un día del plan y agendar el día de prueba** son
  funciones (`comprar_plan_de_jardin`, `agendar_dia_con_plan`,
  `agendar_dia_de_prueba`), y llegan por `repo.agenda` igual que las
  cancelaciones. Días, precio y vencimiento del plan los calcula la base:
  si los mandara la app, un plan de 99 días por $0 sería una línea de
  consola. El día de prueba tiene que durar la media jornada exacta y su
  cotización tiene que calzar con el precio.
- **`proteger_los_planes`** no deja al dueño ni crear ni tocar un plan.
- **`proteger_el_dia_de_prueba`** no deja al dueño cambiar `dia_de_prueba`
  ni inscribir un perro que no nazca pendiente. Va aparte de
  `proteger_ficha_de_la_casa` a propósito: redefinir aquella función en una
  migración posterior haría que volver a correr su archivo suelto se llevara
  esta regla sin avisar. Aprobar o rechazar (`resolverDiaDePrueba`) lo hace
  Administración, que pasa. `actualizarPerroComoDueno` además descarta el
  campo, igual que el sexo y la castración.
- **`lo_que_agenda_el_dueno`** acotaba lo que el dueño insertaba directo.
  Desde `lo_que_el_dueno_no_se_salta` ya no inserta nada directo: también
  el día suelto y la reserva de hotel tienen su función.

Que haya cupo y que el perro cumpla la admisión sigue en la app, como con
todo lo que se agenda: es una pregunta de capacidad, no de plata. Lo que se
evita es que alguien se regale días o se salte la evaluación.

Las constantes nuevas (precio y duración del día de prueba, tramos y pase
libre, mínimo de días, solo días hábiles) llevan su anotación y entran en
`reglas-en-la-base.test.ts`, que además verifica que los tramos sigan siendo
**dos y contiguos**, que es lo único que la función sabe calcular.

Un detalle de los tests: agendar un día que ya pasó ahora se rechaza, en la
base y en el prototipo. Varios tests agendaban días de junio con la hora
real; ahora pasan un `ahora` de antes, como ya hacían los del día de prueba.

Dos decisiones que se explican solas una vez escritas:

- **`configuracion` se lee sin sesión.** La pantalla de crear cuenta
  necesita las razas y los campos obligatorios para dibujarse, y todavía no
  hay nadie identificado. No hay nada reservado ahí —son las mismas listas
  que el folleto— y cerrarla dejaría el formulario sin desplegables.
- **El rol lo asciende Administración, nunca el interesado.** Si un dueño
  pudiera editar su fila de `perfiles`, se haría admin en una línea de
  consola. Una cuenta nueva nace `cliente` por disparador.

#### Cómo entra alguien del equipo

El alta del portal **exige un perro**, porque es el alta de un dueño. La
cuidadora no tiene perro que inscribir, así que por ahí no entra. Y el rol no
se puede pedir al registrarse, porque entonces cualquiera se haría admin en el
primer formulario.

Por eso la invitación va **al revés**: Administración deja anotado el correo en
`invitaciones` ANTES, y cuando esa persona se registra, el disparador le pone
el rol que le corresponde. Quien llega por su cuenta, sin invitación anotada,
nace `cliente`.

Tres detalles que son la diferencia entre que funcione y que sea un agujero:

- **El correo se compara en minúscula.** "Maria@" y "maria@" son la misma
  persona para todo el mundo menos para una comparación de texto.
- **La invitación se gasta al usarse.** Una que sirve para siempre es una que
  alguien reutiliza.
- **El rol lo decide la base, no la llave.** Lo pone el disparador leyendo
  la invitación. La `service_role` key que usa el correo (ver abajo) solo
  crea la cuenta y manda el enlace: no elige el rol.

El **primer admin** sí se asciende a mano, una vez, desde el editor SQL: no hay
ningún admin todavía que pueda invitarlo. De ahí en adelante invita él.

**Invitar manda un correo de verdad**, y para eso usa la `service_role` key,
que es justo lo que la primera versión evitaba. Se cambió porque una
invitación que hay que reenviar a mano por WhatsApp no es una invitación. La
llave vive solo en el servidor, detrás de `/api/equipo/invitaciones`, y esa
ruta revisa **primero** que quien pide sea Administración: con la llave,
cualquiera que llegara a la URL podría crear cuentas. La decisión está en
`lib/integraciones/equipo/servidor.ts`, separada de Supabase para probarla
sin red.

Tres cosas que no son obvias:

- **Invitar crea la cuenta en ese momento.** `inviteUserByEmail` inserta en
  `auth.users`, el disparador corre ahí mismo, lee la invitación y le pone el
  rol. Por eso el correo se anota ANTES de mandar, y por eso después la
  invitación aparece usada aunque la persona no haya abierto nada: lo que dice
  si ya entró es si **confirmó**, y eso lo responde el GET de la ruta.
- **El cliente PKCE no lee el enlace de invitación.** Llega con la sesión en
  el fragmento (`#access_token=…`) y `createBrowserClient` lo descarta. La
  página de llegada, `/crear-cuenta/equipo/bienvenida`, lo lee a mano
  (`leerEnlaceDeCorreo`), lo borra de la barra y abre la sesión con
  `setSession`. Ahí solo se pide la contraseña: el nombre lo escribió
  Administración al invitar y viaja en los metadatos.
- **Sin la llave o sin SMTP la invitación no se pierde.** Queda anotada, la
  pantalla dice por qué no salió el correo y ofrece el enlace a
  `/crear-cuenta/equipo` por WhatsApp, que sigue funcionando como antes.

**En producción no hay llave, a propósito** (ver "Dónde vive cada cosa"), así
que WhatsApp es el camino normal y la pantalla lo trata así: sin aviso
amarillo, sin intentar un correo que no va a salir, y con "Por WhatsApp" como
botón principal. Al anotar, el aviso trae el botón para mandarlo — un
`window.open` después de un `await` lo bloquea el celular, y el toque nuevo
no. El nombre no se pide al invitar: lo escribe la persona al crear su
cuenta, y con ese firma los reportes.

Para que el correo llegue hacen falta dos cosas en el panel de Supabase: un
**SMTP propio** —ya está, es Resend, ver "Dónde vive cada cosa"— y el dominio
de la app en las **Redirect URLs**.

El otro correo que manda el sistema es la **confirmación** al registrarse, y
sale por el mismo Resend. El remitente que Supabase trae por defecto no sirve
para operar: solo escribe a los miembros del equipo del proyecto y con un tope
de pocos envíos por hora.

Ese tope costó una tarde entera de diagnóstico, así que vale escribir cómo se
ve desde adentro: Supabase responde `Error sending confirmation email` y
**deshace el registro** — la cuenta NO queda creada. Se comprobó mirando
`auth.users` después de varios intentos fallidos: no quedó ninguna cuenta
huérfana. Por eso el mensaje invita a reintentar, que es lo único que
funciona.

La primera versión del mensaje decía lo contrario —que la cuenta ya existía y
que no la volviera a crear— porque se dio por supuesto que el registro
sobrevivía al fallo del correo. Habría dejado a la persona esperando un correo
de una cuenta que no existe. Lo que lo corrigió fue mirar la tabla, no
razonarlo.

Y una trampa del cambio a Resend: **conectar un SMTP propio NO sube el tope
de envíos**. Sigue en el número bajo del remitente incluido hasta que se suba
a mano en Authentication → Rate Limits. Sin eso parece que Resend quedó mal
configurado cuando lo que pasa es que Supabase no lo deja mandar.

#### Grants y políticas son dos cosas

Se confunden fácil y hacen falta las dos: el **grant** dice si un rol puede
tocar la tabla, la **política** dice qué filas se lleva. Una tabla con
políticas perfectas y sin grant devuelve "permission denied"; una con grant y
sin políticas la entrega entera.

El proyecto está creado con **"Automatically expose new tables" apagado** y
**"Enable automatic RLS" encendido**. Por eso `0002_permisos.sql` nombra cada
tabla a propósito en su bucle de grants: una tabla nueva nace sin alcance y
hay que darle permiso explícito. Es más trabajo y es el lado correcto para
equivocarse — lo que se olvide queda invisible en vez de quedar expuesto.

El visitante sin cuenta alcanza exactamente dos tablas, y solo para leer:
`productos` (la vitrina) y `configuracion` (las listas que el formulario de
alta necesita para dibujarse).

`unique (cliente_id, periodo)` en `cuentas_mensuales` baja a la base la
idempotencia de la cuenta del día 1. Antes la cuidaba el servicio; ahora la
cuida el lugar donde no se puede olvidar.

#### Saber qué build está publicada, desde afuera

Igual que con las migraciones: una sesión no ve Vercel, pero **sí puede
preguntarle al sitio qué código está sirviendo**. Sirve para no dar por
publicado algo que no lo está.

La técnica: elegir una cadena que **solo exista desde cierto commit** y que
sobreviva a la minificación —un literal de texto, un id, una clave de
objeto—, abrir una página PÚBLICA que cargue ese código, y buscarla en el
JS que el navegador descarga de verdad:

```js
page.on("response", async (r) => {
  if ((r.headers()["content-type"] ?? "").includes("javascript"))
    cuerpos.push(await r.text());
});
```

Tres trampas, las tres pisadas el 22-10:

- **Buscar en los chunks equivocados da falso negativo.** Primero se buscó
  algo de `/admin` en los chunks de `/ingresar`: el código de admin no se
  carga ahí, así que "no está" no significaba nada. La página tiene que ser
  una que cargue el código que se busca.
- **`document.querySelectorAll("script[src]")` no los ve todos.** Next carga
  parte por importación dinámica. Hay que escuchar las respuestas de red.
- **Un nombre de constante no sirve de marcador**: la minificación lo borra.
  Un literal como `"admin:casa"` sí queda.

Lo más convincente no es la ausencia sino **encontrar el código viejo**. Acá
el JS publicado decía `onClick:()=>x("staff",{staff:e})` cuando el commit
nuevo tiene `{ staff: nombre, usuarioId: idDeStaff(nombre) }`: eso no se
discute.

Y las cabeceras ayudan a confirmarlo: `x-vercel-cache: HIT` con un `age` de
más de media hora dice que el edge sigue sirviendo lo mismo de antes del
push — un deploy nuevo habría invalidado esa caché.

#### Saber si una migración ya corrió, desde afuera

Sin sesión no se puede leer ninguna tabla del dominio, pero **sí se puede
preguntar si una columna existe**, y eso alcanza para verificar una
migración sin pedirle a nadie que abra el editor SQL:

```
GET /rest/v1/<tabla>?select=<columna>&limit=1
```

- `400` con `column ... does not exist` → la migración NO corrió.
- `401` con `permission denied` → la columna existe; Postgres la resolvió y
  recién después chocó con el grant.

La diferencia está en el orden en que Postgres falla, y es confiable. Lo
mismo sirve para una tabla entera: `404` con `Could not find the table` es
que no existe, y `401` es que existe y está cerrada.

**Siempre con un control al lado** —una columna inventada, o una tabla que
se sabe que existe— porque un `401` aislado no distingue "existe" de
"cualquier otro problema de permisos".

Para una migración que agrega **funciones** y no columnas (como
`cambios_de_agenda` o `planes_y_dia_de_prueba`), lo mismo con `rpc`:

```
GET /rest/v1/rpc/<funcion>?<parametro>=00000000-0000-0000-0000-000000000000
```

- `404` con `PGRST202` (`Searched for the function …`) → NO existe.
- `401` con `permission denied for function` → existe y la clave anónima no
  la puede llamar, que es lo esperado: todas llevan `revoke all … from
  public`.

Con `GET`, nunca `POST`: PostgREST corre el `GET` en una transacción de solo
lectura, así que aunque la función se pudiera ejecutar no escribiría nada.
Los nombres de los parámetros cuentan —el `404` lista los que buscó—. Los
controles que se usaron el 22-10-2026: `funcion_que_no_existe` (da `404`) y
`descontar_stock` con `producto` y `cantidad` (existe, da `401`).

#### Borrar un cliente de prueba

Para dejar la base limpia después de probar. Todo lo de un cliente cuelga de
su ficha (`clientes`) y se va en cascada: perros, días, hotel, planes,
servicios, cobros, órdenes, avisos y mensajes. Quedan dos cosas aparte:

- **Los reportes** guardan sus perros en una lista (`perro_ids`) sin llave
  foránea: el que era solo de ese perro se borra, y en uno compartido se le
  saca el perro y el reporte queda.
- **La cuenta de acceso** vive en `auth.users`, y borrar la ficha no la
  toca. Se borra después —si no, ese correo no se puede volver a registrar—
  y en ese orden: borrarla primero deja la ficha suelta, sin dueño.

Las consultas siempre filtran `perfiles.rol = 'cliente'`: un correo del
equipo no se borra por error. Corren desde el editor SQL, que es dueño de las
tablas y por eso no lo frena RLS. Las del 22-10-2026, con las que se borró la
cuenta de prueba `garbarian5@gmail.com` y su perra Emma, están en el
historial de la sesión; se rehacen con este mismo esquema.

#### Las políticas se prueban, no se leen

```
./supabase/pruebas/aislamiento.sh
```

Levanta un Postgres desechable, corre las migraciones dos veces, siembra
cuatro cuentas y le pregunta a la base qué ve cada una; después recorre lo
que cada rol tiene que poder hacer y lo que no. El andamio de la prueba arranca tan cerrado
como el proyecto real —sin privilegios por defecto— así que caza las dos
fallas: un RLS olvidado y un grant olvidado. Correrlo después de tocar cualquier
`create policy` es obligatorio: una política que aísla hoy puede dejar de
aislar con el próximo cambio y **la base no avisa**, solo devuelve una fila
que no correspondía. Con RLS apagado en una sola tabla, la prueba muestra a
un visitante anónimo leyendo todos los cobros.

#### Cada archivo se repite por su cuenta

Cada política se borra justo antes de crearse, con su nombre. La tentación
era borrarlas todas de una al principio del archivo de permisos, que es
menos código; el problema es que ese archivo dejaría de ser repetible solo:
alguien va a volver a correr uno suelto en el editor SQL —para releerlo,
para arreglar un typo— y se llevaría por delante las políticas de las
migraciones posteriores **sin devolverlas**. La prueba lo cubre: corre la
tanda entera, vuelve a correr solo el archivo de permisos y verifica que las
políticas de los que vinieron después sigan ahí.

### Datos que persisten

`RepositorioLocal` guarda todo el set en `localStorage` bajo
`patoteca:datos:v1`. La primera visita siembra el seed; de ahí en adelante los
datos son del usuario y **nunca se regeneran solos** — solo con
`sistema.reiniciar()`, que es destructivo y va detrás de una confirmación.
`sistema.exportar()` e `importar()` existen para no perder una demo, y
`/admin/datos` es la pantalla que los expone: muestra el anclaje y el peso del
set, descarga el respaldo, lo restaura y regenera el seed anclado a hoy, con el
escenario que se elija (ver sección 9).

El seed se ancla al día de hoy, así que el dashboard siempre muestra "los
últimos 60 días" sin envejecer. Es determinista: misma semilla y mismo
anclaje, mismos datos.

Como `localStorage` no existe en el servidor, las pantallas que leen datos son
**componentes cliente**. En el servidor el almacén cae a memoria, así que nada
revienta durante el render.

---

### La PWA

`public/manifest.webmanifest` y `public/sw.js`. El service worker se registra
**solo en producción** (`components/shared/pwa.tsx`): en desarrollo se pelea
con el recargado en caliente de Next y sirve pantallas viejas, así que para
probarlo hay que correr `npm run build && npm start`.

Estrategia de caché: navegación red primero con caída a `/offline`, estáticos
(`/_next/static/`, `/marca/`) caché primero, y **nada de `/api/`** — esas
respuestas son envíos reales de WhatsApp y servirlas desde caché sería mentir
sobre un mensaje que nunca salió.

El aviso de instalación se decide en el render, no en un efecto. iOS no dispara
`beforeinstallprompt`, así que ahí el aviso explica el botón "Agregar a inicio"
en vez de ofrecer un botón que no existe.

### Una fecha sin hora es un día, no un instante

`"2026-09-21"` es un día del calendario de Santiago. Si se lo deja leer como
ISO se entiende como medianoche del reloj de quien mira, y desde cualquier zona
al este de Chile (un servidor en UTC, un dueño de viaje en Madrid) la pantalla
muestra el día anterior. `enZona()` lo ancla al **mediodía** de Santiago —al
mediodía y no a la medianoche porque en Chile el cambio de horario ocurre a las
24:00 y hay días cuya medianoche no existe.

## 4. Marca

El patrón es el **folleto oficial (agosto 2026)**. Los colores se muestrearon
del PDF, no se estimaron a ojo.

### Logo

`public/marca/` tiene el logotipo blanco con transparencia, sacado del propio
folleto, y los iconos ya compuestos (círculo rosa + logotipo) en 512, 192, 180
y 32 px. Se usan con `<LogoPatoteca />`; nunca rehagas el círculo con CSS.

El logotipo es "LA PATOTECA" con una casita formando la A y una huella en
lugar de la O. La bajada es **"Hotel y guardería para perros"**. El negocio es
una guardería; "jardín" es como se llama el servicio de día.

### Colores

| Token | Valor | Para qué |
|---|---|---|
| `--marca-rosa` | `#fe5c82` | El círculo del logo. **Decorativo**: 2,97:1 contra blanco, no lleva texto. |
| `--primary` | `#d6175a` | Botones y acciones. Es el fucsia del folleto profundizado hasta 5,09:1 para que el texto blanco se lea. |
| `--foreground` | `#1b2f63` | Azul marino del folleto. Todo el texto. |
| `--accent` | `#f59c00` | Ámbar del folleto. Lleva texto **marino**, nunca blanco (con blanco queda en 2,18:1). |
| `--background` | `#fdf6ec` | Crema del folleto. |

### Gráficos

Hotel = **azul marino** `#24458f`, jardín = **ámbar** `#c77b00`. Los dos salen
del folleto y están validados como paleta categórica contra el crema: ΔE 36,0 a
vista normal y 30,1 en protanopía.

El folleto pinta el jardín de rosa, pero acá el rosa es el color de **acción**:
una barra rosa al lado de un botón rosa se lee como si fuera tocable. Por eso
el dato usa el ámbar, que también es de marca.

Un tercer color de serie hay que **volver a validarlo** con el script antes de
usarlo. Si no pasa, la tercera categoría va en facetas o small multiples, no en
un hue nuevo.

El cupo del día es el **pico** de las franjas. Cuando lo muestres en un
gráfico, la línea de capacidad va dibujada y el pico etiquetado.

### Tono

Cálido, cercano, hogareño. Tipografía redondeada, **mucho aire**. Mobile-first
y 100% responsive — el staff lo usa en el celular con el perro en brazos, así
que los targets táctiles van generosos.

- Nada de tablas densas en `/staff`: tarjetas grandes.
- En `/admin` las tablas están bien, pero con respiración.
- Estados vacíos con ilustración y una frase, nunca un "No data".

---

## 5. Convenciones

- Código, tipos y nombres de archivo en **español** (`ReservaHotel`,
  `calcularPrecioHotel`), salvo términos técnicos establecidos.
- Fechas: guardar en ISO; formatear siempre con los helpers de
  `/lib/utils/fecha`, nunca con `toLocaleDateString` suelto.
- Montos: enteros CLP, sin decimales. Formatear con `<PrecioCLP />` o
  `formatearCLP()`.
- Los tests de reglas van **colocados** junto a la regla: `precio-hotel.ts` +
  `precio-hotel.test.ts`.
- Commits pequeños y descriptivos, en español.
- Al cierre de cada etapa: `build`, `lint` y `test` verdes antes de avanzar.

### Las ramas

Tres niveles, para que probar algo nuevo nunca toque la app que el dueño está
usando en su celular:

| Rama | Qué es | Vercel |
|---|---|---|
| `main` | **Producción.** Solo entra lo que ya se probó. | Despliegue de producción |
| `pruebas` | **Integración.** Acá se junta y se prueba lo que viene. | Vista previa fija |
| `prueba/<algo>` | Una funcionalidad en curso, sale de `pruebas` y vuelve ahí. | Vista previa por rama |
| `claude/<nombre>` | Lo mismo que `prueba/<algo>`, pero creada por una sesión de Claude en la nube: cada sesión trae la suya asignada y no la elige. | Vista previa por rama |
| `v0.01` | Foto congelada del prototipo terminado (las 5 etapas). No se le commitea. | Vista previa fija |
| `prueba/demo` | **La app de `main` con datos de mentira** —los 10 clientes de prueba de la sección 9—, para mirar y mostrar sin tocar producción. No se le commitea: se pone al día empujando `main` encima (`git push origin main:prueba/demo`). | Vista previa con `NEXT_PUBLIC_ORIGEN_DATOS=local` (ver abajo) |

El flujo es `prueba/<algo>` → `pruebas` → `main`. Nada llega a `main` sin haber
pasado por `pruebas` y sin `build`, `lint` y `test` verdes.

**Las vistas previas NO son un ambiente de prueba.** `NEXT_PUBLIC_ORIGEN_DATOS=supabase`
está cargada también en Preview, así que la vista previa de `pruebas` o de
cualquier rama se conecta a **la misma base que `lapatoteca.cl`**, con login
real: un cliente o un cobro de prueba creado ahí queda en producción, y hay
que borrarlo después ("Borrar un cliente de prueba").

Para mirar sin ese riesgo existe `prueba/demo` (11-11-2026): la misma app con
el prototipo —datos del seed en el navegador y el selector "Soy cliente /
Trabajo acá / Administro"—. Lo que la pone en modo prototipo no está en el
código sino en Vercel: una variable `NEXT_PUBLIC_ORIGEN_DATOS=local` cargada
**solo en Preview y solo para la rama `prueba/demo`**, que le gana a la
general de Preview. La rama se puso al día con `main` el 16-12 (`e41cfb1`);
ese día pasó a partir con los 10 clientes de prueba de la sección 9.
**Sin confirmar** que la dueña ya cargó la variable: si el link
pide correo y contraseña en vez de mostrar el selector, la variable no está o
falta el Redeploy (Vercel mete las `NEXT_PUBLIC_` al construir).

La demo no se actualiza sola: cuando `main` avanza, se empuja encima con
`git push origin main:prueba/demo`. Y cada publicación cuenta para el tope
diario de Vercel (ver el paso 0 de "Lo que falta hacer afuera").

Ojo con el nombre: la rama de una funcionalidad es `prueba/` en **singular**.
Git no deja que exista `pruebas` y `pruebas/whatsapp` a la vez —una referencia
no puede ser archivo y carpeta al mismo tiempo— y el error que tira no dice eso.

### Dónde vive cada cosa

Lo que no está en el código no lo ve ninguna sesión nueva. Esto es lo que hay
afuera, y se actualiza cuando cambia:

| Qué | Dónde |
|---|---|
| Dominio `lapatoteca.cl` | Comprado en **NIC Chile**, delegado a `ns1/ns2.vercel-dns.com`. `lapatoteca.cl` redirige a `www`. |
| Hosting | Proyecto de Vercel **`lapatoteca`**: tiene el dominio y publica `main` como Production. **Plan Pro desde el 16-12-2026**, con un tope de gasto de US$20 que puso la dueña: cada push a cada rama es una publicación que se cobra en minutos de build, así que se sube una vez y a las ramas que hacen falta. |
| Proyecto viejo | **`lapatoteca-app`** en Vercel quedó sin el dominio y está por borrarse. Ahí vive `lapatoteca-apppruebas.vercel.app`, que apuntaba a `prueba/vista-dueno`. **No se cargan variables ahí.** En una captura de la dueña del 02-12-2026 aparece renombrado **`lapatoteca2-deprecar`**, con sus publicaciones bloqueadas; **sin confirmar** que esté desconectado del repo (paso 10 de "Lo que falta hacer afuera"). |
| Base y login | Supabase, proyecto `kcxzoesspkggpchvqlnw`, plan Pro (US$25 + IVA al mes, el servidor Micro lo cubre el crédito). |
| Migraciones corridas | **Las 18**, al 11 de noviembre de 2026 — hasta `20261106120000_lo_que_el_dueno_no_se_salta`, que la dueña corrió el 11-11 en su versión corregida (la del hotel sin descuento por plan) y se verificó desde afuera: `agendar_dia_suelto`, `reservar_hotel` y `comprar_en_tienda` pasaron de `404` a `401`. `cambios_de_agenda` y `planes_y_dia_de_prueba` se verificaron desde afuera después de correrlas: sus seis funciones existen y dan `401` sin sesión. La 16ª la corrió la dueña y la confirmó con la consulta de `pg_proc` (dio `true`). `20261026120000_ubicacion_del_fichaje` y `20261130120000_plan_por_confirmar` **corrieron el 30-11-2026**, verificadas desde afuera por sus columnas: con esas son **las 20**. `20261216120000_tareas_diarias` **corrió el 16-12-2026**, verificada desde afuera por sus dos tablas: son **las 21**. `20261216130000_registros_de_comidas` **corrió ese mismo día**, verificada igual: son **las 22**. `20261225120000_admision_sin_excepciones` **corrió el 25-12-2026**, después de publicar su código; la dueña la confirmó con la consulta de `pg_trigger` (dio 1): son **las 23**. Se corren a mano en el editor SQL; no hay integración automática, así que esta línea se actualiza al correr una nueva. |
| Confirmación de correo | **Encendida.** Quien se registra recibe un enlace y hasta que no lo abre no tiene sesión. Se apaga en Authentication → Sign In → Email si alguna vez estorba. |
| Correo saliente | **Resend**, dominio `lapatoteca.cl` verificado (región Brasil). Los tres registros DNS los puso Resend solo, con el *Auto configure* de Vercel. La API key vive en Supabase → Authentication → SMTP, con usuario `resend` y remitente `hola@lapatoteca.cl`. |
| Buscador de direcciones | Llave de Google Cloud con el correo de la empresa, restringida a los dominios de `lapatoteca.cl`, `*.vercel.app` y `localhost:3000`, y a Maps JavaScript API + Places API (New). |
| Tablero de seguimiento | Artifact de claude.ai, privado de la cuenta de la dueña: `https://claude.ai/artifact/WKhMbkU5eDzjTRUvVtHUXm`. Resumen ejecutivo, matriz de roles por páginas y los ítems con su estado. Ver "El tablero de seguimiento". |
| Resumen para la socia | Documento de claude.ai, privado hasta que la dueña lo comparta: `https://claude.ai/artifact/2oTzmToUhsHoqRt9JdZjDe`. La versión ejecutiva del estado al 30-11-2026, sin jerga: qué hace la app, qué cambió, qué depende de la casa, qué hay que decidir y qué no hace todavía. Se edita con el conector de documentos, no publicando archivos. |
| Fotos de la app | Google Drive de la casa (cuenta de contacto), carpeta **FOTOS APP LAPATOTECA**. `PAGINA INICIO` tiene las de las tarjetas de la portada (Planes, Hotel, Spa, Paseos, Traslado), subidas el 4-12-2026 y puestas el 16-12 en `public/fotos/portada`; `OTROS` estaba vacía. Se leen con el conector de Google Drive (`download_file_content`). Van al repo en JPG, de 1.200 px y **sin EXIF**: dos venían en HEIC, que la mayoría de los navegadores no muestra, y una foto de iPhone trae dónde se sacó. |

Variables en Vercel (proyecto `lapatoteca`, Production y Preview):
`NEXT_PUBLIC_ORIGEN_DATOS=supabase`, `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY` y `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`. Las
`NEXT_PUBLIC_` van como tipo **Config**, no Secret: terminan en el navegador
igual, y Vercel no deja marcarlas secretas. Lo que las protege son las
políticas de RLS y las restricciones de la llave. Tres trampas que ya costaron
una tarde:

- **Vercel las mete al construir.** Cargar o corregir una variable no cambia
  lo publicado: hay que hacer **Redeploy**, sin caché.
- **El nombre tiene que ser exacto.** Una `Z` de más al final
  (`…_API_KEYZ`) dejó el buscador apagado sin ningún error a la vista.
- **Hay que cargarlas en el proyecto que tiene el dominio.** Con dos
  proyectos conectados al mismo repo, las dos publicaciones salen bien y
  solo una se ve.

Para saber si una variable `NEXT_PUBLIC_` entró, se busca su valor en los
`.js` de la página publicada: si quedó `process.env.NOMBRE` sin reemplazar,
no estaba al construir.

Y una que **no** es `NEXT_PUBLIC_` y **se decidió no cargar**:
`SUPABASE_SERVICE_ROLE_KEY`. La usaría una sola ruta,
`/api/equipo/invitaciones`, para mandar el correo de invitación al equipo.
El 22-10-2026 la dueña eligió invitar a mano por WhatsApp: se invita poca
gente al año, y una llave que se salta RLS entera —quien la tenga lee y
cambia toda la base— no vale ese ahorro. Sin ella `/admin/equipo` funciona
en "modo WhatsApp" (ver "Cómo entra alguien del equipo").

Si algún día se carga, con tres cuidados: la **Secret key nueva**
(`sb_secret_…`, Project Settings → API Keys), que se revoca sola sin tocar
nada más —revocar la `service_role` antigua obliga a cambiar también la llave
pública y cierra todas las sesiones—; **solo en Production**, no en Preview,
porque las vistas previas corren código de cualquier rama sin pasar por
`pruebas`; y marcada **Sensitive**. La versión de `supabase-js` acepta la
llave nueva, pero no se probó con la invitación: si al invitar sale un error
de llave, se cambia por la antigua.

#### Lo que vive en la base y se edita desde la app

No está en el código ni en Vercel: está en la tabla `configuracion` de
Supabase y se cambia en `/admin/configuracion`. Una sesión nueva no lo ve.

| Qué | Para qué | Estado al 22-10-2026 |
|---|---|---|
| WhatsApp de la casa | Lo que ve el dueño cuando algo "se conversa" (un perro con sobrepeso, un link de pago). | **Cargado** (verificado desde afuera) |
| Cuenta para transferir | Lo que se abre al tocar "transferencia" en los cobros, el abono y el día suelto. | **Cargada**, los seis campos (verificado desde afuera) |
| Campos obligatorios, vacunas, listas | Qué se le pide a una ficha nueva y qué ofrecen los desplegables. | Los de fábrica, salvo que alguien los haya cambiado |

Vacíos no rompen nada: la app dice "te escribimos nosotros" o "te mandamos
los datos por WhatsApp", que es lo único que se puede cumplir.

**Ojo: todo lo de `configuracion` se lee sin sesión**, también el titular,
el RUT y el número de cuenta. La tabla está abierta porque el formulario de
alta la necesita antes de que exista una cuenta (ver "La nube"). Si la
cuenta es de la empresa, es lo mismo que ponerla en una boleta; si el RUT es
personal, conviene mover los datos de pago a algo que solo vea quien tiene
sesión. **Es de la empresa** (lo dijo la dueña el 22-10-2026), así que se
queda como está.

#### Qué migraciones corrieron en producción

Producción corre sobre Supabase y las migraciones se pegan **a mano** en el
editor SQL. Entonces el código de `main` puede estar leyendo una columna que
la base todavía no tiene, y eso no lo detecta ningún test ni el build: se ve
cuando alguien abre la pantalla.

Ya pasó con las dos del 21-10: llegaron a `main` sin que nadie confirmara
que corrieron (después se confirmó que sí). Si no hubieran corrido,
`/admin/configuracion` **se caía** (los datos de transferencia llegan vacíos)
y habilitar a un perro con sobrepeso fallaba. Parte del motivo es que en
Supabase `configuracion.obtener()` no completa con los valores de fábrica los
campos que la fila no trae, como sí hace `normalizarDatos()` en el modo
local.

Y pasó a propósito con `cambios_de_agenda` y `planes_y_dia_de_prueba`, que
no tienen un orden que no rompa nada (ver más abajo): el código llegó a
`main` y las dos se corrieron apenas quedó publicado, el mismo 22-10.

| Migración | Qué agrega | ¿Corrió en producción? |
|---|---|---|
| `20261014…` (las ocho primeras) | Esquema, permisos, escrituras, cuidador, devoluciones, invitaciones, hora marcada | Corridas (confirmado al 22-10-2026) |
| `20261021120000_ficha_que_decide_la_casa` | `perros.excepcion_peso`, `configuracion.whatsapp_de_contacto` y el disparador que no deja al dueño cambiar sexo, castración ni la excepción de peso | Corrida (al 22-10-2026) |
| `20261021130000_datos_de_transferencia` | `configuracion.transferencia` | Corrida (al 22-10-2026) |
| `20261021140000_alta_de_cuenta` | `clientes.perfil_id` toma solo el usuario que crea la ficha: sin eso, el alta del dueño falla | Corrida (al 22-10-2026) |
| `20261022120000_turnos` | La tabla `turnos`, sus permisos y el disparador que protege el turno planificado | Corrida (al 22-10-2026) |
| `20261022140000_marcado_por` | Quién marcó cada llegada y salida, firmado por la base (`firmar_la_marca`) | Corrida (al 22-10-2026) |
| `20261022150000_cambios_de_agenda` | Cancelar y mover lo agendado con su cobro, en la base; el disparador que no deja al dueño reescribir estadías ni reservas. **Sin ella, cancelar desde el portal falla** (antes de este cambio quedaba a medias) | Corrida el 22-10-2026, verificada desde afuera |
| `20261022160000_planes_y_dia_de_prueba` | Comprar y usar un plan y agendar el día de prueba, en la base; los disparadores que no dejan al dueño tocar planes, aprobarse el día de prueba ni insertar días o reservas por fuera. **Va junto con su código**: con una sin la otra, agendar el día de prueba y usar el plan fallan (ver abajo) | Corrida el 22-10-2026, verificada desde afuera |
| `20261022170000_devolver_el_dia_de_prueba` | Redefine `cancelar_dia_de_prueba` para que lo ya pagado quede en "Por devolver". **No está acoplada**: sin ella el código nuevo funciona igual, con el comportamiento viejo (lo pagado no se devuelve), así que se puede correr después de publicar. Si alguna vez se vuelve a correr `cambios_de_agenda` suelto, hay que correr esta después | Corrida el 22-10-2026, confirmada con `pg_proc` |
| `20261026120000_ubicacion_del_fichaje` | `turnos.entrada_ubicacion` y `turnos.salida_ubicacion`, dónde estaba el celular al fichar. **Va antes que su código**: con el código nuevo y sin estas columnas, fichar falla; al revés no rompe nada, porque el código viejo no las nombra | **Corrida el 30-11-2026** por la dueña, verificada desde afuera: `entrada_ubicacion` y `salida_ubicacion` dan `401` y el control da `400` |
| `20261106120000_lo_que_el_dueno_no_se_salta` | Las funciones `agendar_dia_suelto`, `reservar_hotel` y `comprar_en_tienda`; el disparador `lo_que_cuida_la_casa` (admisión, cupo bajo candado, duplicados, horizonte); el dueño deja de insertar cobros, órdenes, suscripciones, días y reservas directo; `descontar_stock` solo para el equipo. **Va junto con su código, como `planes_y_dia_de_prueba`**: el código nuevo llama funciones que sin ella no existen, y el código viejo inserta directo lo que ella bloquea. Se corre la migración y se publica `main` en seguida, minutos y no días. **Se corrigió el 11-11, antes de correrla**: `reservar_hotel` ya no da el 10% por plan de jardín y cobra los paseos con la promo de tres. Si alguien alcanzó a correr la versión anterior, se vuelve a correr entera: es repetible | **Corrida el 11-11-2026**, la versión corregida, verificada desde afuera: sus tres funciones dan `401` |
| `20261130120000_plan_por_confirmar` | `planes.por_confirmar`, `comprar_plan_de_jardin` y `agendar_dia_con_plan` redefinidas y el disparador `confirmar_el_plan_pagado`: el plan comprado no se usa hasta que su cobro se marca pagado. **No está acoplada** y puede ir antes o después de su código (ver "Planes de jardín"). Si alguna vez se vuelve a correr `planes_y_dia_de_prueba` suelto, hay que correr esta después: redefine sus dos funciones | **Corrida el 30-11-2026** por la dueña ("success"), verificada desde afuera: `planes?select=por_confirmar` da `401` y el control `columna_inventada` da `400`. Las dos funciones y el disparador van en el mismo archivo y no se distinguen desde afuera; si hay duda: `select count(*) from pg_trigger where tgname = 'confirmar_el_plan_pagado';` tiene que dar 1 |
| `20261216120000_tareas_diarias` | Las tablas `tareas_diarias` y `registros_de_tareas_diarias`, sus permisos y el disparador que firma lo marcado. **No está acoplada**: el código viejo no las nombra, así que se corre ANTES de publicar. Sin ella, `/staff/tareas` y `/admin/tareas` dicen que no pudieron cargar y la tarjeta de Hoy no aparece; el resto de la app sigue igual | **Corrida el 16-12-2026** por la dueña, verificada desde afuera: `tareas_diarias` y `registros_de_tareas_diarias` dan `401` con sus columnas, el control `columna_inventada` da `400` y `tabla_inventada` da `404`. Con esta son **las 21** |
| `20261216130000_registros_de_comidas` | La tabla `registros_de_comidas`, sus permisos, el `unique` de un registro por perro, día y comida, y el disparador que firma lo marcado. **No está acoplada**: el código viejo no la nombra, así que se corre ANTES de publicar. Sin ella la pantalla de comidas muestra igual qué servirle a cada perro y solo esconde los botones de marcar; lo que sí falla es exportar el respaldo desde `/admin/datos`, que recorre todas las tablas | **Corrida el 16-12-2026** por la dueña, verificada desde afuera: `registros_de_comidas` da `401` con sus columnas, el control `columna_inventada` da `400` y `tabla_inventada` da `404`. Con esta son **las 22** |
| `20261225120000_admision_sin_excepciones` | `revisar_admision` redefinida sin la habilitación por peso ni la edad de castración, y el disparador `solo_se_inscribe_lo_que_se_recibe`, que no deja al dueño inscribir un perro de más de 20 kg ni un macho sin castrar. **No está acoplada, pero tiene orden: se corre DESPUÉS de publicar su código.** El código nuevo ya rechaza esas altas antes de crear la cuenta de acceso; con el código viejo y esta migración, un alta con sobrepeso crearía la cuenta y la ficha del cliente y recién ahí fallaría el perro. Sin ella la app igual aplica la regla; lo que falta es el cierre contra quien escriba con la consola. Si alguna vez se vuelve a correr `lo_que_el_dueno_no_se_salta` suelto, hay que correr esta después | **Corrida el 25-12-2026** por la dueña, después de publicar el código. No se puede verificar desde afuera —redefine una función que ya existía, y las funciones de disparador no se ven por `rpc`: dan `404` existan o no, igual que `lo_que_cuida_la_casa`—, así que la confirmó ella con `select count(*) from pg_trigger where tgname = 'solo_se_inscribe_lo_que_se_recibe';`, que dio 1. Con esta son **las 23** |
| `20261105120000_traslado_y_paseos` | `servicios.con_regreso`, `servicios.cantidad` y `reservas_hotel.paseos_cortos_contratados`: el traslado de ida y vuelta, los paseos sueltos por cantidad y el paseo de 15 min del hotel. **No está acoplada**: sin ella, agendar un traslado con regreso, un pack de paseos o una reserva con paseo de 15 min falla al guardar (columna que no existe), pero todo lo demás sigue igual, así que se puede correr después de publicar | Corrida el 5-11-2026, verificada desde afuera: las tres columnas dan `401` |

La regla de acá en adelante:

- **Quien agrega una migración la anota en esta tabla como sin confirmar.**
- **Quien la corre en Supabase la marca con la fecha.** Una sesión no ve la
  base: lo que no está marcado se trata como que no corrió.
- **Antes de pasar `pruebas` a `main`, se revisa esta tabla.** Código que
  depende de una migración sin correr no debería llegar a producción.

`planes_y_dia_de_prueba` es la primera que **no se puede correr antes**
sin romper lo publicado: el código viejo agenda el día de prueba y usa el
plan escribiendo directo, justo lo que la migración bloquea; y el código
nuevo llama funciones que sin ella no existen. Las dos fallan limpio —no
dejan nada a medias—, pero durante el intervalo nadie puede agendar el día
de prueba ni usar su plan. Se corre la migración y se publica `main` en
seguida, minutos y no días.

Se publicó el 22-10-2026 con el código primero, que es el orden que deja el
intervalo más corto: Vercel tarda un par de minutos en construir y mientras
tanto sigue sirviendo la versión anterior. Las dos migraciones se corrieron
apenas quedó publicado, en orden, y se verificaron desde afuera (ver "Saber
si una migración ya corrió, desde afuera": las seis funciones pasaron de
`404` a `401`). La próxima migración que venga acoplada así se publica igual.

La prueba de aislamiento (`supabase/pruebas/aislamiento.sh`) ya corrió en
verde con las once primeras, en la sesión que juntó las ramas (`39f7663`),
con las quince (hasta `planes_y_dia_de_prueba`) el 22-10-2026, en la
sesión que arregló las cancelaciones y cerró los planes y el día de prueba,
con las dieciséis (hasta `devolver_el_dia_de_prueba`) ese mismo día, y con
las diecisiete (hasta `ubicacion_del_fichaje`) el 26-10-2026. Eso dice que las migraciones hacen lo que dicen en
un Postgres limpio; si corrieron en producción lo dice la tabla.

#### El tablero de seguimiento

`https://claude.ai/artifact/WKhMbkU5eDzjTRUvVtHUXm` (30-11-2026). Es donde
la dueña mira qué está listo, qué está pendiente y qué hay en el backlog, y
donde marca lo que va haciendo. **No reemplaza a "Dónde quedamos"**: esto
explica el porqué de cada cosa; el tablero lleva el estado.

La guía es una **matriz de roles por páginas**: una fila por página de la
app (más tres filas para lo que no es pantalla: base, publicación y
mensajería) y una columna por rol —Visitante, Dueño, Equipo,
Administración—. Cada celda cuenta sus ítems y filtra la lista. Esa
estructura va escrita en la página; **una página nueva de la app hay que
agregarla ahí** (`GRUPOS`, en el script) y republicar.

Los ítems **no están en la página**: viven en la base del artifact, así que
se actualizan sin republicar. Una sesión los lee y escribe con la
herramienta `ArtifactData` y la dirección de arriba; la página se lee con
`Artifact` (`action: "read"`). Solo funciona en sesiones de la misma cuenta
de claude.ai: el artifact es privado.

| Dónde | Qué guarda |
|---|---|
| `items/<id>` | `titulo`, `detalle`, `estado` (`listo`, `en_curso`, `pendiente`, `backlog`), `tipo` (`duena`, `decision`, `codigo`, `conversar`; vacío en lo listo), `paginas` y `roles` (listas de ids de la matriz), `prioridad` (`alta`, `media`, `baja` o vacío; solo en lo que no está listo: ordena los ítems dentro de cada estado), `ref` (el código de "Dónde quedamos": `C1`, `D3`…), `nota`, `orden`, `actualizado` (`AAAA-MM-DD`) |
| `meta/resumen` | `corte` (la fecha del estado) y `parrafos` (el resumen ejecutivo) |

Los ids de lo cargado el 30-11: `l01`–`l45` lo listo, y el resto con el
código del backlog en minúscula (`a2`, `c1`, `d3`, `e4`…). Lo que la dueña
agrega desde la página empieza con `m`.

La regla, la misma que con las migraciones:

- **Al terminar algo, se marca en el tablero** (`estado` y `actualizado`), y
  si cambió el panorama se reescribe `meta/resumen` con su fecha.
- **Antes de escribir, se lee.** La dueña cambia estados y deja notas desde
  la página: cada escritura va con la `version` que se leyó, y una nota suya
  no se pisa.
- **Lo que ella marcó manda.** Si el tablero dice que algo de afuera ya se
  hizo (una variable en Vercel, una migración corrida), es la mejor noticia
  que una sesión va a tener de eso; se anota acá también.

#### Dónde quedamos (30-11-2026)

El corte más reciente. **El estado ítem por ítem está en el tablero** (ver
arriba); esto es el panorama y lo que una sesión nueva tiene que saber antes
de tocar nada. Las letras y números (`A2`, `C4`, `D5`…) son los de la
sección del 11-11, que queda abajo como historia y sigue siendo donde se
explica cada uno.

`main` está en `2e0f145` con todo el código publicado; `pruebas` y la rama
de la sesión llevan además dos commits que son solo de este archivo. Las
**20 migraciones corrieron**. 1.067 tests y 148 comprobaciones de
aislamiento en verde. En el tablero: **54 de 83 ítems listos, 29 abiertos**
(13 pendientes y 16 en el backlog).

**Lo que se publicó el 30-11**, con permiso de la dueña para cada subida:

- El veredicto del día de prueba mira si el perro vino, toma la última
  jornada que no se canceló, y deja marcar "no llegó" (D1, D2, D3).
- El plan de jardín nace por confirmar y se activa al marcarse pagado (C7),
  con su migración `plan_por_confirmar`.
- "Olvidé mi contraseña" con `token_hash`, y la plantilla del correo ya
  cambiada en Supabase (A6). **Sin probar con un teléfono.**
- El fichaje con ubicación, con su migración (A7). **Sin probar con un
  teléfono**, y con el punto de la casa todavía aproximado.
- `prueba/demo` al día con `main`.

**Lo que le toca a la dueña**, en orden:

1. **Probar en producción** (A2): un día de jardín, una reserva de hotel,
   una compra y un baño; "olvidé mi contraseña" abriendo el correo en el
   teléfono; fichar un turno desde el celular; comprar un plan y ver que
   queda por confirmar hasta marcarlo pagado.
2. El **punto exacto de la casa** (paso 12 de "Lo que falta hacer afuera").
3. Una **foto de la pizarra** (E4).
4. Confirmar la cuenta de la persona invitada al equipo (A4), cargar
   `GOOGLE_MAPS_SERVER_API_KEY` (A5), desconectar `lapatoteca-app` (A3),
   confirmar que la demo muestra el selector, y borrar las 11 ramas ya
   fusionadas —una sesión no tiene permiso para borrar ramas remotas—.

**Decisiones abiertas.** Las dos primeras las tomó una sesión el 30-11 y
esperan confirmación:

- Qué se cobra cuando un perro **no llega a su día de prueba**. Hoy el
  cobro queda como está y perdonarlo se decide en Pagos.
- Si el **plan por confirmar** aplica a los planes ya comprados y sin
  pagar. Hoy no: no cambian, y los que renueva la cuenta del día 1 tampoco
  nacen por confirmar.
- Lo que observa el cuidador en el día de prueba, y cómo llega a quien
  decide (D6).
- El pack de más de 15 días contra el pase libre; los topes de 180 días y
  3 compras; el sexo fijo; el macho sin castrar; las fotos de productos.

**Código que sigue**, sin decisiones de por medio: ~~D4 (nota al
aprobar), D5 ("¡Te esperamos!" después de la visita), C2 (lo devuelto
contado como ingreso), C3 (doble toque en "Agendar servicio") y C4 con C6
(la tabla y el texto de los planes)~~ — hechos y publicados el 16-12;
C4 ya estaba en producción desde el 6-11. Después, lo que hay que
conversar antes de escribir: la pizarra (E4), comidas (E3), ventanas de
reportes (E2) y WhatsApp de verdad. Las tareas del día (E1) se publicaron
el 16-12, ver abajo.

**Lo que no hay que dar por hecho:** el canal de mensajería en producción
sigue en `simulado`, así que **ningún reporte ni aviso de cobro llega al
teléfono del dueño**: quedan en la bandeja. Y los pagos se concilian a
mano, porque no hay pasarela.

**Después del corte, el 2-12-2026.** La dueña registró a un perro sin
reserva a las 20:48 y corrigió la hora de llegada; revisando ese caso
salieron cuatro errores del cobro del jardín, arreglados en `pruebas` y
**publicados el 16-12**: el recargo se
cobraba dos veces en el día sin reserva, corregir la llegada no volvía a
cotizar, corregirla después del retiro reabría la jornada, y el retiro
perdía el descuento de segundo perro. Ver "La hora que pasó y la hora en
que se marcó" y "Quién cobra, y cuándo". No tocó la base.

Ese mismo día la dueña definió el **recargo por llegar fuera del horario de
atención** ($5.000, $8.000 y $12.000 desde las 21:00) y que el perro que
llega con el jardín cerrado no paga retiro tarde. Hecho en `pruebas` y
publicado el 16-12. Ver "Llegar fuera del horario de atención". El que
se queda a dormir paga noche de hotel: lo contestó la dueña el 16-12.

Y uno del hotel, **arreglado el 3-12 en `pruebas`** (`ae60eee`) y
**publicado el 16-12**: al marcar la salida, la
cotización se pisaba con una nueva cuyo `abono` era el 50% del total REAL, y el saldo se
calculaba contra ese número y no contra lo que el dueño pagó. Reservó una
noche ($24.000, abonó $12.000), se quedó dos ($48.000), y Pagos ofrecía
emitir $24.000 cuando el saldo es $36.000. Además el retiro cotizaba de
cero, sin el descuento de segundo perro ni los paseos de 15 minutos. Ahora
el abono se lee del cobro, el retiro re-cotiza conservando lo acordado, y
los tests pasan por el flujo real. Ver "Quién cobra, y cuándo". No tocó la
base. Como el abono se lee del cobro, desde que se publicó también salen
bien las estadías que ya estaban cerradas.

Dos cosas que salieron mirando esto: si el perro se va antes y el abono
cubre más que la estadía, no se devuelve nada ni aparece en ninguna
pantalla —la dueña dijo el 16-12 que no debería pasar, así que se queda
así—; y queda para ella que el descuento de segundo perro del hotel solo
se da cuando el hermano tiene un día de **jardín** ese día
(`indiceDeSegundoPerro` mira las estadías del jardín, en la app y en
`hay_otro_perro_del_dueno`): dos hermanos que se quedan los dos en el hotel
no lo reciben.

**El 16-12 se publicó todo `pruebas`, en dos tandas y con permiso de la
dueña.** Primero la demo con 10 clientes, sola (`ac20e7d`, hijo directo de
`2e0f145`); horas después, cuando lo pidió, los arreglos del cobro de
arriba: el recargo doble del día sin reserva, la llegada que no
re-cotizaba, el recargo por llegar de noche y el saldo de hotel contra el
abono. `main` y `prueba/demo` quedaron en `2db13e8`, igual que `pruebas`
salvo los commits que son solo de este archivo. Ninguna de las dos tandas
tocó la base. Las dos se verificaron desde afuera: el JS de `/ingresar`
trae `casosDePrueba`, y el de la portada trae `llegadaFueraDeHorario`,
que antes de subir no estaba.

Las dos preguntas que salieron de estos arreglos las contestó la dueña
ese mismo día. El perro que llega de noche sin reserva y se queda a
dormir **paga noche de hotel**: es la opción "Se queda a dormir" (ver
"Llegar fuera del horario de atención"), **publicada el 16-12** sola, con
permiso de la dueña, sin las tareas diarias de abajo. `main` y
`prueba/demo` quedaron en `e41cfb1`. Se verificó desde afuera por el
estado de Vercel en ese commit y porque el sitio cambió de build en ese
momento: el texto está en el código de `/staff`, que sin sesión no se
puede descargar.
Y la diferencia cuando un perro de hotel se va antes "no debería pasar",
así que no se devuelve nada y queda como estaba.

**El 16-12, las tareas diarias.** La dueña pidió una sección de tareas
diarias para el cuidador, con horas recomendadas, y otra en Administración
para definirlas por día de la semana y periodicidad. **Publicado ese
mismo día**, con su permiso y después de que corrió la migración
`20261216120000_tareas_diarias` (verificada desde afuera antes de subir).
Ver "Las tareas diarias". 1.259 tests y 160 comprobaciones de aislamiento
en verde. Falta que la casa cargue sus tareas en `/admin/tareas`: la base
parte vacía, y las sugeridas son solo un punto de partida. Cierra E1 de la lista del
11-11 en la forma que ella eligió; la pizarra (E4), las comidas (E3) y las
ventanas de reportes (E2) siguen por conversar.

**El 16-12, los seis arreglos de código sin decisiones de por medio**,
publicados ese día encima de las tareas diarias, con permiso ("pasa
todo"): C2 (lo devuelto ya no cuenta como ingreso), C3 (el doble toque en
"Agendar servicio"), C6 (el texto de los planes), D4 (la nota al aprobar
el día de prueba, que ahora se lee en la ficha del equipo) y D5 (Mi
cuenta deja de decir "¡Te esperamos!" después de la visita). C4 ya estaba
desde el 6-11. No tocaron la base. 1.268 tests en verde; cada uno se
probó en el navegador, y el doble toque se midió con el código de antes
(dos servicios) y el de después (uno).

**Ramas con trabajo que no está en `main`** (revisado el 16-12-2026, a
pedido de la dueña; ese día `main`, `pruebas` y `prueba/demo` quedaron
iguales, en `2b1fa02`). Las ramas viejas de octubre y `v0.01` tienen otro
historial pero su contenido ya entró; estas tres no:

- **`prueba/whatsapp-seguro`** (21-10, dos commits): la ruta que manda
  WhatsApp pide sesión de equipo o Administración, y el webhook verifica
  la firma de Meta. En `main` ninguna de las dos cosas existe: hoy no
  importa porque el canal es `simulado` y sin token la ruta responde 503,
  pero **hay que traerlo antes de conectar WhatsApp de verdad** —sin eso,
  cualquiera que llegue a la URL manda mensajes a costo de la casa—. La
  rama es vieja: se rehace sobre `pruebas`, no se fusiona tal cual.
- **`prueba/horario-dia-suelto`** (11-11, un commit de otra sesión).
  Traía dos cosas. **La regla del retiro tarde ya está**: la dueña la
  confirmó el 16-12 y se rehízo sobre `pruebas` (ver "Jardín"), sin
  fusionar la rama, que era anterior a los arreglos del 2-12. **Lo otro
  sigue sin traer**: una cola "Se quedó más de lo reservado" para el día
  suelto pagado por menos horas de las que el perro estuvo
  (`calcularHorasDeMas`, concepto `horas_de_mas`), y las horas que el
  dueño podría elegir al reservar (`horariosDeIngreso`,
  `horariosDeSalida`). Van juntas y no sirven por separado: hoy el portal
  reserva siempre de 7:00 a 19:00, que es el tramo más caro, así que no
  hay día suelto que se quede "de más". La pantalla para elegir las horas
  nunca se escribió. Falta que la dueña diga si quiere que el dueño elija
  su horario —y pague el tramo que le toca—.
- **`claude/tareas-del-dia`** (28-10): la versión larga de las tareas,
  guardada a propósito (ver "Las tareas diarias").

**El 16-12, el retiro tarde con la regla del 11-11.** Al revisar las
ramas apareció que la regla publicada ($1.000 por hora, 15 minutos de
gracia) no era la última que la dueña había pedido; le pregunté cuál
valía y eligió la del 11-11. **Subido a `main` el 16-12**, con su permiso
("sí, publica las tres"), junto con las comidas del cuidador; **Vercel no
lo publicó** (ver "El 16-12, Vercel dejó de publicar", abajo). No toca la
base. Tres cosas que cambian al publicarse:

- **Lo que ya se decidió no cambia**: un retiro tarde cobrado o perdonado
  queda como está. Lo que sigue sin decidir se recalcula con la regla
  nueva, así que un día suelto retirado entre las 19:00 y las 21:00 sale
  de la cola, y un perro con plan retirado entre las 19:00 y las 19:15
  —antes dentro de la gracia— entra con $500.
- **La portada cambia**: donde decía "$1.000 por hora" ahora dice la regla
  nueva.
- **La demo**: Maia se va a las 21:20 y es el retiro tarde por decidir
  ($5.000); el de Rocco, con plan, sigue perdonado.

**El 16-12, las comidas del cuidador.** La dueña pidió una sección con
las comidas que hay que dar. **Subido a `main` el 16-12**, con su
permiso, y sin publicar todavía por el tope de Vercel. No toca la base.
Ver "Las comidas del día".
Cierra E3 de la lista del 11-11. De paso, las tres pestañas de Hoy ("Por
llegar", "Adentro", "Se fueron") se salían 3 px en un teléfono de 320 de
ancho y se les achicó el margen.

**El 16-12, marcar si comió.** La dueña pidió poder marcar si cada perro
comió, y si no, dejarlo pendiente como tarea o anotar la parte que comió.
**Subido a `main` el 16-12**, con su permiso y después de que corrió su
migración `20261216130000_registros_de_comidas` (verificada desde afuera
antes de subir). Ver "Marcar si comió". 1.322 tests y 169 comprobaciones
de aislamiento en verde. Falta que Vercel lo publique (abajo) y que la
dueña lo pruebe con una cuenta real: las pantallas del cuidador no se
pueden abrir sin sesión.

**El 16-12, Vercel dejó de publicar.** El push a `main` de las 22:17 UTC
(`17df3e6`) quedó con el estado "Deployment rate limited — retry in 24
hours": el tope diario de publicaciones del plan. **Producción sigue en
`2b1fa02`**, verificado desde afuera: la portada todavía dice "valor
hotel" y el JS trae `horaFueraDeHorario`. La demo sí alcanzó a publicarse
con el marcado de comidas (`6addbc6`). Es lo del paso 0 de "Lo que falta
hacer afuera", y esta vez la causa está a la vista: ese día hubo decenas
de pushes, y **cada uno se subía a cuatro ramas** —la de la sesión,
`pruebas`, `main` y `prueba/demo`—, o sea cuatro publicaciones por cambio.
Para que no vuelva a pasar: no subir cada commit a todas las ramas; la
demo y la rama de la sesión se ponen al día una vez, al final. Un push
nuevo a `main` cuando se levante el tope lo publica; también sirve
*Redeploy* en el panel de Vercel. El código no hay que tocarlo.

Esa misma noche la dueña **pasó el equipo de Vercel a Pro**, con un tope
de gasto de US$20, y pidió publicar la demo. *Redeploy* no servía: las dos
publicaciones frenadas nunca existieron, así que no había qué volver a
publicar; lo que las dispara es un push nuevo (o *Create Deployment* en el
panel, con el nombre de la rama). El proyecto viejo `lapatoteca2-deprecar`
sigue conectado al repo y construye cada push por segunda vez: con el plan
pagado eso ya no es solo cupo, es plata (paso 10 de "Lo que falta hacer
afuera"). Esa noche Vercel lo marcó "Deployment was blocked", así que no
construyó.

**Con eso salieron las dos, el 16-12 a las 22:38 UTC.** La demo
(`21d25c8`, con el "cliente nuevo" del selector) y producción (`3f4a4e2`:
el retiro tarde del 11-11, las comidas del cuidador y marcar si comió, que
la dueña había autorizado horas antes). Producción se verificó desde
afuera: la portada dice "Retiro tarde: con plan" y el JS trae
`recargoPlanPorBloque` y ya no `horaFueraDeHorario`. `main` quedó un paso
atrás de `pruebas` a propósito: lo que le falta es el selector de la demo,
que en producción no se ve, y entra con la próxima publicación.

**El 21-12, los precios de los afiches de Spa y Traslados.** La dueña
mandó los dos afiches y pidió poner los precios al día: el baño pasó a
tres tamaños (ver "Servicios spot") y el traslado a un precio por
kilómetro. **Publicado el 24-12**, con su permiso ("Publica"). No toca la
base. Las dos cosas que quedaban por confirmar las contestó el 25-12: "se
cobra por tramo", así que la ida y vuelta es el doble, y no hay cobro
mínimo. Es lo que ya hacía la app; no hubo que cambiar código.

**El 24-12, el detalle de cada cobro.** La dueña pidió que el cliente
pueda ver el detalle de lo que se le cobró. Hecho en la pestaña Cobros de
Mi cuenta (ver "Y el cobro se abre para ver de dónde sale"). No toca la
base. Ese mismo día se sumó el detalle para Administración, en Pagos y en
la ficha del cliente. 1.360 tests en verde. De paso, el botón "Emitir
cuentas de…" de Pagos se salía 53 px en un teléfono de 320 de ancho y
ahora se parte en dos líneas.

**El 24-12 se publicó todo eso**, con permiso de la dueña ("Publica"): los
precios de los afiches y el detalle de los cobros para el dueño y para
Administración, en un solo push. `main`, `pruebas` y `prueba/demo`
quedaron en `8da4569`, salvo los commits que son solo de este archivo; con
eso entró también el "cliente nuevo" del selector, que en producción no se
ve. Los precios se verificaron desde afuera: la portada de `lapatoteca.cl`
dice "Por kilómetro", "Menos de 10 kg" y "según Waze", y ya no "0 a 5 km".
**El detalle de los cobros no se pudo verificar desde afuera**: vive en Mi
cuenta y en `/admin`, que sin sesión no se descargan; lo comprobado es que
Vercel publicó ese commit. Falta que la dueña lo abra con una cuenta real.

**El 25-12, el peso y la castración sin excepción.** La dueña definió que
no se aceptan perros de más de 20 kg y que no se registran machos sin
esterilizar, "no hay opción". Le pregunté tres cosas y contestó: la
habilitación por peso **se elimina del todo** (los ya habilitados dejan de
poder reservar), **ningún macho sin castrar** aunque sea cachorro, y el
tramo de más de 20 kg del Spa **se queda en la tabla**. Ver "El peso y la
castración no tienen excepción". **Publicado el 25-12** (`1b5390b`), con
su permiso ("Sí, publica"), y verificado desde afuera: en
`lapatoteca.cl/crear-cuenta` escribir 25 kg muestra "Recibimos perritos de
hasta 20 kg, así que no podemos inscribirlo", y el pie dice "sin
excepciones". `main`, `pruebas` y `prueba/demo` quedaron iguales, salvo
los commits que son solo de este archivo. **La migración**
`20261225120000_admision_sin_excepciones` **corrió ese mismo día**, después
del código, y la dueña la confirmó con la consulta de `pg_trigger` (paso 17
de "Lo que falta hacer afuera"). 1.363 tests y 179 comprobaciones de
aislamiento en verde. Desde la publicación, los perros de más de 20 kg y
los machos sin castrar que ya estaban —habilitados antes, o cachorros— no
pueden reservar; la consulta para verlos está en ese mismo paso. Lo que ya
tenían agendado no se tocó.

#### Dónde quedamos (11-11-2026)

El backlog completo del 11-11. **Quedó como historia** —el corte vigente
es el del 30-11, arriba—, pero cada ítem sigue explicado acá. Lo de más
abajo ("cierre del 22-10") también es historia: lo que seguía abierto de
ahí está copiado acá.

**A. Afuera del código, lo hace la dueña, en este orden:**

1. ~~**Correr `20261106120000_lo_que_el_dueno_no_se_salta`**~~ — **corrida
   el 11-11-2026**, verificada desde afuera (las tres funciones dan `401`).
   Lo de abajo queda como historia y como receta. **Era urgente**: el código ya está en `main` y llama funciones que sin ella no
   existen, así que hasta que corra **en producción no se puede agendar un
   día de jardín, reservar hotel ni comprar en la tienda**. **Confirmado el
   11-11 desde afuera que NO había corrido**: la dueña tocó "Reservar el
   día" en producción y salió "Algo salió mal". Verificar desde afuera con
   los **cinco** parámetros —PostgREST busca la función por todos sus
   nombres, y con uno solo da `404` aunque exista—:
   `GET /rest/v1/rpc/agendar_dia_suelto?perro=<uuid>&nueva_fecha=2026-11-20&nuevo_inicio=2026-11-20T12:00:00Z&nuevo_fin=2026-11-20T15:00:00Z&la_cotizacion=%7B%7D`
   tiene que dar `401`, no `404`. Control al lado: `cancelar_dia_de_jardin?estadia=<uuid>`
   da `401`.

   **El archivo cambió el 11-11**, después de que se le pidió correrlo:
   el hotel ya no descuenta por plan de jardín y los paseos llevan la promo
   de tres. Hay que correr la versión de `main` de **ese día o posterior**.
   Si se corrió una copia anterior, el hotel de un dueño con plan o con tres
   paseos falla con "El precio del hotel no calza": se arregla volviendo a
   correr el archivo entero, que es repetible.
2. **Probar en el portal** un día de jardín, una reserva de hotel y una
   compra (las tres pendientes en `/admin/pagos`) y un baño (en "Servicios
   por confirmar").
3. **Desconectar `lapatoteca-app` del repo en Vercel** (paso 10 de "Lo que
   falta hacer afuera").
4. **Confirmar que `pxeclt@gmail.com` creó su cuenta** (`/admin/equipo`: la
   invitación pasa a usada).
5. **Cargar `GOOGLE_MAPS_SERVER_API_KEY` en Vercel**, solo Production y
   Sensitive, y Redeploy. Sin ella el cálculo de kilómetros del traslado
   está publicado pero inerte: el dueño los escribe a mano.
6. ~~**Plantilla "Reset Password" de Supabase**~~ — **cambiada el
   30-11-2026** (lo dijo la dueña), con el código que la entiende ya en
   producción. **Sin verificar**: una sesión no puede pedir el correo de
   otra persona. Se prueba pidiendo "olvidé mi contraseña" en el computador
   y abriendo el correo en el teléfono. El cuerpo está en "Lo que falta
   hacer afuera".
7. ~~**Correr `20261026120000_ubicacion_del_fichaje`**~~ — **corrida el
   30-11-2026**, junto con `plan_por_confirmar`, y verificada desde afuera.
   Iba ANTES que su código (este punto decía "solo después", y estaba al
   revés): con las columnas puestas, el fichaje con ubicación ya se puede
   publicar.

**B. Decisiones de producto esperando a la dueña:**

- Los dos topes de `lo_que_el_dueno_no_se_salta`: **180 días** de
  anticipación y **3 compras sin pagar**. Los puso una sesión como defensa
  contra scripts; se cambian en `NEGOCIO` y en el SQL.
- **El pack de más de ~15 días sale más caro que el pase libre** ($308.000
  por 22 días contra $220.000), y ahora se ve lado a lado. ¿Se deja, se topa
  el contador, o se avisa "te conviene el pase libre"?
- ~~**El commit `9846d0a` de `pruebas`** ("Día de prueba: con menos de 24
  horas, solo el cargo")~~ — **confirmado y publicado el 11-11**. Es solo
  el texto de las condiciones: la regla sigue siendo la del 22-10 (cargo de
  $5.000 y se devuelve el resto), y lo del resto se dice al cancelar.
- ~~**El plan de jardín se activa al comprarlo**, con el cobro pendiente~~
  — **decidido el 11-11: queda por confirmar hasta que se marca pagado**,
  como el abono del hotel. Pasa a C.
- El sexo fijo para el dueño; el macho sin castrar que no puede crear la
  cuenta; las fotos de productos (ver "Decisiones de producto abiertas").

**C. Código pendiente:**

1. ~~**Pasar `pruebas` a `main`**~~ — **hecho el 30-11**, en dos tandas y
   con el permiso de la dueña. Primero lo que no dependía de la base: el
   `token_hash` de "olvidé mi contraseña" y los arreglos del día de prueba
   (D1 a D3), en `ee957e1`. Después, con las dos migraciones ya corridas,
   el fichaje con ubicación y el plan por confirmar (`1f6e603`). Las dos
   se verificaron desde afuera: `/ingresar/clave` pasó a decir "Llegaste
   acá sin un enlace", y el JS de `/reservar` trae "Tu plan está por
   confirmar" y "Plan reservado". `main` y `pruebas` quedaron iguales.
   Falta A6 (la plantilla del correo), que ya se puede hacer.
2. ~~**El tablero cuenta lo devuelto como ingreso**~~ — arreglado el
   16-12 (`cuentaComoIngreso`), publicado ese día.
3. ~~**Tocar "Agendar servicio" dos veces crea dos servicios.**~~ —
   arreglado y publicado el 16-12 (ver "El carrito").
4. ~~**La tabla de valores de la tarjeta PLANES de la landing**~~ — ya
   estaba: entró el 6-11 (`6e0e20e`) y el 16-12 se verificó en
   `lapatoteca.cl` (tramos y pase libre).
5. **La cotización de los servicios no se compara en la base.** Hoy no
   importa —el precio lo confirma la casa—; el día que un servicio tenga
   precio firme, se cierra como el resto.
6. ~~**El texto de los planes, más descriptivo y cercano.**~~ — reescrito
   y publicado el 16-12: primero para qué le sirve y cuál elegir, después
   la regla, y que se activa con el pago. No dice desde cuántos días
   conviene el pase libre, que es la decisión B abierta. Lo pidió la dueña
   el 11-11. Hoy explica la regla ("se paga por adelantado y vale hasta fin
   de mes…") pero no le cuenta al dueño para qué le sirve ni cuál le
   conviene. Revisar la tarjeta de planes de `/reservar` y la de la portada
   (va junto con el punto 4), con el tono de la marca: cálido, de tú, y
   hablándole de su perro, no de nuestra operación.
7. ~~**El plan nace por confirmar**~~ — hecho y publicado el 30-11, con
   su migración `20261130120000_plan_por_confirmar` corrida ese día. Ver
   "Planes de jardín". Falta que la dueña diga si la regla se aplica
   también a los planes ya comprados y sin pagar: hoy no.

**D. El día de prueba: lo que se encontró revisándolo el 11-11** (sin
arreglar todavía; cada uno se comprobó con datos, no leyendo):

1. ~~**La cola de veredicto no mira si el perro vino.**~~ — arreglado el
   30-11, publicado: el día de hoy entra cuando se marca la salida.
2. ~~**Toma el día equivocado si hubo una cancelación.**~~ — arreglado el
   30-11, publicado: vale la última jornada que no se canceló.
3. ~~**"No llegó" no se puede marcar.**~~ — arreglado el 30-11, publicado, para el
   día de prueba, desde la fila del veredicto (ver "Y alguien tiene que
   cerrarlo"). Un día de jardín normal al que el perro no llega sigue sin
   pantalla que lo marque.
4. ~~**Aprobar no deja escribir la nota**~~ — arreglado y publicado el
   16-12; y la nota ahora se lee en la ficha del equipo.
5. ~~**El dueño lee "¡Te esperamos!" después de haber venido.**~~ —
   arreglado y publicado el 16-12 (`diaDePruebaParaElDueno`).
6. **Lo que vio el equipo no llega a quien decide.** El cuidador marca
   llegada y salida y nada más; la tarjeta del veredicto muestra el perro,
   el dueño y las horas, pero no los incidentes ni los reportes del día.

**E. Lo que la dueña pidió anotar el 11-11, sin detalle todavía.** Son
tres temas con una palabra cada uno; **antes de empezar cualquiera, hay que
preguntarle qué quiere**. Lo de abajo es solo lo que ya existe y por dónde
podría ir, no una decisión:

1. **Tareas pendientes.** ¿Una lista del día para el equipo en `/staff`
   (dar remedios, bañar, llamar a un dueño), que se marca hecha y deja
   quién la hizo? **Ojo: ya hay trabajo hecho y sin publicar.** La rama
   `claude/tareas-del-dia` (28-10, 8 commits que no están en `main`) armó
   `/staff/tareas` y `/admin/tareas` leyendo el grupo de WhatsApp "La
   Patoteca REPORTES": las tres rondas por comida, el aseo semanal, los
   encargos que se arrastran y el reporte para el grupo. Antes de escribir
   algo nuevo, mirar esa rama con la dueña.
2. **Reportes.** Se mandan desde `/staff/reportes`, pero las ventanas del
   folleto (8:00–10:30, 13:00–15:00 y 18:00–19:30,
   `NEGOCIO.reportes.ventanas`) todavía no se aplican en esa pantalla (ver
   sección 8). ¿Avisar cuándo toca mandar y a qué perros les falta el
   reporte de esa ventana?
3. ~~**Comidas.**~~ — hecho el 16-12, cuando la dueña lo pidió: la
   pantalla de comidas del cuidador y marcar si comió (ver "Las comidas
   del día").

**Orden sugerido:** A1 y A2 primero (sin eso el portal no agenda); después
C1 junto con A6 y A7 en una sola tanda.
4. **La pantalla Hoy del cuidador tiene que parecerse más a la pizarra de
   pendientes.** Lo pidió la dueña el 11-11, mirando la tarjeta de
   "Adentro" (perro, dueño, "Llegó 20:02 · sale 21:30" y el botón "Se
   fue"). "La pizarra" es la pizarra de la casa, la que el equipo
   fotografía y adjunta al reporte del grupo. **Antes de diseñar, pedirle
   una foto de la pizarra**: lo que se copia es cómo la ordenan (por perro,
   por hora, por pendiente) y qué escriben ahí, no un estilo inventado.
   Está pegado al punto 1: si las tareas del día entran, la pizarra puede
   ser una sola pantalla con la asistencia y lo que falta hacer.

#### Dónde quedamos (cierre del 22-10-2026)

Para retomar sin leer el historial. `main`, `pruebas` y la rama de la sesión
quedaron en el mismo commit: todo el código de ese día está publicado en
producción, con `build`, `lint`, `test` y la prueba de aislamiento en verde.

**Lo que le toca a la dueña**, en este orden (el detalle de cada uno está en
"Lo que falta hacer afuera"):

1. ~~**Paso 9**: correr `20261022170000_devolver_el_dia_de_prueba` en el
   editor SQL~~ — corrida el 22-10-2026, la consulta de `pg_proc` dio `true`.
2. ~~**Paso 7**: mandarle a `pxeclt@gmail.com` el enlace por WhatsApp desde
   `/admin/equipo`~~ — mandado el 22-10-2026; falta que cree su cuenta.
3. ~~Decir **de quién es la cuenta para transferir**~~ — de la empresa
   (22-10-2026): puede seguir leyéndose sin sesión.
4. ~~Confirmar **la regla nueva del día de prueba pagado y cancelado
   tarde**~~ — confirmada el 22-10-2026: "se sigue la política", o sea el
   cargo de $5.000 y se devuelve el resto. Si algún día cambia, se revierte
   en `aDevolverAlCancelar`, su gemela en SQL y el texto de
   `components/shared/politicas-dia-de-prueba.tsx`.
5. **Desconectar `lapatoteca-app` del repo en Vercel** (paso 10 de "Lo que
   falta hacer afuera"). La dueña lo pidió; una sesión no ve Vercel.
6. ~~**El fichaje con ubicación** (26-10) está en `pruebas`~~ — publicado
   el 30-11-2026 con su migración corrida. Sigue faltando el punto exacto
   de la casa (paso 12).
7. ~~**Cambiar la plantilla del correo de "olvidé mi contraseña"**~~ —
   cambiada el 30-11-2026 (lo dijo la dueña). Falta probarla abriendo el
   correo en un teléfono.

**Lo que sigue en código**, sugerido y sin empezar:

- ~~**La tienda no funciona en la nube**: la orden nace "pagada" con un webpay
  que no existe y la base rechaza el cobro~~ — arreglado el 6-11 con
  `comprar_en_tienda` (`lo_que_el_dueno_no_se_salta`, corrida el 11-11): la
  orden y su cobro nacen pendientes y el precio lo pone la vitrina.
- ~~**El tablero cuenta lo devuelto como ingreso.**~~ — arreglado el
  16-12 con `cuentaComoIngreso`: los `reembolsado` no suman, y se revisó
  que la cobranza y la cuenta del día 1 no dependían de eso.
- Las **decisiones de producto abiertas** de abajo.

**Cómo retomar**: traer `main` y `pruebas`, correr `npm test`, leer esta
sección y "Lo que falta hacer afuera", y preguntarle a la dueña cuáles de
los pasos de arriba ya hizo.

#### Lo que falta hacer afuera, y lo que falta decidir

Lo que una sesión no puede hacer sola. Se tacha acá cuando se hace.

**Afuera del código** (lo hace la dueña o quien tenga acceso a los paneles):

0. ~~**Producción no se estaba actualizando**~~ — **se destrabó el 22-10 a
   las 11:25 UTC** con un push nuevo a `main` (`7d70919`): Vercel lo publicó
   en menos de un minuto y el sitio pasó a servir el código del último
   commit, verificado desde afuera con los textos de `fb4c702` ("Todavía
   estás a tiempo, así que te devolvemos lo que pagaste."). **La causa no se
   confirmó**, y por eso queda anotado cómo se ve y qué mirar si vuelve.

   Cómo se vio: entre ~04:46 y 11:24 UTC ningún push a `main` se publicó.
   El JS de producción tenía `agendar_dia_con_plan` (entró con `850720c`,
   03:34 UTC) y no la marca del selector, `usuarioId: idDeStaff(nombre)`
   (entró con `cc1dc5e`, 04:46 UTC), y la portada llevaba en el edge desde
   las 03:53 UTC. El código no era: la vista previa de una rama con ese
   mismo código compilaba, y `build` local en verde.

   **La hipótesis que mejor calza** es el tope de **100 publicaciones al
   día** de Vercel Hobby: cada push publica **dos veces**, porque los dos
   proyectos (`lapatoteca` y el viejo `lapatoteca-app`) siguen conectados
   al repo, y con tres sesiones a la vez hubo 82 commits en 24 horas entre
   todas las ramas. El tope es por ventana móvil, así que horas después
   vuelve a haber cupo — que es justo lo que pasó. Al pasarlo, el estado
   del commit en GitHub dice "Resource is limited - try again in X hours
   (more than 100, code: api-deployments-free-per-day)" y el sitio no
   avisa nada. **Desconectar `lapatoteca-app` del repo** corta el gasto a
   la mitad y de todas formas está por borrarse.

   Si vuelve a pasar, en `https://vercel.com/rivano1/lapatoteca/deployments`
   (el equipo es `rivano1`, sacado del comentario del bot de Vercel en el
   PR #6):

   1. ¿Existe una publicación del último commit de `main`? ¿Ready, Error,
      Canceled? Si no existe o falló, el estado dice por qué.
   2. **Settings → Git → Production Branch** tiene que decir `main`, y
      **Settings → Domains** apuntar a *Production*, no a una publicación
      puntual.
   3. Que la pantalla sea la de **`lapatoteca`** y no la de
      `lapatoteca-app` (ver "Dónde vive cada cosa").

   Las vistas previas (`lapatoteca-git-<rama>-rivano1.vercel.app`) piden
   login de Vercel, así que desde afuera no se ve qué sirven: lo único
   que una sesión puede mirar es el dominio de producción. **Atajo**: el
   menú "..." de una publicación lista tiene *Promote to Production*.

1. ~~Correr en Supabase `20261022150000_cambios_de_agenda` y
   `20261022160000_planes_y_dia_de_prueba`~~ — hecho el 22-10-2026,
   verificado desde afuera.
2. ~~Ordenar lo que dejaron a medias los bugs que arreglan~~ — hecho el
   22-10-2026. Después, ese mismo día, se borró la cuenta de prueba
   (`garbarian5@gmail.com`, con Emma) y todo lo suyo para partir de cero
   (ver "Borrar un cliente de prueba"). Se confirmaron en la base los 6 disparadores nuevos. El único
   día de prueba cancelado a medias era el de **Emma** (cuenta de prueba de
   la dueña): volvió a `pendiente` y su cobro quedó reembolsado en $0. No
   había planes sin cobro. Si vuelve a aparecer algo así, las consultas son:
   - días de prueba a medias: `select f.id, f.nombre, e.id as estadia from
     perros f join estadias_jardin e on e.perro_id = f.id and e.origen =
     'dia_de_prueba' where f.dia_de_prueba->>'estado' = 'agendado' and
     e.estado = 'cancelada' and not exists (select 1 from estadias_jardin v
     where v.perro_id = f.id and v.origen = 'dia_de_prueba' and v.estado <>
     'cancelada');` — se arreglan devolviendo el perro a
     `{"estado": "pendiente"}` y dejando el cobro reembolsado en cero si
     avisó a tiempo, o en $5.000 si no.
   - planes sin cobro: `select p.* from planes p left join pagos g on
     g.referencia_id = p.id and g.concepto = 'plan' where g.id is null;`.
3. ~~Cargar `SUPABASE_SERVICE_ROLE_KEY` en Vercel~~ — **decidido no
   cargarla** (22-10-2026): las invitaciones al equipo van por WhatsApp.
   Los cuidados por si algún día se carga están en "Dónde vive cada cosa".
4. ~~Revisar en Supabase → Authentication → URL Configuration~~ —
   **revisado el 22-10-2026**: Site URL `https://lapatoteca.cl` (sirve: Vercel la manda a
   `www` conservando el enlace) y solo las dos Redirect URLs de abajo, sin
   `vercel.app`. La prueba de "olvidé mi contraseña" destapó un error de la
   pantalla de contraseña nueva, que se arregló y se volvió a probar con
   éxito el mismo día (ver "Olvidé mi contraseña: la sesión tiene que ser la
   del enlace"). **Hecho.**
   - **Site URL** = `https://www.lapatoteca.cl`. Es adonde vuelve el correo
     de **confirmación** al registrarse; Supabase trae `localhost:3000` por
     defecto, y con eso el enlace no abre.
   - **Redirect URLs** con `https://www.lapatoteca.cl/**` y
     `https://lapatoteca.cl/**`, **y nada de `*.vercel.app`**. Sin las dos
     primeras **"olvidé mi contraseña"** deja a la persona en la portada en
     vez de `/ingresar/clave`, y no puede elegir una nueva.

     Una versión anterior de este archivo pedía también
     `https://*.vercel.app/**`, y **es un agujero**: ese comodín acepta
     cualquier sitio publicado en Vercel, también el de un atacante. Con la
     llave pública —que está en la página— pide "olvidé mi contraseña" para
     el correo de un cliente con su sitio como destino; al cliente le llega
     un correo legítimo de La Patoteca y, si lo abre, el enlace con el que
     se toma la cuenta termina en manos del atacante. Acotarlo a
     `*-<equipo>.vercel.app` no lo cierra del todo: un proyecto ajeno puede
     llamarse igual. Si está, se borra. Lo único que se pierde es probar
     "olvidé mi contraseña" desde una vista previa; entrar con contraseña
     ahí funciona igual, porque no usa la dirección de vuelta.
5. ~~Confirmar que el **tope de correos por hora** de Supabase se subió en
   Authentication → Rate Limits~~ — **revisado el 22-10-2026: está en 100
   por hora**, de sobra para el volumen de la casa (ver más arriba: Resend
   solo no lo sube).
   Cada cliente nuevo recibe un correo de confirmación: con el tope bajo,
   un día con varias altas deja a alguien sin poder crear su cuenta.
6. ~~En `/admin/configuracion`: cargar el WhatsApp de la casa y la cuenta
   para transferir~~ — hecho el 22-10-2026, verificado desde afuera. Queda
   decidir si los datos de pago siguen visibles sin sesión (ver "Lo que vive
   en la base y se edita desde la app").
7. ~~Mandarle a `pxeclt@gmail.com` el enlace por WhatsApp desde
   `/admin/equipo`~~ — **mandado el 22-10-2026** (lo dijo la dueña). Falta
   que esa persona cree su cuenta en `/crear-cuenta/equipo` con ese mismo
   correo: ahí escribe su nombre, que es con el que firma los reportes, y
   queda con el rol de la invitación. **Sin confirmar** que ya la creó: se
   ve en `/admin/equipo`, donde la invitación pasa a usada.
8. Probar en la vista previa de `pruebas` **del proyecto `lapatoteca`** —no
   en `lapatoteca-app-git-pruebas-…`, que es el proyecto viejo— y recién
   entonces pasar `pruebas` a `main`.
9. ~~Correr en Supabase `20261022170000_devolver_el_dia_de_prueba`~~ —
   **corrida el 22-10-2026** por la dueña, y la consulta de `pg_proc` dio
   `true`. Desde ahí, un día de prueba ya pagado y cancelado a tiempo
   aparece en "Por devolver". Como la función ya existía, el truco del
   `401` no distingue la versión: si hay que volver a comprobarlo, es
   con `select prosrc like '%a_devolver%' from pg_proc where
   proname = 'cancelar_dia_de_prueba';`, que tiene que dar `true`.
10. **Desconectar el proyecto viejo `lapatoteca-app` del repo.** Lo pidió
    la dueña el 22-10-2026. Cada push se publica dos veces —una en cada
    proyecto— y es la sospecha principal de por qué producción dejó de
    publicarse esa noche (ver el paso 0). Se hace en
    `https://vercel.com/rivano1/lapatoteca-app/settings/git` →
    **Disconnect**. Desconectar no borra el proyecto ni
    `lapatoteca-apppruebas.vercel.app`: solo deja de publicar con cada push.
    Borrarlo entero es Settings → General → Delete Project, al final.
    **Sin confirmar** que se hizo: desde afuera se ve cuando el bot de
    Vercel deja de nombrar a `lapatoteca-app` en los PR.
11. ~~**Correr `20261026120000_ubicacion_del_fichaje` en Supabase ANTES de
    pasar a `main` el fichaje con ubicación.**~~ — **corrida el
    30-11-2026** y verificada desde afuera; el código se publicó después,
    el mismo día. Lo que sigue queda como receta. Con el código nuevo y sin las
    columnas, fichar falla. Agrega dos columnas y nada más, así que correrla
    antes no le hace nada a lo publicado. Se confirma desde afuera con el
    truco de la columna: `GET /rest/v1/turnos?select=entrada_ubicacion&limit=1`
    tiene que dar `401` y no `400` (ver "Saber si una migración ya corrió,
    desde afuera").
12. **El punto exacto de la casa.** `NEGOCIO.ubicacion` es la esquina de
    Diagonal Oriente con Manuel Montt, aproximada; para decir si alguien
    fichó en la casa tiene que ser la puerta. La dueña lo saca de Google
    Maps dejando apretado sobre la casa: aparecen dos números
    (`-33.44…, -70.61…`). Hasta que se corrija, un fichaje en la casa puede
    salir "a 200 m de la casa".

13. ~~**Cambiar la plantilla del correo de "olvidé mi contraseña"**~~ —
    **cambiada el 30-11-2026** (lo dijo la dueña), **sin verificar**: falta
    pedirla en el computador y abrir el correo en el teléfono. Lo que sigue
    queda como receta, por si hay que rehacerla. Se cambia en Supabase
    → Authentication → Emails → *Reset Password*. Es lo que hace que el
    enlace funcione abriéndolo desde el correo del celular (ver "Y el enlace
    tiene que servir donde se abra"). El código ya acepta los dos formatos,
    así que esto se puede hacer en cualquier momento y nada se rompe
    mientras tanto — lo único es que hasta que se cambie sigue fallando como
    el 26-10.

    El cuerpo, entero:

    ```html
    <h2>Elige una contraseña nueva</h2>
    <p>
      Toca el botón y escribe tu contraseña nueva. El enlace dura un rato y
      sirve una sola vez.
    </p>
    <p>
      <a href="{{ .SiteURL }}/ingresar/clave?token_hash={{ .TokenHash }}&type=recovery">
        Elegir contraseña nueva
      </a>
    </p>
    <p>Si no pediste esto, puedes ignorar el correo.</p>
    ```

    Dos cosas que no se pueden cambiar sin romperlo: `type=recovery` —la
    pantalla no acepta otro tipo— y que apunte a `/ingresar/clave`. `.SiteURL`
    es `https://lapatoteca.cl`, que Vercel manda a `www` conservando la ruta
    y la consulta.

    Con este formato el enlace va **directo a la app**, no pasa por el
    `/auth/v1/verify` de Supabase, así que las Redirect URLs dejan de
    importar para este correo. Se prueba pidiendo "olvidé mi contraseña" en
    el computador y abriendo el correo en el teléfono: antes decía que el
    enlace no servía, ahora tiene que dejar escribir la contraseña.
14. ~~**Correr `20261106120000_lo_que_el_dueno_no_se_salta` en el editor
    SQL**~~ — corrida el 11-11-2026 y verificada desde afuera con los
    cinco parámetros (con uno solo da `404` aunque exista). Falta probar desde el portal un
    día de jardín, una reserva de hotel y una compra: las tres tienen que
    quedar pendientes en `/admin/pagos`.

15. ~~**Correr `20261216120000_tareas_diarias` en el editor SQL, ANTES de
    publicar las tareas diarias.**~~ — **corrida el 16-12-2026** y
    verificada desde afuera; el código se publicó después, el mismo día.
    Lo que sigue queda como receta. Crea dos tablas y no toca nada de lo
    publicado, así que correrla antes no le hace nada a producción. Se
    confirma desde afuera con
    `GET /rest/v1/tareas_diarias?select=cada_semanas&limit=1`: `401` es
    que existe, `404` que no. Después de publicar, en `/admin/tareas` se
    cargan las sugeridas y se ajustan los días y las horas a la casa.

16. ~~**Correr `20261216130000_registros_de_comidas` en el editor SQL,
    ANTES de publicar el marcado de comidas.**~~ — **corrida el
    16-12-2026** y verificada desde afuera. Lo que sigue queda como
    receta. Crea una tabla y no toca nada de lo publicado, así que
    correrla antes no le hace nada a producción. Se confirma desde afuera
    con `GET /rest/v1/registros_de_comidas?select=fraccion&limit=1`: `401`
    es que existe, `404` que no.

17. ~~**Correr `20261225120000_admision_sin_excepciones` en el editor
    SQL.**~~ — **corrida el 25-12-2026**, después de publicar su código, y
    confirmada por la dueña (la consulta dio 1). Lo que sigue queda como
    receta. Iba DESPUÉS de publicar su código, al revés que las últimas. Se
    confirma con
    `select count(*) from pg_trigger where tgname = 'solo_se_inscribe_lo_que_se_recibe';`,
    que tiene que dar 1. Y antes de publicar conviene mirar a quién deja
    sin poder reservar:
    `select nombre, peso_kg, sexo, esterilizado from perros where peso_kg > 20 or (sexo = 'macho' and not esterilizado);`.

**Decisiones de producto abiertas:**

- ~~**La tienda nace pagada**~~ — igualada el 6-11-2026 con
  `lo_que_el_dueno_no_se_salta`: la orden y su cobro nacen pendientes,
  el precio lo pone la vitrina y la compra pasa por `comprar_en_tienda`.
  Falta que la dueña lo vea: la pantalla de pagos ya la lista como cualquier
  cobro, y el aviso de la tienda dice "quedó pendiente de pago".
- **El sexo quedó fijo para el dueño**, igual que la castración, porque
  decide si a un macho se le exige. Lo decidió una sesión; falta que la dueña
  lo confirme.
- ~~**Un macho sin castrar sigue sin poder crear la cuenta**, mientras que el
  sobrepeso sí la deja crear y espera la habilitación. ¿Debería conversarse
  igual que el peso?~~ — resuelto por la dueña el 25-12-2026, al revés:
  ninguno de los dos tiene excepción.
- **Fotos de productos**: el modelo tiene `imagenUrl`, pero ni el admin ni
  la tienda la usan.
- ~~**Cancelar tarde un día de prueba ya pagado devuelve el resto**~~ —
  confirmado por la dueña el 22-10: la casa se queda con los $5.000 del
  cargo y devuelve el resto.

#### Varias sesiones a la vez

Cada sesión en la nube tiene su propia copia del repo y su propia
conversación; entre ellas solo se ven a través de GitHub. Por eso: traer
`main` y `pruebas` **al empezar y antes de subir**, subir apenas algo
termina, y anotar acá lo que cambie afuera del código (Vercel, Supabase,
Google). Otra sesión no se va a enterar de otra manera.

El 21 y 22 de octubre trabajaron **tres sesiones a la vez** y cada una de
estas reglas sale de algo que pasó:

- **`pruebas` se mueve mientras uno trabaja.** Justo antes de abrir el PR se
  vuelve a traer, y si avanzó se fusiona en la rama propia y se corre de
  nuevo `build`, `lint` y `test`. Los turnos entraron mientras se hacía el
  correo de invitación y chocaron en `/admin/equipo`: se resolvió dejando las
  pestañas de una y el contenido de la otra, no eligiendo un lado.
- **Las marcas de tiempo de las migraciones no se pueden repetir.** El CLI de
  Supabase las lee como número de versión y dos iguales lo hacen fallar. Dos
  sesiones eligieron `20261021120000` por separado. Después de traer, se mira
  la última y se usa una posterior.
- **Una regla cambiada en una rama rompe tests de otra.** El peso dejó de
  bloquear el alta en una sesión, y un test de la otra que usaba un perro de
  30 kg para probar "la ficha se revisa antes" quedó en rojo al juntarlas.
  Por eso los tests se corren **después** de fusionar, no solo antes.
- **Dos sesiones escribiendo la misma parte de este archivo se juntan, no se
  pisan.** Pasó con el correo: una escribió la invitación y otra la
  confirmación con Resend, y quedaron las dos.
- **Si algo entra directo a `main`, se trae a `pruebas` apenas se vea.** Pasó
  con el día de prueba en palabras: mientras más tiempo divergen, más difícil
  es saber qué hay en producción.
- **Lo que una sesión no puede verificar se escribe "sin confirmar", nunca
  como hecho.** Ninguna ve Vercel ni Supabase. Y al terminar, a la dueña se
  le dice qué pasos le tocan a ella: van en "Lo que falta hacer afuera".

#### Lo que entró después de las 5 etapas

Para que una sesión nueva sepa qué existe sin leer el historial entero. Cada
tema tiene su explicación más arriba en este archivo.

- **La nube**: repositorio sobre Supabase detrás de `NEXT_PUBLIC_ORIGEN_DATOS`,
  login real con correo y contraseña, puertas en el servidor (`proxy.ts`), el
  alta que crea la cuenta de acceso, y la app con la base vacía.
- **El equipo**: alta del personal por invitación, el correo de invitación
  que sale de verdad (PR #4 y #5), y la planilla de turnos con el fichaje
  desde `/staff`. Después se le agregó la **vista de grilla** —una columna
  por turno, una fila por media hora— al lado de la vista por día, y que
  Administración también se pueda asignar a un turno.
- **El día de prueba, de punta a punta** (22-10): la tarjeta de `/admin`
  muestra los que VIENEN además de los que esperan veredicto —antes uno
  recién agendado no aparecía en ningún lado—, y el ingreso sin reserva ya
  no deja entrar a un perro que todavía no es cliente.
- **El alta y la ficha** (PR #1): sexo y castración fijos para el dueño, el
  sobrepeso que se conversa y Administración habilita, el antiparasitario
  vencido que avisa, el día de prueba que dice qué falta antes de elegir hora,
  la dirección con sugerencias de Google, el ojo de la contraseña y la foto
  que no se deforma.
- **La plata** (PR #2): cómo pagar dicho donde se paga, con los datos de
  transferencia editables, y el hotel por confirmar hasta que llega el abono.
- **La tienda** (PR #3): editar y agregar productos desde el admin, que se
  ocultan en vez de borrarse.
- **El día de prueba en palabras**: "el próximo jueves 29 de octubre a las
  09:00", y en verde en Mi cuenta.
- **Lo agendado se cambia en la base** (22-10): cancelar y mover el día de
  prueba, cancelar el día de jardín, comprar y usar un plan y agendar el día
  de prueba pasan por funciones de Supabase, con disparadores que no dejan
  al dueño tocar cobros, planes ni su propio veredicto (ver "Cancelar sin
  poder tocar el cobro" y "El saldo del plan y el día de prueba").
- **"Olvidé mi contraseña"** cambia la de la cuenta del enlace y no la que
  estaba abierta en el navegador (22-10), y el enlace **sirve abriéndolo
  donde sea** —también en el navegador interno del correo, que es donde más
  se abre— con el formato `token_hash` (26-10). Publicado el 30-11, con la
  plantilla del correo ya cambiada en Supabase; falta probarlo con un
  teléfono.
- **Lo pagado del día de prueba se devuelve** al cancelar (22-10): aparece en
  "Por devolver", y la pantalla pide la cuenta antes de confirmar, con el
  mismo formulario que el día de jardín.
- **El que ya era cliente no hace día de prueba** (22-10): Administración
  lo aprueba sin que venga y sin cobrarle, desde el tablero o la ficha del
  cliente (ver "Y el que ya era cliente no lo hace").
- **El fichaje guarda dónde se hizo** (26-10): la planilla dice "en la
  casa" o "a 3 km de la casa", y sin ubicación se ficha igual (ver "Dónde
  se fichó"). Publicado el 30-11, con su migración corrida.
- **Lo que el dueño no se salta** (6-11, corrida el 11-11): agendar un día
  suelto, reservar hotel y comprar en la tienda pasan por funciones de la
  base, que calculan el precio, revisan la admisión y cuentan el cupo bajo
  candado. La tienda nace pendiente, como todo lo demás.
- **Los servicios se piden, no se compran** (6-11): baño, paseos y
  traslados nacen por confirmar y sin cobro; Administración les pone el
  valor desde "Servicios por confirmar". Con carrito y la tabla del afiche.
- **El hotel como el folleto** (11-11): sin el 10% por plan de jardín, los
  paseos con la promo de tres, la tabla del folleto antes de elegir fechas y
  un contador de paseos con menos y más a la vista. Las promociones de los
  precios de referencia van en ámbar.
- **La demo** (11-11): `prueba/demo`, la app de `main` con datos de
  mentira. Al día con `main` desde el 30-11.
- **El veredicto del día de prueba mira si el perro vino** (30-11): el día
  de hoy entra a la cola cuando se marca la salida, vale la última jornada
  que no se canceló, y "no llegó" se marca desde la misma fila (ver "Y
  alguien tiene que cerrarlo").
- **Comprado no es activado** (30-11): el plan de jardín nace por
  confirmar y se activa cuando Administración marca el cobro pagado (ver
  "Planes de jardín").
- **El tablero de seguimiento** (30-11): un artifact con el resumen, la
  matriz de roles por páginas y cada ítem con su estado y su prioridad
  (ver "El tablero de seguimiento").
- **La demo con 10 clientes de prueba** (03-12): un caso distinto en cada
  uno, con la línea de qué probar en el selector de ingreso, y `/admin/datos`
  que deja elegir entre esos casos y los 60 días de historia (ver sección 9).
  Publicada el 16-12.
- **El cobro del jardín y del hotel, al día con la hora real** (2 y 3-12,
  publicado el 16-12): el día sin reserva y el retiro tarde se cobran por
  separado, corregir la llegada vuelve a cotizar y no reabre la jornada,
  el recargo por llegar después de las 21:00 es su propia cola en Pagos,
  y el saldo de hotel se calcula contra el abono que se cobró (ver "Quién
  cobra, y cuándo" y "Llegar fuera del horario de atención").

- **Las tareas diarias** (16-12): la pestaña Tareas del cuidador, con la
  lista del día y sus horas recomendadas, y `/admin/tareas` para definirlas
  por día de la semana y periodicidad (ver "Las tareas diarias").
  Publicado el 16-12, con su migración corrida.
- **El retiro tarde con la regla del 11-11** (16-12): con plan, $500 cada
  media hora entre las 19:00 y las 21:00; pasadas las 21:00, $5.000 para
  todos; sin gracia (ver "Jardín"). Publicado el 16-12.
- **Las comidas del día** (16-12): qué hay que servirle a cada perro que
  está en la casa, comida por comida, desde una tarjeta de Hoy, y marcar
  si comió, si comió una parte o si queda pendiente como tarea (ver "Las
  comidas del día"). Publicado el 16-12, con su migración corrida.

## 6. Comandos

```
npm run dev        # servidor de desarrollo
npm run build      # build de producción (incluye typecheck)
npm run lint
npm test           # reglas de negocio, seed y repositorio
npm run test:watch
npm run typecheck
```

## 7. Orden de construcción

1. ~~**Base + reglas + datos mock**~~ — hecho: config, types, `rules/` con
   tests, repositorio y seed.
2. ~~**App staff**~~ — hecho: Hoy con ocupación por franja, check-in/out de un
   toque, reportes por WhatsApp e incidentes. Incluye la capa de
   integraciones.
3. ~~**Backoffice admin**~~ — hecho: KPIs, calendario de ocupación, clientes
   y perros con alertas, cobranza con la cuenta del día 1, planes e
   inventario.
4. ~~**Portal cliente**~~ — hecho: landing con precios de config, reserva de
   hotel y jardín con precio en vivo, compra de planes, servicios spot,
   tienda con carrito y la cuenta con perros, planes, reservas y reportes.
5. ~~**PWA** + pulido~~ — hecho: manifest, service worker con pantalla sin
   conexión, aviso de instalación y la pantalla de datos del backoffice
   (respaldo, restauración y reinicio del seed).
6. ~~**A producción**~~ — hecho: la base en Supabase con RLS probado, login
   real con correo y contraseña, puertas en el servidor (`proxy.ts`), el
   repositorio y la identidad detrás del mismo interruptor
   (`NEXT_PUBLIC_ORIGEN_DATOS`), correo saliente por Resend, dominio
   `lapatoteca.cl` en Vercel, y la planilla de turnos con el veredicto del
   día de prueba. El prototipo con datos del navegador **no se retiró**:
   sigue siendo el modo de desarrollo y de demo.

## 8. Del folleto

Las reglas y los precios están **alineados al folleto de agosto 2026**, y todos
los valores viven en `lib/config/precios.ts` y `lib/config/negocio.ts` para
poder cambiarlos sin tocar reglas ni pantallas.

Datos del folleto que sirven para la landing de la etapa 4:

- Ubicación: Providencia, cerca de Av. Diagonal Oriente con Manuel Montt.
- Horario de atención (entregas y retiros): L-V 07:00-21:00, sáb-dom
  08:30-21:00. La casa funciona 24/7 pero fuera de ese horario no se entrega
  ni se retira. Ojo: es distinto del horario del **jardín** (7:00-19:00), que
  es el que define el recargo.
- Reportes: 2 a 3 al día, en las ventanas 8:00-10:30, 13:00-15:00 y
  18:00-19:30 (`NEGOCIO.reportes.ventanas`). Todavía no están aplicadas en la
  pantalla de reportes.
- Traslados cubren parte de Vitacura, Las Condes, La Reina, Peñalolén,
  Providencia, Ñuñoa y Macul.
- Urgencias: MediVet, Miguel Claro 2116, Ñuñoa.
- No se aceptan perros con ansiedad por separación severa, ladrido excesivo,
  agresividad, miedo excesivo, tendencia a escaparse o juego brusco.

## 9. Datos mock

Dos escenarios, los dos **deterministas** y anclados a hoy. Se elige cuál al
reiniciar, en `/admin/datos`.

**Los casos** (`lib/data/seed-casos.ts`, 03-12-2026) es con lo que parte el
prototipo y la demo: 1 admin, los 4 cuidadores del selector y **10 clientes
escritos a mano**, cada uno con una situación distinta. Lo pidió la dueña
para probar la app de punta a punta sin buscar entre 40 clientes cuál tiene
qué. Cada cliente trae una línea (`casos`, en el mismo set de datos) que el
selector de ingreso muestra debajo de su nombre.

| Cliente | Lo que prueba |
|---|---|
| Camila Rojas | Pase libre con suscripción, Rocco en la casa hoy marcado tarde, hotel mañana, traslado, vacuna por vencer, un retiro tarde ya perdonado, dos incidentes |
| Matías Soto | Dos perros (el segundo con 20%), en el hotel ahora, un saldo de hotel por emitir, una estadía de ocho noches con paseos |
| Valentina Muñoz | Hotel por confirmar (falta el abono), compra sin pagar, Kira de cumpleaños, Coco con antirrábica y antiparasitario vencidos |
| Josefa Pérez | Días sueltos, un recargo por decidir, un día cancelado que hay que devolverle (con su cuenta), un baño por confirmar, un WhatsApp que falló |
| Benjamín Díaz | Plan por confirmar, un ingreso sin reserva sin cobrar, paseos por cobrar, Tobi sin registro de desparasitación, Ramón macho sin castrar (se inscribió de cachorro, antes del 25-12: hoy no puede agendar) |
| Vicente Contreras | Dos días de prueba que ya pasaron: uno por aprobar y uno al que nadie marcó la llegada ("No llegó") |
| Antonia Silva | Dos días de prueba que vienen, uno pagado y otro pendiente |
| Martín Fuentes | Un día de prueba hoy, con el perro en la casa, y un perro recién aprobado sin reservas |
| Florencia Araya | Un día de prueba rechazado y Zeus, que subió a 24 kg en su ficha: pasa del peso y no puede agendar, sin excepción |
| Isidora Tapia | La que ya era clienta: aprobada sin día de prueba |

**Y un undécimo que no existe todavía: el cliente nuevo** (16-12, lo pidió
la dueña para probar el alta). El selector de ingreso tiene arriba "Soy
nuevo: crear mi cuenta" y, en la lista de cuentas de prueba, la fila
"Cliente nuevo": las dos llevan a `/crear-cuenta`. El alta ya estaba en el
selector, pero como un botón adentro de "Soy cliente", y quien abría la
demo para probarla no la encontraba. En la demo el alta no pide contraseña
ni correo de confirmación, sí la foto del perro y la del carnet, y termina
con la sesión abierta en `/dia-de-prueba`. La cuenta creada queda en la
lista con "Cuenta creada en esta demo", para volver a entrar con ella; por
eso en este escenario la lista muestra a todos y no solo a doce. No es un
dato del seed —`seed-casos.test.ts` no lo cubre—: se recorrió en el
navegador.

Hay planilla de turnos de tres días atrás a tres adelante, con un atraso, un
fichaje sin ubicación, otro lejos de la casa y una tarde sin nadie. Y las
tareas diarias sugeridas, ya cargadas y sin marcar (ver "Las tareas
diarias").

`seed-casos.test.ts` verifica que **cada caso aparezca en la cola o la
pantalla que lo atiende**, y lo regenera para cada día de un mes entero y para
las fechas que rompieron una versión anterior. Si una regla cambia y un caso
deja de mostrarse, ese test se pone rojo: el caso hay que moverlo, no borrar
la verificación. Tres trampas que aparecieron así:

- **Febrero.** "Un mes" de antiparasitario desde febrero son 28 días: un
  perro que venía con todo al día quedaba viniendo con él vencido.
- **El último día hábil.** El pase libre de Rocco se gasta entero; eso es la
  regla, no un error del seed.
- **Años justos.** Un perro nacido hace exactamente 36 meses cumple hoy, y
  salía de cumpleaños junto a Kira.

**La historia** (`lib/data/seed.ts`): ~40 clientes, ~50 perros, 60 días.
Es para mirar el tablero, el calendario y los gráficos con volumen, y es la
que usan los tests del resto de la app. Los volúmenes respetan los patrones
reales del negocio (ver sección 1): jardín fuerte entre semana y flojo el fin
de semana, hotel al revés.

Un navegador que ya tenía datos se queda con los suyos hasta que se reinicie:
los datos nunca se regeneran solos.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
