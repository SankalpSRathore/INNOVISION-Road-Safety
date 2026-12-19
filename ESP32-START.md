# INNOVISION - Road Safety | Hardware guide

This patch is for the classic 30-pin ESP32 DevKit with an ESP32-WROOM-32 family module. Confirm GPIO labels on the actual board. Stop if it is an ESP8266, ESP32-C3, S2 or S3. The old ESP8266 wiring section in the original README does not apply. This build needs no PCF8574 or test button.

## Setup

This repository already contains the ESP32 upgrade. See [README.md](README.md) for laptop setup. Start with USB and messaging disabled.

## Build the printed enclosure

Viewed from the front, fit the power rocker at top left, red, yellow and green indicators left to right in the small holes, the sound port behind the top right grille, SOS bottom left and I’m OK bottom right. Mark the inside before flipping the lid over. Check switch orientation and dry-fit the nuts, retaining clips and terminal depth. No dimensions can be inferred reliably from the photograph. Use a guarded red SOS button and a distinctly different OK button. Keep the grille unobstructed.

With all power disconnected, install insulated standoffs and a small soldered distribution board. Keep the ESP32 USB socket accessible and the antenna end clear of metal. Mount the MPU6050 firmly on the base away from the buzzer, X forward, Y left, Z upward. Avoid soft foam and dangling wires. Leave slack for opening the lid and use removable connectors. Strain-relieve the probe lead. The sealed probe faces outward beyond the vehicle bodywork. Keep its controller dry. Do not put the probe behind a window or grille. Mount the box away from airbag deployment paths and vehicle controls.

### 1 • Power

For USB bench work use the ESP32 USB connector as the sole board supply. Check whether your board exposes a USB-powered 5 V rail on the marked 5V/VIN pin. Verify the voltage with a meter before powering peripherals. For independent operation use a protected regulated 5 V supply with adequate current margin, preferably a rated automotive 5 V converter with a fused input. Never feed vehicle battery voltage directly to the circuit. Switch only the regulated positive lead. Use an appropriately DC-rated maintained switch. For a two-terminal rocker wire regulated +5 V to one terminal and the other to the switched +5 V rail. Feed that rail to the verified 5 V board input, 5 V probe controller and 5 V buzzer module. Connect negative to common ground. For three-terminal or illuminated switches, identify contacts by datasheet and continuity test first. Never guess the third pin.

Disconnect external board power completely before plugging in ordinary USB. USB bypasses the standalone rocker. For switched USB operation use a suitable switched USB supply/cable or engineered power selection, never parallel two supplies. All ESP32, controller, MPU, button and buzzer grounds must be common. Optional local bypass capacitors on the switched rail are 100 µF electrolytic with correct polarity and a 100 nF ceramic. Verify the supply under buzzer load.

### 2 • Pin-by-pin hookup

| Device | Wire to |
|---|---|
| Red LED | GPIO27 through 330 Ω to anode. Cathode to GND |
| Yellow LED | GPIO26 through 330 Ω to anode. Cathode to GND |
| Green LED | GPIO25 through 330 Ω to anode. Cathode to GND |
| SOS | Momentary normally open contact to GPIO33, common to GND |
| I’m OK | Momentary normally open contact to GPIO14, common to GND |
| MPU6050 | Compatible VCC to 3V3, GND and AD0 to GND, SDA to GPIO21, SCL to GPIO22 |
| JSN-SR04T | Rated 5 V VCC to 5 V, GND to GND, TRIG to GPIO18, ECHO via divider to GPIO19 |
| Active-low buzzer | GPIO32 to NPN driver below |

Use a separate resistor per bare LED. The button inputs use internal pull-ups. Do not apply 5 V. On four-leg push buttons, select contacts that connect only when pressed. Independent lamp terminals are separate. MPU address is 0x68. Leave INT, XDA and XCL open. Only use 3.3 V I²C pull-ups. If the module has none, add a 4.7 kΩ resistor from each bus line to 3V3.

### 3 • JSN controller and divider

Use trigger/echo pulse mode. For a confirmed nominal 5 V echo, connect one end of the 1 kΩ resistor to ECHO. Its other end, GPIO19 and the top of the 2 kΩ resistor form one junction. The other end of 2 kΩ goes to GND. Use 1% parts and check the actual high voltage before connecting the ESP32. A nominal 5 V becomes 3.33 V. Never wire a 5 V echo directly to ESP32. If the board already has 3.3 V echo, the divider may make the signal too low. Verify revision, output mode and logic levels. Use a suitable 3.3-to-5 V buffer on TRIG if the controller requires 5 V logic.

Settings.h uses provisional 0.25–2.50 m and 35° beam metadata. Replace with the documented usable range and full beam angle for your board. The probe cable length is not a range specification. Check the front-centre mounting coordinates and beam in the sketch. No echo or an out-of-bounds reading is unknown. A very close object in the blind zone can disappear. This is a short-range aid only.

### 4 • Buzzer

Default firmware assumes a 5 V three-pin active-low module with an internally pulled-up IN and an NPN open-collector interface. Use a BC547 or 2N2222 with the exact part's pinout. Supply VCC at the module rating and GND to common ground. Connect GPIO32 through a separate 2.2 kΩ resistor to base. Add 10 kΩ from base to GND. Emitter goes to GND. Collector goes to IN. For a module needing an external IN pull-up, use the manufacturer's value to its rated logic supply. The transistor isolates a possible 5 V IN pull-up from the ESP32. Do not use this circuit for a bare buzzer without the appropriate driver.

Only if the entire module is rated for 3.3 V operation and its IN is 3.3 V safe, use VCC to 3V3, GND to GND, IN directly to GPIO32 and 10 kΩ from IN to 3V3. Set BUZZER_VIA_NPN=false before flashing. Do not connect a possible 5 V pull-up to GPIO32.

## Flash and test

1. In Arduino IDE install esp32 by Espressif Systems. The tested Arduino core was 2.0.17. Open firmware/INNOVISION32/INNOVISION32.ino alongside Alarm.h and Settings.h. Select ESP32 Dev Module and the actual port of the new board. Upload at 115200. Alternatively use the updated PlatformIO project with environment esp32dev. No separate MPU or JSON library is needed.
2. Close Serial Monitor. Select Connect → Connect via USB → 115200. Look for ESP32-3.0 and changing sequence numbers. With the unit still and level, check the MPU vector magnitude is approximately 9.81 m/s², then use stationary calibration. Dashboard calibration does not reprogram the motion trigger.
3. With a flat target perpendicular to the probe, test known distances in range. Green above 1.60 m, yellow up to 1.60 m, red at 0.60 m or less with pulsing buzzer. The thresholds have 4 cm release hysteresis. Invalid range turns the proximity indicators off. Verify the blind zone and no-echo state. Use Connect for the original three-point correction and independent fourth check. Corrections apply to the display only.
4. With messaging disabled and no live dispatch or contact relay configured, press SOS. Expect a central red alert with no send confirmation. Press OK to end the active alarm and show a green local status. Check both buttons before closing the box. Do not provoke a crash or strike a mounted board. Test motion logic by software or a controlled fixture.
5. The experimental motion rule arms after three seconds. It requires two acceleration magnitudes above 3.5 g within 60 ms plus rotation above 100°/s in the last 250 ms or a second acceleration of at least 6 g. It can miss crashes or trigger on shocks. A possible crash flashes all LEDs and pulses the buzzer together for 10 seconds. Press OK to cancel and request the OK text. Manual SOS skips the countdown. After timeout or manual SOS the request pattern runs for up to 15 seconds, followed by a latched red indicator with flashing yellow while unconfirmed. Three distinct pulses play once after the server reports all SOS texts sent, provided the active box still has a dashboard link. OK ends the SOS indication. Standalone OK presses are rate limited to 30 seconds. A new SOS can interrupt OK. Local events are not retained through power loss.
6. On the dashboard the popup can be minimised without cancelling the incident. The enclosure has no text screen. The hardware button is authoritative. If USB disconnects, the hardware indications continue while powered. Reopening USB can reset a board. Confirm the dashboard is receiving packets before a trip.

## Automatic messages

The existing Android app can provide GPS. Its saved manual-share number is separate. Automatic texts use the laptop service and a paid Twilio account capable of sending to your recipients. Add these server-side entries to your existing .env.local without replacing the other lines.

```dotenv
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_FROM=
```

Use an SMS-capable Twilio number in international format for TWILIO_FROM. Do not put credentials in browser variables, firmware or a shared ZIP. Restart the server. In Settings → Trusted contacts, enter up to five consenting mobile numbers with country code, enable button texts and save. Enable automatic motion texts separately only after validation. Start with one consenting test recipient. Do not enter emergency numbers. Verify sender restrictions, trial recipient verification, local requirements and charges. See [Twilio India guidance](https://www.twilio.com/en-us/guidelines/in/sms) and [message status meanings](https://www.twilio.com/docs/messaging/api/message-resource).

SOS includes a fresh paired phone location when available. The OK text says “INNOVISION: I am fine. This is my OK update.” OK also requests a text when cancelling the countdown. An OK update cannot recall sent texts or cancel an external response. The site shows the provider status for each masked number. The sent label and three beeps require all SMS statuses to reach sent or delivered. This does not establish handset delivery or that anyone read the message. Uncertain requests are not automatically resubmitted. A network outage, expired event, unsupported destination or missing credentials can leave texts unsent. Events first seen over 30 seconds late do not start a new family text. Leave the laptop awake with the service, dashboard and box stream active. Protect the local SQLite database, which stores contacts and incidents. Review any older CONTACT_URL or DISPATCH_URL configurations separately to avoid unintended real notifications. No ambulance is called by this feature.

## Optional Wi-Fi

USB is the default. For local Wi-Fi copy secrets.example.h to secrets.h inside INNOVISION32. Set IV_SSID, IV_PASS and a random IV_KEY of at least 24 characters. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Reflash. Read the Wi-Fi IP from Serial Monitor, close the monitor and set BOX_IP and matching BOX_TOKEN in .env.local. Restart the site. Re-pair Android to transfer updated box settings if needed. Use Connect via Wi-Fi. Keep the dashboard connected for the three-beep acknowledgment. The box uses authenticated local HTTP on a trusted private 2.4 GHz LAN. The link is not encrypted. Do not share secrets.h or compiled Wi-Fi images.

## Verification scope

The ESP32 firmware compiled for USB and with placeholder Wi-Fi configuration. The dashboard build and ten Node tests passed. Host C++ tests checked the countdown, cancellation, latched SOS, three confirmation pulses and OK logic. Chromium used a simulated serial stream and a local SMS stub to check both popups, settings and the return command. No actual ESP32, sensors, phone network, live SMS, emergency recipients, in-car mounting or real crash detection were tested.
