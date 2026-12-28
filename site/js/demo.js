// Two short, linear example paths. Nothing is read from the visitor's projects.
(() => {
  const root = document.getElementById('asset-demo');
  if (!root) return;

  const paths = [['wood', 'finish', 'crate', 'arena'], ['open', 'door', 'hall']];
  const files = {
    wood: ['Crate.png', 'Texture', 'wood ahsap doku sandik'],
    finish: ['M_Crate.mat', 'Material', 'wood ahsap malzeme materyal sandik', 'M_Crate.tres'],
    crate: ['Crate.prefab', 'Prefab', 'box sandik', 'Crate.tscn'],
    arena: ['Arena.unity', 'Scene', 'sahne', 'Arena.tscn'],
    open: ['Door_Open.wav', 'Audio', 'sound ses sesi kapi acilma acilis opening sfx'],
    door: ['Door.prefab', 'Prefab', 'kapi', 'Door.tscn'],
    hall: ['Hall.unity', 'Scene', 'sahne', 'Hall.tscn']
  };
  const order = paths.flat();
  let engine = 'Unity', selection = 'wood', mode = 'impact';
  const name = id => (engine === 'Godot' && files[id][3]) || files[id][0];
  const kind = id => engine === 'Godot' && files[id][1] === 'Prefab' ? 'Scene' : files[id][1];

  // Small monochrome samples drawn on the same grid so list and graph stay in sync.
  const box = '<path d="M4 12 24 2l20 10-20 10zM4 12v23l20 11V22m20-10v23L24 46M8 19l12 20m0-13L8 32m20-6 12 6m0-13L28 39"/>';
  const entry = '<path d="M9 43V9l22-5 8 5v34h-8V4M9 43l22-5M24 24v3M14 39V13l12-3"/>';
  const stage = figure => '<path d="M2 33 24 21l22 12-22 12zM2 33v-9l22-12 22 12v9M24 12v9M8 36l21-12m-9 19 21-13M8 30l21 12m-9-18 21 12"/>' +
    '<g transform="translate(12 8) scale(.5)" fill="var(--s2)" stroke-width="3">' + figure + '</g>';
  const drawings = {
    wood: '<rect x="5" y="5" width="38" height="38" rx="2"/><path d="M5 17h38M5 30h38M11 10h17m5 2h6M9 24q6-6 19-1t15-1M5 27q7-4 14-3M11 36h9m6 1h11"/>',
    finish: '<circle cx="24" cy="24" r="20"/><path d="M12 20a13 13 0 0 1 8-8M8 36q22 0 28-28M14 41l27-27M23 44l21-21M35 41l6-6"/>',
    crate: box, arena: stage(box), door: entry, hall: stage(entry),
    open: '<path d="M3 22v4m6-14v24m6-18v12m6-25v38m6-32v26m6-19v12m6-16v20m6-12v4"/>'
  };
  const icon = id => `<svg viewBox="0 0 48 48" aria-hidden="true">${drawings[id]}</svg>`;
  const toggle = (key, value, title) => `<button data-${key}="${value}">${title}</button>`;
  root.innerHTML = `
    <div class="ad-bar">
      <strong>Sample project</strong>
      <div class="ad-switch" role="group" aria-label="Game engine">
        ${toggle('engine', 'Unity', 'Unity')}${toggle('engine', 'Godot', 'Godot 4')}
      </div>
    </div>
    <div class="ad-work">
      <div class="ad-catalog">
        <label class="ad-filter">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
          <input type="search" id="demo-search" aria-label="Search sample assets" placeholder="Search assets…" autocomplete="off" maxlength="100">
          <span class="ad-count"></span>
        </label>
        <div class="ad-list" role="group" aria-label="Matching assets"></div>
      </div>
      <div class="ad-trace">
        <div class="ad-bar">
          <strong>References</strong>
          <div class="ad-switch" role="group" aria-label="Trace direction">
            ${toggle('mode', 'impact', 'Impact')}${toggle('mode', 'dependencies', 'Dependencies')}
          </div>
        </div>
        <div class="ad-chain" role="group" aria-label="Reference path"></div>
        <div class="ad-note" role="status"></div>
      </div>
    </div>`;
  const find = selector => root.querySelector(selector);
  const search = find('input'), list = find('.ad-list'), graph = find('.ad-chain');
  const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');

  function draw(changeFocus = false) {
    const route = paths.find(p => p.includes(selection));
    const index = route.indexOf(selection);
    const chain = mode === 'impact' ? route.slice(index) : route.slice(0, index + 1).reverse();
    const last = chain[chain.length - 1];
    for (const button of root.querySelectorAll('[data-engine], [data-mode], [data-id]')) {
      const {engine: e, mode: m, id} = button.dataset;
      button.setAttribute('aria-pressed', String(e === engine || m === mode || id === selection));
    }
    const active = list.querySelector('[aria-pressed=true]');
    if (active && list.scrollWidth > list.clientWidth) {
      const item = active.getBoundingClientRect(), viewport = list.getBoundingClientRect();
      if (item.left < viewport.left) list.scrollLeft += item.left - viewport.left;
      if (item.right > viewport.right) list.scrollLeft += item.right - viewport.right;
    }
    graph.innerHTML = chain.map(id => `<button data-node="${id}" aria-pressed="${id === selection}">
      ${icon(id)}<span>${name(id)}</span><small>${kind(id)}</small></button>`).join('');
    if (changeFocus) graph.firstElementChild.focus({preventScroll: true});
    const relation = mode === 'impact' ? 'is used by' : 'depends on';
    const through = chain.slice(1, -1).map(name);
    const summary = `${name(selection)} ${relation} ${name(last)}${through.length ? ' through ' + through.join(' and ') : ''}.`;
    const count = list.children.length;
    find('.ad-note').textContent = search.value.trim() ? `${count} ${count === 1 ? 'match' : 'matches'}. ${summary}` : summary;
  }

  function filter() {
    const words = fold(search.value.trim()).split(/\s+/);
    const ids = order.filter(id => {
      const text = fold([name(id), kind(id), files[id][2]].join(' '));
      return words.every(w => text.includes(w));
    });
    find('.ad-count').textContent = ids.length;
    list.innerHTML = ids.map(id => `<button data-id="${id}">${icon(id)}${name(id)}</button>`).join('');
    list.scrollLeft = 0;
    if (!ids.length) {
      graph.innerHTML = '<button class="ad-clear">Clear search</button>';
      find('.ad-note').textContent = 'No matches. Try “crate”, “door” or “scene”.';
      return;
    }
    if (!ids.includes(selection)) select(ids[0]);
    else draw();
  }

  function select(id, focus) {
    selection = id;
    const route = paths.find(p => p.includes(id));
    if (id === route[0]) mode = 'impact';
    if (id === route[route.length - 1]) mode = 'dependencies';
    draw(focus);
  }

  search.oninput = filter;
  root.addEventListener('click', event => {
    const b = event.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.engine) {
      engine = d.engine;
      filter();
      for (const button of root.querySelectorAll('[data-engine]')) button.setAttribute('aria-pressed', String(button.dataset.engine === engine));
    } else if (d.mode && d.mode !== mode) {
      mode = d.mode;
      const route = paths.find(p => p.includes(selection));
      if ((mode === 'dependencies' && selection === route[0]) || (mode === 'impact' && selection === route[route.length - 1])) {
        selection = mode === 'impact' ? route[0] : route[route.length - 1];
      }
      if (!find(`[data-id="${selection}"]`)) search.value = '';
      filter();
    } else if (d.node) {
      if (!find(`[data-id="${d.node}"]`)) {
        search.value = '';
        filter();
      }
      select(d.node, true);
    } else if (d.id) select(d.id);
    else if (b.classList.contains('ad-clear')) {
      search.value = '';
      filter();
      search.focus();
    }
  });
  filter();
})();
