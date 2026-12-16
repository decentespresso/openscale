from firmware_host import runCpp, section


if __name__ == "__main__":
    oled = section("src/hds.ino", "void updateOled() {", "void drawShutdownFail() {")
    assert oled.index("prepareWeighingFrame(") < oled.index("u8g2.firstPage()")
    assert "showPrompt ? 0 : stopWatch.elapsed()" in oled
    runCpp(
        """
        #include <cassert>
        #include <cmath>
        #include <cstdio>
        #include <cstring>
        #include <initializer_list>
        #define OVER_WEIGHT 1500
        #define LCDWidth 128
        #define LCDHeight 64
        #define FONT_WEIGHT 32
        #define FONT_GRAM 18
        #define FONT_TIMER 18
        #define AT() u8g2.getMaxCharHeight()
        #define AC(s) ((LCDWidth - u8g2.getUTF8Width(s)) / 2)
        struct Display {
          int font = 0, widths = 0, draws = 0, weightY = 0;
          void setFont(int value) { font = value; }
          int getMaxCharHeight() { return font; }
          int getUTF8Width(const char *text) { ++widths; return strlen(text) * font / 2; }
          void drawStr(int, int y, const char*) {
            if (font == FONT_WEIGHT) weightY = y;
            ++draws;
          }
        } u8g2;
        #include "weighing_frame.h"
        int main() {
          for (float weight : {-1000.0f, -999.9f, -0.1f, 0.0f, 0.1f, 9.9f, 10.0f,
                               99.9f, 100.0f, 999.9f, 1000.0f, 1500.0f}) {
            for (bool top : {false, true}) {
              for (int seconds : {0, 12345}) {
                u8g2.widths = u8g2.draws = 0;
                auto frame = prepareWeighingFrame(weight, seconds, top);
                char text[20], expected[20];
                snprintf(text, sizeof(text), "%s.%s", frame.integer, frame.decimal);
                snprintf(expected, sizeof(expected), "%.1f", weight);
                assert(!strcmp(text, expected) && !frame.over);
                assert(frame.showGram == (weight > -1000));
                assert(!strcmp(frame.timer, seconds ? "12345s" : ""));
                assert(frame.weightY == (seconds ? (top ? 41 : 17) : 32));
                if (seconds) assert(frame.timerY == (top ? 10 : 56));
                const int measurements = u8g2.widths;
                for (int page = 0; page < 8; ++page) {
                  drawWeight(frame);
                  drawTime(frame);
                }
                assert(measurements <= 5 && u8g2.widths == measurements);
                assert(u8g2.draws == 8 * (3 + frame.showGram + (seconds != 0)));
              }
            }
          }
          drawWeight(prepareWeighingFrame(123.4f, 0, true), LCDHeight - 30);
          assert(u8g2.weightY == LCDHeight - 30);
          assert(prepareWeighingFrame(1500.1f, 0, false).over);
        }
        """,
    )
    print("weighing frame checks passed")
