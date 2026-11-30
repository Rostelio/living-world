// Phase 23 diplomacy probe: node tests/diplomacy23.mjs [years] — pacts, congresses, reputation, schemes
const root = new URL('../src/', import.meta.url).href;
const { G } = await import(root + 'sim/state.js');
const { newGame } = await import(root + 'sim/setup.js');
const { simDay } = await import(root + 'sim/sim.js');
const ev = await import(root + 'sim/events.js');
const years = +(process.argv[2] || 120);
newGame({ seed: 777, size: 'medium', race: 'elves', aiCount: 9 });
const st = () => G.state;
st().civs[0].autoBuild = true; st().civs[0].autoResearch = true;
const seen = { congress: 0, naps: 0, access: 0, guar: 0, broken: 0 };
let lastCg = null;
while (st().day < years * 360) {
  simDay();
  for (const p of [...st().pendingEvents]) ev.resolveEvent(p.id, 0);
  if (st().congress && st().congress !== lastCg) { lastCg = st().congress; seen.congress++; }
}
for (const k in st().diplo) { const r = st().diplo[k]; if (r.nap > st().day) seen.naps++; if (r.access) seen.access++; if (r.guar >= 0) seen.guar++; }
for (const c of st().civs) for (const m of c.memory || []) if (m.kind === 'pact_broken') seen.broken++;
console.log(JSON.stringify(seen));
console.log('congresses:', (st().congressHistory || []).map((h) => `${h.name} Y${Math.floor(h.day / 360)}: ${h.lines.join(' | ')}`).join('\n'));
console.log('reputation:', st().civs.filter((c) => c.alive).map((c) => `${c.baseName} ${Math.round(c.rep)}`).join(', '));
