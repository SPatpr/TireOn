// Vezérlőpult riasztásai: keréken egy, súlyosság szerint (FIX-26)
import { buildDashboardAlerts } from "../lib/dashboardAlerts";

const vehicles = [
  { id: 1, plate_number: "AAA-111", type: "truck", status: "active" },
  { id: 2, plate_number: "POT-909", type: "trailer", status: "active" },
  { id: 3, plate_number: "SRV-001", type: "truck", status: "maintenance" },
];
const t = (vehicle_id, position, current_mm, current_bar, has_damage = false) =>
  ({ vehicle_id, position, current_mm, current_bar, has_damage });

test("rendezés: sérült → profil+nyomás → profil (legkopottabb elöl) → nyomás → szerviz", () => {
  const { alerts, critical, damaged } = buildDashboardAlerts(
    [
      t(1, "FL", 12, 5),          // alacsony nyomás
      t(1, "FR", 3, 9),           // kritikus profil 3 mm
      t(2, "T3_LO", 2.9, 9),      // kritikus profil 2,9 mm (pótkocsi)
      t(1, "RL1", 3, 5),          // mindkettő
      t(1, "RR1", 10, 9, true),   // sérült
      t(1, "RR2", 14, 9),         // rendben
    ],
    vehicles,
  );
  expect(alerts.map((a) => a.title)).toEqual([
    "Sérült abroncs",
    "Kritikus profil és nyomás",
    "Kritikus profilmélység",
    "Kritikus profilmélység",
    "Alacsony nyomás",
    "Szervizben",
  ]);
  expect(alerts[2]).toMatchObject({ plate: "POT-909", positionLabel: "Bal 3. tengely · külső" });
  expect(alerts[0].positionLabel).toBe("Jobb hátsó 1");
  expect(critical).toBe(4);
  expect(damaged).toBe(1);
  // keréken egy riasztás
  expect(new Set(alerts.map((a) => a.id)).size).toBe(alerts.length);
});

test("üres bemenetre üres lista", () => {
  expect(buildDashboardAlerts(null, null)).toEqual({ alerts: [], critical: 0, damaged: 0 });
});
