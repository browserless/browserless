export interface UploadFileInput {
  name?: string;
  content: string;
  mimeType?: string;
}

export type UploadFilesResult = { ok: boolean; error?: string };

// File-transfer ceiling (MB) for uploadFile (total) and fileDownloaded
// (per-file). The hard cap is enforced because bytes ship base64 over the WS.
export const DEFAULT_FILE_TRANSFER_MB = 50;
export const MAX_FILE_TRANSFER_MB = 50;

// Resolve the ceiling (bytes): header → config default → 50MB, clamped to
// [1MB, MAX_FILE_TRANSFER_MB]. Non-numeric/non-positive falls back to default.
export const resolveMaxFileTransferBytes = (
  headerValue?: string | string[],
  configBytes?: number,
): number => {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const headerMb = raw !== undefined ? Number(raw) : NaN;
  const configMb =
    configBytes !== undefined
      ? configBytes / (1024 * 1024)
      : DEFAULT_FILE_TRANSFER_MB;
  const mb = Number.isFinite(headerMb) && headerMb > 0 ? headerMb : configMb;
  const clamped = Math.min(Math.max(mb, 1), MAX_FILE_TRANSFER_MB);
  return Math.floor(clamped * 1024 * 1024);
};

const MIME_BY_EXTENSION: Record<string, string> = {
  bin: 'application/octet-stream',
  csv: 'text/csv',
  gif: 'image/gif',
  htm: 'text/html',
  html: 'text/html',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  json: 'application/json',
  pdf: 'application/pdf',
  png: 'image/png',
  svg: 'image/svg+xml',
  txt: 'text/plain',
  webp: 'image/webp',
  xml: 'application/xml',
  zip: 'application/zip',
};

export const inferMimeType = (name?: string): string => {
  const ext = name?.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXTENSION[ext] ?? 'application/octet-stream';
};

// This function is serialized into the target page; keep it self-contained.
export const attachFiles = function (
  this: HTMLInputElement,
  files: UploadFileInput[],
  source: 'selector' | 'picker',
): UploadFilesResult {
  try {
    // Detached inputs are valid: sites commonly create one only for input.click().
    if (
      this.tagName !== 'INPUT' ||
      this.type !== 'file' ||
      (this.disabled && source === 'picker')
    ) {
      return { ok: false, error: 'InvalidTarget' };
    }
    if (source === 'picker' && this.webkitdirectory) {
      return { ok: false, error: 'DirectoryPickerUnsupported' };
    }

    const contentToUint8Array = (content: string) => {
      const binary = atob(content);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    };

    const dataTransfer = new DataTransfer();
    files.forEach((f) => {
      const file = new File(
        [contentToUint8Array(f.content)],
        f.name ?? 'file',
        {
          type: f.mimeType ?? '',
        },
      );
      dataTransfer.items.add(file);
    });
    this.files = dataTransfer.files;
    this.dispatchEvent(
      new Event('input', { bubbles: true, composed: source === 'picker' }),
    );
    this.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
};

export const uploadFiles = (
  selector: string,
  files: UploadFileInput[],
  attach = attachFiles,
): UploadFilesResult => {
  try {
    const input = document.querySelector(selector) as HTMLInputElement | null;
    return input
      ? // Preserve the existing selector API's behavior for disabled inputs.
        attach.call(input, files, 'selector')
      : { ok: false, error: 'SelectorNotFound' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
};

// Pass the core explicitly: production minification renames module bindings.
export const uploadFilesIIFE = (
  selector: string,
  files: UploadFileInput[],
): string =>
  `(${uploadFiles.toString()})(${JSON.stringify(selector)}, ${JSON.stringify(files)}, ${attachFiles.toString()})`;
