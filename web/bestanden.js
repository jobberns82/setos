// Bestanden: eenvoudige bestandsbeheerder in de stijl van Files.
// Gebruikt el, knop, veld, venster, balk en maat uit app.js. Tekst altijd via textContent.
// Alles in een eigen scope, zodat namen niet botsen met app.js; alleen deze twee zijn van buiten te gebruiken.
(() => {
const BS = (inhoud) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${inhoud}</svg>`;
const BIC = {
  map: '<svg class="map" viewBox="0 0 24 24"><path d="M3 6.3A1.1 1.1 0 0 1 4.1 5.2h4.8l2 2.1h8.9A1.2 1.2 0 0 1 21 8.5V10H3z" fill="currentColor" opacity=".55"/><rect x="3" y="9" width="18" height="11" rx="1.1" fill="currentColor"/></svg>',
  foto: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3" fill="#5aa9f0"/><path d="M3 15.5 8 11l4 4 3-2.6 6 5V17a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z" fill="#3fbf6c"/><circle cx="16.2" cy="8.8" r="1.9" fill="#ffd24a"/></svg>',
  video: BS('<rect x="3" y="5" width="14" height="14" rx="2.5"/><path d="m17 10 4-2.5v9L17 14"/>'),
  audio: BS('<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
  archief: BS('<rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M12 3v2M12 7v2M12 11v2"/><rect x="10.5" y="13" width="3" height="4" rx="1"/>'),
  doc: BS('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'),
  bestand: BS('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>'),
  schijf: BS('<rect x="3" y="6" width="18" height="12" rx="3"/><path d="M7 14h.01M11 14h.01"/><path d="M3 11h18" opacity=".5"/>'),
  shares: BS('<path d="M9 4h6v5H9zM3 16h6v4H3zM15 16h6v4h-6zM12 9v4M6 16v-3h12v3"/>'),
  home: BS('<path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M17 14a5 5 0 0 1 4 6"/>'),
  appdata: BS('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>'),
  bak: BS('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>'),
  meer: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  terug: BS('<path d="M15 6l-6 6 6 6"/>'),
  vooruit: BS('<path d="M9 6l6 6-6 6"/>'),
  vernieuw: BS('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'),
  nieuwemap: BS('<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6a2 2 0 0 1 1.5.7L12 7.3h6.5A2.5 2.5 0 0 1 21 9.8v7.7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><path d="M12 11v5M9.5 13.5h5"/>'),
  upload: BS('<path d="M12 16V5m0 0-4 4m4-4 4 4M5 20h14"/>'),
  download: BS('<path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14"/>'),
  potlood: BS('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  herstel: BS('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  kopieer: BS('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  knip: BS('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>'),
  plak: BS('<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h4"/>'),
  op: BS('<path d="m6 15 6-6 6 6"/>'),
  neer: BS('<path d="m6 9 6 6 6-6"/>'),
};
const KLR = { video: '#8b5cf6', audio: '#db5594', archief: '#c48a2c', pdf: '#e0524b' };
const SOORTEN = {
  foto: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'heif', 'nef', 'cr2', 'cr3', 'arw', 'dng', 'tif', 'tiff', 'bmp'],
  video: ['mkv', 'mp4', 'avi', 'm4v', 'mov', 'wmv', 'ts', 'm2ts', 'mpg', 'mpeg', 'webm'],
  audio: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus'],
  archief: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz'],
  doc: ['txt', 'md', 'pdf', 'doc', 'docx', 'odt', 'rtf', 'xls', 'xlsx', 'csv', 'ods', 'ppt', 'pptx', 'json', 'yml', 'yaml', 'xml', 'log', 'srt'],
};
const extVan = (n) => (n.includes('.') ? n.split('.').pop().toLowerCase() : '');
const soortVan = (n) => Object.keys(SOORTEN).find((s) => SOORTEN[s].includes(extVan(n))) || 'bestand';
function bicoon(it) {
  const s = it.map ? 'map' : soortVan(it.naam);
  const d = el('div', 'bico');
  d.innerHTML = s === 'doc' && extVan(it.naam) === 'pdf' ? BIC.doc : BIC[s];   // vaste SVG's, nooit tekst van buiten
  const kleur = extVan(it.naam) === 'pdf' && !it.map ? KLR.pdf : KLR[s];
  if (kleur) d.style.color = kleur;
  if (s === 'map') d.classList.add('blauw');
  return d;
}
function soortTekst(it) {
  if (it.map) return 'Map';
  const e = extVan(it.naam);
  const s = soortVan(it.naam);
  const woord = { foto: 'afbeelding', video: 'video', audio: 'audio', archief: 'archief' }[s] || (e === 'txt' ? 'tekstbestand' : 'bestand');
  return e ? `${e.toUpperCase()}-${woord}` : 'Bestand';
}
const datumTekst = (ms) => (ms ? new Date(ms).toLocaleDateString('nl-NL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
function ikoon(naam, titel, klik, extra) {
  const b = el('button', `icoknop${extra ? ` ${extra}` : ''}`);
  b.type = 'button'; b.title = titel; b.setAttribute('aria-label', titel); b.innerHTML = BIC[naam];
  b.addEventListener('click', klik);
  return b;
}

const fm = { klembord: null, pad: '', terug: [], vooruit: [], data: null, sort: 'naam', omhoog: true, status: '', bak: null };
const padVan = (naam) => (fm.pad ? `${fm.pad}/${naam}` : naam);

async function haalMap() {
  const url = fm.pad === '#bak' ? '/api/prullenbak' : `/api/bestanden?pad=${encodeURIComponent(fm.pad)}`;
  const r = await fetch(url);
  if (r.status === 401) return location.replace('/login');
  const d = await r.json().catch(() => ({}));
  fm.data = r.ok ? d : { fout: d.fout || 'Deze map kon niet worden geopend' };
  teken();
}
function ga(pad) {
  if (pad === fm.pad) return haalMap();
  fm.terug.push(fm.pad); fm.vooruit = []; fm.pad = pad; fm.data = null;
  teken(); haalMap();
}
function stap(van, naar) {
  if (!van.length) return;
  naar.push(fm.pad); fm.pad = van.pop(); fm.data = null;
  teken(); haalMap();
}
const stuurFm = (actie, data) => stuur(actie, data, 'bestanden');

// Venster na een handeling ververst de huidige map
const fmVenster = (titel, inhoud, actie, gevaar) => venster(titel, inhoud, { tekst: actie.tekst, doe: async (v) => { await actie.doe(v); await haalMap(); } }, gevaar);
function nieuweMap() {
  fmVenster('Nieuwe map', [veld('naam', 'text', 'Naam van de map')], { tekst: 'Aanmaken', doe: (v) => stuurFm('nieuwemap', { pad: fm.pad, naam: v.naam }) });
}
function hernoem(it) {
  const i = veld('naam', 'text', 'Nieuwe naam'); i.value = it.naam;
  fmVenster(`${it.naam} hernoemen`, [i], { tekst: 'Hernoemen', doe: (v) => stuurFm('hernoem', { pad: padVan(it.naam), naam: v.naam }) });
}
function verwijder(it) {
  fmVenster(`${it.naam} verwijderen`, [el('p', 'klein', `${it.map ? 'De map en alles erin gaat' : 'Het bestand gaat'} naar de prullenbak. Daar kun je het terugzetten.`)],
    { tekst: 'Naar prullenbak', doe: () => stuurFm('verwijder', { paden: [padVan(it.naam)] }) }, true);
}
function terugzetten(it) {
  fmVenster(`${it.naam} terugzetten`, [el('p', 'klein', `Terug naar ${it.wortel} › ${it.pad.split('/').slice(1).join(' › ')}`)],
    { tekst: 'Terugzetten', doe: () => stuurFm('terugzetten', { id: it.id }) });
}
function definitief(items, alles) {
  const ww = veld('wachtwoord', 'password', 'Wachtwoord'); ww.autocomplete = 'current-password';
  const lijst = el('div', 'opsomming', ...items.slice(0, 6).map((i) => el('span', 'klein', `${i.naam}${i.grootte != null ? ` · ${maat(i.grootte)}` : ''}`)),
    items.length > 6 ? el('span', 'klein', `en nog ${items.length - 6}`) : '');
  fmVenster(alles ? 'Prullenbak legen' : `${items[0].naam} definitief verwijderen`, [
    el('div', 'gevaarblok', el('b', '', 'Dit wordt definitief verwijderd.'), el('span', '', 'Dit kan niet ongedaan worden gemaakt.')), lijst,
    metLabel('Je eigen wachtwoord', ww)],
  { tekst: 'Definitief verwijderen', doe: (v) => { if (!v.wachtwoord) throw new Error('Vul je wachtwoord in'); return stuurFm('definitief', alles ? { alles: true, wachtwoord: v.wachtwoord } : { ids: items.map((i) => i.id), wachtwoord: v.wachtwoord }); } }, true);
}

// Klein menu bij de drie puntjes
function menu(knopEl, regels) {
  document.querySelector('.fmmenu')?.remove();
  const m = el('div', 'fmmenu');
  m.setAttribute('role', 'menu');
  for (const [tekst, ic, actie, rood] of regels) {
    const b = el('button', rood ? 'rood' : '');
    b.type = 'button'; b.setAttribute('role', 'menuitem');
    const i = el('span', 'mi'); i.innerHTML = BIC[ic];
    b.append(i, tekst);
    b.addEventListener('click', () => { m.remove(); actie(); });
    m.append(b);
  }
  document.body.append(m);
  const r = knopEl.getBoundingClientRect();
  m.style.top = `${Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8)}px`;
  m.style.left = `${Math.max(8, r.right - m.offsetWidth)}px`;
  m.querySelector('button').focus();
  const weg = (e) => { if (!m.contains(e.target)) { m.remove(); removeEventListener('pointerdown', weg, true); } };
  addEventListener('pointerdown', weg, true);
  m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { m.remove(); knopEl.focus(); } });
}
// Klembord: kopiëren of knippen, daarna plakken in een andere map
function zetKlembord(it, knip) {
  fm.klembord = { paden: [padVan(it.naam)], namen: [it.naam], knip };
  fm.status = `${it.naam} ${knip ? 'geknipt' : 'gekopieerd'}. Open een map en kies Plakken.`;
  teken();
}
async function plakken() {
  const k = fm.klembord;
  if (!k || !fm.pad || fm.pad === '#bak') return;
  const map = fm.pad;
  try {
    const r = await fetch('/api/bestanden/plak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paden: k.paden, doel: map, knip: k.knip }) });
    if (r.status === 401) return location.replace('/login');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.fout || 'Plakken is niet gelukt');
    if (k.knip) fm.klembord = null;   // verplaatsen gebeurt één keer
    const woord = k.knip ? 'Verplaatsen' : 'Kopiëren';
    for (;;) {
      const t = await (await fetch(`/api/taak?id=${d.taak}`)).json();
      fm.status = t.klaar ? (t.fout || `${k.namen.length === 1 ? k.namen[0] : `${k.namen.length} items`} ${k.knip ? 'verplaatst' : 'gekopieerd'}`)
        : `${woord}: ${t.huidig} (${t.totaal ? Math.round(100 * t.gedaan / t.totaal) : 0}% van ${maat(t.totaal)})`;
      tekenStatus();
      if (t.klaar) break;
      await new Promise((ok) => setTimeout(ok, 800));
    }
  } catch (e) { fm.status = e.message; }
  if (fm.pad === map) await haalMap(); else teken();
  setTimeout(() => { fm.status = ''; tekenStatus(); }, 6000);
}

function downloaden(it) {
  const a = el('a'); a.href = `/api/download?pad=${encodeURIComponent(padVan(it.naam))}`; a.download = it.naam;
  document.body.append(a); a.click(); a.remove();
}

// Uploaden, één voor één, met voortgang onderaan
function uploadKies() {
  const i = el('input'); i.type = 'file'; i.multiple = true;
  i.addEventListener('change', () => upload([...i.files]));
  i.click();
}
async function upload(bestanden) {
  if (!bestanden.length || !fm.pad || fm.pad === '#bak') return;
  const map = fm.pad;
  const fouten = [];
  for (const [n, b] of bestanden.entries()) {
    try {
      await new Promise((goed, fout) => {
        const x = new XMLHttpRequest();
        x.open('PUT', `/api/upload?pad=${encodeURIComponent(map)}&naam=${encodeURIComponent(b.name)}`);
        x.upload.onprogress = (e) => { fm.status = `Uploaden ${n + 1} van ${bestanden.length}: ${b.name} (${Math.round(100 * e.loaded / (e.total || 1))}%)`; tekenStatus(); };
        x.onload = () => (x.status === 200 ? goed() : fout(new Error((() => { try { return JSON.parse(x.responseText).fout; } catch { return 'Uploaden is niet gelukt'; } })())));
        x.onerror = () => fout(new Error('Geen verbinding met de server'));
        x.send(b);
      });
    } catch (e) { fouten.push(`${b.name}: ${e.message}`); }
  }
  fm.status = fouten.length ? fouten.join(' · ') : `${bestanden.length} ${bestanden.length === 1 ? 'bestand' : 'bestanden'} geüpload`;
  if (fm.pad === map) await haalMap();
  setTimeout(() => { fm.status = ''; tekenStatus(); }, fouten.length ? 12000 : 4000);
}
function tekenStatus() { const s = document.querySelector('.fmvoet .status'); if (s) s.textContent = fm.status; }

function kruimels() {
  const k = el('div', 'kruimels');
  const link = (tekst, pad) => { const a = el('a', '', tekst); a.href = '#bestanden'; a.addEventListener('click', (e) => { e.preventDefault(); ga(pad); }); return a; };
  k.append(link('Bestanden', ''));
  if (fm.pad === '#bak') { k.append(el('span', 'sep', '›'), link('Prullenbak', '#bak')); return k; }
  const delen = fm.pad ? fm.pad.split('/') : [];
  const w = fm.wortelNamen?.[delen[0]] || delen[0];
  delen.forEach((d, i) => k.append(el('span', 'sep', '›'), link(i === 0 ? w : d, delen.slice(0, i + 1).join('/'))));
  return k;
}
function sorteer(items) {
  const f = { naam: (a, b) => a.naam.localeCompare(b.naam, 'nl', { numeric: true, sensitivity: 'base' }),
    grootte: (a, b) => (a.grootte ?? -1) - (b.grootte ?? -1), gewijzigd: (a, b) => (a.gewijzigd ?? 0) - (b.gewijzigd ?? 0),
    verwijderd: (a, b) => (a.verwijderd ?? 0) - (b.verwijderd ?? 0) }[fm.sort] || ((a, b) => a.naam.localeCompare(b.naam));
  return [...items].sort((a, b) => (b.map - a.map) || (fm.omhoog ? f(a, b) : f(b, a)));
}
function kolomKop(kolommen) {
  return el('div', 'lijstkop', el('span'), ...kolommen.map(([tekst, sleutel, rechts]) => {
    if (!sleutel) return el('span', 'kt', tekst);
    const b = el('button', rechts ? 'r' : '', tekst); b.type = 'button';
    if (fm.sort === sleutel) { const p = el('span', 'pijltje'); p.innerHTML = fm.omhoog ? BIC.op : BIC.neer; b.append(p); }
    b.addEventListener('click', () => { fm.omhoog = fm.sort === sleutel ? !fm.omhoog : true; fm.sort = sleutel; teken(); });
    return b;
  }), el('span'));
}
function meerKnop(regels) {
  const b = ikoon('meer', 'Meer', (e) => { e.stopPropagation(); menu(b, regels); }, 'meer');
  return b;
}

function wortelWeergave(d) {
  fm.wortelNamen = Object.fromEntries(d.wortels.map((w) => [w.id, w.naam]));
  const tegels = d.wortels.map((w) => {
    const t = el('button', 'wtegel'); t.type = 'button';
    const ic = el('div', 'bico'); ic.innerHTML = BIC[w.soort] || BIC.schijf;
    t.append(el('div', 'wkop', ic, el('div', 'wie', el('b', '', w.naam), el('span', 'klein', { schijf: 'Schijf', shares: 'Netwerkshares', appdata: 'Gegevens van apps (systeemschijf)' }[w.soort] || 'Gebruikers'))),
      balk(100 * (w.totaal - w.vrij) / (w.totaal || 1)), el('div', 'regel', el('span', 'klein', `${maat(w.vrij)} vrij`), el('span', 'klein', `van ${maat(w.totaal)}`)));
    t.addEventListener('click', () => ga(w.id));
    return t;
  });
  const bak = el('button', 'wtegel'); bak.type = 'button';
  const bic = el('div', 'bico'); bic.innerHTML = BIC.bak;
  bak.append(el('div', 'wkop', bic, el('div', 'wie', el('b', '', 'Prullenbak'), el('span', 'klein', d.bak ? `${d.bak} ${d.bak === 1 ? 'item' : 'items'}` : 'Leeg'))));
  bak.addEventListener('click', () => ga('#bak'));
  return [el('div', 'wtegels', ...tegels, bak),
    d.wortels.some((w) => w.soort === 'schijf') ? '' : el('p', 'klein', 'Koppel een schijf aan bij Schijven om die hier te zien.')];
}

function mapWeergave(d) {
  const items = sorteer(d.items);
  const rijen = items.map((it) => {
    const r = el('div', 'fmitem');
    r.append(bicoon(it), el('div', 'nm', el('span', 't', it.naam), el('span', 'm klein', it.map ? 'Map' : `${maat(it.grootte ?? 0)} · ${datumTekst(it.gewijzigd)}`)),
      el('span', 'gr', it.map ? '' : maat(it.grootte ?? 0)), el('span', 'kol', soortTekst(it)), el('span', 'kol', datumTekst(it.gewijzigd)),
      meerKnop([...(it.map ? [] : [['Downloaden', 'download', () => downloaden(it)]]), ['Kopiëren', 'kopieer', () => zetKlembord(it, false)], ['Knippen', 'knip', () => zetKlembord(it, true)], ['Hernoemen', 'potlood', () => hernoem(it)], ['Verwijderen', 'bak', () => verwijder(it), true]]));
    r.addEventListener('click', () => (it.map ? ga(padVan(it.naam)) : r.querySelector('.meer').click()));
    return r;
  });
  const mappen = d.items.filter((i) => i.map).length;
  const totaal = d.items.reduce((s, i) => s + (i.grootte || 0), 0);
  fm.telling = `${mappen} ${mappen === 1 ? 'map' : 'mappen'}, ${d.items.length - mappen} ${d.items.length - mappen === 1 ? 'bestand' : 'bestanden'} · ${maat(totaal)} · ${maat(d.vrij)} vrij`;
  return [kolomKop([['Naam', 'naam'], ['Grootte', 'grootte', true], ['Soort'], ['Gewijzigd', 'gewijzigd']]),
    el('div', 'fmitems', ...(rijen.length ? rijen : [el('div', 'leeg klein', 'Deze map is leeg. Sleep bestanden hierheen om te uploaden.')]))];
}

function bakWeergave(d) {
  const items = sorteer(d.items);
  const rijen = items.map((it) => {
    const r = el('div', 'fmitem');
    r.append(bicoon(it), el('div', 'nm', el('span', 't', it.naam), el('span', 'm klein', `${it.wortel} · ${new Date(it.verwijderd).toLocaleString('nl-NL')}`)),
      el('span', 'gr', it.grootte != null ? maat(it.grootte) : ''), el('span', 'kol', it.wortel), el('span', 'kol', datumTekst(it.verwijderd)),
      meerKnop([['Terugzetten', 'herstel', () => terugzetten(it)], ['Definitief verwijderen', 'bak', () => definitief([it]), true]]));
    r.addEventListener('click', () => r.querySelector('.meer').click());
    return r;
  });
  fm.telling = `${items.length} ${items.length === 1 ? 'item' : 'items'} in de prullenbak`;
  return [kolomKop([['Naam', 'naam'], ['Grootte', 'grootte', true], ['Schijf'], ['Verwijderd', 'verwijderd']]),
    el('div', 'fmitems', ...(rijen.length ? rijen : [el('div', 'leeg klein', 'De prullenbak is leeg.')]))];
}

function bestandenPagina() {
  if (fm.data === null && !fm.bezig) { fm.bezig = true; haalMap().finally(() => { fm.bezig = false; }); }
  const inMap = fm.pad && fm.pad !== '#bak';
  const nav = el('div', 'knopgroep', ikoon('terug', 'Terug', () => stap(fm.terug, fm.vooruit)), ikoon('vooruit', 'Vooruit', () => stap(fm.vooruit, fm.terug)), ikoon('vernieuw', 'Vernieuwen', haalMap));
  nav.children[0].disabled = !fm.terug.length; nav.children[1].disabled = !fm.vooruit.length;
  const plakKnop = ikoon('plak', fm.klembord ? `Plakken: ${fm.klembord.namen.join(', ')}` : 'Plakken', plakken);
  plakKnop.disabled = !fm.klembord;
  const maak = inMap ? el('div', 'maakrij', el('div', 'knopgroep', plakKnop), el('div', 'knopgroep maak', ikoon('nieuwemap', 'Nieuwe map', nieuweMap), ikoon('upload', 'Uploaden', uploadKies)))
    : fm.pad === '#bak' && fm.data?.items?.length ? knop('Prullenbak legen', 'knop licht rood', () => definitief(fm.data.items, true)) : '';
  const d = fm.data;
  const inhoud = !d ? [el('div', 'leeg klein', 'Laden…')] : d.fout ? [el('div', 'leeg klein', d.fout)]
    : fm.pad === '#bak' ? bakWeergave(d) : fm.pad ? mapWeergave(d) : wortelWeergave(d);
  const kaart = el('div', 'kaart fmkaart', el('div', 'gereedschap', nav, kruimels(), el('span', 'vul'), maak), ...inhoud,
    fm.pad && d && !d.fout ? el('div', 'fmvoet', el('span', 'klein', fm.telling || ''), el('span', 'klein status', fm.status)) : '');
  if (inMap) {
    kaart.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); kaart.classList.add('sleep'); } });
    kaart.addEventListener('dragleave', (e) => { if (!kaart.contains(e.relatedTarget)) kaart.classList.remove('sleep'); });
    kaart.addEventListener('drop', (e) => { e.preventDefault(); kaart.classList.remove('sleep'); upload([...e.dataTransfer.files].filter((f) => f.size || f.type)); });
  }
  return [kaart];
}

window.bestandenPagina = bestandenPagina;
window.haalMap = haalMap;
window.keuzemenu = menu;
window.BIC = BIC;
})();
