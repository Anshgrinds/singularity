/**
 * Singularity — Main Observatory Controller
 *
 * Orchestrates WebGL2 ray tracing, smooth preset morphing, live GR telemetry,
 * Physics Lab controls, Geodesic / LIGO overlays, 4K PNG capture, and WebM recording.
 */

import { SingularityRenderer } from './renderer.js';
import { OrbitalCamera } from './camera.js';
import { PRESETS, getPresetById } from './presets.js';
import { GeodesicInspector, GravitationalWaveScope } from './overlays.js';
import {
    schwarzschildRadiusKm,
    kerrIscoOverRs,
    gravitationalTimeDilation,
    gravitationalRedshift,
    relativisticShiftFactor,
    formatAstrophysicalDistance,
    formatSolarMass,
} from './physics.js';

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

function lerp(a, b, t) {
    return a + (b - a) * t;
}

class SingularityApp {
    constructor() {
        this.canvas = document.getElementById('gl-canvas');
        this.renderer = new SingularityRenderer(this.canvas);
        this.camera = new OrbitalCamera(this.canvas);

        this.geodesicInspector = new GeodesicInspector(document.getElementById('geodesic-canvas'));
        this.gwScope = new GravitationalWaveScope(document.getElementById('gw-canvas'));

        this.activePreset = PRESETS[0];
        this.paused = false;
        this.hudHidden = false;
        this.drawerOpen = false;
        this.isRecording = false;
        this.mediaRecorder = null;
        this.recordedChunks = [];

        // Live interpolated simulation state
        this.state = {
            simTime: 0.0,
            mode: this.activePreset.mode,
            massSolar: this.activePreset.massSolar,
            spin: this.activePreset.spin,
            diskInner: this.activePreset.diskInner,
            diskOuter: this.activePreset.diskOuter,
            diskTempK: this.activePreset.diskTempK,
            diskDensity: this.activePreset.diskDensity,
            doppler: this.activePreset.doppler,
            jetPower: this.activePreset.jetPower,
            starBrightness: this.activePreset.starBrightness,
            exposure: this.activePreset.exposure,
            bloomStrength: this.activePreset.bloomStrength,
            ehtMode: this.activePreset.ehtMode,
            ehtModeBlend: 0.0,
            showGeodesics: this.activePreset.showGeodesics,
            showGwScope: this.activePreset.showGwScope,
            quality: 1, // 0=Performance, 1=Balanced, 2=Ultra
        };

        // Smooth morph targets
        this.target = { ...this.state };

        // FPS & telemetry timing
        this.lastFrameTs = performance.now();
        this.fpsAccum = 0;
        this.fpsFrames = 0;
        this.displayFps = 60;
        this.displayMs = 16.6;
        this.lastHudUpdate = 0;

        this._buildPresetDock();
        this._bindControls();
        this._bindKeyboard();
        this._applyUrlParameters();
        this._syncUIFromTarget();
        this._handleResize();

        window.addEventListener('resize', () => this._handleResize());

        // Expose clean automation handle for deterministic screenshots & scripting
        window.__SINGULARITY__ = {
            setPreset: (id, immediate = true) => this.applyPreset(getPresetById(id), immediate),
            setState: (patch) => {
                Object.assign(this.target, patch);
                Object.assign(this.state, patch);
                if (patch.ehtMode !== undefined) {
                    this.state.ehtModeBlend = patch.ehtMode ? 1.0 : 0.0;
                }
                this._syncUIFromTarget();
            },
            setCamera: (cam, immediate = true) => this.camera.setTarget(cam, immediate),
            setHudHidden: (hidden) => this.setHudHidden(hidden),
            setDrawerOpen: (open) => this.setDrawerOpen(open),
            setAutoOrbit: (on) => { this.camera.autoOrbit = Boolean(on); this._syncUIFromTarget(); },
            stepAndRender: (simTime) => {
                this.state.simTime = simTime;
                this.camera.update(0.016, true);
                this.renderer.resize(window.innerWidth, window.innerHeight, this.state.quality);
                this.renderer.render(this.state, this.camera.getCameraVectors());
                this._updateTelemetry(true);
                this._drawOverlays();
            },
            getTelemetry: () => this._computeTelemetrySnapshot(),
            gpuInfo: this.renderer.gpuInfo,
        };

        this._loop(performance.now());
    }

    _buildPresetDock() {
        const dock = document.getElementById('preset-dock');
        dock.innerHTML = '';
        PRESETS.forEach((preset, idx) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'preset-btn';
            btn.dataset.presetId = preset.id;
            btn.innerHTML = `<span class="preset-key">${idx + 1}</span><span>${preset.name}</span>`;
            btn.addEventListener('click', () => this.applyPreset(preset, false));
            dock.appendChild(btn);
        });
    }

    applyPreset(preset, immediate = false) {
        this.activePreset = preset;
        this.target.mode = preset.mode;
        this.target.massSolar = preset.massSolar;
        this.target.spin = preset.spin;
        this.target.diskInner = preset.diskInner;
        this.target.diskOuter = preset.diskOuter;
        this.target.diskTempK = preset.diskTempK;
        this.target.diskDensity = preset.diskDensity;
        this.target.doppler = preset.doppler;
        this.target.jetPower = preset.jetPower;
        this.target.starBrightness = preset.starBrightness;
        this.target.exposure = preset.exposure;
        this.target.bloomStrength = preset.bloomStrength;
        this.target.ehtMode = preset.ehtMode;
        this.target.showGeodesics = preset.showGeodesics;
        this.target.showGwScope = preset.showGwScope;

        this.state.mode = preset.mode;
        this.state.massSolar = preset.massSolar;
        this.state.ehtMode = preset.ehtMode;
        this.state.showGeodesics = preset.showGeodesics;
        this.state.showGwScope = preset.showGwScope;

        if (immediate) {
            Object.assign(this.state, this.target);
            this.state.ehtModeBlend = preset.ehtMode ? 1.0 : 0.0;
        }

        this.camera.setTarget(preset.camera, immediate);
        this._syncUIFromTarget();
    }

    _applyUrlParameters() {
        const params = new URLSearchParams(window.location.search);
        const presetId = params.get('preset');
        if (presetId) {
            this.applyPreset(getPresetById(presetId), true);
        } else {
            this.applyPreset(PRESETS[0], true);
        }
        if (params.get('eht') === '1') {
            this.target.ehtMode = true;
            this.state.ehtMode = true;
            this.state.ehtModeBlend = 1.0;
        }
        if (params.get('geodesics') === '1') {
            this.target.showGeodesics = true;
            this.state.showGeodesics = true;
        }
        if (params.get('gw') === '1') {
            this.target.showGwScope = true;
            this.state.showGwScope = true;
        }
        if (params.get('quality') !== null) {
            const q = Number(params.get('quality'));
            if (q >= 0 && q <= 2) {
                this.state.quality = q;
                this.target.quality = q;
            }
        }
        if (params.get('hud') === '0') {
            this.setHudHidden(true);
        }
        if (params.get('drawer') === '1') {
            this.setDrawerOpen(true);
        }
        if (params.get('orbit') === '0') {
            this.camera.autoOrbit = false;
        }
        if (params.get('t') !== null) {
            const t = Number(params.get('t'));
            if (Number.isFinite(t)) this.state.simTime = t;
        }
    }

    _bindControls() {
        const bindSlider = (id, key, fmt, onChange = null) => {
            const el = document.getElementById(id);
            const out = document.getElementById(`${id}-val`);
            if (!el) return;
            el.addEventListener('input', () => {
                const v = parseFloat(el.value);
                this.target[key] = v;
                this.state[key] = v;
                if (out) out.textContent = fmt(v);
                if (onChange) onChange(v);
            });
        };

        bindSlider('ctrl-spin', 'spin', (v) => `${v.toFixed(3)} a*`, (spin) => {
            // Link inner disk visually toward Kerr ISCO so high spin pulls plasma inward!
            const isco = kerrIscoOverRs(spin, true);
            const inner = Math.max(1.28, Math.min(2.6, 1.15 + isco * 0.42));
            this.target.diskInner = inner;
        });
        bindSlider('ctrl-temp', 'diskTempK', (v) => `${Math.round(v).toLocaleString()} K`);
        bindSlider('ctrl-density', 'diskDensity', (v) => `${v.toFixed(2)}x`);
        bindSlider('ctrl-doppler', 'doppler', (v) => `${Math.round(v * 100)}%`);
        bindSlider('ctrl-jets', 'jetPower', (v) => `${Math.round(v * 100)}%`);
        bindSlider('ctrl-bloom', 'bloomStrength', (v) => `${v.toFixed(2)}`);
        bindSlider('ctrl-exposure', 'exposure', (v) => `${v.toFixed(2)} EV`);

        const bindToggle = (id, handler) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('change', () => handler(el.checked));
        };

        bindToggle('toggle-orbit', (on) => { this.camera.autoOrbit = on; });
        bindToggle('toggle-eht', (on) => { this.target.ehtMode = on; this.state.ehtMode = on; });
        bindToggle('toggle-geodesics', (on) => {
            this.target.showGeodesics = on;
            this.state.showGeodesics = on;
            this._updateOverlayVisibility();
        });
        bindToggle('toggle-gw', (on) => {
            this.target.showGwScope = on;
            this.state.showGwScope = on;
            this._updateOverlayVisibility();
        });

        // Quality selector pills
        document.querySelectorAll('[data-quality]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const q = Number(btn.dataset.quality);
                this.state.quality = q;
                this.target.quality = q;
                this._handleResize();
                this._syncUIFromTarget();
            });
        });

        // Top action buttons
        document.getElementById('btn-drawer').addEventListener('click', () => {
            this.setDrawerOpen(!this.drawerOpen);
        });
        document.getElementById('btn-close-drawer').addEventListener('click', () => {
            this.setDrawerOpen(false);
        });
        document.getElementById('btn-pause').addEventListener('click', () => {
            this.togglePause();
        });
        document.getElementById('btn-hud').addEventListener('click', () => {
            this.setHudHidden(!this.hudHidden);
        });
        document.getElementById('btn-snapshot').addEventListener('click', () => {
            this.captureSnapshot();
        });
        document.getElementById('btn-record').addEventListener('click', () => {
            this.toggleRecording();
        });
        document.getElementById('btn-reset-cam').addEventListener('click', () => {
            this.camera.setTarget(this.activePreset.camera, false);
        });
    }

    _bindKeyboard() {
        window.addEventListener('keydown', (e) => {
            if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
            if (e.metaKey || e.ctrlKey || e.altKey) return;

            const key = e.key.toLowerCase();
            if (key >= '1' && key <= '5') {
                const preset = PRESETS[Number(key) - 1];
                if (preset) this.applyPreset(preset, false);
            } else if (key === ' ') {
                e.preventDefault();
                this.togglePause();
            } else if (key === 'h') {
                this.setHudHidden(!this.hudHidden);
            } else if (key === 'g') {
                this.state.showGeodesics = !this.state.showGeodesics;
                this.target.showGeodesics = this.state.showGeodesics;
                this._syncUIFromTarget();
            } else if (key === 'w') {
                this.state.showGwScope = !this.state.showGwScope;
                this.target.showGwScope = this.state.showGwScope;
                this._syncUIFromTarget();
            } else if (key === 'e') {
                this.state.ehtMode = !this.state.ehtMode;
                this.target.ehtMode = this.state.ehtMode;
                this._syncUIFromTarget();
            } else if (key === 'r') {
                this.camera.setTarget(this.activePreset.camera, false);
            } else if (key === 's') {
                this.captureSnapshot();
            } else if (key === 'escape' && this.drawerOpen) {
                this.setDrawerOpen(false);
            }
        });
    }

    togglePause() {
        this.paused = !this.paused;
        const btn = document.getElementById('btn-pause');
        btn.setAttribute('aria-pressed', String(this.paused));
        btn.title = this.paused ? 'Resume Simulation (Space)' : 'Pause Simulation (Space)';
        btn.classList.toggle('is-active', this.paused);
    }

    setDrawerOpen(open) {
        this.drawerOpen = Boolean(open);
        const drawer = document.getElementById('physics-drawer');
        const btn = document.getElementById('btn-drawer');
        drawer.classList.toggle('is-open', this.drawerOpen);
        drawer.setAttribute('aria-hidden', String(!this.drawerOpen));
        btn.setAttribute('aria-expanded', String(this.drawerOpen));
        btn.classList.toggle('is-active', this.drawerOpen);
    }

    setHudHidden(hidden) {
        this.hudHidden = Boolean(hidden);
        document.body.classList.toggle('hud-hidden', this.hudHidden);
    }

    _updateOverlayVisibility() {
        const geoCard = document.getElementById('geodesic-card');
        const gwCard = document.getElementById('gw-card');
        geoCard.classList.toggle('is-visible', this.state.showGeodesics);
        gwCard.classList.toggle('is-visible', this.state.showGwScope);
    }

    _syncUIFromTarget() {
        const setSlider = (id, val, fmt) => {
            const el = document.getElementById(id);
            const out = document.getElementById(`${id}-val`);
            if (el) el.value = String(val);
            if (out) out.textContent = fmt(val);
        };

        setSlider('ctrl-spin', this.target.spin, (v) => `${v.toFixed(3)} a*`);
        setSlider('ctrl-temp', this.target.diskTempK, (v) => `${Math.round(v).toLocaleString()} K`);
        setSlider('ctrl-density', this.target.diskDensity, (v) => `${v.toFixed(2)}x`);
        setSlider('ctrl-doppler', this.target.doppler, (v) => `${Math.round(v * 100)}%`);
        setSlider('ctrl-jets', this.target.jetPower, (v) => `${Math.round(v * 100)}%`);
        setSlider('ctrl-bloom', this.target.bloomStrength, (v) => `${v.toFixed(2)}`);
        setSlider('ctrl-exposure', this.target.exposure, (v) => `${v.toFixed(2)} EV`);

        document.getElementById('toggle-orbit').checked = this.camera.autoOrbit;
        document.getElementById('toggle-eht').checked = this.target.ehtMode;
        document.getElementById('toggle-geodesics').checked = this.target.showGeodesics;
        document.getElementById('toggle-gw').checked = this.target.showGwScope;

        document.getElementById('active-preset-name').textContent = this.activePreset.name;
        document.getElementById('active-preset-sub').textContent = this.activePreset.subtitle;

        document.querySelectorAll('.preset-btn').forEach((btn) => {
            btn.classList.toggle('is-active', btn.dataset.presetId === this.activePreset.id);
        });
        document.querySelectorAll('[data-quality]').forEach((btn) => {
            btn.classList.toggle('is-active', Number(btn.dataset.quality) === this.state.quality);
        });

        this._updateOverlayVisibility();
    }

    _handleResize() {
        this.renderer.resize(window.innerWidth, window.innerHeight, this.state.quality);
    }

    _computeTelemetrySnapshot() {
        const rsKm = schwarzschildRadiusKm(this.state.massSolar);
        const iscoRs = kerrIscoOverRs(this.state.spin, true);
        const obsDistRs = this.camera.distance;
        const timeDilation = gravitationalTimeDilation(obsDistRs);
        const redshift = gravitationalRedshift(obsDistRs);
        const peakDoppler = relativisticShiftFactor(Math.max(1.45, this.state.diskInner * 1.15), 1.0);
        return {
            massLabel: formatSolarMass(this.state.massSolar),
            rsLabel: formatAstrophysicalDistance(rsKm),
            iscoRs,
            obsDistRs,
            timeDilation,
            redshift,
            peakDoppler,
            fps: this.displayFps,
            frameMs: this.displayMs,
        };
    }

    _updateTelemetry(force = false) {
        const now = performance.now();
        if (!force && now - this.lastHudUpdate < 90) return;
        this.lastHudUpdate = now;

        const t = this._computeTelemetrySnapshot();
        document.getElementById('stat-mass').textContent = t.massLabel;
        document.getElementById('stat-rs').textContent = t.rsLabel;
        document.getElementById('stat-isco').textContent = `${t.iscoRs.toFixed(2)} rₛ`;
        document.getElementById('stat-dist').textContent = `${t.obsDistRs.toFixed(2)} rₛ`;
        document.getElementById('stat-dilation').textContent = `${t.timeDilation.toFixed(4)}×`;
        document.getElementById('stat-doppler').textContent = `${t.peakDoppler.toFixed(2)}×`;
        document.getElementById('perf-badge').textContent =
            `${Math.round(t.fps)} FPS · ${t.frameMs.toFixed(1)} ms`;
    }

    _drawOverlays() {
        if (this.state.showGeodesics) {
            this.geodesicInspector.draw(this.state);
        }
        if (this.state.showGwScope) {
            this.gwScope.draw(this.state, Math.PI * 0.5 - Math.abs(this.camera.phi));
        }
    }

    captureSnapshot() {
        const dataUrl = this.canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = `singularity-${this.activePreset.id}-${Date.now()}.png`;
        link.href = dataUrl;
        link.click();
        this._flashToast(`Saved ${this.activePreset.name} PNG snapshot`);
    }

    toggleRecording() {
        const btn = document.getElementById('btn-record');
        if (this.isRecording && this.mediaRecorder) {
            this.mediaRecorder.stop();
            this.isRecording = false;
            btn.classList.remove('is-recording');
            btn.querySelector('span').textContent = 'Record WebM';
            return;
        }
        if (typeof MediaRecorder === 'undefined' || !this.canvas.captureStream) {
            this._flashToast('WebM recording unavailable in this browser');
            return;
        }
        const stream = this.canvas.captureStream(60);
        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
            ? 'video/webm;codecs=vp9'
            : 'video/webm';
        this.recordedChunks = [];
        this.mediaRecorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12_000_000 });
        this.mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) this.recordedChunks.push(e.data);
        };
        this.mediaRecorder.onstop = () => {
            const blob = new Blob(this.recordedChunks, { type: mime });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `singularity-${this.activePreset.id}-${Date.now()}.webm`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
            this._flashToast('Saved WebM orbital recording');
        };
        this.mediaRecorder.start();
        this.isRecording = true;
        btn.classList.add('is-recording');
        btn.querySelector('span').textContent = 'Stop Rec';
        this._flashToast('Recording 60 FPS WebM clip...');
    }

    _flashToast(message) {
        const el = document.getElementById('toast');
        el.textContent = message;
        el.classList.add('is-visible');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2400);
    }

    _loop(now) {
        const rawDt = (now - this.lastFrameTs) * 0.001;
        this.lastFrameTs = now;
        const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

        this.fpsAccum += rawDt;
        this.fpsFrames++;
        if (this.fpsAccum >= 0.4) {
            this.displayFps = this.fpsFrames / this.fpsAccum;
            this.displayMs = (this.fpsAccum / this.fpsFrames) * 1000.0;
            this.fpsAccum = 0;
            this.fpsFrames = 0;
        }

        const reduced = reducedMotionQuery.matches;
        if (!this.paused) {
            this.state.simTime += dt * (reduced ? 0.25 : 1.0);
        }

        // Smoothly morph physics parameters toward active preset / user targets
        const blend = reduced ? 1.0 : (1.0 - Math.exp(-6.5 * dt));
        this.state.spin          = lerp(this.state.spin, this.target.spin, blend);
        this.state.diskInner     = lerp(this.state.diskInner, this.target.diskInner, blend);
        this.state.diskOuter     = lerp(this.state.diskOuter, this.target.diskOuter, blend);
        this.state.diskTempK     = lerp(this.state.diskTempK, this.target.diskTempK, blend);
        this.state.diskDensity   = lerp(this.state.diskDensity, this.target.diskDensity, blend);
        this.state.doppler       = lerp(this.state.doppler, this.target.doppler, blend);
        this.state.jetPower      = lerp(this.state.jetPower, this.target.jetPower, blend);
        this.state.starBrightness= lerp(this.state.starBrightness, this.target.starBrightness, blend);
        this.state.exposure      = lerp(this.state.exposure, this.target.exposure, blend);
        this.state.bloomStrength = lerp(this.state.bloomStrength, this.target.bloomStrength, blend);
        this.state.ehtModeBlend  = lerp(this.state.ehtModeBlend, this.target.ehtMode ? 1.0 : 0.0, blend);

        this.camera.update(dt, reduced);
        this.renderer.render(this.state, this.camera.getCameraVectors());
        this._updateTelemetry(false);
        this._drawOverlays();

        requestAnimationFrame((t) => this._loop(t));
    }
}

window.addEventListener('DOMContentLoaded', () => {
    try {
        new SingularityApp();
    } catch (err) {
        const banner = document.getElementById('webgl-fallback');
        if (banner) {
            banner.hidden = false;
            banner.querySelector('p').textContent = err.message;
        }
        console.error(err);
    }
});
