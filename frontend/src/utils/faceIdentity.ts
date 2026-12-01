export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

// Key facial landmark indices from MediaPipe 478-point FaceLandmarker
const KEY_INDICES = [
  33,  // left eye outer
  133, // left eye inner
  362, // right eye inner
  263, // right eye outer
  1,   // nose tip
  168, // nose bridge
  61,  // mouth left
  291, // mouth right
  13,  // upper lip
  14,  // lower lip
  152, // chin
  234, // left cheek/jaw
  454, // right cheek/jaw
  70,  // left brow outer
  300, // right brow outer
];

function dist2D(a: LandmarkPoint, b: LandmarkPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Extracts a scale- and translation-invariant facial geometry signature
 * from MediaPipe FaceLandmarker landmarks.
 * Note: This is a best-effort local continuity check, not forensic biometrics.
 */
export function extractFaceSignature(landmarks: LandmarkPoint[]): number[] | null {
  if (!landmarks || landmarks.length < 468) return null;

  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  const interOcular = dist2D(leftEye, rightEye);
  if (interOcular < 0.01) return null;

  const points = KEY_INDICES.map((idx) => landmarks[idx]);
  const signature: number[] = [];

  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      signature.push(dist2D(points[i], points[j]) / interOcular);
    }
  }

  // Normalize vector to unit length for cosine similarity
  const norm = Math.sqrt(signature.reduce((sum, v) => sum + v * v, 0));
  if (norm === 0) return null;
  return signature.map((v) => v / norm);
}

/**
 * Returns cosine similarity in [0, 1] between two normalized face signatures.
 */
export function compareFaceSignatures(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
  }
  return Math.max(0, Math.min(1, dot));
}

export function saveReferenceSignature(sessionId: string, sig: number[]): void {
  sessionStorage.setItem(`privchat_face_sig_${sessionId}`, JSON.stringify(sig));
}

export function loadReferenceSignature(sessionId: string): number[] | null {
  try {
    const raw = sessionStorage.getItem(`privchat_face_sig_${sessionId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
