import { CopyableRow } from '@/components/ui/CopyButton';

export interface InterpretationTextProps {
  paragraphs: string[];
}

/**
 * UI-06 didactic slot — "O que isso significa?" renders user-facing prose as
 * inert JSX text children inside a 1-click Cult UI copyable container.
 */
export function InterpretationText({ paragraphs }: InterpretationTextProps) {
  const joined = paragraphs.join('\n\n');
  return (
    <div className="space-y-2">
      <h3 className="text-[15px] font-semibold text-white">O que isso significa?</h3>
      <CopyableRow value={joined} copyLabel="Copiar interpretação dos resultados" copySide="left">
        <div className="space-y-2">
          {paragraphs.map((paragraph, index) => (
            <p key={index} className="text-[13.5px] leading-relaxed text-white/80">
              {paragraph}
            </p>
          ))}
        </div>
      </CopyableRow>
    </div>
  );
}
