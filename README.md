# SHOOTERS SHOOT

Blocky Top-Down-Shooter gegen Bots, läuft im Browser und auf dem Handy.

## Starten

```bash
npm install
npm run dev
```

Dann `http://localhost:5173` öffnen. Auf dem Handy im selben WLAN: die „Network“-Adresse aus dem Terminal öffnen.

## Steuerung

- **PC:** WASD laufen · Maus zielen · Linksklick schießen · R nachladen · Esc Pause
- **Handy:** linker Daumen laufen · rechter Daumen zielen und schießen · kurz rechts tippen = Auto-Schuss auf den nächsten Gegner

## Stand (v0.4)

- **Menü im hellen CoD-Stil:** Reiter oben (Spielen, Kampagne, Waffen, Skins), schlichte Listen, 3D-Lobby im Hintergrund
- **Einstellungen:** Musik, Effekte, Schatten, Bildschirmwackeln, Schadenszahlen, Minimap, Grafikqualität
- **Musik:** eigene Menü- und Kampfmusik
- **Ingame:** Kill-Serien-Ansagen, Minimap, Büsche zum Verstecken, Sprungpads, zerstörbare Kisten, Westen und Healpacks
- **Kampagne „Operation Blockfall“:** 8 Story-Missionen mit Aufgaben, Geld, Sternen und Upgrades
- **Modi:** Team-Deathmatch, Flaggenangriff, Zonenkontrolle, Waffenleiter, Letzter Block, Schießstand
- **Maps:** Dune, Cargo, Palermo, Frost, Tempel, Orbit, Schrott, Arena – alle als schwebende Inseln
- **Waffen:** 9 Waffen, jede mit eigener Superfähigkeit (E / Leertaste / rechte Maustaste / ⚡-Knopf)
- **Lebendiges Menü:** Kamerafahrten, Wolken, Flugzeug, wehende Fahnen, tanzende Figuren, federnde Knöpfe, Siegerehrung mit Podest
- **Effekte:** Leuchten (Bloom), Partikel-Explosionen, Rauch und Konfetti
- **Kleiderschrank:** Kopfbedeckung, Gesicht, Hautfarbe, Haarfarbe, Zubehör, Hose frei wählbar. Kostüme (Ninja, Pirat, Koch, Roboter, Astronaut, Ritter) mit Kampagnen-Sternen

## Fahrplan

1. Modi Sabotage, Goldrausch, Boden ist Lava
3. Maps als 3D-Inseln
4. Third-Person-Kamera als Option
5. PWA und App Store (Capacitor)

## 3D-Modelle

Waffen, Bäume, Palmen, Felsen, Gebäude und Kisten stammen aus den Kenney-Paketen *Blaster Kit*, *Nature Kit*, *City Kit (Commercial)* und *Prototype Kit* (CC0, www.kenney.nl).

## Sounds

Treffer, Explosionen, Schritte und Menü-Klicks stammen aus den Kenney-Paketen *Impact Sounds*, *Interface Sounds* und *Sci-fi Sounds* (CC0, www.kenney.nl). Schüsse werden im Browser erzeugt.

## Technik

TypeScript · Three.js · Vite · GSAP · postprocessing · three.quarks. Jeder Push auf `main` wird per GitHub Actions auf GitHub Pages veröffentlicht.
