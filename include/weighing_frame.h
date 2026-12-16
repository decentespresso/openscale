#ifndef HDS_WEIGHING_FRAME_H
#define HDS_WEIGHING_FRAME_H

struct WeighingFrame {
  char integer[12] = {};
  char decimal[2] = {};
  char timer[12] = {};
  bool over = false;
  bool showGram = false;
  int integerX = 0;
  int pointX = 0;
  int decimalX = 0;
  int gramX = 0;
  int weightY = 0;
  int timerX = 0;
  int timerY = 0;
};

inline WeighingFrame prepareWeighingFrame(float weight, unsigned long seconds, bool timeOnTop) {
  WeighingFrame frame;
  if (seconds != 0) {
    snprintf(frame.timer, sizeof(frame.timer), "%lus", seconds);
    u8g2.setFont(FONT_TIMER);
    frame.timerX = AC(frame.timer);
    frame.timerY = (timeOnTop ? u8g2.getMaxCharHeight() : LCDHeight) - 8;
  }
  frame.over = weight > OVER_WEIGHT;
  u8g2.setFont(FONT_GRAM);
  if (frame.over) {
    frame.weightY = AT();
    frame.integerX = AC("Over");
    frame.decimalX = AC("Weight");
    return frame;
  }
  const int tenths = (int)roundf(weight * 10.0f);
  snprintf(frame.integer, sizeof(frame.integer), "%s%d",
           tenths < 0 && tenths > -10 ? "-" : "", tenths / 10);
  frame.decimal[0] = '0' + abs(tenths % 10);
  frame.showGram = weight > -1000.0f;
  const int gramWidth = frame.showGram ? u8g2.getUTF8Width("g") : 0;
  u8g2.setFont(FONT_WEIGHT);
  const int integerWidth = u8g2.getUTF8Width(frame.integer);
  const int decimalWidth = u8g2.getUTF8Width(frame.decimal);
  const int pointWidth = u8g2.getUTF8Width(".");
  frame.integerX = (LCDWidth - (integerWidth + decimalWidth + gramWidth + pointWidth - 7)) / 2;
  frame.pointX = frame.integerX + integerWidth - 4;
  frame.decimalX = frame.pointX + pointWidth - 4;
  frame.gramX = frame.decimalX + decimalWidth - 1;
  frame.weightY = AT() + (seconds == 0 ? 0 : timeOnTop ? 9 : -15);
  return frame;
}

inline void drawWeight(const WeighingFrame &frame, int baseline = -1) {
  if (frame.over) {
    u8g2.setFont(FONT_GRAM);
    u8g2.drawStr(frame.integerX, frame.weightY, "Over");
    u8g2.drawStr(frame.decimalX, frame.weightY + 20, "Weight");
    return;
  }
  const int y = baseline >= 0 ? baseline : frame.weightY;
  u8g2.setFont(FONT_WEIGHT);
  u8g2.drawStr(frame.pointX, y, ".");
  u8g2.drawStr(frame.integerX, y, frame.integer);
  u8g2.drawStr(frame.decimalX, y, frame.decimal);
  if (frame.showGram) {
    u8g2.setFont(FONT_GRAM);
    u8g2.drawStr(frame.gramX, y - 5, "g");
  }
}

inline void drawTime(const WeighingFrame &frame) {
  if (!frame.timer[0]) return;
  u8g2.setFont(FONT_TIMER);
  u8g2.drawStr(frame.timerX, frame.timerY, frame.timer);
}

#endif
