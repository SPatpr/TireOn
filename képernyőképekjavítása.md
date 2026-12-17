# Képernyőképek javítása és pótlása – feladatleírás Claude Code-nak
 
A szakdolgozat 3.5. alfejezetének képei a `~/Documents/GitHub/TireOn/szakdolgozat_kepek/` mappában vannak. Az alábbi képeket kell **pótolni** vagy **újra elkészíteni**.
 
Az előkészítés ugyanaz, mint az első körben: iPhone 17 Pro szimulátor, Expo Go, világos téma, magyar nyelv, a tiszta állapotsor beállítása minden kép előtt (`xcrun simctl status_bar booted override --time "9:41" --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3`), és ne legyen a képen fejlesztői elem.
 
## Általános szabályok
 
- **Az adatbázisban semmit ne ments, ne küldj el és ne módosíts.** Ne nevezz át járművet vagy munkatársat, ne cserélj profilképet, és ne írd át a jelentések címzettjét. Ahol egy adat nem kerülhet a képre, azt utólag, a képfájlon takard ki (lásd lent).
- **Ne legyen villogó kurzor a képen:** a mezők kitöltése után koppints egy üres területre (vagy zárd be a billentyűzetet), és csak utána fotózz.
- **Kerüld a „TST-” előtagú tesztelemeket,** ahol a görgetéssel megoldható. Ha nem kerülhetők el, maradhatnak.
- **A jelszavakat tőlem kérd el,** és ne írd le őket semmilyen fájlba vagy naplóba.
- **A régi fájlt írd felül ugyanazzal a névvel.**
 
## 1. Pótlandó képek (sofőrfiókkal: sofor.teszt)
 
| Fájlnév | Mit mutasson / hogyan jutsz oda |
|---|---|
| `3_3a_sofor_fooldal.png` | A sofőri kezdőképernyő belépés után: a jármű-kártya (vagy több jármű esetén a járműlista), az utolsó bejelentés, a következő határidő, alul a fülsor a középső Mérés gombbal. |
| `3_4a_meres_km.png` | Középső Mérés gomb → „Új mérés” varázsló első lépése (kilométeróra-állás). Írj be egy, a korábbinál nagyobb értéket. A billentyűzet ne takarja a mezőt és a gombot. |
| `3_4b_meres_kerek.png` | Továbblépve egy kerék lépése: a kis járműábrán kiemelt kerék, a nyomás és a profilmélység kitöltve (pl. 8,4 bar, 11 mm). **Ne küldd be:** utána lépj ki a varázslóból (a kilépés eldobja a beírt értékeket). Ellenőrizd az adatbázisban, hogy nem jött létre új mérés. |
 
## 2. Újra elkészítendő képek
 
| Fájlnév | Mi a gond | Feladat |
|---|---|---|
| `3_2b_regisztracio.png` | Villog a kurzor az e-mail mezőben; alul egy levágott gomb látszik. | Kurzor nélkül fotózz, és úgy görgess, hogy a „Fiók Létrehozása” gomb alatt ne látszódjon félig levágott elem (vagy a teljes második gomb látszódjon). |
| `3_3b_vezerlopult.png` | Az Aktív riasztások között TST-elemek vannak (TST-PK2, TST-TR2). | Ha a görgetéssel vagy a lista lenyitásával (Összes mutatása) elérhető olyan nézet, ahol több valós rendszámú riasztás látszik, azt fotózd. Ha nem, maradhat a mostani. |
| `3_5a_kerekabra.png` | Nincs gond. | Nem kell újra elkészíteni. |
| `3_6b_uj_jarmu_potkocsi.png` | Villog a kurzor a Modell mezőben. | Ugyanez a kép kurzor nélkül. **Ne mentsd** a járművet. |
| `3_7a_raktar.png` | Az első kártyán a „SEED-13-OLDFL” gyári szám tesztadatnak látszik; a második kártyán „DOT DOT5125” dupla előtag látszik (app-hiba, lásd 4. pont). | Görgess úgy, hogy valószerű gyári számú abroncsok látszódjanak. Ha a 4. pont javítása elkészült, a kép a javított felirattal készüljön. |
| `3_7b_abroncs_bevetelezes.png` | Villog a kurzor a Nyomás mezőben. | Ugyanez a kép kurzor nélkül. **Ne mentsd.** |
| `3_8a_szemelyzet.png` | Teszt Elek profilképe valódi arcnak tűnik; a „+” gomb takarja az utolsó (inaktív) munkatárs kártyáját. | Úgy görgess, hogy egy inaktív munkatárs kártyája teljesen látszódjon. Teszt Elek profilképét a képfájlon **elmosással (blur) takard ki** – a profilképet az appban ne cseréld le. |
| `3_8b_meghivo.png` | Villog a kurzor a Telefonszám mezőben. | Ugyanez a kép kurzor nélkül. **Ne küldd el** a meghívót. |
| `3_9a_flottastatisztika.png` | Csak a képernyő teteje látszik; a szöveg a közelgő cseréket és a sérülési pontokat is leírja. | Készíts egy második képet is `3_9a2_flottastatisztika_cserek.png` néven: lejjebb görgetve a „Közeledő abroncscserék” lista a sürgősségi szűrőkkel. A meglévő képet hagyd meg. |
| `3_10b_jelentesek.png` | A címzettek mezőben a saját e-mail-címem látszik (patrik.sziladi@gmail.com). | Az ütemezést **ne módosítsd.** A meglévő képen a képfájlban takard ki az e-mail-címet elmosással vagy egy egyszínű sávval, hogy ne legyen olvasható. |
 
A képfájl utólagos takarásához használj Pythont (Pillow): csak az érintett téglalapot mosd el (`ImageFilter.GaussianBlur`, pl. 20-as sugárral), a kép többi része maradjon változatlan. Az eredeti, takaratlan képet ne töröld: mentsd `_eredeti` utótaggal egy `eredeti/` almappába, és vedd fel a `.gitignore`-ba.
 
## 3. Összefűzött képek
 
Az összes kép elkészülte után ábránként készíts egy összefűzött képet: a két telefonképet egymás mellett, kb. 40 px közzel, fehér háttéren, alattuk középen „a)” és „b)” felirattal. Fájlnevek: `3_2_osszefuzott.png` … `3_11_osszefuzott.png`. A 3.9-es ábránál az `a` a meglévő `3_9a`, a `b` a `3_9b` legyen; a `3_9a2` külön maradjon.
 
## 4. App-hiba, amely a képen látszik (külön jóváhagyással)
 
A raktárlistán a DOT-kód „DOT DOT5125” formában jelenik meg, mert az adatbázisban a DOT érték már tartalmazza a „DOT” előtagot, a felület pedig még egyszer elé írja.
 
- Keresd meg, hol jeleníti meg a raktárlista (és a kerék adatlapja) a DOT-kódot, és javítsd úgy, hogy az előtag csak egyszer jelenjen meg, akár van a tárolt értékben „DOT”, akár nincs.
- **Az adatbázis adatait ne módosítsd**, csak a megjelenítést.
- Írj hozzá egységtesztet (a meglévők a `src/__test__/` mappában vannak), és futtasd le a teljes tesztkészletet (`npm test`).
- A javítás előtt mutasd meg a tervezett változtatást, és várd meg a jóváhagyásomat.
 
## 5. Eldöntendő, nem kell megcsinálni
 
A flottastatisztika az állapotokat „Rendben / Figyelendő / Kritikus” felirattal mutatja, a kerékábra és a dolgozat „Megfelelő / Korrigálandó / Kritikus” szót használ. A jogosultsági képernyőn egyszer „Menedzser”, egyszer „Telephelyvezető” szerepel. **Ezeken most ne változtass,** csak írd meg, mely fájlokban és fordítási kulcsokban szerepelnek ezek a feliratok, hogy eldönthessem, egységesítsük-e.
 
## 6. A végén
 
Küldj egy listát: melyik kép készült el vagy frissült, melyiket takartad ki és hol, és hol tértél el a leírástól.
 