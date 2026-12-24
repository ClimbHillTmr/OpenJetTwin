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
 * Provides DemoLab Subtractive Gallery Light (#FFFFFF) and Matte Instrument Dark (#0B0D11)
 * palettes for Canvas & Three.js renderers.
 */
export function getCanvasPalette(theme: ResolvedTheme): ScientificCanvasPalette {
  if (theme === 'light') {
    return {
      bg: '#ffffff',
      bgBottom: '#ffffff',
      grid: 'rgba(17, 17, 17, 0.08)',
      axis: 'rgba(17, 17, 17, 0.26)',
      ink: '#111111',
      muted: '#575b5f',
      driveStroke: '#0f5e7a',
      acousticStroke: '#9a6324',
      sageStroke: '#1f6f54',
      sageFill: 'rgba(31, 111, 84, 0.14)',
      sandStroke: '#9a6324',
      alertStroke: '#b4343b',
      alertFill: 'rgba(180, 52, 59, 0.18)',
      nozzleWall: '#d8dce0',
      nozzleStroke: '#6b727a',
      mesaBg: '#f5f5f7',
      trenchFill: 'rgba(15, 94, 122, 0.14)',
      keepoutFill: 'rgba(180, 52, 59, 0.08)',
      keepoutHatch: 'rgba(180, 52, 59, 0.20)',
      web3dBg: '#f5f5f7',
      web3dGridMajor: '#c8ced4',
      web3dGridMinor: '#e4e7eb',
      web3dWaferMesa: '#d8dce0',
      web3dWaferTrench: '#a4c7d4',
      web3dWaferKeepout: '#edd4d6',
      web3dHeadBody: '#2b333d',
      web3dHeadEdge: '#0f5e7a',
    };
  }

  return {
    bg: '#0b0d11',
    bgBottom: '#0b0d11',
    grid: 'rgba(242, 244, 247, 0.08)',
    axis: 'rgba(242, 244, 247, 0.26)',
    ink: '#f2f4f7',
    muted: '#8b95a3',
    driveStroke: '#4cc3d9',
    acousticStroke: '#e0a65c',
    sageStroke: '#58c096',
    sageFill: 'rgba(88, 192, 150, 0.16)',
    sandStroke: '#e0a65c',
    alertStroke: '#eb7277',
    alertFill: 'rgba(235, 114, 119, 0.22)',
    nozzleWall: '#232933',
    nozzleStroke: '#636f80',
    mesaBg: '#12161d',
    trenchFill: 'rgba(76, 195, 217, 0.15)',
    keepoutFill: 'rgba(235, 114, 119, 0.12)',
    keepoutHatch: 'rgba(235, 114, 119, 0.22)',
    web3dBg: '#0b0d11',
    web3dGridMajor: '#262d38',
    web3dGridMinor: '#171c25',
    web3dWaferMesa: '#1e242e',
    web3dWaferTrench: '#173847',
    web3dWaferKeepout: '#382024',
    web3dHeadBody: '#1e2631',
    web3dHeadEdge: '#4cc3d9',
  };
}
