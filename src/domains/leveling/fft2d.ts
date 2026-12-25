/**
 * Pure-TypeScript Iterative Radix-2 Cooley-Tukey 1D FFT & Makhoul N-Point
 * 1D/2D DCT-II / IDCT-II Solver (`src/domains/leveling/fft2d.ts`).
 *
 * Enforces zero-flux Neumann reflective boundary conditions (k_n = pi * n / L)
 * with pre-allocated N=128 twiddle tables and reusable scratch Float64Arrays
 * for sub-millisecond browser scrubbing.
 */

interface Radix2Workspace {
  n: number;
  bitRev: Uint32Array;
  fftCos: Float64Array;
  fftSin: Float64Array;
  dctCos: Float64Array;
  dctSin: Float64Array;
  re: Float64Array;
  im: Float64Array;
  tmp2d: Float64Array;
}

const WORKSPACE_CACHE = new Map<number, Radix2Workspace>();

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
}

function getWorkspace(n: number): Radix2Workspace {
  const cached = WORKSPACE_CACHE.get(n);
  if (cached) return cached;
  if (!isPowerOfTwo(n)) {
    throw new RangeError(`Radix-2 FFT/DCT requires power-of-two size >= 2, got ${n}`);
  }

  const bitRev = new Uint32Array(n);
  const logN = Math.round(Math.log2(n));
  for (let i = 0; i < n; i += 1) {
    let rev = 0;
    let x = i;
    for (let b = 0; b < logN; b += 1) {
      rev = (rev << 1) | (x & 1);
      x >>= 1;
    }
    bitRev[i] = rev;
  }

  const fftCos = new Float64Array(n);
  const fftSin = new Float64Array(n);
  for (let k = 0; k < n; k += 1) {
    const angle = (2 * Math.PI * k) / n;
    fftCos[k] = Math.cos(angle);
    fftSin[k] = Math.sin(angle);
  }

  const dctCos = new Float64Array(n);
  const dctSin = new Float64Array(n);
  for (let k = 0; k < n; k += 1) {
    const angle = (Math.PI * k) / (2 * n);
    dctCos[k] = Math.cos(angle);
    dctSin[k] = Math.sin(angle);
  }

  const ws: Radix2Workspace = {
    n,
    bitRev,
    fftCos,
    fftSin,
    dctCos,
    dctSin,
    re: new Float64Array(n),
    im: new Float64Array(n),
    tmp2d: new Float64Array(n * n),
  };
  WORKSPACE_CACHE.set(n, ws);
  return ws;
}

// Pre-warm default 128x128 workspace at module load
getWorkspace(128);

function fft1dInPlace(
  re: Float64Array,
  im: Float64Array,
  ws: Radix2Workspace,
  inverse: boolean
): void {
  const { n, bitRev, fftCos, fftSin } = ws;

  for (let i = 0; i < n; i += 1) {
    const j = bitRev[i];
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let start = 0; start < n; start += len) {
      for (let j = 0; j < half; j += 1) {
        const twIdx = j * step;
        const wRe = fftCos[twIdx];
        const wIm = sign * fftSin[twIdx];

        const evenIdx = start + j;
        const oddIdx = evenIdx + half;
        const oRe = re[oddIdx];
        const oIm = im[oddIdx];

        const tRe = wRe * oRe - wIm * oIm;
        const tIm = wRe * oIm + wIm * oRe;

        re[oddIdx] = re[evenIdx] - tRe;
        im[oddIdx] = im[evenIdx] - tIm;
        re[evenIdx] += tRe;
        im[evenIdx] += tIm;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i += 1) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

export function fft1dRadix2(
  re: Float64Array,
  im: Float64Array,
  inverse = false
): void {
  if (re.length !== im.length) {
    throw new RangeError('Real and imaginary FFT buffers must have equal length');
  }
  const ws = getWorkspace(re.length);
  fft1dInPlace(re, im, ws, inverse);
}

function dctPairStrided(
  inA: ArrayLike<number>,
  inAOff: number,
  inAStride: number,
  inB: ArrayLike<number>,
  inBOff: number,
  inBStride: number,
  outA: Float64Array,
  outAOff: number,
  outAStride: number,
  outB: Float64Array,
  outBOff: number,
  outBStride: number,
  ws: Radix2Workspace
): void {
  const { n, re, im, dctCos, dctSin } = ws;
  const halfN = n >> 1;

  for (let i = 0; i < halfN; i += 1) {
    re[i] = inA[inAOff + 2 * i * inAStride];
    re[n - 1 - i] = inA[inAOff + (2 * i + 1) * inAStride];
    im[i] = inB[inBOff + 2 * i * inBStride];
    im[n - 1 - i] = inB[inBOff + (2 * i + 1) * inBStride];
  }

  fft1dInPlace(re, im, ws, false);

  outA[outAOff] = re[0];
  outB[outBOff] = im[0];

  const halfCos = dctCos[halfN];
  outA[outAOff + halfN * outAStride] = re[halfN] * halfCos;
  outB[outBOff + halfN * outBStride] = im[halfN] * halfCos;

  for (let k = 1; k < halfN; k += 1) {
    const nk = n - k;
    const reK = re[k];
    const imK = im[k];
    const reNK = re[nk];
    const imNK = im[nk];

    const vaRe = 0.5 * (reK + reNK);
    const vaIm = 0.5 * (imK - imNK);
    const vbRe = 0.5 * (imK + imNK);
    const vbIm = -0.5 * (reK - reNK);

    const c = dctCos[k];
    const s = dctSin[k];

    outA[outAOff + k * outAStride] = vaRe * c + vaIm * s;
    outA[outAOff + nk * outAStride] = vaRe * s - vaIm * c;
    outB[outBOff + k * outBStride] = vbRe * c + vbIm * s;
    outB[outBOff + nk * outBStride] = vbRe * s - vbIm * c;
  }
}

function idctPairStrided(
  inA: ArrayLike<number>,
  inAOff: number,
  inAStride: number,
  inB: ArrayLike<number>,
  inBOff: number,
  inBStride: number,
  outA: Float64Array | Float32Array,
  outAOff: number,
  outAStride: number,
  outB: Float64Array | Float32Array,
  outBOff: number,
  outBStride: number,
  ws: Radix2Workspace
): void {
  const { n, re, im, dctCos, dctSin } = ws;
  const halfN = n >> 1;

  re[0] = inA[inAOff];
  im[0] = inB[inBOff];

  for (let k = 1; k < n; k += 1) {
    const nk = n - k;
    const waRe = inA[inAOff + k * inAStride];
    const waIm = -inA[inAOff + nk * inAStride];
    const wbRe = inB[inBOff + k * inBStride];
    const wbIm = -inB[inBOff + nk * inBStride];

    const c = dctCos[k];
    const s = dctSin[k];

    const vaRe = waRe * c - waIm * s;
    const vaIm = waRe * s + waIm * c;
    const vbRe = wbRe * c - wbIm * s;
    const vbIm = wbRe * s + wbIm * c;

    re[k] = vaRe - vbIm;
    im[k] = vaIm + vbRe;
  }

  fft1dInPlace(re, im, ws, true);

  for (let i = 0; i < halfN; i += 1) {
    outA[outAOff + 2 * i * outAStride] = re[i];
    outA[outAOff + (2 * i + 1) * outAStride] = re[n - 1 - i];
    outB[outBOff + 2 * i * outBStride] = im[i];
    outB[outBOff + (2 * i + 1) * outBStride] = im[n - 1 - i];
  }
}

export function dct1d(input: ArrayLike<number>, output: Float64Array): void {
  const n = output.length;
  if (input.length < n) {
    throw new RangeError(`dct1d input length (${input.length}) must be >= output length (${n})`);
  }
  const ws = getWorkspace(n);
  const { re, im, dctCos, dctSin } = ws;
  const halfN = n >> 1;

  for (let i = 0; i < halfN; i += 1) {
    re[i] = input[2 * i];
    re[n - 1 - i] = input[2 * i + 1];
    im[i] = 0;
    im[n - 1 - i] = 0;
  }

  fft1dInPlace(re, im, ws, false);

  output[0] = re[0];
  output[halfN] = re[halfN] * dctCos[halfN];
  for (let k = 1; k < halfN; k += 1) {
    const nk = n - k;
    const c = dctCos[k];
    const s = dctSin[k];
    const vRe = re[k];
    const vIm = im[k];
    output[k] = vRe * c + vIm * s;
    output[nk] = vRe * s - vIm * c;
  }
}

export function idct1d(input: ArrayLike<number>, output: Float64Array): void {
  const n = output.length;
  if (input.length < n) {
    throw new RangeError(`idct1d input length (${input.length}) must be >= output length (${n})`);
  }
  const ws = getWorkspace(n);
  const { re, im, dctCos, dctSin } = ws;
  const halfN = n >> 1;

  re[0] = input[0];
  im[0] = 0;
  for (let k = 1; k < n; k += 1) {
    const wRe = input[k];
    const wIm = -input[n - k];
    const c = dctCos[k];
    const s = dctSin[k];
    re[k] = wRe * c - wIm * s;
    im[k] = wRe * s + wIm * c;
  }

  fft1dInPlace(re, im, ws, true);

  for (let i = 0; i < halfN; i += 1) {
    output[2 * i] = re[i];
    output[2 * i + 1] = re[n - 1 - i];
  }
}

/**
 * Separable 2D DCT-II (`n x n`, default `n = 128`) using paired 2-in-1 real-to-complex FFTs.
 */
export function dct2d(
  grid: Float64Array | Float32Array,
  outSpectrum: Float64Array,
  n = 128
): void {
  const ws = getWorkspace(n);
  const required = n * n;
  if (grid.length < required || outSpectrum.length < required) {
    throw new RangeError(
      `dct2d requires buffers of length >= ${required} (grid=${grid.length}, out=${outSpectrum.length})`
    );
  }
  const { tmp2d } = ws;

  for (let r = 0; r < n; r += 2) {
    const rowA = r * n;
    const rowB = (r + 1) * n;
    dctPairStrided(grid, rowA, 1, grid, rowB, 1, tmp2d, rowA, 1, tmp2d, rowB, 1, ws);
  }

  for (let c = 0; c < n; c += 2) {
    dctPairStrided(
      tmp2d,
      c,
      n,
      tmp2d,
      c + 1,
      n,
      outSpectrum,
      c,
      n,
      outSpectrum,
      c + 1,
      n,
      ws
    );
  }
}

/**
 * Separable 2D IDCT-II (`n x n`, default `n = 128`) using paired 2-in-1 conjugate IFFTs.
 */
export function idct2d(
  spectrum: Float64Array,
  outGrid: Float64Array | Float32Array,
  n = 128
): void {
  const ws = getWorkspace(n);
  const required = n * n;
  if (spectrum.length < required || outGrid.length < required) {
    throw new RangeError(
      `idct2d requires buffers of length >= ${required} (spectrum=${spectrum.length}, out=${outGrid.length})`
    );
  }
  const { tmp2d } = ws;

  for (let r = 0; r < n; r += 2) {
    const rowA = r * n;
    const rowB = (r + 1) * n;
    idctPairStrided(
      spectrum,
      rowA,
      1,
      spectrum,
      rowB,
      1,
      tmp2d,
      rowA,
      1,
      tmp2d,
      rowB,
      1,
      ws
    );
  }

  for (let c = 0; c < n; c += 2) {
    idctPairStrided(tmp2d, c, n, tmp2d, c + 1, n, outGrid, c, n, outGrid, c + 1, n, ws);
  }
}
