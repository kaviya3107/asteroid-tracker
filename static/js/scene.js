// scene.js — Three.js Scene Manager
// Handles: renderer, camera, Earth, starfield, lights, OrbitControls, animation loop

const SceneManager = (() => {
    let renderer, scene, camera, controls, animFrameId;
    let earthGroup = null;
    let starsPoints = null;
    let loopCallback = null;
    let earthTargetX = 0;
    let _rotVelTheta = 0;
    let _rotVelPhi = 0;
    let _pulseMeshes = [];
    let _camGoalPos = null;
    let _camGoalTarget = null;
    const _spherical = new THREE.Spherical();
    const _camOffset = new THREE.Vector3();

    // ─── Public: Initialise ───────────────────────────────────────────────
    function init(canvas) {
        // Renderer
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

        // Scene
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0x020310);
        scene.fog = new THREE.FogExp2(0x020310, 0.0008);

        // Camera (framed so Earth, larger asteroids, and side formation all fit without zooming)
        camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 2000);
        camera.position.set(0, 18, 58);
        camera.lookAt(0, 0, 0);

        // OrbitControls — zooming disabled; 1- or 2-finger drags rotate smoothly
        controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.06;
        controls.enableZoom = false;
        controls.enablePan = false;
        controls.enableRotate = true;
        controls.touches = {
            ONE: THREE.TOUCH.ROTATE,
            TWO: THREE.TOUCH.ROTATE
        };

        // 2-finger trackpad swipe rotates instead of zooming/scrolling
        renderer.domElement.addEventListener('wheel', _onWheel, { passive: false });
        // Cancel automatic camera glide if the user manually grabs/rotates
        controls.addEventListener('start', _cancelCameraGlide);

        // Lighting
        _setupLights();

        // World
        _buildStarfield();
        _buildEarth();

        // Resize handler
        window.addEventListener('resize', _onResize);
    }

    // ─── Private: 2-finger wheel/trackpad → smooth orbital rotation ──────
    function _onWheel(e) {
        e.preventDefault();
        // Ignore browser pinch-zoom (ctrl + wheel) so zoom stays disabled
        if (e.ctrlKey) return;

        _cancelCameraGlide();
        const SPEED = 0.0028;
        _rotVelTheta += e.deltaX * SPEED;
        _rotVelPhi   += e.deltaY * SPEED;
    }

    function _cancelCameraGlide() {
        _camGoalPos = null;
        _camGoalTarget = null;
    }

    // ─── Public: Smoothly glide camera & look-target (e.g. gather zoom-in)
    function setCameraGoal(pos, target) {
        _rotVelTheta = 0;
        _rotVelPhi = 0;
        _camGoalPos = new THREE.Vector3(pos.x, pos.y, pos.z);
        _camGoalTarget = new THREE.Vector3(target.x, target.y, target.z);
    }

    // ─── Public: Glide Earth left/center for side formation mode ─────────
    function setEarthOffset(x) {
        earthTargetX = x;
    }

    // ─── Public: Trigger sci-fi pulse ring from Earth ────────────────────
    function triggerPulse(colorHex = 0x00c8ff) {
        const geo = new THREE.RingGeometry(6.6, 7.1, 72);
        const mat = new THREE.MeshBasicMaterial({
            color: colorHex,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.78,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });
        const ring = new THREE.Mesh(geo, mat);
        ring.position.set(earthGroup ? earthGroup.position.x : 0, 0, 0);
        ring.lookAt(camera.position);
        scene.add(ring);
        _pulseMeshes.push({ mesh: ring, age: 0, maxAge: 0.95 });
    }

    // ─── Private: Lighting ────────────────────────────────────────────────
    function _setupLights() {
        // Deep space ambient
        const ambient = new THREE.AmbientLight(0x11224a, 1.2);
        scene.add(ambient);

        // Simulated sunlight
        const sunLight = new THREE.DirectionalLight(0xffe8c0, 2.8);
        sunLight.position.set(80, 40, 60);
        scene.add(sunLight);

        // Cool rim light (opposite side)
        const rimLight = new THREE.DirectionalLight(0x2244ff, 0.5);
        rimLight.position.set(-60, -20, -50);
        scene.add(rimLight);

        // Earth self-glow (very subtle warm point)
        const earthGlow = new THREE.PointLight(0x4488ff, 0.5, 24);
        earthGlow.position.set(0, 0, 0);
        scene.add(earthGlow);
    }

    // ─── Private: Starfield ───────────────────────────────────────────────
    function _buildStarfield() {
        const COUNT = 7000;
        const positions = new Float32Array(COUNT * 3);

        for (let i = 0; i < COUNT; i++) {
            // Distribute uniformly on a large sphere shell
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            const r = 600 + Math.random() * 600;
            positions[i * 3]     = r * Math.sin(phi) * Math.cos(theta);
            positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
            positions[i * 3 + 2] = r * Math.cos(phi);
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

        const mat = new THREE.PointsMaterial({
            color: 0xffffff,
            size: 0.85,
            transparent: true,
            opacity: 0.88,
            sizeAttenuation: true
        });

        starsPoints = new THREE.Points(geo, mat);
        scene.add(starsPoints);
    }

    // ─── Private: Earth ───────────────────────────────────────────────────
    function _buildEarth() {
        earthGroup = new THREE.Group();

        // --- Procedural Earth texture (canvas) ---
        const texCanvas = document.createElement('canvas');
        texCanvas.width = 1024;
        texCanvas.height = 512;
        const ctx = texCanvas.getContext('2d');

        // Deep ocean base
        const oceanGrad = ctx.createLinearGradient(0, 0, 0, 512);
        oceanGrad.addColorStop(0, '#0a2a5e');
        oceanGrad.addColorStop(0.5, '#0d3b7a');
        oceanGrad.addColorStop(1, '#071e45');
        ctx.fillStyle = oceanGrad;
        ctx.fillRect(0, 0, 1024, 512);

        // Ocean sheen
        const sheen = ctx.createRadialGradient(600, 200, 50, 600, 200, 400);
        sheen.addColorStop(0, 'rgba(30, 120, 220, 0.3)');
        sheen.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, 1024, 512);

        // Continents
        ctx.fillStyle = '#2d7a50';

        // North America
        ctx.beginPath();
        ctx.moveTo(155, 128);
        ctx.bezierCurveTo(190, 75, 270, 65, 295, 118);
        ctx.bezierCurveTo(318, 162, 308, 215, 272, 255);
        ctx.bezierCurveTo(252, 283, 200, 312, 182, 364);
        ctx.bezierCurveTo(192, 395, 212, 430, 202, 455);
        ctx.bezierCurveTo(158, 442, 136, 418, 126, 378);
        ctx.bezierCurveTo(108, 316, 112, 258, 128, 208);
        ctx.bezierCurveTo(140, 168, 148, 148, 155, 128);
        ctx.fill();

        // Greenland
        ctx.beginPath();
        ctx.ellipse(295, 74, 28, 48, 0.2, 0, Math.PI * 2);
        ctx.fill();

        // South America
        ctx.beginPath();
        ctx.moveTo(228, 278);
        ctx.bezierCurveTo(258, 262, 298, 262, 314, 288);
        ctx.bezierCurveTo(336, 322, 330, 382, 304, 424);
        ctx.bezierCurveTo(282, 458, 250, 472, 224, 462);
        ctx.bezierCurveTo(198, 446, 183, 415, 188, 378);
        ctx.bezierCurveTo(195, 338, 212, 298, 228, 278);
        ctx.fill();

        // Europe
        ctx.beginPath();
        ctx.moveTo(492, 96);
        ctx.bezierCurveTo(514, 78, 556, 82, 572, 108);
        ctx.bezierCurveTo(584, 132, 574, 164, 552, 178);
        ctx.bezierCurveTo(540, 188, 510, 188, 498, 172);
        ctx.bezierCurveTo(482, 156, 478, 122, 492, 96);
        ctx.fill();

        // Africa
        ctx.beginPath();
        ctx.moveTo(508, 192);
        ctx.bezierCurveTo(534, 175, 572, 175, 592, 202);
        ctx.bezierCurveTo(624, 244, 626, 306, 604, 368);
        ctx.bezierCurveTo(582, 408, 550, 436, 534, 434);
        ctx.bezierCurveTo(512, 424, 496, 392, 492, 360);
        ctx.bezierCurveTo(482, 308, 484, 248, 508, 192);
        ctx.fill();

        // Asia (large)
        ctx.beginPath();
        ctx.moveTo(572, 88);
        ctx.bezierCurveTo(655, 58, 758, 56, 826, 88);
        ctx.bezierCurveTo(888, 112, 916, 144, 924, 175);
        ctx.bezierCurveTo(934, 205, 916, 234, 882, 244);
        ctx.bezierCurveTo(842, 258, 802, 252, 762, 242);
        ctx.bezierCurveTo(732, 232, 702, 222, 682, 244);
        ctx.bezierCurveTo(660, 258, 652, 283, 622, 282);
        ctx.bezierCurveTo(592, 282, 575, 262, 570, 242);
        ctx.bezierCurveTo(554, 202, 553, 142, 572, 88);
        ctx.fill();

        // Indian subcontinent
        ctx.beginPath();
        ctx.ellipse(678, 300, 28, 54, 0.1, 0, Math.PI * 2);
        ctx.fill();

        // Southeast Asia / Indonesia blobs
        ctx.beginPath();
        ctx.ellipse(800, 310, 22, 12, 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(840, 325, 18, 10, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(870, 318, 14, 9, 0.2, 0, Math.PI * 2);
        ctx.fill();

        // Australia
        ctx.beginPath();
        ctx.ellipse(832, 384, 68, 50, 0.18, 0, Math.PI * 2);
        ctx.fill();

        // Polar ice caps
        ctx.fillStyle = '#cce4ff';
        ctx.beginPath();
        ctx.ellipse(512, 498, 230, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(512, 14, 195, 22, 0, 0, Math.PI * 2);
        ctx.fill();

        // Cloud patches
        ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
        const cloudData = [
            [120, 150, 85, 18], [400, 100, 110, 20], [600, 320, 90, 16],
            [800, 200, 120, 22], [300, 360, 70, 14], [700, 440, 95, 18],
            [170, 280, 60, 12], [920, 130, 80, 15], [500, 440, 105, 19],
            [240, 80, 75, 14], [660, 160, 88, 17], [440, 360, 68, 13]
        ];
        cloudData.forEach(([cx, cy, rx, ry]) => {
            ctx.beginPath();
            ctx.ellipse(cx, cy, rx, ry, Math.random() * Math.PI, 0, Math.PI * 2);
            ctx.fill();
        });

        const tex = new THREE.CanvasTexture(texCanvas);

        // Earth sphere (scaled much larger relative to asteroids)
        const earthGeo = new THREE.SphereGeometry(6.2, 64, 64);
        const earthMat = new THREE.MeshPhongMaterial({
            map: tex,
            specular: new THREE.Color(0x2255aa),
            shininess: 30,
            emissive: new THREE.Color(0x061830),
            emissiveIntensity: 0.5
        });
        const earthMesh = new THREE.Mesh(earthGeo, earthMat);
        earthGroup.add(earthMesh);

        // Atmosphere inner glow
        const atmosGeo = new THREE.SphereGeometry(6.48, 64, 64);
        const atmosMat = new THREE.MeshPhongMaterial({
            color: 0x3377ff,
            emissive: 0x001155,
            transparent: true,
            opacity: 0.22,
            side: THREE.FrontSide,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });
        earthGroup.add(new THREE.Mesh(atmosGeo, atmosMat));

        // Atmosphere outer halo
        const haloGeo = new THREE.SphereGeometry(7.0, 64, 64);
        const haloMat = new THREE.MeshPhongMaterial({
            color: 0x1144cc,
            transparent: true,
            opacity: 0.08,
            side: THREE.BackSide,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });
        earthGroup.add(new THREE.Mesh(haloGeo, haloMat));

        scene.add(earthGroup);
    }

    // ─── Public: Start render loop ────────────────────────────────────────
    function startLoop(callback) {
        loopCallback = callback;
        _loop();
    }

    let _lastFrameTime = performance.now();

    function _loop() {
        animFrameId = requestAnimationFrame(_loop);

        const now = performance.now();
        const dt = Math.min(0.05, (now - _lastFrameTime) * 0.001);
        _lastFrameTime = now;

        // Apply damped 2-finger trackpad rotation (no zoom)
        if (Math.abs(_rotVelTheta) > 0.00005 || Math.abs(_rotVelPhi) > 0.00005) {
            _camOffset.copy(camera.position).sub(controls.target);
            _spherical.setFromVector3(_camOffset);
            _spherical.theta -= _rotVelTheta;
            _spherical.phi = Math.max(0.14, Math.min(Math.PI - 0.14, _spherical.phi - _rotVelPhi));
            _camOffset.setFromSpherical(_spherical);
            camera.position.copy(controls.target).add(_camOffset);
            _rotVelTheta *= 0.84;
            _rotVelPhi   *= 0.84;
        }

        // Smooth camera glide (for gather zoom-in / return to orbit)
        if (_camGoalPos && _camGoalTarget) {
            camera.position.lerp(_camGoalPos, 0.065);
            controls.target.lerp(_camGoalTarget, 0.065);
            if (camera.position.distanceTo(_camGoalPos) < 0.08 &&
                controls.target.distanceTo(_camGoalTarget) < 0.08) {
                camera.position.copy(_camGoalPos);
                controls.target.copy(_camGoalTarget);
                _cancelCameraGlide();
            }
        }

        controls.update();

        // Slow Earth rotation + smooth horizontal glide for formation mode
        if (earthGroup) {
            earthGroup.rotation.y += 0.0007;
            earthGroup.position.x += (earthTargetX - earthGroup.position.x) * 0.065;
        }

        // Update expanding sci-fi pulse rings
        for (let i = _pulseMeshes.length - 1; i >= 0; i--) {
            const p = _pulseMeshes[i];
            p.age += dt;
            const prog = Math.min(1, p.age / p.maxAge);
            const eased = 1 - Math.pow(1 - prog, 3);
            p.mesh.scale.setScalar(1 + eased * 4.8);
            p.mesh.material.opacity = (1 - prog) * 0.75;
            p.mesh.lookAt(camera.position);
            if (prog >= 1) {
                scene.remove(p.mesh);
                p.mesh.geometry.dispose();
                p.mesh.material.dispose();
                _pulseMeshes.splice(i, 1);
            }
        }

        // Very slow star drift
        if (starsPoints) starsPoints.rotation.y += 0.00004;

        if (loopCallback) loopCallback();
        renderer.render(scene, camera);
    }

    // ─── Public: Smoothly reset camera facing front ──────────────────────
    function resetView() {
        setCameraGoal({ x: 0, y: 18, z: 58 }, { x: 0, y: 0, z: 0 });
    }

    // ─── Public: Stop loop ────────────────────────────────────────────────
    function stopLoop() {
        if (animFrameId) cancelAnimationFrame(animFrameId);
    }

    // ─── Private: Resize ─────────────────────────────────────────────────
    function _onResize() {
        if (!camera || !renderer) return;
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    }

    // ─── Public: Getters ──────────────────────────────────────────────────
    return {
        init,
        startLoop,
        stopLoop,
        setEarthOffset,
        setCameraGoal,
        triggerPulse,
        resetView,
        getScene:    () => scene,
        getCamera:   () => camera,
        getRenderer: () => renderer,
        getControls: () => controls
    };
})();
