/**
 * Singularity — GLSL ES 3.0 Shader Suite
 *
 * Pass 1: Fullscreen General Relativistic RK4 Geodesic Ray Tracer (HDR RGBA16F)
 * Pass 2: Soft-Knee HDR Bright-Pass Extraction
 * Pass 3-6: Multi-Scale Separable Gaussian Bloom Pyramid (Tight + Wide Halo)
 * Pass 7: ACES Filmic Composite + Optional EHT 1.3mm Radio Interferometer Mode
 */

export const FULLSCREEN_VERT = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
    // Fullscreen triangle (no vertex buffer needed)
    vec2 pos = vec2(
        (gl_VertexID == 1) ? 3.0 : -1.0,
        (gl_VertexID == 2) ? 3.0 : -1.0
    );
    vUv = pos * 0.5 + 0.5;
    gl_Position = vec4(pos, 0.0, 1.0);
}
`;

export const BLACKHOLE_RAYTRACE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform vec3  uCamPos;
uniform mat3  uCamBasis;      // columns: right, up, forward
uniform float uFovTan;

// Astrophysical parameters
uniform int   uMode;          // 0=Gargantua, 1=M87*, 2=SgrA*, 3=BinaryMerger, 4=TDE
uniform float uSpin;          // Kerr dimensionless spin a* in [0, 0.998]
uniform float uDiskInner;     // Inner disk radius in r_s
uniform float uDiskOuter;     // Outer disk radius in r_s
uniform float uDiskTempK;     // Peak accretion disk temperature [Kelvin]
uniform float uDiskDensity;   // Optical depth / brightness multiplier
uniform float uDoppler;       // Relativistic Doppler beaming strength [0..1.5]
uniform float uJetPower;      // Relativistic Blandford-Znajek polar jet strength [0..1.5]
uniform float uStarBrightness;// Background deep-space starfield & nebula intensity
uniform int   uQuality;       // 0=Performance, 1=Balanced, 2=Ultra

const float PI = 3.14159265359;
const float RS = 1.0;

// -----------------------------------------------------------------------------
// Fast Hash & 3D Value / fBM Procedural Noise (Zero External Textures)
// -----------------------------------------------------------------------------
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
}

vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
}

float noise3D(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);

    float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash13(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);

    float nxy0 = mix(nx00, nx10, f.y);
    float nxy1 = mix(nx01, nx11, f.y);
    return mix(nxy0, nxy1, f.z);
}

float fbm3D(vec3 p) {
    float v = 0.0;
    float amp = 0.52;
    mat3 rot = mat3(
         0.80,  0.60, 0.00,
        -0.60,  0.80, 0.00,
         0.00,  0.00, 1.00
    );
    for (int i = 0; i < 4; i++) {
        v += amp * noise3D(p);
        p = rot * p * 2.04 + vec3(13.7, 7.3, 19.1);
        amp *= 0.5;
    }
    return v;
}

// -----------------------------------------------------------------------------
// Planck Blackbody Thermal Radiation Spectrum (Kelvin -> Linear RGB)
// -----------------------------------------------------------------------------
vec3 blackbodyRGB(float kelvin) {
    float t = clamp(kelvin, 1000.0, 35000.0) * 0.01;
    vec3 col;
    col.r = (t <= 66.0) ? 1.0 : clamp(1.29293618 * pow(max(t - 60.0, 0.01), -0.13320476), 0.0, 1.0);
    col.g = (t <= 66.0)
        ? clamp(0.39008158 * log(max(t, 1.0)) - 0.63184144, 0.0, 1.0)
        : clamp(1.12989086 * pow(max(t - 60.0, 0.01), -0.07551485), 0.0, 1.0);
    col.b = (t >= 66.0) ? 1.0
        : (t <= 19.0 ? 0.0 : clamp(0.54320679 * log(max(t - 10.0, 1.0)) - 1.19625409, 0.0, 1.0));
    // Convert perceptual sRGB curve to linear HDR working space
    return pow(max(col, vec3(0.0)), vec3(2.15));
}

// -----------------------------------------------------------------------------
// Procedural Deep-Space Skybox (Multi-Scale Stars + Warped Milky Way Nebula)
// -----------------------------------------------------------------------------
vec3 starLayer(vec3 dir, float scale, float densityThreshold, float brightness) {
    vec3 p = dir * scale;
    vec3 cell = floor(p);
    vec3 f = fract(p) - 0.5;

    vec3 rnd = hash33(cell);
    if (rnd.z < densityThreshold) return vec3(0.0);

    vec3 jitter = (rnd - 0.5) * 0.65;
    float d = length(f - jitter);
    float radius = mix(0.032, 0.095, fract(rnd.x * 17.3));
    float core = smoothstep(radius, 0.0, d);
    float halo = exp(-d * 14.0) * 0.35;

    // Stellar spectral classes (O/B blue-white -> A white -> G gold -> K/M amber)
    float temp = mix(3400.0, 19000.0, pow(rnd.y, 1.7));
    vec3 starCol = blackbodyRGB(temp);
    float intensity = (core * core * 2.4 + halo) * brightness * mix(0.45, 2.6, pow(fract(rnd.x * 31.7), 3.0));
    return starCol * intensity;
}

vec3 sampleDeepSpace(vec3 dir) {
    vec3 d = normalize(dir);

    // Tilt galactic plane for dramatic lensing orientation
    vec3 gDir = normalize(vec3(
        d.x * 0.88 - d.y * 0.47,
        d.x * 0.47 + d.y * 0.88,
        d.z
    ));

    float band = exp(-abs(gDir.y) * 4.8);
    float n1 = fbm3D(gDir * 3.4 + vec3(1.2, 4.1, 2.7));
    float n2 = fbm3D(gDir * 7.8 - vec3(3.1, 1.7, 5.4));
    float dustLane = smoothstep(0.42, 0.72, n2) * exp(-abs(gDir.y) * 11.0);

    vec3 deepVoid = vec3(0.004, 0.006, 0.014);
    vec3 outerNebula = vec3(0.035, 0.068, 0.145) * band * pow(n1, 1.35);
    vec3 galacticCore = vec3(0.18, 0.12, 0.085) * exp(-abs(gDir.y) * 7.5) *
                        smoothstep(-0.3, 0.85, gDir.z) * pow(n1, 1.7);
    vec3 cyanWisps = vec3(0.04, 0.12, 0.22) * pow(max(0.0, n1 * n2), 1.6) * (0.35 + 0.65 * band);

    vec3 sky = deepVoid + (outerNebula + galacticCore + cyanWisps) * (1.0 - 0.62 * dustLane);

    // Three layered starfields (fine, medium, hero)
    vec3 stars = vec3(0.0);
    stars += starLayer(d, 95.0,  0.90, 1.25);
    stars += starLayer(d, 195.0, 0.86, 0.75);
    stars += starLayer(d, 340.0, 0.82, 0.40) * (0.45 + 0.9 * band);

    return (sky + stars) * uStarBrightness;
}

// -----------------------------------------------------------------------------
// General Relativistic Geodesic Acceleration (Schwarzschild + Kerr + Binary)
// -----------------------------------------------------------------------------
vec3 singleHoleAccel(vec3 relPos, vec3 vel, float rs, float spin) {
    float r2 = dot(relPos, relPos);
    float r = sqrt(r2);
    vec3 L = cross(relPos, vel);
    float h2 = dot(L, L);

    // Exact 3D Schwarzschild null-geodesic term: a = -1.5 * rs * |r x v|^2 / r^5 * r
    vec3 a = (-1.5 * rs * h2 / max(r2 * r2 * r, 1e-6)) * relPos;

    // Kerr Lense-Thirring frame-dragging twist around +Y spin axis
    if (abs(spin) > 0.001) {
        vec3 spinAxis = vec3(0.0, 1.0, 0.0);
        float invR4 = 1.0 / max(r2 * r2, 1e-5);
        vec3 drag = cross(spinAxis, vel) * (spin * rs * rs * 0.55 * invR4);
        a += drag;
    }
    return a;
}

void getBinaryCenters(out vec3 c1, out vec3 c2, out float rs1, out float rs2, out float sep) {
    // Slow inspiral breathing oscillation so binary loops cinematically forever
    float orbitOmega = 0.62;
    float angle = uTime * orbitOmega;
    sep = 4.6 + 0.45 * sin(uTime * 0.22);
    float halfSep = sep * 0.5;
    c1 = vec3(cos(angle) * halfSep, 0.0, sin(angle) * halfSep);
    c2 = -c1;
    rs1 = 0.76;
    rs2 = 0.64;
}

vec3 geodesicAccel(vec3 pos, vec3 vel) {
    if (uMode == 3) {
        vec3 c1, c2;
        float rs1, rs2, sep;
        getBinaryCenters(c1, c2, rs1, rs2, sep);
        return singleHoleAccel(pos - c1, vel, rs1, uSpin * 0.7) +
               singleHoleAccel(pos - c2, vel, rs2, uSpin * 0.7);
    }
    return singleHoleAccel(pos, vel, RS, uSpin);
}

// -----------------------------------------------------------------------------
// Relativistic Accretion Disk Emission + Doppler Beaming + Gravitational Redshift
// -----------------------------------------------------------------------------
vec4 evaluateDisk(vec3 hitPos, vec3 rayDir, float rIn, float rOut, float rsLocal) {
    float r = length(hitPos.xz);
    if (r < rIn || r > rOut) return vec4(0.0);

    float rn = clamp((r - rIn) / max(rOut - rIn, 0.01), 0.0, 1.0);

    // Smooth radial envelope with bright inner Novikov-Thorne edge
    float innerEdge = smoothstep(rIn, rIn + 0.35 * rsLocal, r);
    float outerEdge = pow(max(0.0, 1.0 - rn), 1.65);

    // Differential Keplerian orbital shear
    float angle = atan(hitPos.z, hitPos.x);
    float omega = 1.65 * pow(max(r / rsLocal, 0.8), -1.35);
    float swirlAngle = angle - uTime * omega + 3.4 * log(max(r / rsLocal, 0.5));

    // Domain-warped spiral filaments
    vec3 p1 = vec3(cos(swirlAngle) * r * 0.65, sin(swirlAngle) * r * 0.65, r * 0.85 - uTime * 0.14);
    float warp = fbm3D(p1 * 0.85);
    vec3 p2 = vec3(
        cos(swirlAngle + warp * 1.6) * r * 1.15,
        sin(swirlAngle + warp * 1.6) * r * 1.15,
        r * 1.65 + warp * 1.3
    );
    float turb = fbm3D(p2);

    // Organic Keplerian spiral filaments (strong domain warp, subtle shear lanes)
    float rings = 0.80 + 0.20 * sin(r * 5.2 + warp * 8.5 - uTime * 0.85);
    float fineStreak = fbm3D(vec3(cos(swirlAngle * 1.5) * r * 1.8, sin(swirlAngle * 1.5) * r * 1.8, r * 2.8));
    float filaments = mix(0.24, 1.55, pow(turb * 0.65 + fineStreak * 0.35, 1.25)) * rings;

    // Hot orbiting magnetic flare knot for Sagittarius A* (mode 2)
    float hotspot = 0.0;
    if (uMode == 2) {
        float spotAngle = -uTime * 0.95;
        vec2 spotCenter = vec2(cos(spotAngle), sin(spotAngle)) * (rIn + 1.15 * rsLocal);
        float dSpot = length(hitPos.xz - spotCenter);
        hotspot = exp(-dSpot * dSpot * 1.4) * 2.2;
    }

    // Novikov-Thorne radial temperature profile
    float x = max(r / max(rIn, 0.5), 1.001);
    float ntProfile = pow(x, -0.75) * pow(max(0.0, 1.0 - pow(x, -0.5)), 0.25);
    // Normalize peak (~0.562 at x=49/36)
    float tempNorm = clamp(ntProfile / 0.562, 0.12, 1.25);
    float localTempK = uDiskTempK * mix(0.30, 1.12, tempNorm) * mix(0.78, 1.22, turb);
    localTempK += hotspot * 5500.0;

    // Relativistic Doppler beaming & gravitational redshift
    vec3 tangent = normalize(vec3(-hitPos.z, 0.0, hitPos.x));
    float beta = clamp(sqrt(0.5 * rsLocal / max(r - 0.85 * rsLocal, 0.45 * rsLocal)), 0.05, 0.72);
    float gamma = inversesqrt(max(1.0 - beta * beta, 0.08));
    // Photon travels along rayDir from camera -> hit, so toward-camera vector is -rayDir
    float cosTheta = dot(tangent, -normalize(rayDir));
    float gravShift = sqrt(clamp(1.0 - rsLocal / max(r, rsLocal * 1.02), 0.08, 1.0));
    float gRaw = gravShift / max(gamma * (1.0 - beta * cosTheta), 0.22);
    float g = mix(1.0, gRaw, uDoppler);

    // Observed temperature shifts by g; bolometric intensity scales strongly (~g^3.2)
    float observedTempK = clamp(localTempK * pow(g, 0.85), 1150.0, 32000.0);
    float beamingBoost = clamp(pow(g, 3.1), 0.14, 5.2);

    vec3 col = blackbodyRGB(observedTempK);

    // Subtle M87* deeper amber-gold thermal palette
    if (uMode == 1) {
        col = mix(col, vec3(1.15, 0.42, 0.08) * dot(col, vec3(0.3, 0.6, 0.1)) * 2.2, 0.35);
    }

    float density = innerEdge * outerEdge * filaments * uDiskDensity;
    float alpha = clamp(density * 0.72, 0.0, 0.94);
    vec3 emission = col * (density * (1.35 + hotspot * 0.9) * beamingBoost);

    return vec4(emission, alpha);
}

// -----------------------------------------------------------------------------
// Volumetric Polar Relativistic Jets (Blandford-Znajek Synchrotron Cones)
// -----------------------------------------------------------------------------
vec3 evaluateJets(vec3 pos, float stepLen) {
    if (uJetPower <= 0.01) return vec3(0.0);
    float ay = abs(pos.y);
    if (ay < 0.95 || ay > 24.0) return vec3(0.0);

    float radial = length(pos.xz);
    float coneRadius = 0.28 + 0.115 * pow(ay, 1.06);
    if (radial > coneRadius * 2.3) return vec3(0.0);

    float coreMask = exp(-(radial * radial) / max(coneRadius * coneRadius * 0.45, 0.01));
    float heightMask = smoothstep(0.95, 2.3, ay) * exp(-ay * 0.115);

    float angle = atan(pos.z, pos.x);
    float helix = 0.6 + 0.4 * sin(angle * 2.0 - ay * 1.45 + uTime * 3.8);
    float n = fbm3D(vec3(pos.xz * 2.2, ay * 0.55 - uTime * 2.4 * sign(pos.y)));

    vec3 jetCoreCol = (uMode == 1) ? vec3(0.55, 0.78, 1.55) : vec3(0.45, 0.72, 1.45);
    vec3 jetEdgeCol = (uMode == 1) ? vec3(0.95, 0.45, 0.18) : vec3(0.28, 0.40, 0.95);
    vec3 col = mix(jetEdgeCol, jetCoreCol, coreMask);

    return col * (coreMask * heightMask * (0.45 + 0.85 * n) * helix * uJetPower * 0.34 * stepLen);
}

// -----------------------------------------------------------------------------
// Tidal Disruption Event (TDE) Spaghettified Stellar Debris Stream (Mode 4)
// -----------------------------------------------------------------------------
vec3 evaluateTdeStream(vec3 pos, float stepLen) {
    if (uMode != 4) return vec3(0.0);
    float r = length(pos);
    if (r < 1.25 || r > 18.0) return vec3(0.0);

    // Parametric logarithmic tidal tail plunging into photon sphere
    float phi = atan(pos.z, pos.x);
    float phase = uTime * 0.38;
    vec3 total = vec3(0.0);

    // Evaluate closest approach to two spiraling tidal arms with smooth head/tail taper
    for (int arm = 0; arm < 2; arm++) {
        float armOffset = float(arm) * PI;
        float u = mod(phi - phase + armOffset + 8.0 * PI, 2.0 * PI);
        float armTaper = smoothstep(0.0, 0.65, u) * smoothstep(2.0 * PI, 2.0 * PI - 0.85, u);
        float spiralR = 1.9 + 1.55 * u;
        float dR = abs(r - spiralR);
        float streamTilt = 0.30 * sin(phi + phase) * (r * 0.26);
        float dY = abs(pos.y - streamTilt);

        float width = mix(0.20, 0.78, clamp((r - 1.9) / 10.0, 0.0, 1.0));
        float tube = exp(-(dR * dR + dY * dY * 2.2) / (width * width)) * armTaper;
        if (tube > 0.01) {
            float n = fbm3D(pos * 1.5 - vec3(uTime * 0.6, 0.0, uTime * 0.4));
            float tempK = mix(17500.0, 3800.0, clamp((r - 1.9) / 11.0, 0.0, 1.0));
            vec3 col = blackbodyRGB(tempK);
            total += col * (tube * (0.45 + 0.95 * n) * 0.78 * stepLen);
        }
    }

    // Incandescent disrupted star core orbiting at r ~ 8.4 r_s
    float starAng = phase + 0.8;
    vec3 starPos = vec3(cos(starAng) * 8.4, 1.2 * sin(starAng), sin(starAng) * 8.4);
    float dStar = length(pos - starPos);
    if (dStar < 2.2) {
        float core = exp(-dStar * dStar * 2.8);
        total += vec3(0.85, 0.94, 1.45) * (core * 2.8 * stepLen);
    }

    return total;
}

// -----------------------------------------------------------------------------
// Binary Merger Tidal Plasma Bridge (Mode 3)
// -----------------------------------------------------------------------------
vec3 evaluateBinaryPlasma(vec3 prevPos, vec3 pos, vec3 rayDir, float stepLen) {
    vec3 c1, c2;
    float rs1, rs2, sep;
    getBinaryCenters(c1, c2, rs1, rs2, sep);

    vec3 accum = vec3(0.0);

    // Exact equatorial plane crossing check for both mini-disks + circumbinary disk
    if ((prevPos.y > 0.0 && pos.y <= 0.0) || (prevPos.y < 0.0 && pos.y >= 0.0)) {
        float t = abs(prevPos.y) / max(abs(prevPos.y - pos.y), 1e-5);
        vec3 hit = mix(prevPos, pos, t);

        // Mini-disk around BH 1
        vec4 d1 = evaluateDisk(hit - c1, rayDir, rs1 * 1.55, rs1 * 3.1, rs1);
        accum += d1.rgb * 1.15;
        // Mini-disk around BH 2
        vec4 d2 = evaluateDisk(hit - c2, rayDir, rs2 * 1.55, rs2 * 2.9, rs2);
        accum += d2.rgb * 1.15;
        // Circumbinary accretion ring outside both orbits
        vec4 dc = evaluateDisk(hit, rayDir, sep * 0.95, sep * 2.45, 1.15);
        accum += dc.rgb * 0.85;
    }

    // Glowing S-shaped tidal bridge connecting BH 1 and BH 2
    vec3 ab = c2 - c1;
    float abLen2 = max(dot(ab, ab), 0.01);
    float proj = clamp(dot(pos - c1, ab) / abLen2, 0.0, 1.0);
    vec3 closest = c1 + ab * proj;
    float dBridge = length(pos - closest);
    if (dBridge < 1.25) {
        float mask = exp(-dBridge * dBridge * 3.8) * sin(proj * PI);
        float n = fbm3D(pos * 2.1 + vec3(uTime * 0.8, 0.0, -uTime * 0.8));
        vec3 bCol = blackbodyRGB(mix(7000.0, 15500.0, n));
        accum += bCol * (mask * (0.4 + 0.9 * n) * 0.68 * stepLen);
    }

    return accum;
}

// -----------------------------------------------------------------------------
// Main Ray-Marching Entry Point
// -----------------------------------------------------------------------------
void main() {
    vec2 ndc = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    ndc.x *= aspect;

    vec3 rayDir = normalize(
        uCamBasis[0] * (ndc.x * uFovTan) +
        uCamBasis[1] * (ndc.y * uFovTan) +
        uCamBasis[2]
    );

    vec3 pos = uCamPos;
    vec3 vel = rayDir;

    int maxSteps = (uQuality == 0) ? 140 : ((uQuality == 1) ? 210 : 300);
    float stepFactor = (uQuality == 0) ? 0.075 : ((uQuality == 1) ? 0.055 : 0.040);

    vec3 accumColor = vec3(0.0);
    float transmittance = 1.0;
    bool captured = false;
    float minDistToHorizon = 1e5;

    // Slight per-pixel temporal-free blue-ish jitter to eliminate stepping bands in volumetric corona
    float jitter = (hash12(gl_FragCoord.xy) - 0.5) * 0.12;

    vec3 c1 = vec3(0.0), c2 = vec3(0.0);
    float rs1 = RS, rs2 = RS, sep = 0.0;
    if (uMode == 3) {
        getBinaryCenters(c1, c2, rs1, rs2, sep);
    }

    for (int i = 0; i < 320; i++) {
        if (i >= maxSteps || transmittance < 0.015) break;

        float r;
        if (uMode == 3) {
            float d1 = length(pos - c1) / rs1;
            float d2 = length(pos - c2) / rs2;
            r = min(d1, d2);
            if (d1 <= 1.02 || d2 <= 1.02) {
                captured = true;
                break;
            }
            if (length(pos) > 72.0 && i > 12) break;
        } else {
            r = length(pos);
            if (r <= RS * 1.015) {
                captured = true;
                break;
            }
            if (r > 72.0 && i > 12) break;
        }

        minDistToHorizon = min(minDistToHorizon, r);

        // Adaptive step size: tiny near photon sphere (r ~ 1.5), larger in far field
        float h = clamp(stepFactor * r, 0.028, 1.35);
        if (i == 0) h *= (1.0 + jitter);

        vec3 prevPos = pos;

        // 4th-order Runge-Kutta (RK4) Geodesic Step
        vec3 k1p = vel;
        vec3 k1v = geodesicAccel(pos, vel);

        vec3 p2 = pos + 0.5 * h * k1p;
        vec3 v2 = vel + 0.5 * h * k1v;
        vec3 k2p = v2;
        vec3 k2v = geodesicAccel(p2, v2);

        vec3 p3 = pos + 0.5 * h * k2p;
        vec3 v3 = vel + 0.5 * h * k2v;
        vec3 k3p = v3;
        vec3 k3v = geodesicAccel(p3, v3);

        vec3 p4 = pos + h * k3p;
        vec3 v4 = vel + h * k3v;
        vec3 k4p = v4;
        vec3 k4v = geodesicAccel(p4, v4);

        pos += (h / 6.0) * (k1p + 2.0 * k2p + 2.0 * k3p + k4p);
        vel += (h / 6.0) * (k1v + 2.0 * k2v + 2.0 * k3v + k4v);

        // Evaluate astrophysical emission
        if (uMode == 3) {
            vec3 binEmit = evaluateBinaryPlasma(prevPos, pos, vel, h);
            accumColor += transmittance * binEmit;
            transmittance *= exp(-dot(binEmit, vec3(0.18)) * 0.45);
        } else {
            // Exact equatorial accretion disk crossing (crisp primary + lensed n=1, n=2 photon rings!)
            if ((prevPos.y > 0.0 && pos.y <= 0.0) || (prevPos.y < 0.0 && pos.y >= 0.0)) {
                float frac = abs(prevPos.y) / max(abs(prevPos.y - pos.y), 1e-5);
                vec3 hit = mix(prevPos, pos, frac);
                vec4 disk = evaluateDisk(hit, vel, uDiskInner, uDiskOuter, RS);
                if (disk.a > 0.001) {
                    accumColor += transmittance * disk.rgb;
                    transmittance *= (1.0 - disk.a * 0.78);
                }
            }

            // Soft volumetric disk corona for 3D luminous depth when grazing the disk plane
            float rCyl = length(pos.xz);
            float slabHalf = mix(0.12, 0.52, clamp((rCyl - uDiskInner) / max(uDiskOuter - uDiskInner, 0.1), 0.0, 1.0));
            if (abs(pos.y) < slabHalf && rCyl > uDiskInner * 0.92 && rCyl < uDiskOuter * 1.05) {
                float vFade = exp(-(pos.y * pos.y) / max(slabHalf * slabHalf * 0.35, 0.005));
                vec4 corona = evaluateDisk(vec3(pos.x, 0.0, pos.z), vel, uDiskInner * 0.92, uDiskOuter * 1.05, RS);
                accumColor += transmittance * corona.rgb * (vFade * 0.22 * h);
                transmittance *= exp(-corona.a * vFade * 0.14 * h);
            }

            // Relativistic polar jets
            if (uJetPower > 0.01) {
                accumColor += transmittance * evaluateJets(pos, h);
            }

            // Tidal Disruption Event debris stream
            if (uMode == 4) {
                accumColor += transmittance * evaluateTdeStream(pos, h);
            }
        }
    }

    // Subtle optically-thin photon sphere scattering halo right along the critical shadow rim
    if (!captured && minDistToHorizon < 1.95 && uMode != 3) {
        float rim = exp(-pow((minDistToHorizon - 1.48) / 0.18, 2.0));
        vec3 rimCol = blackbodyRGB(uDiskTempK * 1.25);
        accumColor += transmittance * rimCol * (rim * 0.18 * uDiskDensity);
    }

    // Escaped photons sample the gravitationally lensed procedural skybox!
    if (!captured) {
        vec3 sky = sampleDeepSpace(vel);
        accumColor += transmittance * sky;
    }

    // Clamp extreme HDR spikes cleanly so bloom never produces NaNs
    accumColor = clamp(accumColor, vec3(0.0), vec3(28.0));
    fragColor = vec4(accumColor, 1.0);
}
`;

export const BRIGHT_PASS_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneTex;
uniform float uThreshold;

void main() {
    vec3 col = texture(uSceneTex, vUv).rgb;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    // Soft-knee HDR luminance extraction
    float knee = 0.55;
    float soft = clamp(lum - uThreshold + knee, 0.0, 2.0 * knee);
    soft = (soft * soft) / max(4.0 * knee, 1e-4);
    float contrib = max(soft, lum - uThreshold) / max(lum, 1e-4);
    fragColor = vec4(col * clamp(contrib, 0.0, 4.0), 1.0);
}
`;

export const BLUR_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform vec2 uTexelOffset; // (dx, 0) or (0, dy)

void main() {
    // 9-tap separable Gaussian kernel
    const float w0 = 0.2270270270;
    const float w1 = 0.1945945946;
    const float w2 = 0.1216216216;
    const float w3 = 0.0540540541;
    const float w4 = 0.0162162162;

    vec3 sum = texture(uTex, vUv).rgb * w0;
    sum += texture(uTex, vUv + uTexelOffset * 1.0).rgb * w1;
    sum += texture(uTex, vUv - uTexelOffset * 1.0).rgb * w1;
    sum += texture(uTex, vUv + uTexelOffset * 2.0).rgb * w2;
    sum += texture(uTex, vUv - uTexelOffset * 2.0).rgb * w2;
    sum += texture(uTex, vUv + uTexelOffset * 3.0).rgb * w3;
    sum += texture(uTex, vUv - uTexelOffset * 3.0).rgb * w3;
    sum += texture(uTex, vUv + uTexelOffset * 4.0).rgb * w4;
    sum += texture(uTex, vUv - uTexelOffset * 4.0).rgb * w4;

    fragColor = vec4(sum, 1.0);
}
`;

export const COMPOSITE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneTex;
uniform sampler2D uBloomTightTex;
uniform sampler2D uBloomWideTex;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uEhtMode;       // 0.0 = Optical GR, 1.0 = EHT 1.3mm Radio Interferometer

// ACES Filmic Tone Mapping (Krzysztof Narkowicz fit)
vec3 acesFilm(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

// Authentic Event Horizon Telescope (EHT) 1.3mm false-color plasma map (afmhot-inspired)
vec3 ehtColormap(float v) {
    float x = clamp(v, 0.0, 1.0);
    vec3 c0 = vec3(0.00, 0.00, 0.00);
    vec3 c1 = vec3(0.32, 0.02, 0.01);
    vec3 c2 = vec3(0.86, 0.24, 0.02);
    vec3 c3 = vec3(1.00, 0.66, 0.14);
    vec3 c4 = vec3(1.00, 0.97, 0.82);

    if (x < 0.25) return mix(c0, c1, x / 0.25);
    if (x < 0.55) return mix(c1, c2, (x - 0.25) / 0.30);
    if (x < 0.82) return mix(c2, c3, (x - 0.55) / 0.27);
    return mix(c3, c4, (x - 0.82) / 0.18);
}

float hashDither(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
}

void main() {
    // Subtle radial optical dispersion at screen edges
    vec2 centered = vUv - 0.5;
    float r2 = dot(centered, centered);
    vec2 chroma = centered * (0.0032 * r2);

    vec3 scene;
    scene.r = texture(uSceneTex, vUv + chroma).r;
    scene.g = texture(uSceneTex, vUv).g;
    scene.b = texture(uSceneTex, vUv - chroma).b;

    vec3 bloomTight = texture(uBloomTightTex, vUv).rgb;
    vec3 bloomWide  = texture(uBloomWideTex, vUv).rgb;

    vec3 hdr = scene + (bloomTight * 0.62 + bloomWide * 0.52) * uBloomStrength;

    // Optional Event Horizon Telescope (EHT) 1.3mm VLBI Radio Beam Convolution
    if (uEhtMode > 0.01) {
        vec3 radioBlur = bloomTight * 0.42 + bloomWide * 0.92;
        float rawFlux = dot(radioBlur, vec3(0.28, 0.58, 0.14)) * uExposure;
        // Subtract dim optical background floor so EHT 1.3mm radio sky stays pure black
        float flux = max(0.0, rawFlux - 0.18) * 1.12;
        vec3 ehtCol = ehtColormap(pow(clamp(flux / (1.0 + flux * 0.72), 0.0, 1.0), 0.92));
        vec3 optical = acesFilm(hdr * uExposure);
        vec3 blended = mix(optical, ehtCol, clamp(uEhtMode, 0.0, 1.0));
        float vig = 1.0 - r2 * 0.42;
        vec3 srgb = pow(max(blended * vig, vec3(0.0)), vec3(1.0 / 2.2));
        srgb += hashDither(gl_FragCoord.xy) / 255.0;
        fragColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
        return;
    }

    vec3 mapped = acesFilm(hdr * uExposure);

    // Cinema vignette & subtle 8-bit dither
    float vignette = 1.0 - r2 * 0.34;
    mapped *= vignette;
    vec3 srgb = pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2));
    srgb += hashDither(gl_FragCoord.xy) / 255.0;

    fragColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
}
`;
