# 🚌 HRTC Bus Timetable (PWA)

A mobile-first, offline-ready Progressive Web App (PWA) to search and explore **Himachal Road Transport Corporation (HRTC)** scheduled bus timetables across **980 services**, **858 stations**, and **30 depots**.

> **Disclaimer:** This is an **unofficial, open-source educational timetable viewer** and is not affiliated with or endorsed by Himachal Road Transport Corporation (HRTC). Timings come from the static dataset in this repository and do not reflect live delays, fares, or seat availability. For official ticket booking, visit [online.hrtchp.com](https://online.hrtchp.com/).

Also available as an Android app: [View on Amazon App Store](https://www.amazon.com/Lovnish-Verma-HimaBusTracker/dp/B0CTMWK6XM/)

---

## ✨ Features

- **Mobile-First Native App UI**: Bottom navigation (`Search`, `Explore`, `Saved`, `Info`), bottom sheets for station search and filters, safe-area support, and responsive desktop layout.
- **Fast Station Search & Swap**: Instant search across 858 stations with major Himachal hubs, recent searches, popular corridors, and one-tap source/destination swap.
- **Filter, Sort & Route Timeline**: Sort by earliest departure, shortest duration, or service number; filter by bus type and time window; inspect full stop-by-stop route timelines.
- **Network Explorer & Bookmarks**: Browse all 858 stations (with per-stop departure boards), 30 depots, and 980 services; save favorite routes and buses locally on your device.
- **Themes & Time Format**: Light, Dark, and System theme modes plus 24-hour / 12-hour clock toggle.
- **Installable Offline PWA**: Web App Manifest, maskable and standard app icons, Service Worker (`sw.js`) app-shell caching, custom offline fallback (`offline.html`), install prompt UX, and update notifications.

---

## 📂 Project Structure

```text
HRTC/
├── index.html            # Main responsive PWA shell
├── style.css             # Mobile-first light/dark design system
├── script.js             # Application controller, filters, sheets & PWA lifecycle
├── data/
│   └── timetable.js      # 980 HRTC services & 858 stops dataset
├── manifest.webmanifest  # PWA manifest & app shortcuts
├── sw.js                 # Service worker for offline caching & updates
├── offline.html          # Dedicated offline fallback page
├── 404.html              # Custom 404 page
├── icons/                # App icons (SVG, 192x192, 512x512, maskable, apple-touch)
├── LICENSE
└── README.md
```

---

## 🚀 How to Run Locally

Because Service Workers and PWA installation require HTTP(S) (not `file://`), serve the repository with any static HTTP server:

```bash
# Python 3
python -m http.server 4173

# or Node.js
npx serve -l 4173
```

Then open [http://localhost:4173/](http://localhost:4173/) in your browser.

---

## 🔧 Technologies Used

- **HTML5** (Semantic markup & accessible dialogs)
- **CSS3** (Custom properties, light/dark themes, safe-area & responsive layout)
- **Vanilla JavaScript** (Zero external runtime dependencies)
- **Progressive Web App APIs** (Service Worker, Cache Storage, Web App Manifest)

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
