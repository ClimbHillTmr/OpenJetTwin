export {
  computeSphericalCapFootprintUm,
  integrateDropletBallistics,
  solveBallisticsWithDomains,
} from './aeroSpreadSolver.ts';
export {
  sampleDropletFlightTrajectory,
  type DropletBallisticsSample,
  type DropletFlightResult,
  type FlightTrajectoryPoint,
  type FlightTrajectoryProfile,
} from './dropletFlightPhysics.ts';
export { mergeOverdriveSplashClusters } from './splashClusterMerger.ts';
