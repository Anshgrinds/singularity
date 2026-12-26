/**
 * Singularity — Live Scientific Canvas2D Overlays
 *   1. Schwarzschild / Kerr Null-Geodesic Ray Inspector (Real RK4 Trajectories)
 *   2. LIGO-Class Binary Gravitational Wave Strain Oscilloscope (h+, hx)
 */

import {
    criticalImpactParameter,
    photonSphereRadius,
    kerrIscoOverRs,
    traceSchwarzschildGeodesic,
    binaryGravitationalWaveStrain,
} from './physics.js';

export class GeodesicInspector {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.cachedRays = null;
        this.lastSpin = -999;
    }

    _computeRays() {
        const rays = [];
        const bValues = [
            -6.2, -5.0, -3.9, -3.05, -2.66, -2.55, -1.8, -0.9,
            0.0,
            0.9, 1.8, 2.55, 2.66, 3.05, 3.9, 5.0, 6.2,
        ];
        for (const b of bValues) {
            const res = traceSchwarzschildGeodesic([-14.0, 0.0, b], [1.0, 0.0, 0.0], {
                rs: 1.0,
                maxSteps: 650,
                escapeRadius: 18.0,
                recordPoints: true,
                sampleStride: 2,
                stepScale: 0.045,
            });
            rays.push({ b, ...res });
        }
        return rays;
    }

    draw(state) {
        const ctx = this.ctx;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssW = this.canvas.clientWidth || 300;
        const cssH = this.canvas.clientHeight || 190;
        if (this.canvas.width !== Math.floor(cssW * dpr) || this.canvas.height !== Math.floor(cssH * dpr)) {
            this.canvas.width = Math.floor(cssW * dpr);
            this.canvas.height = Math.floor(cssH * dpr);
        }

        if (!this.cachedRays) {
            this.cachedRays = this._computeRays();
        }

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, cssW, cssH);

        // Subtle coordinate grid
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.lineWidth = 1;
        for (let x = 20; x < cssW; x += 28) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, cssH);
            ctx.stroke();
        }
        for (let y = 16; y < cssH; y += 28) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(cssW, y);
            ctx.stroke();
        }

        const cx = cssW * 0.56;
        const cy = cssH * 0.5;
        const scale = Math.min(cssW / 24.0, cssH / 14.5);

        // ISCO ring (updates live with Kerr spin!)
        const iscoR = kerrIscoOverRs(state.spin, true) * scale;
        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
        ctx.lineWidth = 1.1;
        ctx.arc(cx, cy, iscoR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Photon sphere r = 1.5 r_s
        const phR = photonSphereRadius(1.0) * scale;
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
        ctx.lineWidth = 1.25;
        ctx.arc(cx, cy, phR, 0, Math.PI * 2);
        ctx.stroke();

        // Draw animated RK4 null geodesics
        const bCrit = criticalImpactParameter(1.0);
        const pulsePhase = (state.simTime * 0.55) % 1.0;

        for (const ray of this.cachedRays) {
            const absB = Math.abs(ray.b);
            const isCritical = Math.abs(absB - bCrit) < 0.16;

            ctx.beginPath();
            for (let i = 0; i < ray.points.length; i++) {
                const pt = ray.points[i];
                const sx = cx + pt[0] * scale;
                const sy = cy + pt[2] * scale;
                if (i === 0) ctx.moveTo(sx, sy);
                else ctx.lineTo(sx, sy);
            }

            if (ray.captured) {
                ctx.strokeStyle = isCritical ? 'rgba(251, 113, 133, 0.92)' : 'rgba(244, 63, 94, 0.42)';
                ctx.lineWidth = isCritical ? 1.5 : 1.0;
            } else if (isCritical) {
                ctx.strokeStyle = 'rgba(253, 224, 71, 0.95)';
                ctx.lineWidth = 1.65;
            } else {
                ctx.strokeStyle = 'rgba(56, 189, 248, 0.58)';
                ctx.lineWidth = 1.1;
            }
            ctx.stroke();

            // Moving photon wavepacket dot along ray
            if (ray.points.length > 4) {
                const idx = Math.floor(pulsePhase * (ray.points.length - 1));
                const pt = ray.points[idx];
                const px = cx + pt[0] * scale;
                const py = cy + pt[2] * scale;
                ctx.fillStyle = ray.captured ? '#fb7185' : (isCritical ? '#fde047' : '#7dd3fc');
                ctx.beginPath();
                ctx.arc(px, py, isCritical ? 2.1 : 1.4, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        // Event Horizon r = r_s
        ctx.beginPath();
        ctx.fillStyle = '#02040a';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 1.4;
        ctx.arc(cx, cy, 1.0 * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Compact legend
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#fde047';
        ctx.fillText(`r_ph = 1.50 r_s`, 8, 15);
        ctx.fillStyle = '#f59e0b';
        ctx.fillText(`r_ISCO = ${kerrIscoOverRs(state.spin, true).toFixed(2)} r_s`, 8, 28);
        ctx.fillStyle = '#7dd3fc';
        ctx.fillText(`b_crit = ${bCrit.toFixed(3)} r_s`, 8, cssH - 8);

        ctx.restore();
    }
}

export class GravitationalWaveScope {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.historyPlus = new Float32Array(180);
        this.historyCross = new Float32Array(180);
        this.writeIndex = 0;
        this.initialized = false;
    }

    _seedHistory(simTime, inclinationRad) {
        const dt = 0.045;
        for (let i = 0; i < this.historyPlus.length; i++) {
            const t = simTime - (this.historyPlus.length - 1 - i) * dt;
            const sep = 4.6 + 0.45 * Math.sin(t * 0.22);
            const { hPlus, hCross } = binaryGravitationalWaveStrain(t * 0.62, inclinationRad, sep);
            this.historyPlus[i] = hPlus;
            this.historyCross[i] = hCross;
        }
        this.writeIndex = 0;
        this.initialized = true;
    }

    draw(state, inclinationRad) {
        const ctx = this.ctx;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssW = this.canvas.clientWidth || 300;
        const cssH = this.canvas.clientHeight || 110;
        if (this.canvas.width !== Math.floor(cssW * dpr) || this.canvas.height !== Math.floor(cssH * dpr)) {
            this.canvas.width = Math.floor(cssW * dpr);
            this.canvas.height = Math.floor(cssH * dpr);
        }

        if (!this.initialized) {
            this._seedHistory(state.simTime, inclinationRad);
        }

        const sep = 4.6 + 0.45 * Math.sin(state.simTime * 0.22);
        const strain = binaryGravitationalWaveStrain(state.simTime * 0.62, inclinationRad, sep);

        this.historyPlus[this.writeIndex] = strain.hPlus;
        this.historyCross[this.writeIndex] = strain.hCross;
        this.writeIndex = (this.writeIndex + 1) % this.historyPlus.length;

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, cssW, cssH);

        // Baseline & reticle
        const midY = cssH * 0.54;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(cssW, midY);
        ctx.stroke();

        const n = this.historyPlus.length;
        const ampScale = cssH * 0.34;

        const plot = (buf, color, width) => {
            ctx.beginPath();
            for (let i = 0; i < n; i++) {
                const idx = (this.writeIndex + i) % n;
                const x = (i / (n - 1)) * cssW;
                const y = midY - buf[idx] * ampScale;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.stroke();
        };

        plot(this.historyCross, 'rgba(251, 191, 36, 0.72)', 1.3);
        plot(this.historyPlus, 'rgba(56, 189, 248, 0.96)', 1.8);

        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#38bdf8';
        ctx.fillText(`h+ ${strain.hPlus >= 0 ? '+' : ''}${strain.hPlus.toFixed(2)}e-21`, 8, 14);
        ctx.fillStyle = '#fbbf24';
        ctx.fillText(`hx ${strain.hCross >= 0 ? '+' : ''}${strain.hCross.toFixed(2)}e-21`, 112, 14);
        ctx.fillStyle = 'rgba(203, 213, 225, 0.75)';
        ctx.fillText(`d=${sep.toFixed(2)} r_s`, cssW - 76, 14);

        ctx.restore();
    }
}
