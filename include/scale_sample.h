#ifndef HDS_SCALE_SAMPLE_H
#define HDS_SCALE_SAMPLE_H

static inline bool scaleSampleFresh(const ADS1232DebugInfo &info) {
  return info.validSamples > 0 && info.validSamples <= info.samplesInUse &&
         !info.signalTimeout &&
         millis() - info.lastConversionTimestamp <= DEFAULT_SIGNAL_TIMEOUT_MS;
}

static inline bool scaleConversionInRange(const ADS1232DebugInfo &info) {
  return !info.dataOutOfRange && (info.rawValue != 0 || digitalRead(SCALE_DOUT) != LOW);
}

static inline bool scaleDatasetReady(const ADS1232DebugInfo &info) {
  return scaleSampleFresh(info) && !info.dataOutOfRange && info.validSamples == info.samplesInUse;
}

#endif
