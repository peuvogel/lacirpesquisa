import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import './filters/topic-tree.css';

/**
 * Galho que desliza ao abrir (altura de 0fr a 1fr, em topic-tree.css). O `--open` só entra no quadro SEGUINTE ao da
 * montagem: aplicado junto, o navegador não teria de onde interpolar e a primeira abertura de cada galho aparecia seca.
 */
export function TreeBranch({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!open) {
            setReady(false);
            return;
        }
        const frame = requestAnimationFrame(() => setReady(true));
        return () => cancelAnimationFrame(frame);
    }, [open]);

    return (
        <div className={cn('mn-tree-branch', open && ready && 'mn-tree-branch--open', className)}>
            <div>{children}</div>
        </div>
    );
}
