import { useEffect, useRef, useState, useCallback } from 'react';
import {
  FaceDetector,
  FaceLandmarker,
  FilesetResolver,
} from '@mediapipe/tasks-vision';
import {
  compareFaceSignatures,
  extractFaceSignature,
} from '../utils/faceIdentity';

export interface FaceDetectionState {
  modelReady: boolean;
  modelError: string | null;
  faceCount: number;
  centered: boolean;
  livenessProgress: number;
  livenessPassed: boolean;
  identitySimilarity: number | null;
  identityMismatchStreak: number;
}

const IDENTITY_SIMILARITY_THRESHOLD = 0.94;

export function useFaceDetection(
  videoRef: React.RefObject<HTMLVideoElement | null>,
  active: boolean,
  referenceSignature?: number[] | null
) {
  const detectorRef = useRef<FaceDetector | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const latestSignatureRef = useRef<number[] | null>(null);
  const mismatchStreakRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const lastBoxRef = useRef<{ x: number; y: number } | null>(null);
  const motionFramesRef = useRef<number>(0);
  const stableFramesRef = useRef<number>(0);

  const [state, setState] = useState<FaceDetectionState>({
    modelReady: false,
    modelError: null,
    faceCount: 0,
    centered: false,
    livenessProgress: 0,
    livenessPassed: false,
    identitySimilarity: null,
    identityMismatchStreak: 0,
  });

  useEffect(() => {
    let cancelled = false;

    async function initModels() {
      const wasmUrl =
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm';

      const tryInit = async (delegate: 'GPU' | 'CPU') => {
        const vision = await FilesetResolver.forVisionTasks(wasmUrl);
        const [detector, landmarker] = await Promise.all([
          FaceDetector.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
              delegate,
            },
            runningMode: 'VIDEO',
            minDetectionConfidence: 0.55,
          }),
          FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
              delegate,
            },
            runningMode: 'VIDEO',
            numFaces: 2,
          }).catch(() => null),
        ]);
        return { detector, landmarker };
      };

      try {
        let models;
        try {
          models = await tryInit('GPU');
        } catch {
          models = await tryInit('CPU');
        }

        if (!cancelled) {
          detectorRef.current = models.detector;
          landmarkerRef.current = models.landmarker;
          setState((s) => ({ ...s, modelReady: true, modelError: null }));
        } else {
          models.detector.close();
          models.landmarker?.close();
        }
      } catch (err) {
        if (!cancelled) {
          setState((s) => ({
            ...s,
            modelReady: false,
            modelError:
              err instanceof Error
                ? err.message
                : 'Failed to load local face detection model',
          }));
        }
      }
    }

    if (active && !detectorRef.current) {
      initModels();
    }

    return () => {
      cancelled = true;
    };
  }, [active]);

  useEffect(() => {
    return () => {
      detectorRef.current?.close();
      detectorRef.current = null;
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
    };
  }, []);

  const resetLiveness = useCallback(() => {
    motionFramesRef.current = 0;
    stableFramesRef.current = 0;
    mismatchStreakRef.current = 0;
    lastBoxRef.current = null;
    setState((s) => ({
      ...s,
      livenessProgress: 0,
      livenessPassed: false,
      identityMismatchStreak: 0,
    }));
  }, []);

  const getLatestSignature = useCallback(() => {
    return latestSignatureRef.current;
  }, []);

  useEffect(() => {
    if (!active || !state.modelReady) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    let lastTimestamp = -1;
    let lastLandmarkCheck = 0;
    let lastUiUpdate = 0;

    const detectLoop = () => {
      const video = videoRef.current;
      const detector = detectorRef.current;
      const landmarker = landmarkerRef.current;

      if (video && detector && video.readyState >= 2 && video.videoWidth > 0) {
        const now = performance.now();
        if (now - lastTimestamp >= 120) {
          lastTimestamp = now;
          try {
            const result = detector.detectForVideo(video, now);
            const detections = result.detections || [];
            const faceCount = detections.length;

            let centered = false;
            let similarity: number | null = null;

            if (faceCount === 1 && detections[0].boundingBox) {
              const box = detections[0].boundingBox;
              const cx = (box.originX + box.width / 2) / video.videoWidth;
              const cy = (box.originY + box.height / 2) / video.videoHeight;
              centered = cx > 0.25 && cx < 0.75 && cy > 0.2 && cy < 0.8;

              if (lastBoxRef.current) {
                const dx = Math.abs(cx - lastBoxRef.current.x);
                const dy = Math.abs(cy - lastBoxRef.current.y);
                if (dx > 0.002 || dy > 0.002) {
                  motionFramesRef.current = Math.min(motionFramesRef.current + 1, 10);
                }
              }
              lastBoxRef.current = { x: cx, y: cy };
              stableFramesRef.current = Math.min(stableFramesRef.current + 1, 15);

              // Run FaceLandmarker periodically (~500ms) for identity continuity
              if (landmarker && now - lastLandmarkCheck >= 500) {
                lastLandmarkCheck = now;
                const lmResult = landmarker.detectForVideo(video, now);
                const faces = lmResult.faceLandmarks || [];
                if (faces.length === 1) {
                  const sig = extractFaceSignature(faces[0]);
                  if (sig) {
                    latestSignatureRef.current = sig;
                    if (referenceSignature && referenceSignature.length > 0) {
                      similarity = compareFaceSignatures(referenceSignature, sig);
                      if (similarity < IDENTITY_SIMILARITY_THRESHOLD) {
                        mismatchStreakRef.current += 1;
                      } else {
                        mismatchStreakRef.current = 0;
                      }
                    }
                  }
                }
              }
            } else if (faceCount !== 1) {
              stableFramesRef.current = Math.max(0, stableFramesRef.current - 2);
            }

            const progress = Math.min(
              100,
              Math.round(
                (stableFramesRef.current / 12) * 70 +
                  (motionFramesRef.current / 3) * 30
              )
            );
            const livenessPassed = progress >= 100 && faceCount === 1;

            if (now - lastUiUpdate >= 180) {
              lastUiUpdate = now;
              setState((prev) => ({
                ...prev,
                faceCount,
                centered,
                livenessProgress: prev.livenessPassed ? 100 : progress,
                livenessPassed: prev.livenessPassed || livenessPassed,
                identitySimilarity:
                  similarity !== null ? similarity : prev.identitySimilarity,
                identityMismatchStreak: mismatchStreakRef.current,
              }));
            }
          } catch {
            // ignore transient frame error
          }
        }
      }

      rafRef.current = requestAnimationFrame(detectLoop);
    };

    rafRef.current = requestAnimationFrame(detectLoop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [active, state.modelReady, videoRef, referenceSignature]);

  return { ...state, resetLiveness, getLatestSignature };
}
