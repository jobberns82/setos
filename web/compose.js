// Compose-bouwer: een formulier voor een app (image, poorten, mappen, variabelen) naast de gewone Compose-weergave.
// Gebruikt el, knop, veld uit app.js en BIC uit bestanden.js. Eigen scope; alleen composeVenster is van buiten te gebruiken.
// Het formulier maakt gewoon een compose-bestand. Wat het formulier niet kent (healthcheck, privileged, enzovoort)
// blijft bij het openen van een bestaand bestand onaangeroerd bewaard.
(() => {
  const APP_NAAM = /^[a-z0-9][a-z0-9_-]{0,30}$/;
  const ENV_NAAM = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
  const RESTART = [['unless-stopped', 'Tenzij handmatig gestopt'], ['always', 'Altijd'], ['on-failure', 'Alleen na een fout'], ['no', 'Nooit']];

  async function post(actie, gegevens) {
    const r = await fetch(`/api/apps/${actie}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(gegevens) });
    if (r.status === 401) { location.replace('/login'); return new Promise(() => {}); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.fout || 'Dat is niet gelukt');
    return d;
  }

  // Verkenner om een map te kiezen: dezelfde schijven en mappen als in Bestanden
  function kiesMap(klaar, voorstel) {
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
        if (voorstel) { const pad = '$' + '{APPDATA}/' + voorstel; lijst.append(rij('appdata', 'Map van deze app', `Op de appdata-schijf: ${pad}`, () => { klaar(pad); d.close(); })); }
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
    const nieuweDienst = () => ({ dienst: '', image: '', restart: 'unless-stopped', poorten: [], poortenExtra: [], volumes: [], volumesExtra: [], env: [], extra: {} });
    const st = { diensten: [nieuweDienst()], boven: {} };
    let ds = st.diensten[0];   // de service die in het formulier open staat
    let modus = o.compose && !o.pagina ? 'yaml' : 'form';
    let yaml = o.compose || '';
    let formKlopt = true;   // pagina: false zolang de tekst in Compose niet te lezen is (het formulier staat dan uit)
    const zetKlopt = (b) => { formKlopt = b; inhoud.classList.toggle('cf-uit', !b); };
    let vanYaml = false;    // pagina: het formulier wordt net uit de tekst gevuld; de tekst zelf niet overschrijven
    let naam = o.naam || '';

    // ---- compose maken uit het formulier
    const q = (s) => JSON.stringify(String(s));
    const sleutel = (s) => (/^[A-Za-z0-9_.-]+$/.test(s) ? s : q(s));
    const dienstNaam = (d, i) => (d.auto && naam) || d.dienst || (st.diensten.length === 1 ? naam : '') || `service${i + 1}`;
    let variabelen = [];
    function dienstRegels(ds, i) {
      const r = [`  ${sleutel(dienstNaam(ds, i))}:`, `    image: ${q(ds.image.trim())}`];
      if (!('restart' in ds.extra)) r.push(`    restart: ${q(ds.restart)}`);
      const poorten = ds.poorten.filter((p) => p[0] || p[1]);
      if (poorten.length || ds.poortenExtra.length) r.push('    ports:', ...poorten.map((p) => `      - ${q(`${p[0]}:${p[1]}${p[2] === 'udp' ? '/udp' : ''}`)}`), ...ds.poortenExtra.map((p) => `      - ${JSON.stringify(p)}`));
      const mappen = ds.volumes.filter((v) => v[0] || v[1]);
      // een map met extra opties (bijvoorbeeld rslave) gaat in de lange schrijfwijze; JSON is geldige YAML
      const lang = (v) => JSON.stringify({ type: 'bind', source: v[0], target: v[1], ...(v[2] ? { read_only: true } : {}), bind: v[3] });
      if (mappen.length || ds.volumesExtra.length) r.push('    volumes:', ...mappen.map((v) => `      - ${v[3] ? lang(v) : q(`${v[0]}:${v[1]}${v[2] ? ':ro' : ''}`)}`), ...ds.volumesExtra.map((v) => `      - ${JSON.stringify(v)}`));
      const env = ds.env.filter((e) => e[0].trim());
      if (env.length) r.push('    environment:', ...env.map((e) => `      - ${q(`${e[0].trim()}=${e[1]}`)}`));
      for (const [k, w] of Object.entries(ds.extra)) r.push(`    ${sleutel(k)}: ${JSON.stringify(w)}`);   // JSON is geldige YAML
      return r;
    }
    function genereer() {
      const r = ['services:', ...st.diensten.flatMap(dienstRegels)];
      // een volume met alleen een naam (geen pad) moet bovenaan ook bestaan
      const bov = { ...st.boven, volumes: { ...(st.boven.volumes || {}) } };
      for (const d of st.diensten) for (const v of d.volumes) if ((v[0] || v[1]) && v[0].trim() && !/^(\/|\$\{)/.test(v[0].trim()) && !(v[0].trim() in bov.volumes)) bov.volumes[v[0].trim()] = {};
      if (!Object.keys(bov.volumes).length) delete bov.volumes;
      for (const [k, w] of Object.entries(bov)) r.push(`${sleutel(k)}: ${JSON.stringify(w)}`);
      return `${r.join('\n')}\n`;
    }

    // ---- controle in de pagina zelf (de server controleert daarna met Docker Compose)
    let kleur = [];   // [{ veld, tekst }]
    function controleer() {
      const f = [];
      const slecht = (veld, tekst) => f.push({ veld, tekst });
      if (naamVeld && !APP_NAAM.test(naam)) slecht(naamVeld, naam ? 'Gebruik kleine letters, cijfers, - of _ en begin met een letter of cijfer' : 'Geef de app een naam');
      if (modus === 'form' && formKlopt) {
        const meer = st.diensten.length > 1;
        const gezienPoort = new Set();
        const gezienNaam = new Set();
        st.diensten.forEach((d, di) => {
          const huidig = d === ds;
          const voor = meer ? `${dienstNaam(d, di)}: ` : '';
          const mark = (v) => (huidig && v ? v : tabKnoppen[di] || naamVeld);
          const slecht = (v, tekst) => f.push({ veld: mark(v), tekst: voor + tekst });
          if (meer) {
            const n = dienstNaam(d, di);
            if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(n)) slecht(dienstNaamVeld, 'De naam van een service bestaat uit letters, cijfers, - of _');
            else if (gezienNaam.has(n)) slecht(dienstNaamVeld, `De naam ${n} staat twee keer in de lijst`);
            gezienNaam.add(n);
          }
          if (!d.image.trim()) slecht(beeldVeld, 'Vul de image in, bijvoorbeeld jellyfin/jellyfin');
          else if (/\s/.test(d.image.trim())) slecht(beeldVeld, 'In een image staan geen spaties');
          d.poorten.forEach((p, i) => {
            if (!p[0] && !p[1]) return;
            const [a, b] = huidig ? poortVelden[i] : [null, null];
            const ok = (x) => /^\d{1,5}$/.test(x) && +x >= 1 && +x <= 65535;
            if (!ok(p[0])) slecht(a, 'De poort op de server is een getal van 1 tot 65535');
            else if (gezienPoort.has(`${p[0]}/${p[2]}`)) slecht(a, `Poort ${p[0]} staat twee keer in de lijst`);
            else gezienPoort.add(`${p[0]}/${p[2]}`);
            if (!ok(p[1])) slecht(b, 'De poort in de app is een getal van 1 tot 65535');
          });
          d.volumes.forEach((v, i) => {
            if (!v[0] && !v[1]) return;
            const [a, b] = huidig ? mapVelden[i] : [null, null];
            if (!v[0].trim()) slecht(a, 'Kies of typ de map op de server');
            else if (!/^(\/|\.|~|\$\{)/.test(v[0].trim()) && !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(v[0].trim())) slecht(a, 'Een map begint met / of met ${APPDATA}, of het is de naam van een volume');
            else if (zonderVar(v[0]).includes(':')) slecht(a, 'In een pad staat geen dubbele punt');
            if (!v[1].startsWith('/')) slecht(b, 'Het pad in de app begint met /');
            else if (zonderVar(v[1]).includes(':')) slecht(b, 'In een pad staat geen dubbele punt');
          });
          const namen = new Set();
          d.env.forEach((e, i) => {
            if (!e[0].trim() && !e[1]) return;
            const a = huidig ? envVelden[i] : null;
            if (!ENV_NAAM.test(e[0].trim())) slecht(a, 'Een naam bestaat uit letters, cijfers en _ en begint met een letter');
            else if (namen.has(e[0].trim())) slecht(a, `${e[0].trim()} staat twee keer in de lijst`);
            else namen.add(e[0].trim());
          });
        });
        const gemeld = new Set();
        st.diensten.forEach((d) => [...d.env, ...d.volumes].forEach((rij) => {
          if (!rij._var || rij[rij._idx] !== rij._orig || gemeld.has(rij._var)) return;
          const v = variabelen.find((x) => x.naam === rij._var);
          if (!v || !v.verplicht) return;
          gemeld.add(rij._var);
          f.push({ veld: (rij._veld && document.contains(rij._veld)) ? rij._veld : (d === ds ? beeldVeld : tabKnoppen[st.diensten.indexOf(d)] || beeldVeld), tekst: v.uitleg || `Vul ${v.naam} in` });
        }));
      }
      return f;
    }
    const zonderVar = (t) => String(t).replace(/\$\{[^}]*\}/g, 'x');
    // Hints verschijnen pas nadat je op Controleren of Installeren hebt gedrukt; een leeg formulier is geen fout. Hints zijn oranje, rood is alleen voor wat echt mislukt is.
    let getoond = false;
    function status(toon) {
      if (toon) getoond = true;
      const f = controleer();
      for (const v of kleur) v.classList.remove('ong');
      kleur = getoond ? f.map((x) => x.veld) : [];
      if (getoond) f.forEach((x) => { x.veld.classList.add('ong'); x.veld.title = x.tekst; });
      if (o.pagina && !vanYaml && formKlopt) planToepassen();   // alleen de veranderde waarde gaat de tekst in; is de tekst niet te lezen, dan blijft hij staan
      meldingen.replaceChildren(...(getoond ? f.slice(0, 4).map((x) => el('p', 'klein cf-let', x.tekst)) : []));
      return f;
    }

    // ---- onderdelen
    let poortVelden = [], mapVelden = [], envVelden = [];
    let tabKnoppen = [];
    const dienstNaamVeld = el('input');
    const inv = (ph, w, bij, extra) => {
      const i = el('input'); i.type = 'text'; i.placeholder = ph; i.setAttribute('aria-label', ph); i.value = w || '';
      i.autocomplete = 'off'; i.spellcheck = false; i.autocapitalize = 'none';
      if (extra) i.inputMode = extra;
      i.addEventListener('input', () => { bij(i.value); status(); });
      return i;
    };
    const min = (lijst, i) => {
      const b = el('button', 'icoknop cf-min'); b.type = 'button'; b.title = 'Verwijderen'; b.setAttribute('aria-label', 'Verwijderen'); b.textContent = '−';
      b.addEventListener('click', () => { lijst.splice(i, 1); tekenForm(); });
      return b;
    };
    const plus = (titel, klik) => {
      const b = el('button', 'icoknop cf-plusknop'); b.type = 'button'; b.title = titel; b.setAttribute('aria-label', titel); b.textContent = '+';
      b.addEventListener('click', klik);
      return b;
    };
    // Kolommen staan in alle drie de lijsten op dezelfde plek: links, midden, smal, knop
    const sectie = (titel, uitleg, labels, rijen, plusTitel, nieuw) => el('div', 'cf-sectie',
      el('div', 'cf-sectiekop', el('div', 'cf-kop', el('b', '', titel), el('span', 'klein', uitleg)), plus(plusTitel, nieuw)),
      ...(rijen.length ? [el('div', 'cf-rij cf-labels', ...labels.map((l, i) => el('span', 'klein', l)), el('span'))] : []), ...rijen);
    const MAP_ICOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6a2 2 0 0 1 1.5.7L12 7.3h6.5A2.5 2.5 0 0 1 21 9.8v7.7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/></svg>';

    const naamVeld = o.nieuw ? veld('naam', 'text', 'Naam van de app, bijvoorbeeld jellyfin') : null;
    if (naamVeld) {
      // Tijdens het typen blijft de tekst ongemoeid (de tekst herschrijven terwijl je typt geeft problemen, vooral in Safari);
      // de app-naam is de kleine-lettervorm, en het veld wordt bijgewerkt zodra je het veld verlaat.
      const schoon = (t) => t.trim().toLowerCase().replace(/\s+/g, '-');
      naamVeld.addEventListener('input', () => { naam = schoon(naamVeld.value); status(); });
      naamVeld.addEventListener('change', () => { naamVeld.value = naam; });
    }
    const beeldVeld = inv('bijvoorbeeld jellyfin/jellyfin:latest', '', (w) => { ds.image = w; });
    const meldingen = el('div', 'cf-meld');
    const uitslag = el('div', 'cf-meld');
    const nota = el('p', 'klein');
    const inhoud = el('div', 'cf-inhoud');
    const tabForm = knop('Formulier', 'knop', () => zet('form'));
    const tabYaml = knop('Compose', 'knop licht', () => zet('yaml'));

    function tekenForm() {
      poortVelden = []; mapVelden = []; envVelden = [];
      const meer = st.diensten.length > 1;
      tabKnoppen = st.diensten.map((d, di) => knop(dienstNaam(d, di), d === ds ? 'knop cf-dienst' : 'knop licht cf-dienst', () => { ds = d; tekenForm(); }));
      dienstNaamVeld.type = 'text'; dienstNaamVeld.placeholder = 'Naam van de service'; dienstNaamVeld.setAttribute('aria-label', 'Naam van de service');
      dienstNaamVeld.autocomplete = 'off'; dienstNaamVeld.spellcheck = false; dienstNaamVeld.autocapitalize = 'none'; dienstNaamVeld.value = dienstNaam(ds, st.diensten.indexOf(ds));
      dienstNaamVeld.oninput = () => { ds.auto = false; ds.dienst = dienstNaamVeld.value; tabKnoppen[st.diensten.indexOf(ds)].textContent = dienstNaam(ds, st.diensten.indexOf(ds)); status(); };
      const nieuweService = knop('Service toevoegen', 'knop licht cf-plus', () => {
        if (st.diensten.length === 1 && !ds.dienst) ds.dienst = naam || 'service1';
        const n = nieuweDienst(); n.dienst = `service${st.diensten.length + 1}`; st.diensten.push(n); ds = n; tekenForm();
      });
      const weghalen = knop('Deze service verwijderen', 'knop licht cf-plus', () => { st.diensten.splice(st.diensten.indexOf(ds), 1); ds = st.diensten[0]; tekenForm(); });
      beeldVeld.value = ds.image;
      const restart = el('select'); restart.name = 'herstart'; restart.setAttribute('aria-label', 'Herstarten');
      for (const [w, t] of RESTART) { const op = el('option', '', t); op.value = w; op.selected = w === ds.restart; restart.append(op); }
      restart.disabled = 'restart' in ds.extra;
      restart.addEventListener('change', () => { ds.restart = restart.value; status(); });

      const poorten = ds.poorten.map((p, i) => {
        const a = inv('Poort op de server', p[0], (w) => { p[0] = w; }, 'numeric');
        const b = inv('Poort in de app', p[1], (w) => { p[1] = w; }, 'numeric');
        const sel = el('select'); sel.name = 'protocol'; sel.setAttribute('aria-label', 'Protocol');
        for (const x of ['tcp', 'udp']) { const op = el('option', '', x.toUpperCase()); op.value = x; op.selected = p[2] === x; sel.append(op); }
        sel.addEventListener('change', () => { p[2] = sel.value; status(); });
        poortVelden.push([a, b]);
        return el('div', 'cf-rij', a, b, sel, min(ds.poorten, i));
      });
      const mappen = ds.volumes.map((v, i) => {
        // de appdata-map gaat vanzelf: het veld toont alleen het eigen deel (sab/config); in de compose staat ${APPDATA}/sab/config
        const VOOR = '$' + '{APPDATA}/';
        v._rel = v[0] === '' || v[0].startsWith(VOOR);
        const voor = el('span', 'cf-voor', 'appdata/'); voor.hidden = !v._rel;
        let a;
        const zet = (w) => {
          if (v._rel && w.startsWith('/')) { v._rel = false; voor.hidden = true; a.classList.remove('cf-metvoor'); v[0] = w; return; }   // een eigen volledig pad
          v[0] = v._rel ? (w === '' ? '' : VOOR + w) : w;
        };
        a = koppel(inv('Map op de server', v._rel && v[0] ? v[0].slice(VOOR.length) : v[0], zet), v, 'Map op de server');
        if (v._rel) a.classList.add('cf-metvoor');
        const b = inv('Pad in de app', v[1], (w) => { v[1] = w; });
        const kies = el('button', 'icoknop cf-kies'); kies.type = 'button'; kies.title = 'Kies een map'; kies.setAttribute('aria-label', 'Kies een map'); kies.innerHTML = MAP_ICOON;   // vaste SVG
        kies.addEventListener('click', () => kiesMap((pad) => { v._rel = false; voor.hidden = true; a.classList.remove('cf-metvoor'); v[0] = pad; a.value = pad; status(); },
          (v[1].split('/').filter(Boolean).pop() || 'data').replace(/[^A-Za-z0-9_.-]/g, '') || 'data'));
        const ro = el('input'); ro.type = 'checkbox'; ro.name = 'alleenlezen'; ro.checked = v[2]; ro.setAttribute('aria-label', 'Alleen lezen');
        ro.addEventListener('change', () => { v[2] = ro.checked; status(); });
        mapVelden.push([a, b]);
        return el('div', 'cf-rij', el('div', 'cf-pathveld', voor, a, kies), b, el('label', 'cf-lezen', ro), min(ds.volumes, i));
      });
      const env = ds.env.map((e, i) => {
        const a = inv('Naam', e[0], (w) => { e[0] = w; });
        const b = koppel(inv('Waarde', e[1], (w) => { e[1] = w; }), e, 'Waarde');
        envVelden.push(a);
        const wrap = el('div', 'cf-breed', b);
        return el('div', 'cf-rij', a, wrap, min(ds.env, i));
      });
      const extra = [...new Set([...Object.keys(ds.extra), ...Object.keys(st.boven)]),
        ...(ds.volumesExtra.length ? [`${ds.volumesExtra.length} extra ${ds.volumesExtra.length === 1 ? 'volume' : 'volumes'}`] : []),
        ...(ds.poortenExtra.length ? [`${ds.poortenExtra.length} extra ${ds.poortenExtra.length === 1 ? 'poort' : 'poorten'}`] : []),
        ...ds.volumes.filter((v) => v[3]).map((v) => `opties bij ${v[1]} (${Object.values(v[3]).join(', ')})`)];
      inhoud.replaceChildren(
        ...(meer ? [el('div', 'cf-diensten', ...tabKnoppen)] : []),
        el('div', meer ? 'cf-paar cf-drie' : 'cf-paar',
          ...(meer ? [el('label', 'cf-veld', el('span', 'klein', 'Naam van de service'), dienstNaamVeld)] : []),
          el('label', 'cf-veld cf-image', el('span', 'klein', 'Image'), beeldVeld),
          el('label', 'cf-veld', el('span', 'klein', 'Herstarten'), restart)),
        sectie('Poorten', 'Met welke poort open je de app op deze server?', ['Gastheer', 'Houder', 'Protocol'], poorten, 'Poort toevoegen', () => { ds.poorten.push(['', '', 'tcp']); tekenForm(); }),
        sectie('Mappen', 'Welke map op de server gebruikt de app, en waar ziet de app die?', ['Gastheer', 'Houder', 'Alleen lezen'], mappen, 'Map toevoegen', () => { ds.volumes.push(['', '', false, null]); tekenForm(); }),
        sectie('Variabelen', 'Instellingen van de app, zoals een gebruikersnaam.', ['Naam', 'Waarde'], env, 'Variabele toevoegen', () => { ds.env.push(['', '']); tekenForm(); }),
        extra.length ? el('p', 'klein', `Overige instellingen uit het bestand blijven ongewijzigd bewaard: ${extra.join(', ')}. Wijzigen kan in de weergave Compose.`) : '',
        el('div', 'cf-sectie', el('div', 'knoppen cf-links', nieuweService, ...(meer ? [weghalen] : []))),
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
          st.diensten = j.formulier.diensten.map((d) => ({ ...nieuweDienst(), ...d }));
          st.boven = j.formulier.boven || {};
          ds = st.diensten[0];
          if (j.weggelaten.length) nota.textContent = `Weggelaten: ${j.weggelaten.join(', ')} (instellingen van ZimaOS die hier niet nodig zijn).`;
          modus = 'form';
        } catch (e) { uitslag.replaceChildren(el('p', 'klein waarschuw', e.message)); return; }
      }
      tabForm.className = modus === 'form' ? 'knop' : 'knop licht'; tabYaml.className = modus === 'yaml' ? 'knop' : 'knop licht';
      (modus === 'form' ? tekenForm : tekenYaml)();
    }

    const huidigYaml = () => (o.pagina ? yaml : modus === 'form' ? genereer() : yaml);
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
      const f = status(true);
      if (f.length) return;
      controleKnop.disabled = true;
      try { await servercheck(); } catch (e) { uitslag.replaceChildren(el('p', 'klein waarschuw', e.message)); }
      controleKnop.disabled = false;
    });

    // Pagina-uitvoering: Compose staat bovenaan, het formulier eronder; ze passen elkaar direct aan
    const yamlVeld = el('textarea'); yamlVeld.name = 'compose'; yamlVeld.rows = 16; yamlVeld.spellcheck = false; yamlVeld.setAttribute('aria-label', 'Compose-bestand');
    yamlVeld.placeholder = 'services:\n  mijnapp:\n    image: ...\n    ports:\n      - "8080:80"\n    volumes:\n      - ${APPDATA}/config:/config\n    restart: unless-stopped';
    const yamlNota = el('p', 'klein');
    let lezer = 0;
    yamlVeld.addEventListener('keydown', (e) => { if (e.key === 'Tab') { e.preventDefault(); const p = yamlVeld.selectionStart; yamlVeld.setRangeText('  ', p, yamlVeld.selectionEnd, 'end'); yamlVeld.dispatchEvent(new Event('input')); } });
    let sjabloon = false;   // het lege begin-bestand: de service krijgt de naam van de app
    // ---- formulier -> tekst: de server vervangt alleen wat anders is (zie composetekst.py)
    let toepasser = 0, bezigToepassen = false, nogEens = false;
    function planToepassen() { clearTimeout(toepasser); toepasser = setTimeout(toepassen, 250); }
    const vul = (rijen, model, idx, gelijk) => {
      const echt = rijen.filter((x) => (idx === 2 ? String(x[0]).trim() : String(x[0]).trim() || String(x[1]).trim()));
      if (echt.length !== model.length || !echt.every((x, k) => gelijk(x, model[k]))) return false;
      for (const x of rijen) x[idx] = null;
      echt.forEach((x, k) => { x[idx] = model[k][idx]; });
      return true;
    };
    // na een herbouw van het formulier de cursor terugzetten in hetzelfde veld (vangnet; normaal wordt er niet herbouwd)
    function bewaarFocus() {
      const a = document.activeElement;
      if (!a || !inhoud.contains(a) || a.tagName !== 'INPUT') return null;
      const zelfde = [...inhoud.querySelectorAll(`input[aria-label="${a.getAttribute('aria-label')}"]`)];
      return { label: a.getAttribute('aria-label'), n: zelfde.indexOf(a), b: a.selectionStart, e: a.selectionEnd };
    }
    function zetFocus(f) {
      if (!f) return;
      const i = inhoud.querySelectorAll(`input[aria-label="${f.label}"]`)[f.n];
      if (!i) return;
      i.focus();
      try { i.setSelectionRange(f.b, f.e); } catch (e) { /* geen tekstveld */ }
    }
    async function toepassen() {
      if (bezigToepassen) { nogEens = true; return; }
      bezigToepassen = true;
      const tekst = yaml;
      const stuur = st.diensten.map((d, i) => ({ dienst: dienstNaam(d, i), oud: d.oud || null, image: d.image, restart: d.restart, poorten: d.poorten, volumes: d.volumes, env: d.env }));
      const stand = JSON.stringify(stuur);
      try {
        const j = await post('pas-toe', { compose: tekst, diensten: stuur });
        const nu = JSON.stringify(st.diensten.map((d, i) => ({ dienst: dienstNaam(d, i), oud: d.oud || null, image: d.image, restart: d.restart, poorten: d.poorten, volumes: d.volumes, env: d.env })));
        if (nu !== stand) nogEens = true;   // er is intussen getypt: dit antwoord is verouderd, niet toepassen maar opnieuw sturen
        else if (yamlVeld.value === tekst && yaml === tekst) {
          if (!j.kan) { yamlNota.textContent = j.reden; }
          else {
            yamlVeld.value = yaml = j.compose; yamlNota.textContent = '';
            const t = (x) => String(x).trim();
            const md = j.formulier.diensten;
            let klopt = md.length === st.diensten.length;
            if (klopt) st.diensten.forEach((d, i) => {
              const m = md[i];
              d.oud = m.oud;
              klopt = klopt && vul(d.poorten, m.poorten, 3, (x, y) => t(x[0]) === y[0] && t(x[1]) === y[1] && (x[2] || 'tcp') === y[2])
                && vul(d.volumes, m.volumes, 4, (x, y) => t(x[0]) === y[0] && t(x[1]) === y[1] && !!x[2] === y[2])
                && vul(d.env, m.env, 2, (x, y) => t(x[0]) === y[0] && String(x[1]) === y[1]);
            });
            if (!klopt) {   // zelden (bijvoorbeeld een rij leeggemaakt en weer gevuld): het formulier opnieuw uit de tekst
              const open = st.diensten.indexOf(ds), focus = bewaarFocus();
              st.diensten = md.map((d) => ({ ...nieuweDienst(), ...d })); ds = st.diensten[Math.min(open, st.diensten.length - 1)];
              markeer(); vanYaml = true; tekenForm(); vanYaml = false; zetFocus(focus);
            }
            toonVariabelen(j.variabelen || []);
          }
        }
      } catch (e) { yamlNota.textContent = e.message; }
      bezigToepassen = false;
      if (nogEens) { nogEens = false; toepassen(); }
    }
    // ---- een veld met alleen ${NAAM} is een leeg veld met de uitleg als hint; wat je typt komt op die plek in de compose,
    // en op elke andere plek waar precies dezelfde ${NAAM} staat (eén keer invullen is overal ingevuld)
    const PUUR = /^\$\{([A-Za-z_][A-Za-z0-9_]*)([^}]*)\}$/;
    function toonVariabelen(lijst) { variabelen = lijst; }
    function markeer() {
      for (const d of st.diensten) {
        for (const [lijst, idx] of [[d.env, 1], [d.volumes, 0]]) for (const rij of lijst) {
          const m = PUUR.exec(String(rij[idx]));
          if (m && m[1] !== 'APPDATA' && !rij._var) { rij._var = m[1]; rij._orig = rij[idx]; rij._idx = idx; }
        }
      }
    }
    function koppel(i, rij, standaardHint) {
      if (!rij._var) return i;
      rij._veld = i;
      const v = variabelen.find((x) => x.naam === rij._var);
      i.placeholder = (v && v.uitleg) || (v && v.standaard ? `Standaard: ${v.standaard}` : (v && !v.verplicht ? `${standaardHint} (mag leeg blijven)` : `Vul ${rij._var} in`));
      if (rij[rij._idx] === rij._orig) i.value = '';
      i.addEventListener('input', () => {
        const w = i.value;
        for (const d of st.diensten) for (const r2 of [...d.env, ...d.volumes]) {
          if (r2._var !== rij._var) continue;
          r2[r2._idx] = w === '' ? r2._orig : w;
          if (r2 !== rij && r2._veld && document.contains(r2._veld)) r2._veld.value = w;
        }
      });
      return i;
    }
    async function leesYaml() {
      if (!yaml.trim()) { yamlNota.textContent = ''; return; }
      const uitleg = (t) => `Het formulier past zich aan zodra de tekst klopt. ${String(t).replace(/failed to parse \S+?:\s*/, '')}`;
      try {
        const j = await post('lees', { compose: yaml, nieuw: !!o.nieuw });
        if (yaml !== yamlVeld.value) return;
        if (j.compose) yamlVeld.value = yaml = j.compose;   // de server heeft /DATA/AppData/ in de tekst vervangen door ${APPDATA}/
        if (!j.kan) { zetKlopt(false); yamlNota.textContent = uitleg(j.reden); return; }
        st.diensten = j.formulier.diensten.map((d) => ({ ...nieuweDienst(), ...d })); st.boven = j.formulier.boven || {}; ds = st.diensten[0];
        markeer();
        if (sjabloon) { st.diensten[0].auto = true; sjabloon = false; }
        toonVariabelen(j.variabelen || []);
        zetKlopt(true); vanYaml = true; tekenForm(); vanYaml = false;
        yamlNota.textContent = j.weggelaten.length ? `Weggelaten: ${j.weggelaten.join(', ')} (instellingen van ZimaOS die hier niet nodig zijn).` : '';
      } catch (e) { vanYaml = false; zetKlopt(false); yamlNota.textContent = uitleg(e.message); }
    }
    yamlVeld.addEventListener('input', () => { yaml = yamlVeld.value; clearTimeout(lezer); lezer = setTimeout(leesYaml, 450); });
    inhoud.addEventListener('input', () => { if (o.pagina) status(); });
    inhoud.addEventListener('change', () => { if (o.pagina) status(); });
    const kop = el('div', 'cf-tabs', tabForm, tabYaml);
    const hoofd = o.pagina ? el('div', 'cf-hoofd cf-pagina',
      ...(naamVeld ? [el('label', 'cf-veld cf-naam', el('span', 'klein', 'Naam van de app'), naamVeld)] : []),
      el('div', 'cf-blok', el('b', '', 'Compose'), yamlVeld, yamlNota, el('p', 'klein', 'Gebruik ${APPDATA} voor de map van deze app op de appdata-schijf, bijvoorbeeld ${APPDATA}/config:/config.')),
      el('div', 'cf-blok', el('b', '', 'Formulier'), inhoud, meldingen, el('div', 'cf-controle', controleKnop), uitslag)) : el('div', 'cf-hoofd',
      el('div', 'cf-top',
        ...(naamVeld ? [el('label', 'cf-veld', el('span', 'klein', 'Naam van de app'), naamVeld)] : [el('p', 'klein', `App: ${o.naam}`)]),
        kop),
      inhoud, meldingen, el('div', 'cf-controle', controleKnop), uitslag);
    hoofd.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') e.preventDefault(); });

    o.maak(o.titel, [hoofd], {
      tekst: o.tekst,
      doe: async () => {
        if (o.pagina && o.compose && huidigYaml() === o.compose) return o.doe(naam, o.compose);   // alleen naam, adres of logo aangepast: het bestand zelf blijft ongemoeid
        const f = status(true);
        const stil = (t) => Object.assign(new Error(t), { stil: true });   // de melding staat al in het venster; geen tweede rode regel
        if (f.length) throw stil(f[0].tekst);
        const v = await servercheck();
        if (v.fouten.length) throw stil(v.fouten[0]);
        return o.doe(naam, huidigYaml());
      },
    }, false, true);
    tabForm.className = modus === 'form' ? 'knop' : 'knop licht'; tabYaml.className = modus === 'yaml' ? 'knop' : 'knop licht';
    // bestaande app: de tekst van het bestand blijft staan zoals hij is; het formulier wordt er uit gevuld
    if (o.pagina && o.compose) vanYaml = true;
    (modus === 'form' ? tekenForm : tekenYaml)();
    vanYaml = false;
    if (o.pagina) { if (o.compose) { yamlVeld.value = yaml = o.compose; } else { yamlVeld.value = yaml = genereer(); sjabloon = true; } leesYaml(); }
  }

  window.composeVenster = composeVenster;
  window.kiesMap = kiesMap;
})();
