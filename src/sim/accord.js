// Phase 23 — deeper diplomacy:
//  · reputation: every realm has a word that others weigh (0–100). Breaking alliances and pacts,
//    being caught scheming and being condemned lower it; keeping treaties raises it, and it drifts
//    back towards 60 over the years.
//  · treaties with terms: non-aggression pacts (10 years), mutual military access, and guarantees
//    of independence (the guarantor joins any war against the guaranteed realm).
//  · congresses: every 25 years (or when a great realm calls one) the realms of a region meet and
//    vote on up to three resolutions — condemn an aggressor, a general peace, free seas, an
//    exchange of learning. Votes are weighted by size; gold can sway the undecided.
import { G, S, log, civOf } from './state.js';
import { rel, atWar, allied, opinion, militaryStrength, warsOf, sideOf, makePeace, vassalPair, propose } from './diplomacy.js';
import { remember, repChange } from './memory.js';
import { invalidateMods } from './mods.js';

const YEAR = 360;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const involvesPlayer = (...ids) => ids.includes(S().playerId);
const popOf = (c) => c.settlements.reduce((s, id) => s + (S().settlements[id]?.pop || 0), 0);
const addMod = (c, name, fx, years) => { c.modifiers ??= []; c.modifiers = c.modifiers.filter((m) => m.name !== name); c.modifiers.push({ name, fx, until: S().day + years * YEAR }); invalidateMods(c); };

// ---------------- reputation ----------------
export const repOf = (c) => Math.round(civOf(c)?.rep ?? 60);
export function repLabel(v) { return v >= 80 ? 'Honourable' : v >= 60 ? 'Trusted' : v >= 40 ? 'Uncertain' : v >= 20 ? 'Faithless' : 'Treacherous'; }

// ---------------- treaties ----------------
export const napActive = (a, b) => a !== b && (rel(a, b).nap || 0) > S().day;
export const hasAccess = (a, b) => a !== b && !!rel(a, b).access;
export const guarantees = (g, p) => g !== p && rel(g, p).guar === g; // g guarantees p's independence
export const PACTS = {
  nap: { name: 'Non-aggression pact', icon: '🕊', desc: 'Neither realm may attack the other for 10 years. Breaking it costs 25 reputation.' },
  access: { name: 'Military access', icon: '🚩', desc: 'Our armies may cross each other\'s lands.' },
  guarantee: { name: 'Guarantee of independence', icon: '🛡', desc: 'We pledge to join any war against them.' },
};
export function canPact(a, b, type) {
  const A = civOf(a), B = civOf(b);
  if (!A?.alive || !B?.alive || a === b) return { ok: false, reason: 'Invalid' };
  if (atWar(a, b)) return { ok: false, reason: 'At war' };
  if (!A.contacts?.includes(b) && !A.seaContacts?.includes(b)) return { ok: false, reason: 'No contact' };
  if (type === 'nap' && napActive(a, b)) return { ok: false, reason: 'A pact is already in force' };
  if (type === 'access' && hasAccess(a, b)) return { ok: false, reason: 'Already granted' };
  if (type === 'guarantee') {
    if (guarantees(a, b)) return { ok: false, reason: 'Already guaranteed' };
    if (vassalPair(a, b) || allied(a, b)) return { ok: false, reason: 'Already bound to us' };
    if (militaryStrength(b) > militaryStrength(a) * 0.9) return { ok: false, reason: 'They need no protector' };
  }
  return { ok: true };
}
export function evaluatePact(from, to, type, add) {
  const T = civOf(to), op = opinion(from, to), P = T.personality;
  const ratio = militaryStrength(from) / Math.max(1, militaryStrength(to));
  if (type === 'nap') {
    add('Opinion', op * 0.5); add('Base interest', 8);
    if (ratio > 1.3) add('They fear us', clamp((ratio - 1) * 12, 0, 18));
    if (P === 'defensive' || P === 'diplomatic') add('Peaceful', 10);
    if (P === 'militaristic' || P === 'expansionist') add('Warlike', -14);
    if (T.rival === from) add('Rivals', -30);
    if (T.ambition?.def === from) add('Has designs on us', -25);
  } else if (type === 'access') {
    add('Opinion', op * 0.6); add('Reluctance', -12);
    if (allied(from, to)) add('Allies', 30);
    if (P === 'isolationist') add('Isolationist', -25);
    if (ratio > 1.6) add('Our armies worry them', -10);
  } else if (type === 'guarantee') {
    add('Opinion', op * 0.4); add('Welcome protection', 20);
    if (ratio > 2) add('A mighty protector', 10);
    if (P === 'isolationist') add('Isolationist', -20);
    if (T.rival === from) add('Rivals', -40);
  }
  add('Our reputation', ((civOf(from).rep ?? 60) - 60) * 0.5);
}
export function signPact(a, b, type) {
  const st = S(), r = rel(a, b), A = civOf(a), B = civOf(b);
  if (type === 'nap') { r.nap = st.day + 10 * YEAR; r.napFrom = st.day; }
  else if (type === 'access') r.access = true;
  else if (type === 'guarantee') r.guar = a;
  const text = { nap: `${A.displayName} and ${B.displayName} sign a non-aggression pact for ten years.`, access: `${A.displayName} and ${B.displayName} grant each other military access.`, guarantee: `${A.displayName} guarantees the independence of ${B.displayName}.` }[type];
  log(text, { civ: involvesPlayer(a, b) ? st.playerId : a, type: involvesPlayer(a, b) ? 'good' : 'world', toast: involvesPlayer(a, b) });
}
export function cancelPact(a, b, type) {
  const r = rel(a, b);
  if (type === 'nap' && napActive(a, b)) { r.nap = 0; repChange(civOf(a), -10); r.grudge += 10; remember(b, a, 'pact_broken'); }
  else if (type === 'access') { r.access = false; r.grudge += 3; }
  else if (type === 'guarantee' && guarantees(a, b)) { r.guar = -1; repChange(civOf(a), -5); r.grudge += 8; }
}
// called by declareWar: a pact broken by war, and the guarantors of the defender
export function onWarDeclared(w, a, b) {
  const st = S();
  if (napActive(a, b)) {
    rel(a, b).nap = 0;
    repChange(civOf(a), -25);
    civOf(a).stability -= 5;
    remember(b, a, 'pact_broken');
    for (const c of st.civs) if (c.alive && c.id !== a && c.id !== b && c.contacts?.includes(a)) rel(c.id, a).grudge += 6;
    log(`${civOf(a).displayName} breaks its non-aggression pact with ${civOf(b).displayName}! Its word is worth less now.`, { civ: involvesPlayer(a, b) ? st.playerId : a, type: involvesPlayer(a) ? 'bad' : 'world', toast: involvesPlayer(a, b) });
  }
  for (const c of st.civs) {
    if (!c.alive || c.id === a || c.id === b || w.att.includes(c.id) || w.def.includes(c.id) || !guarantees(c.id, b)) continue;
    if (allied(c.id, a)) rel(c.id, a).ally = false;
    w.def.push(c.id);
    repChange(c, 4);
    if (involvesPlayer(c.id, a, b)) log(`${c.displayName} honours its guarantee and joins the war against ${civOf(a).displayName}.`, { civ: st.playerId, type: 'info', toast: true });
  }
}

// ---------------- congresses ----------------
export const RESOLUTIONS = {
  condemn: { name: 'Condemn {t}', icon: '⚖', desc: 'The aggressor loses 15 reputation, suffers −5 stability for 10 years, and every realm that votes for it bears a grudge against them.' },
  peace: { name: 'A general peace', icon: '🕊', desc: 'Every war between members that has lasted two years or more ends in a white peace.' },
  free_seas: { name: 'Free seas', icon: '⚓', desc: 'Trade flows freely: realms that vote for it earn +8% gold for 15 years, and pirates find fewer havens.' },
  learning: { name: 'Exchange of learning', icon: '📚', desc: 'Scholars travel freely: realms that vote for it gain +10% knowledge for 10 years.' },
};
export const resName = (res) => RESOLUTIONS[res.k].name.replace('{t}', civOf(res.target)?.baseName || '—');
export function congressWeight(c) { return Math.round((1 + Math.sqrt(popOf(c) / 800) + c.settlements.length * 0.25) * 10) / 10; }
function membersFor(host) {
  const H = civOf(host);
  const set = new Set([host, ...(H.contacts || []), ...(H.seaContacts || [])]);
  return [...set].filter((id) => { const c = civOf(id); return c?.alive && !c.rebel; });
}
function aiVote(c, res) {
  const id = c.id, P = c.personality;
  if (res.k === 'condemn') {
    const t = res.target;
    if (id === t) return -1;
    if (allied(id, t) || vassalPair(id, t)) return -1;
    if (c.rival === t || opinion(id, t) < -10) return 1;
    if ((c.ae || 0) > 10) return -1;
    return opinion(id, t) < 20 ? 1 : 0;
  }
  if (res.k === 'peace') {
    const ws = warsOf(id).filter((w) => !w.civil);
    if (ws.length) { const w = ws[0], my = sideOf(w, id) === 'att' ? w.score : -w.score; return my > 20 ? -1 : 1; }
    return P === 'militaristic' || P === 'expansionist' ? -1 : P === 'diplomatic' || P === 'defensive' || P === 'trader' ? 1 : 0;
  }
  if (res.k === 'free_seas') {
    if (P === 'isolationist') return -1;
    const port = c.settlements.some((s) => S().settlements[s]?.buildings?.port);
    if (port || P === 'trader') return 1;
    return P === 'militaristic' || P === 'expansionist' ? -1 : 0; // free seas favour the merchants, not the armies
  }
  if (res.k === 'learning') {
    const avg = S().civs.filter((x) => x.alive).reduce((s, x) => s + x.techs.length, 0) / Math.max(1, S().civs.filter((x) => x.alive).length);
    return c.techs.length > avg * 1.08 ? -1 : c.techs.length < avg * 0.92 ? 1 : (P === 'isolationist' ? -1 : 0);
  }
  return 0;
}
function pickResolutions(members) {
  const st = S(), out = [];
  const agg = members.map(civOf).filter((c) => (c.ae || 0) > 8 || (c.rep ?? 60) < 35).sort((a, b) => (b.ae || 0) - (b.rep ?? 60) * 0.2 - ((a.ae || 0) - (a.rep ?? 60) * 0.2))[0];
  if (agg) out.push({ k: 'condemn', target: agg.id });
  if (st.wars.some((w) => !w.civil && st.day - w.start > 2 * YEAR && [...w.att, ...w.def].some((c) => members.includes(c)))) out.push({ k: 'peace' });
  for (const k of G.rng.chance(0.5) ? ['free_seas', 'learning'] : ['learning', 'free_seas']) if (out.length < 3) out.push({ k });
  return out;
}
export function canCallCongress(c) {
  const st = S();
  if (st.congress) return { ok: false, reason: 'A congress is already sitting' };
  if (st.day - (st.lastCongress ?? -99999) < 15 * YEAR) return { ok: false, reason: `The last congress met too recently (every 15 years at most)` };
  const members = membersFor(c.id);
  if (members.length < 3) return { ok: false, reason: 'Too few realms know us to answer the call' };
  const rank = [...st.civs].filter((x) => x.alive && !x.rebel).sort((a, b) => congressWeight(b) - congressWeight(a)).findIndex((x) => x.id === c.id);
  if (rank > 2) return { ok: false, reason: 'Only the three greatest realms can call a congress' };
  const cost = congressCost(c);
  if (c.treasury < cost) return { ok: false, reason: `Costs ${cost} gold` };
  return { ok: true, cost };
}
export const congressCost = (c) => Math.round(150 + Math.max(0, (c.last?.tax || 0)) * 2);
export function openCongress(host, called = false) {
  const st = S(), H = civOf(host), members = membersFor(host);
  if (members.length < 3) return null;
  const res = pickResolutions(members);
  for (const r of res) { r.votes = {}; for (const m of members) if (!civOf(m).isPlayer) r.votes[m] = aiVote(civOf(m), r); }
  const name = H.settlements.length ? st.settlements[H.capital]?.name || H.baseName : H.baseName;
  st.congress = { host, name: `Congress of ${name}`, day: st.day, ends: st.day + 60, members, res, called };
  st.lastCongress = st.day;
  const p = st.playerId;
  if (members.includes(p)) log(`📜 The ${st.congress.name} convenes${called ? ` at the call of ${H.displayName}` : ''}. Cast your votes in the Diplomacy panel.`, { civ: p, type: 'info', toast: true });
  return st.congress;
}
export function callCongress(c) {
  const ok = canCallCongress(c);
  if (!ok.ok) return ok;
  c.treasury -= ok.cost;
  openCongress(c.id, true);
  return { ok: true };
}
export function tally(res, members) {
  let yes = 0, no = 0;
  for (const m of members) { const v = res.votes[m] || 0, w = congressWeight(civOf(m)); if (v > 0) yes += w; else if (v < 0) no += w; }
  return { yes: Math.round(yes * 10) / 10, no: Math.round(no * 10) / 10 };
}
export function voteCongress(c, i, v) {
  const cg = S().congress;
  if (!cg || !cg.members.includes(c.id) || !cg.res[i]) return;
  cg.res[i].votes[c.id] = v;
}
export const lobbyCost = (c) => Math.round(60 + Math.max(0, c.last?.tax || 0) * 0.8);
// gold to the undecided: realms abstaining that do not dislike us come over to our side
export function lobby(c, i, side) {
  const cg = S().congress, res = cg?.res[i];
  if (!res) return { ok: false, reason: 'No such resolution' };
  const cost = lobbyCost(c);
  if (c.treasury < cost) return { ok: false, reason: `Costs ${cost} gold` };
  const swayed = cg.members.filter((m) => m !== c.id && !civOf(m).isPlayer && !res.votes[m] && opinion(m, c.id) > -5 && !(res.k === 'condemn' && m === res.target));
  if (!swayed.length) return { ok: false, reason: 'Nobody left to sway' };
  c.treasury -= cost;
  for (const m of swayed) res.votes[m] = side;
  (res.lobby ??= {})[c.id] = side;
  return { ok: true, n: swayed.length };
}
function resolveCongress() {
  const st = S(), cg = st.congress;
  st.congress = null;
  const p = st.playerId, mine = cg.members.includes(p);
  const lines = [];
  for (const res of cg.res) {
    const { yes, no } = tally(res, cg.members);
    const pass = yes > no && yes > 0;
    lines.push(`${RESOLUTIONS[res.k].icon} ${resName(res)}: ${pass ? 'passed' : 'rejected'} (${yes}–${no})`);
    if (!pass) continue;
    const yesV = cg.members.filter((m) => (res.votes[m] || 0) > 0);
    if (res.k === 'condemn') {
      const T = civOf(res.target);
      repChange(T, -15);
      addMod(T, 'Condemned by the congress', { stability: -5 }, 10);
      for (const m of yesV) { rel(m, T.id).grudge += 10; remember(T.id, m, 'condemned_us'); }
    } else if (res.k === 'peace') {
      for (const w of [...st.wars]) if (!w.civil && st.day - w.start > 2 * YEAR && [...w.att, ...w.def].some((c) => cg.members.includes(c))) makePeace(w, { type: 'white' });
    } else if (res.k === 'free_seas') {
      st.freeSeas = st.day + 15 * YEAR;
      for (const m of yesV) addMod(civOf(m), 'Free seas', { gold: 0.08 }, 15);
    } else if (res.k === 'learning') {
      for (const m of yesV) addMod(civOf(m), 'Exchange of learning', { knowledge: 0.1 }, 10);
    }
  }
  for (const m of cg.members) repChange(civOf(m), 1); // taking part in the concert of nations
  const H = civOf(cg.host);
  if (mine || H.isPlayer) log(`📜 The ${cg.name} closes. ${lines.join(' · ')}`, { civ: p, type: 'info', toast: true });
  else log(`📜 The ${cg.name} closes among the realms of ${H.baseName}'s world.`, { civ: cg.host, type: 'world' });
  (st.congressHistory ??= []).push({ name: cg.name, day: cg.day, lines });
  if (st.congressHistory.length > 12) st.congressHistory.shift();
}

// ---------------- monthly / yearly ----------------
export function accordMonthly() {
  const st = S();
  if (st.congress && st.day >= st.congress.ends) resolveCongress();
  if (!st.congress && st.day >= (st.nextCongress ?? 30 * YEAR)) {
    st.nextCongress = st.day + 25 * YEAR;
    const host = [...st.civs].filter((c) => c.alive && !c.rebel).sort((a, b) => congressWeight(b) - congressWeight(a))[0];
    if (host) openCongress(host.id);
  }
  // pacts that ran their course: kept faith
  for (const k in st.diplo || {}) {
    const r = st.diplo[k];
    if (r.nap && r.nap <= st.day && r.nap > st.day - 30) {
      const [a, b] = k.split('-').map(Number);
      for (const c of [a, b]) if (civOf(c)?.alive) repChange(civOf(c), 4);
    }
    if (r.guar >= 0 && r.guar != null) { const [a, b] = k.split('-').map(Number); if (!civOf(a)?.alive || !civOf(b)?.alive) r.guar = -1; }
  }
}
export function accordYearly(civ) {
  if (!civ.alive) return;
  civ.rep = (civ.rep ?? 60) + (60 - (civ.rep ?? 60)) * 0.06;
  if (civ.isPlayer || civ.rebel) return;
  const rng = G.rng, P = civ.personality;
  for (const c of civ.contacts || []) {
    const o = civOf(c);
    if (!o?.alive || o.rebel || atWar(civ.id, c)) continue;
    const op = opinion(civ.id, c);
    const offer = (type, chance) => { if (rng.chance(chance) && canPact(civ.id, c, type).ok) propose(civ.id, c, type); };
    if (!napActive(civ.id, c) && op > 0 && P !== 'militaristic') offer('nap', P === 'defensive' || P === 'diplomatic' ? 0.25 : 0.1);
    if (allied(civ.id, c) && !hasAccess(civ.id, c)) offer('access', 0.4);
    if (op > 25 && militaryStrength(civ.id) > militaryStrength(c) * 1.8 && (P === 'diplomatic' || P === 'defensive')) offer('guarantee', 0.1);
    if (hasAccess(civ.id, c) && op < -20 && !allied(civ.id, c)) cancelPact(civ.id, c, 'access');
  }
  // the AI lobbies at congresses for what it voted
  const cg = S().congress;
  if (cg && cg.members.includes(civ.id) && civ.treasury > lobbyCost(civ) * 6 && rng.chance(0.15)) {
    const i = cg.res.findIndex((r) => (r.votes[civ.id] || 0) !== 0);
    if (i >= 0) lobby(civ, i, cg.res[i].votes[civ.id]);
  }
}
export function ensurePhase23(st) {
  for (const c of st.civs) c.rep ??= 60;
  st.congress ??= null;
  if (st.nextCongress == null) st.nextCongress = Math.max(30 * YEAR, st.day + 5 * YEAR);
  for (const k in st.diplo || {}) { const r = st.diplo[k]; r.guar ??= -1; }
}
