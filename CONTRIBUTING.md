# Contributing to OpenJetTwin

Thank you for your interest in contributing to **OpenJetTwin**, an open-source, clean-room physics digital twin for industrial piezoelectric inkjet printing.

## 1. Clean-Room & Compliance Policy (Mandatory)

OpenJetTwin is strictly a **generic textbook-physics** simulator. Every pull request MUST satisfy:
- **Zero proprietary vendor assets**: Do not commit proprietary waveforms, vendor-specific DAC tables, serial numbers, lab calibration logs, or confidential customer patterns.
- **Schema compliance**: All presets under `presets/` must validate strictly against `schemas/printhead_preset.schema.json`, and example jobs under `examples/` must validate against `schemas/jetting_job.schema.json`.
- **Automated firewall**: Run the compliance audit locally before opening a PR:
  ```bash
  npm run build
  node scripts/audit_compliance.mjs --include-dist --check-git
  ```

## 2. Local Development Setup

Requirements: **Node.js >= 22.6** (native `--experimental-strip-types` test runner) and **npm**.

```bash
npm install
npm run dev                 # Interactive Three-Pillar Studio (Vite)
npm test                    # Full Node native unit & physics regression suite
npm run build               # Production Vite bundle
npm run bench:literature    # Reproducible Derby / Orchard / Bogy-Talke benchmarks
```

## 3. Headless SDK & CLI Usage

The 7-domain physics engine is exported with zero React/DOM/WebGL dependencies via `src/core/index.ts` (`package.json` `exports["./core"]`), and can be driven from the command line:

```bash
npm run cli -- run --preset presets/generic_400npi_sharedwall_2pl.json --time-ms 1000
npm run cli -- sweep --preset presets/generic_400npi_sharedwall_2pl.json --param contactAngleDeg --values 1,4,12 --format csv
```

## 4. Contributing a Generic Printhead Preset

1. Copy an existing textbook preset in `presets/` (e.g., `generic_400npi_sharedwall_2pl.json`).
2. Use a neutral, descriptive `preset_id` (e.g., `generic_360npi_shear_6pl`).
3. Populate acoustic, geometric, and fluid parameters from public textbook/literature ranges.
4. Verify with `node scripts/audit_compliance.mjs` and `npm test`.

## 5. Architecture & Code Guidelines

- Keep `src/domains/` and `src/core/` strictly pure TypeScript (no DOM, React, or Three.js imports) and preserve the unidirectional 7-domain DAG.
- Keep UI stages under `src/components/stages/` modular by extracting pure helpers, canvas renderers, and sub-panels into focused companion modules.
- Add unit tests under `tests/` for any new physical model or solver mode, and verify volume conservation (`< 0.5%`) and solve-time budgets.
