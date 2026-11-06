# MASKED: Signal Break

**A LAN multiplayer sci-fi social chaos game where players don't know their own roles.**

![Game Type](https://img.shields.io/badge/Type-LAN%20Multiplayer-red)
![Players](https://img.shields.io/badge/Players-2--8-blue)
![Tech](https://img.shields.io/badge/Tech-Node.js%20%2B%20Socket.io-green)

## 🎮 Concept

You're a crew member on a failing space station. You have abilities, but you don't know your role. Are you a **Saboteur** destroying the station? An **Engineer** trying to save it? An **Observer** gathering intel? Or a **Chaos Variable** causing unpredictable mayhem?

**You must figure out your role by observing what happens when you use your abilities.**

The same ability (like "Overload Panel") has different effects depending on your hidden role:
- **Saboteur**: Panel sparks violently, stability drops
- **Engineer**: Panel flickers briefly, stability increases
- **Observer**: Panel hums loudly, no stability change
- **Chaos Variable**: Panel behavior unpredictable

Confusion, self-doubt, and social chaos ensue. That's the fun.

## 🚀 Quick Start

### Host a Game

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start the server:**
   ```bash
   npm start
   ```

Use `PORT` to select a different listening port, or use `0` to let the OS
choose an available port:

```bash
PORT=8080 npm start
```

Requires a current LTS release of Node.js and npm.

3. **Find your local IP address:**
   - **Windows**: Open Command Prompt and run `ipconfig`
   - **Mac/Linux**: Open Terminal and run `ifconfig`
   - Look for your local IP (usually `192.168.x.x`)

4. **Share your IP with players:**
   - Tell them to connect to: `http://[YOUR_IP]:3000`
   - Example: `http://192.168.1.100:3000`

### Join a Game

1. **Connect to the same Wi-Fi network** as the host
2. **Open a browser** and go to: `http://[HOST_IP]:3000`
3. **Enter your name** and join the lobby
4. **Wait for the host** to start the game

## 🎯 How to Play

### Movement
- **WASD** or **Arrow Keys** to move around the station

### Abilities
- Press **1** or **2** to use your abilities
- You'll see what they're called, but not what they do
- Observe the effects to figure out your role

### Accusation
- **Click on a player** to select them
- Click **"Mark as Unstable"** to accuse them
- Accused players cause environmental glitches (doors malfunction, lights flicker)

### Win Conditions
- **Chaos Alignment** (Saboteur, Chaos Variable): Win if station stability reaches 0
- **Crew Alignment** (Engineer, Observer): Win if stability is maintained above 70% for the last 2 minutes

### Match Duration
- **8-10 minutes** per match
- Timer shown at top of screen
- Minimum **2 players** to start (recommended 4-8 for best experience)

## 🛠️ Technical Details

### Stack
- **Server**: Node.js + Express + Socket.io
- **Client**: HTML5 Canvas + Vanilla JavaScript
- **Networking**: LAN over Wi-Fi (no internet required)

### Architecture
- **Server tick rate**: 20 Hz (authoritative game state)
- **Client render rate**: 60 FPS (smooth visuals)
- **Client-side prediction** for responsive movement

### Project Structure
```
.
├── server/
│   ├── server.js           # Main server + Socket.io
│   ├── gameState.js        # Authoritative game state
│   ├── roleSystem.js       # Role assignment & abilities
│   └── stationSystems.js   # Station mechanics
├── client/
│   ├── lobby.html          # Lobby page
│   ├── index.html          # Game page
│   ├── css/
│   │   └── style.css       # Sci-fi styling
│   └── js/
│       ├── lobby.js        # Lobby logic
│       ├── networking.js   # Socket.io client
│       ├── input.js        # Player controls
│       ├── renderer.js     # Canvas rendering
│       ├── ui.js           # HUD management
│       └── main.js         # Game loop
├── shared/
│   └── constants.js        # Shared constants
├── package.json
└── README.md
```

## 🧪 Development and Testing

Run the server in development mode:

```bash
npm run dev
```

Run the automated game-state tests:

```bash
npm test
```

The server is authoritative: movement, ability use, accusations, and system
interactions are validated on the server. Clients should treat command errors
as recoverable UI feedback rather than assuming a command succeeded.

## 🔁 Reconnection and Match Lifecycle

After joining, the lobby receives a short-lived reconnect token and stores it
for the current browser session. Game-page reconnects use that token instead of a player name. Tokens expire
five minutes after disconnect. Invalid or already-active tokens require
returning to the lobby and joining again.

Matches move through lobby, starting, in-game, and ended phases. The host can
reset an ended match with the **Start Rematch** control before starting
another round. The server also shuts down its game loop and Socket.IO clients
cleanly on SIGINT/SIGTERM.

The browser loads map dimensions, movement speed, cooldowns, and match
duration from `shared/constants.js`, keeping client behavior aligned with the
authoritative server configuration.

The server exposes `GET /healthz` for a basic readiness check. It reports
server status, current phase, connected-player count, and process uptime
without exposing player names, roles, or game state.

## 🔐 LAN Safety

This project is intended for trusted local networks. Do not expose the server
directly to the public internet without adding authentication, TLS, a
firewall policy, and stronger session management. Keep dependencies current
and run `npm audit` when upgrading the runtime.

## 🎨 Features

### Core Mechanics
- ✅ Hidden role assignment (4 roles: Saboteur, Engineer, Observer, Chaos Variable)
- ✅ 8 unique abilities with role-dependent effects
- ✅ Station stability system
- ✅ Accusation mechanic with environmental reactions
- ✅ Win condition detection

### Visual Polish
- ✅ Top-down 2D sci-fi aesthetic
- ✅ Emergency red lighting
- ✅ Flickering lights and rotating alarms
- ✅ Particle effects (sparks, glitches)
- ✅ Screen shake on ability use
- ✅ Malfunction indicators on systems

### Multiplayer
- ✅ LAN hosting via Wi-Fi
- ✅ 4-8 player support
- ✅ Lobby system with player list
- ✅ Host controls
- ✅ Graceful disconnect handling

## 🐛 Troubleshooting

### Can't connect to server
- Make sure all devices are on the **same Wi-Fi network**
- Check that the server is running (`npm start`)
- Verify the IP address is correct
- Try disabling firewall temporarily

### Game is laggy
- Ensure stable Wi-Fi connection
- Close other applications using network
- Reduce number of players if needed

### Abilities not working
- Make sure you're in an active game (not just lobby)
- Check browser console for errors (F12)

## 📝 Game Design Notes

### Why Hidden Roles?
Traditional social deduction games tell you your role upfront. This creates a different dynamic: **you must deduce your own role through gameplay**. This leads to:
- Genuine confusion and doubt
- Hilarious misunderstandings
- Emergent social chaos
- Satisfying "aha!" moments

### Why Subtle Effects?
Ability effects are intentionally ambiguous. A panel "sparking violently" vs "flickering briefly" is subtle enough that you might not immediately realize you're the saboteur. This maintains the mystery longer.

### Why No Voting?
Instead of emergency meetings and voting, we use **environmental reactions**. Accused players cause systems to malfunction around them. This keeps everyone active and engaged rather than sitting in a tribunal.

## 🎉 End Game

After each match, the **reveal screen** shows:
- Everyone's actual roles
- Ability usage logs
- Major events timeline

This is where players yell: **"WAIT... I THINK I WAS THE PROBLEM!"**

## 📜 License

MIT License - Feel free to modify and share!

## 🙏 Credits

Created for LAN party chaos and confusion.

---

**Have fun, and remember: trust no one, not even yourself.** 🚨
