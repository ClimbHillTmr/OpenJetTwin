export {
  evaluateCapabilityEnvelope,
  solveInverseMetrologyCalibration,
} from './inverseCalibrator.ts';
export {
  buildClosedLoopLockPatch,
  buildCollinearZeroInput,
  buildConfocalPrescriptionPayload,
  buildReproduceDefectPatch,
  extractConfocalContext,
  solveConfocalInversion,
  TYPICAL_YAW_SPLIT_PRESET,
  type ConfocalInversionContext,
  type ConfocalInversionPrescription,
  type ConfocalMeasurementInput,
  type PostCalibrationGrade,
} from './confocalInversion.ts';
