# Night Machine — MVP experiment

A small, self-contained prototype to test the *feel* of the new game idea: otters living on a moving
machine in an endless night, a three-way power split, and the lever that throws all power to the defenses.

- Play: open `dist/night-machine.html` in a browser (single file, no server needed). `?seed=123` picks a run.
- Rules and every interpretation: [`DESIGN.md`](DESIGN.md). All numbers: `src/sim/config.ts`.

```bash
npm install
npm run typecheck
npm run build      # dist/night-machine.html + dist/selfplay.mjs
npm run selfplay   # headless bots over 24 seeds → fun card table
```

This folder is independent of the main Pocket Rim game (`src/`): nothing here is imported there.
