# SkyWatch AI — Drone Detection System

AI-powered object detection web application using **YOLO11s** and **Flask**.  
Detect objects in images, videos, webcam feeds, and mobile IP camera streams — all from your browser.

---

## Features

- **Image Upload** — Drag & drop any image for instant detection
- **Video Upload** — Frame-by-frame analysis of video files
- **Webcam Detection** — Real-time detection from your PC/laptop camera
- **IP Camera (Mobile)** — Stream your phone's camera via IP Webcam app
- **Smart Labels** — Automatic label remapping (airplane → Drone)

## Tech Stack

| Component | Technology |
|-----------|------------|
| Backend | Flask + Python |
| AI Model | YOLO11s (Ultralytics) |
| Vision | OpenCV |
| Frontend | HTML, CSS, JavaScript |

## Setup

```bash
# 1. Create virtual environment
python -m venv .venv

# 2. Activate it
# Windows:
.venv\Scripts\activate
# Linux/Mac:
source .venv/bin/activate

# 3. Install dependencies
pip install -r requirements.txt

# 4. Run the app
python app.py
```

The app starts at **https://127.0.0.1:5000** (accept the self-signed cert warning).

> The YOLO11s model (~19MB) auto-downloads on first run.

## Using Mobile Camera

1. Install **IP Webcam** app (Android) or **IPCam** (iOS)
2. Open the app → Start Server
3. Enter the URL in the IP Camera tab: `http://<phone-ip>:8080/video`
4. Click **Connect**

> Phone and PC must be on the same WiFi network.

## Project Structure

```
drone/
├── app.py                 # Flask backend + YOLO inference
├── requirements.txt       # Python dependencies
├── .gitignore
├── README.md
├── templates/
│   └── index.html         # Main page
└── static/
    ├── css/
    │   └── style.css      # Dark theme UI
    └── js/
        └── app.js         # Frontend logic
```

## License

MIT
