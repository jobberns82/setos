// Updates: setOS zelf bijwerken vanuit de nieuwste release op GitHub.
// Gebruikt el, knop, veld, venster uit app.js. Alleen updatesPagina en haalUpdates zijn van buiten te gebruiken.
(() => {
  let data = null;
  let bezig = null;   // { nieuw } zodra het bijwerken is gestart
  let fout = null;
  const SV = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;

  async function post(pad, gegevens) {
    const r = await fetch(`/api/updates/${pad}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(gegevens) });
    if (r.status === 401) return location.replace('/login');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.fout || 'Dat is niet gelukt');
    return d;
  }
  async function haalUpdates() {
    try {
      const r = await fetch('/api/updates/setos');
      if (r.status === 401) return location.replace('/login');
      data = await r.json();
    } catch { data = { fout: 'Geen verbinding met de server' }; }
    if (location.hash === '#updates' && !document.querySelector('dialog')) window.teken();
  }
  async function controleer() {
    fout = null;
    try { data = await post('controleer', {}); } catch (e) { fout = e.message; }
    window.teken();
  }
  // Na het installeren herstart setOS; wacht tot de nieuwe versie antwoordt en laad de pagina opnieuw.
  function wachtOpNieuw(nieuw) {
    const loop = async () => {
      try {
        const r = await fetch('/api/versie', { cache: 'no-store' });
        if (r.ok && (await r.json()).versie === nieuw) return location.reload();
      } catch { /* de dienst herstart */ }
      setTimeout(loop, 2000);
    };
    setTimeout(loop, 3000);
  }
  function bijwerken() {
    venster(`setOS ${data.nieuwste} installeren`, [
      el('p', 'klein', 'setOS haalt het pakket op, controleert de controlesom en installeert het. Daarna herstart setOS even. Je bestanden, shares, apps en instellingen blijven staan.'),
      veld('wachtwoord', 'password', 'Je wachtwoord'),
    ], { tekst: 'Bijwerken', doe: async (g) => { const d = await post('installeer', { wachtwoord: g.wachtwoord }); bezig = { nieuw: d.nieuw }; wachtOpNieuw(d.nieuw); } });
  }

  function updatesPagina() {
    if (!data) { haalUpdates(); return [el('div', 'kaart', el('div', 'klein', 'Laden…'))]; }
    const kop = el('div', 'ct-bar', el('div', 'ct-barinfo', el('b', '', 'setOS'), el('span', 'klein', `versie ${data.huidig}`)));
    const acties = el('div', 'ct-acties');
    const verse = el('button', 'ib'); verse.type = 'button'; verse.title = 'Nu controleren'; verse.setAttribute('aria-label', 'Nu controleren'); verse.innerHTML = SV('<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>');
    verse.addEventListener('click', controleer); verse.disabled = !!bezig;
    acties.append(verse); kop.append(acties);
    const inhoud = [];
    if (bezig) inhoud.push(el('div', 'upd-regel', `setOS ${bezig.nieuw} wordt geïnstalleerd en herstart. Deze pagina laadt zelf opnieuw.`));
    else if (fout || data.fout) inhoud.push(el('div', 'upd-regel waarschuw', fout || data.fout));
    else if (data.beschikbaar) {
      const b = el('button', 'knop', `Bijwerken naar ${data.nieuwste}`); b.type = 'button'; b.addEventListener('click', bijwerken);
      inhoud.push(el('div', 'upd-regel', el('span', '', `Er is een nieuwe versie: ${data.nieuwste}`), b));
      if (data.notities) inhoud.push(el('pre', 'upd-notities', data.notities));
    } else inhoud.push(el('div', 'upd-regel', `setOS is actueel (${data.huidig}).`));
    return [el('div', 'kaart ctlijst', kop, ...inhoud)];
  }
  window.updatesPagina = updatesPagina;
  window.haalUpdates = haalUpdates;
})();
