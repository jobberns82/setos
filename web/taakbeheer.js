// Taakbeheer: live gegevens van de server met grafiekjes van de afgelopen 24 uur, apps (docker stats) en processen.
// Gebruikt el, maat, getal uit app.js. De pagina wordt één keer gebouwd en daarna alleen bijgewerkt, zodat niets knippert.
(() => {
  let pagina = null;
  let live = null;        // laatste meting
  let hist = null;        // geschiedenis (24 u)
  let apps = null;        // verbruik per app
  let sorteer = { sleutel: 'cpu', om: -1 };
  let sorteerApps = { sleutel: 'cpu', om: -1 };
  const tegels = {};      // sleutel -> { waarde, sub, svg, tip }
  let timers = false, eerste = false;
  const NS = 'http://www.w3.org/2000/svg';

  const eenheid = (b) => `${maat(b)}/s`;
  const pct = (v) => `${getal(v)} %`;
  const tijd = (t) => new Date(t * 1000).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });

  // ---- grafiekjes ----
  // reeksen: [{ w: [..], klasse }]; max: vaste bovengrens (bij procenten 100), anders het hoogste punt
  function teken(svg, reeksen, max) {
    const n = Math.max(...reeksen.map((r) => r.w.length), 2);
    const top = max || Math.max(1, ...reeksen.flatMap((r) => r.w.filter((x) => x != null))) * 1.15;
    const B = 240, H = 44;
    const x = (i) => (i / (n - 1)) * B;
    const y = (v) => H - 2 - (Math.min(v, top) / top) * (H - 4);
    svg.replaceChildren();
    for (const r of reeksen) {
      let d = '', vlak = '', begin = null, laatste = null;
      r.w.forEach((v, i) => {
        if (v == null) { if (begin !== null) { vlak += `L${x(laatste).toFixed(1)} ${H}Z`; } begin = null; return; }
        if (begin === null) { d += `M${x(i).toFixed(1)} ${y(v).toFixed(1)}`; vlak += `M${x(i).toFixed(1)} ${H}L${x(i).toFixed(1)} ${y(v).toFixed(1)}`; begin = i; }
        else { d += `L${x(i).toFixed(1)} ${y(v).toFixed(1)}`; vlak += `L${x(i).toFixed(1)} ${y(v).toFixed(1)}`; }
        laatste = i;
      });
      if (begin !== null) vlak += `L${x(laatste).toFixed(1)} ${H}Z`;
      const a = document.createElementNS(NS, 'path'); a.setAttribute('d', vlak); a.setAttribute('class', `tb-vlak ${r.klasse || ''}`);
      const l = document.createElementNS(NS, 'path'); l.setAttribute('d', d); l.setAttribute('class', `tb-lijn ${r.klasse || ''}`);
      svg.append(a, l);
    }
  }

  function tegel(sleutel, titel) {
    const waarde = el('b', 'tb-waarde'); const sub = el('div', 'klein tb-sub');
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 240 44'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'tb-graf');
    const tip = el('div', 'klein tb-tip', '24 uur geleden', el('span', '', 'nu'));
    const doos = el('div', 'kaart tb-tegel', el('div', 'tb-kop', el('span', 'klein', titel), waarde), svg, tip, sub);
    tegels[sleutel] = { doos, waarde, sub, svg, tip, reeksen: null, fmt: null };
    // hover: toon de waarde en het tijdstip bij de muis
    svg.addEventListener('mousemove', (e) => {
      const t = tegels[sleutel]; if (!t.reeksen || !hist) return;
      const r = svg.getBoundingClientRect();
      const i = Math.round(((e.clientX - r.left) / r.width) * (hist.t.length - 1));
      if (i < 0 || i >= hist.t.length) return;
      const w = t.reeksen.map((s) => (s.w[i] == null ? '–' : t.fmt(s.w[i]))).join(' · ');
      t.tip.replaceChildren(`${tijd(hist.t[i])}`, el('span', '', w));
    });
    svg.addEventListener('mouseleave', () => { const t = tegels[sleutel]; t.tip.replaceChildren('24 uur geleden', el('span', '', 'nu')); });
    return doos;
  }

  function zet(sleutel, waarde, sub, reeksen, max, fmt) {
    const t = tegels[sleutel]; if (!t) return;
    t.waarde.textContent = waarde; t.sub.textContent = sub;
    if (reeksen && hist) { t.reeksen = reeksen; t.fmt = fmt; teken(t.svg, reeksen, max); }
  }

  function werkTegels() {
    if (!live) return;
    const h = hist || {};
    const g = live.geheugen;
    zet('cpu', pct(live.cpu), `${live.kernen} kernen · belasting ${live.belasting.map((x) => getal(x)).join(' ')}`, h.cpu && [{ w: h.cpu }], 100, pct);
    zet('mem', `${maat(g.gebruikt)} van ${maat(g.totaal)}`, g.swap_totaal ? `wisselgeheugen ${maat(g.swap_gebruikt)} van ${maat(g.swap_totaal)}` : 'geen wisselgeheugen', h.mem && [{ w: h.mem }], 100, pct);
    zet('net', `↓ ${eenheid(live.net_in)}  ↑ ${eenheid(live.net_uit)}`, 'binnen ↓ en uit ↑, alle netwerkkaarten samen', h.net_in && [{ w: h.net_in }, { w: h.net_uit, klasse: 'twee' }], 0, eenheid);
    zet('io', `↓ ${eenheid(live.io_lees)}  ↑ ${eenheid(live.io_schrijf)}`, 'lezen ↓ en schrijven ↑, alle schijven samen', h.io_lees && [{ w: h.io_lees }, { w: h.io_schrijf, klasse: 'twee' }], 0, eenheid);
    if (live.gpu) {
      tegels.gpu.doos.hidden = false;
      const q = live.gpu;
      zet('gpu', pct(q.pct), [q.naam, q.mem_totaal ? `geheugen ${maat(q.mem_gebruikt)} van ${maat(q.mem_totaal)}` : '', q.temp != null ? `${q.temp} °C` : ''].filter(Boolean).join(' · '), h.gpu && [{ w: h.gpu }], 100, pct);
    } else tegels.gpu.doos.hidden = true;
    const s = live.sensoren || [];
    const overig = s.filter((x) => x.bron !== 'cpu').slice(0, 4).map((x) => `${x.label === x.chip || /^temp\d/.test(x.label) ? x.chip : x.label} ${x.waarde} °C`);
    zet('temp', live.temp == null ? '–' : `${live.temp} °C`, live.temp == null && !s.length ? 'geen sensoren gevonden' : ['processor', ...overig].join(' · '), h.temp && [{ w: h.temp }], 100, (v) => `${getal(v)} °C`);
  }

  // ---- lijsten ----
  let appsKaart, procKaart;   // worden in bouw() gemaakt: el bestaat pas als app.js geladen is

  const netto = (a) => (a.net_in == null ? -1 : a.net_in + a.net_uit);
  function werkApps() {
    const kern = (live && live.kernen) || 1;
    const k = sorteerApps.sleutel;
    const waarde = { cpu: (a) => a.cpu, mem: (a) => a.mem, net: netto };
    const kop = el('div', 'tb-lijstkop', el('b', '', 'Apps'), el('span', 'klein', apps ? `${apps.apps.length} actief` : 'laden…'));
    const lijst = apps && !apps.fout ? [...apps.apps].sort((x, y) => (k === 'app' ? x.app.localeCompare(y.app) : waarde[k](x) - waarde[k](y)) * sorteerApps.om || x.app.localeCompare(y.app)) : [];
    const rijen = !apps ? [] : apps.fout ? [el('div', 'klein tb-leeg', apps.fout)] : !lijst.length ? [el('div', 'klein tb-leeg', 'Er draait geen enkele app')] :
      lijst.flatMap((a) => {
        const rij = (x, naam, kind) => {
          const i = el('i'); i.style.width = `${Math.min(100, x.cpu / kern)}%`;
          const m = el('i'); m.style.width = x.mem_limiet ? `${Math.min(100, 100 * x.mem / x.mem_limiet)}%` : '0';
          return el('div', `tb-rij tb-app${kind ? ' tb-kind' : ''}`, el('span', 'tb-naam', naam, !kind && a.containers > 1 ? el('span', 'klein', ` ${a.containers} containers`) : ''),
            el('div', 'balk', i), el('span', 'tb-getal', pct(x.cpu)), el('div', 'balk', m), el('span', 'tb-getal', maat(x.mem)),
            el('span', 'tb-getal tb-net', x.net_in == null ? '–' : `↓ ${eenheid(x.net_in)}  ↑ ${eenheid(x.net_uit)}`));
        };
        const kids = a.containers > 1 ? [...(a.onderdelen || [])].sort((x, y) => (k === 'app' ? x.dienst.localeCompare(y.dienst) : waarde[k](x) - waarde[k](y)) * sorteerApps.om || x.dienst.localeCompare(y.dienst)) : [];
        return [rij(a, a.app, false), ...kids.map((c) => rij(c, c.dienst, true))];
      });
    const th = lijst.length ? [el('div', 'tb-rij tb-app tb-th', ...[['app', 'App', ''], ['cpu', 'CPU', ' tb-span'], ['mem', 'Geheugen', ' tb-span'], ['net', 'Netwerk', ' rechts']].map(([s, t, kl]) => {
      const b = el('button', `tb-sorteer${s === k ? ' on' : ''}${kl}`, t + (s === k ? (sorteerApps.om < 0 ? ' ↓' : ' ↑') : ''));
      b.type = 'button'; b.addEventListener('click', () => { sorteerApps = { sleutel: s, om: s === k ? -sorteerApps.om : (s === 'app' ? 1 : -1) }; werkApps(); });
      return b;
    }))] : [];
    appsKaart.replaceChildren(kop, ...th, ...rijen);
  }

  function werkProcessen() {
    const lijst = (live && live.processen) || [];
    const kolommen = [['naam', 'Proces'], ['gebruiker', 'Gebruiker'], ['pid', 'PID'], ['cpu', 'Processor'], ['geheugen', 'Geheugen']];
    const k = sorteer.sleutel;
    const rijen = [...lijst].sort((a, b) => (typeof a[k] === 'string' ? a[k].localeCompare(b[k]) : a[k] - b[k]) * sorteer.om || a.pid - b.pid);
    const kop = el('div', 'tb-lijstkop', el('b', '', 'Processen'), el('span', 'klein', `${lijst.length} processen`));
    const th = el('div', 'tb-rij tb-proc tb-th', ...kolommen.map(([s, t]) => {
      const b = el('button', `tb-sorteer${s === k ? ' on' : ''}${['pid', 'cpu', 'geheugen'].includes(s) ? ' rechts' : ''}`, t + (s === k ? (sorteer.om < 0 ? ' ↓' : ' ↑') : ''));
      b.type = 'button'; b.addEventListener('click', () => { sorteer = { sleutel: s, om: s === k ? -sorteer.om : (s === 'naam' || s === 'gebruiker' ? 1 : -1) }; werkProcessen(); });
      return b;
    }));
    const doos = el('div', 'tb-scroll', th, ...rijen.map((p) => el('div', 'tb-rij tb-proc', el('span', 'tb-naam', p.naam), el('span', 'klein tb-gebr', p.gebruiker), el('span', 'klein tb-getal', String(p.pid)),
      el('span', 'tb-getal', pct(p.cpu)), el('span', 'tb-getal', maat(p.geheugen)))));
    const oud = procKaart.querySelector('.tb-scroll'); const pos = oud ? oud.scrollTop : 0;
    procKaart.replaceChildren(kop, doos);
    doos.scrollTop = pos;
  }

  // ---- ophalen ----
  async function haal(pad) {
    const r = await fetch(`/api/taakbeheer${pad}`);
    if (r.status === 401) { location.replace('/login'); throw new Error('uit'); }
    if (!r.ok) throw new Error('mislukt');
    return r.json();
  }
  const actief = () => location.hash === '#taakbeheer' && !document.hidden;
  async function ververs() { if (!actief()) return; try { live = await haal(''); werkTegels(); werkProcessen(); } catch {} }
  async function verversGeschiedenis() { if (!actief()) return; try { hist = await haal('/geschiedenis'); werkTegels(); } catch {} }
  async function verversApps() { if (!actief()) return; try { apps = await haal('/containers'); werkApps(); } catch {} }

  function bouw() {
    const raster = el('div', 'tb-raster', tegel('cpu', 'Processor'), tegel('mem', 'Geheugen'), tegel('net', 'Netwerk'), tegel('io', 'Schijven'), tegel('gpu', 'Videokaart'), tegel('temp', 'Temperatuur'));
    tegels.gpu.doos.hidden = true;
    appsKaart = el('div', 'kaart tb-lijst'); procKaart = el('div', 'kaart tb-lijst');
    werkApps(); werkProcessen();
    return [raster, appsKaart, procKaart];
  }

  window.taakbeheerPagina = () => {
    if (!pagina) pagina = bouw();
    if (!timers) {
      timers = true;
      setInterval(ververs, 3000); setInterval(verversGeschiedenis, 60000); setInterval(verversApps, 5000);
      addEventListener('hashchange', () => { if (location.hash === '#taakbeheer') { ververs(); verversGeschiedenis(); verversApps(); } });
    }
    if (!eerste) { eerste = true; ververs(); verversGeschiedenis(); verversApps(); }
    return pagina;
  };
})();
