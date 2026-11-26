import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { profileTable, summarizeDatasetColumns, type DatasetProfile } from '@/features/advanced-analysis/dataset';
import { validateAdvancedDraft } from '@/features/advanced-analysis/validateDraft';
import { makeAdvancedExample } from '../examples';
import { advancedTestIds, defaultAdvancedRecipe } from '../registry';
import { presetsForTest } from './advancedPresets';
import { DesignStep } from './DesignStep';

function buildProfileFromCsv(csv: string, name: string): DatasetProfile {
  const lines = csv.trim().split('\n');
  const headers = lines[0]!.split(';');
  const rows = lines.slice(1).map((line) => line.split(';'));
  const table = profileTable(headers, rows);
  const columnStats = summarizeDatasetColumns(table.columns, table.rows, true);
  return {
    name,
    rowsTotal: table.rows.length,
    emptyRows: 0,
    fingerprint: 'a'.repeat(64),
    previewRows: table.rows.slice(0, 5),
    columns: table.columns,
    columnStats,
  };
}

describe('advancedPresets e modo Preset no DesignStep', () => {
  it('oferece presets válidos e guias extensos (epidemiologia/DATASUS) para todos os 24 testes avançados', () => {
    for (const testId of advancedTestIds) {
      const presets = presetsForTest(testId);
      expect(presets.length).toBeGreaterThanOrEqual(1);

      const { csv, recipe: exampleRecipe } = makeAdvancedExample(testId);
      const profile = buildProfileFromCsv(csv, `${testId}.csv`);

      for (const preset of presets) {
        expect(preset.guide.whenToUse.length).toBeGreaterThan(40);
        expect(preset.guide.whenNotToUse.length).toBeGreaterThan(40);
        expect(preset.guide.datasusContext.length).toBeGreaterThan(40);
        expect(preset.guide.technicalDetails.length).toBeGreaterThan(40);
        expect(preset.guide.pitfalls.length).toBeGreaterThan(40);
        expect(preset.guide.example.length).toBeGreaterThan(20);

        // Apply on top of example recipe (so special artifacts like Moran adjacency are preserved)
        const applied = preset.apply({
          testId,
          columns: profile.columns,
          columnStats: profile.columnStats,
          current: exampleRecipe,
        });
        const validation = validateAdvancedDraft(applied, profile);
        const blocking = validation.issues.filter((i) => i.severity === 'error');
        expect(
          blocking,
          `Preset "${preset.id}" em ${testId} gerou erros: ${blocking.map((b) => b.message).join('; ')}`,
        ).toEqual([]);
        expect(validation.canRun).toBe(true);
      }
    }
  });

  it('inicia no Modo manual por padrão e exibe os presets diretamente como switches irmãos sem aba intermediária Presets', async () => {
    const user = userEvent.setup();
    const { csv, recipe } = makeAdvancedExample('advanced-cox');
    const profile = buildProfileFromCsv(csv, 'cox.csv');
    const onChange = vi.fn();

    render(
      <DesignStep
        testId="advanced-cox"
        columns={profile.columns}
        columnStats={profile.columnStats}
        recipe={recipe}
        onChange={onChange}
        onCutpointValidity={vi.fn()}
      />,
    );

    // Modo manual marcado por padrão e presets direto na mesma barra de switches
    const manualRadio = screen.getByRole('radio', { name: 'Modo manual' });
    const splinePresetRadio = screen.getByRole('radio', { name: 'Cox + Spline etária' });
    expect(screen.queryByRole('radio', { name: 'Presets' })).not.toBeInTheDocument();
    expect(manualRadio).toHaveAttribute('aria-checked', 'true');
    expect(splinePresetRadio).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('heading', { name: 'Exposições e ajustes' })).toBeVisible();

    // Seleciona diretamente o preset de Cox + Spline etária
    await user.click(splinePresetRadio);
    expect(splinePresetRadio).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('heading', { name: 'Exposições e ajustes' })).not.toBeInTheDocument();
    const appliedRecipe = onChange.mock.lastCall?.[0];
    expect(appliedRecipe.model).toBe('cox');
    expect(appliedRecipe.predictors.some((p: { spline?: unknown }) => Boolean(p.spline))).toBe(true);

    // Abre o popover (i) muito detalhado do preset ativo
    await user.click(
      screen.getByRole('button', {
        name: /Informações detalhadas sobre Modelo de Cox com spline cúbica em variável contínua/i,
      }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Quando usar')).toBeVisible();
    expect(within(dialog).getByText('Quando NÃO usar (contraindicações)')).toBeVisible();
    expect(within(dialog).getByText('Contexto Epidemiologia e DATASUS')).toBeVisible();
    expect(within(dialog).getByText('Minúcias técnicas configuradas')).toBeVisible();
    expect(within(dialog).getByText('Armadilhas e pressupostos')).toBeVisible();

    // Retorna para manual pelo botão do card preservando campos
    await user.click(screen.getByRole('button', { name: 'Ajustar no manual' }));
    expect(screen.getByRole('radio', { name: 'Modo manual' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('heading', { name: 'Exposições e ajustes' })).toBeVisible();
  });

  it('exibe guia multi-seções no (i) do seletor unificado em LOESS e 3 switches em Gini/HHI', async () => {
    const user = userEvent.setup();
    const { csv } = makeAdvancedExample('advanced-loess');
    const profile = buildProfileFromCsv(csv, 'loess.csv');
    const blankRecipe = defaultAdvancedRecipe('advanced-loess');

    const { unmount } = render(
      <DesignStep
        testId="advanced-loess"
        columns={profile.columns}
        columnStats={profile.columnStats}
        recipe={blankRecipe}
        onChange={vi.fn()}
        onCutpointValidity={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Sobre as opções de modo de configuração/i }));
    const popover = await screen.findByRole('dialog', { name: /Opções de modo de configuração/i });
    expect(within(popover).getByText('Curva padrão (span 0,75)')).toBeVisible();
    expect(within(popover).getAllByText('Contexto Epidemiologia e DATASUS').length).toBeGreaterThanOrEqual(1);
    unmount();

    const { csv: concCsv } = makeAdvancedExample('advanced-concentration');
    const concProfile = buildProfileFromCsv(concCsv, 'conc.csv');
    const concRecipe = defaultAdvancedRecipe('advanced-concentration');
    const onConcChange = vi.fn();
    render(
      <DesignStep
        testId="advanced-concentration"
        columns={concProfile.columns}
        columnStats={concProfile.columnStats}
        recipe={concRecipe}
        onChange={onConcChange}
        onCutpointValidity={vi.fn()}
      />,
    );

    const modeGroup = screen.getByRole('radiogroup', { name: 'Modo de configuração' });
    expect(within(modeGroup).getByRole('radio', { name: 'Modo manual' })).toBeVisible();
    expect(within(modeGroup).getByRole('radio', { name: /Desigualdade territorial/i })).toBeVisible();
    expect(within(modeGroup).getByRole('radio', { name: /Concentração por CNES/i })).toBeVisible();
  });
});
