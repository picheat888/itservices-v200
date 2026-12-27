// "Version 2.0.0" beside the © line on the login page; the build time is in Settings → System.
import { useT } from '@/lang';
import { APP_VERSION } from '@/stores/ui';

export function AppVersionLine({ className }: { className?: string }) {
    const t = useT();
    if (!APP_VERSION) return null;

    return <span className={className}>{t('login_version').replace('{version}', APP_VERSION)}</span>;
}
