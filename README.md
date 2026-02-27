# MineGate - Free Minecraft Hosting Website

MineGate is a ready-to-host website for Minecraft server listings with built-in moderation.

## What you asked for

- ✅ Public website for free Minecraft hosting/server listings.
- ✅ Working **Login** and **Register** buttons.
- ✅ Authentication with persistent user accounts.
- ✅ Moderator workflow where moderators decide which servers pass (approved/rejected).
- ✅ Ready for hosting with no external npm dependencies.

## Tech stack

- Node.js built-in HTTP server
- JSON file persistence (`data/db.json`)
- Vanilla HTML/CSS/JS frontend

## Run locally

```bash
npm start
```

Then open: `http://localhost:3000`

## Environment variables

- `PORT` (default `3000`)
- `NODE_ENV=production` (enables secure cookies)
- `MODERATOR_USERNAME` (default `moderator`)
- `MODERATOR_PASSWORD` (default `ChangeMe123!`)

On first startup, a moderator account is auto-created if it doesn't exist.

## Hosting notes

This is ready to deploy on any Node host (Render, Railway, VPS, etc.):

1. Set start command: `npm start`
2. Set environment variables above.
3. Persist the `data` folder between restarts.
