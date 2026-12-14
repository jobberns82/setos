// Compose-bouwer: een formulier voor een app (image, poorten, mappen, variabelen) naast de gewone Compose-weergave.
// Gebruikt el, knop, veld uit app.js en BIC uit bestanden.js. Eigen scope; alleen composeVenster is van buiten te gebruiken.
// Het formulier maakt gewoon een compose-bestand. Wat het formulier niet kent (healthcheck, privileged, enzovoort)
// blijft bij het openen van een bestaand bestand onaangeroerd bewaard.
(() => {
  const APP_NAAM = /^[a-z0-9][a-z0-9_-]{0,30}$/;
  const ENV_NAAM = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
  const RESTART = [['unless-stopped', 'Altijd, behalve na handmatig stoppen'], ['always', 'Altijd'], ['on-failure', 'Alleen na een fout'], ['no', 'Nooit']];

  async function post(actie, gegevens) {
    const r = await fetch(`/api/apps/${actie}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(gegevens) });
    if (r.status === 401) { location.replace('/login'); return new Promise(() => {}); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.fout || 'Dat is niet gelukt');
    return d;
  }

  // Verkenner om een map te kiezen: dezelfde schijven en mappen als in Bestanden
  function kiesMap(klaar) {
    let rel = '';
    let huidig = null;
    const d = el('dialog', 'breed');
    const pad = el('div', 'klein cf-pad');
    const lijst = el('div', 'cf-lijst');
    const fout = el('p', 'fout');
    const kies = knop('Deze map kiezen', 'knop', () => { if (huidig) { klaar(huidig); d.close(); } });
    const nieuwNaam = el('input'); nieuwNaam.type = 'text'; nieuwNaam.placeholder = 'Nieuwe map'; nieuwNaam.setAttribute('aria-label', 'Naam van de nieuwe map'); nieuwNaam.autocomplete = 'off';
    const nieuwKnop = knop('Map maken', 'knop licht', async () => {
      const n = nieuwNaam.value.trim();
      if (!n || !rel) return;
      fout.textContent = '';
      try { await post2('/api/bestanden/nieuwemap', { pad: rel, naam: n }); nieuwNaam.value = ''; rel = `${rel}/${n}`; await laad(); } catch (e) { fout.textContent = e.message; }
    });
    async function post2(url, gegevens) {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(gegevens) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).fout || 'Dat is niet gelukt');
    }
    const rij = (icoon, naam, sub, klik) => {
      const b = el('button', 'cf-item'); b.type = 'button';
      const i = el('span', 'bico'); i.innerHTML = window.BIC[icoon] || window.BIC.map;   // vaste SVG's, nooit tekst van buiten
      b.append(i, el('span', 'wie', el('b', '', naam), sub ? el('span', 'klein', sub) : ''));
      b.addEventListener('click', klik);
      return b;
    };
    async function laad() {
      fout.textContent = '';
      const r = await fetch(`/api/bestanden?pad=${encodeURIComponent(rel)}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { fout.textContent = j.fout || 'Deze map kon niet worden geopend'; return; }
      lijst.replaceChildren();
      if (rel) {
        lijst.append(rij('op', 'Een map omhoog', '', () => { rel = rel.split('/').slice(0, -1).join('/'); laad(); }));
      }
      if (j.wortels) {
        huidig = null;
        for (const w of j.wortels) lijst.append(rij(w.soort === 'schijf' ? 'schijf' : w.soort === 'shares' ? 'shares' : w.soort === 'appdata' ? 'appdata' : 'home', w.naam, `${maat(w.vrij)} vrij`, () => { rel = w.id; laad(); }));
      } else {
        huidig = j.abs;
        const mappen = (j.items || []).filter((x) => x.map).sort((a, b) => a.naam.localeCompare(b.naam, 'nl', { numeric: true }));
        for (const m of mappen) lijst.append(rij('map', m.naam, '', () => { rel = `${rel}/${m.naam}`; laad(); }));
        if (!mappen.length) lijst.append(el('div', 'klein cf-leeg', 'Geen mappen hierin.'));
      }
      pad.textContent = huidig || 'Kies eerst een schijf of map';
      kies.disabled = !huidig; nieuwKnop.disabled = !huidig; nieuwNaam.disabled = !huidig;
    }
    d.append(el('h2', '', 'Map kiezen'), pad, lijst, fout,
      el('div', 'cf-nieuw', nieuwNaam, nieuwKnop),
      el('div', 'knoppen', knop('Annuleren', 'knop licht', () => d.close()), kies));
    d.addEventListener('close', () => d.remove());
    d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === nieuwNaam) { e.preventDefault(); nieuwKnop.click(); } });
    document.body.append(d); d.showModal();
    laad();
  }

  // opties: { maak (appVenster), titel, naam (bestaande app of leeg), compose (bestaand bestand of leeg), nieuw, tekst, doe(naam, yaml) }
  function composeVenster(o) {
    const st = { dienst: '', image: '', restart: 'unless-stopped', poorten: [], poortenExtra: [], volumes: [], volumesExtra: [], env: [], extra: {}, boven: {} };
    let modus = o.compose ? 'yaml' : 'form';
    let yaml = o.compose || '';
    let naam = o.naam || '';

    // ---- compose maken uit het formulier
    const q = (s) => JSON.stringify(String(s));
    const sleutel = (s) => (/^[A-Za-z0-9_.-]+$/.test(s) ? s : q(s));
    function genereer() {
      const dienst = st.dienst || naam || 'app';
      const r = ['services:', `  ${sleutel(dienst)}:`, `    image: ${q(st.image.trim())}`];
      if (!('restart' in st.extra)) r.push(`    restart: ${q(st.restart)}`);
      const poorten = st.poorten.filter((p) => p[0] || p[1]);
      if (poorten.length || st.poortenExtra.length) r.push('    ports:', ...poorten.map((p) => `      - ${q(`${p[0]}:${p[1]}${p[2] === 'udp' ? '/udp' : ''}`)}`), ...st.poortenExtra.map((p) => `      - ${JSON.stringify(p)}`));
      const mappen = st.volumes.filter((v) => v[0] || v[1]);
      // een map met extra opties (bijvoorbeeld rslave) gaat in de lange schrijfwijze; JSON is geldige YAML
      const lang = (v) => JSON.stringify({ type: 'bind', source: v[0], target: v[1], ...(v[2] ? { read_only: true } : {}), bind: v[3] });
      if (mappen.length || st.volumesExtra.length) r.push('    volumes:', ...mappen.map((v) => `      - ${v[3] ? lang(v) : q(`${v[0]}:${v[1]}${v[2] ? ':ro' : ''}`)}`), ...st.volumesExtra.map((v) => `      - ${JSON.stringify(v)}`));
      const env = st.env.filter((e) => e[0].trim());
      if (env.length) r.push('    environment:', ...env.map((e) => `      - ${q(`${e[0].trim()}=${e[1]}`)}`));
      for (const [k, w] of Object.entries(st.extra)) r.push(`    ${sleutel(k)}: ${JSON.stringify(w)}`);   // JSON is geldige YAML
      for (const [k, w] of Object.entries(st.boven)) r.push(`${sleutel(k)}: ${JSON.stringify(w)}`);
      return `${r.join('\n')}\n`;
    }

    // ---- controle in de pagina zelf (de server controleert daarna met Docker Compose)
    let kleur = [];   // [{ veld, tekst }]
    function controleer() {
      const f = [];
      const slecht = (veld, tekst) => f.push({ veld, tekst });
      if (naamVeld && !APP_NAAM.test(naam)) slecht(naamVeld, naam ? 'Gebruik kleine letters, cijfers, - of _ en begin met een letter of cijfer' : 'Geef de app een naam');
      if (modus === 'form') {
        if (!st.image.trim()) slecht(beeldVeld, 'Vul de image in, bijvoorbeeld jellyfin/jellyfin');
        else if (/\s/.test(st.image.trim())) slecht(beeldVeld, 'In een image staan geen spaties');
        const gezien = new Set();
        st.poorten.forEach((p, i) => {
          if (!p[0] && !p[1]) return;
          const [a, b] = poortVelden[i];
          const ok = (x) => /^\d{1,5}$/.test(x) && +x >= 1 && +x <= 65535;
          if (!ok(p[0])) slecht(a, 'De poort op de server is een getal van 1 tot 65535');
          else if (gezien.has(`${p[0]}/${p[2]}`)) slecht(a, `Poort ${p[0]} staat twee keer in de lijst`);
          else gezien.add(`${p[0]}/${p[2]}`);
          if (!ok(p[1])) slecht(b, 'De poort in de app is een getal van 1 tot 65535');
        });
        st.volumes.forEach((v, i) => {
          if (!v[0] && !v[1]) return;
          const [a, b] = mapVelden[i];
          if (!v[0].trim()) slecht(a, 'Kies of typ de map op de server');
          else if (!/^(\/|\$\{APPDATA\})/.test(v[0].trim())) slecht(a, 'Een map begint met / of met ${APPDATA}');
          else if (v[0].includes(':')) slecht(a, 'In een pad staat geen dubbele punt');
          if (!v[1].startsWith('/')) slecht(b, 'Het pad in de app begint met /');
          else if (v[1].includes(':')) slecht(b, 'In een pad staat geen dubbele punt');
        });
        const namen = new Set();
        st.env.forEach((e, i) => {
          if (!e[0].trim() && !e[1]) return;
          const a = envVelden[i];
          if (!ENV_NAAM.test(e[0].trim())) slecht(a, 'Een naam bestaat uit letters, cijfers en _ en begint met een letter');
          else if (namen.has(e[0].trim())) slecht(a, `${e[0].trim()} staat twee keer in de lijst`);
          else namen.add(e[0].trim());
        });
      }
      return f;
    }
    function status() {
      const f = controleer();
      for (const v of kleur) v.classList.remove('ong');
      kleur = f.map((x) => x.veld);
      f.forEach((x) => { x.veld.classList.add('ong'); x.veld.title = x.tekst; });
      meldingen.replaceChildren(...f.slice(0, 4).map((x) => el('p', 'klein waarschuw', x.tekst)));
      return f;
    }

    // ---- onderdelen
    let poortVelden = [], mapVelden = [], envVelden = [];
    const inv = (ph, w, bij, extra) => {
      const i = el('input'); i.type = 'text'; i.placeholder = ph; i.setAttribute('aria-label', ph); i.value = w || '';
      i.autocomplete = 'off'; i.spellcheck = false; i.autocapitalize = 'none';
      if (extra) i.inputMode = extra;
      i.addEventListener('input', () => { bij(i.value); status(); });
      return i;
    };
    const weg = (lijst, i) => knop('Verwijderen', 'knop licht cf-weg', () => { lijst.splice(i, 1); tekenForm(); });
    const sectie = (titel, uitleg, rijen, nieuwTekst, nieuw) => el('div', 'cf-sectie',
      el('div', 'cf-kop', el('b', '', titel), el('span', 'klein', uitleg)), ...rijen, knop(nieuwTekst, 'knop licht cf-plus', nieuw));

    const naamVeld = o.nieuw ? veld('naam', 'text', 'Naam van de app, bijvoorbeeld jellyfin') : null;
    if (naamVeld) {
      naamVeld.addEventListener('input', () => { naamVeld.value = naamVeld.value.toLowerCase().replace(/\s+/g, '-'); naam = naamVeld.value; status(); });
    }
    const beeldVeld = inv('bijvoorbeeld jellyfin/jellyfin:latest', '', (w) => { st.image = w; });
    const meldingen = el('div', 'cf-meld');
    const uitslag = el('div', 'cf-meld');
    const nota = el('p', 'klein');
    const inhoud = el('div', 'cf-inhoud');
    const tabForm = knop('Formulier', 'knop', () => zet('form'));
    const tabYaml = knop('Compose', 'knop licht', () => zet('yaml'));

    function tekenForm() {
      poortVelden = []; mapVelden = []; envVelden = [];
      beeldVeld.value = st.image;
      const restart = el('select'); restart.name = 'herstart'; restart.setAttribute('aria-label', 'Herstarten');
      for (const [w, t] of RESTART) { const op = el('option', '', t); op.value = w; op.selected = w === st.restart; restart.append(op); }
      restart.disabled = 'restart' in st.extra;
      restart.addEventListener('change', () => { st.restart = restart.value; });

      const poorten = st.poorten.map((p, i) => {
        const a = inv('Poort op de server', p[0], (w) => { p[0] = w; }, 'numeric');
        const b = inv('Poort in de app', p[1], (w) => { p[1] = w; }, 'numeric');
        const s = el('select'); s.name = 'protocol'; s.setAttribute('aria-label', 'Protocol');
        for (const x of ['tcp', 'udp']) { const op = el('option', '', x.toUpperCase()); op.value = x; op.selected = p[2] === x; s.append(op); }
        s.addEventListener('change', () => { p[2] = s.value; status(); });
        poortVelden.push([a, b]);
        return el('div', 'cf-rij cf-poort', a, b, s, weg(st.poorten, i));
      });
      const mappen = st.volumes.map((v, i) => {
        const a = inv('Map op de server, bijvoorbeeld /mnt/data/films', v[0], (w) => { v[0] = w; });
        const b = inv('Pad in de app, bijvoorbeeld /media', v[1], (w) => { v[1] = w; });
        const kies = knop('Kies map', 'knop licht', () => kiesMap((pad) => { v[0] = pad; a.value = pad; status(); }));
        const app = knop('App-map', 'knop licht', () => {
          const eind = (v[1].split('/').filter(Boolean).pop() || 'data').replace(/[^A-Za-z0-9_.-]/g, '');
          v[0] = `\${APPDATA}/${eind}`; a.value = v[0]; status();
        });
        app.title = 'Een map voor deze app op de appdata-schijf';
        const ro = el('input'); ro.type = 'checkbox'; ro.name = 'alleenlezen'; ro.checked = v[2];
        ro.addEventListener('change', () => { v[2] = ro.checked; });
        mapVelden.push([a, b]);
        return el('div', 'cf-blok', a, kies, app, b, el('label', 'vink', ro, 'Alleen lezen'), weg(st.volumes, i));
      });
      const env = st.env.map((e, i) => {
        const a = inv('Naam', e[0], (w) => { e[0] = w; });
        const b = inv('Waarde', e[1], (w) => { e[1] = w; });
        envVelden.push(a);
        return el('div', 'cf-rij cf-env', a, b, weg(st.env, i));
      });
      const extra = [...new Set([...Object.keys(st.extra), ...Object.keys(st.boven)]),
        ...(st.volumesExtra.length ? [`${st.volumesExtra.length} extra ${st.volumesExtra.length === 1 ? 'volume' : 'volumes'}`] : []),
        ...(st.poortenExtra.length ? [`${st.poortenExtra.length} extra ${st.poortenExtra.length === 1 ? 'poort' : 'poorten'}`] : []),
        ...st.volumes.filter((v) => v[3]).map((v) => `opties bij ${v[1]} (${Object.values(v[3]).join(', ')})`)];
      inhoud.replaceChildren(
        el('label', 'cf-veld', el('span', 'klein', 'Image'), beeldVeld),
        el('label', 'cf-veld', el('span', 'klein', 'Herstarten'), restart),
        sectie('Poorten', 'Met welke poort open je de app op deze server?', poorten, 'Poort toevoegen', () => { st.poorten.push(['', '', 'tcp']); tekenForm(); }),
        sectie('Mappen', 'Welke map op de server gebruikt de app, en waar ziet de app die?', mappen, 'Map toevoegen', () => { st.volumes.push(['', '', false, null]); tekenForm(); }),
        sectie('Variabelen', 'Instellingen van de app, zoals een gebruikersnaam.', env, 'Variabele toevoegen', () => { st.env.push(['', '']); tekenForm(); }),
        extra.length ? el('p', 'klein', `Overige instellingen uit het bestand blijven ongewijzigd bewaard: ${extra.join(', ')}. Wijzigen kan in de weergave Compose.`) : '',
        nota);
      status();
    }

    function tekenYaml() {
      const t = el('textarea'); t.name = 'compose'; t.rows = 16; t.spellcheck = false; t.value = yaml;
      t.setAttribute('aria-label', 'Compose-bestand');
      t.placeholder = 'services:\n  mijnapp:\n    image: ...\n    ports:\n      - "8080:80"\n    volumes:\n      - ${APPDATA}/config:/config\n    restart: unless-stopped';
      t.addEventListener('input', () => { yaml = t.value; });
      t.addEventListener('keydown', (e) => {   // Tab geeft twee spaties, zoals in een editor
        if (e.key === 'Tab') { e.preventDefault(); const p = t.selectionStart; t.setRangeText('  ', p, t.selectionEnd, 'end'); yaml = t.value; }
      });
      inhoud.replaceChildren(t, el('p', 'klein', 'Gebruik ${APPDATA} voor de map van deze app op de appdata-schijf, bijvoorbeeld ${APPDATA}/config:/config.'));
      status();
    }

    async function zet(nieuweModus) {
      if (nieuweModus === modus) return;
      nota.textContent = ''; nota.className = 'klein'; uitslag.replaceChildren();
      if (nieuweModus === 'yaml') {
        yaml = genereer();
        modus = 'yaml';
      } else {
        try {
          const j = await post('lees', { compose: yaml });
          if (!j.kan) { nota.textContent = ''; uitslag.replaceChildren(el('p', 'klein waarschuw', j.reden)); return; }
          Object.assign(st, { poortenExtra: [], volumesExtra: [], boven: {} }, j.formulier);
          st.restart = j.formulier.restart;
          if (j.weggelaten.length) nota.textContent = `Weggelaten: ${j.weggelaten.join(', ')} (instellingen van ZimaOS die hier niet nodig zijn).`;
          modus = 'form';
        } catch (e) { uitslag.replaceChildren(el('p', 'klein waarschuw', e.message)); return; }
      }
      tabForm.className = modus === 'form' ? 'knop' : 'knop licht'; tabYaml.className = modus === 'yaml' ? 'knop' : 'knop licht';
      (modus === 'form' ? tekenForm : tekenYaml)();
    }

    const huidigYaml = () => (modus === 'form' ? genereer() : yaml);
    async function servercheck() {
      uitslag.replaceChildren(el('p', 'klein', 'Bezig met controleren…'));
      const v = await post('valideer', { compose: huidigYaml(), naam, nieuw: !!o.nieuw });
      uitslag.replaceChildren(
        ...v.fouten.map((t) => el('p', 'klein waarschuw', `Fout: ${t}`)),
        ...v.waarschuwingen.map((t) => el('p', 'klein cf-let', `Let op: ${t}`)),
        ...(!v.fouten.length && !v.waarschuwingen.length ? [el('p', 'klein ok', 'Het compose-bestand klopt.')] : []));
      return v;
    }
    const controleKnop = knop('Controleren', 'knop licht', async () => {
      const f = status();
      if (f.length) return;
      controleKnop.disabled = true;
      try { await servercheck(); } catch (e) { uitslag.replaceChildren(el('p', 'klein waarschuw', e.message)); }
      controleKnop.disabled = false;
    });

    const kop = el('div', 'cf-tabs', tabForm, tabYaml);
    const hoofd = el('div', 'cf-hoofd',
      ...(naamVeld ? [el('label', 'cf-veld', el('span', 'klein', 'Naam van de app'), naamVeld)] : [el('p', 'klein', `App: ${o.naam}`)]),
      kop, inhoud, meldingen, el('div', 'cf-controle', controleKnop), uitslag);
    hoofd.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') e.preventDefault(); });

    o.maak(o.titel, [hoofd], {
      tekst: o.tekst,
      doe: async () => {
        const f = status();
        if (f.length) throw new Error(f[0].tekst);
        const v = await servercheck();
        if (v.fouten.length) throw new Error(v.fouten[0]);
        return o.doe(naam, huidigYaml());
      },
    }, false, true);
    tabForm.className = modus === 'form' ? 'knop' : 'knop licht'; tabYaml.className = modus === 'yaml' ? 'knop' : 'knop licht';
    (modus === 'form' ? tekenForm : tekenYaml)();
  }

  window.composeVenster = composeVenster;
  window.kiesMap = kiesMap;
})();
