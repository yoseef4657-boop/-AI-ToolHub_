export interface CompressedChatImage {
  dataUrl: string;
  base64: string;
  mimeType: string;
  name: string;
}

const ALLOWED_OUT_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Compresses an uploaded/pasted image client-side so chat payloads and previews
 * stay fast on mobile networks and within storage limits.
 */
export function compressImageFile(file: File, maxDim = 1024, quality = 0.82): Promise<CompressedChatImage> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('يرجى اختيار ملف صورة صالح (JPG أو PNG أو WebP).'));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error('حجم الصورة كبير جداً (الحد الأقصى 15 ميجابايت).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّر قراءة الصورة.'));
    reader.onload = () => {
      const srcUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!srcUrl) {
        reject(new Error('تعذّر قراءة الصورة.'));
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('تعذّر فتح ملف الصورة.'));
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذّر تجهيز الصورة للرفع.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        const outMime =
          ALLOWED_OUT_MIMES.has(file.type) && file.type === 'image/png' && file.size < 450 * 1024
            ? 'image/png'
            : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outMime, outMime === 'image/jpeg' ? quality : undefined);
        const commaIdx = dataUrl.indexOf(',');
        const base64 = commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : '';
        if (!base64) {
          reject(new Error('تعذّر ضغط الصورة.'));
          return;
        }

        resolve({
          dataUrl,
          base64,
          mimeType: outMime,
          name: file.name || 'image.jpg',
        });
      };
      img.src = srcUrl;
    };
    reader.readAsDataURL(file);
  });
}
