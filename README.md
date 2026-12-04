# Masked: Signal Break

**A party game for one room and one Wi-Fi, for 3 to 12 people on phones or laptops.**

Relay Station Kestrel is failing. Everyone aboard is told they're crew. One to three of you are actually **Corrupted**, and nobody knows who, not even the Corrupted themselves.

You find out the hard way. When a Corrupted player finishes a repair, it doesn't fix anything. It sends a shock into whoever is standing closest. That's the moment they learn what they are. From then on they can sabotage the station and crawl through conduits, and they have to decide whether to keep pretending.

## Quick start

You need a current LTS release of Node.js.

```bash
npm install
npm start
```

The server prints the address to open, for example `http://192.168.1.20:3000`. In the lobby, **Show join code** puts up a QR code for that address, so phones can scan it instead of typing it. Everyone on the same Wi-Fi opens it in a browser, writes a callsign in the "Drawn by" box, and picks a suit and a mask. The host presses **Launch match**. No internet is needed, because the fonts and everything else are served locally.

Use `PORT=8080 npm start` to pick another port.

## How a round goes

1. **Everyone is crew.** Every player sees the same launch screen.
2. **Repair the station.** Walk to a panel and finish a short mini-game: rewiring, tuning a signal, swapping fuses, and so on. Crew repairs fill the station bar.
3. **A repair goes wrong.** A Corrupted player's repair shocks the nearest person within a few steps of the panel instead. If nobody is close, the panel holds the charge and shocks the next person who walks up to it, so a trap can go off long after the Corrupted player has left. Everyone gets **3 signal bars**, and at 0 you flatline and leave a body. The Corrupted player gets a private message, _"Your repair just shocked Charlie."_, and unlocks sabotage and conduits.
4. **Argue, then vote.** Report a body or press the emergency button. Who was nearby? Whose panel just flashed? Vote someone off the station.

At the end of every round, **What really happened** lists who charged which panel, who shocked whom and when, and the moment each Corrupted player found out.

The station also **faults on its own** now and then, and a fault shock looks exactly like a Corrupted one. Faults never kill, so every death traces back to a Corrupted repair, but a single shock is evidence, not proof. The **Vitals Scanner** in Med Bay restores one bar, with a cooldown.

The **Signal Log** console in Comms lists every finished repair and every shock with a time and a room, but no names. Jammed comms take it offline.

|                       | Crew                                                                  | Corrupted                                                                                                                                                               |
| --------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Knows it?**         | Yes                                                                   | Not until one of their repairs shocks someone                                                                                                                           |
| **Wins when**         | The station is fully repaired, or every Corrupted player is voted off | They equal the living crew, or the reactor melts down                                                                                                                   |
| **After finding out** | —                                                                     | Sabotage (lights, comms, reactor, sealing a room's doors for 10 seconds) and conduit travel. Awakened Corrupted can see each other and the panels they've left charged. |

- **Ghosts:** flatlined players drift through walls, see everything, and keep repairing for their side. They can't vote.
- **Joining late:** anyone who joins mid-match watches as a spectator and plays from the next round.
- **First match:** four short coach cards explain the basics once per device.
- **Meetings:** discussion, then voting, then the result and ejection. A tie or a majority skip ejects no one.
- **Sabotage fixes:**
  - _Lights_: Power Junction.
  - _Comms_: Comms room.
  - _Reactor_: two players hold the two stabilizer pads at the same time before the countdown runs out.

### Controls

| Action                         | Keyboard           | Phone                                        |
| ------------------------------ | ------------------ | -------------------------------------------- |
| Move                           | WASD or arrow keys | Drag anywhere on the left half of the screen |
| Repair, scan, meeting button   | E or Space         | **Repair** button                            |
| Report a body                  | R                  | **Report**                                   |
| Sabotage menu (Corrupted only) | F                  | **Sabotage**                                 |
| Conduit (Corrupted only)       | V                  | **Conduit**                                  |
| Deck plan                      | M or Tab           | Map button                                   |

Phones play in landscape.

### Host settings

The host can set:

- number of Corrupted
- station faults on or off
- hard mode: whether the Corrupted are told when they find out
- repairs per player
- discussion and voting time
- emergency meetings per player
- player speed
- crew vision
- whether ejections reveal the role

The host can also remove players in the lobby, end a match early, and bring everyone back to the lobby afterwards.

## Design

The interface is drawn as an engineering blueprint. The station renders as a deck plan with hatched cut walls, outlined fixtures and dimension lines. HUD panels are drawing title blocks, the crew list is a parts list, and meetings happen on an incident-report sheet.

Colour carries meaning:

- **Yellow** means live voltage: your next action, or a shock.
- **Red** is reserved for corruption and death.

Type is _Big Shoulders Stencil_ for signage and _Atkinson Hyperlegible_ for everything you read in play. Text colours meet WCAG AA contrast. Controls are at least 44px, keyboard focus is visible, and reduced-motion preferences turn off animation and screen shake.

## Technical notes

- **Server:** Node.js, Express 5 and Socket.IO.
  - `server/game.js` is the authoritative engine. It checks movement against the shared map collision and enforces ranges and cooldowns.
  - It picks shock victims and runs station faults.
  - It never tells a client a role it isn't allowed to know. A Corrupted player's own client only learns it after the first shock.
- **Client:** vanilla JavaScript and Canvas 2D, with no build step.
  - The blueprint is pre-rendered once, and line-of-sight fog is raycast against the map grid.
  - Characters are drawn in code and sounds are synthesised with WebAudio, including a per-room station ambience, so the game ships no image or audio files.
- **Shared code:** `shared/constants.js` and `shared/map.js` are used by both the server and the browser.
- **Reconnects:** refreshing the page or a short Wi-Fi drop gets your seat back. The session lasts 60 seconds mid-match and 15 seconds in the lobby.
- **Health check:** `GET /healthz` reports the phase, player count and uptime.

```
server/   game.js (rules), server.js (HTTP and sockets)
shared/   constants.js, map.js (station layout and collision)
client/   index.html, css/, js/
          art.js (characters), world.js (blueprint pre-render), renderer.js (camera, fog, shocks)
          tasks.js (mini-games), hud.js, menus.js, input.js, net.js, sfx.js, main.js
test/     game.test.js (rules), integration.test.js (socket flow)
```

### Development

```bash
npm test                                                    # unit and integration tests
npm run lint                                                # ESLint
npm run format                                              # Prettier
SB_DEBUG_ROLES="Alice=corrupted,Bob=awakened" npm start     # force roles, local testing only
```

`awakened` starts a player as Corrupted and already aware of it.

`client/tasks-demo.html` lets you try each mini-game on its own. Serve the `client` folder and open it.

The repository root (`index.html`, `style.css`, `script.js`) is the landing page published to GitHub Pages. The game itself always runs from the local server.

## LAN safety

The game is built for trusted local networks. Don't expose the server directly to the internet without adding authentication, TLS and rate limiting in front of it.

## License

MIT
