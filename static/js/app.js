// ═══════════════════════════════════════════
// SkyWatch AI — Frontend Application Logic
// ═══════════════════════════════════════════

(function () {
    "use strict";

    // ── DOM Elements ──
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    // Tabs
    const tabs = $$(".tab");
    const modePanels = $$(".mode-panel");

    // Image mode
    const imageDropZone = $("#imageDropZone");
    const imageInput = $("#imageInput");
    const imagePreview = $("#imagePreview");
    const previewImg = $("#previewImg");
    const clearImageBtn = $("#clearImage");
    const detectImageBtn = $("#detectImageBtn");

    // Video mode
    const videoDropZone = $("#videoDropZone");
    const videoInput = $("#videoInput");
    const videoPreview = $("#videoPreview");
    const previewVid = $("#previewVid");
    const clearVideoBtn = $("#clearVideo");
    const detectVideoBtn = $("#detectVideoBtn");

    // Camera mode
    const cameraFeed = $("#cameraFeed");
    const cameraCanvas = $("#cameraCanvas");
    const cameraOverlay = $("#cameraOverlay");
    const cameraStats = $("#cameraStats");
    const startCameraBtn = $("#startCameraBtn");
    const stopCameraBtn = $("#stopCameraBtn");
    const fpsValue = $("#fpsValue");
    const inferenceValue = $("#inferenceValue");
    const objectCount = $("#objectCount");

    // Results
    const resultImage = $("#resultImage");
    const resultVideo = $("#resultVideo");
    const emptyState = $("#emptyState");
    const detectionList = $("#detectionList");
    const resultsCount = $("#resultsCount");
    const countValue = $("#countValue");
    const loadingOverlay = $("#loadingOverlay");
    const loadingText = $("#loadingText");

    // IP Camera mode
    const ipcamUrl = $("#ipcamUrl");
    const ipcamContainer = $("#ipcamContainer");
    const ipcamFeed = $("#ipcamFeed");
    const connectIpCamBtn = $("#connectIpCamBtn");
    const disconnectIpCamBtn = $("#disconnectIpCamBtn");
    const ipFpsValue = $("#ipFpsValue");
    const ipInferenceValue = $("#ipInferenceValue");
    const ipObjectCount = $("#ipObjectCount");

    // State
    let selectedImageFile = null;
    let selectedVideoFile = null;
    let cameraStream = null;
    let isDetecting = false;
    let detectLoopId = null;
    let ipCamPolling = false;
    let ipCamPollId = null;

    // ── Toast ──
    function showToast(message, type = "info") {
        const container = $("#toastContainer");
        const toast = document.createElement("div");
        toast.className = `toast ${type}`;
        toast.textContent = message;
        container.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = "0";
            toast.style.transform = "translateX(40px)";
            toast.style.transition = "all 0.3s";
            setTimeout(() => toast.remove(), 300);
        }, 3500);
    }

    // ── Tab Switching ──
    tabs.forEach((tab) => {
        tab.addEventListener("click", () => {
            const mode = tab.dataset.mode;
            tabs.forEach((t) => t.classList.remove("active"));
            tab.classList.add("active");
            modePanels.forEach((p) => {
                p.classList.toggle("active", p.id === `mode-${mode}`);
            });
            // Stop camera/ipcam if switching away
            if (mode !== "camera" && cameraStream) {
                stopCamera();
            }
            if (mode !== "ipcam" && ipCamPolling) {
                disconnectIpCam();
            }
        });
    });

    // ── Drag & Drop Helpers ──
    function setupDropZone(zone, input, onFile) {
        zone.addEventListener("click", () => input.click());

        zone.addEventListener("dragover", (e) => {
            e.preventDefault();
            zone.classList.add("drag-over");
        });
        zone.addEventListener("dragleave", () => {
            zone.classList.remove("drag-over");
        });
        zone.addEventListener("drop", (e) => {
            e.preventDefault();
            zone.classList.remove("drag-over");
            if (e.dataTransfer.files.length) onFile(e.dataTransfer.files[0]);
        });
        input.addEventListener("change", () => {
            if (input.files.length) onFile(input.files[0]);
        });
    }

    // ── Image Upload ──
    setupDropZone(imageDropZone, imageInput, (file) => {
        if (!file.type.startsWith("image/")) {
            showToast("Please select an image file", "error");
            return;
        }
        selectedImageFile = file;
        const url = URL.createObjectURL(file);
        previewImg.src = url;
        imageDropZone.style.display = "none";
        imagePreview.style.display = "block";
        detectImageBtn.disabled = false;
        showToast("Image loaded! Click Detect to analyze.", "success");
    });

    clearImageBtn.addEventListener("click", () => {
        selectedImageFile = null;
        imageDropZone.style.display = "block";
        imagePreview.style.display = "none";
        detectImageBtn.disabled = true;
        clearResults();
    });

    detectImageBtn.addEventListener("click", async () => {
        if (!selectedImageFile) return;
        showLoading("Analyzing image...");
        const formData = new FormData();
        formData.append("file", selectedImageFile);

        try {
            const res = await fetch("/detect/image", { method: "POST", body: formData });
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            showImageResult(data.image);
            showDetections(data.detections);
            showToast(`Found ${data.count} object(s)!`, "success");
        } catch (err) {
            showToast("Detection failed: " + err.message, "error");
        } finally {
            hideLoading();
        }
    });

    // ── Video Upload ──
    setupDropZone(videoDropZone, videoInput, (file) => {
        if (!file.type.startsWith("video/")) {
            showToast("Please select a video file", "error");
            return;
        }
        selectedVideoFile = file;
        const url = URL.createObjectURL(file);
        previewVid.src = url;
        videoDropZone.style.display = "none";
        videoPreview.style.display = "block";
        detectVideoBtn.disabled = false;
        showToast("Video loaded! Click Process to analyze.", "success");
    });

    clearVideoBtn.addEventListener("click", () => {
        selectedVideoFile = null;
        videoDropZone.style.display = "block";
        videoPreview.style.display = "none";
        detectVideoBtn.disabled = true;
        clearResults();
    });

    detectVideoBtn.addEventListener("click", async () => {
        if (!selectedVideoFile) return;
        showLoading("Processing video frames... This may take a moment.");
        const formData = new FormData();
        formData.append("file", selectedVideoFile);

        try {
            const res = await fetch("/detect/video", { method: "POST", body: formData });
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            showVideoResult(data.video);
            showVideoSummary(data);
            showToast(`Processed ${data.frame_count} frames!`, "success");
        } catch (err) {
            showToast("Video processing failed: " + err.message, "error");
        } finally {
            hideLoading();
        }
    });

    // ── Live Camera ──
    cameraOverlay.addEventListener("click", startCamera);
    startCameraBtn.addEventListener("click", startCamera);
    stopCameraBtn.addEventListener("click", stopCamera);

    async function startCamera() {
        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({
                video: { width: 640, height: 480, facingMode: "environment" },
                audio: false,
            });
            cameraFeed.srcObject = cameraStream;
            cameraOverlay.classList.add("hidden");
            cameraStats.style.display = "flex";
            startCameraBtn.style.display = "none";
            stopCameraBtn.style.display = "flex";
            isDetecting = true;
            showToast("Camera started! Detection running...", "success");
            detectLoop();
        } catch (err) {
            showToast("Camera access denied or unavailable. Try HTTPS.", "error");
            console.error("Camera error:", err);
        }
    }

    function stopCamera() {
        isDetecting = false;
        if (detectLoopId) cancelAnimationFrame(detectLoopId);
        if (cameraStream) {
            cameraStream.getTracks().forEach((t) => t.stop());
            cameraStream = null;
        }
        cameraFeed.srcObject = null;
        cameraOverlay.classList.remove("hidden");
        cameraStats.style.display = "none";
        startCameraBtn.style.display = "flex";
        stopCameraBtn.style.display = "none";
        showToast("Camera stopped", "info");
    }

    let lastFrameTime = 0;
    let frameInterval = 50; // ~20 fps target to backend
    let pendingRequest = false;

    function detectLoop() {
        if (!isDetecting) return;

        const now = performance.now();
        if (now - lastFrameTime >= frameInterval && !pendingRequest) {
            lastFrameTime = now;
            sendFrame();
        }

        detectLoopId = requestAnimationFrame(detectLoop);
    }

    async function sendFrame() {
        if (!cameraStream || pendingRequest) return;
        pendingRequest = true;

        const canvas = cameraCanvas;
        canvas.width = 640;
        canvas.height = 480;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(cameraFeed, 0, 0, 640, 480);

        const dataUrl = canvas.toDataURL("image/jpeg", 0.5);

        try {
            const startTime = performance.now();
            const res = await fetch("/detect/frame", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ frame: dataUrl }),
            });
            const data = await res.json();
            const roundTrip = Math.round(performance.now() - startTime);

            if (!data.error) {
                // Show annotated frame in results
                resultImage.src = "data:image/jpeg;base64," + data.image;
                resultImage.style.display = "block";
                resultVideo.style.display = "none";
                emptyState.style.display = "none";

                // Update stats
                fpsValue.textContent = Math.round(1000 / roundTrip);
                inferenceValue.textContent = data.inference_ms + "ms";
                objectCount.textContent = data.count;

                // Update detection list
                showDetections(data.detections);
            }
        } catch (err) {
            console.error("Frame send error:", err);
        } finally {
            pendingRequest = false;
        }
    }

    // ── Results Display ──
    function showImageResult(b64) {
        resultImage.src = "data:image/jpeg;base64," + b64;
        resultImage.style.display = "block";
        resultVideo.style.display = "none";
        emptyState.style.display = "none";
    }

    function showVideoResult(b64) {
        const blob = base64ToBlob(b64, "video/mp4");
        resultVideo.src = URL.createObjectURL(blob);
        resultVideo.style.display = "block";
        resultImage.style.display = "none";
        emptyState.style.display = "none";
    }

    function showDetections(detections) {
        detectionList.innerHTML = "";
        resultsCount.style.display = detections.length ? "block" : "none";
        countValue.textContent = detections.length;

        detections.forEach((det, i) => {
            const card = document.createElement("div");
            card.className = "detection-card";
            card.style.animationDelay = `${i * 0.05}s`;

            const labelClass =
                det.label === "Drone" ? "drone" :
                det.label === "person" ? "person" : "other";

            card.innerHTML = `
                <div class="det-info">
                    <span class="det-label ${labelClass}">${det.label}</span>
                    <span class="det-conf">${det.confidence}%</span>
                </div>
                <div class="det-conf-bar">
                    <div class="det-conf-fill" style="width:${det.confidence}%"></div>
                </div>
            `;
            detectionList.appendChild(card);
        });
    }

    function showVideoSummary(data) {
        detectionList.innerHTML = "";
        const summary = document.createElement("div");
        summary.className = "video-summary";

        let labelHtml = "";
        for (const [label, count] of Object.entries(data.label_summary || {})) {
            labelHtml += `<div class="summary-item"><span class="key">${label}</span><span class="val">${count}</span></div>`;
        }

        summary.innerHTML = `
            <h4>Video Analysis Summary</h4>
            <div class="summary-grid">
                <div class="summary-item"><span class="key">Frames</span><span class="val">${data.frame_count}</span></div>
                <div class="summary-item"><span class="key">Total Detections</span><span class="val">${data.total_detections}</span></div>
                ${labelHtml}
            </div>
        `;
        detectionList.appendChild(summary);
        resultsCount.style.display = "block";
        countValue.textContent = data.total_detections;
    }

    function clearResults() {
        resultImage.style.display = "none";
        resultVideo.style.display = "none";
        emptyState.style.display = "block";
        detectionList.innerHTML = "";
        resultsCount.style.display = "none";
    }

    function showLoading(text) {
        loadingText.textContent = text || "Analyzing...";
        loadingOverlay.style.display = "flex";
    }
    function hideLoading() {
        loadingOverlay.style.display = "none";
    }

    // ── Helpers ──
    function base64ToBlob(b64, mime) {
        const byteChars = atob(b64);
        const byteArrays = [];
        for (let offset = 0; offset < byteChars.length; offset += 512) {
            const slice = byteChars.slice(offset, offset + 512);
            const byteNumbers = new Array(slice.length);
            for (let i = 0; i < slice.length; i++) {
                byteNumbers[i] = slice.charCodeAt(i);
            }
            byteArrays.push(new Uint8Array(byteNumbers));
        }
        return new Blob(byteArrays, { type: mime });
    }

    // ── IP Camera (Client-Side Approach) ──
    // Works on HF Spaces: browser fetches frames from phone directly,
    // sends them to server for YOLO detection (same as webcam tab).
    connectIpCamBtn.addEventListener("click", connectIpCam);
    disconnectIpCamBtn.addEventListener("click", disconnectIpCam);

    let ipCamCanvas = document.createElement("canvas");
    let ipCamImg = new Image();
    let ipCamMode = ""; // "client" or "server"
    let ipPendingRequest = false;

    async function connectIpCam() {
        const url = ipcamUrl.value.trim();
        if (!url) {
            showToast("Please enter the IP Webcam URL", "error");
            return;
        }

        showToast("Connecting to IP camera...", "info");
        connectIpCamBtn.disabled = true;

        // Try client-side approach first (works on HF Spaces)
        const shotUrl = buildShotUrl(url);
        const clientOk = await tryClientSideConnect(shotUrl);

        if (clientOk) {
            ipCamMode = "client";
            ipcamContainer.style.display = "block";
            connectIpCamBtn.style.display = "none";
            disconnectIpCamBtn.style.display = "flex";
            ipCamPolling = true;
            showToast("IP camera connected (client-side)! Detection running...", "success");
            pollIpCamClientSide(shotUrl);
        } else {
            // Fall back to server-side approach (works locally)
            try {
                const res = await fetch("/ipcam/start", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ url }),
                });
                const data = await res.json();
                if (data.error) throw new Error(data.error);

                ipCamMode = "server";
                ipcamContainer.style.display = "block";
                connectIpCamBtn.style.display = "none";
                disconnectIpCamBtn.style.display = "flex";
                ipCamPolling = true;
                showToast("IP camera connected! Detection running...", "success");
                pollIpCamServerSide();
            } catch (err) {
                showToast("Connection failed: " + err.message, "error");
            }
        }

        connectIpCamBtn.disabled = false;
    }

    /**
     * Build a /shot.jpg snapshot URL from the user's input.
     * IP Webcam exposes /shot.jpg for single JPEG snapshots.
     */
    function buildShotUrl(url) {
        try {
            const u = new URL(url);
            // Replace path with /shot.jpg (works for IP Webcam Android app)
            u.pathname = "/shot.jpg";
            return u.toString();
        } catch {
            // If URL parsing fails, try basic string manipulation
            const base = url.replace(/\/video\/?$/, "").replace(/\/shot\.jpg\/?$/, "").replace(/\/$/, "");
            return base + "/shot.jpg";
        }
    }

    /**
     * Test if the browser can directly fetch a snapshot from the phone.
     * This works when the browser and phone are on the same network.
     */
    async function tryClientSideConnect(shotUrl) {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 5000);
            const res = await fetch(shotUrl, {
                signal: controller.signal,
                mode: "cors",
            });
            clearTimeout(timeout);
            if (!res.ok) return false;
            const blob = await res.blob();
            return blob.size > 0 && blob.type.startsWith("image/");
        } catch {
            // CORS or network error — try loading via img tag as a last resort
            return await tryImgLoad(shotUrl);
        }
    }

    /**
     * Try loading the snapshot into an img tag (bypasses CORS for display).
     * Then test if we can draw it to canvas (needs CORS headers for pixel access).
     */
    function tryImgLoad(shotUrl) {
        return new Promise((resolve) => {
            const testImg = new Image();
            testImg.crossOrigin = "anonymous";
            const timeout = setTimeout(() => {
                testImg.onload = null;
                testImg.onerror = null;
                resolve(false);
            }, 5000);
            testImg.onload = () => {
                clearTimeout(timeout);
                // Test if canvas capture works
                try {
                    const c = document.createElement("canvas");
                    c.width = testImg.naturalWidth;
                    c.height = testImg.naturalHeight;
                    c.getContext("2d").drawImage(testImg, 0, 0);
                    c.toDataURL("image/jpeg", 0.5); // Throws if tainted
                    resolve(true);
                } catch {
                    resolve(false);
                }
            };
            testImg.onerror = () => {
                clearTimeout(timeout);
                resolve(false);
            };
            testImg.src = shotUrl + "?t=" + Date.now();
        });
    }

    /**
     * Client-side polling: fetch snapshot from phone, capture to canvas, send to server.
     */
    async function pollIpCamClientSide(shotUrl) {
        if (!ipCamPolling) return;
        if (ipPendingRequest) {
            ipCamPollId = setTimeout(() => pollIpCamClientSide(shotUrl), 30);
            return;
        }

        ipPendingRequest = true;

        try {
            // Fetch snapshot as blob
            const res = await fetch(shotUrl + "?t=" + Date.now(), { mode: "cors" });
            const blob = await res.blob();
            const bitmap = await createImageBitmap(blob);

            // Draw to canvas
            ipCamCanvas.width = 640;
            ipCamCanvas.height = 480;
            const ctx = ipCamCanvas.getContext("2d");
            ctx.drawImage(bitmap, 0, 0, 640, 480);
            bitmap.close();

            const dataUrl = ipCamCanvas.toDataURL("image/jpeg", 0.5);

            // Show raw feed preview
            ipcamFeed.src = dataUrl;

            // Send to server for YOLO detection
            const startTime = performance.now();
            const detectRes = await fetch("/detect/frame", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ frame: dataUrl }),
            });
            const data = await detectRes.json();
            const roundTrip = Math.round(performance.now() - startTime);

            if (!data.error) {
                resultImage.src = "data:image/jpeg;base64," + data.image;
                resultImage.style.display = "block";
                resultVideo.style.display = "none";
                emptyState.style.display = "none";

                ipFpsValue.textContent = Math.round(1000 / roundTrip);
                ipInferenceValue.textContent = data.inference_ms + "ms";
                ipObjectCount.textContent = data.count;
                showDetections(data.detections);
            }
        } catch (err) {
            console.error("IP cam client poll error:", err);
        } finally {
            ipPendingRequest = false;
        }

        if (ipCamPolling) {
            ipCamPollId = setTimeout(() => pollIpCamClientSide(shotUrl), 50);
        }
    }

    /**
     * Server-side polling: server captures frames from phone, returns processed results.
     */
    async function pollIpCamServerSide() {
        if (!ipCamPolling) return;

        try {
            const startTime = performance.now();
            const res = await fetch("/ipcam/frame");
            const data = await res.json();
            const roundTrip = Math.round(performance.now() - startTime);

            if (data.image) {
                ipcamFeed.src = "data:image/jpeg;base64," + data.image;
                resultImage.src = "data:image/jpeg;base64," + data.image;
                resultImage.style.display = "block";
                resultVideo.style.display = "none";
                emptyState.style.display = "none";

                ipFpsValue.textContent = Math.round(1000 / roundTrip);
                ipInferenceValue.textContent = data.inference_ms + "ms";
                ipObjectCount.textContent = data.count;
                showDetections(data.detections);
            }
        } catch (err) {
            console.error("IP cam server poll error:", err);
        }

        if (ipCamPolling) {
            ipCamPollId = setTimeout(pollIpCamServerSide, 50);
        }
    }

    async function disconnectIpCam() {
        ipCamPolling = false;
        ipPendingRequest = false;
        if (ipCamPollId) clearTimeout(ipCamPollId);
        if (ipCamMode === "server") {
            try { await fetch("/ipcam/stop", { method: "POST" }); } catch (e) {}
        }
        ipCamMode = "";
        ipcamContainer.style.display = "none";
        connectIpCamBtn.style.display = "flex";
        disconnectIpCamBtn.style.display = "none";
        showToast("IP camera disconnected", "info");
    }
})();
