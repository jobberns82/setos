// Instellingen: servernaam, tijdzone en je eigen wachtwoord. Gebruikt el, knop, veld, metLabel uit app.js.
// De pagina wordt één keer gebouwd en blijft staan, zodat wat je typt bij het verversen niet verdwijnt.
(() => {
  let kaarten = null;

  async function post(actie, gegevens) {
    const r = await fetch(`/api/instellingen/${actie}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(gegevens) });
    if (r.status === 401) return location.replace('/login');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.fout || 'Dat is niet gelukt');
  }

  // Eén kaart: kop, uitleg, velden, een knop en een regel voor het resultaat
  function kaart(titel, uitleg, velden, tekst, doe) {
    const uit = el('span', 'klein'); const ok = knop(tekst, 'knop', async () => {
      ok.disabled = true; uit.className = 'klein'; uit.textContent = '';
      try { await doe(); uit.textContent = 'Opgeslagen'; } catch (e) { uit.className = 'fout'; uit.textContent = e.message; }
      ok.disabled = false;
    });
    return el('div', 'kaart in-kaart', el('b', '', titel), el('p', 'klein', uitleg), ...velden, el('div', 'in-actie', ok, uit));
  }

  function bouw() {
    const naam = veld('servernaam', 'text', 'bijvoorbeeld thuisserver'); naam.autocapitalize = 'none'; naam.maxLength = 63; naam.autocomplete = 'off';
    const zone = el('select'); zone.name = 'tijdzone'; zone.setAttribute('aria-label', 'Tijdzone');
    const huidig = veld('huidig', 'password', 'Huidig wachtwoord'); huidig.autocomplete = 'current-password';
    const nieuw = veld('nieuw', 'password', 'Nieuw wachtwoord'); nieuw.autocomplete = 'new-password';
    const herhaal = veld('herhaal', 'password', 'Nieuw wachtwoord nog eens'); herhaal.autocomplete = 'new-password';
    for (const i of [naam, huidig, nieuw, herhaal]) i.placeholder = '';
    const k1 = kaart('Servernaam', 'De naam van deze server op het netwerk. Kleine letters, cijfers en -.', [metLabel('Naam', naam)], 'Opslaan',
      () => post('servernaam', { servernaam: naam.value }));
    const k2 = kaart('Tijdzone', 'Bepaalt de tijden in logs en bij geplande taken.', [metLabel('Tijdzone', zone)], 'Opslaan',
      () => post('tijdzone', { tijdzone: zone.value }));
    const k3 = kaart('Mijn wachtwoord', 'Het wachtwoord van de gebruiker waarmee je nu bent ingelogd. Het geldt ook voor de netwerkmappen.',
      [metLabel('Huidig wachtwoord', huidig), metLabel('Nieuw wachtwoord (minstens 8 tekens)', nieuw), metLabel('Nieuw wachtwoord nog eens', herhaal)], 'Wachtwoord wijzigen',
      async () => {
        if (nieuw.value !== herhaal.value) throw new Error('De twee nieuwe wachtwoorden zijn niet gelijk');
        await post('wachtwoord', { huidig: huidig.value, nieuw: nieuw.value });
        huidig.value = nieuw.value = herhaal.value = '';
      });
    fetch('/api/instellingen').then((r) => r.json()).then((d) => {
      naam.value = d.servernaam || '';
      zone.replaceChildren(...(d.tijdzones || []).map((z) => { const o = el('option', '', z); o.value = z; o.selected = z === d.tijdzone; return o; }));
    }).catch(() => {});
    return [k1, k2, k3];
  }

  window.instellingenPagina = () => kaarten || (kaarten = bouw());
})();
