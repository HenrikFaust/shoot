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

## Stand (v0.3)

- **Heller Roblox-Look:** Figuren mit Gesicht, Mützen/Helmen und Kanten, detailliertere Waffen
- **Hauptmenü** wie bei CoD: Kampagne und Schnelles Spiel, 3D-Lobby auf einer Baseplate
- **Kampagne „Operation Blockfall“:** 8 Story-Missionen allein gegen die Rote Ziegel-Bande. Aufgaben wie Sammeln, Ausschalten, Überleben, Boss besiegen, Abholpunkt erreichen. Start mit Pistole, Geld einsammeln, 3 Sterne (erfüllen, schnell, alles Geld), Upgrades und eigene Waffenkammer
- **Schnelles Spiel:** 5 gegen 5, alle Modi, Maps und Waffen frei, eigene Waffenkammer zum Auswählen
- **Modi:** Team-Deathmatch (20 Kills), Flaggenangriff, Zonenkontrolle, Waffenleiter, Letzter Block
- **Maps:** Dune, Cargo, Palermo – mit Healpacks auf der Map

## Fahrplan

1. Modi Sabotage, Goldrausch, Boden ist Lava
2. Skins und Figuren-Editor
3. Musik
4. Third-Person-Kamera als Option
5. PWA und App Store (Capacitor)

## 3D-Modelle

Waffen, Bäume, Palmen, Felsen, Gebäude und Kisten stammen aus den Kenney-Paketen *Blaster Kit*, *Nature Kit*, *City Kit (Commercial)* und *Prototype Kit* (CC0, www.kenney.nl).

## Sounds

Treffer, Explosionen, Schritte und Menü-Klicks stammen aus den Kenney-Paketen *Impact Sounds*, *Interface Sounds* und *Sci-fi Sounds* (CC0, www.kenney.nl). Schüsse werden im Browser erzeugt.

## Technik

TypeScript · Three.js · Vite. Jeder Push auf `main` wird per GitHub Actions auf GitHub Pages veröffentlicht.
