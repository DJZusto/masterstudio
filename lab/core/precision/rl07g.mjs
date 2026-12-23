// RL-07G Unified Detector (Read-only). Never modifies audio.
import {scanVocalWarble, scanPitchInstability} from './vocal-pitch.mjs';
import {scanReverbAnomaly} from './reverb.mjs';

export function scanRL07G(channels, sr) {
  return [
    ...scanVocalWarble(channels, sr),
    ...scanPitchInstability(channels, sr),
    ...scanReverbAnomaly(channels, sr),
  ];
}
