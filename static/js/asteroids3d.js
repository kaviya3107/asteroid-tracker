// asteroids3d.js — 3D Asteroid Objects Manager
// Handles: realistic rocky meshes, clean orbital alignment, indicator dots,
//          3-finger-tap curved side formation, raycasting (hover/click), filtering

const AsteroidManager = (() => {
    let _scene, _camera, _renderer;
    let _objects = [];          // Array of asteroid state objects (world-space nodeGroups)
    let _raycaster = new THREE.Raycaster();
    let _mouse = new THREE.Vector2();
    let _hoveredObj = null;
    let _selectedObj = null;
    let _onClickCb = null;
    let _onHoverCb = null;
    let _downX = 0;
    let _downY = 0;
    let _safeDotTex = null;
    let _hazardDotTex = null;
    let _safeDotMat = null;
    let _hazardDotMat = null;
    let _hitGeo = null;
    let _hitMat = null;

    // Side-formation (3-finger tap) state
    let _formationActive = false;
    let _formationTime = 0;
    const _orbitVec = new THREE.Vector3();
    const _formVec = new THREE.Vector3();

    // Orbit radius range (scene units from Earth centre; Earth radius is 6.2, halo 7.0)
    const MIN_ORBIT = 11.2;
    const MAX_ORBIT = 36;

    // Realistic grey / ash / charcoal asteroid palette
    const ROCK_PALETTE = [
        0x7e7b76, // neutral ash grey
        0x928e88, // light dusty grey
        0x686561, // dark charcoal
        0xa09c95, // pale regolith ash
        0x73706b, // warm slate grey
        0x605e5b, // basalt grey
        0x87837d  // stony grey
    ];

    // ─── Public: Init ─────────────────────────────────────────────────────
    function init(scene, camera, renderer, onClickCb, onHoverCb) {
        _scene = scene;
        _camera = camera;
        _renderer = renderer;
        _onClickCb = onClickCb;
        _onHoverCb = onHoverCb;

        // Shared small status-dot sprites (safe = cyan, hazardous = red, matching legend)
        _safeDotTex = _createDotTexture('rgba(0, 212, 255, 1)', 'rgba(0, 200, 255, 0.35)', 'rgba(0, 140, 255, 0.0)');
        _hazardDotTex = _createDotTexture('rgba(255, 65, 95, 1)', 'rgba(255, 40, 70, 0.45)', 'rgba(255, 20, 40, 0.0)');
        _safeDotMat = new THREE.SpriteMaterial({
            map: _safeDotTex,
            transparent: true,
            opacity: 0.94,
            depthWrite: false
        });
        _hazardDotMat = new THREE.SpriteMaterial({
            map: _hazardDotTex,
            transparent: true,
            opacity: 0.98,
            depthWrite: false
        });

        // Shared invisible hit-sphere for easy hover/click
        _hitGeo = new THREE.SphereGeometry(1, 8, 8);
        _hitMat = new THREE.MeshBasicMaterial({
            transparent: true,
            opacity: 0,
            depthWrite: false
        });

        const el = renderer.domElement;
        el.addEventListener('pointerdown', _onPointerDown, { passive: true });
        el.addEventListener('mousemove', _onMouseMove, { passive: true });
        el.addEventListener('click', _onMouseClick);
    }

    // ─── Public: Build all asteroids ──────────────────────────────────────
    function buildAll(asteroids) {
        clearAll();
        if (!asteroids || asteroids.length === 0) return;

        // Compute ordered gallery slots (hazardous first, then closest first)
        const orderIndices = asteroids
            .map((a, idx) => ({ idx, hazardous: a.hazardous, dist: a.distance_km }))
            .sort((a, b) => (b.hazardous - a.hazardous) || (a.dist - b.dist))
            .map(item => item.idx);

        const formationMap = new Map();
        const total = asteroids.length;
        const cols = Math.max(4, Math.min(8, Math.ceil(Math.sqrt(total * 1.4))));
        const rows = Math.ceil(total / cols);
        const colSpacing = cols > 1 ? Math.min(3.6, 23.0 / (cols - 1)) : 3.5;
        const rowSpacing = rows > 1 ? Math.min(3.4, 19.5 / (rows - 1)) : 3.3;
        const startX = 8.5;

        orderIndices.forEach((origIdx, slotIdx) => {
            const col = slotIdx % cols;
            const row = Math.floor(slotIdx / cols);
            const x = startX + col * colSpacing;
            const y = ((rows - 1) / 2 - row) * rowSpacing;
            // Gentle concave arc wrapping toward the camera
            const colNorm = cols > 1 ? col / (cols - 1) : 0.5;
            const z = Math.sin(colNorm * Math.PI) * 3.5 + (row % 2 === 0 ? 0.6 : -0.6);
            formationMap.set(origIdx, { pos: new THREE.Vector3(x, y, z), slotIdx });
        });

        asteroids.forEach((data, idx) => {
            const orbitRadius = _mapDistance(data.distance_km);
            // Evenly aligned angular spacing (no random clumps)
            const startAngle  = (idx / total) * Math.PI * 2;
            // Organized gentle alternating inclinations (±10°)
            const inclination = ((idx % 5) - 2) * 0.085;
            const ascendNode  = (idx % 6) * (Math.PI / 6);
            const orbitQuat   = new THREE.Quaternion().setFromEuler(
                new THREE.Euler(inclination, ascendNode, 0, 'XYZ')
            );
            const orbitSpeed  = _mapSpeed(data.speed_kmh, orbitRadius);
            const size        = _mapSize(data.diameter_km);
            const isHazardous = data.hazardous;

            // ── Realistic grey/ash asteroid mesh ──
            const rockColor = ROCK_PALETTE[idx % ROCK_PALETTE.length];
            const geo = _createAsteroidGeometry(size, idx + 1);
            const mat = new THREE.MeshPhongMaterial({
                color: rockColor,
                emissive: 0x2a2927,
                emissiveIntensity: 0.44,
                specular: 0x525250,
                shininess: 8,
                flatShading: true
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.userData = { data, idx };

            mesh.rotation.set(
                (idx * 0.7) % Math.PI,
                (idx * 1.1) % Math.PI,
                (idx * 0.5) % Math.PI
            );

            // ── Small aligned status dot straight above each rock (world +Y) ──
            const dotSprite = new THREE.Sprite(isHazardous ? _hazardDotMat : _safeDotMat);
            const baseDotScale = isHazardous ? 0.62 : 0.48;
            dotSprite.scale.set(baseDotScale, baseDotScale, 1);
            dotSprite.position.set(0, size + 0.48, 0);

            // ── Invisible hit-sphere for comfortable hovering/clicking ──
            const hitMesh = new THREE.Mesh(_hitGeo, _hitMat);
            const hitRadius = Math.max(size * 1.55, 0.72);
            hitMesh.scale.setScalar(hitRadius);

            // World-space nodeGroup (keeps status dot aligned straight up everywhere)
            const nodeGroup = new THREE.Group();
            nodeGroup.add(mesh);
            nodeGroup.add(dotSprite);
            nodeGroup.add(hitMesh);

            // Initial world position on aligned orbit
            _orbitVec.set(
                Math.cos(startAngle) * orbitRadius,
                0,
                Math.sin(startAngle) * orbitRadius
            ).applyQuaternion(orbitQuat);
            nodeGroup.position.copy(_orbitVec);
            _scene.add(nodeGroup);

            // ── Orbit Path Line ──
            const orbitLine = _buildOrbitLine(orbitRadius, ascendNode, inclination);
            const formInfo = formationMap.get(idx);

            _objects.push({
                nodeGroup, mesh, hitMesh, dotSprite, orbitLine, data,
                orbitRadius, orbitSpeed, orbitQuat,
                angle: startAngle,
                baseDotScale,
                idx,
                slotIdx: formInfo.slotIdx,
                formationPos: formInfo.pos,
                blend: _formationActive ? 1 : 0,
                visible: true
            });
        });
    }

    // ─── Private: Orbit line ──────────────────────────────────────────────
    function _buildOrbitLine(radius, ascendNode, inclination) {
        const SEGMENTS = 128;
        const pts = [];
        for (let i = 0; i <= SEGMENTS; i++) {
            const a = (i / SEGMENTS) * Math.PI * 2;
            pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
        }
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineBasicMaterial({
            color: 0x8e9aab,
            transparent: true,
            opacity: _formationActive ? 0 : 0.08,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });
        const line = new THREE.Line(geo, mat);
        line.rotation.y = ascendNode;
        line.rotation.x = inclination;
        _scene.add(line);
        return line;
    }

    // ─── Public: Side formation controls (3-finger tap) ───────────────────
    function setFormation(active) {
        _formationActive = !!active;
        _formationTime = performance.now() * 0.001;
        return _formationActive;
    }

    function toggleFormation() {
        return setFormation(!_formationActive);
    }

    function isFormationActive() {
        return _formationActive;
    }

    // ─── Public: Per-frame update ─────────────────────────────────────────
    function update() {
        const t = performance.now() * 0.001;
        const elapsed = Math.max(0, t - _formationTime);

        _objects.forEach(obj => {
            if (!obj.visible) return;

            // Advance orbital angle gently (paused while cleanly parked in formation)
            const orbitAdvance = 1 - obj.blend * 0.92;
            obj.angle += obj.orbitSpeed * orbitAdvance;

            // Compute orbital target position in world space
            _orbitVec.set(
                Math.cos(obj.angle) * obj.orbitRadius,
                0,
                Math.sin(obj.angle) * obj.orbitRadius
            ).applyQuaternion(obj.orbitQuat);

            // Staggered cascading wave transition toward side formation or back to orbit
            const delay = obj.slotIdx * 0.012;
            const targetBlend = _formationActive ? 1 : 0;
            if (elapsed >= delay) {
                obj.blend += (targetBlend - obj.blend) * 0.085;
                if (Math.abs(targetBlend - obj.blend) < 0.001) obj.blend = targetBlend;
            }

            // Smooth eased curve between orbit and curved showcase formation
            const e = obj.blend * obj.blend * (3 - 2 * obj.blend);

            _formVec.copy(obj.formationPos);
            if (e > 0.01) {
                // Subtle living float while parked in formation
                _formVec.y += Math.sin(t * 1.4 + obj.slotIdx * 0.55) * 0.24 * e;
            }

            obj.nodeGroup.position.lerpVectors(_orbitVec, _formVec, e);

            // Tumble the rock itself (faster showcase spin in formation)
            const spinBoost = 1 + e * 0.9;
            obj.mesh.rotation.x += 0.004 * spinBoost;
            obj.mesh.rotation.y += 0.006 * spinBoost;

            // Subtle pulse on hazardous indicator dot (stronger in formation)
            if (obj.data.hazardous) {
                const amp = 0.22 + e * 0.10;
                const s = obj.baseDotScale * (1 + amp * Math.sin(t * 3.8 + obj.slotIdx * 0.7));
                obj.dotSprite.scale.set(s, s, 1);
            }

            // Smoothly fade orbit lines away in side formation
            const baseOpacity = obj === _selectedObj
                ? 0.72
                : (obj === _hoveredObj ? 0.45 : 0.08);
            const targetOpacity = baseOpacity * (1 - e);
            obj.orbitLine.material.opacity += (targetOpacity - obj.orbitLine.material.opacity) * 0.12;
        });
    }

    // ─── Public: Filter by search query ──────────────────────────────────
    function filterByQuery(query) {
        const q = query.toLowerCase().trim();
        _objects.forEach(obj => {
            const match = !q || obj.data.name.toLowerCase().includes(q);
            obj.visible = match;
            obj.nodeGroup.visible = match;
            obj.orbitLine.visible = match;
        });

        if (_hoveredObj && !_hoveredObj.visible) {
            _unhover(_hoveredObj);
            _hoveredObj = null;
            if (_onHoverCb) _onHoverCb(null);
            _renderer.domElement.style.cursor = 'default';
        }
    }

    // ─── Public: Clear all ────────────────────────────────────────────────
    function clearAll() {
        _objects.forEach(obj => {
            _scene.remove(obj.nodeGroup);
            _scene.remove(obj.orbitLine);
            obj.mesh.geometry.dispose();
            obj.mesh.material.dispose();
            obj.orbitLine.geometry.dispose();
            obj.orbitLine.material.dispose();
        });
        _objects = [];
        _hoveredObj = null;
        _selectedObj = null;
        if (_onHoverCb) _onHoverCb(null);
    }

    // ─── Private: Pointer tracking (distinguish click vs rotate drag) ────
    function _onPointerDown(e) {
        _downX = e.clientX;
        _downY = e.clientY;
    }

    function _updateMouse(e) {
        const rect = _renderer.domElement.getBoundingClientRect();
        _mouse.x = ((e.clientX - rect.left) / rect.width)  * 2 - 1;
        _mouse.y = -((e.clientY - rect.top)  / rect.height) * 2 + 1;
    }

    // ─── Private: Mouse move (hover) ─────────────────────────────────────
    function _onMouseMove(e) {
        _updateMouse(e);

        _raycaster.setFromCamera(_mouse, _camera);
        const targets = _objects.filter(o => o.visible).map(o => o.hitMesh);
        const hits    = _raycaster.intersectObjects(targets);

        if (hits.length > 0) {
            const hitObj = _objects.find(o => o.hitMesh === hits[0].object);
            if (hitObj) {
                if (hitObj !== _hoveredObj) {
                    if (_hoveredObj) _unhover(_hoveredObj);
                    _hoveredObj = hitObj;
                    _hover(hitObj);
                }
                if (_onHoverCb) _onHoverCb(hitObj.data, e.clientX, e.clientY);
            }
            _renderer.domElement.style.cursor = 'pointer';
        } else {
            if (_hoveredObj) {
                _unhover(_hoveredObj);
                _hoveredObj = null;
                if (_onHoverCb) _onHoverCb(null);
            }
            _renderer.domElement.style.cursor = 'default';
        }
    }

    // ─── Private: Mouse click (select) ───────────────────────────────────
    function _onMouseClick(e) {
        const dx = e.clientX - _downX;
        const dy = e.clientY - _downY;
        if (dx * dx + dy * dy > 25) return;

        _updateMouse(e);
        _raycaster.setFromCamera(_mouse, _camera);
        const targets = _objects.filter(o => o.visible).map(o => o.hitMesh);
        const hits    = _raycaster.intersectObjects(targets);

        if (hits.length > 0) {
            const hitObj = _objects.find(o => o.hitMesh === hits[0].object);
            if (hitObj) {
                if (_selectedObj && _selectedObj !== hitObj) {
                    _resetOrbitStyle(_selectedObj);
                }
                _selectedObj = hitObj;
                hitObj.orbitLine.material.color.setHex(hitObj.data.hazardous ? 0xff3860 : 0x00c8ff);

                if (_onClickCb) _onClickCb(hitObj.data);
            }
        }
    }

    // ─── Private: Geometry & Status-Dot Helpers ──────────────────────────
    function _createDotTexture(coreColor, midColor, outerColor) {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const c = size / 2;
        const grad = ctx.createRadialGradient(c, c, 2, c, c, c);
        grad.addColorStop(0.0, coreColor);
        grad.addColorStop(0.32, coreColor);
        grad.addColorStop(0.48, midColor);
        grad.addColorStop(1.0, outerColor);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
        return new THREE.CanvasTexture(canvas);
    }

    function _createAsteroidGeometry(size, seed) {
        const geo = new THREE.IcosahedronGeometry(size, 0);
        const pos = geo.attributes.position;
        const vertexOffsets = new Map();

        const hash = n => {
            const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453123;
            return s - Math.floor(s);
        };

        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const y = pos.getY(i);
            const z = pos.getZ(i);
            const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;

            let factor = vertexOffsets.get(key);
            if (factor === undefined) {
                factor = 0.78 + hash(x * 13.7 + y * 29.3 + z * 41.9) * 0.44;
                vertexOffsets.set(key, factor);
            }
            pos.setXYZ(i, x * factor, y * factor, z * factor);
        }

        pos.needsUpdate = true;
        geo.computeVertexNormals();
        return geo;
    }

    // ─── Private: Hover FX ────────────────────────────────────────────────
    function _resetOrbitStyle(obj) {
        obj.orbitLine.material.color.setHex(0x8e9aab);
    }

    function _hover(obj) {
        if (obj !== _selectedObj) {
            obj.orbitLine.material.color.setHex(obj.data.hazardous ? 0xff3860 : 0x00c8ff);
        }
        obj.mesh.material.emissiveIntensity = 0.9;
    }

    function _unhover(obj) {
        if (obj !== _selectedObj) _resetOrbitStyle(obj);
        obj.mesh.material.emissiveIntensity = 0.44;
    }

    // ─── Private: Scaling helpers ─────────────────────────────────────────
    function _mapDistance(distKm) {
        const logMin = Math.log10(150000);      // 150,000 km
        const logMax = Math.log10(80000000);    // 80,000,000 km
        const val = Math.log10(Math.max(150000, Math.min(80000000, distKm)));
        const t = (val - logMin) / (logMax - logMin);
        return MIN_ORBIT + t * (MAX_ORBIT - MIN_ORBIT);
    }

    function _mapSpeed(speedKmh, orbitRadius) {
        const base = 0.00022;
        const speedFactor = 0.5 + (speedKmh / 150000) * 0.8;
        const radiusFactor = MIN_ORBIT / orbitRadius;
        return base * speedFactor * Math.sqrt(radiusFactor) * (0.8 + Math.random() * 0.4);
    }

    // Larger sculpted asteroids (clamped log scale: 5m → 2km → 0.52–1.12)
    function _mapSize(diameterKm) {
        if (!diameterKm || diameterKm <= 0) return 0.56;
        const logMin = Math.log10(0.005); // 5 m
        const logMax = Math.log10(2.0);   // 2 km
        const clamped = Math.max(0.005, Math.min(2.0, diameterKm));
        const t = (Math.log10(clamped) - logMin) / (logMax - logMin); // guaranteed [0, 1]
        return 0.52 + t * 0.60; // 0.52 → 1.12 (~8.4%–18.1% of Earth's radius of 6.2)
    }

    // ─── Public API ───────────────────────────────────────────────────────
    return {
        init, buildAll, update, clearAll, filterByQuery,
        setFormation, toggleFormation, isFormationActive
    };
})();
