# 🚌 HRTC Bus Timetable (PWA)

A mobile-first, offline-ready Progressive Web App (PWA) to search and explore **Himachal Road Transport Corporation (HRTC)** scheduled bus timetables across **980 services**, **858 stations**, and **30 depots**—with zero external runtime dependencies.

> **Disclaimer:** This is an **unofficial, open-source educational timetable viewer** and is not affiliated with or endorsed by Himachal Road Transport Corporation (HRTC). Timings come from the static dataset in this repository and do not reflect live delays, fares, or seat availability. For official ticket booking and live updates, visit [online.hrtchp.com](https://online.hrtchp.com/).

📱 Also available as an Android app: [View on Amazon App Store](https://www.amazon.com/Lovnish-Verma-HimaBusTracker/dp/B0CTMWK6XM/)

---

## 📸 Screenshots

| Mobile View (390px / Narrow) | Desktop View (1280px / Wide) |
| :---: | :---: |
| <img src="./screenshots/mobile.png" alt="HRTC Timetable Mobile PWA View" width="280" /> | <img src="./screenshots/desktop.png" alt="HRTC Timetable Desktop View" width="520" /> |

---

## ✨ Features

- **Mobile-First Native App UI**: Bottom navigation (`Search`, `Explore`, `Saved`, `Info`), swipe-friendly bottom sheets, safe-area inset support, and adaptive desktop header navigation.
- **Fast Station Picker & Keyboard Support**: Instant prefix/substring search across all 858 stations with major Himachal hubs, `ArrowUp` / `ArrowDown` / `Enter` keyboard selection, recent searches, popular corridors, and one-tap station swap.
- **Direct & 1-Stop Connecting Routes**: Finds direct buses sorted chronologically or by shortest duration, and automatically computes **1-stop connecting journeys** (20–240 minute layovers) from the timetable when no direct bus exists.
- **IST Time-Aware Highlights & Filters**: Highlights the next upcoming departure in IST (`Asia/Kolkata`) with a **Next Bus** badge, plus filter chips for bus type, time-of-day window, and **Upcoming departures only (IST)**.
- **Full Route Timeline & Sharing**: Tap any bus card or transfer leg to inspect every stop and timing, bookmark it locally, or share timings via the Web Share API / clipboard.
- **Network Explorer**: Browse all 858 stations (with per-stop departure boards and quick **Set as From / Set as To** actions), 30 depots, and 980 services.
- **Themes & Time Format**: Light, Dark, and Auto (system) themes plus 24-hour / 12-hour clock toggle.
- **Installable Offline PWA**: Web App Manifest (`manifest.webmanifest`) with standard + maskable icons and app-install screenshots, Service Worker (`sw.js`) app-shell caching, custom offline fallback (`offline.html`), live cache status in `Info`, install prompt UX, and update notifications.

---

## 📂 Project Structure

```text
HRTC/
├── index.html                 # Main responsive PWA shell & SEO/OG metadata
├── style.css                  # Mobile-first light/dark design system
├── script.js                  # App controller, connecting routes, sheets & PWA lifecycle
├── data/
│   └── timetable.js           # Compact indexed dataset (980 services, 858 stops, 30 depots)
├── manifest.webmanifest       # PWA manifest, shortcuts, icons & screenshots
├── sw.js                      # Service worker (app-shell cache, offline fallback, updates)
├── offline.html               # Dedicated offline fallback page
├── 404.html                   # Custom 404 page
├── robots.txt                 # Search crawler directives
├── icons/                     # App icons (SVG, 192x192, 512x512, maskable, apple-touch)
├── screenshots/               # PWA install-sheet previews (mobile.png, desktop.png)
├── tests/
│   └── verify.mjs             # Zero-dependency Node verification suite
├── .github/
│   └── workflows/ci.yml       # GitHub Actions syntax & test CI workflow
├── LICENSE
└── README.md
```

---

## 🚀 How to Run Locally

Service Workers and PWA installation require HTTP(S) rather than `file://`. Serve the repository with any static HTTP server:

```bash
# Python 3
python -m http.server 4173

# or Node.js
npx serve -l 4173
```

Then open [http://localhost:4173/](http://localhost:4173/) in your browser.

---

## 🧪 Verification & Testing

Run the syntax checks and built-in Node test suite (`node:test`) with zero external packages required:

```bash
node --check data/timetable.js
node --check script.js
node --check sw.js
node --test tests/verify.mjs
```

The test suite verifies dataset integrity (980 services, 858 stations, 30 depots), route search & 1-stop connecting route logic, `manifest.webmanifest` assets, and `sw.js` precache completeness.

---

## 🔧 Technologies Used

- **HTML5** (Semantic markup, accessible dialogs, Open Graph & PWA meta tags)
- **CSS3** (Custom properties, light/dark themes, safe-area & responsive layout)
- **Vanilla JavaScript** (Zero external runtime dependencies)
- **Progressive Web App APIs** (Service Worker, Cache Storage, Web App Manifest, Web Share)
- **Node.js `node:test`** & **GitHub Actions** for automated verification

---

## 🙋 Contact

Created by **Lovnish Verma**
- 📧 Email: [princelv84@gmail.com](mailto:princelv84@gmail.com)
- 🌐 Portfolio: [lovnishverma.github.io](https://lovnishverma.github.io/)
- 📷 Instagram: [@lovnishofficial](https://www.instagram.com/lovnishofficial)
- 📘 Facebook: [@lovnishofficial](https://www.facebook.com/lovnishofficial)

---

## 📄 License

This project is for **educational purposes only**. See [LICENSE](LICENSE) for details.
