// Apps: Docker Compose-apps installeren en beheren. Gebruikt el, knop, veld, venster, metLabel, maat uit app.js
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
  function composeVeld(tekst) {
    const t = el('textarea'); t.name = 'compose'; t.rows = 14; t.spellcheck = false; t.value = tekst || '';
    t.setAttribute('aria-label', 'Compose-bestand');
    t.placeholder = 'services:\n  mijnapp:\n    image: ...\n    ports:\n      - "8080:80"\n    volumes:\n      - ${APPDATA}/config:/config\n    restart: unless-stopped';
    t.addEventListener('keydown', (e) => {   // Tab geeft twee spaties, zoals in een editor
      if (e.key === 'Tab') { e.preventDefault(); const p = t.selectionStart; t.setRangeText('  ', p, t.selectionEnd, 'end'); }
    });
    return t;
  }
  const hulp = () => el('p', 'klein', 'Gebruik ${APPDATA} voor de map van deze app op de appdata-schijf, bijvoorbeeld ${APPDATA}/config:/config.');

  function installeer() {
    const naam = veld('naam', 'text', 'Naam, bijvoorbeeld jellyfin'); naam.autocapitalize = 'none'; naam.spellcheck = false;
    appVenster('App installeren', [metLabel('Naam van de app', naam), metLabel('Compose-bestand', composeVeld()), hulp()],
      { tekst: 'Installeren', doe: (v) => stuurApp('installeer', { naam: v.naam, compose: v.compose }) }, false, true);
  }
  async function bewerk(app) {
    const r = await fetch(`/api/apps/compose?naam=${encodeURIComponent(app.naam)}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { melding[app.naam] = { fout: true, tekst: d.fout || 'Lezen is niet gelukt' }; return teken(); }
    appVenster(`${app.naam} bewerken`, [metLabel('Compose-bestand', composeVeld(d.compose)), hulp(),
      el('p', 'klein', 'Na opslaan wordt de app opnieuw gestart met het nieuwe bestand.')],
    { tekst: 'Opslaan en starten', doe: (v) => stuurApp('wijzig', { naam: app.naam, compose: v.compose }) }, false, true);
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

  const STATUS = { actief: ['Actief', 'rol beheerder'], deels: ['Deels actief', 'rol'], gestopt: ['Gestopt', 'rol'], bezig: ['Bezig', 'rol'] };
  function appRij(app) {
    const b = bezig[app.naam];
    const m = melding[app.naam];
    const poort = app.poorten[0];
    const info = b ? b.regel : m ? m.tekst
      : [`${app.containers} ${app.containers === 1 ? 'container' : 'containers'}`, app.poorten.length ? `poort ${app.poorten.join(', ')}` : ''].filter(Boolean).join(' · ');
    const [stTekst, stKlasse] = STATUS[b ? 'bezig' : app.status];
    const open = el('a', 'knop licht', 'Openen');
    if (poort && app.status !== 'gestopt') { open.href = `${location.protocol}//${location.hostname}:${poort}/`; open.target = '_blank'; open.rel = 'noopener'; } else open.classList.add('uit');
    const aan = app.status === 'actief' || app.status === 'deels';
    const startStop = knop(aan ? 'Stoppen' : 'Starten', 'knop licht', () => stuurApp(aan ? 'stop' : 'start', { naam: app.naam }).catch((e) => { melding[app.naam] = { fout: true, tekst: e.message }; teken(); }));
    const meer = knop('Meer', 'knop licht', () => keuzemenu(meer, [
      ['Herstarten', 'vernieuw', () => stuurApp('herstart', { naam: app.naam }).catch((e) => { melding[app.naam] = { fout: true, tekst: e.message }; teken(); })],
      ['Bijwerken', 'download', () => stuurApp('bijwerken', { naam: app.naam }).catch((e) => { melding[app.naam] = { fout: true, tekst: e.message }; teken(); })],
      ['Bewerken', 'potlood', () => bewerk(app)],
      ['Logboek', 'doc', () => logboek(app)],
      ['Verwijderen', 'bak', () => verwijder(app), true]]));
    if (b) { startStop.disabled = true; meer.disabled = true; }
    const wie = el('div', 'wie', el('b', '', app.naam), el('span', `klein${m && m.fout ? ' waarschuw' : ''}`, info));
    return el('div', 'persoon', el('div', 'avatar', app.naam[0].toUpperCase()), wie, el('span', stKlasse, stTekst), el('div', 'acties', open, startStop, meer));
  }

  function appsPagina() {
    if (!data) { if (!laden) { laden = true; haalApps().finally(() => { laden = false; }); } return [el('div', 'kaart', el('div', 'klein', 'Laden…'))]; }
    if (data.fout) return [el('div', 'kaart', el('div', 'klein', data.fout))];
    if (!data.docker) return [el('div', 'kaart', el('div', 'klein', 'Docker is niet geïnstalleerd op deze server.'))];
    const ad = el('div', 'kaart los',
      el('div', 'wie', el('b', '', 'Appdata'), el('span', `klein${data.appdata_ok ? '' : ' waarschuw'}`,
        data.appdata ? (data.appdata_ok ? `Alle apps bewaren hun gegevens in ${data.appdata}${data.appdata === data.systeem ? ' (systeemschijf)' : ''} · ${maat(data.vrij)} vrij` : `De schijf van ${data.appdata} is niet aangekoppeld`)
          : 'Kies eerst een schijf waarop de apps hun gegevens bewaren')),
      knop(data.appdata ? 'Wijzigen' : 'Schijf kiezen', data.appdata ? 'knop licht' : 'knop', kiesAppdata));
    // waarschuwing als de appdata-schijf bijna vol is (minder dan 10% of 5 GB vrij)
    if (data.appdata_ok && data.totaal && (data.vrij < data.totaal * 0.1 || data.vrij < 5e9)) {
      ad.querySelector('.wie').append(el('span', 'klein waarschuw', `Let op: er is nog maar ${maat(data.vrij)} vrij. Een volle ${data.appdata === data.systeem ? 'systeemschijf kan de hele server laten vastlopen' : 'schijf laat apps vastlopen'}.`));
    }
    const nieuw = knop('App installeren', 'knop', installeer);
    nieuw.disabled = !data.appdata_ok;
    const rijen = data.apps.map(appRij);
    return [ad,
      el('div', 'balkje ruimte', el('span', 'klein', `${rijen.length} ${rijen.length === 1 ? 'app' : 'apps'}`), el('div', 'knoppen', knop('Vernieuwen', 'knop licht', haalApps), nieuw)),
      el('div', 'kaart', ...(rijen.length ? rijen : [el('div', 'klein', data.appdata_ok ? 'Nog geen apps. Kies App installeren en plak een compose-bestand.' : 'Kies eerst een schijf voor de appdata.')]))];
  }

  window.appsPagina = appsPagina;
  window.haalApps = haalApps;
})();
