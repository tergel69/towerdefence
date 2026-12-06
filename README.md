# Tower Defense | Last Outpost

Build towers along enemy routes, upgrade them between waves, and protect the outpost. The game runs in the browser and saves progress on the current device.

- **Campaign** has authored maps, escalating enemy formations, a tactical forecast, and bonus gold for clean clears.
- **Blitz** is a six-wave run on Forest Switchback. It starts at double speed, gives you more opening gold, and ends with a boss wave.
- **Endless** adds rotating pressure waves every five rounds. The forecast shows their extra enemies and reward, and the local records track finished runs.
- **Daily Challenge** still runs at normal speed with its own constraints.

Pick a tower and select open ground. With the battlefield focused, use the arrow keys to move and Enter to build or inspect. The game checkpoints your board between waves, so Continue restarts an interrupted wave from its opening position.

## Local development

Use Node.js 22.12 or newer on a supported LTS release.

```sh
npm ci
npm start
npm test
npm run build
```

The production build is written to `build/`.
