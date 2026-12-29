// Crop arithmetic for the product (model photo) crop: open on the whole picture, then draw only the part inside the image (pure, node tests).

export interface CropArea {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** The type to write a cropped photo again in when the browser wrote something other than WebP (iPad Safari writes PNG): JPEG for product photos, none for avatars. */
export function fallbackType(product: boolean, producedType: string): 'image/jpeg' | null {
    return product && producedType !== 'image/webp' ? 'image/jpeg' : null;
}

/** File name matching the image type the browser actually produced. */
export function photoFileName(type: string): string {
    if (type === 'image/jpeg') return 'photo.jpg';
    if (type === 'image/png') return 'photo.png';
    return 'photo.webp';
}

/** Zoom at which the whole picture, shown at `media` size, fits inside a square frame of `frame` pixels. */
export function fitWholeZoom(media: { width: number; height: number }, frame: number): number {
    return Math.min(frame / media.width, frame / media.height);
}

/**
 * The part of `crop` (image pixels, may reach past the edges) that lies on the image, and where it lands
 * on an `out`×`out` canvas; null when the crop misses the image entirely.
 */
export function clipToImage(
    crop: CropArea,
    image: { width: number; height: number },
    out: number,
): { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number } | null {
    const sx = Math.max(0, crop.x);
    const sy = Math.max(0, crop.y);
    const ex = Math.min(image.width, crop.x + crop.width);
    const ey = Math.min(image.height, crop.y + crop.height);
    if (ex <= sx || ey <= sy) return null;

    return {
        sx,
        sy,
        sw: ex - sx,
        sh: ey - sy,
        dx: ((sx - crop.x) * out) / crop.width,
        dy: ((sy - crop.y) * out) / crop.height,
        dw: ((ex - sx) * out) / crop.width,
        dh: ((ey - sy) * out) / crop.height,
    };
}

/** How far the picture zooms in, as a multiple of its smallest zoom. */
export const MAX_ZOOM_RATIO = 3;

/** Keep a zoom between the smallest one and `MAX_ZOOM_RATIO` times it; a rounding error away from a limit counts as the limit. */
export function clampZoom(zoom: number, min: number): number {
    const max = min * MAX_ZOOM_RATIO;
    const tolerance = min * 1e-6;
    if (zoom <= min + tolerance) return min;
    if (zoom >= max - tolerance) return max;
    return zoom;
}

/** The zoom after `elapsed` ms of easing towards `target`; lands exactly on it once the gap is too small to see. */
export function easeZoom(zoom: number, target: number, elapsed: number): number {
    const next = target + (zoom - target) * Math.exp(-elapsed / 70);
    return Math.abs(next - target) < target * 0.001 ? target : next;
}

/** The zoom a wheel event asks for: about 10% per mouse notch, and finer for a trackpad's small steps. */
export function wheelZoom(zoom: number, e: { deltaY: number; deltaMode: number; ctrlKey: boolean }): number {
    // Firefox reports lines (mode 1) instead of pixels
    const pixels = e.deltaMode === 0 ? e.deltaY : e.deltaY * 33;
    // A trackpad pinch arrives as ctrl + wheel with much smaller steps
    const speed = e.ctrlKey && Math.abs(pixels) < 50 ? 0.01 : 0.001;
    return zoom * Math.exp(-pixels * speed);
}

/** Picture position that keeps the spot under `anchor` (from the frame's centre) in place while the zoom changes. */
export function cropAroundPoint(
    crop: { x: number; y: number },
    from: number,
    to: number,
    anchor: { x: number; y: number },
): { x: number; y: number } {
    const ratio = to / from;
    return {
        x: anchor.x + (crop.x - anchor.x) * ratio,
        y: anchor.y + (crop.y - anchor.y) * ratio,
    };
}
