export type HandGestureState = 'off' | 'initializing' | 'open_palm' | 'closed_fist' | 'tracking' | 'fallback';

export interface HandTrackingCallbacks {
  onRequestMorph: (targetMorph: number) => void;
  onWaveOrbitDelta: (deltaRadians: number) => void;
  onStatusChange?: (state: HandGestureState, message: string) => void;
}

export interface HandTrackingController {
  isEnabled: () => boolean;
  getState: () => HandGestureState;
  toggle: () => Promise<boolean>;
  stop: () => void;
}

/**
 * Optional MediaPipe Hands Webcam Gesture Controller with seamless zero-error fallback:
 * - Open Palm (张手) -> Disperse into Galactic Spiral Nebula (morph = 1)
 * - Closed Fist (握拳) -> Gather back into Botanical Nordmann Fir (morph = 0)
 * - Horizontal Wave (挥手) -> Smoothly orbit camera azimuth
 * Gracefully falls back to mouse/touch controls when no camera exists, permission is denied, or offline.
 */
export function createHandTrackingController(
  callbacks: HandTrackingCallbacks
): HandTrackingController {
  let state: HandGestureState = 'off';
  let active = false;
  let stream: MediaStream | null = null;
  let videoEl: HTMLVideoElement | null = null;
  let rafId = 0;
  let lastWristX: number | null = null;
  let landmarker: {
    detectForVideo: (
      video: HTMLVideoElement,
      timestamp: number
    ) => { landmarks?: { x: number; y: number; z: number }[][] };
    close?: () => void;
  } | null = null;

  const setStatus = (next: HandGestureState, msg: string) => {
    state = next;
    callbacks.onStatusChange?.(next, msg);
  };

  const stop = () => {
    active = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    if (videoEl) {
      videoEl.pause();
      videoEl.srcObject = null;
      videoEl.remove();
      videoEl = null;
    }
    if (landmarker?.close) {
      try {
        landmarker.close();
      } catch {
        // ignore
      }
    }
    landmarker = null;
    lastWristX = null;
    setStatus('off', '键鼠 / 触控交互中');
  };

  const processLoop = () => {
    if (!active || !videoEl || !landmarker) return;
    rafId = requestAnimationFrame(processLoop);

    if (videoEl.readyState < 2) return;

    try {
      const res = landmarker.detectForVideo(videoEl, performance.now());
      const hand = res.landmarks?.[0];
      if (!hand || hand.length < 21) {
        lastWristX = null;
        return;
      }

      const wrist = hand[0];
      const middleMcp = hand[9];
      const palmSpan = Math.max(
        0.04,
        Math.hypot(middleMcp.x - wrist.x, middleMcp.y - wrist.y)
      );

      // Average finger tip extension normalized by palm span
      const tipIndices = [4, 8, 12, 16, 20];
      let tipDistSum = 0;
      for (const ti of tipIndices) {
        tipDistSum += Math.hypot(hand[ti].x - wrist.x, hand[ti].y - wrist.y);
      }
      const extensionRatio = tipDistSum / (tipIndices.length * palmSpan);

      if (extensionRatio > 1.72) {
        if (state !== 'open_palm') {
          setStatus('open_palm', '手势：张手 · 星云散开');
        }
        callbacks.onRequestMorph(1.0);
      } else if (extensionRatio < 1.18) {
        if (state !== 'closed_fist') {
          setStatus('closed_fist', '手势：握拳 · 冷杉聚合');
        }
        callbacks.onRequestMorph(0.0);
      } else if (state !== 'tracking') {
        setStatus('tracking', '手势：挥手旋转视角');
      }

      // Horizontal hand wave rotates camera orbit smoothly
      if (lastWristX !== null) {
        const dx = wrist.x - lastWristX;
        if (Math.abs(dx) > 0.004 && Math.abs(dx) < 0.18) {
          callbacks.onWaveOrbitDelta(-dx * 3.8);
        }
      }
      lastWristX = wrist.x;
    } catch {
      // Keep running smoothly on transient frame errors
    }
  };

  const toggle = async (): Promise<boolean> => {
    if (active) {
      stop();
      return false;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setStatus('fallback', '当前环境无摄像头，已自动回退至鼠标/触控交互');
      return false;
    }

    setStatus('initializing', '正在请求摄像头与手势引擎…');

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
        audio: false,
      });

      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
      );
      landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
        },
        numHands: 1,
        runningMode: 'VIDEO',
      });

      videoEl = document.createElement('video');
      videoEl.autoplay = true;
      videoEl.playsInline = true;
      videoEl.muted = true;
      videoEl.style.position = 'fixed';
      videoEl.style.width = '1px';
      videoEl.style.height = '1px';
      videoEl.style.opacity = '0';
      videoEl.style.pointerEvents = 'none';
      videoEl.srcObject = stream;
      document.body.appendChild(videoEl);
      await videoEl.play();

      active = true;
      setStatus('tracking', 'AI 手势已激活：张手散星云 / 握拳聚树 / 挥手旋转');
      rafId = requestAnimationFrame(processLoop);
      return true;
    } catch {
      // Cleanly release any partially acquired stream and fall back without console errors!
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      if (videoEl) {
        videoEl.remove();
        videoEl = null;
      }
      active = false;
      setStatus('fallback', '未授权或未检测到摄像头，已无缝回退至键鼠/触控交互');
      return false;
    }
  };

  return {
    isEnabled: () => active,
    getState: () => state,
    toggle,
    stop,
  };
}
