# INNOVISION - Road Safety

INNOVISION brings short-range obstacle warnings and physical SOS controls to cars, trucks and auto-rickshaws, even without a dashboard screen. A paired Android phone adds GPS and speed, while the 3D console shows sensor readings, nearby help and the status of emergency texts to trusted contacts.

## How it works

| Situation | What the driver sees or hears |
| --- | --- |
| A nearby obstacle returns an echo | The box changes the LED colour and sounds the buzzer at close range. The dashboard shows the measured distance and the area covered by the probe. |
| The motion sensor detects a possible crash | All three LEDs flash and the buzzer pulses for ten seconds. The driver can press **I’m OK** to cancel the countdown. |
| The driver presses **SOS** | The system skips the countdown. When messaging is enabled, the laptop requests an SMS to trusted contacts with a fresh location if available. |
| The driver presses **I’m OK** | The device ends the alert and the configured service requests a separate “I am fine” text. |

The box handles local warnings without a phone or laptop. To send texts, keep the dashboard connected and configure the SMS provider. Three confirmation beeps mean the provider reported all SOS texts sent. They do not confirm that recipients read the messages.

**Prototype for bench testing.** The motion rule is experimental. Texting requires a configured service and a live connection. No ambulance is dispatched by default.

## Start here

- [ESP32 build guide](ESP32-START.md) covers wiring, firmware, USB, Wi-Fi, SMS configuration and testing.
- [Firmware](firmware/INNOVISION32) targets a classic ESP32-WROOM-32 with a JSN-SR04T, MPU6050, three LEDs and an active-low buzzer.
- [Dashboard](src) uses React, TypeScript, Three.js and a local Node.js service.
- [Android companion](android) shares GPS and speed through a paired local connection. Open the android folder in Android Studio and build the debug APK.
- [Verification](VERIFICATION.md) distinguishes simulated tests from field testing.

## Pair for the first time

1. Install [Node.js 24 LTS](https://nodejs.org/) on Windows. Clone this repository or extract the source ZIP. Open the folder containing package.json in VS Code. Double-click Start-INNOVISION.cmd or run these commands in that folder.

```powershell
npm.cmd install
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm.cmd run dev
```

2. Keep the terminal running. In Edge or Chrome on the **laptop** open [http://localhost:5173](http://localhost:5173). No key, PAIR_IP or board is needed to begin. The Node service runs the APIs and Vite together. A static server cannot replace it.
3. Install the companion APK built from the android directory on your Android device. The launcher label is **INNOVISION 2**. It uses a separate local signing key and app ID iv.connect.live2. It can coexist with version 1. Only install from a trusted copy.
4. Connect both devices to the same trusted private Wi-Fi network. A hotspot also works if it permits client traffic. Keep automatic time enabled on both devices. Allow Node.js through Windows Firewall on private networks. Never disable the firewall.
5. Open **Connect**. The laptop reuses the previous local database under %USERPROFILE%/.innovision. If it shows a previous phone, select **Remove phone** to revoke that session. Choose **Generate QR**. Scan using **Scan laptop QR** in the new app. Compare the fingerprint and tap **Pair & share**. Grant camera and precise location. Allow trip notifications. Each QR works once for 3 minutes. Keep the QR private.
6. The app starts a location foreground service after consent. No second Start Trip is needed. Turn on Android Location and try an open-sky location if GPS is unavailable. If you stopped sharing or denied permission, grant precise location in Android Settings, return to the app and tap Resume sharing. Stop sharing ends updates without deleting the pairing.
7. In Drive, check for the phone status, fix accuracy and speed. An Android speed reading is converted from m/s to km/h once. Speed uncertainty is converted separately. Position accuracy over 40 m, reported speed uncertainty over 3 m/s, a missing speed or a fix aged 5 seconds suppresses speed and stops animation. The phone can report position before a speed measurement. Missing uncertainty remains unknown. GNSS estimates can differ from the vehicle speedometer. Use the vehicle’s instruments for driving.

## If pairing fails

Run Check-Pairing.cmd while the dashboard is open. It only displays Windows adapter addresses, network category and listening ports.

- **Laptop unreachable**. Check TCP 8443 is listening, both devices share the same private LAN and guest isolation is off. Select the laptop's Wi-Fi IPv4 in Connect and regenerate. The automatic setting tries up to eight laptop addresses, ranked for wireless interfaces. Do not type the phone IP or localhost. If the laptop changes address after pairing, remove the stored pairing and scan again. Brief drops on the same address recover automatically.
- **Firewall**. On your own trusted Private network, if Windows is blocking the service, run this optional command in administrator PowerShell to permit only this program, TCP port and local subnet on the Private profile. It does not enable public access. Follow your network administrator's rules.

```powershell
$nodePath = (Get-Command node.exe).Source
New-NetFirewallRule -DisplayName "INNOVISION 2 phone" -Direction Inbound -Action Allow -Program $nodePath -Protocol TCP -LocalPort 8443 -Profile Private -RemoteAddress LocalSubnet
```

To undo that rule use `Remove-NetFirewallRule -DisplayName "INNOVISION 2 phone"`. See [Microsoft firewall command reference](https://learn.microsoft.com/powershell/module/netsecurity/new-netfirewallrule).
- **Expired or used**. Generate a fresh QR. A newer code replaces the previous one. For camera issues expand Manual pairing code and enter the laptop IP, complete fingerprint and code in the app. After multiple failures allow a minute for rate limiting.
- **Clock or fingerprint**. Check automatic date and time, make sure you are running this package on the expected laptop and compare a new QR. Never bypass a certificate error. A renewed laptop certificate requires pairing again. The app checks the pinned certificate on a read-only hello before exchanging the invitation.
- **Paired but offline**. Check Android permissions and foreground service notification. A saved pairing, a live heartbeat, a fresh GPS fix and an ESP connection are separate. Check battery restrictions if sharing stops when the phone locks.

## Nearby and emergency behavior

The first usable fix (horizontal accuracy up to 100 m) initiates a nearby [OpenStreetMap](https://www.openstreetmap.org/copyright) lookup through Overpass. The default radius is 6.5 km. The laptop sends a rounded location to the provider. A refresh follows about 1 km of movement or ten minutes, with at least one minute between requests. A short-lived in-memory cache serves both displays. New results replace cached results. The app shows up to two matches per type and the dashboard shows up to four. Tap a Drive category or use Emergency to see details. Distances are straight-line estimates. Directory coverage varies. Ambulance listings indicate service locations, without live availability. Providers can be offline or rate limited. Use OVERPASS_URL for a compatible endpoint appropriate to your deployment. Online maps, places, routing, weather and alerts require internet and disclose location queries to providers.

**For an emergency in India use Call 112 and complete the call.** The dialer and SMS composer require user confirmation. [ERSS India](https://112.gov.in/). Never test against emergency services. No responder has been contacted by this package during development.

The phone SOS action requires confirmation. With Wi-Fi box credentials configured it sends the command to the box. Otherwise it submits a manual incident to the paired laptop. For physical incidents the laptop needs a live dashboard USB/Wi-Fi stream or the phone needs an active Wi-Fi box link and laptop connection. If a link fails, use the dialer immediately. An I’m OK command cannot cancel an external dispatch. Saved incidents are local by default.

### Optional authorized ambulance partner

No dispatch credentials are bundled. The integration requires a partner that accepts this contract or an authorized adapter. Configure DISPATCH_URL with the partner HTTPS collection endpoint, DISPATCH_TOKEN with the bearer token and DISPATCH_SEND=true only after testing in the partner sandbox. Keep secrets in .env.local. Restart the service. This does not provide direct access to government dispatch.

- On a queued manual button or phone event with fresh position, the laptop POSTs JSON fields id, trigger, recordedAt and location (lat, lon, accuracy, fixTime and ageMs). Times are Unix milliseconds. The Idempotency-Key equals the incident ID. Missing fresh GPS blocks automatic partner submission. Call 112 directly. The experimental impact rule is gated behind AUTO_VALIDATED and must remain disabled until independently validated.
- A successful response must include the same id and one of the exact status strings received, acknowledged or assigned. Status checks use GET at the collection endpoint plus /{id}. The three levels distinguish provider receipt, responder acceptance and ambulance assignment. HTTP success alone is insufficient. The local queue makes at most four submission attempts within one minute. Unconfirmed delivery requires direct follow-up. A stopped or disconnected laptop cannot guarantee delivery. Keep the service running. A separately configured contact relay has different semantics.
- Before production use, validate the provider contract, consent, location accuracy, incident deduplication, alarm behavior, cancellation and responder workflow. This is a prototype, not a certified emergency system.

## Optional services

Default map and terrain use [OpenStreetMap](https://www.openstreetmap.org/copyright) and [OpenTopoMap](https://opentopomap.org). VITE_GOOGLE_MAPS_KEY enables Google Maps and available traffic and layers. Restrict the browser key to localhost. [Open-Meteo](https://open-meteo.com) supplies weather. VITE_OPENWEATHER_KEY enables One Call agency alerts. Navigation uses Nominatim search and OSRM road estimates on explicit request. Online lookups disclose approximate location or route to providers. Public endpoints have usage limits. Use contracted services for fleets. Hospital search results require independent confirmation of capabilities.

Configure CONTACT_URL and CONTACT_TOKEN only for an authorized HTTPS contact relay. It receives POST JSON with id, stage and event, bearer authentication and Idempotency-Key. Configure the recipient at the relay. It must deduplicate and return JSON with received equal to the incident ID. Receipt means provider acceptance only. The laptop retries pending messages. Automatic impact relay is gated behind AUTO_VALIDATED=true after validation. See the separate ambulance partner contract above. These adapters require external providers. Emergency services, ambulance assignment and hospital acceptance require partner confirmation.

