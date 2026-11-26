import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AnalysisRecipe } from '@/features/advanced-analysis/recipe';
import { DesignStep } from '@/features/tests/advanced/design/DesignStep';
import { ChoicePoll } from './ChoicePoll';

const baseRecipe: AnalysisRecipe = {
  version: 1,
  question: 'Exposição associada ao desfecho?',
  studyId: 'advanced-logistic',
  model: 'logistic',
  outcome: 'obito',
  variance: 'hc0',
  predictors: [],
  interactions: [],
  filters: [],
  fingerprint: 'a'.repeat(64),
};

describe('ChoicePoll e seleção de colunas/variáveis', () => {
  it('suporta seleção única, múltipla, navegação por teclado e barras de porcentagem', async () => {
    const user = userEvent.setup();
    render(
      <ChoicePoll.Root
        defaultValue="glm"
        hasVoted
        showResults
        votes={{ glm: 60, cox: 40 }}
      >
        <ChoicePoll.Header>
          <ChoicePoll.Title>Modelo preferido</ChoicePoll.Title>
          <ChoicePoll.Description>Com resultados</ChoicePoll.Description>
        </ChoicePoll.Header>
        <ChoicePoll.Options aria-label="Opções de teste">
          <ChoicePoll.Option value="glm">
            <ChoicePoll.Indicator />
            <ChoicePoll.Label>GLM</ChoicePoll.Label>
            <ChoicePoll.Progress />
            <ChoicePoll.Percentage />
          </ChoicePoll.Option>
          <ChoicePoll.Option value="cox">
            <ChoicePoll.Indicator />
            <ChoicePoll.Label>Cox</ChoicePoll.Label>
            <ChoicePoll.Progress />
            <ChoicePoll.Percentage />
          </ChoicePoll.Option>
        </ChoicePoll.Options>
        <ChoicePoll.Footer />
      </ChoicePoll.Root>,
    );

    expect(screen.getByText('60%')).toBeVisible();
    expect(screen.getByText('40%')).toBeVisible();
    expect(screen.getByText('100 votos')).toBeVisible();
    expect(screen.getByText('Selecionado')).toBeVisible();

    const interactiveChange = vi.fn();
    render(
      <ChoicePoll.Root multiple defaultValue={[]} onValueChange={interactiveChange}>
        <ChoicePoll.Options aria-label="Múltipla escolha">
          <ChoicePoll.Option value="a">
            <ChoicePoll.Indicator />
            <ChoicePoll.Label>A</ChoicePoll.Label>
          </ChoicePoll.Option>
          <ChoicePoll.Option value="b">
            <ChoicePoll.Indicator />
            <ChoicePoll.Label>B</ChoicePoll.Label>
          </ChoicePoll.Option>
        </ChoicePoll.Options>
      </ChoicePoll.Root>,
    );

    const optA = screen.getByRole('option', { name: 'A' });
    optA.focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: 'B' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(interactiveChange).toHaveBeenCalledWith(['b']);
  });

  it('permite definir exposição e ajuste diretamente pelo seletor segmentado de cada variável em DesignStep', async () => {
    const user = userEvent.setup();
    function ControlledDesign() {
      const [recipe, setRecipe] = useState<AnalysisRecipe>(baseRecipe);
      return (
        <DesignStep
          testId="advanced-logistic"
          columns={[
            { name: 'obito', kind: 'numeric', missing: 0 },
            { name: 'tabagismo', kind: 'categorical', missing: 0 },
            { name: 'idade', kind: 'numeric', missing: 0 },
          ]}
          recipe={recipe}
          onChange={setRecipe}
          onCutpointValidity={vi.fn()}
        />
      );
    }

    render(<ControlledDesign />);

    const tabagismoSwitch = screen.getByRole('radiogroup', { name: 'Papel de tabagismo' });
    await user.click(within(tabagismoSwitch).getByRole('radio', { name: 'Exposição' }));

    const idadeSwitch = screen.getByRole('radiogroup', { name: 'Papel de idade' });
    await user.click(within(idadeSwitch).getByRole('radio', { name: 'Ajuste' }));

    expect(within(tabagismoSwitch).getByRole('radio', { name: 'Exposição' })).toHaveAttribute('aria-checked', 'true');
    expect(within(idadeSwitch).getByRole('radio', { name: 'Ajuste' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'Remover tabagismo' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Remover idade' })).toBeVisible();

    await user.click(within(tabagismoSwitch).getByRole('radio', { name: 'Não usar' }));
    expect(screen.queryByRole('button', { name: 'Remover tabagismo' })).not.toBeInTheDocument();
  });
});
