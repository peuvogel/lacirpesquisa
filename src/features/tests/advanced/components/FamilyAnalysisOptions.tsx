import { Button } from '@/components/ui/button';
import { FilterCheck } from '@/components/ui/filterCheck/FilterCheck';
import type { TestId } from '@/features/tests/registry';
import { ModeChoiceCard } from '@/features/tests/shared/ModeChoiceCard';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import { EXPANDED_REGRESSION, FAMILY_CALCULATIONS, familyCalculation } from '../families';
import type { AdvancedTestId } from '../registry';

export function FamilyAnalysisOptions({ family, advancedId, onSelect, onExpand, busy }: {
  family: TestId; advancedId?: AdvancedTestId;
  onSelect: (id: TestId | AdvancedTestId) => void;
  onExpand: (id: AdvancedTestId) => void;
  busy: boolean;
}) {
  const options = FAMILY_CALCULATIONS[family];
  const selected = familyCalculation(family, advancedId);
  const expanded = EXPANDED_REGRESSION[family];

  return (
    <div className="space-y-3 border-b border-border/60 pb-4">
      {options ? (
        <ModeChoiceCard
          groupLabel="Tipo de cálculo"
          value={selected}
          options={options}
          disabled={busy}
          hideDefaultInfo
          onChange={(nextId) => {
            const next = options.find(({ id }) => id === nextId);
            if (next) onSelect(next.id);
          }}
          headerAction={
            <div className="flex flex-wrap items-center gap-2">
              <AnalysisInfo
                title="Tipo de cálculo"
                detail="Escolha a opção que corresponde ao resultado e à forma como as observações foram coletadas."
                selectedValue={selected}
                choices={options.map(({ id, title, description, example }) => ({
                  value: id,
                  label: title,
                  detail: description,
                  example,
                }))}
              />
            </div>
          }
        />
      ) : null}

      {(expanded && selected === family) || (advancedId && !expanded && !options?.some(({ id }) => id === advancedId)) ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {expanded && selected === family && (
              <div className="flex items-center gap-1.5">
                <label className="flex cursor-pointer items-center gap-2.5 py-1 text-sm font-medium text-foreground">
                  <input
                    type="checkbox"
                    className="peer sr-only"
                    checked={!!advancedId}
                    disabled={busy}
                    onChange={(event) => {
                      if (event.currentTarget.checked) onExpand(expanded);
                      else onSelect(family);
                    }}
                  />
                  <FilterCheck
                    checked={!!advancedId}
                    size={15}
                    className="peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--color-accent)]"
                  />
                  <span>Categorias, interações e erros robustos</span>
                </label>
                <AnalysisInfo title="Configuração do modelo" />
              </div>
            )}
            {advancedId && !expanded && !options?.some(({ id }) => id === advancedId) && (
              <Button type="button" variant="outline" onClick={() => onSelect(family)}>
                Configuração do teste
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
