// Home page deployment globe: each scenario is an exercise set in the context of a UN
// field mission. Choose one and its route is drawn there as a great-circle arc.
(async function () {
  'use strict';
  const { esc } = App;
  const el = document.getElementById('deploy-globe');
  const dock = document.getElementById('deploy-dock');
  const pick = document.getElementById('deploy-pick');
  const card = document.getElementById('agent-card');
  if (!el) return;
  const ATLAS = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/';
  const HQ = { id: 'hq', name: 'UN Headquarters, New York', lng: -73.97, lat: 40.75 };
  const START = [-2, 15];
  const W = 800;
  const H = 520;
  const RADIUS = 236;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const LABEL_FONT = '600 11.5px "Source Sans 3", system-ui, sans-serif';

  let S;
  let M;
  try {
    [S, M] = await Promise.all([App.loadScenarios(), App.loadMissions()]);
  } catch (err) {
    App.showError(dock, err);
    return;
  }
  const missionById = Object.fromEntries(M.missions.map((m) => [m.id, m]));
  // Each exercise sits at the duty station of its mission context (scene.context in the data).
  const dests = S.scenarios.map((s) => {
    const m = missionById[(s.scene || {}).context] || missionById[s.missionIds[0]];
    const loc = m.locations[0];
    return { id: s.id, scenario: s, mission: m, lng: loc.lng, lat: loc.lat, also: s.missionIds.filter((id) => id !== m.id).map((id) => missionById[id]).filter(Boolean) };
  });
  const byId = Object.fromEntries(dests.map((d) => [d.id, d]));
  const here = () => byId[Game.location()] || HQ;
  let sum = null;
  let selected = null;
  let flying = false;

  pick.innerHTML = `<option value="">Choose an exercise…</option>${dests.map((d) =>
    `<option value="${d.id}">${esc(d.scenario.title)} (${esc(d.mission.acronym)})</option>`).join('')}`;

  // ---------- globe ----------
  // One land shape, plus coastlines and borders as separate hairlines (coasts a little stronger).
  let land = null;
  let coast = null;
  let borders = null;
  try {
    if (!window.d3 || !window.topojson) throw new Error('no globe library');
    const atlas = await d3.json(`${ATLAS}countries-110m.json`);
    const shapes = atlas.objects.countries;
    land = topojson.merge(atlas, shapes.geometries);
    coast = topojson.mesh(atlas, shapes, (x, y) => x === y);
    borders = topojson.mesh(atlas, shapes, (x, y) => x !== y);
  } catch (err) {
    el.insertAdjacentHTML('afterbegin', `<div class="globe-message"><div><i class="bi bi-wifi-off fs-2" aria-hidden="true"></i>
      <p class="mb-0 mt-2">The globe could not load (are you offline?). Choose an exercise from the list.</p></div></div>`);
  }

  const projection = land ? d3.geoOrthographic().translate([W / 2, H / 2]).scale(RADIUS).clipAngle(90).precision(0.6) : null;
  const path = land ? d3.geoPath(projection) : null;
  const grid = land ? d3.geoGraticule10() : null;
  let svg = null;
  // Pins and labels keep a readable size when the globe is shown smaller (tablets and phones).
  let ui = 1;

  function center() {
    const [lambda, phi] = projection.rotate();
    return [-lambda, -phi];
  }
  function visible(lng, lat) {
    return d3.geoDistance([lng, lat], center()) < Math.PI / 2 - 0.04;
  }

  function build() {
    el.insertAdjacentHTML('afterbegin', `
      <svg class="globe-svg deploy-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="Globe of exercise locations. Drag to turn it.">
        <defs>
          <radialGradient id="d-air" r="50%"><stop offset="0" stop-color="#7f97e6" stop-opacity=".2"/><stop offset=".915" stop-color="#7f97e6" stop-opacity=".2"/><stop offset="1" stop-color="#7f97e6" stop-opacity="0"/></radialGradient>
          <radialGradient id="d-ocean" cx="42%" cy="38%" r="72%"><stop offset="0" stop-color="#1e3269"/><stop offset="1" stop-color="#111e46"/></radialGradient>
          <radialGradient id="d-shade" cx="34%" cy="30%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".06"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#050b22" stop-opacity=".3"/></radialGradient>
          <radialGradient id="d-glint" r="50%"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset=".35" stop-color="#bdf0e7" stop-opacity=".32"/><stop offset="1" stop-color="#bdf0e7" stop-opacity="0"/></radialGradient>
          <linearGradient id="d-trail-paint" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#8fdccf" stop-opacity=".1"/><stop offset="1" stop-color="#8fdccf"/></linearGradient>
        </defs>
        <circle class="d-air" cx="${W / 2}" cy="${H / 2}" r="${RADIUS * 1.09}" fill="url(#d-air)"/>
        <path class="d-ocean" fill="url(#d-ocean)"/>
        <path class="d-grid"/>
        <path class="d-land"/>
        <path class="d-borders"/>
        <path class="d-coast"/>
        <path class="d-shade" fill="url(#d-shade)"/>
        <path class="d-rim"/>
        <path class="d-route"/>
        <g class="d-hq" aria-hidden="true"><g class="d-mark"><rect x="-4" y="-4" width="8" height="8" transform="rotate(45)"/><text y="20" text-anchor="middle">UN Headquarters</text></g></g>
        <g class="d-pins">${dests.map((d) => `
          <g class="dest" data-id="${d.id}" role="button" tabindex="0" aria-label="${esc(`${d.scenario.title}. Mission context: ${d.mission.acronym}, ${d.mission.scope[0]}`)}">
            <g class="d-mark">
              <circle class="dest-hit" r="14"/><circle class="dest-pulse" r="6"/><circle class="dest-ring" r="10"/><circle class="dest-dot" r="5.5"/>
              <path class="dest-star" transform="scale(.8)" d="M0-4.2l1.2 2.5 2.8.4-2 1.9.5 2.7L0 2l-2.5 1.3.5-2.7-2-1.9 2.8-.4z"/>
              <g class="dest-label"><rect y="-35" height="22" rx="11"/><text y="-20" text-anchor="middle"></text></g>
            </g>
          </g>`).join('')}</g>
        <path class="d-trail" stroke="url(#d-trail-paint)"/>
        <g class="d-head" aria-hidden="true"><circle r="12" fill="url(#d-glint)"/><circle class="d-head-core" r="2.6"/></g>
        <g class="d-here" aria-hidden="true"><circle class="d-mark" r="10"/></g>
        <g class="dest-label d-callout" aria-hidden="true"><g class="d-mark"><rect y="-35" height="22" rx="11"/><text y="-20" text-anchor="middle"></text></g></g>
      </svg>`);
    svg = el.querySelector('svg');
  }

  // A point lng/lat lifted to height h (a fraction of the radius) above the surface, on screen.
  // It is hidden only when it is behind the globe itself.
  function lifted(rotate, lng, lat, h) {
    const [l, f] = rotate([lng, lat]).map((v) => (v * Math.PI) / 180);
    const x = Math.cos(f) * Math.sin(l);
    const y = Math.sin(f);
    const k = 1 + h;
    return { x: W / 2 + RADIUS * k * x, y: H / 2 - RADIUS * k * y, front: Math.cos(f) * Math.cos(l) > 0 || k * Math.hypot(x, y) > 1 };
  }

  // The great-circle route from a toward b, arched above the surface (higher for longer routes),
  // drawn as far as the fraction t of the way. Returns the path and its first and last points.
  function arc(a, b, t) {
    const interp = d3.geoInterpolate(a, b);
    const top = Math.min(0.3, 0.04 + d3.geoDistance(a, b) * 0.1);
    const rotate = d3.geoRotation(projection.rotate());
    const n = Math.max(2, Math.ceil(72 * t));
    let d = '';
    let pen = false;
    let first = null;
    let last = null;
    for (let i = 0; i <= n; i++) {
      const s = (t * i) / n;
      const [lng, lat] = interp(s);
      const q = lifted(rotate, lng, lat, top * Math.sin(Math.PI * s));
      if (!first) first = q;
      last = q;
      if (q.front) d += `${pen ? 'L' : 'M'}${q.x.toFixed(1)},${q.y.toFixed(1)}`;
      pen = q.front;
    }
    return { d, first, last };
  }

  // Draw everything for the current rotation. route: { a, b } while an exercise is selected;
  // trail: { a, b, t } while flying there.
  let route = null;
  let trail = null;
  function render() {
    if (!svg) return;
    const sphere = path({ type: 'Sphere' });
    ['.d-ocean', '.d-shade', '.d-rim'].forEach((k) => svg.querySelector(k).setAttribute('d', sphere));
    svg.querySelector('.d-grid').setAttribute('d', path(grid) || '');
    svg.querySelector('.d-land').setAttribute('d', path(land) || '');
    svg.querySelector('.d-coast').setAttribute('d', path(coast) || '');
    svg.querySelector('.d-borders').setAttribute('d', path(borders) || '');
    svg.querySelector('.d-route').setAttribute('d', route ? arc(route.a, route.b, 1).d : '');
    const line = svg.querySelector('.d-trail');
    const head = svg.querySelector('.d-head');
    if (trail) {
      const r = arc(trail.a, trail.b, trail.t);
      line.setAttribute('d', r.d);
      const paint = svg.querySelector('#d-trail-paint');
      paint.setAttribute('x1', r.first.x.toFixed(1));
      paint.setAttribute('y1', r.first.y.toFixed(1));
      paint.setAttribute('x2', r.last.x.toFixed(1));
      paint.setAttribute('y2', r.last.y.toFixed(1));
      head.setAttribute('transform', `translate(${r.last.x.toFixed(1)} ${r.last.y.toFixed(1)})`);
      head.style.display = r.last.front ? '' : 'none';
    } else {
      line.setAttribute('d', '');
      head.style.display = 'none';
    }
    const hq = svg.querySelector('.d-hq');
    const [hx, hy] = projection([HQ.lng, HQ.lat]);
    hq.setAttribute('transform', `translate(${hx.toFixed(1)} ${hy.toFixed(1)})`);
    hq.style.display = visible(HQ.lng, HQ.lat) ? '' : 'none';
    svg.querySelectorAll('.dest').forEach((g) => {
      const d = byId[g.dataset.id];
      const [x, y] = projection([d.lng, d.lat]);
      const on = visible(d.lng, d.lat);
      g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
      g.style.display = on ? '' : 'none';
      g.setAttribute('tabindex', on ? '0' : '-1');
    });
    // The selected pin's label sits in its own layer above the other pins, so neighbors never cover it.
    const callout = svg.querySelector('.d-callout');
    const sd = selected && byId[selected];
    if (sd && visible(sd.lng, sd.lat)) {
      const [x, y] = projection([sd.lng, sd.lat]);
      callout.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
      callout.style.display = 'inline';
    } else {
      callout.style.display = 'none';
    }
    // A thin ring marks where you are now (UN Headquarters, or the last exercise you flew to).
    const at = here();
    const ring = svg.querySelector('.d-here');
    const [rx, ry] = projection([at.lng, at.lat]);
    ring.setAttribute('transform', `translate(${rx.toFixed(1)} ${ry.toFixed(1)})`);
    ring.style.display = !trail && visible(at.lng, at.lat) ? '' : 'none';
  }

  // Scale pins and labels up when the globe is drawn smaller than its full size.
  function fit() {
    if (!svg || !el.clientWidth || !el.clientHeight) return;
    const shown = Math.min(el.clientWidth / W, el.clientHeight / H);
    const next = Math.round(Math.min(1.8, Math.max(1, 1 / shown)) * 100) / 100;
    if (next === ui) return;
    ui = next;
    svg.querySelectorAll('.d-mark').forEach((m) => m.setAttribute('transform', `scale(${ui})`));
  }

  const measure = document.createElement('canvas').getContext('2d');
  function setLabel(g, d) {
    const label = `${d.mission.acronym} · ${d.mission.scope[0].split(' (')[0]}`;
    g.querySelector('text').textContent = label;
    measure.font = LABEL_FONT;
    const w = Math.ceil(measure.measureText(label).width + label.length * 0.23 + 24);
    const rect = g.querySelector('rect');
    rect.setAttribute('x', -w / 2);
    rect.setAttribute('width', w);
  }

  function decorate() {
    if (!svg) return;
    const marked = questDest();
    svg.querySelectorAll('.dest').forEach((g) => {
      const d = byId[g.dataset.id];
      const medal = sum && sum.medals[d.id];
      g.setAttribute('class', `dest${medal ? ` is-done medal-${medal}` : ''}${selected === d.id ? ' is-selected' : ''}${marked === d.id ? ' is-next' : ''}`);
      setLabel(g.querySelector('.dest-label'), d);
    });
    if (selected) setLabel(svg.querySelector('.d-callout'), byId[selected]);
  }

  // The exercise the next quest points to gets a soft pulse.
  function questDest() {
    const q = sum && sum.next;
    if (!q) return null;
    if (q.id === 'decide') return (dests.find((d) => !sum.medals[d.id]) || {}).id || null;
    if (q.id === 'master') return (dests.find((d) => sum.medals[d.id] !== 'gold') || {}).id || null;
    return null;
  }

  // The angle equal to x (mod 360) that is nearest to ref, so the globe always turns the short way.
  const near = (x, ref) => ref + ((((x - ref) % 360) + 540) % 360 - 180);

  // Turn the globe to a point (shortest way round), then call done. tilt < 1 keeps the view nearer
  // the equator. A newer turn, or the user starting to drag, stops one still in progress.
  let turning = 0;
  function turnTo(lng, lat, done, { tilt = 0.7, ms = 600 } = {}) {
    const id = ++turning;
    const r0 = projection.rotate();
    const r1 = [near(-lng, r0[0]), -lat * tilt, 0];
    const span = Math.max(Math.abs(r1[0] - r0[0]), Math.abs(r1[1] - r0[1]));
    if (reduceMotion || span < 0.5) {
      projection.rotate(r1);
      render();
      if (done) done();
      return;
    }
    const time = Math.min(ms, 300 + span * 5);
    const rot = d3.interpolate(r0, r1);
    const start = performance.now();
    (function frame(now) {
      if (id !== turning) return;
      const t = Math.min(1, (now - start) / time);
      projection.rotate(rot(d3.easeCubicInOut(t)));
      render();
      if (t < 1) requestAnimationFrame(frame);
      else if (done) done();
    })(start);
  }

  // Where to look to show the route from a to b: from a little to one side of it, the side nearer
  // the South Pole, so the raised arc curves up the screen instead of pointing straight at the viewer.
  // Short hops are looked at almost head-on. s (0 to 1) slides the view along the route.
  const RAD = Math.PI / 180;
  const toXYZ = ([lng, lat]) => [Math.cos(lat * RAD) * Math.cos(lng * RAD), Math.cos(lat * RAD) * Math.sin(lng * RAD), Math.sin(lat * RAD)];
  function frameRoute(a, b, s = 0.5) {
    const [p, q] = [toXYZ(a), toXYZ(b)];
    const n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const len = Math.hypot(...n) || 1;
    const away = Math.min(20 * RAD, d3.geoDistance(a, b) * 0.3) * (n[2] > 0 ? -1 : 1);
    const m = toXYZ(d3.geoInterpolate(a, b)(s));
    const [x, y, z] = m.map((v, i) => Math.cos(away) * v + Math.sin(away) * (n[i] / len));
    return [Math.atan2(y, x) / RAD, Math.asin(Math.max(-1, Math.min(1, z))) / RAD];
  }

  // Fly from the current location to an exercise: the globe frames the route, the arc draws itself
  // from here to there, and the destination answers with a single ring before the exercise opens.
  function fly(dest) {
    if (flying) return;
    const from = here();
    const a = [from.lng, from.lat];
    const b = [dest.lng, dest.lat];
    const arrive = () => {
      Game.setLocation(dest.id);
      window.location.href = `scenarios.html?id=${dest.id}`;
    };
    if (!svg || reduceMotion || d3.geoDistance(a, b) < 1e-6) {
      arrive();
      return;
    }
    flying = true;
    svg.classList.add('is-flying');
    const dist = d3.geoDistance(a, b);
    // The view drifts gently along the route as it draws; on a very long route it follows the head.
    const drift = dist > 2.6 ? 0.9 : 0.12;
    const view = (e) => frameRoute(a, b, 0.5 + (e - 0.5) * drift);
    const duration = Math.round(Math.min(2000, 1000 + dist * 400));
    const pin = svg.querySelector(`.dest[data-id="${dest.id}"]`);
    turnTo(...view(0), () => {
      const start = performance.now();
      (function frame(now) {
        const t = Math.min(1, (now - start) / duration);
        const e = d3.easeCubicInOut(t);
        const [lng, lat] = view(e);
        projection.rotate([near(-lng, projection.rotate()[0]), -lat, 0]);
        trail = { a, b, t: e };
        render();
        if (t < 1) requestAnimationFrame(frame);
        else {
          svg.classList.add('is-landed');
          if (pin) pin.classList.add('is-arriving');
          setTimeout(arrive, 750);
        }
      })(start);
    }, { tilt: 1, ms: 700 });
  }

  // Coming back with the browser's Back button can restore the page mid-flight: reset it.
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted || !svg) return;
    flying = false;
    trail = null;
    svg.classList.remove('is-flying', 'is-landed');
    svg.querySelectorAll('.dest.is-arriving').forEach((g) => g.classList.remove('is-arriving'));
    select(null);
    refresh().catch(() => {});
  });

  // ---------- dock ----------
  function dockHome() {
    const set = Avatar.isSet();
    dock.innerHTML = `
      <div class="dock-icon" aria-hidden="true"><i class="bi bi-airplane"></i></div>
      <div class="flex-grow-1 min-w-0">
        <p class="eyebrow mb-0">How it works</p>
        <h2 class="h5 mb-1">Choose a mission context</h2>
        <p class="small text-muted-2 mb-0"><strong>1</strong> Create your avatar. <strong>2</strong> Choose an exercise on the globe. <strong>3</strong> Fly there and work through the field decision to earn a medal. All scenarios are fictional; the mission shows the kind of context they prepare you for.</p>
      </div>
      ${set ? (sum && sum.next ? Game.nextQuestHtml(sum) : '') : '<button type="button" class="btn btn-accent" data-agent-open><i class="bi bi-person-plus" aria-hidden="true"></i> Create your avatar</button>'}`;
  }

  function dockDest(d) {
    const s = d.scenario;
    const medal = sum && sum.medals[d.id];
    const done = App.Progress.get().completed[d.id];
    dock.innerHTML = `
      <div class="dock-icon" aria-hidden="true">${medal ? Scenes.medal(medal, 34) : '<i class="bi bi-geo-alt-fill"></i>'}</div>
      <div class="flex-grow-1 min-w-0">
        <p class="eyebrow mb-0">Exercise · ${esc(s.role)} · ${s.minutes} min</p>
        <h2 class="h5 mb-1">${esc(s.title)}</h2>
        <p class="small mb-1">${esc(s.summary)}</p>
        <p class="small text-muted-2 mb-0"><i class="bi bi-globe-americas" aria-hidden="true"></i> Mission context: <strong>${esc(d.mission.acronym)}</strong>, ${esc(d.mission.scope[0])}${d.also.length ? `. Also relevant to ${d.also.map((m) => esc(m.acronym)).join(', ')}` : ''}. The scenario itself is fictional.</p>
      </div>
      <div class="d-flex flex-wrap align-items-center gap-2">
        ${done ? Game.starsHtml(Game.stars(Game.overall(done.scores))) : `<span class="xp-avail">Up to +${Game.potential(s)} XP</span>`}
        <button type="button" class="btn btn-accent" id="deploy-go"><i class="bi bi-airplane" aria-hidden="true"></i> Fly there</button>
      </div>`;
    document.getElementById('deploy-go').addEventListener('click', () => fly(d));
  }

  function select(id, focusDock) {
    selected = id || null;
    pick.value = selected || '';
    decorate();
    if (!selected) {
      route = null;
      render();
      dockHome();
      return;
    }
    const d = byId[selected];
    const from = here();
    const a = [from.lng, from.lat];
    const b = [d.lng, d.lat];
    route = svg && d3.geoDistance(a, b) > 1e-6 ? { a, b } : null;
    dockDest(d);
    // Turn the globe to show the whole route, seen from one side so that its arc reads clearly.
    if (svg && route) turnTo(...frameRoute(a, b), null, { tilt: 1 });
    else if (svg && !visible(d.lng, d.lat)) turnTo(d.lng, d.lat);
    else render();
    if (focusDock) document.getElementById('deploy-go').focus();
  }

  // ---------- wiring ----------
  if (land) {
    build();
    const start = byId[Game.location()];
    projection.rotate(start ? [-start.lng, -start.lat * 0.7, 0] : [-START[0], -START[1], 0]);
    fit();
    render();
    if (window.ResizeObserver) new ResizeObserver(fit).observe(el);
    // Labels are sized by measuring their text, so size them again once the web font has loaded.
    if (document.fonts) document.fonts.ready.then(() => decorate()).catch(() => {});
    d3.select(svg).call(d3.drag()
      .filter((event) => !event.button && !event.target.closest('.dest'))
      .on('start', () => {
        if (!flying) turning++;
      })
      .on('drag', (event) => {
        if (flying) return;
        const [lambda, phi] = projection.rotate();
        const k = 75 / projection.scale();
        projection.rotate([lambda + event.dx * k * (W / el.clientWidth), Math.max(-80, Math.min(80, phi - event.dy * k * (W / el.clientWidth))), 0]);
        render();
      }));
    svg.addEventListener('click', (e) => {
      const g = e.target.closest('.dest');
      if (g && !flying) select(g.dataset.id, false);
    });
    svg.addEventListener('keydown', (e) => {
      const g = e.target.closest('.dest');
      if (g && !flying && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        select(g.dataset.id, true);
      }
    });
  }
  pick.addEventListener('change', () => select(pick.value, false));

  function drawAgent() {
    if (!card) return;
    const name = String(App.Profile.get().name || '').trim();
    card.innerHTML = `
      <span class="agent-mini">${Avatar.svg(Avatar.get(), { view: 'head', title: 'Your avatar' })}</span>
      <div class="me-1">
        <div class="fw-bold">${esc(name || 'Your avatar')}</div>
        <div class="small text-muted-2">${sum ? `Level ${sum.level.number} · ${esc(sum.level.title)} · ${sum.counts.medals} of ${S.scenarios.length} medals` : ''}</div>
      </div>
      <button type="button" class="btn btn-accent btn-sm text-nowrap" data-agent-open>${Avatar.isSet() ? 'Customize' : 'Create avatar'}</button>`;
  }

  async function refresh() {
    sum = await Game.summary();
    drawAgent();
    decorate();
    if (selected) dockDest(byId[selected]);
    else dockHome();
  }
  await refresh();
  document.addEventListener('game:change', () => refresh().catch(() => {}));
  document.addEventListener('avatar:change', () => refresh().catch(() => {}));
})();
