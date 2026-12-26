"""
Singularity — Automated WebGL2 Visual Verification & Media Capture Pipeline
Spins up a local static server, drives the live WebGL2 simulation via Playwright,
verifies zero console/shader errors, captures crisp 1600x900 gallery screenshots,
and encodes a smooth looping Hero GIF via FFmpeg two-pass palettegen/paletteuse.
"""

import os
import sys
import time
import shutil
import threading
import subprocess
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS_DIR = os.path.join(ROOT_DIR, "docs")
FRAMES_DIR = os.path.join(ROOT_DIR, "_gif_frames")
FFMPEG_EXE = shutil.which("ffmpeg") or r"C:\Users\LEGION\AppData\Local\Python\pythoncore-3.14-64\Scripts\ffmpeg.exe"

os.makedirs(DOCS_DIR, exist_ok=True)


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def start_server():
    handler = partial(QuietHandler, directory=ROOT_DIR)
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def assert_image_not_blank(path, label):
    img = Image.open(path).convert("RGB")
    arr = np.asarray(img, dtype=np.float32)
    mean_luma = float(arr.mean())
    max_val = float(arr.max())
    bright_ratio = float((arr.max(axis=2) > 90).mean())
    print(f"[QA] {label}: mean={mean_luma:.1f}, max={max_val:.0f}, bright={bright_ratio*100:.2f}%", flush=True)
    if max_val < 80 or bright_ratio < 0.01:
        raise RuntimeError(f"Captured frame '{label}' appears blank/dark (mean={mean_luma}, max={max_val})")


def main():
    server, port = start_server()
    base_url = f"http://127.0.0.1:{port}/index.html"
    print(f"[*] Serving Singularity at {base_url}", flush=True)

    errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--enable-webgl",
                "--ignore-gpu-blocklist",
                "--use-gl=angle",
                "--enable-unsafe-swiftshader",
            ],
        )
        context = browser.new_context(
            viewport={"width": 1600, "height": 900},
            device_scale_factor=1,
        )
        page = context.new_page()
        page.on("pageerror", lambda err: errors.append(f"PAGEERROR: {err}"))
        page.on("console", lambda msg: errors.append(f"CONSOLE_ERR: {msg.text}") if msg.type == "error" else None)

        page.goto(f"{base_url}?preset=gargantua&quality=2&orbit=0&t=3.5", wait_until="networkidle")
        page.wait_for_function("() => Boolean(window.__SINGULARITY__)", timeout=15000)

        gpu_info = page.evaluate("() => window.__SINGULARITY__.gpuInfo")
        print(f"[*] Active WebGL2 Renderer: {gpu_info}", flush=True)

        def snap(preset_id, out_name, sim_t, cam=None, state_patch=None, hud_hidden=False, drawer_open=False):
            page.evaluate(
                """({presetId, simT, cam, patch, hudHidden, drawerOpen}) => {
                    const s = window.__SINGULARITY__;
                    s.setPreset(presetId, true);
                    s.setAutoOrbit(false);
                    if (patch) s.setState(patch);
                    if (cam) s.setCamera(cam, true);
                    s.setHudHidden(hudHidden);
                    s.setDrawerOpen(drawerOpen);
                    s.stepAndRender(simT);
                }""",
                {
                    "presetId": preset_id,
                    "simT": sim_t,
                    "cam": cam,
                    "patch": state_patch,
                    "hudHidden": hud_hidden,
                    "drawerOpen": drawer_open,
                },
            )
            page.wait_for_timeout(320)
            out_path = os.path.join(DOCS_DIR, out_name)
            page.screenshot(path=out_path, type="png")
            assert_image_not_blank(out_path, out_name)

        # 1. Flagship Gargantua hero shot (with sleek Observatory HUD)
        snap(
            "gargantua",
            "gargantua.png",
            sim_t=4.2,
            cam={"theta": 0.42, "phi": 0.145, "distance": 15.2, "fovDeg": 45},
            state_patch={"quality": 2, "showGeodesics": False, "showGwScope": False},
            hud_hidden=False,
            drawer_open=False,
        )

        # 2. M87* with twin relativistic jets & Physics Lab drawer open
        snap(
            "m87",
            "m87_jets.png",
            sim_t=5.8,
            cam={"theta": -0.45, "phi": 0.25, "distance": 16.6, "fovDeg": 48},
            state_patch={"quality": 2, "ehtMode": False},
            hud_hidden=False,
            drawer_open=True,
        )

        # 3. M87* in Event Horizon Telescope 1.3mm Radio Interferometer mode
        snap(
            "m87",
            "m87_eht_radio.png",
            sim_t=5.8,
            cam={"theta": -0.35, "phi": 0.62, "distance": 17.8, "fovDeg": 44},
            state_patch={"quality": 2, "ehtMode": True, "jetPower": 0.0, "diskOuter": 7.6, "exposure": 1.02},
            hud_hidden=False,
            drawer_open=False,
        )

        # 4. Binary Black Hole Merger + Live LIGO GW Strain Oscilloscope
        # Step a few frames so the oscilloscope waveform populates cleanly
        page.evaluate(
            """() => {
                const s = window.__SINGULARITY__;
                s.setPreset('binary', true);
                s.setAutoOrbit(false);
                s.setState({ quality: 2, showGwScope: true, showGeodesics: false });
                s.setCamera({ theta: 0.48, phi: 0.44, distance: 18.0, fovDeg: 48 }, true);
                s.setHudHidden(false);
                s.setDrawerOpen(false);
                for (let k = 0; k < 12; k++) {
                    s.stepAndRender(3.0 + k * 0.06);
                }
            }"""
        )
        page.wait_for_timeout(120)
        bin_path = os.path.join(DOCS_DIR, "binary_merger.png")
        page.screenshot(path=bin_path, type="png")
        assert_image_not_blank(bin_path, "binary_merger.png")

        # 5. Tidal Disruption Event + Live RK4 Geodesic Ray Inspector
        snap(
            "tde",
            "tde_geodesics.png",
            sim_t=6.4,
            cam={"theta": -0.60, "phi": 0.34, "distance": 17.2, "fovDeg": 48},
            state_patch={"quality": 2, "showGeodesics": True, "showGwScope": False},
            hud_hidden=False,
            drawer_open=False,
        )

        # 6. Capture 36 silky-smooth orbital frames for looping Hero GIF (< 5 MB for instant GitHub load!)
        print("[*] Capturing 36 orbital frames for docs/hero_preview.gif...", flush=True)
        if os.path.exists(FRAMES_DIR):
            shutil.rmtree(FRAMES_DIR)
        os.makedirs(FRAMES_DIR, exist_ok=True)

        gif_page = browser.new_page(viewport={"width": 800, "height": 450}, device_scale_factor=1)
        gif_page.on("pageerror", lambda err: errors.append(f"GIF_PAGEERROR: {err}"))
        gif_page.goto(f"{base_url}?preset=gargantua&quality=1&orbit=0&hud=0", wait_until="networkidle")
        gif_page.wait_for_function("() => Boolean(window.__SINGULARITY__)", timeout=15000)

        num_frames = 36
        for idx in range(num_frames):
            frac = idx / float(num_frames)
            theta = 0.25 + frac * 1.15
            phi = 0.11 + 0.18 * float(np.sin(frac * 2.0 * np.pi))
            dist = 15.8 - 1.5 * float(np.sin(frac * np.pi))
            sim_t = 2.0 + frac * 4.2
            gif_page.evaluate(
                """({theta, phi, dist, simT}) => {
                    const s = window.__SINGULARITY__;
                    s.setPreset('gargantua', true);
                    s.setAutoOrbit(false);
                    s.setHudHidden(true);
                    s.setState({ quality: 1, bloomStrength: 0.92, exposure: 1.08 });
                    s.setCamera({ theta, phi, distance: dist, fovDeg: 45 }, true);
                    s.stepAndRender(simT);
                }""",
                {"theta": theta, "phi": phi, "dist": dist, "simT": sim_t},
            )
            gif_page.screenshot(path=os.path.join(FRAMES_DIR, f"frame_{idx:03d}.png"), type="png")

        gif_page.close()
        browser.close()

    server.shutdown()

    if errors:
        print("[!] Browser errors detected:", file=sys.stderr)
        for e in errors:
            print("   ", e, file=sys.stderr)
        sys.exit(1)

    # Encode crisp two-pass palette-optimized looping GIF (< 5 MB for fast GitHub Camo delivery)
    palette_path = os.path.join(FRAMES_DIR, "palette.png")
    gif_out = os.path.join(DOCS_DIR, "hero_preview.gif")

    subprocess.run(
        [
            FFMPEG_EXE, "-y",
            "-framerate", "15",
            "-i", os.path.join(FRAMES_DIR, "frame_%03d.png"),
            "-vf", "scale=720:-1:flags=lanczos,palettegen=max_colors=128:stats_mode=diff",
            palette_path,
        ],
        check=True,
        capture_output=True,
    )
    subprocess.run(
        [
            FFMPEG_EXE, "-y",
            "-framerate", "15",
            "-i", os.path.join(FRAMES_DIR, "frame_%03d.png"),
            "-i", palette_path,
            "-lavfi", "scale=720:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4",
            "-loop", "0",
            gif_out,
        ],
        check=True,
        capture_output=True,
    )

    shutil.rmtree(FRAMES_DIR, ignore_errors=True)
    gif_mb = os.path.getsize(gif_out) / (1024 * 1024)
    print(f"[OK] Encoded {gif_out} ({gif_mb:.2f} MB) with ZERO browser/shader errors!", flush=True)


if __name__ == "__main__":
    main()
