import { useT } from '@/lang';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { Field, FormErrorBanner } from '@/shared/components/field';
import { AttachmentList, AttachmentRow, FileDropZone, mergeFiles } from '@/shared/components/file-drop-zone';
import { SaveButton } from '@/shared/components/save-button';
import { SectionLabel } from '@/shared/components/section-label';
import { useDiscardGuard } from '@/shared/hooks/use-discard-guard';
import { useFormError } from '@/shared/hooks/use-form-error';
import { useSavingLock } from '@/shared/hooks/use-saving-lock';
import { hasFieldError, refusalText } from '@/shared/lib/api-errors';
import { cleanPhone, isPhoneRefused } from '@/shared/lib/phone';
import { cn } from '@/shared/lib/utils';
import type { TicketCategory } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { ChoiceCard } from '@/shared/ui/choice-card';
import { Dialog, DialogContent, DialogFooterBar, largeDialogContentClass, LockedFields } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { AlertCircle, MessageSquarePlus, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTicketMutations } from '../hooks/use-tickets';
import { TICKET_CATEGORIES, TicketCategoryIcon } from './ticket-meta';

/** Hard cap enforced by the API (files.*|max:10) — mirrored here for the UI. */
const MAX_FILES = 10;

/** Allowed extensions — mirrors the API's mimes rule. */
const ACCEPT_EXT = ['pdf', 'png', 'jpg', 'jpeg', 'zip', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'];

/** Employee-facing form to raise a ticket. Priority and assignee are set later by IT. */
export function CreateTicketDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
    const t = useT();
    const { create, uploadAttachments } = useTicketMutations();

    // No default — the employee must consciously pick an issue type (validated on submit).
    const [category, setCategory] = useState<TicketCategory | null>(null);
    const [subject, setSubject] = useState('');
    const [description, setDescription] = useState('');
    const [phone, setPhone] = useState('');
    const [files, setFiles] = useState<File[]>([]);
    const [errors, setErrors] = useState<Record<string, string>>({});
    // Per-file upload progress (index → 0..100), populated while uploading after submit.
    const [progress, setProgress] = useState<Record<number, number>>({});
    // Why the server refused, shown as the banner over the form.
    const formError = useFormError();
    const clearFormError = formError.clear;
    // What a failed submit already saved (the ticket, how many files from the top), so Submit again finishes it
    const [createdId, setCreatedId] = useState<number | null>(null);
    const [savedFiles, setSavedFiles] = useState(0);
    // Once the ticket exists only the files are still to send — its details can no longer change here.
    const created = createdId !== null;

    /** Drop one field's validation error — typing/picking counts as fixing it. */
    const clearError = (key: string) =>
        setErrors((prev) => {
            if (!(key in prev)) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
        });

    const addFiles = (list: FileList | File[]) => setFiles((prev) => mergeFiles(prev, list, ACCEPT_EXT, MAX_FILES));

    useEffect(() => {
        if (open) {
            setCategory(null);
            setSubject('');
            setDescription('');
            setPhone('');
            setFiles([]);
            setErrors({});
            setProgress({});
            clearFormError();
            setCreatedId(null);
            setSavedFiles(0);
        }
    }, [open, clearFormError]);

    const submit = async () => {
        const e: Record<string, string> = {};
        if (!category) e.category = t('ticket_err_category');
        if (subject.trim().length < 5) e.subject = t('ticket_err_subject');
        if (description.trim().length < 10) e.description = t('ticket_err_description');
        if (!cleanPhone(phone)) e.phone = t('ticket_err_phone');
        else if (isPhoneRefused(phone)) e.phone = t('emp_err_phone');
        setErrors(e);
        if (Object.keys(e).length || !category) return;

        formError.clear();
        // The files already on the ticket stay full; the rest start again from empty.
        setProgress(Object.fromEntries(files.slice(0, savedFiles).map((_, i) => [i, 100])));
        let saved = savedFiles;
        try {
            let id = createdId;
            if (id === null) {
                const ticket = await create.mutateAsync({
                    subject: subject.trim(),
                    description: description.trim(),
                    category,
                    callback_phone: phone.trim(),
                });
                id = ticket.id;
                setCreatedId(id);
            }
            if (files.length > saved) {
                const offset = saved;
                await uploadAttachments.mutateAsync({
                    id,
                    files: files.slice(offset),
                    onProgress: (index, percent) => setProgress((prev) => ({ ...prev, [offset + index]: percent })),
                    onSaved: (index) => {
                        saved = offset + index + 1;
                    },
                });
            }
            onClose();
        } catch (err: unknown) {
            setSavedFiles(saved);
            // One file per request, so a file the upload rules turn down comes back as `files.0`.
            formError.show(
                hasFieldError(err, 'files.0')
                    ? t('ticket_refusal_file_rejected').replace('{name}', files[saved]?.name ?? '')
                    : refusalText(err, t, 'ticket_refusal_'),
            );
        }
    };

    const uploading = uploadAttachments.isPending;
    const pending = create.isPending || uploading;
    const hasFiles = files.length > 0;
    // One overall bar (average of the per-file percents) stays visible however many files scroll off
    const overallPct = files.length ? Math.round(Object.values(progress).reduce((a, b) => a + b, 0) / files.length) : 0;
    const isDirty = category !== null || subject !== '' || description !== '' || phone !== '' || hasFiles;
    const guardClose = useDiscardGuard(open && isDirty);
    const lock = useSavingLock(pending);

    return (
        <Dialog open={open} onOpenChange={(o) => !o && !pending && guardClose(onClose)}>
            <DialogContent className={largeDialogContentClass}>
                <FocusDialogHeader
                    icon={MessageSquarePlus}
                    eyebrow={t('ticket_new_eyebrow')}
                    title={t('ticket_form_title')}
                    srDescription={t('ticket_form_title')}
                />

                {/* Two equal columns: left = describe the issue, right = reach-back + evidence. */}
                <div className="grid flex-1 grid-cols-1 content-start gap-x-10 gap-y-6 overflow-y-auto border-t px-6 py-6 sm:grid-cols-2">
                    {/* The fade is on the fields only, so the upload bar stays bright while it runs */}
                    <LockedFields lock={lock}>
                        <FormErrorBanner
                            message={created && formError.message ? `${t('ticket_open_files_pending')} ${formError.message}` : formError.message}
                            shakeKey={formError.shakeKey}
                            className="sm:col-span-2"
                        />

                        {/* LEFT: what's wrong */}
                        <div className={cn('space-y-6', lock.className)}>
                            <section>
                                <SectionLabel>
                                    {t('ticket_sec_type')} <span className="text-destructive">*</span>
                                </SectionLabel>
                                <div className="grid grid-cols-2 gap-2.5">
                                    {TICKET_CATEGORIES.map((c) => (
                                        <ChoiceCard
                                            key={c}
                                            selected={category === c}
                                            invalid={!!errors.category}
                                            disabled={created}
                                            onClick={() => {
                                                setCategory(c);
                                                clearError('category');
                                            }}
                                            className="flex flex-col items-start gap-1 rounded-lg p-3 text-left disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            <span
                                                className={cn(
                                                    'flex h-8 w-8 items-center justify-center rounded-md',
                                                    category === c ? 'bg-brand/10 text-brand' : 'bg-muted text-muted-foreground',
                                                )}
                                            >
                                                <TicketCategoryIcon category={c} className="h-4 w-4" />
                                            </span>
                                            <span className="text-sm font-semibold">{t(`ticket_cat_${c}`)}</span>
                                            <span className="text-muted-foreground text-xs">{t(`ticket_cat_${c}_sub`)}</span>
                                        </ChoiceCard>
                                    ))}
                                </div>
                                {errors.category && (
                                    <p className="text-destructive mt-1.5 flex items-center gap-1.5 text-xs">
                                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                        {errors.category}
                                    </p>
                                )}
                            </section>

                            <section>
                                <SectionLabel>
                                    {t('ticket_sec_detail')} <span className="text-destructive">*</span>
                                </SectionLabel>
                                <div className="space-y-4">
                                    <Field label={t('ticket_subject')} required error={errors.subject}>
                                        <Input
                                            value={subject}
                                            onChange={(e) => {
                                                setSubject(e.target.value);
                                                clearError('subject');
                                            }}
                                            disabled={created}
                                            maxLength={200}
                                            autoComplete="off"
                                            placeholder={t('ticket_subject_ph')}
                                        />
                                    </Field>
                                    <Field label={t('ticket_description')} required error={errors.description}>
                                        <Textarea
                                            value={description}
                                            onChange={(e) => {
                                                setDescription(e.target.value);
                                                clearError('description');
                                            }}
                                            rows={5}
                                            disabled={created}
                                            maxLength={5000}
                                            placeholder={t('ticket_description_ph')}
                                        />
                                    </Field>
                                </div>
                            </section>
                        </div>

                        {/* RIGHT: how to reach you + evidence */}
                        <div className="space-y-6">
                            <section className={lock.className}>
                                <SectionLabel>
                                    {t('ticket_sec_contact')} <span className="text-destructive">*</span>
                                </SectionLabel>
                                <Field label={t('ticket_callback_phone')} required error={errors.phone} help={t('ticket_callback_help')}>
                                    <Input
                                        type="tel"
                                        inputMode="tel"
                                        autoComplete="tel"
                                        name="callback_phone"
                                        value={phone}
                                        onChange={(e) => {
                                            setPhone(e.target.value);
                                            clearError('phone');
                                        }}
                                        disabled={created}
                                        maxLength={60}
                                        placeholder={t('emp_phone_ph')}
                                    />
                                </Field>
                            </section>

                            <section>
                                <div className={lock.className}>
                                    <SectionLabel>{t('ticket_attach')}</SectionLabel>
                                    <p className="text-muted-foreground mb-3.5 text-xs">{t('ticket_attach_optional')}</p>

                                    <FileDropZone accept={ACCEPT_EXT} hint={t('ticket_attach_types')} compact={hasFiles} onPick={addFiles} />
                                </div>

                                {hasFiles && (
                                    <AttachmentList count={files.length} max={MAX_FILES} progressPct={uploading ? overallPct : undefined}>
                                        {files.map((f, i) => (
                                            <AttachmentRow
                                                key={i}
                                                name={f.name}
                                                size={f.size}
                                                mime={f.type}
                                                // Remove only before the save starts, never for a file already on the ticket
                                                onRemove={
                                                    pending || i < savedFiles ? undefined : () => setFiles((prev) => prev.filter((_, j) => j !== i))
                                                }
                                            />
                                        ))}
                                    </AttachmentList>
                                )}
                            </section>
                        </div>
                    </LockedFields>
                </div>

                {/* Footer: actions */}
                <DialogFooterBar className="flex-wrap">
                    <Button variant="outline" onClick={() => guardClose(onClose)} disabled={pending}>
                        {t('cancel')}
                    </Button>
                    <SaveButton onClick={submit} loading={pending}>
                        <Send className="h-4 w-4" />
                        {t('submit_ticket')}
                    </SaveButton>
                </DialogFooterBar>
            </DialogContent>
        </Dialog>
    );
}
