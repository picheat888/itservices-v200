// A 1920-wide stage scaled to fit the window (1080 tall on 16:9, up to 1200 on 16:10), in the TV's own mode, so the layout is the same on any screen.
import { useUiStore } from '@/stores/ui';
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { useMonitorPrefs } from '../hooks/use-monitor-prefs';
import { StageHeightContext } from '../hooks/use-stage-height';
import { stageSize } from '../lib/monitor-stage';

const fitStage = () => stageSize(window.innerWidth, window.innerHeight);

export function MonitorStage({ children }: { children: ReactNode }) {
    const [size, setSize] = useState(fitStage);
    const setForceTheme = useUiStore((s) => s.setForceTheme);
    const theme = useMonitorPrefs((s) => s.theme);
    const lang = useMonitorPrefs((s) => s.lang);

    // The TV's own mode and language, never the saved app ones
    useLayoutEffect(() => {
        setForceTheme(theme);
        return () => setForceTheme(null);
    }, [setForceTheme, theme]);
    useLayoutEffect(() => {
        const before = document.documentElement.lang;
        document.documentElement.lang = lang;
        return () => {
            document.documentElement.lang = before;
        };
    }, [lang]);

    useEffect(() => {
        const onResize = () => setSize(stageSize(window.innerWidth, window.innerHeight));
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    return (
        <div className="bg-content text-foreground fixed inset-0 overflow-hidden">
            <div
                className="absolute top-1/2 left-1/2 flex w-[1920px] origin-center flex-col tabular-nums"
                style={{ height: size.height, transform: `translate(-50%, -50%) scale(${size.scale})` }}
            >
                <StageHeightContext.Provider value={size.height}>{children}</StageHeightContext.Provider>
            </div>
        </div>
    );
}
