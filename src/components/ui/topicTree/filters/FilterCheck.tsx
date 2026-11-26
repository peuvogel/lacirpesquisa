import { cn } from '@/lib/utils';
import './filterCheck.css';

/** Visual compartilhado pelas opções de filtro. O elemento interativo é o pai. */
export type FilterCheckState = boolean | 'mixed';

export function FilterCheck({
    checked,
    className,
    size,
    specular = false,
}: {
    /** `true` marcada, `'mixed'` parcial (nó com só alguns filhos), `false` vazia. */
    checked: FilterCheckState;
    className?: string;
    /** Lado da caixa em px (default 16 = h-4 w-4). */
    size?: number;
    /** Se true, aplica o arco especular diretamente na borda do quadradinho. */
    specular?: boolean;
}) {
    return (
        <span
            aria-hidden="true"
            data-checked={checked === 'mixed' ? 'mixed' : checked ? 'true' : 'false'}
            className={cn('filter-check', specular && 'mn-spec-arc rounded-[4.5px]', className)}
            style={size ? ({ '--fc-size': `${size}px` } as React.CSSProperties) : undefined}
        >
            <svg className="fc-box" viewBox="0 0 16 16">
                <rect className="fc-shape" x="0.75" y="0.75" width="14.5" height="14.5" rx="4.25" />
                <path
                    className="fc-tick"
                    d={
                        checked === 'mixed'
                            ? 'M4.25 8H11.75'
                            : 'M4.15 8.2L6.85 10.8L11.95 5.25'
                    }
                    fill="none"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            </svg>
        </span>
    );
}

export default FilterCheck;
