import { decode } from "base64-arraybuffer";
import { parseMeasurement } from "../lib/tireLimits";
import { supabase } from "../lib/supabase";
import { log } from "../lib/logger";

// ─────────────────────────────────────────────────────────────
// MEGLÉVŐ FUNKCIÓK
// ─────────────────────────────────────────────────────────────

export const updateTireData = async (vehicleId, tireId, updateData) => {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const row = {
      vehicle_id: vehicleId,
      position:   tireId,
      status:     "mounted",
      // Minden mentés egy ellenőrzés → az "utolsó ellenőrzés" ideje frissül
      last_inspection_date: new Date().toISOString(),
    };
    if (updateData.pressure !== undefined)
      row.current_bar = parseMeasurement(updateData.pressure);
    if (updateData.tread !== undefined)
      row.current_mm = parseMeasurement(updateData.tread);
    if (updateData.status !== undefined)
      row.operational_status = updateData.status || null;

    // SÉRÜLÉS-JELENTÉS – ha be van pipálva + van fotó, feltöltjük a
    // tire-damages bucketbe, és elmentjük a tényt + a kép URL-jét.
    if (updateData.hasDamage !== undefined) {
      row.has_damage = !!updateData.hasDamage;
      if (updateData.hasDamage && updateData.damageBase64) {
        const path = `${user?.id}/${vehicleId}_${tireId}_${Date.now()}.jpg`;
        const { error: upErr } = await supabase.storage
          .from("tire-damages")
          .upload(path, decode(updateData.damageBase64), {
            contentType: "image/jpeg",
            // Nem upsert: a path egyedi, és a bucketre csak INSERT jog van
            // (az upserthez SELECT + UPDATE is kellene → RLS-hiba)
            upsert: false,
          });
        if (upErr) {
          log.warn("Sérülésfotó feltöltése sikertelen", upErr);
          throw new Error(
            "A sérülésfotó feltöltése nem sikerült. Próbáld újra, vagy mentsd a sérülést fotó nélkül."
          );
        }
        // A tároló privát (FIX-77): nyilvános link helyett az útvonalat mentjük,
        // megjelenítéskor getDamagePhotoUrl() ad hozzá időkorlátos linket.
        row.damage_image_url = path;
      }
    }

    const { data: savedTire, error } = await supabase
      .from("tires")
      .upsert(row, { onConflict: "vehicle_id,position" })
      .select("id")
      .single();

    if (error) throw error;

    // ELLENŐRZÉSI NAPLÓ (inspections) – a webes statisztika időbeli
    // trendjének forrása. Az RLS megköveteli: user_id = auth.uid().
    // Nem blokkoló: ha a napló-írás hibázik, a mérés attól még mentve van.
    const hasMeasurement =
      row.current_bar != null || row.current_mm != null || row.has_damage;
    if (user && savedTire?.id && hasMeasurement) {
      const { error: insError } = await supabase.from("inspections").insert({
        tire_id:                 savedTire.id,
        vehicle_id:              vehicleId,
        user_id:                 user.id,
        measured_pressure_bar:   row.current_bar ?? null,
        measured_tread_depth_mm: row.current_mm ?? null,
        has_damage:              row.has_damage ?? false,
      });
      if (insError)
        log.warn("updateTireData: inspections napló nem íródott", insError);
    }
  } catch (error) {
    log.error("updateTireData Error", error);
    throw error;
  }
};

export const getTiresByVehicle = async (vehicleId) => {
  try {
    const { data, error } = await supabase
      .from("tires")
      .select(
        "id, position, current_bar, current_mm, status, operational_status, " +
        "brand, model, size, serial_number, dot_number, barcode, photo_url, " +
        "has_damage, damage_image_url, accumulated_mileage, last_inspection_date"
      )
      .eq("vehicle_id", vehicleId)
      .eq("status", "mounted");

    if (error) throw error;
    return data ?? [];
  } catch (error) {
    log.error("getTiresByVehicle Error", error);
    throw error;
  }
};

// ─────────────────────────────────────────────────────────────
// ÚJ GUMI REGISZTRÁLÁSA
// ─────────────────────────────────────────────────────────────
// Valódi séma alapján:
//   tires.id          → integer (identity)
//   tire_history.action       → varchar (nem event_type)
//   tire_history.new_position → varchar (nem to_position)
//   tire_history.notes        → text    (nem note)
// ─────────────────────────────────────────────────────────────

export const addNewTire = async (vehicleId, tireData) => {
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("company_id, role")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) throw new Error("Profil nem található!");
    if (!profile.company_id) throw new Error("Nincs cég rendelve ehhez a fiókhoz!");

    const initialMm  = parseMeasurement(tireData.treadMm);
    const initialBar = parseMeasurement(tireData.pressureBar);
    const hasMeasurement = initialMm != null || initialBar != null;

    const row = {
      vehicle_id:        vehicleId,
      company_id:        profile.company_id,
      position:          tireData.position,
      status:            "mounted",
      operational_status: "good",
      brand:             tireData.brand        || null,
      model:             tireData.model        || null,
      size:              tireData.size         || null,
      dot_number:        tireData.dotNumber    || null,
      serial_number:     tireData.serialNumber || null,
      barcode:           tireData.barcode      || null,
      current_mm:        initialMm,
      current_bar:       initialBar,
      // Ha az első rögzítéskor volt mérés, az számít ellenőrzésnek is
      ...(hasMeasurement ? { last_inspection_date: new Date().toISOString() } : {}),
    };

    const { data: savedTire, error: tireError } = await supabase
      .from("tires")
      .upsert(row, { onConflict: "vehicle_id,position" })
      .select()
      .single();

    if (tireError) throw tireError;

    // Esemény naplózása – tire_history valódi oszlopnevekkel
    await supabase.from("tire_history").insert({
      tire_id:      savedTire.id,
      vehicle_id:   vehicleId,
      action:       "registered",
      new_position: tireData.position,
      notes:        tireData.note || "Gumi bevételezve",
      performed_by: user.id,
    });

    // Kezdő ellenőrzési napló (inspections) – a webes trend kiindulópontja.
    // Nem blokkoló: hibája nem akadályozza a gumi rögzítését.
    if (hasMeasurement) {
      const { error: insError } = await supabase.from("inspections").insert({
        tire_id:                 savedTire.id,
        vehicle_id:              vehicleId,
        user_id:                 user.id,
        measured_pressure_bar:   initialBar,
        measured_tread_depth_mm: initialMm,
        has_damage:              false,
        notes:                   "Kezdő mérés (gumi regisztrálva)",
      });
      if (insError)
        log.warn("addNewTire: inspections napló nem íródott", insError);
    }

    return savedTire;
  } catch (error) {
    log.error("addNewTire Error", error);
    throw error;
  }
};

// ─────────────────────────────────────────────────────────────
// FOTÓ FELTÖLTÉSE – OPCIÓ A / C közös logika
//
// Paraméterek:
//   tireId    – integer (tires.id)
//   vehicleId – integer (vehicles.id)
//   base64    – nyers base64 string (data URI előtag nélkül)
//   mimeType  – pl. "image/jpeg"
// ─────────────────────────────────────────────────────────────

export const uploadTirePhoto = async (tireId, vehicleId, base64Data, mimeType = "image/jpeg") => {
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

    const ext      = mimeType === "image/png" ? "png" : "jpg";
    const filePath = `${user.id}/${vehicleId}/${tireId}_${Date.now()}.${ext}`;

    // base64 → ArrayBuffer (base64-arraybuffer csomag, már telepítve)
    const arrayBuffer = decode(base64Data);

    const { error: uploadError } = await supabase.storage
      .from("tire-photos")
      .upload(filePath, arrayBuffer, { contentType: mimeType, upsert: true });

    if (uploadError) throw uploadError;

    const { data: { publicUrl } } = supabase.storage
      .from("tire-photos")
      .getPublicUrl(filePath);

    // photo_url visszaírása a tires sorba
    await supabase
      .from("tires")
      .update({ photo_url: publicUrl })
      .eq("id", tireId);

    // Esemény naplózása
    await supabase.from("tire_history").insert({
      tire_id:      tireId,
      vehicle_id:   vehicleId,
      action:       "photo_added",
      notes:        `Fotó feltöltve: ${publicUrl}`,
      performed_by: user.id,
    });

    return publicUrl;
  } catch (error) {
    log.error("uploadTirePhoto Error", error);
    throw error;
  }
};

// ─────────────────────────────────────────────────────────────
// GUMI KERESÉSE VONALKÓD ALAPJÁN (Opció B)
// company_id nincs a tires táblán – vehicle join nélkül,
// a vonalkód önmagában elég azonosítónak.
// ─────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────
// RAKTÁRON LÉVŐ (NEM FELSZERELT) GUMIK LISTÁJA – CÉG-SZINTŰ
//
// Csak azokat a gumikat adja vissza, amelyek a megadott céghez
// tartoznak (company_id) és nincsenek felszerelve (vehicle_id IS NULL).
// A company_id paraméter opcionális – ha hiányzik, a bejelentkezett
// user profiljából vesszük. (RLS amúgy is a saját cégre szűr.)
// ─────────────────────────────────────────────────────────────

export const getWarehouseTires = async (companyId = null) => {
  try {
    let cid = companyId;
    if (!cid) {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("company_id")
        .eq("id", user.id)
        .single();
      if (profileError || !profile?.company_id)
        throw new Error("Nincs cég rendelve ehhez a fiókhoz!");
      cid = profile.company_id;
    }

    const { data, error } = await supabase
      .from("tires")
      .select(
        "id, brand, model, size, dot_number, serial_number, barcode, " +
        "current_bar, current_mm, operational_status, status, position"
      )
      .eq("company_id", cid)
      .is("vehicle_id", null)
      .order("id", { ascending: false });

    if (error) throw error;
    return data ?? [];
  } catch (error) {
    log.error("getWarehouseTires Error", error);
    throw error;
  }
};

// Visszafelé kompatibilis alias – a TiresScreen "Választás a raktárból"
// folyamata ezt hívja (cég-szűrés a profilból, RLS-szel együtt).
export const getStockTires = () => getWarehouseTires();

// ─────────────────────────────────────────────────────────────
// ÚJ ABRONCS BEVÉTELEZÉSE A RAKTÁRBA
//
// Az új gumi vehicle_id és position nélkül (NULL) kerül be, így
// "szabad", raktári készletként jelenik meg. A company_id-t a
// bejelentkezett user profiljából vesszük (RLS-konform).
// ─────────────────────────────────────────────────────────────

export const addTireToWarehouse = async (tireData) => {
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("company_id, role")
      .eq("id", user.id)
      .single();
    if (profileError || !profile) throw new Error("Profil nem található!");
    if (!profile.company_id) throw new Error("Nincs cég rendelve ehhez a fiókhoz!");
    if (!["owner", "admin", "manager"].includes(profile.role))
      throw new Error("Nincs jogosultságod abroncsot bevételezni!");

    const row = {
      company_id:         profile.company_id,
      vehicle_id:         null,            // raktáron → nincs járműhöz rendelve
      position:           null,            // raktáron → nincs pozíció
      status:             "stored",        // tire_status enum: mounted/stored/disposed/damaged
      operational_status: "good",
      brand:              tireData.brand        || null,
      model:              tireData.model        || null,
      size:               tireData.size         || null,
      dot_number:         tireData.dotNumber    || null,
      serial_number:      tireData.serialNumber || null,
      barcode:            tireData.barcode      || null,
      current_mm:         parseMeasurement(tireData.treadMm),
      current_bar:        parseMeasurement(tireData.pressureBar),
    };

    const { data: savedTire, error: tireError } = await supabase
      .from("tires")
      .insert(row)
      .select()
      .single();

    if (tireError) throw tireError;

    // Esemény naplózása
    await supabase.from("tire_history").insert({
      tire_id:      savedTire.id,
      vehicle_id:   null,
      action:       "stock_in",
      notes:        tireData.note || "Bevételezve raktárba",
      performed_by: user.id,
    });

    return savedTire;
  } catch (error) {
    log.error("addTireToWarehouse Error", error);
    throw error;
  }
};

// ─────────────────────────────────────────────────────────────
// RAKTÁRI GUMI FELSZERELÉSE EGY ÜRES POZÍCIÓRA
//   tireId    – a raktári gumi tires.id-je
//   vehicleId – cél jármű
//   position  – cél pozíció (pl. "RR2")
// ─────────────────────────────────────────────────────────────

export const mountStockTire = async (tireId, vehicleId, position) => {
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("company_id")
      .eq("id", user.id)
      .single();
    if (profileError || !profile?.company_id)
      throw new Error("Nincs cég rendelve ehhez a fiókhoz!");

    // BIZTONSÁG: a cél jármű KÖTELEZŐEN a saját céghez tartozzon,
    // különben saját gumit idegen cég járművéhez lehetne kötni.
    const { data: veh, error: vehError } = await supabase
      .from("vehicles")
      .select("id")
      .eq("id", vehicleId)
      .eq("company_id", profile.company_id)
      .maybeSingle();
    if (vehError) throw vehError;
    if (!veh) throw new Error("A jármű nem a saját cégedhez tartozik!");

    const { data: mounted, error } = await supabase
      .from("tires")
      .update({ vehicle_id: vehicleId, position, status: "mounted" })
      .eq("id", tireId)
      .eq("company_id", profile.company_id) // defense-in-depth
      .select()
      .single();

    if (error) throw error;

    await supabase.from("tire_history").insert({
      tire_id:      tireId,
      vehicle_id:   vehicleId,
      action:       "mounted",
      new_position: position,
      notes:        "Raktárból felszerelve",
      performed_by: user?.id ?? null,
    });

    return mounted;
  } catch (error) {
    log.error("mountStockTire Error", error);
    throw error;
  }
};

// ─────────────────────────────────────────────────────────────
// KERÉKFORGATÁS (rotáció / helycsere)
//
// A rotate_tires Postgres RPC-t hívja, amely EGY tranzakcióban:
//   • üres cél-pozíció  → sima áthelyezés
//   • foglalt cél       → tiszta helycsere (a UNIQUE constraint miatt
//                         temp pozícióval, atomikusan)
//   • toVehicleId megadásával jármű (kamion ↔ pótkocsi) közti mozgatás
//
// Siker után tire_history naplót ír (action: "rotated").
// ─────────────────────────────────────────────────────────────

export const rotateTires = async (vehicleId, fromPos, toPos, toVehicleId = null) => {
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

    const { data, error } = await supabase.rpc("rotate_tires", {
      p_vehicle_id:    vehicleId,
      p_from_pos:      fromPos,
      p_to_pos:        toPos,
      p_to_vehicle_id: toVehicleId,
    });
    if (error) throw new Error(error.message || "A kerékforgatás sikertelen.");

    // Esemény-napló – nem blokkoló (a csere már megtörtént)
    const targetVehicle = toVehicleId ?? vehicleId;
    const historyRows = [
      {
        tire_id:      data?.from_id ?? null,
        vehicle_id:   targetVehicle,
        action:       "rotated",
        old_position: fromPos,
        new_position: toPos,
        notes:        data?.swapped ? "Helycsere (rotáció)" : "Áthelyezés (rotáció)",
        performed_by: user.id,
      },
    ];
    if (data?.swapped && data?.to_id) {
      historyRows.push({
        tire_id:      data.to_id,
        vehicle_id:   vehicleId,
        action:       "rotated",
        old_position: toPos,
        new_position: fromPos,
        notes:        "Helycsere (rotáció)",
        performed_by: user.id,
      });
    }
    const { error: histError } = await supabase.from("tire_history").insert(historyRows);
    if (histError)
      log.warn("rotateTires: tire_history napló nem íródott", histError);

    return data; // { from_id, to_id, swapped }
  } catch (error) {
    log.error("rotateTires Error", error);
    throw error;
  }
};

// ─────────────────────────────────────────────────────────────
// LESZERELÉS RAKTÁRBA (unmount to warehouse)
//
// A felszerelt gumit leveszi a járműről és visszateszi a raktárba
// (vehicle_id=NULL, position=NULL, status='stored'), majd naplózza
// ('stock_out'). Az unmount_tire_to_warehouse RPC-t hívja, amely
// atomikusan végzi + RLS-sel korlátozza a cégvezetésre.
// ─────────────────────────────────────────────────────────────
export const unmountTireToWarehouse = async (vehicleId, position) => {
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

    const { data, error } = await supabase.rpc("unmount_tire_to_warehouse", {
      p_vehicle_id: vehicleId,
      p_position: position,
    });
    if (error) throw new Error(error.message || "A leszerelés sikertelen.");
    return data; // { tire_id, from_vehicle, from_position }
  } catch (error) {
    log.error("unmountTireToWarehouse Error", error);
    throw error;
  }
};

// Sérülésfotó megnyitása (FIX-77): a tároló privát, ezért a mentett útvonalhoz
// időkorlátos (1 órás) aláírt link kell. Régi, teljes URL-t változatlanul ad vissza.
export const getDamagePhotoUrl = async (pathOrUrl) => {
  if (!pathOrUrl) return null;
  if (/^https?:\/\//.test(pathOrUrl)) return pathOrUrl;
  const { data, error } = await supabase.storage.from("tire-damages").createSignedUrl(pathOrUrl, 3600);
  if (error) {
    log.warn("Sérülésfotó link nem készült el", error);
    return null;
  }
  return data?.signedUrl ?? null;
};
