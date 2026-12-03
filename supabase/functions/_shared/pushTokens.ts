// Push-tokenek a címzett eszköz nyelvével (push_tokens.language).
// Ha az oszlop még nincs élesben (a migráció előtt), a régi lekérdezésre esik
// vissza, és minden token magyar – így a függvény a migráció előtt is működik.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { normLang, type Lang } from "./text.ts";

export type TokenRow = { profile_id: string; token: string; language: Lang };

export async function tokensWithLanguage(supabase: SupabaseClient, profileIds: string[]): Promise<TokenRow[]> {
  if (profileIds.length === 0) return [];
  let res = await supabase.from("push_tokens").select("profile_id, token, language").in("profile_id", profileIds);
  if (res.error && /language/i.test(res.error.message ?? "")) {
    res = await supabase.from("push_tokens").select("profile_id, token").in("profile_id", profileIds);
  }
  if (res.error) throw res.error;
  return ((res.data ?? []) as { profile_id: string; token: string; language?: string }[]).map((r) => ({
    profile_id: r.profile_id,
    token: r.token,
    language: normLang(r.language),
  }));
}
