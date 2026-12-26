/**
 * Singularity — Smooth Damped Spherical Orbital Camera Controller
 */

export class OrbitalCamera {
    constructor(canvas) {
        this.canvas = canvas;

        this.theta = 0.38;
        this.phi = 0.145;
        this.distance = 16.2;
        this.fovDeg = 46;

        this.targetTheta = this.theta;
        this.targetPhi = this.phi;
        this.targetDistance = this.distance;
        this.targetFovDeg = this.fovDeg;

        this.autoOrbit = true;
        this.autoOrbitSpeed = 0.085;
        this.dragging = false;
        this.lastX = 0;
        this.lastY = 0;
        this.activePointers = new Map();
        this.lastPinchDist = 0;

        this._bindEvents();
    }

    setTarget({ theta, phi, distance, fovDeg }, immediate = false) {
        if (theta !== undefined) this.targetTheta = theta;
        if (phi !== undefined) this.targetPhi = Math.max(-1.42, Math.min(1.42, phi));
        if (distance !== undefined) this.targetDistance = Math.max(3.6, Math.min(42.0, distance));
        if (fovDeg !== undefined) this.targetFovDeg = Math.max(25, Math.min(75, fovDeg));

        if (immediate) {
            this.theta = this.targetTheta;
            this.phi = this.targetPhi;
            this.distance = this.targetDistance;
            this.fovDeg = this.targetFovDeg;
        }
    }

    update(dt, reducedMotion = false) {
        const clampedDt = Math.min(dt, 0.05);
        if (this.autoOrbit && !this.dragging && !reducedMotion) {
            this.targetTheta += this.autoOrbitSpeed * clampedDt;
        }

        const damp = reducedMotion ? 1.0 : (1.0 - Math.exp(-8.5 * clampedDt));
        this.theta += (this.targetTheta - this.theta) * damp;
        this.phi += (this.targetPhi - this.phi) * damp;
        this.distance += (this.targetDistance - this.distance) * damp;
        this.fovDeg += (this.targetFovDeg - this.fovDeg) * damp;
    }

    getCameraVectors() {
        const cosPhi = Math.cos(this.phi);
        const sinPhi = Math.sin(this.phi);
        const cosTheta = Math.cos(this.theta);
        const sinTheta = Math.sin(this.theta);

        const pos = [
            this.distance * cosPhi * sinTheta,
            this.distance * sinPhi,
            this.distance * cosPhi * cosTheta,
        ];

        // Forward points toward the origin (black hole center)
        const invDist = 1.0 / Math.max(this.distance, 1e-4);
        const forward = [-pos[0] * invDist, -pos[1] * invDist, -pos[2] * invDist];

        // World up = (0, 1, 0), right = normalize(cross(forward, worldUp))
        const rx = -forward[2];
        const ry = 0.0;
        const rz = forward[0];
        const rLen = Math.hypot(rx, ry, rz) || 1.0;
        const right = [rx / rLen, ry / rLen, rz / rLen];

        // Camera up = cross(right, forward)
        const up = [
            right[1] * forward[2] - right[2] * forward[1],
            right[2] * forward[0] - right[0] * forward[2],
            right[0] * forward[1] - right[1] * forward[0],
        ];

        // Column-major mat3 for GLSL: [right, up, forward]
        const basis = new Float32Array([
            right[0],   right[1],   right[2],
            up[0],      up[1],      up[2],
            forward[0], forward[1], forward[2],
        ]);

        const fovTan = Math.tan((this.fovDeg * Math.PI) / 360.0);
        return { pos, basis, fovTan };
    }

    _bindEvents() {
        const el = this.canvas;

        el.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            el.setPointerCapture(e.pointerId);
            this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (this.activePointers.size === 1) {
                this.dragging = true;
                this.lastX = e.clientX;
                this.lastY = e.clientY;
            } else if (this.activePointers.size === 2) {
                this.dragging = false;
                const pts = [...this.activePointers.values()];
                this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            }
        });

        el.addEventListener('pointermove', (e) => {
            if (!this.activePointers.has(e.pointerId)) return;
            this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

            if (this.activePointers.size === 2) {
                const pts = [...this.activePointers.values()];
                const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
                const delta = this.lastPinchDist - dist;
                this.lastPinchDist = dist;
                this.targetDistance = Math.max(3.6, Math.min(42.0, this.targetDistance + delta * 0.04));
                return;
            }

            if (!this.dragging) return;
            const dx = e.clientX - this.lastX;
            const dy = e.clientY - this.lastY;
            this.lastX = e.clientX;
            this.lastY = e.clientY;

            this.targetTheta -= dx * 0.0058;
            this.targetPhi = Math.max(-1.42, Math.min(1.42, this.targetPhi + dy * 0.0052));
        });

        const endPointer = (e) => {
            this.activePointers.delete(e.pointerId);
            if (this.activePointers.size === 0) {
                this.dragging = false;
            }
        };
        el.addEventListener('pointerup', endPointer);
        el.addEventListener('pointercancel', endPointer);

        el.addEventListener('wheel', (e) => {
            e.preventDefault();
            const zoomFactor = 1.0 + Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY) * 0.0014, 0.16);
            this.targetDistance = Math.max(3.6, Math.min(42.0, this.targetDistance * zoomFactor));
        }, { passive: false });
    }
}
