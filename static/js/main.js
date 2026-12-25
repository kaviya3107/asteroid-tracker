// main.js — Application Coordinator
// Ties together: data fetching, 3D scene, HUD stats, list view, search, exports

'use strict';

let allAsteroids = [];
let asteroidChart = null;
let currentFilter = '';

// DOM refs (populated after DOMContentLoaded)
let tooltipEl, detailPanel, filterCountEl, gatherBtn, toastEl;
let _toastTimer = null;

// ─── Boot ────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    tooltipEl      = document.getElementById('asteroid-tooltip');
    detailPanel    = document.getElementById('detail-panel');
    filterCountEl  = document.getElementById('filter-count');
    gatherBtn      = document.getElementById('gather-btn');
    toastEl        = document.getElementById('formation-toast');

    // 1. Initialise Three.js scene
    const canvas = document.getElementById('space-canvas');
    SceneManager.init(canvas);

    // 2. Initialise asteroid 3D manager (needs scene refs)
    AsteroidManager.init(
        SceneManager.getScene(),
        SceneManager.getCamera(),
        SceneManager.getRenderer(),
        _onAsteroidClick,
        _onAsteroidHover
    );

    // 3. Start render loop (AsteroidManager.update called each frame)
    SceneManager.startLoop(() => AsteroidManager.update());

    // 4. Wire up all UI events
    _setupUI();

    // 5. Fetch NASA data and populate everything
    _fetchData();
});

// ─── UI Wiring ───────────────────────────────────────────────────────────────
function _setupUI() {
    // Search — 3D HUD bar
    const search3d = document.getElementById('search-bar-3d');
    if (search3d) {
        search3d.addEventListener('input', e => _applyFilter(e.target.value));
    }

    // Search — list view bar
    const searchList = document.getElementById('search-bar-list');
    if (searchList) {
        searchList.addEventListener('input', e => _applyFilter(e.target.value));
    }

    // Export buttons (HUD)
    document.getElementById('btn-export-csv')
        ?.addEventListener('click', () => window.location.href = '/export/csv');
    document.getElementById('btn-export-pdf')
        ?.addEventListener('click', () => window.location.href = '/export/pdf');

    // Export buttons (list view)
    document.getElementById('btn-export-csv-list')
        ?.addEventListener('click', () => window.location.href = '/export/csv');
    document.getElementById('btn-export-pdf-list')
        ?.addEventListener('click', () => window.location.href = '/export/pdf');

    // View switches
    document.getElementById('list-view-btn')
        ?.addEventListener('click', _switchToListView);
    document.getElementById('back-3d-btn')
        ?.addEventListener('click', _switchTo3DView);

    // Side formation toggle button (right side)
    gatherBtn?.addEventListener('click', _toggleFormation);

    // Close detail panel
    document.getElementById('close-detail-btn')
        ?.addEventListener('click', () => detailPanel.classList.remove('open'));

    // Close detail panel on Escape
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && detailPanel) {
            detailPanel.classList.remove('open');
        }
    });
}

// ─── Formation Toggle (Right-side Button Styled Effect) ──────────────────────
function _toggleFormation() {
    if (allAsteroids.length === 0) return;
    const active = AsteroidManager.toggleFormation();

    // Glide Earth to the left and smoothly zoom in on the gathered asteroids
    if (active) {
        SceneManager.setEarthOffset(-13.5);
        SceneManager.setCameraGoal({ x: 9.5, y: 4.0, z: 38 }, { x: 9.5, y: 0, z: 0 });
    } else {
        SceneManager.setEarthOffset(0);
        SceneManager.resetView();
    }
    SceneManager.triggerPulse(active ? 0x00d4ff : 0x6b7cff);

    if (gatherBtn) {
        gatherBtn.classList.toggle('active', active);
        const iconEl = gatherBtn.querySelector('.sg-icon');
        const textEl = gatherBtn.querySelector('.sg-text');
        if (iconEl) iconEl.textContent = active ? '↺' : '✦';
        if (textEl) textEl.textContent = active ? 'Orbits' : 'Gather';
        gatherBtn.title = active ? 'Return asteroids to orbit' : 'Gather all asteroids to one side';
    }

    _showToast(active
        ? '✦ SIDE FORMATION · Hazardous first'
        : '↺ ORBITAL MODE RESTORED');
}

function _showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (_toastTimer) clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

// ─── Data ────────────────────────────────────────────────────────────────────
async function _fetchData() {
    try {
        const res = await fetch('/api/asteroids');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        allAsteroids = await res.json();

        // Hide list-view loader
        const loader = document.getElementById('loader');
        if (loader) loader.style.display = 'none';

        _populateStats(allAsteroids);
        AsteroidManager.buildAll(allAsteroids);
        _renderCards(allAsteroids);
        _renderChart(allAsteroids);

    } catch (err) {
        console.error('[Asteroid Tracker] Failed to load data:', err);
        _showToast('⚠️ Telemetry unavailable — please refresh in a moment');
        const container = document.getElementById('asteroids-container');
        if (container) {
            container.innerHTML = `
                <div class="loader-container" style="color:#ff3860; grid-column:1/-1">
                    <p>⚠️ Failed to connect to NASA orbital telemetry server.</p>
                    <button onclick="location.reload()"
                        style="margin-top:15px;padding:8px 18px;background:transparent;
                               border:1px solid #ff3860;color:#ff3860;cursor:pointer;
                               border-radius:6px;font-family:inherit;font-size:0.9rem">
                        Retry
                    </button>
                </div>`;
        }
    }
}

// ─── Stats ───────────────────────────────────────────────────────────────────
function _populateStats(asteroids) {
    const total    = asteroids.length;
    const hazard   = asteroids.filter(a => a.hazardous).length;
    const closest  = asteroids[0];

    // HUD compact stats
    _setText('stat-total-val',     total);
    _setText('stat-hazardous-val', hazard);
    _setText('stat-closest-val',   closest
        ? `${(closest.distance_km / 1e6).toFixed(2)}M km`
        : '—');

    // List view full stats
    _setText('list-stat-total',        total);
    _setText('list-stat-hazardous',    hazard);
    _setText('list-stat-closest',      closest
        ? `${Math.round(closest.distance_km).toLocaleString()} km`
        : '—');
    _setText('list-stat-closest-name', closest ? closest.name : 'N/A');
}

// ─── Filter ──────────────────────────────────────────────────────────────────
function _applyFilter(query) {
    currentFilter = query.trim();
    const q = currentFilter.toLowerCase();

    // Filter 3D scene
    AsteroidManager.filterByQuery(currentFilter);

    // Filter list cards
    const filtered = q
        ? allAsteroids.filter(a => a.name.toLowerCase().includes(q))
        : allAsteroids;
    _renderCards(filtered);

    // Update filter count in 3D HUD
    if (filterCountEl) {
        filterCountEl.textContent = currentFilter
            ? `${filtered.length} of ${allAsteroids.length} shown`
            : '';
    }

    // Keep both search bars in sync
    const s3d  = document.getElementById('search-bar-3d');
    const sList = document.getElementById('search-bar-list');
    if (s3d && s3d.value !== currentFilter) s3d.value = currentFilter;
    if (sList && sList.value !== currentFilter) sList.value = currentFilter;
}

// ─── Cards (List View) ───────────────────────────────────────────────────────
function _renderCards(asteroids) {
    const container  = document.getElementById('asteroids-container');
    const countEl    = document.getElementById('results-count');
    if (!container) return;

    if (countEl) {
        countEl.textContent = `Showing ${asteroids.length} of ${allAsteroids.length} objects`;
    }

    if (asteroids.length === 0) {
        container.innerHTML = `
            <div class="loader-container" style="grid-column:1/-1; padding:40px;">
                <p style="font-size:1.1rem; color:#8b9bb4">🛰️ No celestial objects match your filter.</p>
            </div>`;
        return;
    }

    container.innerHTML = '';
    asteroids.forEach(a => {
        const card = document.createElement('div');
        card.className = `asteroid-card ${a.hazardous ? 'hazardous-border' : ''}`;

        const riskClass = a.hazardous ? 'badge-hazardous' : 'badge-safe';
        const riskText  = a.hazardous ? 'Hazardous' : 'Safe';
        let visClass = 'badge-not-visible';
        if      (a.visibility === 'Naked Eye')  visClass = 'badge-naked';
        else if (a.visibility === 'Telescope')  visClass = 'badge-telescope';

        card.innerHTML = `
            <div class="card-header">
                <div>
                    <h3 class="asteroid-name">${_esc(a.name)}</h3>
                    <p class="approach-date">🗓️ Approach: ${_esc(a.date)}</p>
                </div>
                <div class="card-badges">
                    <span class="badge ${riskClass}">${riskText}</span>
                    <span class="badge ${visClass}">${_esc(a.visibility)}</span>
                </div>
            </div>
            <div class="card-details">
                <div class="detail-item">
                    <span class="detail-label">Diameter</span>
                    <span class="detail-value">☄️ ${a.diameter_km.toFixed(3)} km</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">Velocity</span>
                    <span class="detail-value">🚀 ${Math.round(a.speed_kmh).toLocaleString()} km/h</span>
                </div>
                <div class="detail-item" style="grid-column:span 2">
                    <span class="detail-label">Closest Approach Distance</span>
                    <span class="detail-value">🌍 ${Math.round(a.distance_km).toLocaleString()} km</span>
                </div>
            </div>`;
        container.appendChild(card);
    });
}

// ─── Chart ───────────────────────────────────────────────────────────────────
function _renderChart(asteroids) {
    const canvas = document.getElementById('asteroid-chart');
    if (!canvas) return;
    if (asteroidChart) { asteroidChart.destroy(); asteroidChart = null; }

    const top10       = asteroids.slice(0, 10);
    const labels      = top10.map(a => a.name.length > 15 ? a.name.slice(0, 12) + '…' : a.name);
    const distances   = top10.map(a => a.distance_km);
    const bgColors    = top10.map(a => a.hazardous ? 'rgba(255,56,96,0.75)'  : 'rgba(0,200,255,0.75)');
    const brdColors   = top10.map(a => a.hazardous ? 'rgb(255,56,96)'        : 'rgb(0,200,255)');

    asteroidChart = new Chart(canvas, {
        type: 'bar',
        data: {
            labels,
            datasets: [{
                label: 'Miss Distance (km)',
                data: distances,
                backgroundColor: bgColors,
                borderColor: brdColors,
                borderWidth: 1,
                borderRadius: 4
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: ctx => ` Distance: ${ctx.parsed.x.toLocaleString()} km`
                    }
                }
            },
            scales: {
                x: {
                    grid:  { color: 'rgba(255,255,255,0.05)' },
                    ticks: {
                        color: '#8b9bb4',
                        font: { family: 'Outfit' },
                        callback: v => (v / 1e6).toFixed(1) + 'M'
                    }
                },
                y: {
                    grid:  { display: false },
                    ticks: { color: '#f0f3f8', font: { family: 'Outfit', weight: '600' } }
                }
            }
        }
    });
}

// ─── Asteroid Interaction Callbacks ──────────────────────────────────────────
function _onAsteroidClick(data) {
    _setText('detail-name',       data.name);
    _setText('detail-date',       `🗓️ Close Approach: ${data.date}`);
    _setText('detail-diameter',   `${data.diameter_km.toFixed(4)} km`);
    _setText('detail-speed',      `${Math.round(data.speed_kmh).toLocaleString()} km/h`);
    _setText('detail-distance',   `${Math.round(data.distance_km).toLocaleString()} km`);
    _setText('detail-visibility', data.visibility);

    const riskClass = data.hazardous ? 'badge-hazardous' : 'badge-safe';
    const riskText  = data.hazardous ? 'Hazardous' : 'Safe';
    let visClass = 'badge-not-visible';
    if      (data.visibility === 'Naked Eye') visClass = 'badge-naked';
    else if (data.visibility === 'Telescope') visClass = 'badge-telescope';

    const badgesEl = document.getElementById('detail-badges');
    if (badgesEl) {
        badgesEl.innerHTML =
            `<span class="badge ${riskClass}">${riskText}</span>` +
            `<span class="badge ${visClass}">${_esc(data.visibility)}</span>`;
    }

    detailPanel.classList.add('open');
}

function _onAsteroidHover(data, x, y) {
    if (!tooltipEl) return;
    if (!data) {
        tooltipEl.classList.remove('visible');
        return;
    }
    tooltipEl.textContent = data.name;
    tooltipEl.classList.add('visible');

    const pad = 12;
    const tw = tooltipEl.offsetWidth || 160;
    const th = tooltipEl.offsetHeight || 28;
    const left = Math.min(x + 16, window.innerWidth - tw - pad);
    const top  = Math.max(pad, Math.min(y - 34, window.innerHeight - th - pad));
    tooltipEl.style.left = `${Math.max(pad, left)}px`;
    tooltipEl.style.top  = `${top}px`;
}

// ─── View Switching ───────────────────────────────────────────────────────────
function _switchToListView() {
    if (tooltipEl) tooltipEl.classList.remove('visible');
    document.getElementById('list-view-overlay').classList.remove('lv-hidden');
    // Render correct filtered cards
    const q = currentFilter.toLowerCase();
    const subset = q
        ? allAsteroids.filter(a => a.name.toLowerCase().includes(q))
        : allAsteroids;
    _renderCards(subset);
    // Rebuild chart (canvas dimensions may have changed)
    if (allAsteroids.length > 0) {
        setTimeout(() => _renderChart(allAsteroids), 80);
    }
}

function _switchTo3DView() {
    document.getElementById('list-view-overlay').classList.add('lv-hidden');
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function _setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
}

function _esc(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c] || c)
    );
}
