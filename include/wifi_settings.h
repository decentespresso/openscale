#ifndef WIFI_SETTINGS_H
#define WIFI_SETTINGS_H

#include "mdns_name.h"
#include "wifi_credentials.h"

class WiFiParams {
private:
  WifiCredentials credentials;
  char mdnsName[MDNS_NAME_BUFFER_BYTES] = {};
  bool initialized = false;
  bool credentialsReady = false;

public:
  WifiCredentials readCredentials() const;
  const char *getMdnsName() const {
    return mdnsName[0] != 0 ? mdnsName : mdnsNameDefault();
  }
  bool hasCredentials() const;
  bool saveCredentials(const WifiCredentials &record);
  bool prepareLegacyDowngrade();
  bool saveMdnsNameForRestart(const char *name, char *stored, size_t storedSize);
  void init();
};

extern WiFiParams params;

#endif
