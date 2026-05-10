import os
import io
import cv2
import base64
import json
import time
import numpy as np
from flask import Flask, render_template, request, jsonify, send_file
from werkzeug.utils import secure_filename
from ultralytics import YOLO
from PIL import Image

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 100 * 1024 * 1024  # 100MB max upload
app.config['UPLOAD_FOLDER'] = os.path.join(os.path.dirname(__file__), 'uploads')

os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

# Load YOLO model once at startup (YOLO11s — latest gen, auto-downloads)
model = YOLO("yolo11s.pt")

# ──────────────────────────────────────────────
# Label remapping: fix airplane → Drone, etc.
# ──────────────────────────────────────────────
LABEL_REMAP = {
    "airplane": "Drone",
    "aeroplane": "Drone",
}

def remap_label(label: str) -> str:
    """Remap YOLO class names to corrected labels."""
    return LABEL_REMAP.get(label.lower(), label)


def process_detections(results):
    """Extract detection data with remapped labels."""
    detections = []
    for result in results:
        boxes = result.boxes
        for i in range(len(boxes)):
            cls_id = int(boxes.cls[i])
            original_label = result.names[cls_id]
            label = remap_label(original_label)
            confidence = float(boxes.conf[i])
            x1, y1, x2, y2 = boxes.xyxy[i].tolist()
            detections.append({
                "label": label,
                "confidence": round(confidence * 100, 1),
                "bbox": [int(x1), int(y1), int(x2), int(y2)],
            })
    return detections


def annotate_frame(frame, detections):
    """Draw bounding boxes and labels on frame."""
    for det in detections:
        x1, y1, x2, y2 = det["bbox"]
        label = det["label"]
        conf = det["confidence"]
        # Color based on label
        if label == "Drone":
            color = (0, 200, 255)   # Cyan-orange for drones
        elif label == "person":
            color = (0, 255, 100)   # Green for people
        else:
            color = (255, 180, 0)   # Blue-ish for others

        cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
        text = f"{label} {conf}%"
        (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.6, 1)
        cv2.rectangle(frame, (x1, y1 - th - 10), (x1 + tw + 4, y1), color, -1)
        cv2.putText(frame, text, (x1 + 2, y1 - 5),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 2)
    return frame


# ──────────────────────────────────────────────
# Routes
# ──────────────────────────────────────────────

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/detect/image", methods=["POST"])
def detect_image():
    """Handle image file upload → run YOLO → return annotated image + JSON."""
    if "file" not in request.files:
        return jsonify({"error": "No file uploaded"}), 400

    file = request.files["file"]
    if file.filename == "":
        return jsonify({"error": "Empty filename"}), 400

    # Read image
    file_bytes = np.frombuffer(file.read(), np.uint8)
    frame = cv2.imdecode(file_bytes, cv2.IMREAD_COLOR)
    if frame is None:
        return jsonify({"error": "Invalid image"}), 400

    # Run YOLO
    results = model(frame, conf=0.25)
    detections = process_detections(results)

    # Annotate
    annotated = annotate_frame(frame.copy(), detections)

    # Encode annotated image to base64
    _, buffer = cv2.imencode('.jpg', annotated, [cv2.IMWRITE_JPEG_QUALITY, 90])
    img_b64 = base64.b64encode(buffer).decode('utf-8')

    return jsonify({
        "image": img_b64,
        "detections": detections,
        "count": len(detections),
    })


@app.route("/detect/frame", methods=["POST"])
def detect_frame():
    """Handle single webcam frame (base64) → run YOLO → return annotated frame."""
    data = request.get_json()
    if not data or "frame" not in data:
        return jsonify({"error": "No frame data"}), 400

    # Decode base64 frame
    frame_data = data["frame"]
    if "," in frame_data:
        frame_data = frame_data.split(",")[1]

    img_bytes = base64.b64decode(frame_data)
    nparr = np.frombuffer(img_bytes, np.uint8)
    frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

    if frame is None:
        return jsonify({"error": "Invalid frame"}), 400

    # Resize for performance
    frame = cv2.resize(frame, (480, 360))

    # Run YOLO with small input size for speed
    start = time.time()
    results = model(frame, imgsz=448, conf=0.25, verbose=False)
    inference_ms = round((time.time() - start) * 1000, 1)

    detections = process_detections(results)

    # Annotate
    annotated = annotate_frame(frame.copy(), detections)

    # Encode back to base64
    _, buffer = cv2.imencode('.jpg', annotated, [cv2.IMWRITE_JPEG_QUALITY, 70])
    img_b64 = base64.b64encode(buffer).decode('utf-8')

    return jsonify({
        "image": img_b64,
        "detections": detections,
        "count": len(detections),
        "inference_ms": inference_ms,
    })


@app.route("/detect/video", methods=["POST"])
def detect_video():
    """Handle video upload → run YOLO on each frame → return annotated video."""
    if "file" not in request.files:
        return jsonify({"error": "No file uploaded"}), 400

    file = request.files["file"]
    filename = secure_filename(file.filename)
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
    file.save(filepath)

    cap = cv2.VideoCapture(filepath)
    if not cap.isOpened():
        os.remove(filepath)
        return jsonify({"error": "Cannot open video"}), 400

    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    out_path = os.path.join(app.config['UPLOAD_FOLDER'], f"out_{filename}.mp4")
    fourcc = cv2.VideoWriter_fourcc(*'mp4v')
    out = cv2.VideoWriter(out_path, fourcc, fps, (640, 480))

    all_detections = []
    frame_count = 0

    while True:
        ret, frame = cap.read()
        if not ret:
            break

        frame = cv2.resize(frame, (640, 480))
        results = model(frame, conf=0.25, verbose=False)
        detections = process_detections(results)
        all_detections.extend(detections)

        annotated = annotate_frame(frame.copy(), detections)
        out.write(annotated)
        frame_count += 1

    cap.release()
    out.release()
    os.remove(filepath)

    # Read the output video and send as base64
    with open(out_path, 'rb') as f:
        video_b64 = base64.b64encode(f.read()).decode('utf-8')
    os.remove(out_path)

    # Summarize detections
    label_counts = {}
    for d in all_detections:
        label_counts[d["label"]] = label_counts.get(d["label"], 0) + 1

    return jsonify({
        "video": video_b64,
        "frame_count": frame_count,
        "total_detections": len(all_detections),
        "label_summary": label_counts,
    })


# ──────────────────────────────────────────────
# IP Camera (mobile phone) streaming
# ──────────────────────────────────────────────
import threading

ipcam_state = {
    "running": False,
    "cap": None,
    "thread": None,
    "latest_frame_b64": None,
    "latest_detections": [],
    "inference_ms": 0,
    "url": "",
}
ipcam_lock = threading.Lock()


def ipcam_worker():
    """Background thread: read frames from IP camera, run YOLO, store results."""
    cap = ipcam_state["cap"]
    while ipcam_state["running"]:
        ret, frame = cap.read()
        if not ret:
            time.sleep(0.1)
            continue

        frame = cv2.resize(frame, (480, 360))
        start = time.time()
        results = model(frame, imgsz=448, conf=0.25, verbose=False)
        inf_ms = round((time.time() - start) * 1000, 1)

        detections = process_detections(results)
        annotated = annotate_frame(frame.copy(), detections)

        _, buffer = cv2.imencode('.jpg', annotated, [cv2.IMWRITE_JPEG_QUALITY, 70])
        img_b64 = base64.b64encode(buffer).decode('utf-8')

        with ipcam_lock:
            ipcam_state["latest_frame_b64"] = img_b64
            ipcam_state["latest_detections"] = detections
            ipcam_state["inference_ms"] = inf_ms

    cap.release()


@app.route("/ipcam/start", methods=["POST"])
def ipcam_start():
    """Start reading from an IP camera URL."""
    data = request.get_json()
    url = data.get("url", "").strip()
    if not url:
        return jsonify({"error": "No URL provided"}), 400

    # Stop existing stream if any
    if ipcam_state["running"]:
        ipcam_state["running"] = False
        if ipcam_state["thread"]:
            ipcam_state["thread"].join(timeout=3)

    cap = cv2.VideoCapture(url)
    if not cap.isOpened():
        return jsonify({"error": f"Cannot connect to {url}. Make sure IP Webcam is running."}), 400

    ipcam_state["cap"] = cap
    ipcam_state["running"] = True
    ipcam_state["url"] = url
    ipcam_state["latest_frame_b64"] = None
    ipcam_state["latest_detections"] = []

    t = threading.Thread(target=ipcam_worker, daemon=True)
    ipcam_state["thread"] = t
    t.start()

    return jsonify({"status": "started", "url": url})


@app.route("/ipcam/frame", methods=["GET"])
def ipcam_frame():
    """Return the latest processed frame from the IP camera."""
    if not ipcam_state["running"]:
        return jsonify({"error": "IP camera not running"}), 400

    with ipcam_lock:
        frame_b64 = ipcam_state["latest_frame_b64"]
        detections = ipcam_state["latest_detections"]
        inf_ms = ipcam_state["inference_ms"]

    if frame_b64 is None:
        return jsonify({"error": "No frame yet, connecting..."}), 202

    return jsonify({
        "image": frame_b64,
        "detections": detections,
        "count": len(detections),
        "inference_ms": inf_ms,
    })


@app.route("/ipcam/stop", methods=["POST"])
def ipcam_stop():
    """Stop the IP camera stream."""
    ipcam_state["running"] = False
    if ipcam_state["thread"]:
        ipcam_state["thread"].join(timeout=3)
    ipcam_state["latest_frame_b64"] = None
    ipcam_state["latest_detections"] = []
    return jsonify({"status": "stopped"})


if __name__ == "__main__":
    # Run with adhoc SSL for webcam access (HTTPS required by browsers)
    # Install pyopenssl: pip install pyopenssl
    try:
        app.run(host="0.0.0.0", port=5000, debug=True, ssl_context="adhoc")
    except Exception:
        print("⚠ Could not start with HTTPS. Starting HTTP instead.")
        print("  Install pyopenssl for HTTPS: pip install pyopenssl")
        print("  Webcam may not work without HTTPS (except on localhost).")
        app.run(host="0.0.0.0", port=5000, debug=True)
