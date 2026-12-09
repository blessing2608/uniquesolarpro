export async function compressLogoFile(file: File): Promise<string> {
  const maxBytes = 200_000;

  if (file.type === 'image/svg+xml') {
    const text = await file.text();
    const encoded = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(text)))}`;
    if (encoded.length > maxBytes) {
      throw new Error('SVG logo is too large (max ~150KB).');
    }
    return encoded;
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxDim = 240;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        const webpUrl = canvas.toDataURL('image/webp', 0.88);
        if (webpUrl.length <= maxBytes && webpUrl.startsWith('data:image/webp')) {
          resolve(webpUrl);
          return;
        }
        const pngUrl = canvas.toDataURL('image/png');
        if (pngUrl.length <= maxBytes) {
          resolve(pngUrl);
          return;
        }
        const jpgUrl = canvas.toDataURL('image/jpeg', 0.82);
        if (jpgUrl.length <= maxBytes) {
          resolve(jpgUrl);
          return;
        }
        reject(new Error('Compressed logo still exceeds 200KB limit. Use a simpler logo image.'));
      };
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  });
}
