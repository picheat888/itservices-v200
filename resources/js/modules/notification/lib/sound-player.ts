// The bell's sound in the page: four recorded files and fifteen recipes synthesised from the approved mockup.
// Silent until the reader's first tap or key press, since browsers only let audio start after one.

export const SOUND_KEYS = [
    'pluck',
    'ping',
    'double',
    'knock',
    'chime',
    'ding',
    'bell',
    'pop',
    'two_note',
    'glass',
    'marimba',
    'bubble',
    'blip',
    'tri_tone',
    'rise',
    'fall',
    'soft',
    'click',
    'harp',
] as const;

export type SoundKey = (typeof SOUND_KEYS)[number];

export const DEFAULT_SOUND: SoundKey = 'pluck';

const FILE_KEYS: ReadonlySet<string> = new Set<SoundKey>(['pluck', 'ping', 'double', 'knock']);

const SOUND_NAMES: Record<SoundKey, string> = {
    pluck: 'Pluck',
    ping: 'Ping',
    double: 'Double',
    knock: 'Knock',
    chime: 'Chime',
    ding: 'Ding',
    bell: 'Bell',
    pop: 'Pop',
    two_note: 'Two-note',
    glass: 'Glass',
    marimba: 'Marimba',
    bubble: 'Bubble',
    blip: 'Blip',
    tri_tone: 'Tri-tone',
    rise: 'Rise',
    fall: 'Fall',
    soft: 'Soft',
    click: 'Click',
    harp: 'Harp',
};

export function isSoundKey(key: string): key is SoundKey {
    return (SOUND_KEYS as readonly string[]).includes(key);
}

/** The sound's display name; never translated. */
export function soundName(key: string): string {
    return isSoundKey(key) ? SOUND_NAMES[key] : key;
}

// d delay s, f Hz, l length s, g gain, w wave, fm [ratio, index], a attack s, cut low-pass Hz, glide Hz, detune cents
interface Note {
    d: number;
    f: number;
    l: number;
    g: number;
    w?: OscillatorType;
    fm?: [number, number];
    a?: number;
    cut?: number;
    glide?: number;
    detune?: number;
}

const RECIPES: Record<string, Note[]> = {
    chime: [
        { d: 0, f: 1046.5, l: 0.9, g: 0.22, fm: [3.5, 1.2] },
        { d: 0.09, f: 1568, l: 0.8, g: 0.14, fm: [3.5, 0.8] },
    ],
    ding: [{ d: 0, f: 1318.5, l: 0.45, g: 0.24, fm: [2, 0.6], cut: 5000 }],
    bell: [{ d: 0, f: 880, l: 1.1, g: 0.2, fm: [1.4, 2.2], cut: 4500 }],
    pop: [{ d: 0, f: 900, l: 0.12, g: 0.3, glide: 300, cut: 2500 }],
    two_note: [
        { d: 0, f: 784, l: 0.32, g: 0.2, detune: -4 },
        { d: 0, f: 784, l: 0.32, g: 0.1, detune: 6 },
        { d: 0.13, f: 1046.5, l: 0.5, g: 0.2, detune: -4 },
        { d: 0.13, f: 1046.5, l: 0.5, g: 0.1, detune: 6 },
    ],
    glass: [
        { d: 0, f: 2093, l: 0.6, g: 0.14, fm: [7, 0.9] },
        { d: 0.06, f: 3136, l: 0.45, g: 0.07, fm: [7, 0.5] },
    ],
    marimba: [
        { d: 0, f: 523.3, l: 0.4, g: 0.3, fm: [4, 2.5], cut: 3500 },
        { d: 0.1, f: 784, l: 0.4, g: 0.22, fm: [4, 2.5], cut: 3500 },
    ],
    bubble: [
        { d: 0, f: 420, l: 0.11, g: 0.24, glide: 1200, cut: 3000 },
        { d: 0.1, f: 520, l: 0.12, g: 0.22, glide: 1500, cut: 3000 },
    ],
    blip: [{ d: 0, f: 1320, l: 0.09, g: 0.2, w: 'triangle', cut: 3000 }],
    tri_tone: [
        { d: 0, f: 659.3, l: 0.25, g: 0.18, fm: [2, 0.4] },
        { d: 0.1, f: 784, l: 0.25, g: 0.18, fm: [2, 0.4] },
        { d: 0.2, f: 1046.5, l: 0.5, g: 0.2, fm: [2, 0.4] },
    ],
    rise: [
        { d: 0, f: 880, l: 0.25, g: 0.2, w: 'triangle', cut: 2800 },
        { d: 0.12, f: 1318.5, l: 0.45, g: 0.2, w: 'triangle', cut: 2800 },
    ],
    fall: [
        { d: 0, f: 1318.5, l: 0.25, g: 0.2, w: 'triangle', cut: 2800 },
        { d: 0.12, f: 880, l: 0.5, g: 0.2, w: 'triangle', cut: 2800 },
    ],
    soft: [
        { d: 0, f: 659.3, l: 0.8, g: 0.14, a: 0.05, cut: 2000 },
        { d: 0, f: 661.5, l: 0.8, g: 0.1, a: 0.05, cut: 2000 },
    ],
    click: [
        { d: 0, f: 2400, l: 0.03, g: 0.18, w: 'triangle', cut: 5000 },
        { d: 0.045, f: 1700, l: 0.035, g: 0.15, w: 'triangle', cut: 5000 },
    ],
    harp: [
        { d: 0, f: 523.3, l: 0.6, g: 0.13, w: 'triangle', cut: 3000 },
        { d: 0.06, f: 659.3, l: 0.6, g: 0.13, w: 'triangle', cut: 3000 },
        { d: 0.12, f: 784, l: 0.6, g: 0.13, w: 'triangle', cut: 3000 },
        { d: 0.18, f: 1046.5, l: 0.7, g: 0.14, w: 'triangle', cut: 3000 },
    ],
};

const GESTURES = ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const;

/** How long the master chain's echo keeps ringing after the last note. */
const ECHO_TAIL_S = 0.4;

/** Upper bound for a recorded file once it plays, in case its ended event never arrives; past it the file is stopped. */
const FILE_MAX_MS = 4000;

/** How long a recorded file may take to load and start; past it the file is stopped and its wait ends. */
const FILE_LOAD_MAX_MS = 8000;

let unlocked = false;
let listening = false;
let audioPrimed = false;
let sharedCtx: AudioContext | null = null;
let out: GainNode | null = null;
let audio: HTMLAudioElement | null = null;
let endFile: (() => void) | null = null;

function audioContextClass(): typeof AudioContext | undefined {
    const w = window as Window & { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    return w.AudioContext ?? w.webkitAudioContext;
}

function context(): AudioContext | null {
    if (sharedCtx) return sharedCtx;
    const Ctx = audioContextClass();
    if (!Ctx) return null;
    sharedCtx = new Ctx();
    return sharedCtx;
}

function resume(ctx: AudioContext): Promise<void> {
    return ctx.state === 'suspended' ? ctx.resume().catch(() => undefined) : Promise.resolve();
}

// Master chain: soft compressor plus a short filtered echo for an airy tail
function bus(ctx: AudioContext): GainNode {
    if (out) return out;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    const master = ctx.createGain();
    master.gain.value = 0.9;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.13;
    const fb = ctx.createGain();
    fb.gain.value = 0.22;
    const tint = ctx.createBiquadFilter();
    tint.type = 'lowpass';
    tint.frequency.value = 3200;
    const wet = ctx.createGain();
    wet.gain.value = 0.18;
    master.connect(comp);
    master.connect(delay);
    delay.connect(tint);
    tint.connect(fb);
    fb.connect(delay);
    tint.connect(wet);
    wet.connect(comp);
    comp.connect(ctx.destination);
    out = master;
    return master;
}

// One voice: optional FM bell timbre, soft attack, gentle low-pass, exponential tail
function voice(ctx: AudioContext, at: number, n: Note): void {
    const output = bus(ctx);
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = n.cut || 6000;
    lp.Q.value = 0.4;
    osc.type = n.w || 'sine';
    osc.frequency.setValueAtTime(n.f, at);
    if (n.glide) osc.frequency.exponentialRampToValueAtTime(n.glide, at + n.l * 0.7);
    if (n.detune) osc.detune.value = n.detune;
    if (n.fm) {
        const mod = ctx.createOscillator();
        const depth = ctx.createGain();
        mod.frequency.value = n.f * n.fm[0];
        depth.gain.setValueAtTime(n.f * n.fm[1], at);
        depth.gain.exponentialRampToValueAtTime(1, at + n.l);
        mod.connect(depth).connect(osc.frequency);
        mod.start(at);
        mod.stop(at + n.l + 0.05);
    }
    const attack = n.a || 0.006;
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(n.g, at + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + n.l);
    osc.connect(lp).connect(amp).connect(output);
    osc.start(at);
    osc.stop(at + n.l + 0.05);
}

/** A synthesised sound's length in ms: its last note's end plus the echo tail. */
export function recipeLengthMs(key: string): number {
    const notes = RECIPES[key] || RECIPES.chime;
    const lastEnd = Math.max(...notes.map((n) => n.d + n.l));
    return Math.round((0.02 + lastEnd + ECHO_TAIL_S) * 1000);
}

function playRecipe(key: string, onEnd: () => void): void {
    // A file still loading or playing stops, so it never sounds over this one
    if (endFile) {
        endFile();
        audio?.pause();
    }
    const ctx = context();
    if (!ctx) {
        onEnd();
        return;
    }
    void resume(ctx);
    const t = ctx.currentTime + 0.02;
    const notes = RECIPES[key] || RECIPES.chime;
    notes.forEach((n) => voice(ctx, t + n.d, n));
    window.setTimeout(onEnd, recipeLengthMs(key));
}

// One audio element plays the files, so a new file ends the previous one's wait
function playFile(key: string, onEnd: () => void): void {
    audio ??= new Audio();
    endFile?.();
    const el = audio;
    let finished = false;
    let timer = 0;
    const done = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        el.removeEventListener('ended', done);
        el.removeEventListener('error', done);
        if (endFile === done) endFile = null;
        onEnd();
    };
    // A file still loading or playing when its guard ends is stopped, so it never sounds after the bars
    const giveUp = () => {
        if (finished) return;
        el.pause();
        done();
    };
    // The load guard gives way to the length cap once the file starts playing
    const started = () => {
        if (finished) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(giveUp, FILE_MAX_MS);
    };
    timer = window.setTimeout(giveUp, FILE_LOAD_MAX_MS);
    endFile = done;
    el.addEventListener('ended', done);
    el.addEventListener('error', done);
    try {
        const src = `/sounds/${key}.mp3`;
        if (!el.src.endsWith(src)) el.src = src;
        el.muted = false;
        el.currentTime = 0;
        void el.play().then(started, done);
    } catch {
        done();
    }
}

// Inside a gesture: start the shared context and let the one audio element play later
function prime(): void {
    const ctx = context();
    if (ctx) {
        void resume(ctx).then(() => {
            if (ctx.state === 'running' && audioPrimed) stopListening();
        });
    }
    // A file already playing is left alone; a later gesture primes instead
    if (audioPrimed || endFile) return;
    audio ??= new Audio();
    audio.muted = true;
    audio.src = `/sounds/${DEFAULT_SOUND}.mp3`;
    audio
        .play()
        .then(() => {
            // A ▶ that started meanwhile on the same element keeps playing
            if (!endFile) audio?.pause();
            if (audio) audio.muted = false;
            audioPrimed = true;
            if (!ctx || ctx.state === 'running') stopListening();
        })
        .catch(() => undefined);
}

function onGesture(): void {
    unlocked = true;
    try {
        prime();
    } catch {
        stopListening();
    }
}

function stopListening(): void {
    GESTURES.forEach((name) => window.removeEventListener(name, onGesture, true));
    listening = false;
}

/** Arms the player on the reader's first tap or key press; a page already interacted with is armed at once. */
export function unlockSoundOnFirstGesture(): void {
    if (typeof window === 'undefined' || listening) return;
    const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (activation?.hasBeenActive) unlocked = true;
    if (audioPrimed && sharedCtx?.state === 'running') return;
    listening = true;
    GESTURES.forEach((name) => window.addEventListener(name, onGesture, { capture: true, passive: true }));
}

/**
 * Plays a bell sound by key (unknown keys play the default); does nothing before the first gesture and never throws.
 * onEnd runs once when the sound has finished, or straight away when it could not play.
 */
export function playNotificationSound(key: string, onEnd: () => void = () => undefined): void {
    if (!unlocked || typeof window === 'undefined') {
        onEnd();
        return;
    }
    try {
        const sound = isSoundKey(key) ? key : DEFAULT_SOUND;
        if (FILE_KEYS.has(sound)) {
            playFile(sound, onEnd);
        } else {
            playRecipe(sound, onEnd);
        }
    } catch {
        onEnd();
    }
}
