import { PHOTO_MAX_SIDE, PHOTO_TARGET_BYTES } from './rules';

/**
 * Verkleinert ein Foto auf höchstens 1.600 px und etwa 300 KB (JPEG).
 * Das Neuzeichnen auf ein Canvas entfernt alle EXIF-Daten, also auch GPS und Kamera.
 */
export function shrinkPhoto(file: Blob, maxSide = PHOTO_MAX_SIDE, target = PHOTO_TARGET_BYTES): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      const attempt = (q: number) =>
        canvas.toBlob((b) => {
          if (!b) return reject(new Error('Das Foto konnte nicht verarbeitet werden.'));
          if (b.size > target && q > 0.5) attempt(q - 0.1);
          else resolve(b);
        }, 'image/jpeg', q);
      attempt(0.82);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Dieses Bild können wir nicht lesen. Versuch ein anderes Foto.'));
    };
    img.src = url;
  });
}
