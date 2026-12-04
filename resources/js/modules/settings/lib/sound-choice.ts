// Pure rules for Settings → Sound: the saved choice as the settings payload holds it, whether the draft differs from it,
// and where the list scrolls to show the picked sound.

export interface SoundChoice {
    sound: string;
    enabled: boolean;
}

/** The stored key and switch ('0' = off) as the section edits them. */
export function soundChoiceOf(settings: { notification_sound: string; notification_sound_enabled: string }): SoundChoice {
    return { sound: settings.notification_sound, enabled: settings.notification_sound_enabled !== '0' };
}

/** True when the sound or the switch differs from what was saved. */
export function soundChoiceChanged(draft: SoundChoice, saved: SoundChoice): boolean {
    return draft.sound !== saved.sound || draft.enabled !== saved.enabled;
}

/** The list's scrollTop that puts a row in the middle of the box; never above the top. */
export function centredScrollTop(rowTop: number, rowHeight: number, boxHeight: number): number {
    return Math.max(0, Math.round(rowTop - (boxHeight - rowHeight) / 2));
}
