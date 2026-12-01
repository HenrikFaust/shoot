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

## Stand (v0.2)

- **Hauptmenü** als 3D-Lobby mit deinem Soldaten
- **Kampagne:** 8 Missionen mit je 3 Sternen, Geld, Rang, Upgrades (Leben, Tempo, Waffenlevel), Waffen kaufen
- **Schnelles Spiel:** alle Modi, Maps und Waffen sofort frei, ohne Leveln
- **Waffenkammer:** Waffen hängen an der Wand, jede hat eine eigene Detailseite
- **Modi:** Team-Deathmatch, Zonenkontrolle, Waffenleiter, Letzter Block
- **Maps:** Sandsturm, Hafenbecken, Altstadt
- 4 Bot-Stufen, 5 Waffen

## Fahrplan

1. Modi Sabotage, Flaggenangriff, Goldrausch, Boden ist Lava
2. Skins und Figuren-Editor
3. Mehr Missionen und Maps
4. Third-Person-Kamera als Option
5. PWA und App Store (Capacitor)

## Technik

TypeScript · Three.js · Vite. Jeder Push auf `main` wird per GitHub Actions auf GitHub Pages veröffentlicht.
