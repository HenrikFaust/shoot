# SHOOT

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

## Stand (v0.1)

- Team-Deathmatch 5 gegen 5 (du + 4 Bots gegen 5 Bots), erstes Team mit 30 Kills
- 4 Bot-Stufen: Leicht, Normal, Schwer, Elite
- 5 Waffen: Pistole, MP, Sturmgewehr, Schrotflinte, Scharfschütze
- Münzen und XP werden lokal gespeichert

## Fahrplan

1. ~~Prototyp: Arena, Bewegung, Schießen, Bots, Team-Deathmatch~~
2. Game Feel verfeinern (Sounds, Treffer, Kamera)
3. Sabotage-Modus (Bombe, Runden, Kaufphase)
4. Fortschritt: Shop, Waffen freischalten, Waffenlevel, Skins
5. Weitere Modi: Flaggenangriff, Goldrausch, Zonenkontrolle, Letzter Block, Waffenleiter, Boden ist Lava
6. Kampagne mit Missionen und 3D-Basis im Menü
7. Third-Person-Kamera als Option
8. PWA und App Store (Capacitor)

## Technik

TypeScript · Three.js · Vite. Jeder Push auf `main` wird per GitHub Actions auf GitHub Pages veröffentlicht.
