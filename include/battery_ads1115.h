#ifndef HDS_BATTERY_ADS1115_H
#define HDS_BATTERY_ADS1115_H

inline bool readBatteryRegister(uint8_t reg, uint16_t &result) {
  Wire.beginTransmission(ADS1X15_ADDRESS);
  Wire.write(reg);
  if (Wire.endTransmission() != 0 ||
      Wire.requestFrom((uint8_t)ADS1X15_ADDRESS, (size_t)2) != 2) {
    return false;
  }
  const int high = Wire.read();
  const int low = Wire.read();
  if (high < 0 || low < 0) return false;
  result = (uint16_t)((high << 8) | low);
  return true;
}

inline bool readBatteryVoltage(float &voltage) {
  constexpr uint16_t config = ADS1X15_REG_CONFIG_OS_SINGLE |
                              ADS1X15_REG_CONFIG_MUX_SINGLE_0 | GAIN_ONE |
                              ADS1X15_REG_CONFIG_MODE_SINGLE | RATE_ADS1115_860SPS |
                              ADS1X15_REG_CONFIG_CQUE_NONE;
  Wire.beginTransmission(ADS1X15_ADDRESS);
  Wire.write(ADS1X15_REG_POINTER_CONFIG);
  Wire.write((uint8_t)(config >> 8));
  Wire.write((uint8_t)config);
  if (Wire.endTransmission() != 0) return false;

  const unsigned long startedAt = millis();
  while (millis() - startedAt < 15) {
    delay(1);
    uint16_t status;
    if (!readBatteryRegister(ADS1X15_REG_POINTER_CONFIG, status)) return false;
    if (!(status & ADS1X15_REG_CONFIG_OS_MASK)) continue;
    if (status != config) return false;
    uint16_t raw;
    if (!readBatteryRegister(ADS1X15_REG_POINTER_CONVERT, raw)) return false;
    const float measured = (int16_t)raw * (4.096f / 32768.0f) * 2.0f;
    if (measured <= 0.0f || measured > 4.5f) return false;
    voltage = measured;
    return true;
  }
  return false;
}

#endif
