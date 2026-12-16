import { describe, expect, it } from "vitest";
import { instanteEnHora } from "@/lib/utils/fecha";
import { calcularRecargoPorLlegada } from "./recargo-llegada";

const en = (hora: string, dia = "2026-12-02") => instanteEnHora(dia, hora);

describe("calcularRecargoPorLlegada", () => {
  it("en horario no hay recargo", () => {
    expect(calcularRecargoPorLlegada(en("09:00"))).toBeNull();
    expect(calcularRecargoPorLlegada(en("18:59"))).toBeNull();
  });

  it("entre el cierre del jardín y las 21:00 tampoco", () => {
    // El perro de las 20:48: paga su día por horas, sin recargo por llegar.
    expect(calcularRecargoPorLlegada(en("19:00"))).toBeNull();
    expect(calcularRecargoPorLlegada(en("20:48"))).toBeNull();
    expect(calcularRecargoPorLlegada(en("20:59"))).toBeNull();
  });

  it("de 21:00 a 22:00 son $5.000", () => {
    expect(calcularRecargoPorLlegada(en("21:00"))).toEqual({
      monto: 5_000,
      tramo: "21:00 a 22:00",
    });
    expect(calcularRecargoPorLlegada(en("21:59"))?.monto).toBe(5_000);
  });

  it("de 22:00 a 23:00 son $8.000", () => {
    expect(calcularRecargoPorLlegada(en("22:00"))?.monto).toBe(8_000);
    expect(calcularRecargoPorLlegada(en("22:59"))?.monto).toBe(8_000);
  });

  it("de 23:00 a medianoche son $12.000", () => {
    expect(calcularRecargoPorLlegada(en("23:00"))).toEqual({
      monto: 12_000,
      tramo: "23:00 a 00:00",
    });
    expect(calcularRecargoPorLlegada(en("23:59"))?.monto).toBe(12_000);
  });

  it("pasada la medianoche no hay tarifa definida, así que no cobra sola", () => {
    expect(calcularRecargoPorLlegada(en("00:00", "2026-12-03"))).toBeNull();
    expect(calcularRecargoPorLlegada(en("06:45", "2026-12-03"))).toBeNull();
  });

  it("la hora es la de Santiago, no la del instante en UTC", () => {
    // 01:30 UTC del día 3 son las 22:30 del día 2 en Santiago.
    expect(calcularRecargoPorLlegada("2026-12-03T01:30:00.000Z")?.monto).toBe(
      8_000,
    );
  });
});
