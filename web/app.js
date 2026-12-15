const $ = (s) => document.querySelector(s);
let gegevens;

// Tekst altijd via textContent, nooit als HTML: schijfnamen komen van buiten
function el(soort, klasse, ...kinderen) {
  const e = document.createElement(soort);
  if (klasse) e.className = klasse;
  e.append(...kinderen);
  return e;
}
const getal = (n) => n.toLocaleString('nl-NL', { maximumFractionDigits: 1 });
function maat(b) {
  const e = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  while (b >= 1000 && i < e.length - 1) { b /= 1000; i++; }
  return `${getal(b)} ${e[i]}`;
}
function duur(s) {
  if (s >= 86400) return `${Math.floor(s / 86400)} dagen aan`;
  if (s >= 3600) return `${Math.floor(s / 3600)} uur aan`;
  return `${Math.floor(s / 60)} minuten aan`;
}
function balk(pct) {
  const i = el('i'); i.style.width = `${Math.min(100, pct)}%`;
  return el('div', 'balk', i);
}
const tegel = (titel, waarde, onder, pct) => el('div', 'kaart', el('h2', '', titel), el('div', 'groot', waarde), el('div', 'klein', onder), balk(pct));
const regel = (a, b, k) => el('div', 'regel', el('span', '', a), el('span', k || '', b));
const dienstRegel = (naam, s) => regel(naam, s, s === 'actief' ? 'ok' : s === 'gestopt' ? 'warn' : 'klein');

// ---- Dashboard: ronde meters. De tegels worden één keer gebouwd en daarna alleen bijgewerkt, zodat de wijzer soepel meebeweegt.
const METER_C = 2 * Math.PI * 40, METER_BOOG = 0.75 * METER_C;
function meterRond() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'mtr-svg');
  const cirkel = (klasse) => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', 50); c.setAttribute('cy', 50); c.setAttribute('r', 40); c.setAttribute('transform', 'rotate(135 50 50)'); c.setAttribute('class', klasse); svg.append(c); return c; };
  const spoor = cirkel('mtr-spoor'); const vul = cirkel('mtr-vul');
  spoor.style.strokeDasharray = `${METER_BOOG} ${METER_C}`;
  const waarde = el('b', 'mtr-waarde'); const eenheid = el('span', 'mtr-eenheid');
  const doos = el('div', 'mtr', svg, el('div', 'mtr-midden', waarde, eenheid));
  return { doos, zet(pct, w, e, toestand) {
    const f = Math.max(0, Math.min(1, pct / 100));
    vul.style.strokeDasharray = `${Math.max(f, f ? 0.012 : 0) * METER_BOOG} ${METER_C}`;
    vul.setAttribute('class', `mtr-vul${toestand ? ' ' + toestand : ''}`);
    waarde.textContent = w; eenheid.textContent = e || '';
  } };
}
let meters = null;
function bouwMeters() {
  const tegel = (titel, breed) => { const m = meterRond(); const onder = el('div', 'klein mtr-onder'); return { m, onder, doos: el('div', `kaart mtr-tegel${breed ? ' breed' : ''}`, el('div', 'klein mtr-titel', titel), m.doos, onder) }; };
  const cpu = tegel('Processor'), mem = tegel('Geheugen'), temp = tegel('Temperatuur'), sch = tegel('Systeemschijf');
  const net = netTegel();
  meters = { cpu, mem, temp, sch, net, doos: el('div', 'meters', cpu.doos, mem.doos, temp.doos, sch.doos, net.doos) };
}
// Netwerk heeft geen maximum, dus geen meter: per richting een pijl en de snelheid als getal (even groot als bij de meters).
// De pijl is grijs en stil zonder verkeer en gaat steeds sneller bewegen naarmate er meer verkeer is; het getal telt soepel naar de nieuwe waarde.
function netRij(pijl, klasse) {
  const p = el('span', `net-pijl ${klasse}`, pijl); const waarde = el('b', 'mtr-waarde net-w', '0,0'); const eenheid = el('span', 'mtr-eenheid net-e', 'Mbps');
  let huidig = 0, klok = 0;
  const toon = (m) => { waarde.textContent = mbps(m * 1e6 / 8); };
  return { doos: el('div', 'net-rij2', p, waarde, eenheid),
    zet(bytes) {
      const doel = bytes * 8 / 1e6, van = huidig, t0 = performance.now();
      p.dataset.niveau = doel < 0.1 ? 0 : doel < 10 ? 1 : doel < 100 ? 2 : 3;
      cancelAnimationFrame(klok);
      const stap = (t) => { const f = Math.min(1, (t - t0) / 700); huidig = van + (doel - van) * (1 - (1 - f) ** 3); toon(huidig); if (f < 1) klok = requestAnimationFrame(stap); };
      klok = requestAnimationFrame(stap);
    } };
}
function netTegel() {
  const dl = netRij('↓', ''), ul = netRij('↑', 'tweede');
  return { doos: el('div', 'kaart mtr-tegel breed net-tegel', el('div', 'klein mtr-titel', 'Netwerk'), el('div', 'net-twee', dl.doos, ul.doos)),
    zet(n) { n = n || { in: 0, uit: 0 }; dl.zet(n.in); ul.zet(n.uit); } };
}
const toestand = (p, warn = 80, slecht = 92) => (p >= slecht ? 'slecht' : p >= warn ? 'let' : '');
const mbps = (bytes) => { const m = (bytes * 8) / 1e6; return m >= 100 ? String(Math.round(m)) : m >= 10 ? getal(m) : (Math.round(m * 10) / 10).toLocaleString('nl-NL', { minimumFractionDigits: 1 }); };
function werkMeters(d) {
  if (!meters) bouwMeters();
  const sys = d.schijven.find((s) => s.pad === '/'); const g = d.geheugen;
  meters.cpu.m.zet(d.cpu, `${d.cpu}%`, '', toestand(d.cpu)); meters.cpu.onder.textContent = `${d.kernen} kernen`;
  const gp = 100 * g.gebruikt / g.totaal;
  meters.mem.m.zet(gp, `${Math.round(gp)}%`, '', toestand(gp)); meters.mem.onder.textContent = `${maat(g.gebruikt)} van ${maat(g.totaal)}`;
  const t = d.temperatuur;
  meters.temp.m.zet(t === null ? 0 : t, t === null ? '–' : `${t}`, t === null ? '' : '°C', t === null ? '' : toestand(t, 70, 85)); meters.temp.onder.textContent = t === null ? 'geen sensor' : 'processor';
  if (sys) { const sp = 100 * sys.gebruikt / sys.totaal; meters.sch.m.zet(sp, `${Math.round(sp)}%`, '', toestand(sp, 85, 95)); meters.sch.onder.textContent = `${maat(sys.gebruikt)} van ${maat(sys.totaal)}`; }
  meters.net.zet(d.netwerk);
}
function dashboard(d) {
  const sys = d.schijven.find((s) => s.pad === '/');
  const g = d.geheugen;
  const schijven = el('div', 'kaart', el('h2', '', 'Schijven'), ...d.schijven.map((s) => el('div', 'drij', el('span', '', s.naam), balk(100 * s.gebruikt / s.totaal), el('span', 'klein', `${maat(s.gebruikt)} van ${maat(s.totaal)}`))));
  const up = d.updates === null ? 'onbekend' : d.updates === 0 ? 'bijgewerkt' : `${d.updates} beschikbaar`;
  const stat = el('div', 'kaart', el('h2', '', 'Status'), regel('Updates', up, d.updates ? 'warn' : 'ok'), dienstRegel('Samba', d.samba), dienstRegel('Docker', d.docker));
  werkMeters(d);
  return [
    meters.doos,
    el('div', 'dash2', schijven, stat),
    ...(window.appsAPI ? window.appsAPI.dashboardRij() : []),
  ];
}

function knop(tekst, klasse, klik) {
  const b = el('button', klasse, tekst); b.type = 'button'; b.addEventListener('click', klik);
  return b;
}
function veld(naam, type, label) {
  const i = el('input'); i.name = naam; i.type = type; i.placeholder = label; i.setAttribute('aria-label', label);
  i.autocomplete = type === 'password' ? 'new-password' : 'off';
  if (naam === 'naam') { i.autocapitalize = 'none'; i.spellcheck = false; }
  return i;
}
function vink(naam, tekst) {
  const i = el('input'); i.type = 'checkbox'; i.name = naam;
  return el('label', 'vink', i, tekst);
}
// Eén venster voor alle handelingen
function venster(titel, inhoud, actie, gevaar) {
  const fout = el('p', 'fout');
  const d = el('dialog');
  const ok = el('button', gevaar ? 'knop gevaar' : 'knop', actie.tekst);
  const f = el('form', '', el('h2', '', titel), ...inhoud, fout, el('div', 'knoppen', knop('Annuleren', 'knop licht', () => d.close()), ok));
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); ok.disabled = true; fout.textContent = ''; const tekst = ok.textContent; ok.textContent = 'Bezig…';
    try {
      const data = Object.fromEntries([...f.querySelectorAll('input, select, textarea')].map((i) => [i.name, i.type === 'checkbox' ? i.checked : i.value]));
      await actie.doe(data);
      d.close(); await ({ '#shares': haalShares, '#schijven': haalSchijven, '#bestanden': haalMap, '#apps': () => window.appsAPI.haalApps() }[location.hash] || haalGebruikers)();
    } catch (er) { if (!er.stil) fout.textContent = er.message; }
    ok.disabled = false; ok.textContent = tekst;
  });
  d.append(f); d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return d;
}
async function stuur(actie, data, deel = 'gebruikers') {
  const r = await fetch(`/api/${deel}/${actie}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  if (r.status === 401) return location.replace('/login');
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).fout || 'Dat is niet gelukt');
}
function tweemaal(d) { if (d.wachtwoord !== d.nogmaals) throw new Error('De wachtwoorden zijn niet gelijk'); }
const wachtwoordVelden = () => [veld('wachtwoord', 'password', 'Wachtwoord (minstens 8 tekens)'), veld('nogmaals', 'password', 'Wachtwoord nogmaals')];

const nieuw = () => venster('Nieuwe gebruiker', [veld('naam', 'text', 'Gebruikersnaam'), veld('volledig', 'text', 'Volledige naam'), ...wachtwoordVelden(), vink('setos', 'Beheerder van SetOS (volledige controle)')],
  { tekst: 'Aanmaken', doe: (d) => { tweemaal(d); return stuur('nieuw', d); } });
const wijzig = (g) => venster(`Wachtwoord van ${g.naam}`, wachtwoordVelden(),
  { tekst: 'Opslaan', doe: (d) => { tweemaal(d); return stuur('wachtwoord', { ...d, naam: g.naam }); } });
const toegang = (g) => venster(g.setos ? `Beheer uitzetten voor ${g.naam}` : `${g.naam} beheerder maken`,
  [el('p', 'klein', g.setos ? 'Deze gebruiker kan SetOS daarna niet meer beheren.' : 'Een beheerder heeft volledige controle over deze server.')],
  { tekst: 'Bevestigen', doe: () => stuur('toegang', { naam: g.naam, setos: !g.setos }) });
const verwijder = (g) => venster(`${g.naam} verwijderen`, [el('p', 'klein', `De map ${g.map} en de bestanden daarin blijven bewaard.`), veld('typ', 'text', `Typ ${g.naam} om te bevestigen`)],
  { tekst: 'Verwijderen', doe: (d) => { if (d.typ !== g.naam) throw new Error('De naam klopt niet'); return stuur('verwijder', { naam: g.naam }); } }, true);

let lijst;
function gebruikers() {
  if (!lijst) return [el('div', 'kaart', el('div', 'klein', 'Laden…'))];
  const rijen = lijst.gebruikers.map((g) => {
    const zelf = g.naam === lijst.zelf;
    const rol = g.sudo || g.setos ? 'Beheerder' : 'Gebruiker';
    return el('div', 'persoon',
      el('div', 'avatar', g.naam[0].toUpperCase()),
      el('div', 'wie', el('b', '', g.volledig || g.naam), el('span', 'klein', `${g.naam} · ${g.map}`)),
      el('span', rol === 'Beheerder' ? 'rol beheerder' : 'rol', rol),
      el('div', 'acties',
        knop('Wachtwoord', 'knop licht', () => wijzig(g)),
        // sudo-gebruikers hebben altijd toegang, dat regelt Debian zelf
        zelf || g.sudo ? '' : knop(g.setos ? 'Beheer uit' : 'Beheer aan', 'knop licht', () => toegang(g)),
        zelf ? '' : knop('Verwijderen', 'knop licht rood', () => verwijder(g))));
  });
  return [el('div', 'balkje', el('span', 'klein', `${rijen.length} ${rijen.length === 1 ? 'gebruiker' : 'gebruikers'}`), knop('Nieuwe gebruiker', 'knop', nieuw)),
    el('div', 'kaart', ...(rijen.length ? rijen : [el('div', 'klein', 'Nog geen gebruikers')]))];
}
async function haalGebruikers() {
  const r = await fetch('/api/gebruikers');
  if (r.status === 401) return location.replace('/login');
  if (r.ok) { lijst = await r.json(); teken(); }
}

let delen;
function nieuweShare() {
  const soort = el('select'); soort.name = 'soort'; soort.setAttribute('aria-label', 'Wat wil je delen');
  for (const [w, x] of [['bestaand', 'Een bestaande map of schijf'], ['nieuw', 'Een nieuwe, lege map']]) { const o = el('option', '', x); o.value = w; soort.append(o); }
  const naam = veld('share', 'text', 'Naam van de share, bijvoorbeeld Films');
  const pad = veld('pad', 'text', 'Kies een map'); pad.readOnly = true;
  const kies = knop('Kies map', 'knop licht', () => kiesMap((p) => { pad.value = p; if (!naam.value) naam.value = (p.split('/').filter(Boolean).pop() || '').replace(/[^A-Za-z0-9_-]/g, '-').replace(/^-+/, '').slice(0, 31); }));
  const ww = veld('wachtwoord', 'password', 'Wachtwoord'); ww.autocomplete = 'current-password';
  const bestaand = el('div', 'deelkeuze', el('div', 'deelpad', pad, kies), metLabel('Je eigen wachtwoord (nodig om een map met bestanden te delen)', ww),
    el('p', 'klein', 'De bestanden blijven zoals ze zijn: er verandert niets aan eigenaar of rechten. Via het netwerk werkt de share als de eigenaar van de map. Daarna kies je wie erbij mag.'));
  const leeg = el('p', 'klein', 'De map komt in /srv/setos. Daarna kies je wie erbij mag.'); leeg.hidden = true;
  soort.addEventListener('change', () => { bestaand.hidden = soort.value !== 'bestaand'; leeg.hidden = soort.value === 'bestaand'; });
  venster('Nieuwe share', [metLabel('Wat wil je delen', soort), metLabel('Naam', naam), bestaand, leeg],
    { tekst: 'Aanmaken', doe: (d) => {
      if (d.soort === 'bestaand') {
        if (!d.pad) throw new Error('Kies eerst een map');
        if (!d.wachtwoord) throw new Error('Vul je wachtwoord in');
        return stuur('nieuw', { naam: d.share, pad: d.pad, wachtwoord: d.wachtwoord }, 'shares');
      }
      return stuur('nieuw', { naam: d.share }, 'shares');
    } });
}
function rechtenVenster(sh) {
  const rijen = delen.gebruikers.map((g) => {
    const keuze = el('select');
    keuze.name = g.naam; keuze.setAttribute('aria-label', `Toegang voor ${g.naam}`);
    for (const [waarde, tekst] of [['geen', 'Geen toegang'], ['lezen', 'Lezen'], ['schrijven', 'Lezen en schrijven']]) {
      const o = el('option', '', tekst); o.value = waarde; o.selected = (sh.rechten[g.naam] || 'geen') === waarde; keuze.append(o);
    }
    return el('div', 'recht', el('div', 'wie', el('b', '', g.naam), g.smb ? '' : el('span', 'klein waarschuw', 'Stel eerst opnieuw een wachtwoord in')), keuze);
  });
  venster(`Toegang tot ${sh.naam}`, rijen, { tekst: 'Opslaan', doe: (d) => stuur('rechten', { naam: sh.naam, rechten: d }, 'shares') });
}
const stopShare = (sh) => venster(`${sh.naam} niet meer delen`, [el('p', 'klein', `De map ${sh.map} en de bestanden daarin blijven staan.`)],
  { tekst: 'Niet meer delen', doe: () => stuur('verwijder', { naam: sh.naam }, 'shares') }, true);
const thuisMappen = () => venster(delen.thuis ? 'Persoonlijke mappen niet meer delen' : 'Persoonlijke mappen delen',
  [el('p', 'klein', delen.thuis ? 'Niemand kan zijn persoonlijke map dan nog via het netwerk openen.' : 'Elke gebruiker kan zijn eigen persoonlijke map via het netwerk lezen.')],
  { tekst: 'Bevestigen', doe: () => stuur('thuis', { aan: !delen.thuis }, 'shares') });

function shares() {
  if (!delen) return [el('div', 'kaart', el('div', 'klein', 'Laden…'))];
  if (!delen.samba) return [el('div', 'kaart', el('div', 'klein', 'Samba is niet geïnstalleerd op deze server.'))];
  const rijen = delen.shares.map((sh) => {
    const wie = Object.entries(sh.rechten).map(([n, r]) => `${n} (${r})`).join(', ');
    return el('div', 'persoon',
      el('div', 'avatar', sh.naam[0].toUpperCase()),
      el('div', 'wie', el('b', '', sh.naam), el('span', 'klein', `\\\\${location.hostname}\\${sh.naam} · ${sh.map} · ${wie || 'niemand heeft toegang'}`)),
      el('span', wie ? 'rol beheerder' : 'rol', wie ? 'Gedeeld' : 'Dicht'),
      el('div', 'acties twee', knop('Toegang', 'knop licht', () => rechtenVenster(sh)), knop('Stoppen', 'knop licht rood', () => stopShare(sh))));
  });
  return [el('div', 'balkje', el('span', 'klein', `${rijen.length} ${rijen.length === 1 ? 'share' : 'shares'}`), knop('Nieuwe share', 'knop', nieuweShare)),
    el('div', 'kaart', ...(rijen.length ? rijen : [el('div', 'klein', 'Nog geen shares')])),
    el('div', 'kaart los', el('div', 'wie', el('b', '', 'Persoonlijke mappen'), el('span', 'klein', delen.thuis ? 'Gedeeld: ieder alleen zijn eigen map, alleen lezen' : 'Niet gedeeld')),
      knop(delen.thuis ? 'Uitzetten' : 'Aanzetten', 'knop licht', thuisMappen))];
}
async function haalShares() {
  const r = await fetch('/api/shares');
  if (r.status === 401) return location.replace('/login');
  if (r.ok) { delen = await r.json(); teken(); }
}

// ---- Schijven ----
let schijfdata;
const open = new Set();   // welke schijven openstaan, blijft bewaard bij vernieuwen
// Echte schijf-icoontjes: harddisk (draaiende platter) en ssd (chip met pinnen)
const SCHIJF_SVG = {
  hdd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2.5"/><circle cx="12" cy="9.5" r="4"/><circle cx="12" cy="9.5" r="0.8" fill="currentColor"/><path d="M12 9.5l2.5-2.2"/><circle cx="8.5" cy="18" r="0.7" fill="currentColor"/><path d="M12 18h3.5"/></svg>',
  ssd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><rect x="7" y="9" width="5" height="6" rx="1"/><path d="M15 9.5h3M15 12h3M15 14.5h2"/><path d="M6 19v1.5M9 19v1.5M12 19v1.5"/></svg>' };
const schijfMedium = (d) => { const a = el('div', 'avatar schijf-ico'); a.innerHTML = SCHIJF_SVG[d.medium] || SCHIJF_SVG.hdd; return a; };
const schijfIcoon = () => { const a = el('div', 'avatar'); a.append($('a[href="#schijven"] svg').cloneNode(true)); return a; };
const deelNaam = (x) => x.label || x.naam;
const vrijeNaam = (x) => (x.label || x.naam).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16);
function metWaarde(i, w) { i.value = w; return i; }
const metLabel = (tekst, i) => el('label', 'veldlabel', el('span', 'klein', tekst), i);
const sch = (d, extra) => ({ schijf: d.naam, id: d.id, ...extra });

const koppel = (d, x) => venster(`${deelNaam(x)} aankoppelen`, [
  el('p', 'klein', 'Er wordt niets gewist. De schijf blijft ook na een herstart aangekoppeld.'),
  metLabel('Naam van de map in /mnt', metWaarde(veld('map', 'text', 'Naam'), vrijeNaam(x)))],
  { tekst: 'Aankoppelen', doe: (v) => stuur('koppel', sch(d, { deel: x.naam, naam: v.map }), 'schijven') });
const ontkoppel = (d, x) => venster(`${deelNaam(x)} ontkoppelen`, [
  el('p', 'klein', `De bestanden blijven op de schijf staan. Apps en shares die ${x.koppel} gebruiken, kunnen er dan niet meer bij.`)],
  { tekst: 'Ontkoppelen', doe: () => stuur('ontkoppel', sch(d, { deel: x.naam }), 'schijven') });
function wis(d) {
  const ww = veld('wachtwoord', 'password', 'Wachtwoord'); ww.autocomplete = 'current-password';
  venster(`${d.naam} wissen en formatteren`, [
    el('div', 'gevaarblok', el('b', '', 'Alles op deze schijf gaat definitief verloren.'), el('span', '', 'Dit kan niet ongedaan worden gemaakt.')),
    el('div', 'opsomming', el('span', 'klein', `${d.model || 'Schijf'} · ${d.pad} · ${maat(d.grootte)}`),
      ...(d.delen.length ? d.delen.map((x) => el('span', 'klein', `${deelNaam(x)} · ${x.fstype || 'onbekend'} · ${maat(x.grootte)}`)) : [el('span', 'klein', 'Geen indeling gevonden')])),
    el('p', 'klein', 'De schijf krijgt één ext4-partitie en wordt aangekoppeld in /mnt.'),
    metLabel('Nieuwe naam van de schijf', veld('label', 'text', 'Bijvoorbeeld Films')), metLabel(`Typ ${d.naam} om te bevestigen`, veld('bevestig', 'text', d.naam)), metLabel('Je eigen wachtwoord', ww)],
  { tekst: 'Alles wissen', doe: (v) => {
    if (v.bevestig !== d.naam) throw new Error('De schijfnaam klopt niet');
    if (!v.wachtwoord) throw new Error('Vul je wachtwoord in');
    return stuur('wis', sch(d, { label: v.label, bevestig: v.bevestig, wachtwoord: v.wachtwoord }), 'schijven');
  } }, true);
}

// Schijven: één veld per schijf met fabrikant/model en capaciteit; een klik opent de pagina van die schijf met de rest.
let gekozenSchijf = null;   // naam van de schijf waarvan de pagina open staat
const naarSchijven = () => { gekozenSchijf = null; smartData = {}; teken(); };
// Schijfgezondheid (SMART): per schijf één keer opgehaald zodra de pagina opent; tijdens het installeren van smartmontools elke 3 s opnieuw
let smartData = {}; const smartBezig = {};
function haalSmart(naam) {
  if (smartBezig[naam]) return;
  smartBezig[naam] = true;
  fetch(`/api/schijven/smart?naam=${encodeURIComponent(naam)}`).then((r) => (r.status === 401 ? location.replace('/login') : r.json())).then((d) => { smartData[naam] = d && d.stand ? d : { stand: 'fout', fout: d && d.fout }; })
    .catch(() => { smartData[naam] = { stand: 'fout' }; })
    .finally(() => { smartBezig[naam] = false; if (gekozenSchijf === naam) { teken(); if (smartData[naam].stand === 'installeert') setTimeout(() => gekozenSchijf === naam && haalSmart(naam), 3000); } });
}
async function smartInstalleer(naam) {
  const r = await fetch('/api/schijven/smart-installeer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) smartData[naam] = { stand: 'fout', fout: (await r.json().catch(() => ({}))).fout }; else delete smartData[naam];
  teken();
}
function smartKaart(d) {
  const s = smartData[d.naam];
  if (!s) haalSmart(d.naam);
  const rij = (k, v) => el('div', 'ds-rij', el('span', 'klein', k), el('span', '', v));
  const uren = (h) => (h >= 48 ? `${getal(h / 24)} dagen (${getal(h)} uur)` : `${getal(h)} uur`);
  let inhoud;
  if (!s) inhoud = [el('div', 'klein', 'Laden…')];
  else if (s.stand === 'ontbreekt') inhoud = [el('div', 'klein', 'Voor schijfgezondheid is het pakket smartmontools nodig.'), el('div', 'balkje', knop('Installeren', 'knop licht', () => smartInstalleer(d.naam)))];
  else if (s.stand === 'installeert') inhoud = [el('div', 'klein', 'smartmontools wordt geïnstalleerd…')];
  else if (s.stand === 'geen') inhoud = [el('div', 'klein', 'Deze schijf geeft geen SMART-gegevens door (virtuele schijf, SD-kaart of een USB-behuizing zonder SMART).')];
  else if (s.stand === 'ok') {
    const status = s.geslaagd === false ? el('span', 'fout', 'Slecht: de schijf meldt dat hij het zelftest niet haalt') : s.slecht ? el('span', 'warn', 'Let op: er zijn fouten gemeld') : el('span', 'ok', 'Gezond');
    inhoud = [el('div', 'ds-lijst', el('div', 'ds-rij', el('span', 'klein', 'Gezondheid'), status),
      s.temp != null ? rij('Temperatuur', `${s.temp} °C`) : '', s.uren != null ? rij('Aan gestaan', uren(s.uren)) : '', s.starts != null ? rij('Aantal keer opgestart', getal(s.starts)) : '',
      s.geschreven != null ? rij('Totaal geschreven', maat(s.geschreven)) : '', ...s.waarden.map((w) => rij(w.naam, `${getal(w.waarde)}${w.eenheid ? ' ' + w.eenheid : ''}`)))];
  } else inhoud = [el('div', 'klein', s.fout || 'De gezondheid kon niet worden gelezen.')];
  return el('div', 'kaart', el('h2', '', 'Gezondheid (SMART)'), ...inhoud);
}
let schijvenBalk = null;
function schijfPagina(d) {
  const rij = (k, v) => (v ? el('div', 'ds-rij', el('span', 'klein', k), el('span', '', v)) : '');
  const delen = d.delen.map((x) => {
    const info = [x.fstype || 'geen bestandssysteem', maat(x.grootte), x.koppel || 'niet aangekoppeld'].join(' · ');
    return el('div', 'sprij',
      el('div', 'wie', el('b', '', deelNaam(x)), el('span', 'klein', info), ...(x.koppel && x.totaal ? [balk(100 * x.gebruikt / x.totaal), el('span', 'klein', `${maat(x.gebruikt)} van ${maat(x.totaal)}`)] : [])),
      el('span', x.koppel ? 'rol beheerder' : 'rol', x.koppel ? 'Aangekoppeld' : x.fstype ? 'Los' : 'Leeg'),
      el('div', 'acties',
        x.kan_koppelen ? knop('Aankoppelen', 'knop licht', () => koppel(d, x)) : '',
        x.kan_ontkoppelen ? knop('Ontkoppelen', 'knop licht', () => ontkoppel(d, x)) : ''));
  });
  schijvenBalk = schijvenBalk || el('div', 'ap-bar', knop('← Schijven', 'knop licht', naarSchijven));
  return [schijvenBalk,
    el('div', 'kaart ds-kop', schijfMedium(d), el('div', 'wie', el('b', '', d.model || 'Schijf'), el('span', 'klein', [d.fabrikant, maat(d.grootte)].filter(Boolean).join(' · '))),
      el('span', d.soort === 'Data' ? 'rol' : 'rol beheerder', d.soort)),
    el('div', 'kaart', el('h2', '', 'Gegevens'), el('div', 'ds-lijst',
      rij('Fabrikant', d.fabrikant), rij('Model', d.model), rij('Capaciteit', maat(d.grootte)), rij('Serienummer', d.serie),
      rij('Pad', d.pad), rij('Verbinding', d.verbinding), rij('Type', d.verwisselbaar ? 'Verwisselbaar' : 'Vast'), rij('Status', d.slot || 'Kan worden beheerd door SetOS'))),
    smartKaart(d),
    el('div', 'kaart ctlijst', el('h2', 'ds-titel', 'Partities'), el('div', 'splijst', ...(delen.length ? delen : [el('div', 'klein sprij', 'Geen partities of bestandssysteem')]))),
    ...(d.slot ? [] : [el('div', 'kaart ds-wis', el('div', 'wie', el('b', '', 'Formatteren'), el('span', 'klein', 'Wist alles op deze schijf en maakt één nieuwe partitie.')), knop('Formatteren…', 'knop licht', () => wis(d)))])];
}
function schijvenPagina() {
  if (!schijfdata) return [el('div', 'kaart', el('div', 'klein', 'Laden…'))];
  if (schijfdata.fout) return [el('div', 'kaart', el('div', 'klein', schijfdata.fout))];
  const gekozen = gekozenSchijf && schijfdata.schijven.find((d) => d.naam === gekozenSchijf);
  if (gekozen) return schijfPagina(gekozen);
  gekozenSchijf = null;
  const velden = schijfdata.schijven.map((d) => {
    const open = () => { gekozenSchijf = d.naam; teken(); window.scrollTo(0, 0); };
    const v = el('button', 'sv', schijfMedium(d),
      el('div', 'wie', el('b', '', d.model || 'Schijf'), el('span', 'klein', [d.fabrikant, d.pad].filter(Boolean).join(' · '))),
      el('span', 'sv-groot', maat(d.grootte)), el('span', 'pijl', '›'));
    v.type = 'button'; v.addEventListener('click', open); v.setAttribute('aria-label', `Details van ${d.model || d.pad}`);
    return v;
  });
  return [el('div', 'balkje', el('span', 'klein', `${velden.length} ${velden.length === 1 ? 'schijf' : 'schijven'}`), knop('Vernieuwen', 'knop licht', haalSchijven)), el('div', 'sv-raster', ...velden)];
}
async function haalSchijven() {
  const r = await fetch('/api/schijven');
  if (r.status === 401) return location.replace('/login');
  schijfdata = r.ok ? await r.json() : { fout: (await r.json().catch(() => ({}))).fout || 'De schijven konden niet worden gelezen' };
  teken();
}

function teken() {
  const links = [...document.querySelectorAll('aside .nav a')];
  const actief = links.find((a) => a.hash === location.hash) || links[0];
  links.forEach((a) => a.classList.toggle('on', a === actief));
  const naam = actief.querySelector('span').firstChild.textContent.trim();
  $('#titel').textContent = naam;
  document.title = `${naam} · SetOS`;
  if (!gegevens) return;
  $('#sub').textContent = `${gegevens.naam} · ${gegevens.systeem} · ${duur(gegevens.aan)}`;
  $('#versie').textContent = `Versie ${gegevens.versie}`;
  // één bolletje bij Updates zodra er iets bij te werken is: setOS, een app of het systeem
  const er = !!(gegevens.updates || gegevens.appupdates || window.setosUpdate);
  $('#teller').textContent = '';
  $('#teller').hidden = !er;
  $('#teller').title = er ? 'Er is een update' : '';
  $('button.uit span').textContent = `Uitloggen (${gegevens.gebruiker})`;
  const pagina = actief.hash;
  const inhoud = [...(actief === links[0] ? dashboard(gegevens) : pagina === '#gebruikers' ? gebruikers() : pagina === '#shares' ? shares() : pagina === '#schijven' ? schijvenPagina() : pagina === '#bestanden' ? bestandenPagina() : pagina === '#apps' ? appsPagina() : pagina === '#updates' ? updatesPagina() : pagina === '#terminal' ? terminalPagina() : pagina === '#taakbeheer' ? taakbeheerPagina() : pagina === '#instellingen' ? instellingenPagina() : [el('div', 'kaart', el('h2', '', naam), el('div', 'klein', 'Dit onderdeel volgt in een latere fase.'))])];
  // Is dit precies wat er al staat (zoals een formulier dat je net invult), dan niets vervangen: anders raak je de cursor kwijt
  const nu = [...$('#inhoud').children];
  if (inhoud.length === nu.length && inhoud.every((n, i) => n === nu[i])) return;
  $('#inhoud').replaceChildren(...inhoud);
}

async function haal() {
  if (document.hidden) return;
  try {
    const r = await fetch('/api/status');
    if (r.status === 401) return location.replace('/login');
    if (r.ok) { gegevens = await r.json(); teken(); }
  } catch { $('#sub').textContent = 'Geen verbinding met de server'; }
}

if (location.hash === '#containers') location.hash = '#apps';   // de pagina Containers bestaat niet meer
addEventListener('hashchange', () => { if (location.hash === '#containers') location.hash = '#apps'; $('.app').classList.remove('open'); teken(); if (location.hash === '#gebruikers') haalGebruikers(); if (location.hash === '#shares') haalShares(); if (location.hash === '#schijven') haalSchijven(); if (location.hash === '#bestanden') haalMap(); if (location.hash === '#apps') window.appsAPI.haalApps(); if (location.hash === '#updates') haalUpdates(); });
$('.menuknop').addEventListener('click', (e) => { e.stopPropagation(); $('.app').classList.toggle('open'); });
$('.hoofd').addEventListener('click', () => $('.app').classList.remove('open'));
$('button.uit').addEventListener('click', async () => { await fetch('/api/uitloggen', { method: 'POST' }); location.replace('/login'); });
addEventListener('visibilitychange', haal);
haal();
if (location.hash === '#gebruikers') haalGebruikers();
if (location.hash === '#shares') haalShares();
if (location.hash === '#schijven') haalSchijven();
setInterval(haal, 3000);
