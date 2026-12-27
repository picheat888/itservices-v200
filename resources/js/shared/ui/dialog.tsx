import { useT } from '@/lang';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import * as React from 'react';

import { OpenerNote, useMenuReturnFocus } from '@/shared/hooks/use-menu-return-focus';
import { useSavingLock } from '@/shared/hooks/use-saving-lock';
import { cn, splitSpacing } from '@/shared/lib/utils';

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
    React.ElementRef<typeof DialogPrimitive.Overlay>,
    React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
    <DialogPrimitive.Overlay
        ref={ref}
        className={cn(
            'motion-sheet data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/30 backdrop-blur-sm',
            className,
        )}
        {...props}
    />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

const DialogContent = React.forwardRef<
    React.ElementRef<typeof DialogPrimitive.Content>,
    React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, onOpenAutoFocus, onCloseAutoFocus, ...props }, ref) => {
    const t = useT();
    const { handleOpen, handleClose, handleAutoFocused } = useMenuReturnFocus(onOpenAutoFocus, onCloseAutoFocus);
    return (
        <DialogPortal>
            <DialogOverlay />
            <DialogPrimitive.Content
                ref={ref}
                onOpenAutoFocus={handleOpen}
                onCloseAutoFocus={handleClose}
                className={cn(
                    // [&>*]:min-w-0 keeps wide children inside max-w-lg
                    'motion-sheet bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-lg min-w-0 translate-x-[-50%] translate-y-[-50%] gap-4 border p-6 shadow-lg duration-200 sm:rounded-lg [&>*]:min-w-0',
                    className,
                )}
                {...props}
            >
                <OpenerNote onAutoFocused={handleAutoFocused} />
                {children}
                {/* 32px hit area; the 16px icon sits 16px from the top and right edges */}
                <DialogPrimitive.Close className="ring-offset-background focus-visible:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-2 right-2 grid size-8 place-items-center rounded-md opacity-70 transition-opacity hover:opacity-100 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none">
                    <X className="h-4 w-4" />
                    <span className="sr-only">{t('close')}</span>
                </DialogPrimitive.Close>
            </DialogPrimitive.Content>
        </DialogPortal>
    );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

// Sizing for the full-size centered "focus" dialogs (`!flex` overrides the base grid)
const focusDialogContentClass = '!flex h-[min(860px,calc(100dvh-72px))] w-[calc(100vw-2rem)] max-w-[1100px] flex-col gap-0 overflow-hidden p-0';

// Large dialogs whose content stays put while open: 1100 wide, as tall as the content up to the same cap
const largeDialogContentClass = '!flex max-h-[min(860px,calc(100dvh-72px))] w-[calc(100vw-2rem)] max-w-[1100px] flex-col gap-0 overflow-hidden p-0';

// Medium dialogs (an approval chain to read): 768 wide, content height up to the same cap
const mediumDialogContentClass = '!flex max-h-[min(860px,calc(100dvh-72px))] w-[calc(100vw-2rem)] max-w-[768px] flex-col gap-0 overflow-hidden p-0';

// Small form dialogs: 560 wide, height capped, the body scrolls between header and footer bar
const formDialogContentClass = '!flex max-h-[calc(100dvh-4.5rem)] w-[calc(100vw-2rem)] max-w-[560px] flex-col gap-0 overflow-visible p-0';

// Detail dialogs whose content arrives after they open: one fixed height, centered, the body scrolls, so nothing moves as data lands
const detailDialogHeightClass = 'h-[min(720px,calc(100dvh-72px))]';

const FormDialogContent = React.forwardRef<React.ElementRef<typeof DialogContent>, React.ComponentPropsWithoutRef<typeof DialogContent>>(
    ({ className, ...props }, ref) => <DialogContent ref={ref} className={cn(formDialogContentClass, className)} {...props} />,
);
FormDialogContent.displayName = 'FormDialogContent';

/**
 * A form's fields under its saving lock, inside the element that scrolls them. `inert` on the scroller
 * itself would stop it scrolling, so the lock sits on this `contents` wrapper; the scroller takes the
 * fade (`lock.className`), which a wrapper with no box of its own cannot show.
 */
const LockedFields = ({ lock, className, children }: { lock: ReturnType<typeof useSavingLock>; className?: string; children?: React.ReactNode }) => (
    <div {...lock} className={cn('contents', className)}>
        {children}
    </div>
);

/**
 * The scrolling body of a form dialog. `locked` (the form is saving) takes away input until the save
 * ends; `held` (it shows Saved before closing itself) keeps it away until the dialog closes. The body
 * still scrolls meanwhile, and `scrollsInside` keeps a list inside it scrolling too (see useSavingLock).
 * `space-y-*` and other classes aimed at the fields space them; every other class is the body's.
 */
const DialogBody = ({
    className,
    locked = false,
    held = false,
    scrollsInside = false,
    children,
    ...props
}: React.HTMLAttributes<HTMLDivElement> & { locked?: boolean; held?: boolean; scrollsInside?: boolean }) => {
    const lock = useSavingLock(locked, held, { scrollsInside });
    const { spacing, layout } = splitSpacing(className);
    return (
        <div className={cn('min-h-0 flex-1 overflow-y-auto border-t px-6 py-6', lock.className, layout)} {...props}>
            <LockedFields lock={lock} className={cn('space-y-6', spacing)}>
                {children}
            </LockedFields>
        </div>
    );
};
DialogBody.displayName = 'DialogBody';

const DialogFooterBar = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
    <div className={cn('border-border/60 bg-muted/30 flex items-center justify-end gap-2 rounded-b-lg border-t px-6 py-3.5', className)} {...props} />
);
DialogFooterBar.displayName = 'DialogFooterBar';

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
    <div className={cn('flex flex-col space-y-1.5 text-center sm:text-left', className)} {...props} />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
    <div className={cn('flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2', className)} {...props} />
);
DialogFooter.displayName = 'DialogFooter';

const DialogTitle = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Title>, React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>>(
    ({ className, ...props }, ref) => (
        <DialogPrimitive.Title ref={ref} className={cn('text-lg leading-none font-semibold tracking-tight', className)} {...props} />
    ),
);
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
    React.ElementRef<typeof DialogPrimitive.Description>,
    React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => <DialogPrimitive.Description ref={ref} className={cn('text-muted-foreground text-sm', className)} {...props} />);
DialogDescription.displayName = DialogPrimitive.Description.displayName;

// onOpenAutoFocus for view dialogs: focus rests on the dialog, so a search box first in line never raises the iPad keyboard
const focusDialogOnOpen = (event: Event) => {
    event.preventDefault();
    (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
};

export {
    detailDialogHeightClass,
    Dialog,
    DialogBody,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogFooterBar,
    DialogHeader,
    DialogOverlay,
    DialogPortal,
    DialogTitle,
    DialogTrigger,
    focusDialogContentClass,
    focusDialogOnOpen,
    FormDialogContent,
    formDialogContentClass,
    largeDialogContentClass,
    LockedFields,
    mediumDialogContentClass,
};
