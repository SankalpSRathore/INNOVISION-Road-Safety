#pragma once
// Use only JSN trigger/echo mode. Verify these placeholders against your exact PCB.
constexpr float RANGE_MIN=0.25f, RANGE_MAX=2.50f, BEAM_DEG=35;
constexpr float RED_M=0.60f, YELLOW_M=1.60f;
// Default: low-level trigger module via NPN open collector. Direct 3.3V compatible IN only: false.
constexpr bool BUZZER_VIA_NPN=true;
constexpr bool IMPACT_WATCH=true; // experimental, no airbag or braking control
// Leave empty for USB only. For Wi-Fi copy the template as secrets.h.
#if __has_include("secrets.h")
#include "secrets.h"
#else
#define IV_SSID ""
#define IV_PASS ""
#define IV_KEY ""
#endif
