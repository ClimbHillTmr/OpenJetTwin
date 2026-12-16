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

const DPD_LADDER_LEVELS: readonly DpdLevel[] = [1, 2, 3, 4, 5, 6];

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
  controls: CavityAcousticsControlInput
): Scale1AcousticsResult {
  const cEff = preset.acoustics.effective_sound_speed_m_s;
  const lCavMm = preset.acoustics.cavity_length_mm;
  const tAcNs = (lCavMm * 1e6) / Math.max(100, cEff);

  const rho = preset.fluid.density_kg_m3;
  const rNozM = preset.geometry.nozzle_radius_um * 1e-6;
  const dNozM = 2 * rNozM;
  const lNozM =
    (preset.geometry.nozzle_length_um ?? preset.geometry.nozzle_radius_um * 4.5) * 1e-6;

  const muPaS = controls.viscosityMpaS * 1e-3;
  const muNomPaS = preset.fluid.viscosity_mpa_s * 1e-3;
  const gammaNM = controls.surfaceTensionMnM * 1e-3;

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
  const viscAtten = Math.exp(
    -0.038 * (controls.viscosityMpaS - preset.fluid.viscosity_mpa_s)
  );
  const meniscusDelta =
    controls.meniscusPressureMbar - preset.fluid.meniscus_pressure_mbar;
  const meniscusBiasPl = 0.022 * nomV1 * meniscusDelta;

  const v1Pl =
    overdrive > 0
      ? Math.max(0, kVol * overdrive * effectiveCoupling * viscAtten + meniscusBiasPl)
      : 0;

  const ohnesorge = muPaS / Math.sqrt(Math.max(1e-18, rho * gammaNM * dNozM));
  const zNumber = 1 / Math.max(1e-6, ohnesorge);

  const tauNs = preset.acoustics.damping_tau_us * 1e3;
  const beta = preset.acoustics.residual_wave_beta ?? 0.14;
  const decayStep = Math.exp(-controls.subpulsePeriodNs / Math.max(50, tauNs));
  const phaseStep = (Math.PI * controls.subpulsePeriodNs) / Math.max(10, tAcNs);

  const tCapUs = Math.sqrt((rho * rNozM * rNozM * rNozM) / Math.max(1e-9, gammaNM)) * 1e6;
  const criticalLigamentRatio =
    3.2 * (1 + 1.8 * ohnesorge) * (1 + 0.38 * tailBrakingFactor);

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
      overdrive > 0
        ? Math.max(
            0,
            kVel *
              overdrive *
              velocityCoupling *
              Math.exp(
                -0.045 * (controls.viscosityMpaS - preset.fluid.viscosity_mpa_s)
              ) *
              (1 + 0.12 * Math.log(dpdLevel))
          )
        : 0;

    const weber = (rho * vel0 * vel0 * dNozM) / Math.max(1e-9, gammaNM);
    const reynolds = (rho * vel0 * dNozM) / Math.max(1e-9, muPaS);
    const canEject = overdrive > 0.25 && weber >= 6.8 && ohnesorge <= 1.12;

    const tBreakUs =
      1.52 * tCapUs * Math.pow(controls.pulseWidthNs / Math.max(50, tAcNs), 0.35) +
      4.35 * (dpdLevel - 1) * (controls.subpulsePeriodNs * 1e-3);
    const ligamentAspect = canEject
      ? (vel0 * tBreakUs) / Math.max(1, 2 * preset.geometry.nozzle_radius_um)
      : 0;
    const derbyMaxWeber =
      Math.pow(Math.max(4.5, 22 / Math.pow(Math.max(0.5, zNumber), 0.32)), 2) * 0.52;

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
      weber: res.weber,
      reynolds: res.reynolds,
    };
  });

  const activeDpd = clamp(Math.round(controls.dpd), 1, 6);
  const active = evaluateDpd(activeDpd);

  const floorMarginV = Math.max(0, effectiveDriveVoltageV - vMin);
  const subOverdrivePenalty = overdrive < 1.0 ? 8.0 * (1.0 - overdrive) : 0;
  const thresholdJitterCvPct = !active.canEject
    ? 100
    : Number(
        clamp(
          1.5 + 8.0 * Math.exp(-floorMarginV / 0.5) + subOverdrivePenalty,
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

  const waveformTrace: { tUs: number; voltageV: number; cavityPressureKpa: number }[] = [];
  const pwUs = controls.pulseWidthNs * 1e-3;
  const periodUs = controls.subpulsePeriodNs * 1e-3;
  const tAcUs = tAcNs * 1e-3;
  const tauUs = preset.acoustics.damping_tau_us;
  const rampUs = Math.min(0.045, pwUs * 0.22);
  const pulseEndUs = pwUs + 2 * rampUs;
  const brakeUs =
    tailBrakingFactor > 0 ? Math.min(0.09, Math.max(0.035, pwUs * 0.34)) : 0;
  const brakePeakV = -0.35 * tailBrakingFactor * effectiveDriveVoltageV;
  const totalWindowUs = Math.max(3.6, activeDpd * periodUs + 1.8);
  const samples = 160;

  for (let i = 0; i <= samples; i += 1) {
    const tUs = (i / samples) * totalWindowUs;
    let voltageV = 0;
    let cavityPressureKpa = controls.meniscusPressureMbar * 0.1;

    for (let k = 0; k < activeDpd; k += 1) {
      const tStart = 0.25 + k * periodUs;
      const dt = tUs - tStart;

      if (dt >= 0 && dt <= pulseEndUs) {
        if (dt < rampUs) {
          voltageV += effectiveDriveVoltageV * (dt / Math.max(1e-6, rampUs));
        } else if (dt <= rampUs + pwUs) {
          voltageV += effectiveDriveVoltageV;
        } else {
          voltageV +=
            effectiveDriveVoltageV *
            (1 - (dt - rampUs - pwUs) / Math.max(1e-6, rampUs));
        }
      } else if (brakeUs > 0 && dt > pulseEndUs && dt <= pulseEndUs + brakeUs) {
        const brakePhase = (dt - pulseEndUs) / brakeUs;
        voltageV += brakePeakV * Math.sin(Math.PI * brakePhase);
      }

      if (dt > 0) {
        const omega = Math.PI / Math.max(0.05, tAcUs);
        const pAmp = 14.5 * Math.max(0, effectiveDriveVoltageV - vTh * 0.45) * etaAc;
        const postPulseDt = Math.max(0, dt - pulseEndUs);
        const baseTau = Math.max(0.25, tauUs);
        const ringdownTau =
          tailBrakingFactor > 0
            ? Math.max(0.14, baseTau * (1 - 0.58 * tailBrakingFactor))
            : baseTau;
        const decayEnvelope =
          postPulseDt > 0
            ? Math.exp(-pulseEndUs / baseTau) * Math.exp(-postPulseDt / ringdownTau)
            : Math.exp(-dt / baseTau);
        cavityPressureKpa +=
          -pAmp * decayEnvelope * Math.sin(omega * dt - 0.35 * Math.PI);
      }
    }

    waveformTrace.push({
      tUs: Number(tUs.toFixed(3)),
      voltageV: Number(voltageV.toFixed(2)),
      cavityPressureKpa: Number(cavityPressureKpa.toFixed(1)),
    });
  }

  return {
    acousticTransitNs: tAcNs,
    viscousDampingZeta: zeta,
    resonanceEfficiency: etaAc,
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
    dpdLadder,
    waveformTrace,
  };
}
