# TireOn – logisztikai abroncskezelő mobilalkalmazás

Szakdolgozati projekt (Sziládi Patrik, programtervező informatikus BSc).
Expo / React Native mobilalkalmazás, Supabase (PostgreSQL) háttérrel.
A TireOn_Fleet kódbázisból készült, a tématervhez szűkített funkciókörrel.

## Futtatás

```bash
npm install
cp .env.example .env      # majd töltsd ki a Supabase URL-t és anon kulcsot
npm start                 # Expo dev szerver (Expo Go / dev client)
npm run android           # Android emulátor
npm run ios               # iOS szimulátor
```

Ellenőrzés: `npm run lint`, `npx expo-doctor`.

Build (EAS): először `eas init` (új EAS projekt), majd
`eas build -p android --profile preview`.

## Funkciók

A tématerv funkciói:

- Abroncsadatok: gyári szám, profilmélység, nyomás, futott km, jármű
- Járművek kezelése (felvétel, szerkesztés, törlés)
- Alkalmazott felvétele meghívóval
- Jogkörök (owner / admin / manager / driver), RLS-sel
- Statisztikák: futott km összehasonlítás, várható kopás
- Ütemezhető jelentések (napi/heti/havi), appban és e-mailben
- Adatfeltöltési fegyelem kimutatás
- Push értesítés meghibásodásról (vezetőnek) és elmaradt feltöltésről (sofőrnek)

Kiegészítő funkciók:

- Gumiraktár (szabad abroncsok, leszerelés raktárba)
- Kerékforgatás
- Sérülésjelentés fotóval
- Járműtípusonkénti nyomás/profilmélység határértékek
- Kilométeróra rögzítés, km-különbség
- Tervrajz-jellegű kerékábra (kamion + pótkocsi)
- Pótkocsi tengelykiosztás, ikerkerekek
- Tulajdonosi szint és jogosultsági mátrix
- Telephely-szintű manager hatókör
- Külön sofőr- és admin kezdőképernyő
- Offline mérés-sor és szinkron
- Ellenőrzés-piszkozat mentése
- Többnyelvűség (magyar, angol)
- Haptika és toast visszajelzések

## Mappák

```
src/
  app/App.js     navigáció + bejelentkezés
  screens/       képernyők
  components/    UI elemek, modalok
  api/           Supabase hívások
  lib/           helperek (supabase, permissions, tireLimits, offlineQueue…)
  i18n/          fordítások (hu, en)
supabase/
  migrations/    adatbázis migrációk
  functions/     Edge Function-ök (meghívó, push, jelentés e-mail)
```
