import test from 'node:test';
import assert from 'node:assert/strict';
import {
    schwarzschildRadiusKm,
    photonSphereRadius,
    criticalImpactParameter,
    kerrIscoOverRs,
    kerrHorizonOverRs,
    gravitationalTimeDilation,
    gravitationalRedshift,
    relativisticShiftFactor,
    novikovThorneTemperature,
    blackbodyKelvinToRGB,
    traceSchwarzschildGeodesic,
    analyticDeflectionRad,
    binaryGravitationalWaveStrain,
    formatAstrophysicalDistance,
    formatSolarMass,
} from '../src/physics.js';
import { PRESETS } from '../src/presets.js';

test('Schwarzschild radius, photon sphere & shadow critical impact parameter', () => {
    // 1 solar mass -> ~2.95325 km; Sgr A* (~4.3M M_sun) -> ~12.7M km
    assert.ok(Math.abs(schwarzschildRadiusKm(1.0) - 2.95325008) < 1e-6);
    assert.ok(Math.abs(schwarzschildRadiusKm(4.3e6) - 12698975.344) < 1.0);

    // Photon sphere r_ph = 1.5 r_s, shadow radius b_crit = 3*sqrt(3)/2 * r_s ≈ 2.598076 r_s
    assert.equal(photonSphereRadius(1.0), 1.5);
    assert.ok(Math.abs(criticalImpactParameter(1.0) - 2.59807621135) < 1e-9);
});

test('Bardeen-Press-Teukolsky Kerr ISCO & event horizon limits', () => {
    // Schwarzschild limit (a* = 0): r_+ = 1.0 r_s, r_ISCO = 3.0 r_s (= 6M)
    assert.ok(Math.abs(kerrHorizonOverRs(0.0) - 1.0) < 1e-9);
    assert.ok(Math.abs(kerrIscoOverRs(0.0, true) - 3.0) < 1e-9);

    // Near-extremal prograde Kerr (a* -> +1): r_+ -> 0.5 r_s, r_ISCO -> 0.5 r_s (= 1M)
    assert.ok(kerrHorizonOverRs(0.999) < 0.53);
    assert.ok(kerrIscoOverRs(0.999, true) < 0.65);

    // Retrograde Kerr (a* -> -1 or retrograde orbit): r_ISCO -> 4.5 r_s (= 9M)
    assert.ok(kerrIscoOverRs(0.999, false) > 4.45);
    assert.ok(kerrIscoOverRs(-0.999, true) > 4.45);
});

test('Gravitational time dilation, redshift & relativistic Doppler beaming', () => {
    assert.equal(gravitationalTimeDilation(1.0), 0.0);
    assert.ok(Math.abs(gravitationalTimeDilation(4.0) - Math.sqrt(0.75)) < 1e-12);
    assert.ok(gravitationalTimeDilation(1000.0) > 0.999);
    assert.equal(gravitationalRedshift(1.0), Infinity);
    assert.ok(Math.abs(gravitationalRedshift(4.0) - (1.0 / Math.sqrt(0.75) - 1.0)) < 1e-12);

    // Approaching limb (cosTheta = +1) must be significantly brighter/bluer than receding (-1)
    const gApproach = relativisticShiftFactor(3.0, 1.0);
    const gRecede = relativisticShiftFactor(3.0, -1.0);
    assert.ok(gApproach > 1.0, `Expected approaching shift > 1, got ${gApproach}`);
    assert.ok(gRecede < 0.8, `Expected receding shift < 0.8, got ${gRecede}`);
    assert.ok(gApproach / gRecede > 2.0);
});

test('Novikov-Thorne disk temperature profile & Planck blackbody RGB', () => {
    // Peak occurs at r = (49/36) * r_in
    const rIn = 3.0;
    const peak = novikovThorneTemperature(rIn * (49.0 / 36.0), rIn, 10000);
    assert.ok(Math.abs(peak - 10000) < 1e-6);
    assert.equal(novikovThorneTemperature(2.9, rIn, 10000), 0);

    // Cool plasma (~2200K) is warm red-orange (R > G > B); hot plasma (16000K) is blue-white (B >= R)
    const [rCool, gCool, bCool] = blackbodyKelvinToRGB(2200);
    assert.ok(rCool > gCool && gCool > bCool);

    const [rHot, gHot, bHot] = blackbodyKelvinToRGB(16000);
    assert.ok(bHot >= rHot && bHot === 1.0);
});

test('RK4 Schwarzschild geodesic matches Einstein light deflection & critical capture', () => {
    const bCrit = criticalImpactParameter(1.0); // 2.598076 r_s

    // 1. Sub-critical rays (b < b_crit) must plunge into the event horizon
    for (const b of [0.5, 1.5, 2.45]) {
        const res = traceSchwarzschildGeodesic([-40.0, 0.0, b], [1.0, 0.0, 0.0], {
            maxSteps: 1500,
            escapeRadius: 60.0,
            stepScale: 0.03,
        });
        assert.equal(res.captured, true, `Ray at b=${b} < b_crit should be captured`);
    }

    // 2. Super-critical rays (b > b_crit) must escape with accurate GR deflection angle
    for (const b of [10.0, 20.0, 40.0]) {
        const res = traceSchwarzschildGeodesic([-220.0, 0.0, b], [1.0, 0.0, 0.0], {
            maxSteps: 4000,
            escapeRadius: 240.0,
            stepScale: 0.025,
        });
        assert.equal(res.captured, false, `Ray at b=${b} > b_crit should escape`);

        const expected = analyticDeflectionRad(b);
        const relErr = Math.abs(res.deflectionRad - expected) / expected;
        assert.ok(
            relErr < 0.015,
            `Einstein deflection mismatch at b=${b}: got ${res.deflectionRad.toFixed(6)} rad, expected ${expected.toFixed(6)} rad (err=${(relErr * 100).toFixed(3)}%)`
        );
    }
});

test('Binary merger quadrupole GW strain & astrophysical presets integrity', () => {
    // Face-on (iota = 0): h+ and hx are 90 degrees out of phase with equal peak amplitude
    const s0 = binaryGravitationalWaveStrain(0.0, 0.0, 4.0);
    const sQ = binaryGravitationalWaveStrain(Math.PI / 4.0, 0.0, 4.0);
    assert.ok(Math.abs(s0.hPlus) > 0.5 && Math.abs(s0.hCross) < 1e-12);
    assert.ok(Math.abs(sQ.hCross) > 0.5 && Math.abs(sQ.hPlus) < 1e-12);

    // Edge-on (iota = pi/2): cross polarization vanishes identically
    const edge = binaryGravitationalWaveStrain(0.7, Math.PI / 2.0, 4.0);
    assert.ok(Math.abs(edge.hCross) < 1e-12);

    // Verify all 5 presets have valid physical ranges & unique IDs
    assert.equal(PRESETS.length, 5);
    const ids = new Set(PRESETS.map((p) => p.id));
    assert.equal(ids.size, 5);
    for (const p of PRESETS) {
        assert.ok(p.spin >= 0 && p.spin < 1.0);
        assert.ok(p.diskInner > 1.0 && p.diskOuter > p.diskInner);
        assert.ok(p.diskTempK >= 2000 && p.diskTempK <= 25000);
        assert.ok(formatSolarMass(p.massSolar).includes('M☉'));
        assert.ok(formatAstrophysicalDistance(schwarzschildRadiusKm(p.massSolar)).length > 0);
    }
});
