export interface PreparedAttachment {
  attachmentName: string;
  attachmentMime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  attachmentDataUrl: string;
}

const MAX_DATA_URL_CHARS = 740000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read selected file.'));
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Unexpected file format.'));
      }
    };
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to decode image file.'));
    img.src = src;
  });
}

export async function prepareCustomerAttachment(file: File): Promise<PreparedAttachment> {
  const cleanName = (file.name || 'datasheet').trim().slice(0, 120);
  const lower = cleanName.toLowerCase();

  if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
    if (file.size > 530 * 1024) {
      throw new Error(
        'PDF file is too large (max ~520 KB / 1-2 pages). Please upload a smaller PDF or take a Photo/Screenshot of the datasheet.'
      );
    }
    const dataUrl = await readFileAsDataUrl(file);
    const normalized = dataUrl.startsWith('data:application/pdf;base64,')
      ? dataUrl
      : dataUrl.replace(/^data:[^;]*;base64,/, 'data:application/pdf;base64,');

    if (
      !normalized.startsWith('data:application/pdf;base64,') ||
      normalized.length > MAX_DATA_URL_CHARS
    ) {
      throw new Error(
        'PDF exceeds size limit for cloud delivery. Please upload a screenshot photo or shorter PDF.'
      );
    }
    return {
      attachmentName: cleanName.endsWith('.pdf') ? cleanName : `${cleanName}.pdf`,
      attachmentMime: 'application/pdf',
      attachmentDataUrl: normalized,
    };
  }

  if (
    file.type === 'image/jpeg' ||
    file.type === 'image/png' ||
    file.type === 'image/webp' ||
    /\.(jpe?g|png|webp)$/i.test(lower)
  ) {
    if (file.size > 12 * 1024 * 1024) {
      throw new Error('Image file is larger than 12 MB.');
    }
    const rawUrl = await readFileAsDataUrl(file);
    const img = await loadImageElement(rawUrl);

    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas compression is unavailable in this browser.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let compressed = canvas.toDataURL('image/jpeg', 0.8);
    if (compressed.length > MAX_DATA_URL_CHARS) {
      compressed = canvas.toDataURL('image/jpeg', 0.6);
    }
    if (compressed.length > MAX_DATA_URL_CHARS) {
      throw new Error('Compressed image is still too large. Please crop closer to the specs.');
    }

    return {
      attachmentName: cleanName,
      attachmentMime: 'image/jpeg',
      attachmentDataUrl: compressed,
    };
  }

  throw new Error('Supported files: Photo (JPG, PNG, WebP) or Datasheet PDF.');
}
