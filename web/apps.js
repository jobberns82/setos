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

  // ---- de pagina Apps: overzicht met tegels; Nieuwe app opent een eigen scherm met Compose bovenaan en het formulier eronder
  let formulier = null;
  let scherm = 'lijst';   // 'lijst', 'nieuw' of 'bewerk'
  function naarLijst() { formulier = null; bewerkApp = null; scherm = 'lijst'; teken(); haalApps(); }
  function bouwFormulier() {
    const fout = el('p', 'fout');
    const ok = el('button', 'knop', 'Installeren'); ok.type = 'button';
    const doos = el('div', 'kaart cf-kaart');
    composeVenster({ pagina: true, nieuw: true, titel: 'Nieuwe app', tekst: 'Installeren',
      doe: (naam, compose) => stuurApp('installeer', { naam, compose }),
      maak: (titel, inhoud, actie) => {
        ok.addEventListener('click', async () => {
          ok.disabled = true; fout.textContent = '';
          try { await actie.doe(); naarLijst(); }
          catch (er) { if (!er.stil) fout.textContent = er.message; }
          ok.disabled = false;
        });
        doos.append(el('h2', '', titel), ...inhoud, fout, el('div', 'knoppen', knop('Annuleren', 'knop licht', naarLijst), ok));
        return doos;
      } });
    return doos;
  }
  const STATUS = { actief: 'Actief', deels: 'Deels actief', gestopt: 'Gestopt', bezig: 'Bezig' };
  const standaardAdres = (a) => (a.poorten && a.poorten.length ? `http://${location.hostname}:${a.poorten[0]}` : '');
  const adres = (a) => a.url || standaardAdres(a);
  const logoUrl = (a) => `/api/apps/logo?naam=${encodeURIComponent(a.naam)}&v=${a.logo}`;
  function letter(a) {
    const l = el('span', 'ap-letter');
    if (a.logo) { const i = el('img'); i.src = logoUrl(a); i.alt = ''; l.classList.add('met-logo'); l.append(i); } else l.textContent = (a.naam[0] || '?').toUpperCase();
    return l;
  }
  function tegel(a) {
    const b = bezig[a.naam], m = melding[a.naam];
    const status = b ? 'bezig' : a.status;
    const sub = b ? b.regel : m ? m.tekst : STATUS[status] || a.status;
    const doel = adres(a);
    const t = el('div', `ap-tegel${m && !b ? ' fout' : ''}`, letter(a),
      el('b', 'ap-naam', a.titel || a.naam),
      el('span', `ap-sub klein${m && !b ? ' waarschuw' : ''}`, el('i', `ap-stip ${m && !b ? 'gestopt' : status}`), sub),
      el('span', 'ap-poort klein', a.poorten && a.poorten.length ? `:${a.poorten.slice(0, 3).join(' :')}` : `${a.containers} ${a.containers === 1 ? 'container' : 'containers'}`));
    if (doel) { const l = el('a', 'ap-link'); l.href = doel; l.target = '_blank'; l.rel = 'noopener'; l.title = `Openen: ${doel}`; l.setAttribute('aria-label', `${a.titel || a.naam} openen`); t.append(l); t.classList.add('klik'); }
    const pot = el('button', 'ib ap-potlood'); pot.type = 'button'; pot.title = 'Bewerken'; pot.setAttribute('aria-label', `${a.titel || a.naam} bewerken`); pot.innerHTML = BIC.potlood;
    pot.addEventListener('click', () => { bewerk(a); });
    t.append(pot);
    return t;
  }
  // ---- bestaande app bewerken: naam, adres en logo, daaronder Compose en formulier
  let bewerkApp = null;
  async function bewerk(a) {
    scherm = 'bewerk'; bewerkApp = a; formulier = null; teken();
    const r = await fetch(`/api/apps/compose?naam=${encodeURIComponent(a.naam)}`);
    const d = await r.json().catch(() => ({}));
    if (scherm !== 'bewerk' || bewerkApp !== a) return;
    if (!r.ok) { melding[a.naam] = { fout: true, tekst: d.fout || 'Lezen is niet gelukt' }; return naarLijst(); }
    formulier = bouwBewerk(a, d.compose); teken();
  }
  function bouwBewerk(a, origineel) {
    const fout = el('p', 'fout');
    const ok = el('button', 'knop', 'Opslaan'); ok.type = 'button';
    const doos = el('div', 'kaart cf-kaart');
    const titel = veld('titel', 'text', a.naam); titel.value = a.titel || ''; titel.maxLength = 60;
    const url = veld('url', 'url', standaardAdres(a) || 'http://…'); url.value = a.url || ''; url.autocapitalize = 'none';
    let logoNieuw = null, logoWeg = false;
    const weg = knop('Logo wissen', 'knop licht', () => { logoNieuw = null; logoWeg = true; bestand.value = ''; toon(); });
    const kijk = el('span', 'ap-letter ap-klein'); const toon = () => { kijk.replaceChildren(); kijk.classList.toggle('met-logo', !!(logoNieuw || (a.logo && !logoWeg)));
      if (logoNieuw || (a.logo && !logoWeg)) { const i = el('img'); i.src = logoNieuw || logoUrl(a); i.alt = ''; kijk.append(i); } else kijk.textContent = (a.naam[0] || '?').toUpperCase();
      weg.hidden = !(logoNieuw || (a.logo && !logoWeg)); };
    const bestand = el('input'); bestand.type = 'file'; bestand.accept = 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml'; bestand.hidden = true;
    bestand.addEventListener('change', () => {
      const f = bestand.files[0]; if (!f) return;
      if (f.size > 3 * 1024 * 1024) { fout.textContent = 'Het logo is te groot (maximaal 3 MB)'; bestand.value = ''; return; }
      const lezer = new FileReader(); fout.textContent = '';
      lezer.onload = () => { logoNieuw = lezer.result; logoWeg = false; toon(); };
      lezer.readAsDataURL(f);
    });
    toon();
    const weergave = el('div', 'cf-blok',
      el('b', '', 'Weergave'),
      el('div', 'ap-vorm',
        el('label', 'cf-veld', el('span', 'klein', 'Naam in het overzicht'), titel),
        el('label', 'cf-veld', el('span', 'klein', 'Adres om de app te openen'), url),
        el('div', 'cf-veld', el('span', 'klein', 'Logo'), el('div', 'ap-logorij', kijk, knop('Logo kiezen…', 'knop licht', () => bestand.click()), weg, bestand))),
      el('p', 'klein', 'Laat het adres leeg om de app te openen op de eerste poort. Een logo mag PNG, JPG, GIF, WebP of SVG zijn, tot 3 MB.'));
    composeVenster({ pagina: true, nieuw: false, naam: a.naam, compose: origineel, titel: `${a.titel || a.naam} bewerken`, tekst: 'Opslaan',
      doe: async (naam, compose) => {
        await stuurApp('meta', { naam: a.naam, titel: titel.value, url: url.value.trim(), ...(logoNieuw ? { logo: logoNieuw } : {}), ...(logoWeg ? { logo_weg: true } : {}) });
        if (compose !== origineel) return stuurApp('wijzig', { naam: a.naam, compose });
      },
      maak: (t, inhoud, actie) => {
        ok.addEventListener('click', async () => {
          ok.disabled = true; fout.textContent = '';
          try { await actie.doe(); naarLijst(); }
          catch (er) { if (!er.stil) fout.textContent = er.message; }
          ok.disabled = false;
        });
        doos.append(el('h2', '', t), weergave, ...inhoud, fout, el('div', 'knoppen', knop('Annuleren', 'knop licht', naarLijst), ok));
        return doos;
      } });
    return doos;
  }

  let terug = null, laadkaart = null;   // blijven dezelfde elementen, zodat de pagina bij verversen niet opnieuw wordt opgebouwd
  const terugBalk = () => terug || (terug = el('div', 'ap-bar', knop('← Apps', 'knop licht', naarLijst)));
  const laadKaart = () => laadkaart || (laadkaart = el('div', 'kaart', el('div', 'klein', 'Laden…')));
  function appsPagina() {
    const ad = data || {};
    if (!data && !laden) { laden = true; haalApps().finally(() => { laden = false; }); }
    if (scherm === 'bewerk') return [terugBalk(), formulier || laadKaart()];
    if (scherm === 'nieuw') {
      if (!formulier) formulier = bouwFormulier();
      return [terugBalk(), formulier];
    }
    const nieuw = knop('+ Nieuwe app', 'knop', () => { scherm = 'nieuw'; teken(); });
    nieuw.disabled = !ad.appdata_ok;
    const aantal = (ad.apps || []).length;
    const sch = el('div', 'ap-bar',
      el('div', 'ap-kop', el('b', '', !data ? 'Laden…' : `${aantal} ${aantal === 1 ? 'app' : 'apps'}`),
        el('span', `klein${ad.appdata_ok ? '' : ' waarschuw'}`, !data ? '' : !ad.appdata ? 'Kies eerst een schijf voor de appdata'
          : !ad.appdata_ok ? `De schijf van ${ad.appdata} is niet aangekoppeld`
            : `Appdata: ${ad.appdata}${ad.appdata === ad.systeem ? ' (systeemschijf)' : ''} · ${maat(ad.vrij)} vrij`)),
      el('div', 'ap-knoppen', ...(data ? [knop('Schijf kiezen', 'knop licht', kiesAppdata)] : []), nieuw));
    const namen = new Set((ad.apps || []).map((a) => a.naam));
    const bijna = Object.keys(bezig).filter((n) => !namen.has(n)).map((n) => ({ naam: n, status: 'bezig', containers: 0, poorten: [] }));
    const tegels = [...(ad.apps || []), ...bijna].map(tegel);
    return [sch, tegels.length ? el('div', 'ap-raster', ...tegels)
      : el('div', 'kaart', el('div', 'klein', data ? (ad.appdata_ok ? 'Nog geen apps. Kies + Nieuwe app en plak een compose-bestand.' : 'Kies eerst een schijf voor de appdata, daarna kun je apps installeren.') : 'Laden…'))];
  }
  setInterval(() => { if (location.hash === '#apps' && scherm === 'lijst' && !document.hidden && !document.querySelector('dialog[open]')) haalApps(); }, 4000);

  window.appsPagina = appsPagina;
  window.appsAPI = { haalApps };
})();
