#ifndef WIFI_SWITCH_H
#define WIFI_SWITCH_H

#include <stdint.h>

constexpr unsigned long WIFI_CONNECT_TIMEOUT_MS = 20000;

enum class WifiStationStart : uint8_t { Connect, KeepSetupAp, Retry };

struct WifiStationRetry {
  enum class Phase : uint8_t { Off, Starting, Online, Retrying };

  Phase phase = Phase::Off;
  unsigned long startedAt = 0;
  unsigned long backoffMs = 5000;

  void start(unsigned long now, WifiStationStart mode = WifiStationStart::Connect) {
    startedAt = now;
    const bool retry = mode == WifiStationStart::Retry;
    phase = retry ? Phase::Retrying : Phase::Starting;
    backoffMs = retry ? backoffMs * 2 : 5000;
    if (backoffMs > 60000) backoffMs = 60000;
  }

  bool due(unsigned long now, bool connected, bool failed, bool ota = false) {
    if (phase == Phase::Off) return false;
    if (connected) {
      phase = Phase::Online;
      backoffMs = 5000;
      return false;
    }
    if (phase == Phase::Online) {
      phase = Phase::Retrying;
      startedAt = now;
    }
    const unsigned long elapsed = now - startedAt;
    const unsigned long waitMs = ota && backoffMs > WIFI_CONNECT_TIMEOUT_MS
                                     ? WIFI_CONNECT_TIMEOUT_MS : backoffMs;
    return elapsed >= waitMs &&
           (elapsed >= WIFI_CONNECT_TIMEOUT_MS || (phase == Phase::Retrying && failed));
  }
};

enum class WifiSwitchPhase : uint8_t {
  Idle, Queued, Connecting, Verifying, Saving, Restoring, Returning, Ready, Succeeded, Failed
};

enum class WifiSetupError : uint8_t {
  None, Authentication, NotFound, Dhcp, Timeout, Storage, Aborted, Scan
};

enum class WifiSwitchAction : uint8_t { None, Connect, Save, Restore, AccessPoint };

struct WifiSwitch {
  WifiSwitchPhase phase = WifiSwitchPhase::Idle;
  WifiSetupError error = WifiSetupError::None;
  unsigned long startedAt = 0;
  uint32_t connectionGeneration = 0;
  bool hasPrevious = false;
  bool testOnly = false;
  bool returnToAp = false;

  bool busy() const {
    return phase == WifiSwitchPhase::Queued || phase == WifiSwitchPhase::Connecting ||
           phase == WifiSwitchPhase::Verifying || phase == WifiSwitchPhase::Saving ||
           phase == WifiSwitchPhase::Restoring || phase == WifiSwitchPhase::Returning;
  }

  WifiSwitchAction restore(unsigned long now, WifiSetupError reason) {
    error = reason;
    startedAt = now;
    const bool restoreStation = hasPrevious && !(testOnly && returnToAp);
    phase = restoreStation ? WifiSwitchPhase::Restoring : WifiSwitchPhase::Failed;
    return restoreStation ? WifiSwitchAction::Restore : WifiSwitchAction::AccessPoint;
  }

  WifiSwitchAction saved(unsigned long now, bool success) {
    if (!success) return restore(now, WifiSetupError::Storage);
    phase = WifiSwitchPhase::Succeeded;
    return WifiSwitchAction::None;
  }

  WifiSwitchAction tick(unsigned long now, bool connected,
                        WifiSetupError failure = WifiSetupError::Timeout,
                        uint32_t generation = 0) {
    switch (phase) {
      case WifiSwitchPhase::Queued:
        if (now - startedAt >= 500) {
          phase = WifiSwitchPhase::Connecting;
          startedAt = now;
          return WifiSwitchAction::Connect;
        }
        break;
      case WifiSwitchPhase::Connecting:
        if (now - startedAt >= WIFI_CONNECT_TIMEOUT_MS) return restore(now, failure);
        if (connected) {
          phase = WifiSwitchPhase::Verifying;
          startedAt = now;
          connectionGeneration = generation;
        }
        break;
      case WifiSwitchPhase::Verifying:
        if (!connected || generation != connectionGeneration) return restore(now, failure);
        if (now - startedAt >= 3000) {
          if (testOnly) {
            phase = WifiSwitchPhase::Returning;
            startedAt = now;
            return hasPrevious && !returnToAp ? WifiSwitchAction::Restore : WifiSwitchAction::AccessPoint;
          }
          phase = WifiSwitchPhase::Saving;
          return WifiSwitchAction::Save;
        }
        break;
      case WifiSwitchPhase::Restoring:
        if (now - startedAt >= WIFI_CONNECT_TIMEOUT_MS) {
          phase = WifiSwitchPhase::Failed;
          return WifiSwitchAction::AccessPoint;
        }
        if (connected) phase = WifiSwitchPhase::Failed;
        break;
      case WifiSwitchPhase::Returning:
        if (now - startedAt >= WIFI_CONNECT_TIMEOUT_MS) {
          error = WifiSetupError::Timeout;
          phase = WifiSwitchPhase::Failed;
          return WifiSwitchAction::AccessPoint;
        }
        if (connected) {
          phase = WifiSwitchPhase::Ready;
          startedAt = now;
        }
        break;
      default:
        break;
    }
    return WifiSwitchAction::None;
  }
};

#endif
