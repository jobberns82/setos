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
    const r = await fetch('/api/containers');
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

  // ---------- rijen ----------
  function containerRij(c) {
    const draait = c.status === 'running';
    const wie = el('div', 'wie', el('b', '', c.dienst && c.app ? c.dienst : c.naam), el('span', 'klein', [kortImage(c.image), versieTekst(c)].filter(Boolean).join(' · ')));
    const meetTekst = draait && c.cpu !== null && c.cpu !== undefined ? `${c.cpu.toLocaleString('nl-NL', { maximumFractionDigits: 1 })}% · ${c.mem ? maat(c.mem) : '–'}` : '';
    const poorten = c.poorten.length ? `poort ${c.poorten.join(', ')}` : '';
    const mid = el('div', 'wie', el('span', c.gezond === 'unhealthy' ? 'waarschuw' : '', statusTekst(c)), el('span', 'klein', [meetTekst, poorten].filter(Boolean).join(' · ')));
    const startStop = knop(draait ? 'Stoppen' : 'Starten', 'knop licht', () => probeer(stuur(draait ? 'stop' : 'start', { id: c.id }), c.id));
    const herstart = knop('Herstarten', 'knop licht', () => probeer(stuur('restart', { id: c.id }), c.id));
    const logKnop = knop('Logs', 'knop licht', () => logs(c));
    const term = knop('Terminal', 'knop licht', () => terminal(c)); term.disabled = !draait;
    const u = c.update || {};
    const meer = knop('⋯', 'knop licht', () => keuzemenu(meer, [
      ...(u.status === 'update' ? [['Deze update overslaan', 'vooruit', () => probeer(stuur('overslaan', { naam: c.naam, aan: true }))]] : []),
      ...(u.status === 'overgeslagen' ? [['Update niet meer overslaan', 'terug', () => probeer(stuur('overslaan', { naam: c.naam, aan: false }))]] : []),
      [c.heal ? 'Niet meer herstarten bij ongezond' : 'Herstarten als ongezond', 'vernieuw', () => probeer(stuur('heal', { naam: c.naam, aan: !c.heal }))],
      ['Verwijderen', 'bak', () => verwijderContainer(c), true]]));
    meer.setAttribute('aria-label', 'Meer');
    const bezig = wacht.has(c.id);
    if (bezig) { startStop.disabled = herstart.disabled = term.disabled = meer.disabled = true; mid.firstChild.textContent = 'Bezig…'; }
    const acties = el('div', 'ct-acties', startStop, herstart, logKnop, term, meer);
    const rij = el('div', 'ct', stip(c), wie, mid, acties);
    return rij;
  }
  function verwijderContainer(c) {
    venster(`${c.naam} verwijderen`, [el('p', 'klein', c.status === 'running' ? 'Stop de container eerst.' : 'De container wordt verwijderd. Gegevens in mappen en volumes blijven staan.')],
      { tekst: 'Verwijderen', doe: () => stuur('remove', { id: c.id }) }, true);
  }

  function groep(naam, lijst, app) {
    const draait = lijst.filter((c) => c.status === 'running').length;
    const w = app && werk[naam];
    const heeftUpdate = app && app.update;
    const info = w ? w.regel : [`${lijst.length} ${lijst.length === 1 ? 'container' : 'containers'}`, `${draait} actief`].join(' · ');
    const kop = el('div', 'persoon kop ct-kop', el('div', 'avatar', naam[0].toUpperCase()), el('div', 'wie', el('b', '', app ? naam : 'Overige containers'), el('span', 'klein', app ? info : `${info} · niet gemaakt in SetOS`)),
      el('span', heeftUpdate ? 'rol beheerder' : 'rol', heeftUpdate ? 'Update beschikbaar' : draait ? 'Actief' : 'Gestopt'));
    const acties = el('div', 'acties ct-groepacties');
    if (app) {
      const bijw = knop('Bijwerken', heeftUpdate ? 'knop' : 'knop licht', () => taak('bijwerk', naam));
      const bew = knop('Bewerken', 'knop licht', () => window.bewerkApp(naam));
      const meer = knop('Meer', 'knop licht', () => keuzemenu(meer, [
        ...(app.terug ? [['Vorige versie terugzetten', 'herstel', () => terugzetten(naam)]] : []),
        [app.auto ? 'Niet meer automatisch bijwerken' : 'Automatisch bijwerken', 'download', () => probeer(stuur('auto', { app: naam, aan: !app.auto }))],
        ['Logboek van de app', 'doc', () => logs({ id: lijst[0] && lijst[0].id, naam })]]));
      if (w) { bijw.disabled = true; bew.disabled = true; meer.disabled = true; }
      if (!lijst.length) meer.disabled = true;
      acties.append(bijw, bew, meer);
    }
    kop.append(acties);
    const rijen = lijst.map(containerRij);
    const notities = lijst.map((c) => c.update).filter((u) => u && u.status === 'update' && u.bron).slice(0, 1).map((u) => {
      const a = el('a', 'klein', 'Wat is er nieuw?'); a.href = u.bron; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
    });
    return el('div', 'kaart schijf', kop, ...rijen, ...(notities.length ? [el('div', 'ct-noot', ...notities)] : []));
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
    const alle = data.containers;
    const metUpdate = data.apps.filter((a) => a.update && !werk[a.naam]);
    const aantalUpdate = alle.filter((c) => c.update && c.update.status === 'update').length;
    const fouten = alle.filter((c) => c.update && c.update.status === 'fout');
    const status = data.controle.bezig ? 'Bezig met controleren…' : !data.controle.laatste ? 'Nog niet gecontroleerd. Dat gebeurt vanzelf, of kies Controleren.'
      : `Laatste controle: ${tijd(data.controle.laatste)} · ${aantalUpdate ? `${aantalUpdate} ${aantalUpdate === 1 ? 'update' : 'updates'} beschikbaar` : 'alles is actueel'}`;
    const buiten = alle.filter((c) => c.update && c.update.status === 'update' && !c.app).length;
    const controle = knop('Controleren', 'knop licht', () => probeer(stuur('controleer', {})).then(() => setTimeout(haalContainers, 2500)));
    controle.disabled = data.controle.bezig;
    const alles = knop('Alles bijwerken', 'knop', () => metUpdate.forEach((a) => taak('bijwerk', a.naam)));
    alles.disabled = !metUpdate.length;
    const bar = el('div', 'kaart los ct-bar',
      el('div', 'wie', el('b', '', 'Container-updates'), el('span', 'klein', status),
        ...(fouten.length && !data.controle.bezig ? [el('span', 'klein waarschuw', `${fouten.length} ${fouten.length === 1 ? 'container kon' : 'containers konden'} niet worden gecontroleerd: ${fouten[0].update.notitie}`)] : []),
        ...(bericht ? [el('span', 'klein waarschuw', bericht)] : []),
        ...(buiten ? [el('span', 'klein', `${buiten} ${buiten === 1 ? 'container is' : 'containers zijn'} niet in SetOS gemaakt en kan${buiten === 1 ? '' : 'nen'} hier niet worden bijgewerkt.`)] : [])),
      el('div', 'knoppen', controle, alles, knop('Opruimen', 'knop licht', opruimen), knop('Instellingen', 'knop licht', instellingen)));
    const groepen = data.apps.map((a) => groep(a.naam, alle.filter((c) => c.app === a.naam), a));
    const overig = alle.filter((c) => !c.app);
    if (overig.length) groepen.push(groep('overig', overig, null));
    return [bar, ...(groepen.length ? groepen : [el('div', 'kaart', el('div', 'klein', 'Nog geen containers. Maak een app bij Apps.'))]), geschiedenis()].filter(Boolean);
  }

  setInterval(() => { if (location.hash === '#containers' && !document.hidden && !document.querySelector('dialog[open]')) haalContainers(); }, 4000);
  window.containersPagina = containersPagina;
  window.haalContainers = haalContainers;
})();
