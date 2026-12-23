// RL-07F Unified Detector (Read-only). Never modifies audio.
import {scanMetallicAm, scanMetallicComb} from './metallic.mjs';
import {scanMonoPolyHarmonics} from './polyphonic.mjs';

export function scanRL07F(channels, sr) {
  return [
    ...scanMetallicAm(channels, sr),
    ...scanMetallicComb(channels, sr),
    ...scanMonoPolyHarmonics(channels, sr),
  ];
}
