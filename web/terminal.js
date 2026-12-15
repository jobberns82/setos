// Terminal: een gewone inlogprompt op de server (eerst gebruiker, dan wachtwoord). Gebruikt el, knop uit app.js en laadXterm uit apps.js.
// De kaart wordt één keer gebouwd en blijft bestaan, zodat de sessie doorloopt als je even naar een andere pagina gaat.
(() => {
  let kaart = null, vak = null, staat = null, opnieuw = null;
  let t = null, fit = null, ws = null, geopend = false;

  function verbind() {
    if (ws && ws.readyState <= 1) return;
    t.reset(); staat.textContent = 'Verbinden…'; opnieuw.hidden = true;
    const w = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/terminal?c=${t.cols}&r=${t.rows}`);
    ws = w; w.binaryType = 'arraybuffer';
    const stuur = (o) => { if (w.readyState === 1) w.send(JSON.stringify(o)); };
    let verbonden = false;
    w.onopen = () => { verbonden = true; staat.textContent = 'Verbonden'; stuur({ t: 'r', c: t.cols, r: t.rows }); t.focus(); };
    w.onmessage = (m) => t.write(new Uint8Array(m.data));
    w.onclose = () => { if (ws !== w) return; staat.textContent = verbonden ? 'Sessie beëindigd' : 'Kon geen verbinding maken'; opnieuw.hidden = false; };
    w.stuur = stuur;
  }

  async function open() {
    try { await window.laadXterm(); } catch (e) { staat.textContent = e.message; return; }
    t = new XTerm.Terminal({ cursorBlink: true, fontSize: 13, fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace', theme: { background: '#0f1b2e', foreground: '#d6deea' }, scrollback: 5000 });
    fit = new XTerm.FitAddon(); t.loadAddon(fit); t.open(vak);
    try { fit.fit(); } catch { /* nog niet zichtbaar */ }
    t.onData((x) => { if (ws && ws.stuur) ws.stuur({ t: 'i', d: x }); });
    t.onResize(({ cols, rows }) => { if (ws && ws.stuur) ws.stuur({ t: 'r', c: cols, r: rows }); });
    new ResizeObserver(() => { try { fit.fit(); } catch { /* nog niet zichtbaar */ } }).observe(vak);
    geopend = true; verbind();
  }

  function bouw() {
    vak = el('div', 'termvak termpagina'); staat = el('span', 'klein', 'Laden…');
    opnieuw = knop('Opnieuw verbinden', 'knop licht', verbind); opnieuw.hidden = true;
    kaart = el('div', 'kaart term-kaart', el('div', 'term-bar', staat, opnieuw), vak);
  }

  window.terminalPagina = () => {
    if (!kaart) bouw();
    requestAnimationFrame(() => {
      if (!geopend) { geopend = 'bezig'; open(); return; }
      if (t) { try { fit.fit(); } catch { /* nog niet zichtbaar */ } t.focus(); }
    });
    return [kaart];
  };
})();
