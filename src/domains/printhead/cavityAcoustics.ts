import type {
  DpdLevel,
  JettingRegime,
  PrintheadPreset,
  Scale1AcousticsResult,
  TwinControlState,
} from '../../contracts/index.ts';
import { clamp } from '../sharedPrimitives.ts';

export { clamp };

export type CavityAcousticsControlInput = Pick<
  TwinControlState,
  | 'driveVoltageV'
  | 'pulseWidthNs'
  | 'subpulsePeriodNs'
  | 'dpd'
  | 'viscosityMpaS'
  | 'surfaceTensionMnM'
  | 'meniscusPressureMbar'
>;

export type MeniscusState = Scale1AcousticsResult['meniscusState'];

export interface Scale1AcousticsOptions {
  effectiveViscosityMpaS?: number;
  meniscusState?: MeniscusState;
  capillaryCeilingMbar?: number;
}

const DPD_LADDER_LEVELS: readonly DpdLevel[] = [1, 2, 3, 4, 5, 6];

/**
 * Single Source of Truth (SSOT) for the Derby (Re, We, Z) satellite/splashing boundary
 * evaluated strictly on nozzle orifice diameter D = 2 * R_noz.
 */
export function computeDerbyMaxWeber(zNumber: number): number {
  const safeZ = Math.max(0.5, zNumber);
  return Math.pow(Math.max(4.5, 22 / Math.pow(safeZ, 0.32)), 2) * 0.52;
}

/**
 * Young-Laplace orifice capillary breakthrough ceiling [mbar] and active meniscus state.
 */
export function resolveMeniscusCapillaryGate(
  nozzleRadiusUm: number,
  surfaceTensionMnM: number,
  meniscusPressureMbar: number
): {
  capillaryCeilingMbar: number;
  meniscusState: MeniscusState;
  meniscusSagRatio: number;
} {
  const orificeDiameterM = Math.max(1e-6, 2 * nozzleRadiusUm * 1e-6);
  const gammaNM = Math.max(1e-3, surfaceTensionMnM * 1e-3);
  const capillaryCeilingMbar = ((4 * gammaNM) / orificeDiameterM) * 1e-2;
  const meniscusState: MeniscusState =
    meniscusPressureMbar > 0
      ? 'flooding'
      : Math.abs(meniscusPressureMbar) > capillaryCeilingMbar
        ? 'air_ingestion'
        : 'stable';
  const meniscusSagRatio = clamp(
    meniscusPressureMbar / Math.max(1, capillaryCeilingMbar),
    -1.2,
    1.2
  );
  return { capillaryCeilingMbar, meniscusState, meniscusSagRatio };
}

/**
 * 1D cavity acoustic half-wave resonance coupling factor eta_ac(t_p, t_ac, zeta).
 */
export function computeAcousticCoupling(
  pulseWidthNs: number,
  tAcNs: number,
  zeta: number
): number {
  const ratio = pulseWidthNs / Math.max(1e-3, tAcNs);
  const rawSin = Math.sin((Math.PI * ratio) / 2);
  const rectSin = rawSin >= 0 ? rawSin : 0.22 * Math.abs(rawSin);
  const envelope = Math.exp(-zeta * Math.abs(ratio - 1));
  return clamp(rectSin * envelope, 0.04, 1);
}

/**
 * Scale 1 reduced-order cavity acoustics, multi-segment tail braking, DAC voltage quantization,
 * physical range clamping to [vMin, vMax], and diameter-based (D = 2 * R_noz) dimensionless jetting solver.
 */
export function solveScale1Acoustics(
  preset: PrintheadPreset,
  controls: CavityAcousticsControlInput,
  options?: Scale1AcousticsOptions
): Scale1AcousticsResult {
  const cEff = preset.acoustics.effective_sound_speed_m_s;
  const lCavMm = preset.acoustics.cavity_length_mm;
  const tAcNs = (lCavMm * 1e6) / Math.max(100, cEff);

  const rho = preset.fluid.density_kg_m3;
  const rNozM = preset.geometry.nozzle_radius_um * 1e-6;
  const dNozM = 2 * rNozM;
  const lNozM =
    (preset.geometry.nozzle_length_um ?? preset.geometry.nozzle_radius_um * 4.5) * 1e-6;

  const effectiveViscosityMpaS = Math.max(
    0.1,
    options?.effectiveViscosityMpaS ?? controls.viscosityMpaS
  );
  const muPaS = effectiveViscosityMpaS * 1e-3;
  const muNomPaS = preset.fluid.viscosity_mpa_s * 1e-3;
  const gammaNM = Math.max(1e-3, controls.surfaceTensionMnM * 1e-3);

  const capillaryGate = resolveMeniscusCapillaryGate(
    preset.geometry.nozzle_radius_um,
    controls.surfaceTensionMnM,
    controls.meniscusPressureMbar
  );
  const capillaryCeilingMbar =
    options?.capillaryCeilingMbar ?? capillaryGate.capillaryCeilingMbar;
  const meniscusState: MeniscusState =
    options?.meniscusState ?? capillaryGate.meniscusState;
  const meniscusSagRatio = clamp(
    controls.meniscusPressureMbar / Math.max(1, capillaryCeilingMbar),
    -1.2,
    1.2
  );

  const zetaVisc =
    ((8 * muPaS * lNozM) / Math.max(1e-18, rho * cEff * rNozM * rNozM)) *
    (1 + (lCavMm * 1e-3) / Math.max(1e-6, lNozM));
  const zetaRad = tAcNs / Math.max(100, preset.acoustics.damping_tau_us * 1e3);
  const zeta = clamp(zetaVisc + zetaRad, 0.05, 2.2);

  const zetaViscNom =
    ((8 * muNomPaS * lNozM) / Math.max(1e-18, rho * cEff * rNozM * rNozM)) *
    (1 + (lCavMm * 1e-3) / Math.max(1e-6, lNozM));
  const zetaNom = clamp(zetaViscNom + zetaRad, 0.05, 2.2);

  const etaAc = computeAcousticCoupling(controls.pulseWidthNs, tAcNs, zeta);
  const etaAcNom = computeAcousticCoupling(
    preset.waveform.pulse_width_ns,
    tAcNs,
    zetaNom
  );

  const [vMin, vMax] = preset.limits.voltage_range_v;
  const voltageClamped =
    controls.driveVoltageV < vMin - 1e-6 || controls.driveVoltageV > vMax + 1e-6;
  const rawEffectiveV = clamp(controls.driveVoltageV, vMin, vMax);

  const dacStepMv = preset.waveform.dac_step_mv;
  const dacStepV =
    typeof dacStepMv === 'number' && dacStepMv > 0 ? dacStepMv * 1e-3 : 0;
  const effectiveDriveVoltageV =
    dacStepV > 0
      ? Number((Math.round(rawEffectiveV / dacStepV) * dacStepV).toFixed(6))
      : rawEffectiveV;

  const tailBrakingFactor = clamp(preset.acoustics.tail_braking_factor ?? 0, 0, 1);
  const clockScale = Math.pow(
    clamp(
      controls.pulseWidthNs / Math.max(50, preset.waveform.pulse_width_ns),
      0.45,
      1.65
    ),
    1.05
  );
  const effectiveCoupling =
    (1 - tailBrakingFactor) * etaAc + tailBrakingFactor * (etaAcNom * clockScale);
  const velocityCoupling =
    (1 - 0.45 * tailBrakingFactor) * etaAc +
    0.45 * tailBrakingFactor * (etaAcNom * Math.pow(clockScale, 0.55));

  const vTh = preset.waveform.threshold_voltage_v;
  const nomOverdrive = Math.max(1, preset.waveform.drive_voltage_v - vTh);
  const nomV1 = preset.waveform.nominal_base_drop_pl ?? 2.0;
  const nomVel1 = preset.waveform.nominal_base_velocity_m_s ?? 5.5;
  const kVol = nomV1 / (nomOverdrive * Math.max(0.15, etaAcNom));
  const kVel = nomVel1 / (nomOverdrive * Math.max(0.15, etaAcNom));

  const overdrive = Math.max(0, effectiveDriveVoltageV - vTh);
  const rNomUm = preset.geometry.nozzle_radius_um;
  const rEffectiveUm = preset.geometry.nozzle_radius_um;
  const orificeAreaRatio = Math.pow(rEffectiveUm / Math.max(1, rNomUm), 2);
  const gammaNomMnM = Math.max(1, preset.fluid.surface_tension_mn_m);
  const capillaryEnergyScale = clamp(
    1 - 0.12 * ((controls.surfaceTensionMnM - gammaNomMnM) / gammaNomMnM),
    0.72,
    1.28
  );

  const viscAtten = Math.exp(
    -0.038 * (effectiveViscosityMpaS - preset.fluid.viscosity_mpa_s)
  );
  const meniscusDelta =
    controls.meniscusPressureMbar - preset.fluid.meniscus_pressure_mbar;
  const meniscusBiasPl = 0.022 * nomV1 * meniscusDelta;
  const floodVolumeMultiplier = meniscusState === 'flooding' ? 1.15 : 1.0;

  const v1Pl =
    meniscusState !== 'air_ingestion' && overdrive > 0
      ? Math.max(
          0,
          kVol *
            overdrive *
            effectiveCoupling *
            viscAtten *
            orificeAreaRatio *
            capillaryEnergyScale +
            meniscusBiasPl
        ) * floodVolumeMultiplier
      : 0;

  const ohnesorge = muPaS / Math.sqrt(Math.max(1e-18, rho * gammaNM * dNozM));
  const zNumber = 1 / Math.max(1e-6, ohnesorge);

  const tauNs = preset.acoustics.damping_tau_us * 1e3;
  const beta = preset.acoustics.residual_wave_beta ?? 0.14;
  const decayStep = Math.exp(-controls.subpulsePeriodNs / Math.max(50, tauNs));
  const phaseStep = (Math.PI * controls.subpulsePeriodNs) / Math.max(10, tAcNs);

  const tCapUs = Math.sqrt((rho * rNozM * rNozM * rNozM) / Math.max(1e-9, gammaNM)) * 1e6;
  const criticalLigamentRatio =
    3.2 * (1 + 1.8 * ohnesorge) * (1 + 0.55 * tailBrakingFactor);

  const evaluateDpd = (dpdLevel: number) => {
    let sumGain = 0;
    for (let k = 1; k <= dpdLevel; k += 1) {
      sumGain +=
        k === 1
          ? 1
          : 1 + beta * Math.pow(decayStep, k - 1) * Math.cos((k - 1) * phaseStep);
    }
    const idealVolPl = v1Pl * Math.max(0.2, sumGain);
    const vel0 =
      meniscusState !== 'air_ingestion' && overdrive > 0
        ? Math.max(
            0,
            kVel *
              overdrive *
              velocityCoupling *
              Math.exp(
                -0.045 * (effectiveViscosityMpaS - preset.fluid.viscosity_mpa_s)
              ) *
              orificeAreaRatio *
              capillaryEnergyScale *
              (1 + 0.12 * Math.log(dpdLevel))
          )
        : 0;

    const weber = (rho * vel0 * vel0 * dNozM) / Math.max(1e-9, gammaNM);
    const reynolds = (rho * vel0 * dNozM) / Math.max(1e-9, muPaS);
    const canEject =
      meniscusState !== 'air_ingestion' &&
      overdrive > 0.25 &&
      weber >= 6.8 &&
      ohnesorge <= 1.12;

    const tBreakUs =
      1.52 * tCapUs * Math.pow(controls.pulseWidthNs / Math.max(50, tAcNs), 0.35) +
      4.35 * (dpdLevel - 1) * (controls.subpulsePeriodNs * 1e-3);
    const ligamentAspect = canEject
      ? (vel0 * tBreakUs) / Math.max(1, 2 * preset.geometry.nozzle_radius_um)
      : 0;
    const derbyMaxWeber = computeDerbyMaxWeber(zNumber);

    const hasSat =
      canEject && (ligamentAspect > criticalLigamentRatio || weber > derbyMaxWeber);
    const satShare = hasSat
      ? clamp(
          0.08 +
            0.09 * Math.max(0, ligamentAspect - criticalLigamentRatio) +
            0.002 * Math.max(0, weber - derbyMaxWeber),
          0.08,
          0.26
        )
      : 0;

    return {
      dpd: dpdLevel,
      sumGain,
      idealVolPl: canEject ? idealVolPl : 0,
      mainVolPl: canEject ? idealVolPl * (1 - satShare) : 0,
      satVolPl: canEject ? idealVolPl * satShare : 0,
      vel0: canEject ? vel0 : 0,
      satVel: canEject ? vel0 * 0.55 : 0,
      weber,
      reynolds,
      canEject,
      hasSat,
      satShare,
      tBreakUs,
      ligamentAspect,
      derbyMaxWeber,
    };
  };

  const dpdLadder = DPD_LADDER_LEVELS.map((level) => {
    const res = evaluateDpd(level);
    return {
      dpd: level,
      volumePl: res.idealVolPl,
      velocityMS: res.vel0,
      hasSatellite: res.hasSat,
      satShare: res.satShare,
      weber: res.weber,
      reynolds: res.reynolds,
    };
  });

  const activeDpd = clamp(Math.round(controls.dpd), 1, 6);
  const active = evaluateDpd(activeDpd);

  const floorMarginV = Math.max(0, effectiveDriveVoltageV - vMin);
  const subOverdrivePenalty = overdrive < 1.0 ? 8.0 * (1.0 - overdrive) : 0;
  const floodingJitterBonus = meniscusState === 'flooding' ? 4.5 : 0;
  const thresholdJitterCvPct = !active.canEject
    ? 100
    : Number(
        clamp(
          1.5 +
            8.0 * Math.exp(-floorMarginV / 0.5) +
            subOverdrivePenalty +
            floodingJitterBonus,
          1.0,
          35.0
        ).toFixed(3)
      );

  let regime: JettingRegime = 'ideal_jetting';
  if (ohnesorge > 1) {
    regime = 'too_viscous';
  } else if (!active.canEject || active.weber < 8.0) {
    regime = 'insufficient_energy';
  } else if (active.weber > active.derbyMaxWeber * 1.45) {
    regime = 'splash_atomization';
  } else if (active.hasSat) {
    regime = 'satellite_breakup';
  }

  const pwUs = controls.pulseWidthNs * 1e-3;
  const periodUs = controls.subpulsePeriodNs * 1e-3;
  const tAcUs = tAcNs * 1e-3;

  const meniscusRetractUs = Number(
    (pwUs + 1.5 * tAcUs + 0.35 * tCapUs).toFixed(2)
  );
  const pinchOffUs = Number(
    Math.max(
      meniscusRetractUs + 1.2 * Math.max(tAcUs, 0.5),
      active.tBreakUs + pwUs + 2.0 * tAcUs
    ).toFixed(2)
  );
  const coalesceUs = Number(
    (
      pinchOffUs +
      (activeDpd > 1
        ? Math.max(2.5, (activeDpd - 1) * periodUs * 2.2 + 0.9 * tCapUs)
        : Math.max(1.8, 0.65 * tCapUs))
    ).toFixed(2)
  );
  const satellitePinchUs = Number(
    (
      active.hasSat
        ? pinchOffUs +
          0.45 * tCapUs +
          0.25 * Math.max(0, active.ligamentAspect - criticalLigamentRatio) * tCapUs
        : pinchOffUs
    ).toFixed(2)
  );
  const strobeKinematics = {
    meniscusRetractUs,
    pinchOffUs,
    coalesceUs,
    satellitePinchUs,
  };

  const waveformTrace: { tUs: number; voltageV: number; cavityPressureKpa: number }[] = [];
  const tauUs = Math.max(0.25, preset.acoustics.damping_tau_us);
  const rampUs = clamp(Math.min(tAcUs, pwUs) * 0.18, 0.015, 0.045);

  const prePullStartUs = 0.25;
  const prePullDurUs = Math.max(0.12, tAcUs);
  const prePullEndUs = Number((prePullStartUs + prePullDurUs).toFixed(4));
  const dwellDurUs = clamp(0.45 * tAcUs, 0.09, 0.3);
  const dwellEndUs = Number((prePullEndUs + dwellDurUs).toFixed(4));

  const pushSingleUs = pwUs + 2 * rampUs;
  const effectiveSubPeriodUs = Math.max(periodUs, pushSingleUs + 0.08);
  const pushEndUs = Number(
    (dwellEndUs + (activeDpd - 1) * effectiveSubPeriodUs + pushSingleUs).toFixed(4)
  );
  const brakeDurUs = clamp(Math.max(0.18, pwUs * 0.65), 0.14, 0.42);
  const brakeEndUs = Number((pushEndUs + brakeDurUs).toFixed(4));
  const ringdownSpanUs = clamp(Math.max(12.8, 5.5 * tauUs), 12.8, 17.5);
  const cycleEndUs = Number(clamp(brakeEndUs + ringdownSpanUs, 14.0, 22.0).toFixed(3));

  const waveformPhases = {
    prePullStartUs,
    prePullEndUs,
    dwellEndUs,
    pushEndUs,
    brakeEndUs,
    cycleEndUs,
  };

  const prePullPeakV = -0.45 * effectiveDriveVoltageV;
  const brakePeakV = -effectiveDriveVoltageV * (0.2 + 0.35 * tailBrakingFactor);
  const interPulseDipV = -0.24 * effectiveDriveVoltageV;

  const evalVoltage = (tUs: number): number => {
    if (tUs <= prePullStartUs || tUs >= brakeEndUs) return 0;

    if (tUs < prePullEndUs) {
      const dt = tUs - prePullStartUs;
      if (dt < rampUs) return prePullPeakV * (dt / rampUs);
      if (dt <= prePullDurUs - rampUs) return prePullPeakV;
      return prePullPeakV * clamp((prePullDurUs - dt) / rampUs, 0, 1);
    }

    if (tUs < dwellEndUs) {
      return 0;
    }

    if (tUs <= pushEndUs) {
      for (let k = 0; k < activeDpd; k += 1) {
        const subStart = dwellEndUs + k * effectiveSubPeriodUs;
        const subEnd = subStart + pushSingleUs;
        if (tUs >= subStart && tUs <= subEnd) {
          const dt = tUs - subStart;
          if (dt < rampUs) return effectiveDriveVoltageV * (dt / rampUs);
          if (dt <= rampUs + pwUs) return effectiveDriveVoltageV;
          return effectiveDriveVoltageV * clamp((pushSingleUs - dt) / rampUs, 0, 1);
        }
        if (k < activeDpd - 1) {
          const nextStart = dwellEndUs + (k + 1) * effectiveSubPeriodUs;
          if (tUs > subEnd && tUs < nextStart) {
            const gapPhase = (tUs - subEnd) / Math.max(1e-6, nextStart - subEnd);
            return interPulseDipV * Math.sin(Math.PI * gapPhase);
          }
        }
      }
      return 0;
    }

    // Segment 4: Tail Brake right after final push
    const u = (tUs - pushEndUs) / brakeDurUs;
    if (u < 0.2) return brakePeakV * (u / 0.2);
    if (u <= 0.72) return brakePeakV;
    return brakePeakV * clamp((1 - u) / 0.28, 0, 1);
  };

  const baselinePressureKpa = controls.meniscusPressureMbar * 0.1;
  const pAmp = 14.5 * Math.max(0, effectiveDriveVoltageV - vTh * 0.45) * etaAc;
  const omegaAc = Math.PI / Math.max(0.05, tAcUs);
  const ringdownTau =
    tailBrakingFactor > 0 ? Math.max(0.22, tauUs * (1 - 0.35 * tailBrakingFactor)) : tauUs;

  // Causal damped cavity pressure impulses across pull, dwell reflection, push(es), brake & ringdown
  const pressureEvents: { tEvent: number; ampKpa: number }[] = [
    { tEvent: prePullStartUs, ampKpa: -0.62 * pAmp },
    { tEvent: prePullEndUs, ampKpa: 0.3 * pAmp },
  ];
  for (let k = 0; k < activeDpd; k += 1) {
    const tPushK = dwellEndUs + k * effectiveSubPeriodUs;
    const gainK = Math.pow(decayStep, k);
    pressureEvents.push({ tEvent: tPushK, ampKpa: 0.85 * pAmp * gainK });
    if (k < activeDpd - 1) {
      pressureEvents.push({ tEvent: tPushK + pushSingleUs, ampKpa: -0.35 * pAmp * gainK });
    }
  }
  pressureEvents.push({
    tEvent: pushEndUs,
    ampKpa: -(1.1 + 0.6 * tailBrakingFactor) * pAmp,
  });
  pressureEvents.push({
    tEvent: brakeEndUs,
    ampKpa: 0.3 * (0.2 + 0.35 * tailBrakingFactor) * pAmp,
  });

  const evalPressureKpa = (tUs: number): number => {
    let p = baselinePressureKpa;
    const postBrakeDt = Math.max(0, tUs - brakeEndUs);
    for (let e = 0; e < pressureEvents.length; e += 1) {
      const ev = pressureEvents[e];
      const dt = tUs - ev.tEvent;
      if (dt <= 0) continue;
      const preBrakeSpan = Math.min(dt, Math.max(0, brakeEndUs - ev.tEvent));
      const env =
        Math.exp(-preBrakeSpan / tauUs) *
        (postBrakeDt > 0 ? Math.exp(-postBrakeDt / ringdownTau) : 1);
      p += ev.ampKpa * env * Math.sin(omegaAc * dt);
    }
    return p;
  };

  // Build ~160 adaptive-resolution timestamps hitting every phase boundary & resolving ringdown
  const rawTimes: number[] = [
    0,
    prePullStartUs,
    prePullStartUs + rampUs,
    0.5 * (prePullStartUs + prePullEndUs),
    prePullEndUs - rampUs,
    prePullEndUs,
    0.5 * (prePullEndUs + dwellEndUs),
    dwellEndUs,
    pushEndUs + 0.2 * brakeDurUs,
    pushEndUs + 0.5 * brakeDurUs,
    pushEndUs + 0.72 * brakeDurUs,
    brakeEndUs,
    cycleEndUs,
  ];
  for (let k = 0; k < activeDpd; k += 1) {
    const subStart = dwellEndUs + k * effectiveSubPeriodUs;
    const subEnd = subStart + pushSingleUs;
    rawTimes.push(
      subStart,
      subStart + rampUs,
      subStart + 0.5 * pushSingleUs,
      subEnd - rampUs,
      subEnd
    );
    if (k < activeDpd - 1) {
      const nextStart = dwellEndUs + (k + 1) * effectiveSubPeriodUs;
      rawTimes.push(0.5 * (subEnd + nextStart));
    }
  }

  const activeEnd = Math.min(cycleEndUs, brakeEndUs + 0.5);
  const ringMidEnd = Math.min(cycleEndUs, brakeEndUs + 4.5 * tauUs);
  const nActive = 56;
  const nRingMid = 64;
  const nRingTail = 24;
  for (let i = 1; i < nActive; i += 1) {
    rawTimes.push((i / nActive) * activeEnd);
  }
  for (let i = 1; i <= nRingMid; i += 1) {
    if (ringMidEnd > activeEnd) {
      rawTimes.push(activeEnd + (i / nRingMid) * (ringMidEnd - activeEnd));
    }
  }
  for (let i = 1; i < nRingTail; i += 1) {
    if (cycleEndUs > ringMidEnd) {
      rawTimes.push(ringMidEnd + (i / nRingTail) * (cycleEndUs - ringMidEnd));
    }
  }

  rawTimes.sort((a, b) => a - b);
  const sampleTimes: number[] = [];
  for (let i = 0; i < rawTimes.length; i += 1) {
    const t = clamp(rawTimes[i], 0, cycleEndUs);
    if (sampleTimes.length === 0 || t - sampleTimes[sampleTimes.length - 1] > 0.002) {
      sampleTimes.push(t);
    }
  }
  if (sampleTimes[sampleTimes.length - 1] < cycleEndUs - 1e-4) {
    sampleTimes.push(cycleEndUs);
  } else {
    sampleTimes[sampleTimes.length - 1] = cycleEndUs;
  }

  for (let i = 0; i < sampleTimes.length; i += 1) {
    const tUs = sampleTimes[i];
    waveformTrace.push({
      tUs: Number(tUs.toFixed(4)),
      voltageV: Number(evalVoltage(tUs).toFixed(2)),
      cavityPressureKpa: Number(evalPressureKpa(tUs).toFixed(1)),
    });
  }

  return {
    acousticTransitNs: tAcNs,
    viscousDampingZeta: zeta,
    resonanceEfficiency: etaAc,
    effectiveViscosityMpaS,
    meniscusState,
    meniscusSagRatio,
    baseDropVolumePl: active.canEject ? v1Pl : 0,
    idealCoalescedVolumePl: active.idealVolPl,
    nonlinearGainRatio:
      v1Pl > 1e-6 && activeDpd > 0 ? active.idealVolPl / (activeDpd * v1Pl) : 1,
    initialVelocityMS: active.vel0,
    mainDropVolumePl: active.mainVolPl,
    satelliteVolumePl: active.satVolPl,
    satelliteVelocityMS: active.satVel,
    hasSatellite: active.hasSat,
    isJetting: active.canEject,
    ligamentAspectRatio: active.ligamentAspect,
    criticalLigamentRatio,
    ohnesorge,
    zNumber,
    weber: active.weber,
    reynolds: active.reynolds,
    regime,
    effectiveDriveVoltageV,
    voltageClamped,
    thresholdJitterCvPct,
    tailBrakingFactor,
    strobeKinematics,
    dpdLadder,
    waveformTrace,
    waveformPhases,
  };
}
