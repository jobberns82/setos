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

function dashboard(d) {
  const sys = d.schijven.find((s) => s.pad === '/');
  const g = d.geheugen;
  const schijven = el('div', 'kaart', el('h2', '', 'Schijven'), ...d.schijven.map((s) => {
    const r = el('div', '', el('div', 'regel', el('span', '', s.naam), el('span', 'klein', `${maat(s.gebruikt)} van ${maat(s.totaal)}`)), balk(100 * s.gebruikt / s.totaal));
    r.style.padding = '8px 0';
    r.firstChild.style.padding = '0';
    r.lastChild.style.marginTop = '6px';
    return r;
  }));
  const up = d.updates === null ? 'onbekend' : d.updates === 0 ? 'bijgewerkt' : `${d.updates} beschikbaar`;
  const stat = el('div', 'kaart', el('h2', '', 'Status'), regel('Updates', up, d.updates ? 'warn' : 'ok'), dienstRegel('Samba', d.samba), dienstRegel('Docker', d.docker));
  return [
    el('div', 'rij vier',
      tegel('Processor', `${d.cpu}%`, `${d.kernen} kernen`, d.cpu),
      tegel('Geheugen', maat(g.gebruikt), `van ${maat(g.totaal)}`, 100 * g.gebruikt / g.totaal),
      tegel('Temperatuur', d.temperatuur === null ? '–' : `${d.temperatuur} °C`, d.temperatuur === null ? 'geen sensor' : 'processor', d.temperatuur || 0),
      sys ? tegel('Systeemschijf', maat(sys.gebruikt), `van ${maat(sys.totaal)}`, 100 * sys.gebruikt / sys.totaal) : ''),
    el('div', 'rij twee', schijven, stat),
  ];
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
  $('#teller').textContent = gegevens.updates;
  $('#teller').hidden = !gegevens.updates;
  $('button.uit span').textContent = `Uitloggen (${gegevens.gebruiker})`;
  $('#inhoud').replaceChildren(...(actief === links[0] ? dashboard(gegevens) : [el('div', 'kaart', el('h2', '', naam), el('div', 'klein', 'Dit onderdeel volgt in een latere fase.'))]));
}

async function haal() {
  if (document.hidden) return;
  try {
    const r = await fetch('/api/status');
    if (r.status === 401) return location.replace('/login');
    if (r.ok) { gegevens = await r.json(); teken(); }
  } catch { $('#sub').textContent = 'Geen verbinding met de server'; }
}

addEventListener('hashchange', () => { $('.app').classList.remove('open'); teken(); });
$('.menuknop').addEventListener('click', (e) => { e.stopPropagation(); $('.app').classList.toggle('open'); });
$('.hoofd').addEventListener('click', () => $('.app').classList.remove('open'));
$('button.uit').addEventListener('click', async () => { await fetch('/api/uitloggen', { method: 'POST' }); location.replace('/login'); });
addEventListener('visibilitychange', haal);
haal();
setInterval(haal, 3000);
