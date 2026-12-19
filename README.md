# CabinMic

**Turn any Chrome tab into a late-night car ride.**

CabinMic is a local, privacy-friendly Chrome extension (Manifest V3) that processes live browser audio to sound like it is playing through balanced stereo car speakers inside a cabin—complete with realistic windshield reflections, subtle speaker warmth, and atmospheric background vibes like soft rain, rolling thunder, windshield wipers, wet city streets, coastal waves, and summer night crickets.

> **100% local audio processing.** No accounts, no external servers, no tracking, and no data leaves your browser.

---

## Download & Install (30 seconds)

### 1. Download the Extension Zip

**[Click here to download CabinMic (`cabinmic-chrome-extension.zip`)](./cabinmic-chrome-extension.zip?raw=true)**

*(If your browser opens the file preview instead, click the **Download raw file** button in the top-right corner of the page.)*

### 2. Unzip the File
Extract `cabinmic-chrome-extension.zip` to a **permanent folder** on your computer (for example, `Documents/CabinMic`).

> Do not delete or move this folder after installing—Chrome reads the extension files directly from it.

### 3. Load It in Google Chrome
1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** using the toggle in the top-right corner.
3. Click **Load unpacked** in the top-left corner.
4. Select the unzipped folder that contains `manifest.json`.
5. Click the puzzle-piece icon in Chrome's toolbar and **pin CabinMic** for quick access.

---

## How to Use

1. Open any tab playing audio (**YouTube**, **Spotify Web**, **SoundCloud**, **Bandcamp**, podcasts, etc.).
2. Click the **CabinMic** icon in your Chrome toolbar.
3. Click **Enable on This Tab**.
4. Choose a **Cabin Preset**, switch your **Microphone** character, pick a **Background Vibe**, and dial in **Distant Thunder**, **Cabin Bass**, **Cabin Size**, or **Output Volume** live.

Your chosen preset and slider settings are saved automatically inside Chrome.

---

## Features

- **6 Tuned Car Types (Selectable Independently):** Pick your interior right alongside your vibe — **Full-Size SUV** (default, wide spacious glass cabin & deep smooth bass), **Luxury Sedan**, **Everyday Sedan**, **Sports Coupe**, **Bass Hatchback**, and **Classic Cruiser**.
- **Balanced Symmetrical Stereo:** Equal left and right speaker balance and RMS-matched cabin reflections so audio never pulls to one ear.
- **Car Cabin Acoustics Engine (Web Audio API):**
  - Pressurized cabin bass resonance and gentle sub-sonic roll-off
  - Smooth door-panel warmth and subtle cone saturation
  - Gaussian-diffused glass early reflections with upholstery damping
  - Choice of three pleasant microphone profiles: **Studio Field Mic**, **Smartphone**, and **Warm Memo**
  - Subtle AGC breathing and transparent output limiting
- **8 Seamless Background Vibes** (100% synthesized in real time):
  - **Soft Rain** — muffled roof rain and stereo glass droplets
  - **Rain & Thunder** — heavy downpour with rolling stereo thunder
  - **Rain & Wipers** — steady rain with soft rubber wiper sweeps
  - **City Rain** — wet street ambience with passing cars
  - **Night Highway** — smooth tire-on-asphalt hum and passing air
  - **Coastal Waves** — rolling ocean surf swells and soft breeze
  - **Summer Crickets** — still evening outdoors with gentle pulsing crickets
  - **Idle Cabin** — subtle AC vent cushion
- **Independent Distant Thunder Slider:** Layer rolling thunder swells on top of any vibe scene.
- **8 Built-in Presets:** *SUV Highway Cruise*, *SUV Midnight Storm*, *Luxury Rainy Night*, *Wipers on Wet Glass*, *City Bass Cruise*, *Coastal Overlook*, *Summer Night Crickets*, and *Clean Sedan Stereo*.

---

## Troubleshooting

- **Nothing happens on a page:** Chrome blocks tab audio capture on internal pages such as `chrome://settings`, `chrome://extensions`, and the Chrome Web Store. Switch to a regular website tab.
- **Audio pauses when enabling:** Click inside the YouTube or Spotify tab once to resume playback.
- **Switching tabs:** CabinMic processes one tab at a time. Opening a new tab and clicking **Enable on This Tab** moves the effect over automatically.
- **Updating to a newer version:** Download the new zip, overwrite the files in your unzipped folder, then click the reload icon on CabinMic inside `chrome://extensions`.

---

## Permissions Explained

| Permission | Why it's needed |
| --- | --- |
| `tabCapture` | Captures audio from the active tab only after you click **Enable on This Tab**. |
| `offscreen` | Runs the Web Audio DSP and ambience engine in Manifest V3 so audio keeps playing when the popup closes. |
| `storage` | Saves your selected preset and slider preferences locally on your device. |
| `activeTab` | Identifies the currently open tab when you click the extension icon. |

---

## Running the CabinMic Studio Web App (Optional)

This repository also includes the live browser studio and extension packager used to audition presets and generate `cabinmic-chrome-extension.zip`.

```bash
npm install
npm run dev
```

To build for production:

```bash
npm run build
```

---

## License

Apache-2.0
