// =============================================================
// signUpNewCompany – a cégregisztráció folyamata
//
// A folyamat: auth.signUp → rpc("signup_create_company")
//   A cég, a free előfizetés és a TULAJDONOS profil szerveroldalon,
//   egy tranzakcióban jön létre (a kliens biztonsági okból már nem
//   szúrhat be céget/előfizetést és nem kötheti magát céghez).
//
// A supabase klienst teljesen mockoljuk.
// =============================================================

import { signUpNewCompany } from "../api/authAPI";
import { supabase } from "../lib/supabase";

jest.mock("../lib/supabase", () => ({
  supabase: {
    auth: { signUp: jest.fn() },
    from: jest.fn(),
    rpc: jest.fn(),
  },
}));

// A pushNotifications modul a natív expo-notifications-t húzná be
const mockClearVehicleCache = jest.fn(async () => {});
jest.mock("../lib/vehicleCache", () => ({ clearVehicleCache: () => mockClearVehicleCache() }));
jest.mock("../lib/pushNotifications", () => ({
  registerPushToken: jest.fn(),
  unregisterPushToken: jest.fn(),
}));

const INPUT = {
  email: "teszt@ceg.hu",
  password: "password123",
  fullName: "Nagy Tesztelő",
  companyName: "Teszt Kft.",
  taxId: "12345678",
};

const MOCK_USER = { id: "user-123", email: "teszt@ceg.hu" };
const MOCK_SESSION = { access_token: "tok" };

describe("signUpNewCompany", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    supabase.auth.signUp.mockResolvedValue({
      data: { user: MOCK_USER, session: MOCK_SESSION },
      error: null,
    });
    supabase.rpc.mockResolvedValue({ data: 15, error: null });
  });

  it("sikeres regisztrációnál a signup_create_company RPC-t hívja és visszaadja a usert", async () => {
    const result = await signUpNewCompany(INPUT);

    expect(result).toEqual(MOCK_USER);
    expect(supabase.auth.signUp).toHaveBeenCalledWith({
      email: INPUT.email,
      password: INPUT.password,
      options: { data: { full_name: INPUT.fullName } },
    });
    expect(supabase.rpc).toHaveBeenCalledWith("signup_create_company", {
      p_company_name: "Teszt Kft.",
      p_tax_id: "12345678",
      p_full_name: "Nagy Tesztelő",
    });
    // A kliens közvetlenül egyik táblába sem ír
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("meglévő e-mail esetén az auth hibáját dobja tovább", async () => {
    supabase.auth.signUp.mockResolvedValue({
      data: {},
      error: new Error("User already registered"),
    });

    await expect(signUpNewCompany(INPUT)).rejects.toThrow("User already registered");
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("ha az auth nem ad vissza usert, beszédes hibát dob", async () => {
    supabase.auth.signUp.mockResolvedValue({ data: { user: null }, error: null });

    await expect(signUpNewCompany(INPUT)).rejects.toThrow(
      "A felhasználó létrehozása sikertelen.",
    );
  });

  it("session nélkül (e-mail megerősítés kell) nem hívja az RPC-t", async () => {
    supabase.auth.signUp.mockResolvedValue({
      data: { user: MOCK_USER, session: null },
      error: null,
    });

    await expect(signUpNewCompany(INPUT)).rejects.toThrow("erősítsd meg");
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("az RPC hibáját továbbdobja", async () => {
    supabase.rpc.mockResolvedValue({
      data: null,
      error: new Error("A cégnév és az adószám megadása kötelező!"),
    });

    await expect(signUpNewCompany(INPUT)).rejects.toThrow("kötelező");
  });
});
