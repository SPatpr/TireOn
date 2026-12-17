# Képernyőképek a szakdolgozat 3.5. alfejezetéhez – feladatleírás Claude Code-nak
 
Készíts képernyőképeket a TireOn mobilalkalmazásról (repó: `~/Documents/GitHub/TireOn`) iOS-szimulátoron, a szakdolgozat 3.2–3.11. ábráihoz. Minden ábra két képből áll (a és b). A képek a dokumentációhoz kellenek: **semmit ne ments, ne küldj el és ne módosíts az adatbázisban**, és a forráskódon se változtass.
 
## 1. Előkészítés
 
- Készülék: **iPhone 17 Pro** szimulátor (minden kép ugyanazon a készüléken készüljön, álló tájolásban).
- Az alkalmazást a TireOn mappából indítsd (`npx expo start --ios`), Expo Go-ban.
- Megjelenés: világos rendszertéma, rendszer-betűméret: alapértelmezett, alkalmazás nyelve: **magyar**.
- Tiszta állapotsor minden kép előtt:
  `xcrun simctl status_bar booted override --time "9:41" --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3`
- A képen ne legyen fejlesztői elem: az Expo Go lebegő fejlesztői gombja (fogaskerék), piros/sárga LogBox-sáv, „fetch failed” toast. Ha megjelenik, zárd be vagy indítsd újra az alkalmazást, és csak utána fotózz.
- Billentyűzet ne legyen nyitva a képen (kivéve, ha a leírás mást mond).
- Képkészítés: `xcrun simctl io booted screenshot <fájl>.png`.
 
## 2. Fiókok
 
A Teszt Kft tesztfiókjait használd: tulajdonos, admin (admin.teszt), telephelyvezető (manager.teszt), sofőr (sofor.teszt). **A jelszavakat kérd el tőlem, és ne írd le őket semmilyen fájlba vagy naplóba.**
 
A képeken lehetőleg valós kinézetű járművek szerepeljenek (pl. NBX-752, LNF-421, JHV-604, POT-909), ne a „TST-” előtagú tesztelemek. Ha egy listán elkerülhetetlenül látszik TST-elem, görgess úgy, hogy minél kevesebb látsszon.
 
## 3. A szükséges képek
 
| Ábra | Fájlnév | Fiók | Mit mutasson / hogyan jutsz oda |
|---|---|---|---|
| 3.2 a | `3_2a_bejelentkezes.png` | – (kijelentkezve) | Bejelentkezés képernyő, üres mezőkkel. |
| 3.2 b | `3_2b_regisztracio.png` | – | „Partner regisztráció” képernyő, kitöltve kitalált adatokkal (pl. Minta Kft, Minta Péter, minta@example.com). **Ne küldd be.** |
| 3.3 a | `3_3a_sofor_fooldal.png` | sofőr | Sofőri kezdőképernyő: jármű-kártya, utolsó bejelentés, következő határidő, alul a fülsor a középső Mérés gombbal. |
| 3.3 b | `3_3b_vezerlopult.png` | admin | Vezérlőpult: aktív járművek/sofőrök, Aktív riasztások lista (legalább néhány riasztás látszódjon). |
| 3.4 a | `3_4a_meres_km.png` | sofőr | Mérés gomb → „Új mérés” varázsló első lépése (kilométeróra-állás), egy beírt értékkel. |
| 3.4 b | `3_4b_meres_kerek.png` | sofőr | Továbblépve egy kerék lépése: a kis járműábrán kiemelt kerék, nyomás és profil mező kitöltve (pl. 8,4 bar, 11 mm). **Ne küldd be:** utána lépj ki a varázslóból (a kilépés eldobja a beírt értékeket). |
| 3.5 a | `3_5a_kerekabra.png` | admin | Flotta → egy kamion (pl. LNF-421) → „Kerekek és abroncsok kezelése”: a kerékábra színes állapotjelzésekkel. |
| 3.5 b | `3_5b_kerek_adatlap.png` | admin | Ugyanitt egy felszerelt kerékre koppintva a kerék adatlapja (pozíció, abroncs, gyári szám, utolsó mérés látszódjon). Mentés nélkül zárd be. |
| 3.6 a | `3_6a_flotta.png` | admin | Flotta fül, a járműlista teteje. |
| 3.6 b | `3_6b_uj_jarmu_potkocsi.png` | admin | „Új Jármű Regisztrálása” ablak, típus: Pótkocsi, 3 tengely, Iker kiosztás – a sematikus rajz látszódjon. Rendszám/alvázszám lehet kitalált. **Ne mentsd.** |
| 3.7 a | `3_7a_raktar.png` | admin | Flotta → Raktár kezelése: a raktári abroncsok listája. |
| 3.7 b | `3_7b_abroncs_bevetelezes.png` | admin | „Új abroncs bevételezése” ablak kitöltve (gyártó, típus, méret, gyári szám). **Ne mentsd.** |
| 3.8 a | `3_8a_szemelyzet.png` | admin | Személyzet fül: munkatársak szerepkörrel és járművel (ha van, egy inaktív munkatárs is látszódjon). |
| 3.8 b | `3_8b_meghivo.png` | admin | „+” → „Új Alkalmazott Meghívása” ablak, Sofőr szerepkör kiválasztva, kitalált névvel/címmel. **Ne küldd el.** |
| 3.9 a | `3_9a_flottastatisztika.png` | admin | Profil → Cégvezérlés → Statisztika & Elemzés: az egészségpontszám és az állapot szerinti megoszlás látszódjon. |
| 3.9 b | `3_9b_jarmustatisztika.png` | admin | Egy kamion (pl. NBX-752) jármű-statisztikája: a trendgrafikon és a várható cserék. |
| 3.10 a | `3_10a_fegyelem.png` | admin | Cégvezérlés → Adatfeltöltési fegyelem, havi nézet. |
| 3.10 b | `3_10b_jelentesek.png` | tulajdonos | Cégvezérlés → Jelentések: az ütemezés kártya és a legutóbbi jelentések látszódjanak. Az ütemezést ne módosítsd. |
| 3.11 a | `3_11a_cegvezerles.png` | tulajdonos | Profil → Cégvezérlés: a kártyák a darabszámokkal. |
| 3.11 b | `3_11b_jogosultsagok.png` | tulajdonos | Profil → Tulajdonosi beállítások (jogosultsági mátrix). Semmit ne kapcsolj át. |
 
Ha egy képernyő hosszabb, mint a kijelző, a felső részéről készüljön kép; ha a lényeges rész lejjebb van, görgess úgy, hogy az kerüljön a képre, és írd meg, mi maradt le.
 
## 4. Kimenet
 
- Mappa: `~/Documents/GitHub/TireOn/szakdolgozat_kepek/` (ne kerüljön verziókezelésbe; vedd fel a `.gitignore`-ba, ha kell).
- Az egyes képek mellett ábránként egy **összefűzött kép** is: a két képernyő egymás mellett, kis közzel, fehér háttéren, alattuk „a)” és „b)” felirattal (`3_2_osszefuzott.png` stb.), hogy Wordbe egyben beilleszthető legyen.
- A végén küldj egy listát: melyik kép készült el, és hol tértél el a leírástól (pl. egy elem nem látszott, vagy más jármű került a képre).
 