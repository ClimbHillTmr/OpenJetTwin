export {
  computeSphericalCapFootprintUm,
  integrateDropletBallistics,
  solveBallisticsWithDomains,
} from './aeroSpreadSolver.ts';
export type {
  DropletBallisticsSample,
  DropletFlightResult,
} from './dropletFlightPhysics.ts';
export { mergeOverdriveSplashClusters } from './splashClusterMerger.ts';
