import { Info } from 'lucide-react';
import { useId } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { analysisHelp, type HelpChoice } from './fieldHelp';

interface AnalysisInfoProps {
  title: string;
  helpKey?: string;
  detail?: string;
  example?: string;
  note?: string;
  choices?: readonly HelpChoice[];
  availableValues?: readonly string[];
  selectedValue?: string;
}

function HelpExample({ text }: { text: string }) {
  return <p className="mt-1 text-xs leading-relaxed">
    <span className="mr-1 font-semibold">Exemplo</span>
    {text}
  </p>;
}

export function AnalysisInfo({ title, helpKey, detail, example, note, choices, availableValues, selectedValue }: AnalysisInfoProps) {
  const titleId = useId();
  const help = analysisHelp(helpKey ?? title, detail);
  const description = detail ?? help?.detail;
  const sample = example ?? help?.example;
  const options = (choices ?? help?.choices)?.filter(({ value }) => value === undefined || !availableValues || availableValues.includes(value));
  if (!description && !sample && !note && !options?.length) return null;

  return <Popover>
    <PopoverTrigger asChild>
      <button type="button" className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Informações sobre ${title}`}>
        <Info className="size-3.5" aria-hidden />
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" aria-labelledby={titleId} className="max-h-[70vh] w-80 max-w-[calc(100vw-2rem)] space-y-2 overflow-y-auto">
      <p id={titleId} className="text-sm font-semibold">{title}</p>
      {description && <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>}
      {sample && <HelpExample text={sample} />}
      {note && <p className="border-t border-border pt-2 text-xs leading-relaxed text-muted-foreground">{note}</p>}
      {!!options?.length && <dl className="divide-y divide-border">
        {options.map(({ value, label, detail, example }) => <div key={value ?? label} className="py-2 last:pb-0"
          aria-current={value !== undefined && value === selectedValue ? 'true' : undefined}>
          <dt className="text-xs font-semibold">{label}</dt>
          <dd>
            <p className="text-xs leading-relaxed text-muted-foreground">{detail}</p>
            <HelpExample text={example} />
          </dd>
        </div>)}
      </dl>}
    </PopoverContent>
  </Popover>;
}
