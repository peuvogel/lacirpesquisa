/**
 * "Limpar" discreto no canto de cada escolha do passo 2 (território, variáveis do território, rede de saúde, países e
 * dentro das caixas do CNES): o mesmo jeito do "Todos os países" de Países e mundo. O vermelho só aparece no hover.
 */
import { cn } from '@/lib/utils';

export function LimparTudo({ onClick, rotulo = 'Limpar', ariaLabel, className }: { onClick: () => void; rotulo?: string; ariaLabel: string; className?: string }) {
  return <button type="button" onClick={onClick} aria-label={ariaLabel}
    className={cn('rounded-lg px-2 py-1 text-[11.5px] text-white/45 outline-none transition-colors hover:text-red-300 focus-visible:ring-1 focus-visible:ring-white/40', className)}>
    {rotulo}
  </button>;
}
