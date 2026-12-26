/**
 * Singularity — Multi-Pass WebGL2 HDR Ray-Tracing & Bloom Pipeline
 *
 * Manages RGBA16F floating-point framebuffers (with automatic RGBA8 graceful fallback),
 * multi-scale separable Gaussian bloom pyramid, dynamic resolution scaling,
 * and clean screenshot capture.
 */

import {
    FULLSCREEN_VERT,
    BLACKHOLE_RAYTRACE_FRAG,
    BRIGHT_PASS_FRAG,
    BLUR_FRAG,
    COMPOSITE_FRAG,
} from './shaders.js';

export class SingularityRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        const gl = canvas.getContext('webgl2', {
            alpha: false,
            antialias: false,
            depth: false,
            stencil: false,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: true, // Enables zero-glitch instant 4K PNG snapshots
        });

        if (!gl) {
            throw new Error('WebGL2 is not supported by this browser/GPU.');
        }

        this.gl = gl;
        this.hasFloatFbo = Boolean(gl.getExtension('EXT_color_buffer_float'));
        this.hasFloatLinear = Boolean(gl.getExtension('OES_texture_float_linear'));
        this.vao = gl.createVertexArray();

        this.programs = {
            raytrace: this._buildProgram(FULLSCREEN_VERT, BLACKHOLE_RAYTRACE_FRAG, 'raytrace'),
            bright:   this._buildProgram(FULLSCREEN_VERT, BRIGHT_PASS_FRAG, 'bright'),
            blur:     this._buildProgram(FULLSCREEN_VERT, BLUR_FRAG, 'blur'),
            composite:this._buildProgram(FULLSCREEN_VERT, COMPOSITE_FRAG, 'composite'),
        };

        this.uniforms = {
            raytrace:  this._cacheUniforms(this.programs.raytrace, [
                'uResolution', 'uTime', 'uCamPos', 'uCamBasis', 'uFovTan',
                'uMode', 'uSpin', 'uDiskInner', 'uDiskOuter', 'uDiskTempK',
                'uDiskDensity', 'uDoppler', 'uJetPower', 'uStarBrightness', 'uQuality',
            ]),
            bright:    this._cacheUniforms(this.programs.bright, ['uSceneTex', 'uThreshold']),
            blur:      this._cacheUniforms(this.programs.blur, ['uTex', 'uTexelOffset']),
            composite: this._cacheUniforms(this.programs.composite, [
                'uSceneTex', 'uBloomTightTex', 'uBloomWideTex',
                'uExposure', 'uBloomStrength', 'uEhtMode',
            ]),
        };

        this.fbos = {};
        this.width = 0;
        this.height = 0;
        this.renderScale = 1.0;

        this.gpuInfo = this._queryGpuInfo();
    }

    _queryGpuInfo() {
        const gl = this.gl;
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        return {
            renderer: renderer || 'WebGL2 GPU',
            hdrFloat: this.hasFloatFbo,
        };
    }

    _compileShader(type, source, label) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const log = gl.getShaderInfoLog(shader);
            gl.deleteShader(shader);
            throw new Error(`Shader compile error [${label}]: ${log}`);
        }
        return shader;
    }

    _buildProgram(vertSrc, fragSrc, label) {
        const gl = this.gl;
        const vs = this._compileShader(gl.VERTEX_SHADER, vertSrc, `${label}.vert`);
        const fs = this._compileShader(gl.FRAGMENT_SHADER, fragSrc, `${label}.frag`);
        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            const log = gl.getProgramInfoLog(prog);
            gl.deleteProgram(prog);
            throw new Error(`Program link error [${label}]: ${log}`);
        }
        return prog;
    }

    _cacheUniforms(program, names) {
        const gl = this.gl;
        const map = {};
        for (const name of names) {
            map[name] = gl.getUniformLocation(program, name);
        }
        return map;
    }

    _createFbo(width, height) {
        const gl = this.gl;
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        const internalFormat = this.hasFloatFbo ? gl.RGBA16F : gl.RGBA8;
        const type = this.hasFloatFbo ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
        const filter = (!this.hasFloatFbo || this.hasFloatLinear) ? gl.LINEAR : gl.LINEAR;
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

        const fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (status !== gl.FRAMEBUFFER_COMPLETE && this.hasFloatFbo) {
            // Automatic fallback to RGBA8 if driver rejects RGBA16F FBO
            this.hasFloatFbo = false;
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return { fbo, tex, width, height };
    }

    _destroyFbos() {
        const gl = this.gl;
        for (const key of Object.keys(this.fbos)) {
            const target = this.fbos[key];
            if (target) {
                gl.deleteFramebuffer(target.fbo);
                gl.deleteTexture(target.tex);
            }
        }
        this.fbos = {};
    }

    resize(cssWidth, cssHeight, qualityLevel = 1) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2.0);
        const scaleByQuality = qualityLevel === 0 ? 0.65 : (qualityLevel === 1 ? 0.90 : 1.0);
        const targetW = Math.max(64, Math.floor(cssWidth * dpr));
        const targetH = Math.max(64, Math.floor(cssHeight * dpr));

        if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
            this.canvas.width = targetW;
            this.canvas.height = targetH;
        }

        const sceneW = Math.max(64, Math.floor(targetW * scaleByQuality));
        const sceneH = Math.max(64, Math.floor(targetH * scaleByQuality));

        if (this.width === sceneW && this.height === sceneH && this.fbos.scene) {
            return;
        }

        this._destroyFbos();
        this.width = sceneW;
        this.height = sceneH;
        this.renderScale = scaleByQuality;

        const halfW = Math.max(32, Math.floor(sceneW * 0.5));
        const halfH = Math.max(32, Math.floor(sceneH * 0.5));
        const qtrW  = Math.max(16, Math.floor(sceneW * 0.25));
        const qtrH  = Math.max(16, Math.floor(sceneH * 0.25));

        this.fbos.scene       = this._createFbo(sceneW, sceneH);
        this.fbos.bloomTightA = this._createFbo(halfW, halfH);
        this.fbos.bloomTightB = this._createFbo(halfW, halfH);
        this.fbos.bloomWideA  = this._createFbo(qtrW, qtrH);
        this.fbos.bloomWideB  = this._createFbo(qtrW, qtrH);
    }

    _drawTriangle() {
        const gl = this.gl;
        gl.bindVertexArray(this.vao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    render(state, camVecs) {
        const gl = this.gl;
        if (!this.fbos.scene) return;

        // 1. Pass 1 — General Relativistic RK4 Geodesic Ray Trace into HDR FBO
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.scene.fbo);
        gl.viewport(0, 0, this.fbos.scene.width, this.fbos.scene.height);
        gl.useProgram(this.programs.raytrace);
        const uR = this.uniforms.raytrace;
        gl.uniform2f(uR.uResolution, this.fbos.scene.width, this.fbos.scene.height);
        gl.uniform1f(uR.uTime, state.simTime);
        gl.uniform3f(uR.uCamPos, camVecs.pos[0], camVecs.pos[1], camVecs.pos[2]);
        gl.uniformMatrix3fv(uR.uCamBasis, false, camVecs.basis);
        gl.uniform1f(uR.uFovTan, camVecs.fovTan);
        gl.uniform1i(uR.uMode, state.mode);
        gl.uniform1f(uR.uSpin, state.spin);
        gl.uniform1f(uR.uDiskInner, state.diskInner);
        gl.uniform1f(uR.uDiskOuter, state.diskOuter);
        gl.uniform1f(uR.uDiskTempK, state.diskTempK);
        gl.uniform1f(uR.uDiskDensity, state.diskDensity);
        gl.uniform1f(uR.uDoppler, state.doppler);
        gl.uniform1f(uR.uJetPower, state.jetPower);
        gl.uniform1f(uR.uStarBrightness, state.starBrightness);
        gl.uniform1i(uR.uQuality, state.quality);
        this._drawTriangle();

        // 2. Pass 2 — HDR Bright-Pass Extraction (half-res)
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.bloomTightA.fbo);
        gl.viewport(0, 0, this.fbos.bloomTightA.width, this.fbos.bloomTightA.height);
        gl.useProgram(this.programs.bright);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.fbos.scene.tex);
        gl.uniform1i(this.uniforms.bright.uSceneTex, 0);
        gl.uniform1f(this.uniforms.bright.uThreshold, state.ehtModeBlend > 0.5 ? 0.15 : 0.72);
        this._drawTriangle();

        // 3. Passes 3-4 — Tight Separable Gaussian Bloom (half-res)
        gl.useProgram(this.programs.blur);
        const uB = this.uniforms.blur;
        gl.uniform1i(uB.uTex, 0);

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.bloomTightB.fbo);
        gl.viewport(0, 0, this.fbos.bloomTightB.width, this.fbos.bloomTightB.height);
        gl.bindTexture(gl.TEXTURE_2D, this.fbos.bloomTightA.tex);
        gl.uniform2f(uB.uTexelOffset, 1.35 / this.fbos.bloomTightA.width, 0.0);
        this._drawTriangle();

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.bloomTightA.fbo);
        gl.bindTexture(gl.TEXTURE_2D, this.fbos.bloomTightB.tex);
        gl.uniform2f(uB.uTexelOffset, 0.0, 1.35 / this.fbos.bloomTightA.height);
        this._drawTriangle();

        // 4. Passes 5-6 — Wide Separable Gaussian Bloom Pyramid (quarter-res, 2 passes)
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.bloomWideB.fbo);
        gl.viewport(0, 0, this.fbos.bloomWideB.width, this.fbos.bloomWideB.height);
        gl.bindTexture(gl.TEXTURE_2D, this.fbos.bloomTightA.tex);
        gl.uniform2f(uB.uTexelOffset, 2.2 / this.fbos.bloomWideA.width, 0.0);
        this._drawTriangle();

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.bloomWideA.fbo);
        gl.bindTexture(gl.TEXTURE_2D, this.fbos.bloomWideB.tex);
        gl.uniform2f(uB.uTexelOffset, 0.0, 2.2 / this.fbos.bloomWideA.height);
        this._drawTriangle();

        // Extra wide halo pass for cinema glow / EHT beam spread
        const wideSpread = state.ehtModeBlend > 0.2 ? 3.8 : 2.6;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.bloomWideB.fbo);
        gl.bindTexture(gl.TEXTURE_2D, this.fbos.bloomWideA.tex);
        gl.uniform2f(uB.uTexelOffset, wideSpread / this.fbos.bloomWideA.width, 0.0);
        this._drawTriangle();

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.bloomWideA.fbo);
        gl.bindTexture(gl.TEXTURE_2D, this.fbos.bloomWideB.tex);
        gl.uniform2f(uB.uTexelOffset, 0.0, wideSpread / this.fbos.bloomWideA.height);
        this._drawTriangle();

        // 5. Pass 7 — ACES Filmic Composite + Optional EHT 1.3mm Radio Mode -> Screen
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.useProgram(this.programs.composite);
        const uC = this.uniforms.composite;

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.fbos.scene.tex);
        gl.uniform1i(uC.uSceneTex, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.fbos.bloomTightA.tex);
        gl.uniform1i(uC.uBloomTightTex, 1);

        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this.fbos.bloomWideA.tex);
        gl.uniform1i(uC.uBloomWideTex, 2);

        gl.uniform1f(uC.uExposure, state.exposure);
        gl.uniform1f(uC.uBloomStrength, state.bloomStrength);
        gl.uniform1f(uC.uEhtMode, state.ehtModeBlend);
        this._drawTriangle();
    }
}
