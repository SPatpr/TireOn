// =============================================================
// AddTruckModal – kötelező rendszám és alvázszám
//
// Rendszám vagy alvázszám nélkül SEMMILYEN jármű nem hozható létre.
// A felület itt állítja meg a mentést (azonnali, mezőnkénti visszajelzés);
// az adatbázis ezen felül a trg_require_vehicle_identity triggerrel is
// kikényszeríti, hogy más úton se lehessen megkerülni.
// =============================================================

import { act, create } from "react-test-renderer";
import { Text, TextInput } from "react-native";

// A fordításokat a kulcsukkal helyettesítjük – így a teszt a logikát
// ellenőrzi, nem a szövegezést
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k) => k }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));

// Az enum-feliratok (constans.js) az i18n modulon át az AsyncStorage-ot
// húzzák be, ami natív modul – a könyvtár hivatalos teszt-mockja pótolja
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

import AddTruckModal from "../components/AddTruckModal";

beforeAll(() => jest.spyOn(console, "error").mockImplementation(() => {}));
afterAll(() => console.error.mockRestore());

function render() {
  const onSave = jest.fn().mockResolvedValue(undefined);
  let tree;
  act(() => {
    tree = create(<AddTruckModal visible onClose={jest.fn()} onSave={onSave} />);
  });
  const root = tree.root;

  // A rendszám és az alvázszám mező a placeholder alapján
  const input = (placeholder) =>
    root.findAll((n) => n.type === TextInput && n.props.placeholder === placeholder)[0];

  const saveButton = root.findAll(
    (n) =>
      typeof n.props?.onPress === "function" &&
      n.findAll((c) => c.type === Text && c.props.children === "fleet.saveVehicle").length > 0,
  )[0];

  const texts = () => root.findAllByType(Text).map((t) => [].concat(t.props.children).join(""));

  return {
    onSave,
    plate: () => input("ABC-123"),
    vin: () => input("fleet.vinPlaceholder"),
    save: async () => {
      await act(async () => {
        await saveButton.props.onPress();
      });
    },
    type: (field, value) => act(() => field.props.onChangeText(value)),
    texts,
  };
}

describe("rendszám és alvázszám nélkül nincs jármű", () => {
  it("üres űrlapnál NEM ment, és mindkét mezőnél jelzi a hibát", async () => {
    const m = render();
    await m.save();
    expect(m.onSave).not.toHaveBeenCalled();
    expect(m.texts()).toEqual(expect.arrayContaining(["fleet.plateRequired", "fleet.vinRequired"]));
  });

  it("csak rendszámmal sem ment (az alvázszám is kötelező)", async () => {
    const m = render();
    m.type(m.plate(), "ABC-123");
    await m.save();
    expect(m.onSave).not.toHaveBeenCalled();
    expect(m.texts()).toContain("fleet.vinRequired");
    expect(m.texts()).not.toContain("fleet.plateRequired");
  });

  it("csak alvázszámmal sem ment (a rendszám is kötelező)", async () => {
    const m = render();
    m.type(m.vin(), "WDB9634031L123456");
    await m.save();
    expect(m.onSave).not.toHaveBeenCalled();
    expect(m.texts()).toContain("fleet.plateRequired");
  });

  it("csak szóközökből álló érték sem elég", async () => {
    const m = render();
    m.type(m.plate(), "   ");
    m.type(m.vin(), "   ");
    await m.save();
    expect(m.onSave).not.toHaveBeenCalled();
  });

  it("mindkettővel ment – egységes, nagybetűs alakban", async () => {
    const m = render();
    m.type(m.plate(), "  abc-123 ");
    m.type(m.vin(), " wdb9634031l123456 ");
    await m.save();
    expect(m.onSave).toHaveBeenCalledTimes(1);
    expect(m.onSave.mock.calls[0][0]).toEqual(
      expect.objectContaining({ plate_number: "ABC-123", vin_number: "WDB9634031L123456" }),
    );
  });

  it("gépeléskor az adott mező hibája eltűnik", async () => {
    const m = render();
    await m.save();
    expect(m.texts()).toContain("fleet.plateRequired");
    m.type(m.plate(), "A");
    expect(m.texts()).not.toContain("fleet.plateRequired");
    expect(m.texts()).toContain("fleet.vinRequired"); // a másik megmarad
  });
});

describe("az űrlap ürítése (FIX-28)", () => {
  const modal = (visible, onSave = jest.fn()) => (
    <AddTruckModal visible={visible} onClose={jest.fn()} onSave={onSave} />
  );
  const plateOf = (tree) =>
    tree.root.findAll((n) => n.type === TextInput && n.props.placeholder === "ABC-123")[0];
  const save = (tree) =>
    tree.root.findAll(
      (n) =>
        typeof n.props?.onPress === "function" &&
        n.findAll((c) => c.type === Text && c.props.children === "fleet.saveVehicle").length > 0,
    )[0];
  const texts = (tree) => tree.root.findAllByType(Text).map((t) => [].concat(t.props.children).join(""));

  it("bezárás és újranyitás után üres, a régi hiba sem látszik", async () => {
    let tree;
    act(() => { tree = create(modal(true)); });
    act(() => plateOf(tree).props.onChangeText("Zz9"));
    await act(async () => { await save(tree).props.onPress(); }); // alvázszám-hiba
    expect(texts(tree)).toContain("fleet.vinRequired");

    act(() => tree.update(modal(false)));
    act(() => tree.update(modal(true)));
    expect(plateOf(tree).props.value).toBe("");
    expect(texts(tree)).not.toContain("fleet.vinRequired");
  });

  it("nyitva maradó ablakban (pl. sikertelen mentés) az adat megmarad", () => {
    let tree;
    act(() => { tree = create(modal(true)); });
    act(() => plateOf(tree).props.onChangeText("TST-1"));
    act(() => tree.update(modal(true)));
    expect(plateOf(tree).props.value).toBe("TST-1");
  });
});
