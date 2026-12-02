# MASKED: Signal Break

**A hidden-traitor party game for your local network. Play on laptops or phones, with 3–12 players.**

Relay Station Kestrel is falling apart, and someone aboard is making it worse. The crew races to repair the station through quick task mini-games, while hidden **Infiltrators** sever crewmates, crawl through conduits and sabotage systems. Find a body or hit the emergency button, argue it out loud, and vote someone out of the airlock.

The twist is **the Masked**. One player is told they're crew, but they're secretly on the Infiltrators' side, and their repairs quietly do nothing. Watch the station-integrity bar when someone says they just finished a task.

## Quick start

You need a current LTS release of Node.js.

```bash
npm install
npm start
```

The server prints the address players should open, for example `http://192.168.1.20:3000`. Everyone on the same Wi-Fi opens that address in a browser, picks a callsign, colour and mask, and the host presses **Launch match**. No internet connection is needed: the fonts and everything else are served locally.

Use `PORT=8080 npm start` to choose another port.

## How to play

| | Crew | Infiltrator |
|---|---|---|
| **Goal** | Finish every crew task, or eject all Infiltrators | Sever crew until you equal their number, or let the reactor melt down |
| **Use** | Do tasks (mini-games), repair sabotage, press the emergency button | Pretend to do decoy tasks |
| **Special** | Report bodies | Sever (kill), Sabotage (lights / comms / reactor), travel by Conduit |

- **The Masked** appears in matches with 5+ players when the setting is on. They see "Crew" and get a normal task list, but their tasks don't fill the bar. Infiltrators know who the Masked is and can't sever them. The Masked wins with the Infiltrators.
- **Ghosts:** dead players float through walls, see everything, and can keep doing tasks for the crew. They can't vote.
- **Meetings:** discussion, then voting, then results and ejection. A tie or a majority skip ejects no one.
- **Sabotage:**
  - *Lights* cuts crew vision. Fix it in Power Junction.
  - *Comms* hides task lists and the integrity bar. Fix it in Comms.
  - *Reactor* means two players must hold the two stabilizer pads in the Reactor at the same time before the countdown ends.

### Controls

| Action | Keyboard | Phone |
|---|---|---|
| Move | WASD / arrows | Drag anywhere on the left half (floating joystick) |
| Use / task / button | E, Space | **Use** button |
| Report | R | **Report** |
| Sever | Q | **Sever** |
| Sabotage menu | F | **Sabotage** |
| Conduit | V | **Conduit** |
| Map | M / Tab | ▦ button |

Phones play in landscape.

### Host settings

In the lobby the host can tune the number of Infiltrators (1–3), the Masked role, sever cooldown, tasks per player, discussion and voting time, emergency meetings, player speed, crew vision, and whether ejections reveal roles. The host can also remove players from the lobby, end a match early (✕), and return everyone to the lobby after a match.

## Technical notes

- **Server:** Node.js, Express 5 and Socket.IO. `server/game.js` is the authoritative match engine. It validates movement against the shared map collision, enforces ranges and cooldowns, and sends each player only what they're allowed to know: positions within their vision, and other players' roles only to the Infiltrators.
- **Client:** vanilla JavaScript and Canvas 2D with no build step. The station is pre-rendered once, and line-of-sight fog uses raycasting against the map grid. Characters are drawn procedurally and sound effects are synthesized with WebAudio, so the game has no image or audio files.
- **Shared code:** `shared/constants.js` and `shared/map.js` are used by both the server and the browser.
- **Reconnects:** refreshing the page or a brief Wi-Fi drop resumes your seat. A session token is kept for 60 seconds mid-match and 15 seconds in the lobby.
- **Health check:** `GET /healthz` reports the phase, player count and uptime.

```
server/   game.js (rules) · server.js (HTTP + sockets)
shared/   constants.js · map.js (Relay Station Kestrel layout + collision)
client/   index.html · css/ · js/
          art.js (characters) · world.js (station pre-render) · renderer.js (camera, fog, effects)
          tasks.js (mini-games) · hud.js · menus.js · input.js · net.js · sfx.js · main.js
test/     game.test.js (rules) · integration.test.js (socket flow)
```

### Development

```bash
npm test                                      # unit + integration tests
SB_DEBUG_ROLES="Alice=infiltrator" npm start  # force roles for local testing only
```

`client/tasks-demo.html` lets you try every mini-game on its own. Serve the `client` folder and open it.

The repository root (`index.html`, `style.css`, `script.js`) is the marketing page published to GitHub Pages. The game itself always runs from the local server.

## LAN safety

This is built for trusted local networks. Don't expose the server directly to the internet without adding authentication, TLS and rate limiting at the edge.

## License

MIT
