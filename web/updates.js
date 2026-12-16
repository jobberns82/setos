// Updates: setOS zelf bijwerken vanuit de nieuwste release op GitHub.
// Gebruikt el, knop, veld, venster uit app.js. Alleen updatesPagina en haalUpdates zijn van buiten te gebruiken.
(() => {
  let data = null;
  let bezig = null;   // { nieuw } zodra het bijwerken is gestart
  let fout = null;
  let sys = null;     // systeemupdates (apt)
  let sysFout = null;
  let sysTimer = null;
  let apps = null;    // app-updates
  let appsTimer = null;
  const SV = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;

  async function post(pad, gegevens) {
    const r = await fetch(`/api/updates/${pad}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(gegevens) });
    if (r.status === 401) return location.replace('/login');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.fout || 'Dat is niet gelukt');
    return d;
  }
  async function haalUpdates() {
    try {
      const r = await fetch('/api/updates/setos');
      if (r.status === 401) return location.replace('/login');
      data = await r.json();
    } catch { data = { fout: 'Geen verbinding met de server' }; }
    toonMelding();
    window.setosUpdate = !!(data && data.beschikbaar);
    if (!document.querySelector('dialog')) window.teken();
  }
  async function haalSys() {
    try {
      const r = await fetch('/api/updates/systeem');
      if (r.status === 401) return location.replace('/login');
      const d = await r.json();
      sys = { ...d, lijst: d.lijst || (sys && sys.lijst) || null };
    } catch { sysFout = 'Geen verbinding met de server'; }
    clearTimeout(sysTimer);
    if (sys && sys.taak.stand === 'bezig') sysTimer = setTimeout(haalSys, 2000);
    if (location.hash === '#updates' && !document.querySelector('dialog')) window.teken();
  }
  async function haalApps() {
    try {
      const r = await fetch('/api/apps/updates');
      if (r.status === 401) return location.replace('/login');
      apps = await r.json();
    } catch { /* blijft zoals het was */ }
    clearTimeout(appsTimer);
    if (apps && apps.controleert) appsTimer = setTimeout(haalApps, 2000);
    if (location.hash === '#updates' && !document.querySelector('dialog')) window.teken();
  }
  async function appsControleer() {
    try { await fetch('/api/apps/controleer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); } catch { /* de pagina toont de oude stand */ }
    if (apps) apps.controleert = true;
    window.teken(); haalApps();
  }
  function appsKaart() {
    if (!apps) { haalApps(); return el('div', 'kaart ctlijst', el('div', 'upd-regel', 'App-updates laden…')); }
    const lijst = Object.entries(apps.apps || {}).filter(([, r]) => r.update).sort(([a], [b]) => a.localeCompare(b));
    const tijd = apps.laatste ? `gecontroleerd om ${new Date(apps.laatste * 1000).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}` : 'nog niet gecontroleerd';
    const kop = el('div', 'ct-bar', el('div', 'ct-barinfo', el('b', '', 'Apps'),
      el('span', 'klein', apps.controleert ? 'Controleren…' : lijst.length ? `${lijst.length} ${lijst.length === 1 ? 'app heeft' : 'apps hebben'} een update` : `Alle apps zijn actueel, ${tijd}`)));
    const verse = el('button', 'ib'); verse.type = 'button'; verse.title = 'Nu controleren'; verse.setAttribute('aria-label', 'Nu controleren'); verse.disabled = !!apps.controleert;
    verse.innerHTML = SV('<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>');
    verse.addEventListener('click', appsControleer);
    kop.append(el('div', 'ct-acties', verse));
    const rijen = lijst.map(([naam, r]) => {
      const b = el('button', 'knop licht', 'Naar de app'); b.type = 'button';
      b.addEventListener('click', () => window.appsAPI.openApp(naam));
      const versies = (r.details || []).map((x) => (x.huidig && x.volgend ? `${x.huidig} → ${x.volgend}` : '')).filter(Boolean).join(', ');
      return el('div', 'upd-regel', el('span', '', r.titel || naam, versies ? el('span', 'klein', `  ${versies}`) : ''), b);
    });
    return el('div', 'kaart ctlijst', kop, ...rijen);
  }
  async function sysActie(a) {
    sysFout = null;
    try { await post('systeem/' + a, {}); } catch (e) { sysFout = e.message; }
    if (sys) sys.taak = { stand: 'bezig', soort: a, log: [] };
    window.teken(); haalSys();
  }
  function sysAlles() {
    const n = sys.lijst ? sys.lijst.length : 0;
    venster('Alles bijwerken', [
      el('p', 'klein', `${n} pakket${n === 1 ? '' : 'ten'} worden bijgewerkt. Dit kan enkele minuten duren en loopt door als je de pagina sluit. Soms is daarna een herstart van de server nodig.`),
    ], { tekst: 'Alles bijwerken', doe: () => sysActie('bijwerk') });
  }
  async function controleer() {
    fout = null;
    try { data = await post('controleer', {}); } catch (e) { fout = e.message; }
    toonMelding(); window.teken();
  }
  // Na het installeren herstart setOS; wacht tot de nieuwe versie antwoordt en laad de pagina opnieuw.
  function wachtOpNieuw(nieuw) {
    const loop = async () => {
      try {
        const r = await fetch('/api/versie', { cache: 'no-store' });
        if (r.ok && (await r.json()).versie === nieuw) return location.reload();
      } catch { /* de dienst herstart */ }
      setTimeout(loop, 2000);
    };
    setTimeout(loop, 3000);
  }
  const installeer = (g) => post('installeer', g).then((d) => { bezig = { nieuw: d.nieuw }; toonMelding(); wachtOpNieuw(d.nieuw); });
  // Eén klik op de melding of op Bekijken: de releasenotes en een definitieve knop, zonder wachtwoord
  function bijwerken() {
    venster(`setOS ${data.nieuwste} is beschikbaar`, [
      el('pre', 'upd-notities', data.notities || 'Geen releasenotes.'),
      el('p', 'klein', 'setOS haalt het pakket op, controleert de controlesom en installeert het. Daarna herstart setOS even. Je bestanden, shares, apps en instellingen blijven staan.'),
    ], { tekst: `Bijwerken naar ${data.nieuwste}`, doe: () => installeer({}) });
  }
  function terugzetten() {
    venster(`Terug naar setOS ${data.vorige}`, [
      el('p', 'klein', `setOS ${data.huidig} wordt vervangen door de vorige versie ${data.vorige}. Daarna herstart setOS even. Je bestanden, shares, apps en instellingen blijven staan.`),
    ], { tekst: `Terugzetten naar ${data.vorige}`, doe: () => installeer({ versie: data.vorige }) }, true);
  }

  // De melding bovenaan elke pagina zodra er een nieuwe versie is
  function toonMelding() {
    const m = document.getElementById('updmelding');
    if (!m) return;
    if (bezig) { m.hidden = false; m.replaceChildren(el('span', '', `setOS ${bezig.nieuw} wordt geïnstalleerd en herstart. Deze pagina laadt zelf opnieuw.`)); return; }
    const genegeerd = () => { try { return localStorage.getItem('setos-update-negeren') === (data && data.nieuwste); } catch (e) { return false; } };
    m.hidden = !(data && data.beschikbaar) || location.hash === '#updates' || genegeerd();   // op de pagina Updates staat het al
    if (m.hidden) return;
    const b = el('button', 'knop', 'Bekijken'); b.type = 'button'; b.addEventListener('click', bijwerken);
    const n = el('button', 'knop licht', 'Negeren'); n.type = 'button'; n.title = 'Verberg deze melding voor deze versie'; n.addEventListener('click', () => { try { localStorage.setItem('setos-update-negeren', data.nieuwste); } catch (e) { /* alleen een gemak per browser */ } toonMelding(); });
    m.replaceChildren(el('span', '', `setOS ${data.nieuwste} is beschikbaar`), b, n);
  }

  function updatesPagina() {
    if (!data) { haalUpdates(); return [el('div', 'kaart', el('div', 'klein', 'Laden…'))]; }
    const kop = el('div', 'ct-bar', el('div', 'ct-barinfo', el('b', '', 'setOS'), el('span', 'klein', `versie ${data.huidig}`)));
    const acties = el('div', 'ct-acties');
    const verse = el('button', 'ib'); verse.type = 'button'; verse.title = 'Nu controleren'; verse.setAttribute('aria-label', 'Nu controleren'); verse.innerHTML = SV('<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>');
    verse.addEventListener('click', controleer); verse.disabled = !!bezig;
    acties.append(verse); kop.append(acties);
    const inhoud = [];
    if (bezig) inhoud.push(el('div', 'upd-regel', `setOS ${bezig.nieuw} wordt geïnstalleerd en herstart. Deze pagina laadt zelf opnieuw.`));
    else if (fout || data.fout) inhoud.push(el('div', 'upd-regel waarschuw', fout || data.fout));
    else {
      if (data.beschikbaar) {
        const b = el('button', 'knop', 'Bekijken'); b.type = 'button'; b.addEventListener('click', bijwerken);
        inhoud.push(el('div', 'upd-regel', el('span', '', `Er is een nieuwe versie: ${data.nieuwste}`), b));
      } else inhoud.push(el('div', 'upd-regel', `setOS is actueel (${data.huidig}).`));
      if (data.vorige) {
        const t = el('button', 'knop licht', 'Terugzetten'); t.type = 'button'; t.addEventListener('click', terugzetten);
        inhoud.push(el('div', 'upd-regel', el('span', 'klein', `Vorige versie: ${data.vorige}`), t));
      }
    }
    return [el('div', 'kaart ctlijst', kop, ...inhoud), appsKaart(), sysKaart()];
  }
  function sysKaart() {
    if (!sys) { haalSys(); return el('div', 'kaart ctlijst', el('div', 'upd-regel', 'Systeemupdates laden…')); }
    const bezigNu = sys.taak.stand === 'bezig';
    const kop = el('div', 'ct-bar', el('div', 'ct-barinfo', el('b', '', 'Systeem'),
      el('span', 'klein', bezigNu ? (sys.taak.soort === 'zoek' ? 'Controleren…' : 'Bijwerken…') : sys.lijst ? (sys.lijst.length ? `${sys.lijst.length} updates beschikbaar` : 'Alles is bijgewerkt') : 'Onbekend')));
    const acties = el('div', 'ct-acties');
    const verse = el('button', 'ib'); verse.type = 'button'; verse.title = 'Nu controleren'; verse.setAttribute('aria-label', 'Nu controleren'); verse.disabled = bezigNu;
    verse.innerHTML = SV('<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>');
    verse.addEventListener('click', () => sysActie('zoek'));
    acties.append(verse);
    if (sys.lijst && sys.lijst.length && !bezigNu) { const b = el('button', 'knop', 'Alles bijwerken'); b.type = 'button'; b.addEventListener('click', sysAlles); acties.append(b); }
    kop.append(acties);
    const inhoud = [];
    if (sysFout) inhoud.push(el('div', 'upd-regel waarschuw', sysFout));
    if (sys.herstart && !bezigNu) inhoud.push(el('div', 'upd-regel waarschuw', 'De server moet opnieuw opstarten om alle updates te gebruiken.'));
    if (sys.taak.stand === 'fout') inhoud.push(el('div', 'upd-regel waarschuw', 'De laatste actie is niet gelukt. Zie de uitvoer hieronder.'));
    if (sys.taak.stand !== 'geen' && sys.taak.log && sys.taak.log.length && (bezigNu || sys.taak.stand === 'fout' || sys.taak.soort === 'bijwerk'))
      inhoud.push(el('pre', 'upd-notities', sys.taak.log.join('\n')));
    if (!bezigNu && sys.lijst) for (const u of sys.lijst)
      inhoud.push(el('div', 'upd-regel', el('span', '', u.naam + (u.beveiliging ? ' · beveiliging' : '')), el('span', 'klein', `${u.oud} → ${u.nieuw}`)));
    return el('div', 'kaart ctlijst', kop, ...inhoud);
  }
  addEventListener('hashchange', toonMelding);
  haalUpdates(); setInterval(haalUpdates, 30 * 60 * 1000);
  window.updatesPagina = updatesPagina;
  window.haalUpdates = haalUpdates;
})();
