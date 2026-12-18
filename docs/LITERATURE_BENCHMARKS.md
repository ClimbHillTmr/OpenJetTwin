# OpenJetTwin Literature Benchmarks

OpenJetTwin's reduced-order physics engine (`src/core/index.ts`) is verified against three foundational analytical laws in piezoelectric inkjet printing and thin-film leveling.

## Reproducing Locally

```bash
npm run bench:literature
```

(Equivalent to `node --experimental-strip-types scripts/verify_literature_benchmarks.mjs`.)

## 1. Derby (2010) Printability Number $Z = 1 / \mathrm{Oh}$

Governing definition evaluated on nozzle orifice diameter $D = 2 R_{\text{noz}}$:

$$Z = \frac{1}{\mathrm{Oh}} = \frac{\sqrt{\rho \gamma D}}{\mu}$$

Verified against `solveScale1Acoustics` (`generic_400npi_sharedwall_2pl.json`):

| Regime Case | $\mu$ (mPa·s) | $\gamma$ (mN/m) | $Z_{\text{exact}}$ | $Z_{\text{sim}}$ | Relative Error | Engine Classification |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| High-viscosity ($Z < 1$) | 32.0 | 28.0 | 0.735 | 0.735 | 0.0000% | `too_viscous` |
| Lower-window ($Z \approx 2.5$) | 10.5 | 30.0 | 2.319 | 2.319 | 0.0000% | `ideal_jetting` |
| Sweet-spot ($Z \approx 5.5$) | 5.0 | 32.0 | 5.029 | 5.029 | 0.0000% | `ideal_jetting` |
| Upper-window ($Z \approx 10$) | 2.8 | 34.0 | 9.257 | 9.257 | 0.0000% | `ideal_jetting` |
| Low-viscosity ($Z > 15$) | 1.6 | 36.0 | 16.670 | 16.670 | 0.0000% | `ideal_jetting` |

**Result**: PASS — maximum relative error **0.00000%**.

## 2. Orchard (1962) Analytical Capillary Leveling Decay

For a small-amplitude sinusoidal film perturbation $h(x,0) = h_0 + A_0 \cos(k_x x)$ on a reflective Neumann patch $[0, L]^2$ ($L = 0.8\text{ mm}$, $N = 128$, $h_0 = 600\text{ nm}$, $A_0 = 40\text{ nm}$, mode $m = 4$, $\gamma = 30\text{ mN/m}$, $\mu = 8\text{ mPa·s}$), the analytical capillary decay law is:

$$A(t) = A_0 \exp\!\left(-\frac{t}{\tau_{\text{Orchard}}}\right), \qquad \tau_{\text{Orchard}} = \frac{3\mu}{\gamma h_0^3 k_x^4} = 60{,}835.5\text{ ms}$$

Verified against `buildLevelingSpectralFieldFromHeightMap` + `evaluateLevelingAtTime`:

| Elapsed Time | $A_{\text{exact}}$ (nm) | $A_{\text{sim}}$ (nm) | Relative Error |
| :--- | :---: | :---: | :---: |
| $0.25\,\tau$ (15,208.9 ms) | 31.152 | 31.115 | 0.1205% |
| $0.50\,\tau$ (30,417.7 ms) | 24.261 | 24.232 | 0.1205% |
| $1.00\,\tau$ (60,835.5 ms) | 14.715 | 14.697 | 0.1205% |
| $2.00\,\tau$ (121,670.9 ms) | 5.413 | 5.407 | 0.1210% |

**Result**: PASS — maximum relative error **0.1210%**.

## 3. Bogy & Talke (1984) 1D Acoustic Cavity Half-Wave Resonance

For an open-closed piezoelectric ink channel of length $L$ and effective sound speed $c_{\text{eff}}$, optimal pull-push acoustic coupling peaks at the acoustic transit time $t_{\text{ac}} = L / c_{\text{eff}}$ ($f_0 = c_{\text{eff}} / (2L)$). Verified against `computeAcousticCoupling`:

| Cavity Length $L$ (mm) | Analytical $t_{\text{ac}}$ (ns) | $f_0$ (kHz) | Simulated Peak $t_p$ (ns) | $\eta_{\max}$ | Tracking Error |
| :---: | :---: | :---: | :---: | :---: | :---: |
| 1.5 | 1250.0 | 400.0 | 1250.0 | 1.0000 | 0.000% |
| 2.2 | 1833.3 | 272.7 | 1831.7 | 0.9998 | 0.091% |
| 3.0 | 2500.0 | 200.0 | 2500.0 | 1.0000 | 0.000% |
| 4.0 | 3333.3 | 150.0 | 3331.7 | 0.9999 | 0.050% |

**Result**: PASS — maximum peak-tracking error **0.091%**.
