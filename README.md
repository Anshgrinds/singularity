<div align="center">

# 🕳️ SINGULARITY

### Real-Time General Relativistic Black Hole Ray Tracer & Gravitational Lensing Observatory

**Zero-dependency WebGL2 / GLSL ES 3.0 · 4th-Order Runge-Kutta Null Geodesics · Kerr Frame-Dragging · Relativistic Doppler Beaming · EHT 1.3mm Radio Mode · Binary Black Hole Mergers & LIGO Gravitational Waves**

[![Launch Live Simulation](https://img.shields.io/badge/LAUNCH_LIVE_DEMO-60_FPS_WebGL2-fbbf24?style=for-the-badge&logo=webgl&logoColor=03050a)](https://anshgrinds.github.io/singularity/)
[![Singularity CI](https://img.shields.io/github/actions/workflow/status/Anshgrinds/singularity/ci.yml?style=for-the-badge&label=GR%20Physics%20CI)](https://github.com/Anshgrinds/singularity/actions)
[![Dependencies](https://img.shields.io/badge/Dependencies-0_External-10b981?style=for-the-badge)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge)](LICENSE)

<br />

<a href="https://anshgrinds.github.io/singularity/">
  <img src="docs/hero_preview.gif" alt="Singularity Real-Time WebGL2 Relativistic Black Hole Orbit Preview" width="820" />
</a>

*Every frame above is ray-traced in real time on the GPU with zero textures, zero WebGL libraries, and zero external dependencies.*

</div>

---

## ✨ Live Deep-Link Presets

Click any preset to jump directly into that astrophysical simulation in your browser:

| Preset | Physics Modeled | Direct Live Link |
| :--- | :--- | :--- |
| **1. Gargantua** | Near-extremal Kerr spin ($a^* = 0.96$), tight ISCO, golden Novikov-Thorne disk & photon ring | [Launch Gargantua →](https://anshgrinds.github.io/singularity/?preset=gargantua) |
| **2. M87\* + Relativistic Jets** | $6.5\text{B } M_\odot$ supermassive core with twin Blandford-Znajek synchrotron jets | [Launch M87\* →](https://anshgrinds.github.io/singularity/?preset=m87) |
| **2b. M87\* EHT 1.3mm VLBI** | Event Horizon Telescope radio-beam convolution & false-color `afmhot` intensity map | [Launch EHT Radio Mode →](https://anshgrinds.github.io/singularity/?preset=m87&eht=1) |
| **3. Sagittarius A\*** | Milky Way galactic center with orbiting relativistic magnetic flare hot-spot | [Launch Sgr A\* →](https://anshgrinds.github.io/singularity/?preset=sgra) |
| **4. Binary Merger** | Dual orbiting black holes warping spacetime simultaneously + live LIGO $h_+/h_\times$ oscilloscope | [Launch Binary Merger →](https://anshgrinds.github.io/singularity/?preset=binary) |
| **5. Tidal Disruption (TDE)** | Spaghettified star shredded into a glowing spiral debris stream + RK4 Geodesic Inspector | [Launch Tidal Disruption →](https://anshgrinds.github.io/singularity/?preset=tde) |

---

## 📸 Visual Observatory Gallery

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/gargantua.png" alt="Gargantua Spinning Kerr Black Hole" />
      <br />
      <strong>Gargantua — Kerr Spin &amp; Relativistic Doppler Beaming</strong>
    </td>
    <td width="50%" align="center">
      <img src="docs/m87_jets.png" alt="M87* Supermassive Black Hole with Relativistic Jets and Physics Lab" />
      <br />
      <strong>M87* — Twin Polar Synchrotron Jets &amp; Live Physics Lab</strong>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/binary_merger.png" alt="Binary Black Hole Merger with LIGO Gravitational Wave Strain" />
      <br />
      <strong>Binary Merger — Dual Shadows, Tidal Bridge &amp; LIGO Strain</strong>
    </td>
    <td width="50%" align="center">
      <img src="docs/tde_geodesics.png" alt="Tidal Disruption Event with RK4 Geodesic Inspector" />
      <br />
      <strong>Tidal Disruption — Shredded Star &amp; Live RK4 Geodesic Inspector</strong>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/m87_eht_radio.png" alt="Event Horizon Telescope 1.3mm Radio Interferometer Mode" width="68%" />
      <br />
      <strong>Event Horizon Telescope (EHT) 1.3mm VLBI Radio Comparison Mode</strong> (press <kbd>E</kbd> anytime to toggle)
    </td>
  </tr>
</table>

---

## 🌌 General Relativity & Rendering Architecture

![Singularity Multi-Pass WebGL2 GPU Pipeline](docs/architecture.svg)

### 1. Exact 3D Null-Geodesic Integration (RK4)
Rather than faking gravitational lensing with a 2D screen-space warp, **Singularity** integrates every pixel's photon trajectory in 3D curved spacetime using 4th-order Runge-Kutta (RK4) on the exact Schwarzschild null-geodesic equation with conserved orbital angular momentum $\vec{L} = \vec{r} \times \vec{v}$:

$$\frac{d^2 u}{d\phi^2} + u = \frac{3}{2} r_s u^2 \quad \Longleftrightarrow \quad \vec{a}(\vec{r}) = -\frac{3}{2} r_s \frac{|\vec{r} \times \vec{v}|^2}{|\vec{r}|^5} \vec{r}$$

This single 3D vector equation naturally produces:
- The exact **photon sphere** at $r_{\text{ph}} = 1.5\,r_s$
- The exact **critical shadow radius** $b_{\text{crit}} = \frac{3\sqrt{3}}{2} r_s \approx 2.598076\,r_s$
- True **multi-order lensed photon rings** ($n=1$ underside of the accretion disk + $n=2$ razor-thin relativistic rim)
- **Kerr Lense-Thirring frame-dragging** controlled continuously by dimensionless spin $a^* \in [0, 0.998]$

### 2. Relativistic Radiative Transfer & Doppler Beaming
- **Bardeen-Press-Teukolsky Kerr ISCO:** Computes the exact innermost stable circular orbit from $3.0\,r_s$ ($a^*=0$) down toward $0.5\,r_s$ ($a^* \to 1$).
- **Novikov-Thorne Temperature Profile:** $T(r) \propto r^{-3/4}(1 - \sqrt{r_{\text{in}}/r})^{1/4}$ mapped through a calibrated Planck blackbody Kelvin $\to$ linear RGB spectrum.
- **Doppler + Gravitational Frequency Shift:**
  $$g = \frac{\sqrt{1 - r_s / r}}{\gamma (1 - \vec{\beta} \cdot \hat{d}_{\text{obs}})}, \qquad T_{\text{obs}} = g\,T_{\text{emit}}, \qquad I_{\text{obs}} \propto g^4 I_{\text{emit}}$$
  Gas swinging toward the camera blazes incandescent white-gold while the receding limb shifts deep crimson.

### 3. Multi-Pass HDR Bloom & Procedural Deep-Space Skybox
- **7-Pass WebGL2 HDR Pipeline:** Fullscreen RK4 ray trace into `RGBA16F` floating-point FBO $\to$ soft-knee HDR bright extraction $\to$ dual-scale separable 9-tap Gaussian bloom pyramid (tight + wide halo) $\to$ ACES Filmic tone mapping + subtle edge chromatic dispersion + dithered sRGB output.
- **Zero Texture Assets:** Both the multi-scale spectral-class starfield (O/B/A/F/G/K/M stars) and tilted Milky Way dust nebula are synthesized purely in 3D direction space, stretching smoothly into curved **Einstein rings** around the shadow.

---

## 🧪 Automated Physics Verification

`src/physics.js` is a shared ES module powering both the live Observatory telemetry/overlays and an automated zero-dependency Node.js verification suite (`tests/physics.test.mjs`):

```bash
npm test
```

Verified invariants on every commit via GitHub Actions CI:
- Schwarzschild radius $r_s$, photon sphere $1.5\,r_s$, and shadow radius $b_{\text{crit}} = 2.598076\,r_s$
- Exact Bardeen-Press-Teukolsky Kerr ISCO limits (Schwarzschild $3.0\,r_s$, extremal prograde $\to 0.5\,r_s$, retrograde $\to 4.5\,r_s$)
- Gravitational time dilation $d\tau/dt = \sqrt{1 - r_s/r}$, redshift $z$, and approaching/receding Doppler asymmetry
- Novikov-Thorne peak location ($r = \frac{49}{36} r_{\text{in}}$) and Planck blackbody RGB chromaticity
- **RK4 Numerical Geodesics vs. Analytic Einstein Deflection** ($\Delta\phi = 2\frac{r_s}{b} + \frac{15\pi}{16}\left(\frac{r_s}{b}\right)^2 + \frac{16}{3}\left(\frac{r_s}{b}\right)^3$) verified to `< 1.5%` relative error across weak-to-strong field impact parameters, plus exact sub-critical horizon capture ($b < b_{\text{crit}}$)
- Binary merger quadrupole gravitational-wave polarizations ($h_+, h_\times$)

---

## 🎮 Controls & Shortcuts

| Input / Shortcut | Action |
| :--- | :--- |
| **Left-Drag / Touch Drag** | Orbit observer camera smoothly in 3D |
| **Scroll Wheel / Pinch** | Dive closer to the event horizon (watch live $d\tau/dt$ time dilation drop!) |
| <kbd>1</kbd> – <kbd>5</kbd> | Morph smoothly between all 5 astrophysical presets |
| <kbd>E</kbd> | Toggle **Event Horizon Telescope 1.3mm Radio Mode** |
| <kbd>G</kbd> | Toggle live **RK4 Null-Geodesic Ray Inspector** |
| <kbd>W</kbd> | Toggle live **LIGO Gravitational Wave Oscilloscope** |
| <kbd>Space</kbd> | Pause / Resume spacetime evolution |
| <kbd>H</kbd> | Toggle **Cinema Mode** (hide/show Observatory HUD) |
| <kbd>S</kbd> | Capture lossless **PNG Snapshot** |
| <kbd>R</kbd> | Reset camera to preset framing |

---

## 🚀 Run Locally

Zero build step. Zero `npm install`. Serve any static HTTP server from the repo root:

```bash
git clone https://github.com/Anshgrinds/singularity.git
cd singularity

# Run General Relativity physics unit tests
npm test

# Launch locally (any static server works)
python -m http.server 8080
# -> Open http://localhost:8080
```

---

## 📁 Project Structure

```text
singularity/
├── index.html               # Full-bleed WebGL2 canvas & Obsidian Observatory HUD
├── styles.css               # Concentric glassmorphic surfaces, tabular-nums & reduced-motion guards
├── src/
│   ├── physics.js           # Shared General Relativity math, Kerr ISCO, RK4 geodesics & GW strain
│   ├── shaders.js           # GLSL ES 3.0 RK4 black hole ray tracer, EHT mode & HDR bloom passes
│   ├── renderer.js          # 7-pass WebGL2 RGBA16F FBO & dual-scale Gaussian bloom pipeline
│   ├── camera.js            # Damped spherical orbit & pinch-zoom observer controller
│   ├── presets.js           # Gargantua, M87*, Sagittarius A*, Binary Merger & Tidal Disruption
│   ├── overlays.js          # Live Canvas2D RK4 Geodesic Inspector & LIGO GW Oscilloscope
│   └── app.js               # State morphing, telemetry HUD, PNG snapshot & 60 FPS WebM recorder
├── tests/
│   └── physics.test.mjs     # Zero-dependency Node.js General Relativity verification suite
├── scripts/
│   └── capture_media.py     # Playwright GPU QA & FFmpeg palettegen Hero GIF generator
└── docs/                    # Real GPU-rendered preview GIF, gallery PNGs & architecture SVG
```

---

## 📜 License

MIT License — engineered by [Ansh Jha (`@Anshgrinds`)](https://github.com/Anshgrinds).
