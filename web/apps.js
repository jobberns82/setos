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
    teken(); rijBij();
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
      rijBij();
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
  function naarLijst() { formulier = null; bewerkApp = null; rij = null; scherm = 'lijst'; teken(); haalApps(); }
  function bouwFormulier() {
    const fout = el('p', 'fout');
    const ok = el('button', 'knop', 'Installeren'); ok.type = 'button';
    const doos = el('div', 'kaart cf-kaart');
    const wg = weergaveBlok({ naam: '', logo: 0 }, fout);
    composeVenster({ pagina: true, nieuw: true, titel: 'Nieuwe app', tekst: 'Installeren',
      doe: async (naam, compose) => {
        const r = await stuurApp('installeer', { naam, compose });
        if (!wg.leeg()) {   // de app staat er al: een fout bij de weergave mag het installeren niet ongedaan lijken te maken
          try { await stuurApp('meta', { naam, ...wg.meta() }); }
          catch (e) { melding[naam] = { fout: true, tekst: `Weergave niet opgeslagen: ${e.message}` }; }
        }
        return r;
      },
      maak: (titel, inhoud, actie) => {
        ok.addEventListener('click', async () => {
          ok.disabled = true; fout.textContent = '';
          try { await actie.doe(); naarLijst(); }
          catch (er) { if (!er.stil) fout.textContent = er.message; }
          ok.disabled = false;
        });
        doos.append(el('h2', '', titel), wg.weergave, ...inhoud, fout, el('div', 'knoppen', knop('Annuleren', 'knop licht', naarLijst), ok));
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
  function tegel(a, zonderPotlood) {
    const b = bezig[a.naam], m = melding[a.naam];
    const status = b ? 'bezig' : a.status;
    const sub = b ? b.regel : m ? m.tekst : STATUS[status] || a.status;
    const doel = adres(a);
    const t = el('div', `ap-tegel${m && !b ? ' fout' : ''}`, letter(a),
      el('b', 'ap-naam', a.titel || a.naam),
      el('span', `ap-sub klein${m && !b ? ' waarschuw' : ''}`, el('i', `ap-stip ${m && !b ? 'gestopt' : status}`), sub),
      el('span', 'ap-poort klein', a.poorten && a.poorten.length ? `:${a.poorten.slice(0, 3).join(' :')}` : `${a.containers} ${a.containers === 1 ? 'container' : 'containers'}`));
    if (a.update) { const p = el('i', 'ap-upd'); p.title = 'Update beschikbaar'; t.append(p); }
    if (doel) { const l = el('a', 'ap-link'); l.href = doel; l.target = '_blank'; l.rel = 'noopener'; l.title = `Openen: ${doel}`; l.setAttribute('aria-label', `${a.titel || a.naam} openen`); t.append(l); t.classList.add('klik'); }
    const pot = el('button', 'ib ap-potlood'); pot.type = 'button'; pot.title = 'Bewerken'; pot.setAttribute('aria-label', `${a.titel || a.naam} bewerken`); pot.innerHTML = BIC.potlood;
    pot.addEventListener('click', () => { bewerk(a); });
    if (!zonderPotlood) t.append(pot);
    return t;
  }
  // ---- het blok "Weergave" (naam, adres, logo): gebruikt bij het aanmaken én bij het bewerken
  function weergaveBlok(a, fout) {
    const titel = veld('titel', 'text', a.naam || 'Naam in het overzicht'); titel.value = a.titel || ''; titel.maxLength = 60;
    const url = veld('url', 'url', standaardAdres(a) || 'http://…'); url.value = a.url || ''; url.autocapitalize = 'none';
    let logoNieuw = null, logoWeg = false;
    const heeft = () => !!(logoNieuw || (a.logo && !logoWeg));
    const weg = knop('Logo wissen', 'knop licht', () => { logoNieuw = null; logoWeg = true; bestand.value = ''; toon(); });
    const kijk = el('span', 'ap-letter ap-klein');
    const toon = () => {
      kijk.replaceChildren(); kijk.classList.toggle('met-logo', heeft());
      if (heeft()) { const i = el('img'); i.src = logoNieuw || logoUrl(a); i.alt = ''; kijk.append(i); } else kijk.textContent = ((a.naam || titel.value || '?')[0] || '?').toUpperCase();
      weg.hidden = !heeft();
    };
    const bestand = el('input'); bestand.type = 'file'; bestand.accept = 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml'; bestand.hidden = true;
    bestand.addEventListener('change', () => {
      const f = bestand.files[0]; if (!f) return;
      if (f.size > 3 * 1024 * 1024) { fout.textContent = 'Het logo is te groot (maximaal 3 MB)'; bestand.value = ''; return; }
      const lezer = new FileReader(); fout.textContent = '';
      lezer.onload = () => { logoNieuw = lezer.result; logoWeg = false; toon(); };
      lezer.readAsDataURL(f);
    });
    titel.addEventListener('input', () => { if (!a.naam && !heeft()) toon(); });
    toon();
    const weergave = el('div', 'cf-blok',
      el('b', '', 'Weergave'),
      el('div', 'ap-vorm',
        el('label', 'cf-veld', el('span', 'klein', 'Naam in het overzicht'), titel),
        el('label', 'cf-veld', el('span', 'klein', 'Adres om de app te openen'), url),
        el('div', 'cf-veld', el('span', 'klein', 'Logo'), el('div', 'ap-logorij', kijk, knop('Logo kiezen…', 'knop licht', () => bestand.click()), weg, bestand))),
      el('p', 'klein', 'Laat het adres leeg om de app te openen op de eerste poort. Een logo mag PNG, JPG, GIF, WebP of SVG zijn, tot 3 MB.'));
    const leeg = () => !titel.value.trim() && !url.value.trim() && !logoNieuw && !logoWeg;
    return { weergave, titel, url, leeg,
      meta: () => ({ titel: titel.value, url: url.value.trim(), ...(logoNieuw ? { logo: logoNieuw } : {}), ...(logoWeg ? { logo_weg: true } : {}) }) };
  }
  // ---- de regel bovenaan de app-pagina, zoals in Dock: stip, naam, status, poorten en pictogrammen
  const SVG = (d, vul) => `<svg viewBox="0 0 24 24" width="18" height="18" ${vul ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'}>${d}</svg>`;
  const ICO = {
    herstart: SVG('<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/>'),
    stop: SVG('<rect x="6" y="6" width="12" height="12" rx="2"/>', 1),
    start: SVG('<path d="M8 5v14l11-7z"/>', 1),
    compose: SVG('<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>'),
    info: SVG('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".8" fill="currentColor"/>'),
    logs: SVG('<path d="M4 7h16M4 12h16M4 17h10"/>'),
    terminal: SVG('<path d="M5 8l4 4-4 4"/><path d="M12 17h7"/>'),
  };
  BIC.terminal = ICO.terminal;   // voor het menu bij een container
  const STATUS_TEKST = { actief: 'Draait', deels: 'Deels actief', gestopt: 'Gestopt', bezig: 'Bezig' };
  let rij = null;
  let r_werk = null;
  function actieRij(a0, naarCompose) {
    const stip = el('i', 'ap-stip'); const naam = el('b', 'ar-naam', a0.titel || a0.naam);
    const status = el('span', 'ar-status'); const poorten = el('span', 'ar-poorten klein');
    const ib = (naam, titel, doe) => { const b = el('button', 'ib'); b.type = 'button'; b.title = titel; b.setAttribute('aria-label', titel); b.innerHTML = ICO[naam]; b.addEventListener('click', doe); return b; };
    const herstart = ib('herstart', 'Herstarten', () => actie('herstart'));
    const stopStart = ib('stop', 'Stoppen', () => actie(huidig().status === 'gestopt' ? 'start' : 'stop'));
    const iconen = el('div', 'ar-iconen', herstart, stopStart, ib('compose', 'Compose', naarCompose), ib('info', 'Informatie', () => infoVenster(a0)), ib('logs', 'Logs', () => logsVenster(a0)), ib('terminal', 'Terminal', () => terminalKies(a0)));
    const huidig = () => ((data && data.apps) || []).find((x) => x.naam === a0.naam) || a0;
    async function actie(wat) { try { await stuurApp(wat, { naam: a0.naam }); } catch (e) { melding[a0.naam] = { fout: true, tekst: e.message }; } werk(); }
    function werk() {
      const a = huidig(), b = bezig[a.naam], m = melding[a.naam];
      const st = b ? 'bezig' : a.status;
      stip.className = `ap-stip ${m && !b ? 'gestopt' : st}`;
      naam.textContent = a.titel || a.naam;
      status.textContent = b ? b.regel : m ? m.tekst : (STATUS_TEKST[st] || st);
      status.classList.toggle('waarschuw', !!(m && !b));
      poorten.textContent = a.poorten && a.poorten.length ? a.poorten.slice(0, 3).map((p) => `:${p}`).join(' ') : `${a.containers} ${a.containers === 1 ? 'container' : 'containers'}`;
      const gestopt = st === 'gestopt';
      stopStart.innerHTML = gestopt ? ICO.start : ICO.stop; stopStart.title = gestopt ? 'Starten' : 'Stoppen'; stopStart.setAttribute('aria-label', stopStart.title);
      for (const k of [herstart, stopStart]) k.disabled = !!b;
    }
    werk();
    // tweede regel: update beschikbaar (met knop) en het hokje voor automatisch bijwerken
    const updTekst = el('span', 'ar-updtekst'); const updKnop = knop('Bijwerken', 'knop', () => actie('bijwerken'));
    const auto = el('input'); auto.type = 'checkbox'; auto.name = 'auto';
    auto.addEventListener('change', async () => { try { await stuurApp('auto', { naam: a0.naam, aan: auto.checked }); } catch (e) { melding[a0.naam] = { fout: true, tekst: e.message }; } haalApps(); });
    const autoLabel = el('label', 'vink ar-auto', auto, 'Automatisch bijwerken');
    let det = null, detVoor = null;
    async function laadDetails() {
      const r = await fetch('/api/apps/updates').catch(() => null); const j = r ? await r.json().catch(() => ({})) : {};
      det = ((j.apps || {})[a0.naam] || {}).details || []; werkUpd();
    }
    function werkUpd() {
      const a = huidig(), b = bezig[a.naam];
      updTekst.textContent = a.update ? ('Update beschikbaar' + (det && det.length ? ': ' + det.map((x) => (x.huidig && x.volgend ? `${x.dienst || x.image} ${x.huidig} → ${x.volgend}` : (x.dienst || x.image))).join(', ') : '')) : 'Deze app is actueel';
      updTekst.classList.toggle('ar-upd-ja', !!a.update);
      updKnop.hidden = !a.update; updKnop.disabled = !!b;
      auto.checked = !!a.auto;
      if (a.update && detVoor !== true) { detVoor = true; laadDetails(); } else if (!a.update) detVoor = false;
    }
    // één dunne rij per container: herstarten, stoppen/starten, logs en onder de drie puntjes de terminal
    const rechtenKnop = el('button', 'knop licht', 'Rechten herstellen'); rechtenKnop.type = 'button';
    rechtenKnop.title = 'Zet de eigenaar van de appdata-mappen van deze app weer goed (PUID en PGID)';
    rechtenKnop.addEventListener('click', async () => {
      rechtenKnop.disabled = true;
      try { const j = await stuurApp('rechten', { naam: a0.naam }); melding[a0.naam] = { fout: false, tekst: j && j.aangepast ? `Rechten hersteld (${j.aangepast} items)` : 'De rechten klopten al' }; }
      catch (e) { melding[a0.naam] = { fout: true, tekst: e.message }; }
      rechtenKnop.disabled = false; werk();
    });
    const lijstDiv = el('div', 'ar-conts'); let cs = null, csRij = '';
    async function laadContainers() {
      const r = await fetch(`/api/apps/info?naam=${encodeURIComponent(a0.naam)}`).catch(() => null);
      const j = r ? await r.json().catch(() => ({})) : {};
      if (r && r.ok) { cs = j.containers || []; tekenContainers(); }
    }
    async function actieCont(wat, dienst) {
      try { await stuurApp(wat, { naam: a0.naam, dienst }); } catch (e) { melding[a0.naam] = { fout: true, tekst: e.message }; }
      werk(); setTimeout(laadContainers, 1500);
    }
    function tekenContainers() {
      const b = !!bezig[a0.naam];
      const sleutel = JSON.stringify([cs.map((c) => [c.dienst, c.staat, c.status, c.gezond]), b]);
      if (sleutel === csRij) return;   // niets veranderd: niet opnieuw tekenen
      csRij = sleutel;
      lijstDiv.hidden = cs.length < 2;
      lijstDiv.replaceChildren(...cs.map((c) => {
        const draait = c.staat === 'running';
        const k = (naam, titel, doe) => { const x = ib(naam, titel, doe); x.disabled = b; return x; };
        const meer = el('button', 'ib'); meer.type = 'button'; meer.title = 'Meer'; meer.setAttribute('aria-label', 'Meer'); meer.innerHTML = BIC.meer;
        meer.addEventListener('click', (e) => { e.stopPropagation(); keuzemenu(meer, [['Terminal', 'terminal', () => (draait ? terminalVenster(a0, c.dienst) : (melding[a0.naam] = { fout: true, tekst: `${c.dienst} draait niet` }, rijBij()))]]); });
        return el('div', 'ar-cont-rij', el('i', `ap-stip ${draait ? 'actief' : 'gestopt'}`), el('b', 'ar-cont-naam', c.dienst || c.naam),
          el('span', 'klein ar-cont-status', [c.status || c.staat, c.gezond].filter(Boolean).join(' · ')),
          el('div', 'ar-iconen', k('herstart', 'Herstarten', () => actieCont('herstart', c.dienst)),
            k(draait ? 'stop' : 'start', draait ? 'Stoppen' : 'Starten', () => actieCont(draait ? 'stop' : 'start', c.dienst)),
            ib('logs', 'Logs', () => logsVenster(a0, c.dienst)), meer));
      }));
    }
    const werk0 = werk; r_werk = () => { werk0(); werkUpd(); if (cs) tekenContainers(); };
    laadContainers(); const csTimer = setInterval(() => { if (!r.isConnected) clearInterval(csTimer); else laadContainers(); }, 4000);
    const r = el('div', 'ar-blok', el('div', 'ar-rij', stip, naam, status, poorten, iconen), el('div', 'ar-upd', updTekst, updKnop, rechtenKnop, autoLabel), lijstDiv); r.werk = r_werk; r_werk();
    return r;
  }
  const rijBij = () => { if (rij && rij.werk) rij.werk(); };

  function infoVenster(a) {
    const d = el('dialog', 'breed'); const inh = el('div', 'ar-info', el('p', 'klein', 'Laden…'));
    d.append(el('h2', '', `Informatie: ${a.titel || a.naam}`), inh, el('div', 'knoppen', knop('Sluiten', 'knop licht', () => d.close())));
    document.body.append(d); d.showModal(); d.addEventListener('close', () => d.remove());
    fetch(`/api/apps/info?naam=${encodeURIComponent(a.naam)}`).then((r) => r.json().then((j) => ({ r, j }))).then(({ r, j }) => {
      if (!r.ok) { inh.replaceChildren(el('p', 'fout', j.fout || 'Lezen is niet gelukt')); return; }
      const regel = (k, w) => el('div', 'ar-ir', el('span', 'klein', k), el('span', '', w || '-'));
      inh.replaceChildren(
        ...j.containers.map((c) => el('div', 'ar-cont', el('b', '', c.dienst || c.naam),
          regel('Container', c.naam), regel('Image', c.image), regel('Status', [c.status || c.staat, c.gezond].filter(Boolean).join(' · ')),
          regel('Poorten', c.poorten.join(', ')))),
        ...(j.containers.length ? [] : [el('p', 'klein', 'Er zijn geen containers.')]),
        el('div', 'ar-cont', el('b', '', 'Op de server'), regel('Compose-map', j.map), regel('Appdata', j.data)));
    }).catch(() => inh.replaceChildren(el('p', 'fout', 'Geen verbinding met de server')));
  }

  function logsVenster(a, dienst) {
    const zoek = el('input'); zoek.type = 'search'; zoek.placeholder = 'Zoeken in de logs'; zoek.setAttribute('aria-label', 'Zoeken in de logs');
    const pre = el('pre', 'logboek'); pre.style.minHeight = '40vh';
    const telt = el('span', 'klein'); let pauze = false; let regels = [];
    const pauzeKnop = knop('Pauzeren', 'knop licht', () => { pauze = !pauze; pauzeKnop.textContent = pauze ? 'Doorgaan' : 'Pauzeren'; if (!pauze) laad(); });
    const d = el('dialog', 'breed');
    d.append(el('h2', '', `Logs: ${a.titel || a.naam}${dienst ? ` (${dienst})` : ''}`), el('div', 'cf-nieuw', zoek, pauzeKnop), pre, el('div', 'balkje ruimte', telt, el('div', 'knoppen', knop('Sluiten', 'knop licht', () => d.close()))));
    document.body.append(d); d.showModal();
    function toon() {
      const q = zoek.value.toLowerCase(); const g = q ? regels.filter((x) => x.toLowerCase().includes(q)) : regels;
      const onder = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30;
      pre.textContent = g.length ? g.join('\n') : 'Geen logs.';
      telt.textContent = q ? `${g.length} van ${regels.length} regels` : `${regels.length} regels`;
      if (onder) pre.scrollTop = pre.scrollHeight;
    }
    async function laad() {
      if (pauze || !d.open) return;
      const r = await fetch(`/api/apps/logs?naam=${encodeURIComponent(a.naam)}&tail=500${dienst ? `&dienst=${encodeURIComponent(dienst)}` : ''}`).catch(() => null);
      const j = r ? await r.json().catch(() => ({})) : {};
      if (r && r.ok) { regels = (j.logboek || '').split('\n').filter(Boolean); toon(); } else telt.textContent = j.fout || 'Lezen is niet gelukt';
    }
    zoek.addEventListener('input', toon);
    const timer = setInterval(laad, 2000);
    d.addEventListener('close', () => { clearInterval(timer); d.remove(); });
    laad();
  }

  let xterm = null;
  function laadXterm() {
    if (xterm) return xterm;
    xterm = new Promise((ok, fout) => {
      const css = el('link'); css.rel = 'stylesheet'; css.href = '/xterm.css'; document.head.append(css);
      const js = el('script'); js.src = '/xterm.js'; js.onload = ok; js.onerror = () => { xterm = null; fout(new Error('De terminal kon niet worden geladen')); };
      document.head.append(js);
    });
    return xterm;
  }
  window.laadXterm = laadXterm;
  // Heeft de app meer dan één container, kies er dan eerst een
  async function terminalKies(a) {
    const r = await fetch(`/api/apps/info?naam=${encodeURIComponent(a.naam)}`).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    const lijst = (j.containers || []).filter((c) => c.staat === 'running');
    if (!lijst.length) { melding[a.naam] = { fout: true, tekst: 'Er draait geen container om een terminal in te openen' }; return rijBij(); }
    if (lijst.length === 1) return terminalVenster(a, lijst[0].dienst);
    const d = el('dialog'); d.append(el('h2', '', 'Terminal in welke container?'),
      ...lijst.map((c) => knop(c.dienst || c.naam, 'knop licht ar-keuze', () => { d.close(); terminalVenster(a, c.dienst); })),
      el('div', 'knoppen', knop('Annuleren', 'knop licht', () => d.close())));
    document.body.append(d); d.showModal(); d.addEventListener('close', () => d.remove());
  }
  async function terminalVenster(a, dienst) {
    try { await laadXterm(); } catch (e) { melding[a.naam] = { fout: true, tekst: e.message }; return rijBij(); }
    const vak = el('div', 'termvak'); const staat = el('span', 'klein', 'Verbinden…'); const d = el('dialog', 'breed');
    d.append(el('h2', '', `Terminal: ${a.titel || a.naam}${dienst ? ` (${dienst})` : ''}`), vak, el('div', 'balkje ruimte', staat, el('div', 'knoppen', knop('Sluiten', 'knop licht', () => d.close()))));
    document.body.append(d); d.showModal();
    const t = new XTerm.Terminal({ cursorBlink: true, fontSize: 13, fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace', theme: { background: '#0f1b2e', foreground: '#d6deea' }, scrollback: 5000 });
    const fit = new XTerm.FitAddon(); t.loadAddon(fit); t.open(vak); try { fit.fit(); } catch { /* nog niet zichtbaar */ }
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/apps/terminal?naam=${encodeURIComponent(a.naam)}&dienst=${encodeURIComponent(dienst || '')}&c=${t.cols}&r=${t.rows}`);
    ws.binaryType = 'arraybuffer';
    const stuurWs = (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
    let verbonden = false;
    ws.onopen = () => { verbonden = true; staat.textContent = 'Verbonden'; stuurWs({ t: 'r', c: t.cols, r: t.rows }); t.focus(); };
    ws.onmessage = (m) => t.write(new Uint8Array(m.data));
    ws.onclose = () => { staat.textContent = verbonden ? 'Verbinding verbroken' : 'Kon geen verbinding maken'; };
    t.onData((x) => stuurWs({ t: 'i', d: x }));
    t.onResize(({ cols, rows }) => stuurWs({ t: 'r', c: cols, r: rows }));
    const obs = new ResizeObserver(() => { try { fit.fit(); } catch { /* nog niet zichtbaar */ } }); obs.observe(vak);
    d.addEventListener('close', () => { obs.disconnect(); ws.close(); t.dispose(); d.remove(); });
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
    const wg = weergaveBlok(a, fout);
    const weergave = wg.weergave; const titel = wg.titel;
    composeVenster({ pagina: true, nieuw: false, naam: a.naam, compose: origineel, titel: `${a.titel || a.naam} bewerken`, tekst: 'Opslaan',
      doe: async (naam, compose) => {
        await stuurApp('meta', { naam: a.naam, ...wg.meta() });
        if (compose !== origineel) return stuurApp('wijzig', { naam: a.naam, compose });
      },
      maak: (t, inhoud, actie) => {
        ok.addEventListener('click', async () => {
          ok.disabled = true; fout.textContent = '';
          try { await actie.doe(); naarLijst(); }
          catch (er) { if (!er.stil) fout.textContent = er.message; }
          ok.disabled = false;
        });
        rij = actieRij(a, () => { const v = doos.querySelector('textarea[name=compose]'); if (v) { v.scrollIntoView({ behavior: 'smooth', block: 'center' }); v.focus(); } });
        doos.append(rij, weergave, ...inhoud, fout, el('div', 'knoppen', knop('Annuleren', 'knop licht', naarLijst), ok));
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
    const tegels = [...(ad.apps || []), ...bijna].map((x) => tegel(x));
    return [sch, tegels.length ? el('div', 'ap-raster', ...tegels)
      : el('div', 'kaart', el('div', 'klein', data ? (ad.appdata_ok ? 'Nog geen apps. Kies + Nieuwe app en plak een compose-bestand.' : 'Kies eerst een schijf voor de appdata, daarna kun je apps installeren.') : 'Laden…'))];
  }
  setInterval(() => { if (location.hash === '#apps' && (scherm === 'lijst' || scherm === 'bewerk') && !document.hidden && !document.querySelector('dialog[open]')) haalApps(); }, 4000);

  window.appsPagina = appsPagina;
  // Vanaf de pagina Updates direct naar de pagina van een app
  async function openApp(naam) {
    location.hash = '#apps'; scherm = 'lijst'; formulier = null;
    if (!data || !(data.apps || []).some((x) => x.naam === naam)) await haalApps();
    const a = ((data && data.apps) || []).find((x) => x.naam === naam);
    if (a) bewerk(a);
  }
  // Dashboard: één rij met de drukst gebruikte apps (hoogste processorgebruik, dan geheugen), dezelfde tegels als hier maar zonder potlood.
  // De rij is één blijvend element dat zichzelf bijwerkt, zodat het dashboard niet knippert.
  let dashRij = null, dashKop = null, dashData = null, dashLaden = false;
  async function werkDashRij() {
    if (dashLaden || document.hidden || (location.hash && location.hash !== '#dashboard')) return;
    dashLaden = true;
    try {
      const [a, m] = await Promise.all([fetch('/api/apps').then((r) => (r.ok ? r.json() : null)), fetch('/api/taakbeheer/containers').then((r) => (r.ok ? r.json() : null))]);
      if (a && a.apps) {
        const last = Object.fromEntries(((m && m.apps) || []).map((x) => [x.app, x]));
        const lijst = a.apps.filter((x) => x.draait > 0).map((x) => ({ x, cpu: (last[x.naam] || {}).cpu || 0, mem: (last[x.naam] || {}).mem || 0 }))
          .sort((p, q) => q.cpu - p.cpu || q.mem - p.mem || p.x.naam.localeCompare(q.x.naam)).slice(0, 10).map((r) => r.x);
        dashData = lijst;
        dashRij.replaceChildren(...lijst.map((x) => tegel(x, true)));
        dashKop.hidden = dashRij.hidden = !lijst.length;
      }
    } catch { /* de rij blijft zoals hij was */ }
    dashLaden = false;
  }
  function dashboardRij() {
    if (!dashRij) {
      dashRij = el('div', 'ap-raster dash-apps'); dashKop = el('div', 'dash-appskop', el('b', '', 'Meest gebruikte apps'), el('span', 'klein', 'op processorgebruik'));
      dashKop.hidden = dashRij.hidden = true;
      werkDashRij(); setInterval(werkDashRij, 5000);
      addEventListener('hashchange', werkDashRij);
    }
    return [dashKop, dashRij];
  }
  window.appsAPI = { haalApps, openApp, dashboardRij };
})();
