// Containers: overzicht per app, bediening, logs, terminal, updates en opruimen (verwerkt uit Dock).
// Gebruikt el, knop, veld, vink, venster, metLabel, maat uit app.js en keuzemenu uit bestanden.js.
// Eigen scope; alleen containersPagina en haalContainers zijn van buiten te gebruiken.
(() => {
  let data = null;
  let laden = false;
  let bericht = null;        // laatste fout van een handeling
  const wacht = new Set();   // containers waarmee een handeling bezig is (stoppen kan even duren)
  const werk = {};           // app -> { regel } zolang een update of terugzetten loopt

  async function haalContainers() {
    const [r] = await Promise.all([fetch('/api/containers'), window.appsAPI.haalApps()]);
    if (r.status === 401) return location.replace('/login');
    const d = await r.json().catch(() => ({}));
    data = r.ok ? d : { fout: d.fout || 'De containers konden niet worden gelezen' };
    if (location.hash === '#containers') teken();
  }
  const teken = () => window.teken();

  async function stuur(actie, gegevens) {
    const r = await fetch(`/api/containers/${actie}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(gegevens) });
    if (r.status === 401) return location.replace('/login');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.fout || 'Dat is niet gelukt');
    return d;
  }
  const probeer = (belofte, id) => {
    if (id) { wacht.add(id); teken(); }
    return belofte.then(() => { bericht = null; }).catch((e) => { bericht = e.message; })
      .then(() => { wacht.delete(id); return haalContainers(); });
  };

  async function volg(app, tid) {
    werk[app] = { regel: 'Bezig…' }; teken();
    for (;;) {
      await new Promise((ok) => setTimeout(ok, 1200));
      const r = await fetch(`/api/taak?id=${tid}`).catch(() => null);
      if (!r || !r.ok) break;
      const t = await r.json();
      werk[app].regel = (t.log && t.log.length ? t.log[t.log.length - 1] : t.huidig) || 'Bezig…';
      if (t.klaar) { bericht = t.fout ? `${app}: ${t.fout}` : null; break; }
      teken();
    }
    delete werk[app];
    await haalContainers();
  }
  const taak = (actie, app) => stuur(actie, { app }).then((d) => { bericht = null; volg(app, d.taak); }).catch((e) => { bericht = e.message; teken(); });

  // ---------- hulpjes ----------
  const duur = (iso) => {
    const s = Math.max(0, (Date.now() - new Date(iso.replace(/(\.\d{3})\d+/, '$1'))) / 1000);
    if (!isFinite(s)) return '';
    if (s >= 86400) return `${Math.floor(s / 86400)} d`;
    if (s >= 3600) return `${Math.floor(s / 3600)} uur`;
    return `${Math.max(1, Math.floor(s / 60))} min`;
  };
  const tijd = (t) => new Date(t * 1000).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const kortImage = (i) => i.replace(/^(docker\.io\/|ghcr\.io\/)/, '').replace(/^library\//, '');
  const STIP = { running: 'ok', paused: 'warn', restarting: 'warn', exited: '', created: '', dead: 'bad' };
  function stip(c) {
    const k = c.status === 'running' && c.gezond === 'unhealthy' ? 'bad' : c.status === 'running' && c.gezond === 'starting' ? 'warn' : STIP[c.status] || '';
    const s = el('span', `stip ${k}`); s.setAttribute('aria-hidden', 'true'); return s;
  }
  const NL = { running: 'Draait', exited: 'Gestopt', paused: 'Gepauzeerd', restarting: 'Herstart', created: 'Aangemaakt', dead: 'Defect' };
  const GEZOND = { healthy: 'gezond', unhealthy: 'ongezond', starting: 'controle' };
  function statusTekst(c) {
    const delen = [NL[c.status] || c.status];
    if (c.status === 'running' && c.sinds) delen.push(duur(c.sinds));
    if (c.gezond && c.status === 'running') delen.push(GEZOND[c.gezond] || c.gezond);
    return delen.join(' · ');
  }
  function versieTekst(c) {
    const u = c.update || {};
    if (u.status === 'update') return [u.huidig, u.volgend].every(Boolean) ? `${u.huidig} → ${u.volgend}` : 'Update beschikbaar';
    return u.huidig || '';
  }

  // ---------- logs ----------
  function logs(c) {
    const zoek = el('input'); zoek.type = 'search'; zoek.placeholder = 'Zoeken in de logs'; zoek.setAttribute('aria-label', 'Zoeken in de logs');
    const pre = el('pre', 'logboek'); pre.style.minHeight = '40vh';
    const telt = el('span', 'klein');
    let pauze = false; let regels = [];
    const pauzeKnop = knop('Pauzeren', 'knop licht', () => { pauze = !pauze; pauzeKnop.textContent = pauze ? 'Doorgaan' : 'Pauzeren'; if (!pauze) laad(); });
    const d = el('dialog', 'breed');
    const sluit = knop('Sluiten', 'knop licht', () => d.close());
    d.append(el('h2', '', `Logs: ${c.naam}`), el('div', 'cf-nieuw', zoek, pauzeKnop), pre, el('div', 'balkje ruimte', telt, el('div', 'knoppen', sluit)));
    document.body.append(d); d.showModal();
    const lokaal = (s) => {
      const i = s.indexOf(' ');
      if (i < 20) return s;
      const t = new Date(s.slice(0, i).replace(/(\.\d{3})\d+/, '$1'));
      if (isNaN(t)) return s;
      return `${t.toLocaleTimeString('nl-NL')} ${s.slice(i + 1)}`;
    };
    function toon() {
      const q = zoek.value.toLowerCase();
      const g = q ? regels.filter((r) => r.toLowerCase().includes(q)) : regels;
      const onder = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30;
      pre.textContent = g.length ? g.join('\n') : 'Geen logs.';
      telt.textContent = q ? `${g.length} van ${regels.length} regels` : `${regels.length} regels`;
      if (onder) pre.scrollTop = pre.scrollHeight;
    }
    async function laad() {
      if (pauze || !d.open) return;
      const r = await fetch(`/api/containers/logs?id=${c.id}&tail=500`).catch(() => null);
      const j = r ? await r.json().catch(() => ({})) : {};
      if (r && r.ok) { regels = (j.logboek || '').split('\n').filter(Boolean).map(lokaal); toon(); } else { telt.textContent = j.fout || 'Lezen is niet gelukt'; }
    }
    zoek.addEventListener('input', toon);
    const timer = setInterval(laad, 2000);
    d.addEventListener('close', () => { clearInterval(timer); d.remove(); });
    laad();
  }

  // ---------- terminal ----------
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
  async function terminal(c) {
    try { await laadXterm(); } catch (e) { bericht = e.message; return teken(); }
    const vak = el('div', 'termvak'); const staat = el('span', 'klein', 'Verbinden…');
    const d = el('dialog', 'breed');
    d.append(el('h2', '', `Terminal: ${c.naam}`), vak, el('div', 'balkje ruimte', staat, el('div', 'knoppen', knop('Sluiten', 'knop licht', () => d.close()))));
    document.body.append(d); d.showModal();
    const t = new XTerm.Terminal({ cursorBlink: true, fontSize: 13, fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace', theme: { background: '#0f1b2e', foreground: '#d6deea' }, scrollback: 5000 });
    const fit = new XTerm.FitAddon(); t.loadAddon(fit); t.open(vak); try { fit.fit(); } catch { /* nog niet zichtbaar */ }
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/containers/terminal?id=${c.id}&c=${t.cols}&r=${t.rows}`);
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

  // ---------- opruimen ----------
  async function opruimen() {
    const r = await fetch('/api/containers/opruimen'); const j = await r.json().catch(() => ({}));
    if (!r.ok) { bericht = j.fout || 'Lezen is niet gelukt'; return teken(); }
    const g = j.gebruik || {};
    const regel = (naam, sleutel) => g[sleutel] ? `${naam}: ${g[sleutel].grootte}, waarvan ${g[sleutel].terug} op te ruimen` : '';
    const fout = el('p', 'fout'); const d = el('dialog', 'breed');
    const doe = async (b, actie, extra, tekst) => {
      b.disabled = true; fout.textContent = '';
      try { await stuur(actie, extra || {}); d.close(); bericht = null; await haalContainers(); } catch (e) { fout.textContent = e.message; }
      b.disabled = false;
    };
    const imgKnop = knop('Images opruimen', 'knop licht', () => doe(imgKnop, 'images'));
    const cacheKnop = knop('Build-cache opruimen', 'knop licht', () => doe(cacheKnop, 'cache'));
    const vinkjes = j.volumes.map((n) => { const i = el('input'); i.type = 'checkbox'; i.value = n; return [i, el('label', 'vink', i, n)]; });
    const ww = veld('wachtwoord', 'password', 'Je wachtwoord'); ww.autocomplete = 'current-password';
    const volKnop = knop('Gekozen volumes wissen', 'knop gevaar', () => {
      const namen = vinkjes.filter(([i]) => i.checked).map(([i]) => i.value);
      if (!namen.length) { fout.textContent = 'Kies eerst een volume'; return; }
      if (!ww.value) { fout.textContent = 'Vul je wachtwoord in'; return; }
      doe(volKnop, 'volumes', { namen, wachtwoord: ww.value });
    });
    d.append(el('h2', '', 'Opruimen'),
      el('p', 'klein', [regel('Images', 'Images'), regel('Containers', 'Containers'), regel('Volumes', 'Local Volumes'), regel('Build-cache', 'Build Cache')].filter(Boolean).join(' · ') || 'Geen gegevens'),
      el('div', 'cf-sectie', el('b', '', 'Images'), el('p', 'klein', 'Wist alle images die geen container gebruikt. Daarna is terugzetten naar een vorige versie van een app niet meer mogelijk.'), el('div', 'knoppen cf-links', imgKnop)),
      el('div', 'cf-sectie', el('b', '', 'Build-cache'), el('p', 'klein', 'Wist tussenresultaten van het bouwen van images.'), el('div', 'knoppen cf-links', cacheKnop)),
      el('div', 'cf-sectie', el('b', '', 'Ongebruikte volumes'),
        el('p', 'klein waarschuw', 'Let op: in een volume van een gestopte of verwijderde app kunnen gegevens staan. Gewiste gegevens komen niet terug.'),
        ...(vinkjes.length ? [...vinkjes.map((x) => x[1]), metLabel('Je eigen wachtwoord', ww), el('div', 'knoppen cf-links', volKnop)] : [el('p', 'klein', 'Er zijn geen ongebruikte volumes.')])),
      fout, el('div', 'knoppen', knop('Sluiten', 'knop licht', () => d.close())));
    document.body.append(d); d.showModal(); d.addEventListener('close', () => d.remove());
  }

  // ---------- instellingen ----------
  function instellingen() {
    const s = data.instelling;
    const interval = el('select'); interval.name = 'interval';
    for (const [m, t] of [[15, 'Elk kwartier'], [60, 'Elk uur'], [360, 'Elke 6 uur'], [1440, 'Elke dag']]) { const o = el('option', '', t); o.value = m; o.selected = s.interval === m; interval.append(o); }
    if (![15, 60, 360, 1440].includes(s.interval)) { const o = el('option', '', `Elke ${s.interval} minuten`); o.value = s.interval; o.selected = true; interval.append(o); }
    const aan = vink('aan', 'Automatisch bijwerken alleen in een tijdvenster'); aan.querySelector('input').checked = s.venster.aan;
    const van = el('input'); van.type = 'time'; van.name = 'van'; van.value = s.venster.van;
    const tot = el('input'); tot.type = 'time'; tot.name = 'tot'; tot.value = s.venster.tot;
    venster('Instellingen voor updates', [metLabel('Controleren op nieuwe versies', interval), aan, el('div', 'cf-nieuw', metLabel('Van', van), metLabel('Tot', tot)),
      el('p', 'klein', 'Welke apps automatisch worden bijgewerkt, kies je per app onder Meer. Zonder tijdvenster gebeurt dat direct na de controle.')],
    { tekst: 'Opslaan', doe: (v) => stuur('instelling', { interval: Number(v.interval), venster: { aan: v.aan, van: v.van, tot: v.tot } }) });
  }

  // ---------- rijen: één dunne regel per container, met pictogrammen (zoals Dock) ----------
  const SV = (d, extra = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"') => `<svg viewBox="0 0 24 24" width="16" height="16" ${extra}>${d}</svg>`;
  const ICO = {   // vaste SVG's, nooit tekst van buiten
    start: SV('<path d="M8 5v14l11-7z" fill="currentColor"/>', ''),
    stop: SV('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>', ''),
    herstart: SV('<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/>'),
    logs: SV('<path d="M5 6h14M5 12h14M5 18h9"/>'),
    terminal: SV('<path d="M5 8l4 4-4 4"/><path d="M12 17h7"/>'),
    update: SV('<circle cx="12" cy="12" r="9.5"/><path d="M12 17V8"/><path d="M8 12l4-4 4 4"/>'),
    bewerk: SV('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    terug: SV('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
    meer: SV('<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>', ''),
    bak: SV('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3"/>', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'),
    code: SV('<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>'),
    plus: SV('<path d="M12 5v14M5 12h14"/>'),
    open: SV('<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
    schijf: SV('<rect x="3" y="6" width="18" height="12" rx="3"/><path d="M7 14h.01M11 14h.01"/>'),
    tandwiel: SV('<path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4"/>'),
  };
  const ib = (naam, titel, klik, klasse = '') => {
    const b = el('button', `ib ${klasse}`); b.type = 'button'; b.title = titel; b.setAttribute('aria-label', titel); b.innerHTML = ICO[naam];
    if (klik) b.addEventListener('click', klik);
    return b;
  };
  const leeg = () => { const s = el('span', 'ib leeg'); s.setAttribute('aria-hidden', 'true'); return s; };   // houdt de pictogrammen onder elkaar

  const lopend = (c) => c.status === 'running';

  // Bediening van een hele app: openen, starten of stoppen, plus de regels voor het menu
  function appBesturing(naam, app, lijst) {
    const api = window.appsAPI;
    const meta = (api.data() || { apps: [] }).apps.find((x) => x.naam === naam) || {};
    const fx = (belofte) => belofte.catch((e) => { api.melding[naam] = { fout: true, tekst: e.message }; teken(); });
    const aan = lijst.some(lopend);
    const poort = (meta.poorten || [])[0];
    let open = null;
    if (poort && aan) { open = el('a', 'ib'); open.href = `${location.protocol}//${location.hostname}:${poort}/`; open.target = '_blank'; open.rel = 'noopener'; open.title = 'Openen'; open.setAttribute('aria-label', 'Openen'); open.innerHTML = ICO.open; }
    const startStop = aan ? ib('stop', 'App stoppen', () => fx(api.stuurApp('stop', { naam }))) : ib('start', 'App starten', () => fx(api.stuurApp('start', { naam })), 'groen');
    const regels = [
      ['App herstarten', 'vernieuw', () => fx(api.stuurApp('herstart', { naam }))],
      ['Bijwerken', 'omhoog', () => taak('bijwerk', naam)],
      ['Compose bewerken', 'potlood', () => window.bewerkApp(naam)],
      ...(app.terug ? [['Vorige versie terugzetten', 'terug', () => terugzetten(naam)]] : []),
      [app.auto ? 'Niet meer automatisch bijwerken' : 'Automatisch bijwerken', 'download', () => probeer(stuur('auto', { app: naam, aan: !app.auto }))]];
    const verwijder = ['App verwijderen', 'bak', () => api.verwijder({ naam, data: meta.data || '' }), true];
    const klus = werk[naam] || api.bezig[naam];
    if (klus) startStop.disabled = true;
    return { open, startStop, regels, verwijder, klus, fout: api.melding[naam] };
  }
  const updatePil = (naam) => { const p = el('button', 'pil', 'Update'); p.type = 'button'; p.title = 'Nu bijwerken'; p.addEventListener('click', () => taak('bijwerk', naam)); return p; };

  // Eén regel per container. Bij een app met één container is die regel ook de regel van de app.
  function containerRij(c, app) {
    const draait = lopend(c);
    const bezig = wacht.has(c.id);
    const u = c.update || {};
    const metUpdate = u.status === 'update';
    const bes = app ? appBesturing(app.naam, app, [c]) : null;
    const klus = bes && bes.klus;
    const naam = el('div', 'ct-naam', app ? app.naam : c.dienst && c.app ? c.dienst : c.naam); naam.title = c.naam;
    const ver = versieTekst(c);
    const st = klus ? klus.regel : bes && bes.fout ? bes.fout.tekst : bezig ? 'Bezig…' : statusTekst(c);
    const meet = draait && c.cpu !== null && c.cpu !== undefined ? ` · ${c.cpu.toLocaleString('nl-NL', { maximumFractionDigits: 1 })}% · ${c.mem ? maat(c.mem) : '–'}` : '';
    const img = el('span', '', kortImage(c.image));
    const melding = klus ? klus.regel : bes && bes.fout ? bes.fout.tekst : bezig ? 'Bezig…' : '';
    const info = el('div', 'ct-info', ...(melding ? [el('span', 'slecht', melding)] : [img]));
    // smalle schermen: alles in één tekst; brede schermen: kolommen op vaste plekken zoals in Dock
    const kort = el('div', 'ct-kort', el('span', c.gezond === 'unhealthy' ? 'slecht' : '', `${st}${meet}`));
    const op = el('div', 'ct-kol ct-op', draait && c.sinds ? duur(c.sinds) : (NL[c.status] || c.status));
    const gz = el('div', 'ct-kol ct-gz', ...(draait && c.gezond ? [el('span', `ct-hl ${c.gezond === 'healthy' ? 'ok' : c.gezond === 'unhealthy' ? 'bad' : 'warn'}`, GEZOND[c.gezond] || c.gezond)] : []));
    const nm = el('div', 'ct-kol ct-nm', draait && c.cpu !== null && c.cpu !== undefined ? `${c.cpu.toLocaleString('nl-NL', { maximumFractionDigits: 1 })}% · ${c.mem ? maat(c.mem) : '–'}` : '');
    info.title = [c.image, ver && metUpdate ? `update ${ver}` : '', c.poorten.length ? `poort ${c.poorten.join(', ')}` : ''].filter(Boolean).join(' · ');
    const logKnop = ib('logs', 'Logs', () => logs(c));
    const term = ib('terminal', 'Terminal', () => terminal(c));
    const startStop = bes ? bes.startStop : draait ? ib('stop', 'Stoppen', () => probeer(stuur('stop', { id: c.id }), c.id)) : ib('start', 'Starten', () => probeer(stuur('start', { id: c.id }), c.id), 'groen');
    if (bezig) startStop.disabled = true;
    // vijf vaste plekken: herstarten, start/stop, logs, terminal, meer; een lege plek houdt alles onder elkaar
    const herstart = ib('herstart', 'Herstarten', () => probeer(stuur('restart', { id: c.id }), c.id));
    if (bezig || klus || !draait) herstart.disabled = true;
    const menuRegels = [
      ...(bes ? bes.regels : []),
      ...(metUpdate ? [['Deze update overslaan', 'vooruit', () => probeer(stuur('overslaan', { naam: c.naam, aan: true }))]] : []),
      ...(u.status === 'overgeslagen' ? [['Update niet meer overslaan', 'terug', () => probeer(stuur('overslaan', { naam: c.naam, aan: false }))]] : []),
      [c.heal ? 'Niet meer herstarten bij ongezond' : 'Herstarten als ongezond', 'vernieuw', () => probeer(stuur('heal', { naam: c.naam, aan: !c.heal }))],
      bes ? bes.verwijder : ['Verwijderen', 'bak', () => verwijderContainer(c), true]];
    const meer = ib('meer', 'Meer', () => keuzemenu(meer, menuRegels));
    if (bezig || klus) meer.disabled = true;
    const rij = el('div', `ct${metUpdate || (app && app.update) ? ' upd' : ''}`, stip(c), el('div', 'ct-wie', naam, info), kort, op, gz, nm, el('div', 'ct-acties', herstart, startStop, logKnop, draait ? term : leeg(), meer));
    return rij;
  }
  function verwijderContainer(c) {
    venster(`${c.naam} verwijderen`, [el('p', 'klein', c.status === 'running' ? 'Stop de container eerst.' : 'De container wordt verwijderd. Gegevens in mappen en volumes blijven staan.')],
      { tekst: 'Verwijderen', doe: () => stuur('remove', { id: c.id }) }, true);
  }

  function groep(naam, lijst, app) {
    const draait = lijst.filter(lopend).length;
    const bes = appBesturing(naam, app, lijst);
    const acties = el('div', 'ct-acties');
    const info = bes.klus ? bes.klus.regel : bes.fout ? bes.fout.tekst : `${lijst.length} containers${draait < lijst.length ? `, ${draait} actief` : ''}${app.auto ? ' · automatisch bijwerken' : ''}`;
    const links = el('div', 'ct-kopnaam', el('span', 'ct-stacklabel', 'Stack'), el('span', `ct-stacknaam${bes.fout && !bes.klus ? ' waarschuw' : ''}`, bes.klus ? bes.klus.regel : bes.fout ? bes.fout.tekst : naam), ...(app.update && !bes.klus ? [updatePil(naam)] : []));
    const meer = ib('meer', 'Meer', () => keuzemenu(meer, [...bes.regels, ['Logboek van de app', 'doc', () => logs({ id: lijst[0] && lijst[0].id, naam })], bes.verwijder]));
    if (bes.klus) meer.disabled = true;
    acties.append(meer);
    return el('div', 'ctk stack', el('div', 'ct-kop', links, acties), ...[...lijst].sort((x, y) => x.naam.localeCompare(y.naam, 'nl')).map((c) => containerRij(c)));
  }
  function terugzetten(naam) {
    venster(`${naam}: vorige versie terugzetten`, [el('p', 'klein', 'De app gaat terug naar de images van vóór de laatste update. Gegevens in de appdata blijven zoals ze zijn.')],
      { tekst: 'Terugzetten', doe: () => stuur('terugzet', { app: naam }).then((d) => { volg(naam, d.taak); }) });
  }

  function geschiedenis() {
    const lijst = data.geschiedenis || [];
    if (!lijst.length) return '';
    const rij = (e) => {
      const wijz = e.van && e.naar ? Object.keys(e.naar).filter((n) => e.van[n] || e.naar[n]).map((n) => `${e.van[n] || '?'} → ${e.naar[n] || '?'}`).join(', ') : '';
      const woord = e.resultaat === 'bijgewerkt' ? 'bijgewerkt' : e.resultaat === 'teruggezet' ? 'teruggezet' : 'mislukt';
      return el('div', 'regel', el('span', '', `${tijd(e.om)} · ${e.app} ${woord}${wijz ? ` (${wijz})` : ''}`), el('span', e.resultaat === 'mislukt' ? 'waarschuw klein' : 'klein', e.resultaat === 'mislukt' ? (e.melding || 'mislukt') : e.door));
    };
    return el('div', 'kaart', el('h2', '', 'Recent bijgewerkt'), ...lijst.map(rij));
  }

  function containersPagina() {
    if (!data) { if (!laden) { laden = true; haalContainers().finally(() => { laden = false; }); } return [el('div', 'kaart', el('div', 'klein', 'Laden…'))]; }
    if (data.fout) return [el('div', 'kaart', el('div', 'klein', data.fout))];
    const api = window.appsAPI; const ad = api.data() || {};
    if (ad.docker === false) return [el('div', 'kaart', el('div', 'klein', 'Docker is niet geïnstalleerd op deze server.'))];
    const alle = data.containers;
    const metUpdate = data.apps.filter((a) => a.update && !werk[a.naam]);
    const aantalUpdate = alle.filter((c) => c.update && c.update.status === 'update').length;
    const fouten = alle.filter((c) => c.update && c.update.status === 'fout');
    const status = data.controle.bezig ? 'bezig met controleren…' : !data.controle.laatste ? 'nog niet gecontroleerd'
      : `gecontroleerd ${tijd(data.controle.laatste)} · ${aantalUpdate ? `${aantalUpdate} ${aantalUpdate === 1 ? 'update' : 'updates'}` : 'alles actueel'}`;
    const buiten = alle.filter((c) => c.update && c.update.status === 'update' && !c.app).length;
    const alles = ib('update', `Alles bijwerken (${metUpdate.length})`, () => metUpdate.forEach((a) => taak('bijwerk', a.naam)), 'waarsch');
    alles.append(el('span', 'ib-n', String(metUpdate.length))); alles.hidden = !metUpdate.length;
    const barMeer = ib('meer', 'Meer', () => keuzemenu(barMeer, [
      ['Nu controleren op updates', 'vernieuw', () => { if (!data.controle.bezig) probeer(stuur('controleer', {})).then(() => setTimeout(haalContainers, 2500)); }],
      ['Opruimen', 'bak', opruimen],
      ['Instellingen voor updates', 'potlood', instellingen],
      ['Schijf voor de appdata kiezen', 'schijf', api.kiesAppdata]]));
    const nieuw = knop('+ App installeren', 'knop ct-nieuw', api.installeer);
    nieuw.title = 'App installeren';
    nieuw.disabled = !ad.appdata_ok;
    const vol = ad.appdata_ok && ad.totaal && (ad.vrij < ad.totaal * 0.1 || ad.vrij < 5e9);
    const appdata = el('span', `klein${ad.appdata_ok && !vol ? '' : ' waarschuw'}`, !ad.appdata ? 'Kies eerst een schijf voor de appdata'
      : !ad.appdata_ok ? `De schijf van ${ad.appdata} is niet aangekoppeld`
        : `Appdata: ${ad.appdata}${ad.appdata === ad.systeem ? ' (systeemschijf)' : ''} · ${maat(ad.vrij)} vrij${vol ? ' (bijna vol)' : ''}`);
    const bar = el('div', 'ct-bar',
      el('div', 'ct-barinfo', el('b', '', `${alle.length} ${alle.length === 1 ? 'container' : 'containers'}`),
        el('div', 'ct-barregel', el('span', 'klein', status.charAt(0).toUpperCase() + status.slice(1)), appdata,
          ...(fouten.length && !data.controle.bezig ? [el('span', 'klein waarschuw', `${fouten.length} niet gecontroleerd: ${fouten[0].update.notitie}`)] : []),
          ...(bericht ? [el('span', 'klein waarschuw', bericht)] : []),
          ...(buiten ? [el('span', 'klein', `${buiten} niet in SetOS gemaakt (niet bij te werken)`)] : []))),
      el('div', 'ct-acties', alles, nieuw, barMeer));
    // Alles op naam gesorteerd in één lijst, zoals in Dock: een stack (meerdere containers) staat op zijn plek tussen de losse containers.
    const eenheden = [];
    for (const a of data.apps) {
      const lijst = alle.filter((c) => c.app === a.naam);
      if (lijst.length > 1) eenheden.push([a.naam, groep(a.naam, lijst, a)]);
      else lijst.forEach((c) => eenheden.push([a.naam, el('div', 'ctk', containerRij(c, a))]));
    }
    alle.filter((c) => !c.app).forEach((c) => eenheden.push([c.naam, el('div', 'ctk', containerRij(c, null))]));
    eenheden.sort((x, y) => x[0].localeCompare(y[0], 'nl'));
    const groepen = eenheden.map((e) => e[1]);
    return [bar, el('div', 'kaart ctlijst', ...(groepen.length ? groepen : [el('div', 'klein ctleeg', ad.appdata_ok ? 'Nog geen apps of containers. Kies + en plak een compose-bestand.' : 'Kies eerst een schijf voor de appdata, daarna kun je apps installeren.')])), geschiedenis()].filter(Boolean);
  }

  setInterval(() => { if (location.hash === '#containers' && !document.hidden && !document.querySelector('dialog[open]')) haalContainers(); }, 4000);
  window.containersPagina = containersPagina;
  window.haalContainers = haalContainers;
})();
