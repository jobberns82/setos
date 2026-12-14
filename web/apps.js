// Apps: logica voor Docker Compose-apps (installeren, bewerken, verwijderen); de weergave staat in containers.js. Gebruikt el, knop, veld, venster, metLabel, maat uit app.js
// en keuzemenu/BIC uit bestanden.js. Eigen scope; alleen appsPagina en haalApps zijn van buiten te gebruiken.
(() => {
  let data = null;
  let laden = false;
  const bezig = {};   // app -> taak-id die nog loopt
  const melding = {}; // app -> laatste fout of bericht

  async function haalApps() {
    const r = await fetch('/api/apps');
    if (r.status === 401) return location.replace('/login');
    const d = await r.json().catch(() => ({}));
    data = r.ok ? d : { fout: d.fout || 'De apps konden niet worden gelezen' };
    teken();
  }

  async function stuurApp(actie, gegevens) {
    const r = await fetch(`/api/apps/${actie}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(gegevens) });
    if (r.status === 401) return location.replace('/login');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.fout || 'Dat is niet gelukt');
    if (d.taak && gegevens.naam) volg(gegevens.naam, d.taak);
    return d;
  }

  // Volgt een taak op de achtergrond en toont de laatste regel van Docker bij de app
  async function volg(naam, tid) {
    bezig[naam] = { tid, regel: 'Bezig…' }; delete melding[naam];
    teken();
    for (;;) {
      await new Promise((ok) => setTimeout(ok, 1200));
      const r = await fetch(`/api/taak?id=${tid}`).catch(() => null);
      if (!r || !r.ok) break;
      const t = await r.json();
      bezig[naam].regel = (t.log && t.log.length ? t.log[t.log.length - 1] : t.huidig) || 'Bezig…';
      bezig[naam].log = t.log || [];
      if (t.klaar) { if (t.fout) melding[naam] = { fout: true, tekst: t.fout, log: t.log || [] }; break; }
      teken();
    }
    delete bezig[naam];
    await haalApps();
  }

  const appVenster = (titel, inhoud, actie, gevaar, breed) => {
    const d = venster(titel, inhoud, { tekst: actie.tekst, doe: async (v) => { await actie.doe(v); await haalApps(); } }, gevaar);
    if (breed) d.classList.add('breed');
    return d;
  };
  function installeer() {
    composeVenster({ maak: appVenster, titel: 'App installeren', nieuw: true, tekst: 'Installeren',
      doe: (naam, compose) => stuurApp('installeer', { naam, compose }) });
  }
  async function bewerk(app) {
    const r = await fetch(`/api/apps/compose?naam=${encodeURIComponent(app.naam)}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { melding[app.naam] = { fout: true, tekst: d.fout || 'Lezen is niet gelukt' }; return teken(); }
    composeVenster({ maak: appVenster, titel: `${app.naam} bewerken`, naam: app.naam, compose: d.compose, nieuw: false,
      tekst: 'Opslaan en starten', doe: (naam, compose) => stuurApp('wijzig', { naam, compose }) });
  }
  function verwijder(app) {
    const ww = veld('wachtwoord', 'password', 'Wachtwoord'); ww.autocomplete = 'current-password';
    const wwRij = metLabel('Je eigen wachtwoord (nodig om de appdata te wissen)', ww); wwRij.hidden = true;
    const v = vink('data', 'Ook de appdata wissen');
    v.querySelector('input').addEventListener('change', (e) => { wwRij.hidden = !e.target.checked; });
    appVenster(`${app.naam} verwijderen`, [
      el('p', 'klein', `De containers worden gestopt en verwijderd. De appdata in ${app.data} blijft staan, tenzij je hieronder kiest om die te wissen.`),
      v, wwRij],
    { tekst: 'Verwijderen', doe: (x) => {
      if (x.data && !x.wachtwoord) throw new Error('Vul je wachtwoord in om de appdata te wissen');
      return stuurApp('verwijder', { naam: app.naam, data: x.data, wachtwoord: x.data ? x.wachtwoord : '' });
    } }, true);
  }
  async function logboek(app) {
    const pre = el('pre', 'logboek', 'Laden…');
    const d = el('dialog', 'breed');
    const sluit = knop('Sluiten', 'knop licht', () => d.close());
    const ververs = knop('Vernieuwen', 'knop licht', () => laad());
    d.append(el('div', 'logkop', el('h2', '', `Logboek van ${app.naam}`)), pre, el('div', 'knoppen', ververs, sluit));
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal();
    async function laad() {
      const r = await fetch(`/api/apps/logboek?naam=${encodeURIComponent(app.naam)}`);
      const j = await r.json().catch(() => ({}));
      pre.textContent = r.ok ? (j.logboek || 'Nog geen meldingen.') : (j.fout || 'Lezen is niet gelukt');
      pre.scrollTop = pre.scrollHeight;
    }
    laad();
  }
  function kiesAppdata() {
    const keuze = el('select'); keuze.name = 'schijf'; keuze.setAttribute('aria-label', 'Schijf');
    for (const s of data.schijven) {
      const o = el('option', '', `${s.naam} (${maat(s.vrij)} vrij)`); o.value = s.pad;
      o.selected = s.pad === 'systeem' ? data.appdata === data.systeem : data.appdata ? data.appdata.startsWith(`${s.pad}/`) : false;
      keuze.append(o);
    }
    appVenster('Schijf voor de appdata', [metLabel('Schijf', keuze),
      el('p', 'klein', 'De gegevens van elke app komen in de map AppData op deze schijf. Kies je een aparte schijf, dan starten Docker en je apps pas als die is aangekoppeld. De systeemschijf is er altijd, maar is vaak klein: houd de vrije ruimte in de gaten.'),
      ...(data.apps.length ? [el('p', 'klein waarschuw', 'Bestaande apps blijven hun huidige map gebruiken. Alleen nieuwe apps komen op de nieuwe schijf.')] : [])],
    { tekst: 'Opslaan', doe: (v) => stuurApp('appdata', { schijf: v.schijf }) });
  }

  // De pagina zelf staat in containers.js; hier blijft de logica voor installeren, bewerken en verwijderen.
  window.appsAPI = { installeer, kiesAppdata, bewerk, verwijder, stuurApp, haalApps, bezig, melding, data: () => data };
  window.bewerkApp = (naam) => bewerk({ naam });
})();
