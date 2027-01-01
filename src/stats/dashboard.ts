/**
 * Page /stats : BACK-OFFICE (connexion obligatoire, voir ./admin.ts), avec la
 * rubrique régate/challenge puis le tableau de bord des statistiques.
 * Lit GET /api/stats (server/stats-server.mjs) et affiche chiffres clés,
 * parties par jour, temps par allure et liste des dernières parties.
 */
import { POINTS_OF_SAIL } from './summary';
import { STATS_API } from './api';
import { AuthError, adminFetch, loadRegatta, loadSettings, login, logout } from './admin';

interface Session {
  id: string;
  startedAt: string;
  ip?: string;
  pseudo?: string;
  /** Partie lancée sur un téléphone (absent pour les anciennes parties). */
  mobile?: boolean;
  windKmh: number;
  windFromDeg: number;
  ended: boolean;
  s: Record<string, number> & { posPct: number[] } | null;
}
interface PlayerRow {
  pseudo: string;
  sessions: number;
  sailingS: number;
  regattas: number;
  regattasFinished: number;
  engineStarts: number;
  dockings: number;
  lastAt: string;
}
interface Dashboard {
  generatedAt: string;
  totals: Record<string, number>;
  posPct: number[];
  perDay: { date: string; count: number }[];
  byPlayer?: PlayerRow[];
  /** Toutes les parties jouées sans compte, ensemble. */
  noAccount?: PlayerRow | null;
  timesByPlayer?: Record<string, number>;
  pilote?: {
    totals: { visits: number; last24h: number; last7d: number; distinctIps: number; avgDurationS: number; totalDurationS: number; late: number };
    visits: { startedAt: string; ip: string; durationS: number; ended: boolean; late?: boolean }[];
  };
  byIp?: { ip: string; pseudos?: string[]; sessions: number; durationS: number; sailingS: number; lastAt: string }[];
  sessions: Session[];
}

const POS_LABELS: Record<string, string> = {
  'vent-debout': 'Vent debout', pres: 'Près', 'bon-plein': 'Bon plein', travers: 'Travers',
  largue: 'Largue', 'grand-largue': 'Grand largue', 'vent-arriere': 'Vent arrière',
};
const nf = (d = 0) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d });
const n0 = nf(0), n1 = nf(1);
const dateFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });

function duration(s: number): string {
  s = Math.round(s);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')}`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
const esc = (x: string) => x.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const tip = document.getElementById('tip')!;
function showTip(e: MouseEvent, html: string): void {
  tip.innerHTML = html;
  tip.hidden = false;
  tip.style.left = `${Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8)}px`;
  tip.style.top = `${e.clientY - tip.offsetHeight - 10}px`;
}
const hideTip = () => { tip.hidden = true; };

function tiles(t: Record<string, number>): void {
  const items: [string, string, string?][] = [
    [n0.format(t.sessions!), 'parties lancées', `${n0.format(t.last24h!)} sur 24 h · ${n0.format(t.last7d!)} sur 7 jours · ${n0.format(t.distinctIps ?? 0)} adresses IP`],
    [duration(t.avgDurationS!), 'durée moyenne', `médiane ${duration(t.medianDurationS!)}`],
    [duration(t.totalSailingS!), 'temps de navigation cumulé', `${n1.format(t.totalDistanceNm!)} milles parcourus`],
    [`${n1.format(t.avgSpeedKn!)} nd`, 'vitesse moyenne', `record ${n1.format(t.maxSpeedKn!)} nd`],
    [`${n0.format(t.avgWindKmh!)} km/h`, 'vent moyen rencontré', `${n0.format(t.avgStartWindKmh!)} km/h tiré au départ`],
    [`${n0.format(t.avgJibPct!)} %`, 'génois déroulé en moyenne', `soit ${n1.format(t.avgJibM2!)} m²`],
    [`${n0.format(t.avgMainPct!)} %`, 'grand-voile établie en moyenne', 'ris compris'],
    [n0.format(t.reefsTaken!), 'ris pris', `dans ${n0.format(t.sessionsWithReef!)} parties`],
    [n1.format(t.avgTacks!), 'virements / empannages par partie'],
    [`${n0.format(t.avgHeelDeg!)}°`, 'gîte moyenne'],
    [`${n0.format(t.luffPct!)} %`, 'du temps une voile faseye'],
    [`${n0.format(t.cockpitPct!)} %`, 'du temps en vue cockpit', `utilisée dans ${n0.format(t.sessionsWithCockpit!)} parties`],
    [`${n0.format(t.fastPct!)} %`, 'du temps en vitesse ×2'],
    [`${n0.format(t.spiPct ?? 0)} %`, 'du temps sous spi', `envoyé dans ${n0.format(t.sessionsWithSpi ?? 0)} parties`],
    [n1.format(t.avgResets!), 'réinitialisations par partie', `vent modifié dans ${n0.format(t.sessionsWindChanged!)} parties`],
  ];
  document.getElementById('tiles')!.innerHTML = items
    .map(([v, l, s]) => `<div class="tile"><div class="v">${v}</div><div class="l">${l}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`)
    .join('');
}

function perDayChart(days: { date: string; count: number }[]): void {
  const W = 1000, H = 200, L = 32, B = 22, T = 8;
  const max = Math.max(1, ...days.map((d) => d.count));
  const step = max <= 5 ? 1 : Math.ceil(max / 4 / 5) * 5;
  const top = Math.ceil(max / step) * step;
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const bw = (W - L) / days.length;
  let svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Parties lancées par jour">`;
  for (let v = 0; v <= top; v += step) svg += `<line class="grid" x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  days.forEach((d, i) => {
    const x = L + i * bw;
    const h = y(0) - y(d.count);
    const [yy, mm, dd] = d.date.split('-');
    const r = Math.min(4, h, (bw - 4) / 2);
    const bx = x + 2, bwid = bw - 4, by = y(d.count);
    // Barre arrondie en haut seulement (bout de donnée), ancrée sur la ligne de base.
    const path = h > 0
      ? `M${bx},${y(0)} V${by + r} Q${bx},${by} ${bx + r},${by} H${bx + bwid - r} Q${bx + bwid},${by} ${bx + bwid},${by + r} V${y(0)} Z`
      : '';
    svg += `<g data-i="${i}"><rect class="hit" x="${x}" y="${T}" width="${bw}" height="${H - T - B}"/>${path ? `<path class="bar" d="${path}"/>` : ''}</g>`;
    if (i % 5 === 4 || i === days.length - 1) svg += `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${dd}/${mm}</text>`;
    void yy;
  });
  svg += '</svg>';
  const host = document.getElementById('perDay')!;
  host.innerHTML = svg;
  host.querySelectorAll<SVGGElement>('g[data-i]').forEach((g) => {
    const d = days[Number(g.dataset.i)]!;
    const [yy, mm, dd] = d.date.split('-');
    g.addEventListener('mousemove', (e) => showTip(e, `${dd}/${mm}/${yy} : <b>${d.count}</b> partie${d.count > 1 ? 's' : ''}`));
    g.addEventListener('mouseleave', hideTip);
  });
}

function posBars(pct: number[]): void {
  const max = Math.max(1, ...pct);
  document.getElementById('pos')!.innerHTML = POINTS_OF_SAIL.map((p, i) => {
    const v = pct[i] ?? 0;
    return `<span>${POS_LABELS[p]}</span><div class="track"><div class="fill" style="width:${(v / max) * 100}%"></div></div><span class="num">${n0.format(v)} %</span>`;
  }).join('');
}

/** Spi d'une partie : durée en l'air et nombre d'envois, ou « — » s'il n'a pas servi (ou partie d'avant le spi). */
function spiCell(s: Record<string, number>): string {
  if (!s.spiSets) return '<span class="dim">—</span>';
  return `${duration(s.spiS ?? 0)} (${n0.format(s.spiPct ?? 0)} %)${s.spiSets > 1 ? ` · ${s.spiSets} envois` : ''}`;
}

function list(sessions: Session[], total: number): void {
  document.getElementById('listNote')!.textContent = sessions.length < total ? `(les ${sessions.length} plus récentes sur ${total})` : `(${total})`;
  const head = ['Début', 'Joueur', 'IP', 'En mer', 'Distance', 'Vit. moy.', 'Vit. max', 'Vent moy.', 'Génois', 'GV', 'Ris pris', 'Virements', 'Gîte moy.', 'Spi', 'Cockpit', 'Fin'];
  const rows = sessions.map((x) => {
    const s = x.s;
    const tr = x.mobile ? ' class="mobile"' : '';
    const tag = x.mobile ? ' <span class="mobile-tag" title="Partie lancée sur un téléphone">📱 mobile</span>' : '';
    const start = `<td>${esc(dateFmt.format(new Date(x.startedAt)))}${tag}</td><td>${x.pseudo ? esc(x.pseudo) : '<span class="dim">—</span>'}</td><td>${esc(x.ip || '?')}</td>`;
    if (!s) return `<tr${tr}>${start}<td class="dim" colspan="13" style="text-align:left">pas de résumé reçu</td></tr>`;
    return `<tr${tr}>${start}<td>${duration(s.sailingS!)}</td><td>${nf(2).format(s.distanceNm!)} M</td>`
      + `<td>${n1.format(s.avgSpeedKn!)} nd</td><td>${n1.format(s.maxSpeedKn!)} nd</td><td>${n0.format(s.avgWindKmh!)} km/h</td>`
      + `<td>${n0.format(s.avgJibPct!)} %</td><td>${n0.format(s.avgMainPct!)} %</td><td>${n0.format(s.reefsTaken!)}${s.maxReef ? ` (max ${s.maxReef})` : ''}</td>`
      + `<td>${n0.format(s.tacks!)}</td><td>${n0.format(s.avgHeelDeg!)}°</td><td>${spiCell(s)}</td><td>${n0.format(s.cockpitPct!)} %</td><td>${x.ended ? 'fermée' : '<span class="dim">en cours ?</span>'}</td></tr>`;
  });
  document.getElementById('list')!.innerHTML = `<thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody>`;
}

function playerTable(rows: PlayerRow[], noAccount: PlayerRow | null, times: Record<string, number>): void {
  document.getElementById('playerNote')!.textContent = `(${rows.length} joueurs connectés · régates comptées depuis le 29/12/2026, moteur et accostages depuis la version du 31/12/2026)`;
  const head = ['Joueur', 'Parties', 'En mer', 'Régates lancées', 'Arrivées', 'Non terminées', 'Temps enregistrés (total)', 'Démarrages moteur', 'Accostages réussis', 'Dernière partie'];
  const body = [...rows, ...(noAccount ? [noAccount] : [])].map((g) => `<tr><td>${g === noAccount ? '<span class="dim">sans compte</span>' : esc(g.pseudo)}</td><td>${n0.format(g.sessions)}</td><td>${duration(g.sailingS)}</td>`
    + `<td><b>${n0.format(g.regattas)}</b></td><td>${n0.format(g.regattasFinished)}</td><td>${n0.format(Math.max(0, g.regattas - g.regattasFinished))}</td>`
    + `<td>${g === noAccount ? '<span class="dim">—</span>' : n0.format(times[g.pseudo] ?? 0)}</td><td>${n0.format(g.engineStarts ?? 0)}</td><td>${n0.format(g.dockings ?? 0)}</td><td>${esc(dateFmt.format(new Date(g.lastAt)))}</td></tr>`);
  document.getElementById('byPlayer')!.innerHTML = `<thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.join('')}</tbody>`;
}

function piloteSection(p: NonNullable<Dashboard['pilote']>): void {
  const t = p.totals;
  const items: [string, string, string?][] = [
    [n0.format(t.visits), 'visites de Pilote', `${n0.format(t.last24h)} sur 24 h · ${n0.format(t.last7d)} sur 7 jours`],
    [duration(t.avgDurationS), 'durée moyenne d’une visite', `${duration(t.totalDurationS)} au total`],
    [n0.format(t.distinctIps), 'adresses IP différentes'],
    [n0.format(t.late), 'visites faites hors réseau', 'envoyées à la connexion suivante'],
  ];
  document.getElementById('piloteTiles')!.innerHTML = items
    .map(([v, l, s]) => `<div class="tile"><div class="v">${v}</div><div class="l">${l}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`)
    .join('');
  document.getElementById('piloteNote')!.textContent = p.visits.length < t.visits ? `(les ${p.visits.length} plus récentes sur ${t.visits})` : `(${t.visits})`;
  const head = ['Début', 'IP', 'Durée', 'État'];
  const rows = p.visits.map((v) => `<tr><td>${esc(dateFmt.format(new Date(v.startedAt)))}</td><td>${esc(v.ip || '?')}</td><td>${duration(v.durationS)}</td>`
    + `<td>${v.late ? 'hors réseau' : v.ended ? 'fermée' : '<span class="dim">en cours ?</span>'}</td></tr>`);
  document.getElementById('piloteList')!.innerHTML = `<thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody>`;
}

function ipTable(rows: NonNullable<Dashboard['byIp']>, distinct: number): void {
  document.getElementById('ipNote')!.textContent = rows.length < distinct ? `(les ${rows.length} plus actives sur ${distinct})` : `(${distinct})`;
  const head = ['Adresse IP', 'Joueurs', 'Parties', 'Temps sur la page', 'En mer', 'Dernière partie'];
  const body = rows.map((g) => `<tr><td>${esc(g.ip)}</td><td>${g.pseudos?.length ? esc(g.pseudos.join(', ')) : '<span class="dim">—</span>'}</td><td>${n0.format(g.sessions)}</td><td>${duration(g.durationS)}</td>`
    + `<td>${duration(g.sailingS)}</td><td>${esc(dateFmt.format(new Date(g.lastAt)))}</td></tr>`);
  document.getElementById('byIp')!.innerHTML = `<thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.join('')}</tbody>`;
}

async function main(): Promise<void> {
  const updated = document.getElementById('updated')!;
  document.getElementById('dash')!.hidden = false;
  document.getElementById('logout')!.onclick = logout;
  try {
    await loadSettings();
  } catch (e) {
    if (e instanceof AuthError) return login(() => void main(), e.message);
    document.getElementById('gullHelp')!.innerHTML = `<span class="error">indisponible (${esc(String(e))})</span>`;
  }
  try {
    await loadRegatta();
  } catch (e) {
    if (e instanceof AuthError) return login(() => void main(), e.message);
    document.getElementById('regNote')!.innerHTML = `<span class="error">indisponible (${esc(String(e))})</span>`;
  }
  try {
    const res = await adminFetch(STATS_API);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = (await res.json()) as Dashboard;
    updated.textContent = `Mis à jour le ${dateFmt.format(new Date(d.generatedAt))} · moyennes sur les ${n0.format(d.totals.withSummary!)} parties ayant envoyé un résumé`;
    tiles(d.totals);
    perDayChart(d.perDay);
    posBars(d.posPct);
    playerTable(d.byPlayer ?? [], d.noAccount ?? null, d.timesByPlayer ?? {});
    ipTable(d.byIp ?? [], d.totals.distinctIps ?? 0);
    if (d.pilote) piloteSection(d.pilote);
    list(d.sessions, d.totals.sessions!);
  } catch (e) {
    if (e instanceof AuthError) return login(() => void main(), e.message);
    updated.innerHTML = `<span class="error">Statistiques indisponibles (${esc(String(e))}).</span>`;
  }
}
void main();
