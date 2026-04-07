# Blade & Ember

Blade & Ember is a lightweight browser-based 3D arena duel built with Three.js, Express, and Socket.IO. Two fighters battle in a circular arena with melee attacks, fireballs, dodges, jumping, and a lava hazard ring. Extra players automatically become spectators, and a bot joins after a short delay when you are alone.

## Features

- Real-time multiplayer duels over Socket.IO
- Three.js arena rendered directly in the browser with no build step
- Animated plague doctor fighter model with imported GLB clips
- Sword attacks, fireballs, dodge movement, jumping, and lock-on camera
- Automatic matchmaking where the first two players fight and extra players spectate
- Solo fallback bot after 5 seconds
- Round resets and a persistent win scoreboard
- Keyboard, mouse, and gamepad support

## Tech Stack

- Node.js
- Express
- Socket.IO
- Three.js
- Plain ES modules on the client

## Getting Started

### Requirements

- Node.js
- npm

### Install

```bash
npm install
```

### Run

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

To test multiplayer locally, open the game in two browser windows or on two devices connected to the same server. If only one human player is connected, a bot enters the arena after a short delay.

## Controls

### Keyboard and Mouse

- `WASD`: move
- `Mouse`: look around
- `Click`: lock pointer
- `Q`: toggle lock-on
- `Left Click`: sword attack
- `Right Click`: fireball
- `Shift`: dodge
- `Space`: jump

### Controller

- Left stick: move
- Right stick: look
- `RT`: sword attack
- `LT`: fireball
- `B`: dodge
- `A`: jump

### Spectator Camera

- `WASD`: move
- `Space`: move up
- `Ctrl` or `C`: move down
- Mouse / right stick: look

## Gameplay Rules

- Fighters start with `100 HP`
- Sword attacks deal close-range damage and have a short cooldown
- Fireballs travel forward, deal damage on hit, and have a longer cooldown
- Dodging gives a burst of speed and brief invulnerability
- The arena edge is safe, but the outer lava ring damages and knocks players back
- When one fighter remains alive, they win the round
- Wins are tracked on the in-game scoreboard

## Project Structure

```text
.
|-- client/
|   |-- index.html      # HUD, join screen, controls text
|   |-- main.js         # scene setup, input, camera, UI sync
|   |-- player.js       # character loading, animation, player visuals
|   |-- combat.js       # fireball and hit effect visuals
|   `-- network.js      # Socket.IO client wrapper
|-- server/
|   `-- server.js       # matchmaking, combat rules, simulation, state sync
|-- assets/
|   |-- Meshes/         # fighter model
|   |-- Animations/     # imported animation clips
|   `-- Textures/       # character texture
`-- package.json
```

## How It Works

- The Express server hosts the client, assets, and Three.js vendor files
- Socket.IO sends player input to the server and streams the authoritative game state back to clients
- The server handles movement, cooldowns, damage, hazards, match resets, spectator assignment, and bot behavior
- The client focuses on rendering, camera behavior, animation playback, HUD updates, and local input collection

## Scripts

- `npm start`: start the game server on port `3000`

## Notes

- There is no frontend build pipeline; the browser loads modules directly from `client/`
- Three.js example utilities are served from `node_modules/three` through the `/vendor` route
- The project name in `package.json` is `webgl-duel`, while the in-game title is `Blade & Ember`
