// Apps: logica voor Docker Compose-apps (alleen installeren); de pagina Apps staat onderaan. Gebruikt el, knop, veld, venster, metLabel, maat uit app.js
// en keuzemenu/BIC uit bestanden.js. Eigen scope; alleen appsPagina en appsAPI.haalApps zijn van buiten te gebruiken.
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
      if (t.klaar) { if (t.fout) melding[naam] = { fout: true, tekst: t.fout, log: t.log || [] }; else gelukt[naam] = true; break; }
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

  // ---- de pagina Apps: Compose bovenaan, het formulier eronder, alles op de pagina zelf
  const gelukt = {};   // app -> true zodra de installatie klaar is
  let formulier = null;
  function bouwFormulier() {
    const fout = el('p', 'fout');
    const ok = el('button', 'knop', 'Installeren'); ok.type = 'button';
    const doos = el('div', 'kaart cf-kaart');
    composeVenster({ pagina: true, nieuw: true, titel: 'Nieuwe app', tekst: 'Installeren',
      doe: (naam, compose) => stuurApp('installeer', { naam, compose }),
      maak: (titel, inhoud, actie) => {
        ok.addEventListener('click', async () => {
          ok.disabled = true; fout.textContent = '';
          try { await actie.doe(); formulier = null; teken(); }
          catch (er) { if (!er.stil) fout.textContent = er.message; }
          ok.disabled = false;
        });
        doos.append(el('h2', '', titel), ...inhoud, fout, el('div', 'knoppen', ok));
        return doos;
      } });
    return doos;
  }
  function appsPagina() {
    const ad = data || {};
    if (!data && !laden) { laden = true; haalApps().finally(() => { laden = false; }); }
    const sch = el('div', 'ap-bar',
      el('span', `klein${ad.appdata_ok ? '' : ' waarschuw'}`, !data ? 'Laden…' : !ad.appdata ? 'Kies eerst een schijf voor de appdata'
        : !ad.appdata_ok ? `De schijf van ${ad.appdata} is niet aangekoppeld`
          : `Appdata: ${ad.appdata}${ad.appdata === ad.systeem ? ' (systeemschijf)' : ''} · ${maat(ad.vrij)} vrij`),
      ...(data ? [knop('Schijf kiezen', 'knop licht', kiesAppdata)] : []));
    if (!formulier) formulier = bouwFormulier();
    const regels = [
      ...Object.entries(bezig).map(([n, b]) => el('div', 'ap-regel', el('b', '', n), el('span', 'klein', b.regel))),
      ...Object.entries(melding).map(([n, m]) => el('div', 'ap-regel', el('b', '', n), el('span', 'klein waarschuw', m.tekst))),
      ...Object.keys(gelukt).filter((n) => !bezig[n] && !melding[n]).map((n) => el('div', 'ap-regel', el('b', '', n), el('span', 'klein ok', 'Geïnstalleerd en gestart'))),
    ];
    return [sch, ...(regels.length ? [el('div', 'kaart', ...regels)] : []), formulier];
  }

  window.appsPagina = appsPagina;
  window.appsAPI = { haalApps };
})();
