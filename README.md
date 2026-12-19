# CabinMic

**Turn any Chrome tab into a late-night car ride.**

CabinMic is a local, privacy-friendly Chrome extension (Manifest V3) that processes live browser audio to sound like it is playing through balanced stereo car speakers inside a cabin—complete with realistic windshield reflections, subtle speaker warmth, and atmospheric background vibes like soft rain, rolling thunder, windshield wipers, wet city streets, coastal waves, and summer night crickets.

> **100% local audio processing.** No accounts, no external servers, no tracking, and no data leaves your browser.

---

## Download & Install (30 seconds)

### 1. Download the Extension Zip

**[Click here to download CabinMic (`cabinmic-chrome-extension.zip`)](./cabinmic-chrome-extension.zip)**

*(On the page that opens, click **Download raw file** in the top-right corner. Refreshing will never re-trigger the download.)*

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

1. Load CabinMic in Chrome — it turns **ON across all tabs automatically** and syncs across your signed-in Chrome account.
2. Open any website playing audio or video (**YouTube**, **SoundCloud**, **Bandcamp**, **Twitch**, podcasts, etc.) — no per-tab setup needed.
3. Click the **CabinMic** icon in your toolbar anytime to switch **Car Type**, **Microphone**, **Background Vibe**, **Distant Thunder**, **Cabin Bass**, or turn it off globally across all tabs.
4. **Silent when paused:** Rain, wipers, waves, crickets, and thunder only play while music or video is actually playing. Whenever you pause or nothing is playing, CabinMic stays completely quiet.

> **Using DRM sites like Spotify Web?** Open the popup on that tab and click **Use Tab Capture on This Tab (Spotify / DRM)** as a quick fallback.

Your preset and slider settings sync automatically via Chrome storage.

---

## Features

- **All-Tabs Automatic Mode (v1.5.1):** Works on every open and new tab automatically once installed — no need to enable tab by tab.
- **Chrome Account Sync:** Your ON/OFF state, Car Type, preset, and slider settings sync across your signed-in Chrome account via `chrome.storage.sync` and update all open tabs live.
- **Signal-Gated Quiet Ambience:** Rain, thunder, wipers, waves, crickets, and road ambience smoothly fade to complete silence whenever media is paused, muted, or quiet.
- **6 Tuned Car Types (Selectable Independently):** Pick your interior right alongside your vibe — **Full-Size SUV** (default, wide spacious glass cabin & deep smooth bass), **Luxury Sedan**, **Everyday Sedan**, **Sports Coupe**, **Bass Hatchback**, and **Classic Cruiser**.
- **Balanced Symmetrical Stereo:** Equal left and right speaker balance and RMS-matched cabin reflections so audio never pulls to one ear.
- **Studio-Grade Car Cabin Acoustics Engine (Web Audio API):**
  - Dual-way car speaker crossover: lower door mid-woofers (with seat-foam scoop and subtle cone warmth) + time-aligned A-pillar windshield tweeters
  - Delayed, head-shadowed symmetrical stereo crosstalk that places sound across the dashboard instead of inside your headphones
  - Tight physically-modeled cabin IR (80–152 ms RT60) with multi-band upholstery absorption and `normalize = false` precision
  - Exterior-to-cabin glass transmission filtering so rain, wipers, highway hum, and thunder sound physically outside your car windows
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

- **DRM / encrypted sites (Spotify Web, Netflix):** Browsers block direct `<audio>`/`<video>` Web Audio access on DRM streams. CabinMic automatically skips them so playback never mutes — open the popup on that tab and click **Use Tab Capture on This Tab (Spotify / DRM)**.
- **Nothing happens on an internal page:** Chrome blocks extensions on pages such as `chrome://settings`, `chrome://extensions`, and the Chrome Web Store. Switch to a regular website tab.
- **Updating to a newer version:** Download the new zip, overwrite the files in your unzipped folder, then click the reload icon on CabinMic inside `chrome://extensions`.

---

## Permissions Explained

| Permission | Why it's needed |
| --- | --- |
| `<all_urls>` / `scripting` | Automatically attaches the balanced car audio DSP to `<audio>` and `<video>` across all open and new tabs. |
| `storage` | Syncs your enabled state, preset, and slider settings across your Chrome account via `chrome.storage.sync`. |
| `tabCapture` & `offscreen` | Optional fallback mode for DRM/CORS sites (like Spotify Web) when direct media-element access is blocked. |
| `activeTab` | Identifies the current tab if you choose the optional Tab Capture fallback. |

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
