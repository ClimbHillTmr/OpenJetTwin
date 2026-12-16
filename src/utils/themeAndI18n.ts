export type Language = 'zh' | 'en';
export type ThemeMode = 'auto' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const TZ_COORDS: Record<string, [number, number]> = {
  'Asia/Shanghai': [22.54, 114.06],
  'Asia/Chongqing': [29.56, 106.55],
  'Asia/Hong_Kong': [22.32, 114.17],
  'Asia/Tokyo': [35.68, 139.77],
  'Asia/Singapore': [1.35, 103.82],
  'Europe/London': [53.96, -1.08],
  'Europe/Berlin': [52.52, 13.4],
  'Europe/Zurich': [47.37, 8.54],
  'America/New_York': [40.71, -74.01],
  'America/Chicago': [41.88, -87.63],
  'America/Los_Angeles': [34.05, -118.24],
};

function fmtMin(m: number): string {
  const clamped = ((Math.round(m) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Astronomical solar sunrise/sunset calculator for automatic day/night theme selection.
 */
export function computeSolarState(now = new Date()): {
  sunriseStr: string;
  sunsetStr: string;
  isDaytime: boolean;
} {
  const tz = Intl.DateTimeFormat?.().resolvedOptions().timeZone ?? '';
  const offsetHours = -now.getTimezoneOffset() / 60;
  const stdMeridian = offsetHours * 15;
  let lat = 22.54;
  let lon = stdMeridian;
  if (TZ_COORDS[tz]) {
    [lat, lon] = TZ_COORDS[tz];
  }
  const start = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((now.getTime() - start.getTime()) / 86400000);
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma);
  const latRad = (lat * Math.PI) / 180;
  const zenithRad = (90.833 * Math.PI) / 180;
  const cosH =
    Math.cos(zenithRad) / (Math.cos(latRad) * Math.cos(decl)) -
    Math.tan(latRad) * Math.tan(decl);
  const hourAngleDeg = (Math.acos(Math.max(-1, Math.min(1, cosH))) * 180) / Math.PI;
  const solarNoonMin = 720 - 4 * (lon - stdMeridian) - eqTime;
  const sunriseMin = Math.round(solarNoonMin - 4 * hourAngleDeg);
  const sunsetMin = Math.round(solarNoonMin + 4 * hourAngleDeg);
  const nowMin = now.getHours() * 60 + now.getMinutes();

  return {
    sunriseStr: fmtMin(sunriseMin),
    sunsetStr: fmtMin(sunsetMin),
    isDaytime: nowMin >= sunriseMin && nowMin < sunsetMin,
  };
}

export function resolveThemeMode(mode: ThemeMode): ResolvedTheme {
  if (mode === 'light' || mode === 'dark') return mode;
  return computeSolarState().isDaytime ? 'light' : 'dark';
}

export interface ScientificCanvasPalette {
  bg: string;
  bgBottom: string;
  grid: string;
  axis: string;
  ink: string;
  muted: string;
  driveStroke: string;
  acousticStroke: string;
  sageStroke: string;
  sageFill: string;
  sandStroke: string;
  alertStroke: string;
  alertFill: string;
  nozzleWall: string;
  nozzleStroke: string;
  mesaBg: string;
  trenchFill: string;
  keepoutFill: string;
  keepoutHatch: string;
  web3dBg: string;
  web3dGridMajor: string;
  web3dGridMinor: string;
  web3dWaferMesa: string;
  web3dWaferTrench: string;
  web3dWaferKeepout: string;
  web3dHeadBody: string;
  web3dHeadEdge: string;
}

/**
 * Provides Shoreline Daylight and Deep-Water Night palettes for Canvas & Three.js renderers.
 */
export function getCanvasPalette(theme: ResolvedTheme): ScientificCanvasPalette {
  if (theme === 'light') {
    return {
      bg: '#f2f7f8',
      bgBottom: '#e3eef0',
      grid: 'rgba(32, 91, 109, 0.12)',
      axis: 'rgba(25, 52, 62, 0.28)',
      ink: '#19343e',
      muted: '#506872',
      driveStroke: '#205b6d',
      acousticStroke: '#9c7858',
      sageStroke: '#3e6965',
      sageFill: 'rgba(62, 105, 101, 0.16)',
      sandStroke: '#8c6d52',
      alertStroke: '#9e3f44',
      alertFill: 'rgba(158, 63, 68, 0.22)',
      nozzleWall: '#cad9dd',
      nozzleStroke: '#7a99a1',
      mesaBg: '#e7f0f1',
      trenchFill: 'rgba(32, 91, 109, 0.16)',
      keepoutFill: 'rgba(158, 63, 68, 0.11)',
      keepoutHatch: 'rgba(158, 63, 68, 0.22)',
      web3dBg: '#e4eff1',
      web3dGridMajor: '#b5cacf',
      web3dGridMinor: '#d0e0e3',
      web3dWaferMesa: '#cad9dd',
      web3dWaferTrench: '#9ec0c8',
      web3dWaferKeepout: '#e3cbcd',
      web3dHeadBody: '#2b4f5c',
      web3dHeadEdge: '#205b6d',
    };
  }

  return {
    bg: '#10242c',
    bgBottom: '#0c1b22',
    grid: 'rgba(139, 202, 200, 0.13)',
    axis: 'rgba(192, 213, 217, 0.28)',
    ink: '#ecf5f4',
    muted: '#9cbbc2',
    driveStroke: '#8bcac8',
    acousticStroke: '#d6b59a',
    sageStroke: '#a8cfc1',
    sageFill: 'rgba(168, 207, 193, 0.16)',
    sandStroke: '#d6b59a',
    alertStroke: '#e58d86',
    alertFill: 'rgba(229, 141, 134, 0.24)',
    nozzleWall: '#25424d',
    nozzleStroke: '#597f8b',
    mesaBg: '#132a33',
    trenchFill: 'rgba(139, 202, 200, 0.16)',
    keepoutFill: 'rgba(229, 141, 134, 0.15)',
    keepoutHatch: 'rgba(229, 141, 134, 0.24)',
    web3dBg: '#0e2027',
    web3dGridMajor: '#24434f',
    web3dGridMinor: '#17313b',
    web3dWaferMesa: '#1f3b46',
    web3dWaferTrench: '#16424f',
    web3dWaferKeepout: '#3a262d',
    web3dHeadBody: '#213f4b',
    web3dHeadEdge: '#8bcac8',
  };
}
