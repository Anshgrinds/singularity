/**
 * Singularity — General Relativistic Physics & Numerical Geodesic Engine
 *
 * Pure ES Module shared between the live WebGL2 Observatory HUD/overlays
 * and the automated Node.js physics verification test suite.
 *
 * Units:
 *   Geometric units (G = c = 1, Schwarzschild radius r_s = 2M = 1.0 in shader space)
 *   plus SI astrophysical conversion helpers (solar masses -> km, Hz, strain).
 */

export const PHYSICAL_CONSTANTS = Object.freeze({
    G: 6.67430e-11,          // Gravitational constant [m^3 kg^-1 s^-2]
    C: 299792458.0,          // Speed of light [m s^-1]
    SOLAR_MASS_KG: 1.98847e30,
    RS_SOLAR_KM: 2.95325008, // Schwarzschild radius of 1 solar mass [km]
    AU_KM: 149597870.7,
    LIGHT_YEAR_KM: 9.46073047e12,
});

/**
 * Schwarzschild radius r_s = 2GM / c^2 in kilometers.
 * @param {number} massSolar - Black hole mass in solar masses (M_sun).
 */
export function schwarzschildRadiusKm(massSolar) {
    return Math.max(0, massSolar) * PHYSICAL_CONSTANTS.RS_SOLAR_KM;
}

/**
 * Photon sphere radius for a Schwarzschild black hole: r_ph = 1.5 * r_s.
 * @param {number} rs - Schwarzschild radius (in any consistent length unit).
 */
export function photonSphereRadius(rs = 1.0) {
    return 1.5 * rs;
}

/**
 * Critical impact parameter (apparent shadow radius) of a Schwarzschild black hole:
 *   b_crit = (3 * sqrt(3) / 2) * r_s ≈ 2.59807621135 * r_s
 */
export function criticalImpactParameter(rs = 1.0) {
    return 1.5 * Math.sqrt(3.0) * rs;
}

/**
 * Exact Bardeen-Press-Teukolsky (1972) Innermost Stable Circular Orbit (ISCO)
 * radius in units of Schwarzschild radius r_s (where M = 0.5 * r_s).
 *
 * - Schwarzschild (a* = 0):    r_ISCO = 6M = 3.0 r_s
 * - Extremal prograde (a*=+1): r_ISCO = 1M = 0.5 r_s
 * - Extremal retrograde (-1):  r_ISCO = 9M = 4.5 r_s
 *
 * @param {number} spin - Dimensionless Kerr spin a* in [-0.9999, 0.9999].
 * @param {boolean} prograde - True for co-rotating accretion disk.
 * @returns {number} ISCO radius in units of r_s.
 */
export function kerrIscoOverRs(spin, prograde = true) {
    const a = Math.max(-0.999999, Math.min(0.999999, spin));
    const absA = Math.abs(a);
    const z1 = 1 + Math.cbrt(1 - absA * absA) * (Math.cbrt(1 + absA) + Math.cbrt(1 - absA));
    const z2 = Math.sqrt(3 * absA * absA + z1 * z1);
    const sign = (prograde ? (a >= 0 ? -1 : 1) : (a >= 0 ? 1 : -1));
    const rOverM = 3 + z2 + sign * Math.sqrt(Math.max(0, (3 - z1) * (3 + z1 + 2 * z2)));
    return 0.5 * rOverM; // Convert r/M -> r/r_s since r_s = 2M
}

/**
 * Event horizon radius r_+ / r_s for a Kerr black hole:
 *   r_+ = M + sqrt(M^2 - a^2) = 0.5 * r_s * (1 + sqrt(1 - a*^2))
 */
export function kerrHorizonOverRs(spin) {
    const a = Math.max(-0.999999, Math.min(0.999999, spin));
    return 0.5 * (1.0 + Math.sqrt(Math.max(0, 1.0 - a * a)));
}

/**
 * Gravitational time dilation factor d(tau)/dt for a static observer at radius r:
 *   d(tau)/dt = sqrt(1 - r_s / r)
 */
export function gravitationalTimeDilation(rOverRs) {
    if (rOverRs <= 1.0) return 0.0;
    return Math.sqrt(1.0 - 1.0 / rOverRs);
}

/**
 * Gravitational redshift z = 1 / sqrt(1 - r_s / r) - 1.
 */
export function gravitationalRedshift(rOverRs) {
    const td = gravitationalTimeDilation(rOverRs);
    if (td <= 1e-9) return Infinity;
    return 1.0 / td - 1.0;
}

/**
 * Keplerian orbital velocity v/c in Schwarzschild metric at r/r_s:
 *   beta = sqrt(1 / (2 * (r/r_s) - 2)) (relativistic local frame) or sqrt(0.5 / (r/r_s)).
 */
export function keplerianBeta(rOverRs) {
    if (rOverRs <= 1.5) return Math.min(0.95, Math.sqrt(0.5 / Math.max(0.55, rOverRs)));
    return Math.min(0.95, Math.sqrt(0.5 / (rOverRs - 1.0)));
}

/**
 * Combined relativistic Doppler + gravitational frequency shift factor g = nu_obs / nu_emit:
 *   g = sqrt(1 - r_s/r) / (gamma * (1 - beta * cosTheta))
 * Bolometric specific intensity transforms as I_obs = g^4 * I_emit.
 */
export function relativisticShiftFactor(rOverRs, cosTheta, betaOverride = null) {
    const grav = gravitationalTimeDilation(Math.max(1.0001, rOverRs));
    const beta = betaOverride !== null ? Math.min(0.99, Math.max(0, betaOverride)) : keplerianBeta(rOverRs);
    const gamma = 1.0 / Math.sqrt(Math.max(1e-6, 1.0 - beta * beta));
    return grav / (gamma * Math.max(0.05, 1.0 - beta * cosTheta));
}

/**
 * Novikov-Thorne thin-disk radial temperature profile T(r) normalized to peak temperature T_peak.
 *   T(r) ~ r^(-3/4) * (1 - sqrt(r_in / r))^(1/4)
 */
export function novikovThorneTemperature(rOverRs, rInOverRs, peakTempK = 9500) {
    if (rOverRs <= rInOverRs) return 0;
    // Peak of f(x) = x^(-3/4)*(1 - x^(-1/2))^(1/4) occurs at x = (49/36) = 1.36111...
    const x = rOverRs / rInOverRs;
    const xPeak = 49.0 / 36.0;
    const fPeak = Math.pow(xPeak, -0.75) * Math.pow(1.0 - Math.pow(xPeak, -0.5), 0.25);
    const f = Math.pow(x, -0.75) * Math.pow(Math.max(0, 1.0 - Math.pow(x, -0.5)), 0.25);
    return peakTempK * (f / fPeak);
}

/**
 * Physically-motivated Planck Blackbody Kelvin -> Linear RGB approximation (1,000K .. 30,000K).
 * Matches CIE 1931 2-deg Planckian locus closely for realistic accretion disk thermal spectra.
 * @returns {[number, number, number]} Normalized RGB tuple in [0, 1].
 */
export function blackbodyKelvinToRGB(kelvin) {
    const t = Math.max(1000, Math.min(40000, kelvin)) / 100.0;
    let r, g, b;

    if (t <= 66.0) {
        r = 1.0;
    } else {
        r = 1.292936186062745 * Math.pow(t - 60.0, -0.1332047592);
    }

    if (t <= 66.0) {
        g = 0.3900815787690196 * Math.log(t) - 0.6318414437886275;
    } else {
        g = 1.129890860895294 * Math.pow(t - 60.0, -0.0755148492);
    }

    if (t >= 66.0) {
        b = 1.0;
    } else if (t <= 19.0) {
        b = 0.0;
    } else {
        b = 0.543206789110196 * Math.log(t - 10.0) - 1.19625408914;
    }

    return [
        Math.max(0, Math.min(1, r)),
        Math.max(0, Math.min(1, g)),
        Math.max(0, Math.min(1, b)),
    ];
}

/**
 * Exact 3D Schwarzschild null-geodesic acceleration:
 *   a(r) = -1.5 * r_s * |r x v|^2 / |r|^5 * r
 *
 * Identical to the equation integrated per-pixel inside our GLSL ES 3.0 ray tracer.
 */
export function schwarzschildGeodesicAccel(pos, vel, rs = 1.0) {
    const [px, py, pz] = pos;
    const [vx, vy, vz] = vel;
    const r2 = px * px + py * py + pz * pz;
    if (r2 < 1e-12) return [0, 0, 0];

    // Angular momentum L = pos x vel
    const lx = py * vz - pz * vy;
    const ly = pz * vx - px * vz;
    const lz = px * vy - py * vx;
    const h2 = lx * lx + ly * ly + lz * lz;

    const r = Math.sqrt(r2);
    const factor = -1.5 * rs * h2 / (r2 * r2 * r);
    return [px * factor, py * factor, pz * factor];
}

/**
 * Trace a single 3D null geodesic in Schwarzschild spacetime using 4th-order Runge-Kutta (RK4).
 * Used both for the live interactive Geodesic Ray Inspector overlay and for automated GR tests!
 *
 * @param {[number,number,number]} origin - Photon start position in units of r_s.
 * @param {[number,number,number]} direction - Initial unit direction vector.
 * @param {object} [opts]
 * @returns {{ captured: boolean, deflectionRad: number, minRadius: number, steps: number, points: Array<[number,number,number]> }}
 */
export function traceSchwarzschildGeodesic(origin, direction, opts = {}) {
    const rs = opts.rs ?? 1.0;
    const maxSteps = opts.maxSteps ?? 1200;
    const escapeRadius = opts.escapeRadius ?? 120.0;
    const recordPoints = opts.recordPoints ?? false;
    const stepScale = opts.stepScale ?? 0.04;

    const dLen = Math.hypot(direction[0], direction[1], direction[2]) || 1.0;
    let pos = [origin[0], origin[1], origin[2]];
    let vel = [direction[0] / dLen, direction[1] / dLen, direction[2] / dLen];
    const initVel = [...vel];

    const points = recordPoints ? [[...pos]] : [];
    let minRadius = Math.hypot(pos[0], pos[1], pos[2]);
    let captured = false;
    let steps = 0;

    const add3 = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

    for (let i = 0; i < maxSteps; i++) {
        const r = Math.hypot(pos[0], pos[1], pos[2]);
        if (r < minRadius) minRadius = r;
        if (r <= rs * 1.005) {
            captured = true;
            break;
        }
        if (i > 10 && r > escapeRadius) {
            break;
        }

        const dt = Math.max(0.012, Math.min(0.65, stepScale * r));

        // RK4 integration
        const k1p = vel;
        const k1v = schwarzschildGeodesicAccel(pos, vel, rs);

        const p2 = add3(pos, k1p, 0.5 * dt);
        const v2 = add3(vel, k1v, 0.5 * dt);
        const k2p = v2;
        const k2v = schwarzschildGeodesicAccel(p2, v2, rs);

        const p3 = add3(pos, k2p, 0.5 * dt);
        const v3 = add3(vel, k2v, 0.5 * dt);
        const k3p = v3;
        const k3v = schwarzschildGeodesicAccel(p3, v3, rs);

        const p4 = add3(pos, k3p, dt);
        const v4 = add3(vel, k3v, dt);
        const k4p = v4;
        const k4v = schwarzschildGeodesicAccel(p4, v4, rs);

        pos = [
            pos[0] + (dt / 6.0) * (k1p[0] + 2 * k2p[0] + 2 * k3p[0] + k4p[0]),
            pos[1] + (dt / 6.0) * (k1p[1] + 2 * k2p[1] + 2 * k3p[1] + k4p[1]),
            pos[2] + (dt / 6.0) * (k1p[2] + 2 * k2p[2] + 2 * k3p[2] + k4p[2]),
        ];
        vel = [
            vel[0] + (dt / 6.0) * (k1v[0] + 2 * k2v[0] + 2 * k3v[0] + k4v[0]),
            vel[1] + (dt / 6.0) * (k1v[1] + 2 * k2v[1] + 2 * k3v[1] + k4v[1]),
            vel[2] + (dt / 6.0) * (k1v[2] + 2 * k2v[2] + 2 * k3v[2] + k4v[2]),
        ];
        steps++;

        if (recordPoints && (i % (opts.sampleStride ?? 2) === 0)) {
            points.push([...pos]);
        }
    }

    if (recordPoints) {
        points.push([...pos]);
    }

    const vLen = Math.hypot(vel[0], vel[1], vel[2]) || 1.0;
    const dot = Math.max(-1.0, Math.min(1.0,
        (initVel[0] * vel[0] + initVel[1] * vel[1] + initVel[2] * vel[2]) / vLen
    ));
    const deflectionRad = Math.acos(dot);

    return { captured, deflectionRad, minRadius, steps, points };
}

/**
 * Analytic Post-Newtonian General Relativity light deflection angle (radians)
 * for impact parameter b in units of Schwarzschild radius r_s:
 *   Delta_phi = 2*(r_s/b) + (15*pi/16)*(r_s/b)^2 + (16/3)*(r_s/b)^3
 */
export function analyticDeflectionRad(bOverRs) {
    const invB = 1.0 / bOverRs;
    return 2.0 * invB + (15.0 * Math.PI / 16.0) * invB * invB + (16.0 / 3.0) * invB * invB * invB;
}

/**
 * Quadrupole gravitational wave polarizations (h_plus, h_cross) for an inspiraling
 * equal-mass black hole binary at orbital phase phi and inclination iota.
 */
export function binaryGravitationalWaveStrain(phaseRad, inclinationRad, separationRs) {
    const r = Math.max(1.8, separationRs);
    // Quadrupole amplitude scales as ~ (1 / r) with chirp frequency f_gw = 2 * f_orb
    const amp = Math.min(1.5, 2.8 / r);
    const cosI = Math.cos(inclinationRad);
    const hPlus = amp * 0.5 * (1 + cosI * cosI) * Math.cos(2.0 * phaseRad);
    const hCross = amp * cosI * Math.sin(2.0 * phaseRad);
    const gwFreqNormalized = 2.0 / Math.pow(r, 1.5);
    return { hPlus, hCross, amplitude: amp, gwFreqNormalized };
}

/**
 * Format astronomical lengths cleanly (km, R_sun, AU).
 */
export function formatAstrophysicalDistance(km) {
    if (!Number.isFinite(km)) return '∞';
    if (km >= PHYSICAL_CONSTANTS.AU_KM * 0.1) {
        return `${(km / PHYSICAL_CONSTANTS.AU_KM).toFixed(2)} AU`;
    }
    if (km >= 1e6) {
        return `${(km / 1e6).toFixed(2)}M km`;
    }
    if (km >= 1e3) {
        return `${(km / 1e3).toFixed(1)}k km`;
    }
    return `${km.toFixed(1)} km`;
}

/**
 * Format solar mass compactly (e.g., 100M M☉, 6.5B M☉, 4.3M M☉).
 */
export function formatSolarMass(massSolar) {
    if (massSolar >= 1e9) return `${(massSolar / 1e9).toFixed(2)}B M☉`;
    if (massSolar >= 1e6) return `${(massSolar / 1e6).toFixed(2)}M M☉`;
    if (massSolar >= 1e3) return `${(massSolar / 1e3).toFixed(1)}k M☉`;
    return `${massSolar.toFixed(1)} M☉`;
}
