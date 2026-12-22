#pragma once

#include <stdint.h>
#include <stdio.h>

#define USB_DET 1
#define BUZZER 1
#define ACC_BMA400 1

using byte = uint8_t;
constexpr byte modelByte = 0x03;
constexpr int LOW = 0, HEX = 16;
constexpr char LINE1[] = "FW: 3.1.13";
float f_batteryVoltage = 4.0f, f_displayedValue = 18.5f;
bool b_requireHeartBeat = true, b_usbweight_enabled = false;
bool b_menu, b_calibration, b_debug, b_about, b_showAbout;
int i_cal_weight, i_button_cal_status, i_calibration;
unsigned long t_heartBeat, weightUsbNotifyInterval;

unsigned long millis() { return 1234; }
int digitalRead(int) { return LOW; }
int batteryPercent() { return 100; }
void leaveMenu() { b_menu = false; }
float gyro_z() { return 1.0f; }

struct TestSerial {
  template <typename T> void print(T) {}
  template <typename... Args> void println(Args...) {}
} Serial;
