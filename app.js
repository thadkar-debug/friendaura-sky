/* ==========================================================================
   AURA SKY — Interactive Residence Explorer Controller
   Connects:
     1. Satellite Map View (landmarks, routes, tower trigger)
     2. Full Building View (10 floors, red booked overlays, directory)
     3. 3D Floor Plan (7 room overlays, direct Living Room -> 360°)
     4. WebGL 360° HDRI Viewer (native .hdr + LDR + drag-and-drop)
     + Video 1 & Video 2 Transition Engine with smooth cinematic fallback
   ========================================================================== */

(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const STAGE_ORDER = ['map', 'building', 'floorplan', 'hdri'];
  const ASPECT = 16 / 9;

  const state = {
    stage: 'map',
    selectedFloor: FLOORS.find((f) => !f.booked) || FLOORS[0], // defaults to F9 (first available)
    selectedRoom: ROOMS[0], // Living Room
    selectedLandmark: null,
    showRoutes: true,
    floorFilter: 'all',
    hoveredFloor: null,
    isTransitioning: false,
    demoDomeActive: new Set(),

    // Attached/discovered media URLs
    videos: {
      video1: { url: null, name: null, source: null },
      video2: { url: null, name: null, source: null }
    },
    hdris: {} // roomId -> { file?: File, url?: string, name: string, source: 'upload'|'disk' }
  };

  let viewer = null;
  let simRafId = null;
  let activeTransitionResolve = null;

  // Helpers
  const $ = (id) => document.getElementById(id);
  const svgEl = (tag, attrs = {}) => {
    const el = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
  };

  let toastTimer = null;
  function showToast(msg, duration = 2800) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
  }

  /* ========================================================================
     LOCKED 16:9 STAGE FRAME SIZING
     Keeps images, SVG polygons, and HTML pins pixel-locked at any ratio.
     ======================================================================== */
  function layoutStageFrames() {
    document.querySelectorAll('.stage-canvas-host').forEach((host) => {
      const frame = host.querySelector('.stage-media-frame');
      if (!frame) return;
      const cw = host.clientWidth || window.innerWidth;
      const ch = host.clientHeight || window.innerHeight;
      const fit = host.dataset.fit || 'contain';

      let fw, fh;
      const ratio = cw / ch;
      const near16x9 = Math.abs(ratio - ASPECT) < 0.22;
      if (fit === 'cover' || near16x9) {
        if (ratio > ASPECT) {
          fw = cw;
          fh = cw / ASPECT;
        } else {
          fh = ch;
          fw = ch * ASPECT;
        }
      } else {
        if (ratio > ASPECT) {
          fh = ch;
          fw = ch * ASPECT;
        } else {
          fw = cw;
          fh = cw / ASPECT;
        }
      }

      frame.style.width = `${Math.round(fw)}px`;
      frame.style.height = `${Math.round(fh)}px`;
    });
  }

  /* ========================================================================
     STAGE NAVIGATION
     ======================================================================== */
  function setStage(target) {
    if (!STAGE_ORDER.includes(target)) return;
    state.stage = target;
    $('app').dataset.stage = target;

    document.querySelectorAll('.stage').forEach((s) => {
      s.classList.toggle('active', s.id === `stage-${target}`);
    });
    document.querySelectorAll('.stage-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.goto === target);
    });

    if (target !== 'building') {
      $('floor-tooltip').classList.add('hidden');
    }

    if (target === 'floorplan') {
      syncFloorContext();
    }

    if (target === 'hdri') {
      if (!viewer) {
        viewer = new HDRIViewer($('hdri-canvas'));
      }
      viewer.start();
      viewer.resize();
      openRoomInHDRI(state.selectedRoom.id);
    } else if (viewer) {
      viewer.stop();
    }

    layoutStageFrames();
  }

  /* ========================================================================
     STAGE 1: SATELLITE MAP
     ======================================================================== */
  function initMapStage() {
    const svg = $('map-overlay');
    const markers = $('map-markers');
    svg.innerHTML = '';
    markers.innerHTML = '';

    // Route connector lines
    const routesGroup = svgEl('g', { id: 'map-routes-group' });
    MAP_LANDMARKS.forEach((lm) => {
      if (!lm.routeTo) return;
      const midX = (lm.x + lm.routeTo.x) / 2;
      const midY = (lm.y + lm.routeTo.y) / 2;
      const d = `M ${lm.x} ${lm.y} Q ${midX} ${midY - 22} ${lm.routeTo.x} ${lm.routeTo.y}`;
      const line = svgEl('path', {
        d,
        class: 'map-route-line',
        'data-landmark': lm.id
      });
      routesGroup.appendChild(line);
    });
    svg.appendChild(routesGroup);

    // Outer dashed site halo
    svg.appendChild(svgEl('polygon', {
      points: PROJECT_SITE.haloPolygon,
      fill: 'rgba(215, 178, 109, 0.08)',
      stroke: 'rgba(215, 178, 109, 0.55)',
      'stroke-width': 2,
      'stroke-dasharray': '10 6',
      'pointer-events': 'none'
    }));

    // Pulsing concentric locator rings centered on Aura Sky tower
    for (let i = 0; i < 2; i++) {
      const ring = svgEl('circle', {
        cx: PROJECT_SITE.center.x,
        cy: PROJECT_SITE.center.y,
        r: 52,
        class: 'project-pulse-ring'
      });
      ring.style.animationDelay = `${i * 1.2}s`;
      svg.appendChild(ring);
    }

    // Highlighted clickable project footprint
    const parcel = svgEl('polygon', {
      points: PROJECT_SITE.parcelPolygon,
      class: 'map-parcel',
      id: 'map-project-parcel',
      role: 'button',
      tabindex: '0',
      'aria-label': 'Aura Sky Building Project — Click to fly in and select floors'
    });
    parcel.addEventListener('click', enterBuildingWithVideo1);
    parcel.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        enterBuildingWithVideo1();
      }
    });
    svg.appendChild(parcel);

    // Primary Aura Sky Beacon Pin
    const projectPin = document.createElement('button');
    projectPin.type = 'button';
    projectPin.className = 'map-pin type-project';
    projectPin.id = 'pin-aura-sky';
    projectPin.style.left = `${(PROJECT_SITE.center.x / 1920) * 100}%`;
    projectPin.style.top = `${((PROJECT_SITE.center.y - 44) / 1080) * 100}%`;
    projectPin.innerHTML = `
      <span class="pin-icon" aria-hidden="true">▲</span>
      <span class="pin-text">
        <span class="pin-title">AURA SKY</span>
        <span class="pin-sub">Click to Explore Tower →</span>
      </span>
    `;
    projectPin.addEventListener('click', enterBuildingWithVideo1);
    markers.appendChild(projectPin);

    // Corridor labels (e.g. Elevated Metro Line)
    CORRIDOR_LABELS.forEach((lbl) => {
      const el = document.createElement('div');
      el.className = 'map-corridor-label';
      el.textContent = lbl.text;
      el.style.left = `${(lbl.x / 1920) * 100}%`;
      el.style.top = `${(lbl.y / 1080) * 100}%`;
      markers.appendChild(el);
    });

    // Landmark pins & highway shield
    MAP_LANDMARKS.forEach((lm) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.left = `${(lm.x / 1920) * 100}%`;
      btn.style.top = `${(lm.y / 1080) * 100}%`;
      btn.dataset.landmarkId = lm.id;

      if (lm.isRoadLabel) {
        btn.className = 'map-road-label';
        btn.textContent = lm.title;
      } else {
        btn.className = `map-pin type-${lm.type}`;
        btn.innerHTML = `
          <span class="pin-icon" aria-hidden="true">${lm.icon}</span>
          <span class="pin-text">
            <span>${lm.title}</span>
            <span class="pin-sub">${lm.subtitle}</span>
          </span>
        `;
      }

      btn.addEventListener('click', () => selectLandmark(lm));
      markers.appendChild(btn);
    });

    // Available count in hero meta
    const avail = FLOORS.filter((f) => !f.booked).length;
    $('map-available-count').textContent = avail;

    // Hero CTA & Route Toggle
    $('btn-enter-building').addEventListener('click', enterBuildingWithVideo1);
    $('btn-toggle-routes').addEventListener('click', (e) => {
      state.showRoutes = !state.showRoutes;
      e.currentTarget.setAttribute('aria-pressed', String(state.showRoutes));
      $('map-overlay').classList.toggle('routes-hidden', !state.showRoutes);
    });
    $('btn-close-landmark').addEventListener('click', () => selectLandmark(null));
  }

  function selectLandmark(lm) {
    state.selectedLandmark = lm;
    const card = $('landmark-card');
    document.querySelectorAll('#map-markers [data-landmark-id]').forEach((el) => {
      el.classList.toggle('selected', lm && el.dataset.landmarkId === lm.id);
    });
    document.querySelectorAll('.map-route-line').forEach((line) => {
      line.classList.toggle('active-route', lm && line.dataset.landmark === lm.id);
    });

    if (!lm) {
      card.classList.add('hidden');
      return;
    }

    $('landmark-tag').textContent = lm.tag;
    $('landmark-title').textContent = lm.title;
    $('landmark-meta').textContent = lm.subtitle;
    $('landmark-desc').textContent = lm.desc;
    card.classList.remove('hidden');
  }

  /* ========================================================================
     STAGE 2: FULL BUILDING VIEW & FLOOR SELECTOR
     ======================================================================== */
  function initBuildingStage() {
    const svg = $('building-overlay');
    svg.innerHTML = '';

    // Diagonal crimson architectural hatch pattern for BOOKED floors
    const defs = svgEl('defs');
    const pattern = svgEl('pattern', {
      id: 'booked-hatch',
      width: '14',
      height: '14',
      patternUnits: 'userSpaceOnUse',
      patternTransform: 'rotate(45)'
    });
    pattern.appendChild(svgEl('rect', { width: '14', height: '14', fill: 'rgba(220, 38, 38, 0.36)' }));
    pattern.appendChild(svgEl('line', {
      x1: '0', y1: '0', x2: '0', y2: '14',
      stroke: 'rgba(255, 110, 110, 0.42)',
      'stroke-width': '3'
    }));
    defs.appendChild(pattern);
    svg.appendChild(defs);

    const availCount = FLOORS.filter((f) => !f.booked).length;
    const bookedCount = FLOORS.length - availCount;
    $('legend-available-count').textContent = availCount;
    $('legend-booked-count').textContent = bookedCount;

    const polyGroup = svgEl('g', { id: 'building-polys' });
    const labelGroup = svgEl('g', { id: 'building-labels' });

    FLOORS.forEach((f) => {
      const poly = svgEl('polygon', {
        points: f.geometry.points,
        class: `floor-poly ${f.booked ? 'booked' : 'available'}`,
        'data-floor': f.floor,
        role: 'button',
        tabindex: '0',
        'aria-label': `Floor ${f.floor}, ${f.booked ? 'Booked' : 'Available'}, ${f.config}, ${f.area}`
      });

      poly.addEventListener('mouseenter', (e) => {
        highlightFloor(f.floor);
        updateFloorTooltip(f, e);
      });
      poly.addEventListener('mousemove', (e) => updateFloorTooltip(f, e));
      poly.addEventListener('mouseleave', () => {
        highlightFloor(null);
        $('floor-tooltip').classList.add('hidden');
      });
      poly.addEventListener('click', () => enterFloorWithVideo2(f));
      poly.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          enterFloorWithVideo2(f);
        }
      });
      polyGroup.appendChild(poly);

      // Subtle architectural center corner spine line
      polyGroup.appendChild(svgEl('line', {
        x1: f.geometry.spine.x1,
        y1: f.geometry.spine.y1,
        x2: f.geometry.spine.x2,
        y2: f.geometry.spine.y2,
        stroke: f.booked ? 'rgba(255,190,190,0.4)' : 'rgba(255,255,255,0.22)',
        'stroke-width': 1.2,
        'pointer-events': 'none'
      }));

      // Left-side Floor Tag pill (e.g. F10, F9...)
      const lx = f.geometry.labelAnchor.x - 42;
      const ly = f.geometry.labelAnchor.y;
      labelGroup.appendChild(svgEl('rect', {
        x: lx - 28,
        y: ly - 15,
        width: 56,
        height: 30,
        rx: 15,
        fill: f.booked ? 'rgba(185, 28, 28, 0.92)' : 'rgba(15, 20, 28, 0.84)',
        stroke: f.booked ? 'rgba(255, 160, 160, 0.7)' : 'rgba(255, 255, 255, 0.25)',
        'stroke-width': 1.4,
        class: 'floor-tag-pill',
        'data-floor-tag': f.floor
      }));
      const txt = svgEl('text', {
        x: lx,
        y: ly + 5.5,
        'text-anchor': 'middle',
        class: 'floor-tag-text',
        'data-floor-tag': f.floor
      });
      txt.textContent = `F${f.floor}`;
      labelGroup.appendChild(txt);
    });

    svg.appendChild(polyGroup);
    svg.appendChild(labelGroup);

    renderFloorDirectory();

    // Filters
    document.querySelectorAll('.filter-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.floorFilter = tab.dataset.filter;
        document.querySelectorAll('.filter-tab').forEach((t) => {
          const isActive = t === tab;
          t.classList.toggle('active', isActive);
          t.setAttribute('aria-selected', String(isActive));
        });
        renderFloorDirectory();
        applyFloorPolyFilter();
      });
    });

    $('btn-toggle-dir').addEventListener('click', () => {
      document.querySelector('.floor-directory').classList.toggle('collapsed');
    });

    $('btn-back-to-map').addEventListener('click', () => setStage('map'));
  }

  function renderFloorDirectory() {
    const list = $('floor-list');
    list.innerHTML = '';

    const filtered = FLOORS.filter((f) => {
      if (state.floorFilter === 'available') return !f.booked;
      if (state.floorFilter === 'booked') return f.booked;
      return true;
    });

    filtered.forEach((f) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `floor-row ${f.booked ? 'is-booked' : 'is-available'}`;
      row.dataset.floor = f.floor;
      row.setAttribute('role', 'listitem');
      row.innerHTML = `
        <span class="floor-row-num">${f.floor}</span>
        <span class="floor-row-info">
          <span class="floor-row-unit">${f.unit} · Floor ${f.floor}</span>
          <span class="floor-row-meta">${f.area} · ${f.config.replace(' + Balcony', '')}</span>
        </span>
        <span class="floor-row-right">
          <span class="status-badge ${f.booked ? 'booked' : 'available'}">${f.booked ? 'Booked' : 'Open'}</span>
          <span class="floor-row-price">${f.price}</span>
        </span>
      `;
      row.addEventListener('mouseenter', () => highlightFloor(f.floor));
      row.addEventListener('mouseleave', () => highlightFloor(null));
      row.addEventListener('click', () => enterFloorWithVideo2(f));
      list.appendChild(row);
    });
  }

  function applyFloorPolyFilter() {
    document.querySelectorAll('.floor-poly').forEach((poly) => {
      const fl = FLOORS.find((x) => x.floor === Number(poly.dataset.floor));
      if (!fl) return;
      const hidden = (state.floorFilter === 'available' && fl.booked)
        || (state.floorFilter === 'booked' && !fl.booked);
      poly.classList.toggle('dimmed', hidden);
    });
  }

  function highlightFloor(floorNum) {
    state.hoveredFloor = floorNum;
    document.querySelectorAll('.floor-poly').forEach((p) => {
      p.classList.toggle('hovered', floorNum !== null && Number(p.dataset.floor) === floorNum);
    });
    document.querySelectorAll('.floor-row').forEach((r) => {
      r.classList.toggle('hovered', floorNum !== null && Number(r.dataset.floor) === floorNum);
    });
  }

  function updateFloorTooltip(f, e) {
    const tt = $('floor-tooltip');
    $('tt-floor-name').textContent = `Floor ${f.floor}`;
    const badge = $('tt-status-badge');
    badge.className = `status-badge ${f.booked ? 'booked' : 'available'}`;
    badge.textContent = f.booked ? 'Booked' : 'Available';
    $('tt-unit').textContent = `Unit ${f.unit}`;
    $('tt-config').textContent = f.config;
    $('tt-area').textContent = f.area;
    $('tt-price').textContent = f.price;

    // Keep tooltip nicely inside viewport bounds
    let x = e.clientX;
    if (x + 250 > window.innerWidth) x = e.clientX - 260;
    const y = Math.max(120, Math.min(window.innerHeight - 100, e.clientY));
    tt.style.left = `${x}px`;
    tt.style.top = `${y}px`;
    tt.classList.remove('hidden');
  }

  /* ========================================================================
     STAGE 3: 3D FLOOR PLAN
     ======================================================================== */
  function initFloorPlanStage() {
    const svg = $('floorplan-overlay');
    const pins = $('room-pins');
    const bar = $('fp-room-bar');
    svg.innerHTML = '';
    pins.innerHTML = '';
    bar.innerHTML = '';

    ROOMS.forEach((room) => {
      // Room Polygon
      const poly = svgEl('polygon', {
        points: room.points,
        class: `room-poly ${room.featured ? 'is-living' : ''}`,
        'data-room': room.id,
        role: 'button',
        tabindex: '0',
        'aria-label': `${room.name}, ${room.dimensions}${room.directTo360 ? ' — Click to open 360° HDRI view' : ''}`
      });
      poly.addEventListener('click', () => handleRoomClick(room));
      poly.addEventListener('mouseenter', () => hoverRoom(room.id));
      poly.addEventListener('mouseleave', () => hoverRoom(null));
      poly.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleRoomClick(room);
        }
      });
      svg.appendChild(poly);

      // Room floating label pin
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = `room-pin ${room.featured ? 'is-featured' : ''}`;
      pin.dataset.room = room.id;
      pin.style.left = `${(room.pin.x / 1920) * 100}%`;
      pin.style.top = `${(room.pin.y / 1080) * 100}%`;
      pin.innerHTML = room.featured
        ? `<span>${room.shortName}</span><span class="pin-360-tag">360°</span>`
        : `<span>${room.shortName}</span>`;
      pin.addEventListener('mouseenter', () => hoverRoom(room.id));
      pin.addEventListener('mouseleave', () => hoverRoom(null));
      pin.addEventListener('click', () => handleRoomClick(room));
      pins.appendChild(pin);

      // Bottom room bar chip
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `room-chip ${room.featured ? 'active' : ''}`;
      chip.dataset.room = room.id;
      chip.textContent = room.featured ? `${room.shortName} · 360°` : room.shortName;
      chip.addEventListener('click', () => handleRoomClick(room));
      bar.appendChild(chip);
    });

    $('btn-back-to-building').addEventListener('click', () => setStage('building'));
    $('btn-fp-living-360').addEventListener('click', () => {
      state.selectedRoom = ROOMS[0];
      setStage('hdri');
    });
    $('btn-close-room').addEventListener('click', () => {
      $('room-info-card').classList.add('hidden');
    });
    $('btn-open-room-360').addEventListener('click', () => {
      setStage('hdri');
    });
  }

  function syncFloorContext() {
    const f = state.selectedFloor || FLOORS[1];
    $('fp-unit-code').textContent = `Unit ${f.unit}`;
    $('fp-floor-title').textContent = `Floor ${f.floor} Residence`;
    $('fp-area').textContent = f.area;
    $('fp-config').textContent = f.config.replace(' + Balcony', '').replace(' + Deck', '');
    $('fp-price').textContent = f.price;
    const badge = $('fp-status-badge');
    badge.className = `status-badge ${f.booked ? 'booked' : 'available'}`;
    badge.textContent = f.booked ? 'Booked' : 'Available';
  }

  function hoverRoom(roomId) {
    document.querySelectorAll('.room-poly').forEach((p) => {
      p.classList.toggle('hovered', roomId && p.dataset.room === roomId);
    });
  }

  function handleRoomClick(room) {
    state.selectedRoom = room;
    document.querySelectorAll('.room-poly, .room-pin').forEach((el) => {
      el.classList.toggle('selected', el.dataset.room === room.id);
    });
    document.querySelectorAll('.room-chip').forEach((el) => {
      el.classList.toggle('active', el.dataset.room === room.id);
    });

    // Clicking Living Room takes you directly into the 360° HDRI viewer!
    if (room.directTo360) {
      setStage('hdri');
      return;
    }

    $('room-tag').textContent = room.tag;
    $('room-title').textContent = room.name;
    $('room-dimensions').textContent = room.dimensions;
    $('room-desc').textContent = room.desc;
    const hasCustom = !!state.hdris[room.id];
    $('btn-open-room-360').querySelector('span').textContent = hasCustom
      ? `Open ${room.shortName} 360°`
      : `Load / View ${room.shortName} 360°`;
    $('room-info-card').classList.remove('hidden');
  }

  /* ========================================================================
     STAGE 4: 360° HDRI VIEWER
     ======================================================================== */
  function initHDRIStage() {
    const switcher = $('hdri-room-switcher');
    switcher.innerHTML = '';

    ROOMS.forEach((room) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `room-chip ${room.id === 'living' ? 'active' : ''}`;
      btn.dataset.hdriRoom = room.id;
      btn.textContent = room.shortName;
      btn.addEventListener('click', () => openRoomInHDRI(room.id));
      switcher.appendChild(btn);
    });

    $('btn-back-to-floorplan').addEventListener('click', () => setStage('floorplan'));

    // Exposure Slider
    const expSlider = $('hdri-exposure');
    const expOut = $('hdri-exposure-val');
    expSlider.addEventListener('input', () => {
      const val = parseFloat(expSlider.value);
      expOut.textContent = (val > 0 ? '+' : '') + val.toFixed(1);
      if (viewer) viewer.setExposure(val);
    });

    // Auto-Rotate Toggle
    $('btn-hdri-autorotate').addEventListener('click', (e) => {
      const next = e.currentTarget.getAttribute('aria-pressed') !== 'true';
      e.currentTarget.setAttribute('aria-pressed', String(next));
      e.currentTarget.classList.toggle('active', next);
      if (viewer) viewer.setAutoRotate(next);
    });

    // Reset View
    $('btn-hdri-reset').addEventListener('click', () => {
      if (viewer) viewer.resetView();
    });

    // Fullscreen Toggle
    $('btn-hdri-fullscreen').addEventListener('click', () => {
      const el = $('stage-hdri');
      if (!document.fullscreenElement) {
        el.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    // Demo Dome preview toggle (for testing WebGL orbit controls before attaching .hdr)
    $('btn-hdri-demo').addEventListener('click', () => {
      state.demoDomeActive.add(state.selectedRoom.id);
      if (viewer) viewer.useDemoDome();
      $('hdri-dropzone').classList.add('hidden');
      showToast('Procedural 360° reference dome loaded — drag to look, scroll to zoom.');
    });

    // File pickers inside HDRI stage
    ['hdri-file-input', 'hdri-replace-input'].forEach((id) => {
      $(id).addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        await attachHDRIFile(state.selectedRoom.id, file, true);
        e.target.value = '';
      });
    });

    // Drag-and-drop directly onto Stage 4
    const stageEl = $('stage-hdri');
    const dz = $('hdri-dropzone');
    ['dragenter', 'dragover'].forEach((ev) => {
      stageEl.addEventListener(ev, (e) => {
        e.preventDefault();
        dz.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach((ev) => {
      stageEl.addEventListener(ev, (e) => {
        e.preventDefault();
        dz.classList.remove('drag-over');
      });
    });
    stageEl.addEventListener('drop', async (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      await attachHDRIFile(state.selectedRoom.id, file, true);
    });
  }

  async function openRoomInHDRI(roomId) {
    const room = ROOMS.find((r) => r.id === roomId) || ROOMS[0];
    state.selectedRoom = room;

    document.querySelectorAll('#hdri-room-switcher .room-chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.hdriRoom === room.id);
    });

    $('hdri-room-label').textContent = room.name;
    $('hdri-floor-label').textContent = `Floor ${state.selectedFloor.floor} · Drag to look · Scroll to zoom`;
    $('hdri-empty-title').textContent = `${room.name} — 360° Render`;
    const expectedList = MEDIA_CONFIG.hdri[room.id] || [`assets/hdri/${room.id}.hdr`];
    $('hdri-expected-path').textContent = expectedList[0];

    const asset = state.hdris[room.id];
    const dz = $('hdri-dropzone');

    if (asset) {
      dz.classList.add('hidden');
      try {
        if (asset.file) {
          await viewer.loadFromFile(asset.file);
        } else if (asset.url) {
          await viewer.loadFromUrl(asset.url);
        }
      } catch (err) {
        console.error(err);
        dz.classList.remove('hidden');
        showToast(`Could not render ${asset.name}: ${err.message}`, 4200);
      }
      return;
    }

    if (state.demoDomeActive.has(room.id)) {
      dz.classList.add('hidden');
      viewer.useDemoDome();
      return;
    }

    dz.classList.remove('hidden');
  }

  async function attachHDRIFile(roomId, file, openNow = false) {
    const room = ROOMS.find((r) => r.id === roomId) || ROOMS[0];
    state.hdris[roomId] = {
      file,
      name: file.name,
      source: 'upload'
    };
    state.demoDomeActive.delete(roomId);
    updateMediaDrawerUI();

    if (openNow && state.stage === 'hdri') {
      $('hdri-dropzone').classList.add('hidden');
      try {
        const info = await viewer.loadFromFile(file);
        showToast(`Loaded ${room.shortName} 360° (${info.width}×${info.height} ${info.type.toUpperCase()})`);
      } catch (err) {
        console.error(err);
        $('hdri-dropzone').classList.remove('hidden');
        showToast(`Failed to decode HDRI: ${err.message}`, 4500);
      }
    } else {
      showToast(`Attached 360° render for ${room.shortName}: ${file.name}`);
    }
  }

  /* ========================================================================
     VIDEO 1 & VIDEO 2 TRANSITION ENGINE (WITH SMOOTH CINEMATIC FALLBACK)
     ======================================================================== */
  function enterBuildingWithVideo1() {
    playTransition({
      videoKey: 'video1',
      eyebrow: MEDIA_CONFIG.video1.eyebrow,
      title: MEDIA_CONFIG.video1.title,
      fromImg: 'assets/drone.png',
      toImg: 'assets/building.png',
      origin: '50% 50%',
      targetStage: 'building'
    });
  }

  function enterFloorWithVideo2(floorObj) {
    state.selectedFloor = floorObj;
    const midY = (floorObj.geometry.spine.y1 + floorObj.geometry.spine.y2) / 2;
    const originPct = `50% ${((midY / 1080) * 100).toFixed(1)}%`;
    playTransition({
      videoKey: 'video2',
      eyebrow: `Floor ${floorObj.floor} · ${floorObj.unit} · ${floorObj.booked ? 'Booked' : 'Available'}`,
      title: `Entering Floor ${floorObj.floor} — 3D Plan`,
      fromImg: 'assets/building.png',
      toImg: 'assets/floorplan.png',
      origin: originPct,
      targetStage: 'floorplan'
    });
  }

  function finishTransition(targetStage) {
    const overlay = $('transition-overlay');
    const vid = $('transition-video');
    if (simRafId) {
      cancelAnimationFrame(simRafId);
      simRafId = null;
    }
    try {
      vid.pause();
      vid.currentTime = 0;
    } catch (_) {}

    setStage(targetStage);
    overlay.classList.add('fading-out');
    setTimeout(() => {
      overlay.classList.add('hidden');
      overlay.classList.remove('fading-out', 'mode-video');
      $('transition-progress-bar').style.width = '0%';
      state.isTransitioning = false;
      activeTransitionResolve = null;
    }, 420);
  }

  function playTransition(opts) {
    if (state.isTransitioning) return;
    state.isTransitioning = true;

    const overlay = $('transition-overlay');
    const vid = $('transition-video');
    const bar = $('transition-progress-bar');
    const soundBtn = $('btn-trans-sound');
    const asset = state.videos[opts.videoKey];

    $('trans-eyebrow').textContent = opts.eyebrow;
    $('trans-title').textContent = opts.title;
    bar.style.width = '0%';
    overlay.classList.remove('hidden', 'fading-out', 'mode-video');
    overlay.setAttribute('aria-hidden', 'false');

    activeTransitionResolve = () => finishTransition(opts.targetStage);

    // If a real video is loaded/discovered, play it cleanly
    if (asset && asset.url) {
      overlay.classList.add('mode-video');
      soundBtn.classList.remove('hidden');
      vid.src = asset.url;
      vid.muted = true;
      $('trans-sound-label').textContent = 'Unmute';

      const onProgress = () => {
        if (vid.duration && Number.isFinite(vid.duration)) {
          bar.style.width = `${Math.min(100, (vid.currentTime / vid.duration) * 100)}%`;
        }
      };
      const onEnded = () => {
        vid.removeEventListener('timeupdate', onProgress);
        vid.removeEventListener('ended', onEnded);
        finishTransition(opts.targetStage);
      };
      const onError = () => {
        vid.removeEventListener('timeupdate', onProgress);
        vid.removeEventListener('ended', onEnded);
        overlay.classList.remove('mode-video');
        soundBtn.classList.add('hidden');
        runCinematicFallback(opts);
      };

      vid.addEventListener('timeupdate', onProgress);
      vid.addEventListener('ended', onEnded);
      vid.addEventListener('error', onError, { once: true });

      const playPromise = vid.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => onError());
      }
      return;
    }

    // Smooth cinematic zoom-in fallback while no video file is attached yet
    soundBtn.classList.add('hidden');
    runCinematicFallback(opts);
  }

  function runCinematicFallback(opts) {
    const fromEl = $('sim-from-img');
    const toEl = $('sim-to-img');
    const bar = $('transition-progress-bar');

    fromEl.src = opts.fromImg;
    toEl.src = opts.toImg;
    fromEl.style.transformOrigin = opts.origin;
    fromEl.style.transform = 'scale(1)';
    fromEl.style.opacity = '1';
    toEl.style.transformOrigin = '50% 50%';
    toEl.style.transform = 'scale(0.92)';
    toEl.style.opacity = '0';

    const duration = 2600;
    const start = performance.now();

    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      // Cubic ease-in-out
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      fromEl.style.transform = `scale(${(1 + ease * 2.1).toFixed(4)})`;
      fromEl.style.opacity = String(Math.max(0, 1 - Math.max(0, (t - 0.35) / 0.5)));

      const inT = Math.max(0, Math.min(1, (t - 0.32) / 0.68));
      const inEase = 1 - Math.pow(1 - inT, 3);
      toEl.style.transform = `scale(${(0.92 + inEase * 0.08).toFixed(4)})`;
      toEl.style.opacity = String(inEase);

      bar.style.width = `${(t * 100).toFixed(1)}%`;

      if (t < 1) {
        simRafId = requestAnimationFrame(step);
      } else {
        finishTransition(opts.targetStage);
      }
    };

    simRafId = requestAnimationFrame(step);
  }

  /* ========================================================================
     MEDIA SETUP DRAWER & AUTOMATIC HTTP ASSET PROBING
     ======================================================================== */
  function initMediaDrawer() {
    const hdriList = $('hdri-asset-list');
    hdriList.innerHTML = '';

    ROOMS.forEach((room) => {
      const expected = (MEDIA_CONFIG.hdri[room.id] || [`assets/hdri/${room.id}.hdr`])[0];
      const row = document.createElement('div');
      row.className = 'asset-row';
      row.dataset.hdriRow = room.id;
      row.innerHTML = `
        <div class="asset-info">
          <strong>${room.name}${room.featured ? ' ★' : ''}</strong>
          <span class="asset-path" id="status-hdri-${room.id}">Default: ${expected}</span>
        </div>
        <label class="asset-pick-btn">
          <span>Select</span>
          <input type="file" data-bind-hdri="${room.id}" accept=".hdr,.jpg,.jpeg,.png,.webp,image/*" hidden />
        </label>
      `;
      hdriList.appendChild(row);
    });

    // Video pickers
    document.querySelectorAll('[data-bind-video]').forEach((input) => {
      input.addEventListener('change', (e) => {
        const key = input.dataset.bindVideo;
        const file = e.target.files?.[0];
        if (!file) return;
        if (state.videos[key].url && state.videos[key].source === 'upload') {
          URL.revokeObjectURL(state.videos[key].url);
        }
        state.videos[key] = {
          url: URL.createObjectURL(file),
          name: file.name,
          source: 'upload'
        };
        updateMediaDrawerUI();
        showToast(`Attached ${MEDIA_CONFIG[key].label}: ${file.name}`);
        e.target.value = '';
      });
    });

    // HDRI pickers
    document.querySelectorAll('[data-bind-hdri]').forEach((input) => {
      input.addEventListener('change', async (e) => {
        const roomId = input.dataset.bindHdri;
        const file = e.target.files?.[0];
        if (!file) return;
        await attachHDRIFile(roomId, file, state.stage === 'hdri' && state.selectedRoom.id === roomId);
        e.target.value = '';
      });
    });

    const backdrop = $('media-drawer-backdrop');
    $('btn-open-media').addEventListener('click', () => {
      backdrop.classList.remove('hidden');
      backdrop.setAttribute('aria-hidden', 'false');
    });
    const closeDrawer = () => {
      backdrop.classList.add('hidden');
      backdrop.setAttribute('aria-hidden', 'true');
    };
    $('btn-close-media').addEventListener('click', closeDrawer);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeDrawer();
    });

    // Transition controls
    $('btn-trans-skip').addEventListener('click', () => {
      if (activeTransitionResolve) activeTransitionResolve();
    });
    $('btn-trans-sound').addEventListener('click', () => {
      const vid = $('transition-video');
      vid.muted = !vid.muted;
      $('trans-sound-label').textContent = vid.muted ? 'Unmute' : 'Mute';
    });

    // Load any preconfigured files listed in assets/media-manifest.js (zero 404s)
    loadManifestAssets();
  }

  function loadManifestAssets() {
    const manifest = window.MEDIA_MANIFEST;
    if (!manifest) return;

    ['video1', 'video2'].forEach((key) => {
      const path = manifest[key];
      if (path && !state.videos[key].url) {
        state.videos[key] = { url: path, name: path.split('/').pop(), source: 'disk' };
      }
    });

    if (manifest.hdri && typeof manifest.hdri === 'object') {
      Object.entries(manifest.hdri).forEach(([roomId, path]) => {
        if (path && !state.hdris[roomId]) {
          state.hdris[roomId] = { url: path, name: path.split('/').pop(), source: 'disk' };
        }
      });
    }
    updateMediaDrawerUI();
  }

  function updateMediaDrawerUI() {
    ['video1', 'video2'].forEach((key) => {
      const asset = state.videos[key];
      const row = document.querySelector(`[data-asset-key="${key}"]`);
      const status = $(`status-${key}`);
      if (asset.url) {
        row.classList.add('loaded');
        status.textContent = `Ready (${asset.source}): ${asset.name}`;
      } else {
        row.classList.remove('loaded');
        status.textContent = `Default: ${MEDIA_CONFIG[key].path} (cinematic fallback active)`;
      }
    });

    ROOMS.forEach((room) => {
      const asset = state.hdris[room.id];
      const row = document.querySelector(`[data-hdri-row="${room.id}"]`);
      const status = $(`status-hdri-${room.id}`);
      if (!row || !status) return;
      if (asset) {
        row.classList.add('loaded');
        status.textContent = `Ready (${asset.source}): ${asset.name}`;
      } else {
        row.classList.remove('loaded');
        const expected = (MEDIA_CONFIG.hdri[room.id] || [`assets/hdri/${room.id}.hdr`])[0];
        status.textContent = `Default: ${expected}`;
      }
    });

    const allCoreReady = state.videos.video1.url && state.videos.video2.url && state.hdris.living;
    $('media-status-dot').classList.toggle('complete', !!allCoreReady);
  }

  /* ========================================================================
     ENQUIRY MODAL & KEYBOARD SHORTCUTS
     ======================================================================== */
  function initEnquiryModal() {
    const select = $('enq-floor');
    select.innerHTML = '';
    FLOORS.filter((f) => !f.booked).forEach((f) => {
      const opt = document.createElement('option');
      opt.value = f.unit;
      opt.textContent = `Floor ${f.floor} — ${f.unit} (${f.config} · ${f.price})`;
      select.appendChild(opt);
    });

    const backdrop = $('enquiry-backdrop');
    const open = () => {
      const f = state.selectedFloor;
      $('enquiry-subtitle').textContent = f.booked
        ? `Floor ${f.floor} (${f.unit}) is currently booked. Choose an available floor for a private viewing.`
        : `Interested in Floor ${f.floor} (${f.unit})? Share your details to schedule a walkthrough.`;
      if (!f.booked) select.value = f.unit;
      backdrop.classList.remove('hidden');
      backdrop.setAttribute('aria-hidden', 'false');
    };
    const close = () => {
      backdrop.classList.add('hidden');
      backdrop.setAttribute('aria-hidden', 'true');
    };

    $('btn-open-enquiry').addEventListener('click', open);
    $('btn-close-enquiry').addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
    $('enquiry-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('enq-name').value.trim() || 'Guest';
      close();
      e.target.reset();
      showToast(`Thank you, ${name}! Your private tour request for ${select.value} has been noted.`, 3600);
    });
  }

  function initNavigationAndKeys() {
    $('brand-home').addEventListener('click', () => setStage('map'));
    document.querySelectorAll('.stage-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dest = btn.dataset.goto;
        if (dest === state.stage) return;
        setStage(dest);
      });
    });

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;

      if (state.isTransitioning && (e.key === ' ' || e.key === 'Escape' || e.key === 'Enter')) {
        e.preventDefault();
        if (activeTransitionResolve) activeTransitionResolve();
        return;
      }

      if (e.key === 'Escape') {
        if (!$('media-drawer-backdrop').classList.contains('hidden')) {
          $('media-drawer-backdrop').classList.add('hidden');
        } else if (!$('enquiry-backdrop').classList.contains('hidden')) {
          $('enquiry-backdrop').classList.add('hidden');
        } else {
          const idx = STAGE_ORDER.indexOf(state.stage);
          if (idx > 0) setStage(STAGE_ORDER[idx - 1]);
        }
        return;
      }

      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= 4) {
        setStage(STAGE_ORDER[num - 1]);
      }
    });

    window.addEventListener('resize', layoutStageFrames);
  }

  /* ========================================================================
     BOOTSTRAP
     ======================================================================== */
  function init() {
    initMapStage();
    initBuildingStage();
    initFloorPlanStage();
    initHDRIStage();
    initMediaDrawer();
    initEnquiryModal();
    initNavigationAndKeys();
    layoutStageFrames();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
