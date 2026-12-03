// manage-employee – munkatárs inaktiválása / újraaktiválása (FIX-49).
//
// User döntése 2026-11-26: a dolgozót nem töröljük, hanem inaktívvá tesszük.
//   • inaktiválás: a belépés letiltása (auth ban), status = 'inactive',
//     a jármű-hozzárendelések és a push tokenek törlése.
//     A mérései és az abroncs-előzményei megmaradnak.
//   • újraaktiválás: a tiltás feloldása, status = 'active' (a jelszava a régi;
//     a járműveit újra hozzá kell rendelni).
//
// JOGOSULTSÁG (mint a meghívásnál és a profiles RLS-ben):
//   • a hívó aktív, legalább manager, és ugyanannál a cégnél van,
//   • a célszemély rangja SZIGORÚAN alacsonyabb a hívóénál,
//   • saját magát senki nem inaktiválhatja.
// A service role megkerüli az RLS-t, ezért minden ellenőrzés itt történik.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });

const RANK: Record<string, number> = { owner: 4, admin: 3, manager: 2, driver: 1 };
// Gyakorlatilag végleges tiltás (~100 év); újraaktiváláskor "none"
const BAN_FOREVER = "876000h";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Csak POST kérés engedélyezett." }, 405);

  try {
    const { action, profileId } = await req.json().catch(() => ({}));
    if (action !== "deactivate" && action !== "reactivate") {
      return json({ error: "Ismeretlen művelet." }, 400);
    }
    if (!profileId || typeof profileId !== "string") {
      return json({ error: "Hiányzó munkatárs-azonosító." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");

    // ── A HÍVÓ ──
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user: caller } } = await asUser.auth.getUser();
    if (!caller) return json({ error: "Nem vagy bejelentkezve." }, 401);

    const { data: me } = await admin
      .from("profiles").select("company_id, role, status").eq("id", caller.id).single();
    if (!me?.company_id || me.status !== "active") {
      return json({ error: "Nincs jogosultságod ehhez a művelethez." }, 403);
    }
    const myRank = RANK[me.role] ?? 0;
    if (myRank < 2) {
      return json({ error: "Munkatársat csak a cégvezetés kezelhet." }, 403);
    }
    if (profileId === caller.id) {
      return json({ error: "Saját magadat nem inaktiválhatod." }, 403);
    }

    // ── A CÉLSZEMÉLY ──
    const { data: target } = await admin
      .from("profiles").select("id, company_id, role, status").eq("id", profileId).maybeSingle();
    // Más cég munkatársáról ne derüljön ki, hogy létezik
    if (!target || target.company_id !== me.company_id) {
      return json({ error: "A munkatárs nem található." }, 404);
    }
    if ((RANK[target.role] ?? 0) >= myRank) {
      return json(
        { error: "Csak a nálad alacsonyabb szintű munkatárs státuszát módosíthatod." },
        403,
      );
    }

    if (action === "deactivate") {
      if (target.status === "inactive") return json({ status: "inactive" });

      // Előbb a belépés tiltása: ha ez nem sikerül, semmi nem változik
      const { error: banError } = await admin.auth.admin.updateUserById(profileId, {
        ban_duration: BAN_FOREVER,
      });
      if (banError) throw banError;

      const { error: upError } = await admin
        .from("profiles").update({ status: "inactive" }).eq("id", profileId);
      if (upError) {
        await admin.auth.admin.updateUserById(profileId, { ban_duration: "none" });
        throw upError;
      }

      // Nincs több jármű és értesítés; a mérések/előzmények maradnak
      await admin.from("driver_vehicles").delete().eq("profile_id", profileId);
      await admin.from("push_tokens").delete().eq("profile_id", profileId);

      return json({ status: "inactive" });
    }

    // reactivate
    if (target.status === "active") return json({ status: "active" });

    const { error: unbanError } = await admin.auth.admin.updateUserById(profileId, {
      ban_duration: "none",
    });
    if (unbanError) throw unbanError;

    const { error: upError } = await admin
      .from("profiles").update({ status: "active" }).eq("id", profileId);
    if (upError) {
      await admin.auth.admin.updateUserById(profileId, { ban_duration: BAN_FOREVER });
      throw upError;
    }
    return json({ status: "active" });
  } catch (error) {
    console.error("manage-employee hiba:", error);
    return json({ error: (error as Error)?.message ?? String(error) }, 500);
  }
});
