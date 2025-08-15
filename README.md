# Tag Arena — 2 to 10 Player Tag (Demo)

This project is a simple browser-based tag game that supports:
- Local 2-player mode (same keyboard)
- Online multiplayer rooms with 2 to 10 human players
- Adjustable round timer (host sets before starting)
- Player names and colors shown in lobby and in-game

## Quick start (local)

1. Unzip the project folder.
2. `cd 2-player-tag-multiplayer-10players`
3. `npm install`
4. `npm start`
5. Open `http://localhost:3000` in your browser. To test online, open the URL in multiple browsers/devices.

## Deploy to Railway

1. Create a GitHub repo with these files and push the code.
2. Sign in to Railway (https://railway.app) and create a new project.
3. Connect your GitHub repo and deploy. Railway will detect the Node app.
4. Railway will provide a public URL to share with players.

## Notes

- This is a demo/teaching implementation and is not production hardened.
- For better network smoothing, add interpolation & client-side prediction.
- Max players per room is 10. The room can start with 2 players and accept up to 10.
