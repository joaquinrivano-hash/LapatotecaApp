import { describe, expect, it } from "vitest";
import { instanteEnHora } from "@/lib/utils/fecha";
import type { RegistroDeTareaDiaria, TareaDiaria } from "@/lib/types";
import {
  describirCuando,
  describirDias,
  describirPeriodicidad,
  lunesDe,
  ordenarDatosDeTarea,
  proximaVez,
  resumenDelDia,
  revisarTareaDiaria,
  tareasDelDia,
  tocaEseDia,
} from "./tareas-diarias";

// El 14 de diciembre de 2026 es lunes.
const LUNES = "2026-12-14";
const MARTES = "2026-12-15";
const MIERCOLES = "2026-12-16";
const VIERNES = "2026-12-18";
const DOMINGO = "2026-12-20";
const en = (hora: string, dia = MIERCOLES) => instanteEnHora(dia, hora);

function tarea(cambios: Partial<TareaDiaria> = {}): TareaDiaria {
  return {
    id: "t1",
    titulo: "Desayuno",
    diasDeLaSemana: [0, 1, 2, 3, 4, 5, 6],
    horasRecomendadas: ["08:00"],
    cadaSemanas: 1,
    desde: LUNES,
    activa: true,
    orden: 1,
    creadaEn: en("10:00", LUNES),
    ...cambios,
  };
}

function hecha(
  tareaId: string,
  hora: string,
  cambios: Partial<RegistroDeTareaDiaria> = {},
): RegistroDeTareaDiaria {
  return {
    id: `r-${tareaId}-${hora}`,
    tareaId,
    fecha: MIERCOLES,
    hora,
    estado: "hecha",
    autorStaff: "Flo",
    marcadoEn: en("08:10"),
    ...cambios,
  };
}

describe("tocaEseDia", () => {
  it("toca los días de la semana que tiene marcados", () => {
    const patio = tarea({ diasDeLaSemana: [2] });
    expect(tocaEseDia(patio, MARTES)).toBe(true);
    expect(tocaEseDia(patio, MIERCOLES)).toBe(false);
  });

  it("el domingo es el 0", () => {
    const delDomingo = tarea({ diasDeLaSemana: [0] });
    expect(tocaEseDia(delDomingo, DOMINGO)).toBe(true);
    expect(tocaEseDia(delDomingo, LUNES)).toBe(false);
  });

  it("antes de su fecha de inicio no toca", () => {
    const nueva = tarea({ desde: MIERCOLES });
    expect(tocaEseDia(nueva, MARTES)).toBe(false);
    expect(tocaEseDia(nueva, MIERCOLES)).toBe(true);
  });

  it("archivada no toca nunca", () => {
    expect(tocaEseDia(tarea({ activa: false }), MIERCOLES)).toBe(false);
  });

  it("cada dos semanas: toca la semana de inicio y se salta la siguiente", () => {
    const camas = tarea({ diasDeLaSemana: [5], cadaSemanas: 2 });
    expect(tocaEseDia(camas, "2026-12-18")).toBe(true);
    expect(tocaEseDia(camas, "2026-12-25")).toBe(false);
    expect(tocaEseDia(camas, "2027-01-01")).toBe(true);
  });

  it("la periodicidad se cuenta por semanas del calendario, no por días", () => {
    // Creada un miércoles, martes y viernes, cada dos semanas: el viernes de
    // ESTA semana sí, y el martes y el viernes de la subsiguiente. Contando
    // días desde el miércoles, el martes caería en la semana equivocada.
    const t = tarea({ diasDeLaSemana: [2, 5], cadaSemanas: 2, desde: MIERCOLES });
    expect(tocaEseDia(t, VIERNES)).toBe(true);
    expect(tocaEseDia(t, "2026-12-22")).toBe(false);
    expect(tocaEseDia(t, "2026-12-25")).toBe(false);
    expect(tocaEseDia(t, "2026-12-29")).toBe(true);
    expect(tocaEseDia(t, "2027-01-01")).toBe(true);
  });

  it("el domingo cierra la semana: va con el lunes anterior", () => {
    const t = tarea({ diasDeLaSemana: [1, 0], cadaSemanas: 2 });
    expect(tocaEseDia(t, LUNES)).toBe(true);
    expect(tocaEseDia(t, DOMINGO)).toBe(true);
    expect(tocaEseDia(t, "2026-12-21")).toBe(false);
    expect(tocaEseDia(t, "2026-12-27")).toBe(false);
  });

  it("cada cuatro semanas", () => {
    const t = tarea({ diasDeLaSemana: [1], cadaSemanas: 4 });
    expect(tocaEseDia(t, "2026-12-21")).toBe(false);
    expect(tocaEseDia(t, "2027-01-04")).toBe(false);
    expect(tocaEseDia(t, "2027-01-11")).toBe(true);
  });
});

describe("proximaVez", () => {
  it("si toca hoy, es hoy", () => {
    expect(proximaVez(tarea(), MIERCOLES)).toBe(MIERCOLES);
  });

  it("busca el próximo día marcado", () => {
    expect(proximaVez(tarea({ diasDeLaSemana: [5] }), MIERCOLES)).toBe(VIERNES);
  });

  it("respeta la periodicidad", () => {
    const camas = tarea({ diasDeLaSemana: [5], cadaSemanas: 2 });
    expect(proximaVez(camas, "2026-12-19")).toBe("2027-01-01");
  });

  it("no parte antes de su fecha de inicio", () => {
    const futura = tarea({ diasDeLaSemana: [1], desde: "2027-01-04" });
    expect(proximaVez(futura, MIERCOLES)).toBe("2027-01-04");
  });

  it("sin días o archivada, no hay próxima vez", () => {
    expect(proximaVez(tarea({ diasDeLaSemana: [] }), MIERCOLES)).toBeNull();
    expect(proximaVez(tarea({ activa: false }), MIERCOLES)).toBeNull();
  });
});

describe("tareasDelDia", () => {
  const desayuno = tarea();
  const aguas = tarea({
    id: "t2",
    titulo: "Cambiar las aguas",
    horasRecomendadas: ["09:00", "14:00", "19:00"],
    orden: 2,
  });
  const ordenar = tarea({
    id: "t3",
    titulo: "Ordenar la bodega",
    horasRecomendadas: [],
    orden: 3,
  });
  const patio = tarea({ id: "t4", titulo: "Lavar el patio", diasDeLaSemana: [2] });

  it("trae solo las que tocan ese día", () => {
    const dia = tareasDelDia([desayuno, patio], [], MIERCOLES, en("07:00"));
    expect(dia.map((t) => t.tarea.titulo)).toEqual(["Desayuno"]);
  });

  it("una tarea con tres horas son tres filas", () => {
    const dia = tareasDelDia([aguas], [], MIERCOLES, en("07:00"));
    expect(dia.map((t) => t.hora)).toEqual(["09:00", "14:00", "19:00"]);
  });

  it("van por hora, y las que no tienen hora al final", () => {
    const dia = tareasDelDia(
      [ordenar, aguas, desayuno],
      [],
      MIERCOLES,
      en("07:00"),
    );
    expect(dia.map((t) => `${t.hora} ${t.tarea.titulo}`)).toEqual([
      "08:00 Desayuno",
      "09:00 Cambiar las aguas",
      "14:00 Cambiar las aguas",
      "19:00 Cambiar las aguas",
      " Ordenar la bodega",
    ]);
  });

  it("a la misma hora manda el orden de Administración", () => {
    const a = tarea({ id: "a", titulo: "Zeta", orden: 1 });
    const b = tarea({ id: "b", titulo: "Alfa", orden: 2 });
    const dia = tareasDelDia([b, a], [], MIERCOLES, en("07:00"));
    expect(dia.map((t) => t.tarea.titulo)).toEqual(["Zeta", "Alfa"]);
  });

  it("lo marcado queda hecho, con quién y cuándo", () => {
    const dia = tareasDelDia(
      [aguas],
      [hecha("t2", "09:00")],
      MIERCOLES,
      en("10:00"),
    );
    expect(dia[0].estado).toBe("hecha");
    expect(dia[0].registro?.autorStaff).toBe("Flo");
    expect(dia[1].estado).toBe("pendiente");
  });

  it("lo marcado otro día no cuenta para hoy", () => {
    const ayer = hecha("t1", "08:00", { fecha: MARTES });
    const dia = tareasDelDia([desayuno], [ayer], MIERCOLES, en("10:00"));
    expect(dia[0].estado).toBe("pendiente");
  });

  it("desmarcada vuelve a pendiente: vale lo último que se tocó", () => {
    const dia = tareasDelDia(
      [desayuno],
      [
        hecha("t1", "08:00"),
        hecha("t1", "08:00", {
          id: "r2",
          estado: "pendiente",
          marcadoEn: en("08:30"),
        }),
      ],
      MIERCOLES,
      en("09:00"),
    );
    expect(dia[0].estado).toBe("pendiente");
    expect(dia[0].registro).toBeUndefined();
  });

  it("la hora es recomendada: recién pasado el margen se marca como pasada", () => {
    expect(
      tareasDelDia([desayuno], [], MIERCOLES, en("08:30"))[0].pasoSuHora,
    ).toBe(false);
    expect(
      tareasDelDia([desayuno], [], MIERCOLES, en("09:00"))[0].pasoSuHora,
    ).toBe(true);
  });

  it("hecha no está pasada, aunque se haya hecho tarde", () => {
    const tarde = hecha("t1", "08:00", { marcadoEn: en("11:00") });
    const dia = tareasDelDia([desayuno], [tarde], MIERCOLES, en("12:00"));
    expect(dia[0].pasoSuHora).toBe(false);
  });

  it("sin hora nunca está pasada", () => {
    const dia = tareasDelDia([ordenar], [], MIERCOLES, en("23:00"));
    expect(dia[0].pasoSuHora).toBe(false);
  });

  it("mirando un día anterior, lo que quedó sin hacer se ve pasado", () => {
    const dia = tareasDelDia([desayuno], [], MARTES, en("07:00"));
    expect(dia[0].pasoSuHora).toBe(true);
  });
});

describe("resumenDelDia", () => {
  const aguas = tarea({
    id: "t2",
    titulo: "Cambiar las aguas",
    horasRecomendadas: ["09:00", "14:00", "19:00"],
  });

  it("cuenta las hechas y dice cuál sigue", () => {
    const dia = tareasDelDia(
      [aguas],
      [hecha("t2", "09:00")],
      MIERCOLES,
      en("15:00"),
    );
    const resumen = resumenDelDia(dia);
    expect(resumen.total).toBe(3);
    expect(resumen.hechas).toBe(1);
    expect(resumen.siguiente?.hora).toBe("14:00");
    expect(resumen.pasadas).toBe(1);
  });

  it("con todo hecho no sigue nada", () => {
    const dia = tareasDelDia(
      [tarea()],
      [hecha("t1", "08:00")],
      MIERCOLES,
      en("15:00"),
    );
    expect(resumenDelDia(dia)).toMatchObject({
      total: 1,
      hechas: 1,
      siguiente: null,
      pasadas: 0,
    });
  });

  it("un día sin tareas no tiene nada", () => {
    expect(resumenDelDia([])).toMatchObject({ total: 0, hechas: 0 });
  });
});

describe("en palabras", () => {
  it("describe los días como los diría alguien", () => {
    expect(describirDias([0, 1, 2, 3, 4, 5, 6])).toBe("todos los días");
    expect(describirDias([1, 2, 3, 4, 5])).toBe("de lunes a viernes");
    expect(describirDias([0, 6])).toBe("sábados y domingos");
    expect(describirDias([5, 2])).toBe("martes y viernes");
    expect(describirDias([0, 1, 3])).toBe("lunes, miércoles y domingo");
    expect(describirDias([])).toBe("ningún día");
  });

  it("describe la periodicidad", () => {
    expect(describirPeriodicidad(1)).toBe("todas las semanas");
    expect(describirPeriodicidad(2)).toBe("cada 2 semanas");
  });

  it("arma la línea completa, sin decir lo obvio", () => {
    expect(describirCuando(tarea())).toBe("Todos los días · 08:00");
    expect(
      describirCuando(
        tarea({ diasDeLaSemana: [5], cadaSemanas: 2, horasRecomendadas: [] }),
      ),
    ).toBe("Viernes · cada 2 semanas");
  });
});

describe("revisarTareaDiaria", () => {
  const buena = {
    titulo: "Lavar el patio",
    diasDeLaSemana: [2],
    horasRecomendadas: ["10:30"],
    cadaSemanas: 1,
    desde: LUNES,
  };

  it("una tarea bien armada no tiene faltas", () => {
    expect(revisarTareaDiaria(buena)).toEqual([]);
  });

  it("sin hora también está bien: es en algún momento del día", () => {
    expect(revisarTareaDiaria({ ...buena, horasRecomendadas: [] })).toEqual([]);
  });

  it("dice todo lo que falta, no solo lo primero", () => {
    const faltas = revisarTareaDiaria({
      ...buena,
      titulo: "  ",
      diasDeLaSemana: [],
    });
    expect(faltas).toHaveLength(2);
  });

  it("rechaza una hora mal escrita o repetida", () => {
    expect(
      revisarTareaDiaria({ ...buena, horasRecomendadas: ["9:30"] }),
    ).toHaveLength(1);
    expect(
      revisarTareaDiaria({ ...buena, horasRecomendadas: ["25:00"] }),
    ).toHaveLength(1);
    expect(
      revisarTareaDiaria({ ...buena, horasRecomendadas: ["09:00", "09:00"] }),
    ).toHaveLength(1);
  });

  it("rechaza una periodicidad que no es de semanas enteras", () => {
    expect(revisarTareaDiaria({ ...buena, cadaSemanas: 0 })).toHaveLength(1);
    expect(revisarTareaDiaria({ ...buena, cadaSemanas: 1.5 })).toHaveLength(1);
  });

  it("al guardar ordena las horas y saca los espacios", () => {
    expect(
      ordenarDatosDeTarea({
        ...buena,
        titulo: "  Lavar el patio ",
        instrucciones: "   ",
        diasDeLaSemana: [5, 2, 2],
        horasRecomendadas: ["19:00", "09:00"],
      }),
    ).toEqual({
      ...buena,
      instrucciones: undefined,
      diasDeLaSemana: [2, 5],
      horasRecomendadas: ["09:00", "19:00"],
    });
  });
});

describe("lunesDe", () => {
  it("da el lunes de la semana, también para un domingo", () => {
    expect(lunesDe(MIERCOLES)).toBe(LUNES);
    expect(lunesDe(LUNES)).toBe(LUNES);
    expect(lunesDe(DOMINGO)).toBe(LUNES);
    expect(lunesDe("2026-12-21")).toBe("2026-12-21");
  });
});
