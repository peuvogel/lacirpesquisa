import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BRAZIL_UF_VIEWBOX } from '@/routes/mapas/brazilUfPaths';
import { StatisticsSessionProvider } from '@/shared/session/StatisticsSessionProvider';
import { apexOptions } from './ApexFigure';
import { BrazilUfFigure, ufMapScale } from './BrazilUfFigure';
import { ChartClickEditor } from './ChartClickEditor';
import { applyChartOverrides } from './chartOverrides';
import { applyFigureAppearance, isSortableFigure } from './figureAppearance';
import { figureSvg } from './figureExports';
import {
  buildCssGradient,
  buildHeatmapColorRanges,
  computeBrazilCropViewBox,
  computeWorldContinentViewBox,
  HEATMAP_PALETTES,
  sampleGradientColor,
} from './mapGeoCrops';
import { StatisticalFigureGallery } from './StatisticalFigureGallery';
import type { FigureContext, StatisticalFigure } from './statisticalFigures';
import { brazilMapFigure, worldFigures } from './statisticalFigures';
import { WorldCountryFigure } from './WorldCountryFigure';

import { chooseOption } from '@/test/selectMenu';
const context: FigureContext = { statistic: 'teste', source: 'lacir.csv', version: '1' };

const barFigure: StatisticalFigure = {
  figure_id: 'group-outcome',
  tipo_apexcharts: 'bar',
  titulo: 'Taxa por região',
  descricao: 'Descrição',
  exemplo: 'Exemplo',
  unidade: 'taxa',
  grupo: 'regiao',
  dados_origem: ['regiao', 'taxa'],
  estatistica_id: 'teste',
  n: 4,
  nota_metodologica: 'Nota',
  fonte: 'lacir.csv',
  data_version: '1',
  xLabel: 'Região',
  yLabel: 'Taxa',
  series: [
    {
      name: 'Taxa',
      data: [
        { x: 'Norte', y: 12 },
        { x: 'Nordeste', y: 34 },
        { x: 'Sul', y: 19 },
        { x: 'Sudeste', y: 28 },
      ],
    },
  ],
};

const forestFigure: StatisticalFigure = {
  ...barFigure,
  figure_id: 'model-coefficients',
  tipo_apexcharts: 'forest',
  titulo: 'Associações',
  rowLabels: ['Idade', 'Sexo', 'CNES'],
  series: [
    { name: 'Idade', data: [{ x: 0.9, y: 0 }, { x: 1.1, y: 0 }, { x: 1.3, y: 0 }] },
    { name: 'Sexo', data: [{ x: 1.0, y: 1 }, { x: 1.5, y: 1 }, { x: 2.1, y: 1 }] },
    { name: 'CNES', data: [{ x: 0.5, y: 2 }, { x: 0.8, y: 2 }, { x: 1.1, y: 2 }] },
  ],
};

describe('BrazilUfFigure e recorte do Brasil', () => {
  it('recalcula o viewBox ao selecionar macrorregião ou somente UFs com dados', async () => {
    const user = userEvent.setup();
    const fig = brazilMapFigure(context, [
      { uf: 'BA', y: 22 },
      { uf: 'PE', y: 18 },
      { uf: 'CE', y: 25 },
    ], { outcome: 'obitos', group: 'uf', measure: 'mean' })!;

    const view = render(<BrazilUfFigure figure={fig} height={380} showLabels />);
    const svg = screen.getByRole('img', { name: /Mapa de calor do Brasil/i });
    expect(svg).toHaveAttribute('viewBox', BRAZIL_UF_VIEWBOX);

    const cropSelect = screen.getByLabelText('Recorte do mapa do Brasil');
    await chooseOption(user, cropSelect, '2');
    expect(svg.getAttribute('viewBox')).toBe(computeBrazilCropViewBox('2'));
    expect(svg.getAttribute('viewBox')).not.toBe(BRAZIL_UF_VIEWBOX);

    await chooseOption(user, cropSelect, 'with-data');
    expect(svg.getAttribute('viewBox')).toBe(
      computeBrazilCropViewBox('with-data', new Set(['BA', 'PE', 'CE'])),
    );
    expect(view.container.querySelectorAll('svg text').length).toBe(3);
  });
});

describe('WorldCountryFigure e destaque por continente', () => {
  it('destaca somente o continente escolhido no mapa-múndi e aplica recorte ao trocar modo', async () => {
    const user = userEvent.setup();
    const fig = worldFigures(context, [
      { country: 'Brasil', y: 40 },
      { country: 'Argentina', y: 30 },
      { country: 'Japão', y: 20 },
    ], { outcome: 'taxa', group: 'pais', measure: 'mean' })[0]!;

    render(<WorldCountryFigure figure={fig} height={420} />);
    const svg = screen.getByRole('img', { name: /Mapa de calor mundial/i });
    expect(svg).toHaveAttribute('viewBox', '0 0 960 470');
    expect(screen.getByText('Consulte cada país no mapa')).toBeVisible();
    expect(screen.queryByText(/Brasil destacado em verde/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Brasil \(BRA\)/ })).toHaveAttribute('stroke', '#fff');
    expect(screen.getByRole('button', { name: /Brasil \(BRA\)/ })).toHaveAttribute('stroke-width', '0.45');

    await chooseOption(user, screen.getByLabelText('Região do mapa mundial'), 'South America');
    expect(screen.getByText('América do Sul em destaque')).toBeVisible();
    // Brasil permanece visível com opacidade total; Japão fica atenuado fora do continente
    expect(screen.getByRole('button', { name: /Brasil \(BRA\)/ })).toHaveAttribute('opacity', '1');
    expect(screen.getByRole('button', { name: /Japão \(JPN\)/ })).toHaveAttribute('opacity', '0.3');

    await chooseOption(user, screen.getByLabelText('Modo de exibição do continente'), 'crop');
    expect(svg).toHaveAttribute('viewBox', computeWorldContinentViewBox('South America'));
  });
});

describe('Personalização: ocultar barras, ordenar e subtítulo CID-10', () => {
  it('filtra e ordena barras no ApexFigure e reindexa gráficos forest', () => {
    const filteredBar = applyFigureAppearance(barFigure, {
      hiddenCategories: ['Norte', 'Sul'],
      sortOrder: 'desc',
    });
    expect(filteredBar.series[0]!.data.map((pt) => pt.x)).toEqual(['Nordeste', 'Sudeste']);

    const filteredForest = applyFigureAppearance(forestFigure, {
      hiddenCategories: ['Sexo'],
      sortOrder: 'alpha_asc',
    });
    expect(filteredForest.rowLabels).toEqual(['CNES', 'Idade']);
    expect(filteredForest.series.map((row) => row.data[0]!.y)).toEqual([0, 1]);

    const boxFigure: StatisticalFigure = {
      ...barFigure,
      figure_id: 'outcome-boxplot',
      tipo_apexcharts: 'boxPlot',
      titulo: 'Boxplot por região',
      series: [
        {
          name: 'Distribuição',
          type: 'boxPlot',
          data: [
            { x: 'Norte', y: [1, 3, 5, 8, 10] },
            { x: 'Nordeste', y: [10, 15, 22, 28, 35] },
            { x: 'Sul', y: [4, 7, 11, 14, 18] },
          ],
        },
        {
          name: 'Valores extremos',
          type: 'scatter',
          data: [{ x: 'Norte', y: 15 }, { x: 'Nordeste', y: 42 }],
        },
      ],
    };
    expect(isSortableFigure(boxFigure)).toBe(true);
    const sortedBox = applyFigureAppearance(boxFigure, { sortOrder: 'desc' });
    expect(sortedBox.series[0]!.data.map((pt) => pt.x)).toEqual(['Nordeste', 'Sul', 'Norte']);
    expect(sortedBox.series[1]!.data.map((pt) => pt.x)).toEqual(['Nordeste', 'Norte']);

    const histogramFigure: StatisticalFigure = {
      ...barFigure,
      figure_id: 'outcome-histogram',
      titulo: 'Distribuição do desfecho',
    };
    const scatterFigure: StatisticalFigure = {
      ...barFigure,
      figure_id: 'exposure-outcome',
      tipo_apexcharts: 'scatter',
      titulo: 'Dispersão',
    };
    const pHeatmapFigure: StatisticalFigure = {
      ...barFigure,
      figure_id: 'posthoc-heatmap',
      tipo_apexcharts: 'heatmap',
      heatmapPValues: true,
    };
    expect(isSortableFigure(barFigure)).toBe(true);
    expect(isSortableFigure(histogramFigure)).toBe(false);
    expect(isSortableFigure(scatterFigure)).toBe(false);
    expect(isSortableFigure(pHeatmapFigure)).toBe(false);
  });

  it('exibe botão rápido de reordenação no card do gráfico somente quando conveniente e oculta no histograma', async () => {
    const user = userEvent.setup();
    const histogramFigure: StatisticalFigure = {
      ...barFigure,
      figure_id: 'outcome-histogram',
      titulo: 'Histograma contínuo',
    };

    render(
      <StatisticsSessionProvider>
        <StatisticalFigureGallery figures={[barFigure, histogramFigure]} />
      </StatisticsSessionProvider>,
    );

    expect(screen.getByRole('button', { name: 'Ordenar Taxa por região' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ordenar Histograma contínuo' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ordenar Taxa por região' }));
    await user.click(await screen.findByRole('button', { name: 'Maior → menor' }));
    expect(screen.getByRole('button', { name: 'Ordenar Taxa por região' })).toHaveTextContent('Maior → menor');
  });

  it('oculta categorias via eye toggle no ChartClickEditor e no Chart.js applyChartOverrides', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const chart = {
      type: 'bar' as const,
      ariaLabel: 'Comparação',
      data: {
        labels: ['Norte', 'Nordeste', 'Sul'],
        datasets: [{ label: 'Taxa', data: [10, 20, 30], backgroundColor: ['#111111', '#222222', '#333333'] }],
      },
      options: {},
    };

    render(<ChartClickEditor chart={chart} overrides={{}} onChange={onChange} embedded />);
    await user.click(screen.getByRole('checkbox', { name: 'Exibir barra Nordeste' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ hiddenCategories: ['Nordeste'] }));
    await chooseOption(user, screen.getByLabelText('Ordenação das categorias'), 'desc');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ sortOrder: 'desc' }));

    const overridden = applyChartOverrides(chart, {
      hiddenCategories: ['Nordeste'],
      subtitle: 'CID-10: I21-I22 · Infarto agudo do miocárdio',
    });
    expect(overridden.data.labels).toEqual(['Norte', 'Sul']);
    expect(overridden.data.datasets[0]!.data).toEqual([10, 30]);
    expect(overridden.data.datasets[0]!.backgroundColor).toEqual(['#111111', '#333333']);
  });

  it('inclui subtítulo clínico (CID-10) na exportação SVG', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const serialized = figureSvg(svg, 'Mapa do Brasil', [], 'CID-10: J12-J18 · Pneumonia');
    expect(serialized).toContain('Mapa do Brasil');
    expect(serialized).toContain('CID-10: J12-J18 · Pneumonia');
  });
  it('exporta os eixos com contraste no papel sem alterar o gráfico transparente exibido', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.innerHTML = '<text fill="#A1A1AA">Eixo</text><text fill="#ffffff">Valor dentro da barra</text><line class="apexcharts-gridline" stroke="rgba(255,255,255,0.08)" />';
    const exported = new DOMParser().parseFromString(figureSvg(svg, 'Resultado'), 'image/svg+xml');
    // Documento XML do DOMParser (sem defaultView): os atributos são lidos direto, não pelo jest-dom.
    expect(exported.querySelector('parsererror')).toBeNull();
    expect(exported.querySelector('svg > rect')?.getAttribute('fill')).toBe('#ffffff');
    const labels = exported.querySelectorAll('text');
    expect([...labels].find((label) => label.textContent === 'Eixo')?.getAttribute('fill')).toBe('#475569');
    expect([...labels].find((label) => label.textContent === 'Valor dentro da barra')?.getAttribute('fill')).toBe('#ffffff');
    expect(svg.querySelector('text')).toHaveAttribute('fill', '#A1A1AA');
  });
});

describe('Modo gradiente multitons e cores personalizáveis no heatmap', () => {
  const heatmapFigure: StatisticalFigure = {
    ...barFigure,
    figure_id: 'temporal-heatmap',
    tipo_apexcharts: 'heatmap',
    titulo: 'Heatmap de risco por região',
    xLabel: 'Ano',
    yLabel: 'Região',
    series: [
      { name: 'Norte', data: [{ x: '2021', y: 10 }, { x: '2022', y: 40 }] },
      { name: 'Nordeste', data: [{ x: '2021', y: 65 }, { x: '2022', y: 95 }] },
    ],
  };

  it('interpola múltiplos tons térmicos (verde claro até vermelho escuro) e gera gradiente vs faixas', () => {
    const stops = HEATMAP_PALETTES.thermal.stops;
    expect(stops).toEqual(['#bbf7d0', '#fde047', '#fb923c', '#ef4444', '#7f1d1d']);
    expect(sampleGradientColor(stops, 0)).toBe('#bbf7d0');
    expect(sampleGradientColor(stops, 0.25)).toBe('#fde047');
    expect(sampleGradientColor(stops, 0.5)).toBe('#fb923c');
    expect(sampleGradientColor(stops, 0.75)).toBe('#ef4444');
    expect(sampleGradientColor(stops, 1)).toBe('#7f1d1d');

    const gradRanges = buildHeatmapColorRanges([10, 40, 65, 95], stops, 'gradient');
    const bandRanges = buildHeatmapColorRanges([10, 40, 65, 95], stops, 'bands');
    expect(gradRanges).toHaveLength(24);
    expect(bandRanges).toHaveLength(5);
    // Legenda em português: vírgula decimal e travessão curto, sem "0.0123 - 0.0456".
    expect(bandRanges.map((r) => r.name)).toEqual(['10–27', '27–44', '44–61', '61–78', '78–95']);
    // Texto da célula: escuro no verde-claro do início da paleta, branco no vinho do fim.
    expect(bandRanges[0]!.foreColor).toBe('#0f172a');
    expect(bandRanges.at(-1)!.foreColor).toBe('#ffffff');

    const opts = apexOptions(heatmapFigure, 'hm-1', 320, {
      heatmapScaleMode: 'gradient',
      heatmapPalette: 'thermal',
      heatmapGradientStops: [...stops],
    });
    expect(opts.plotOptions?.heatmap?.shadeIntensity).toBe(0);
    expect(opts.plotOptions?.heatmap?.colorScale?.ranges).toHaveLength(24);

    const scale = ufMapScale([0, 50, 100], undefined, undefined, stops, 'gradient');
    expect(scale.color(0)).toBe('#bbf7d0');
    expect(scale.color(50)).toBe('#fb923c');
    expect(scale.color(100)).toBe('#7f1d1d');
    expect(scale.gradientCss).toBe(buildCssGradient(stops, 'gradient'));
  });

  it('permite ativar modo gradiente no heatmap, adicionar/inverter tons e personalizar qualquer cor no editor', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <StatisticsSessionProvider>
        <StatisticalFigureGallery figures={[heatmapFigure]} />
      </StatisticsSessionProvider>,
    );

    expect(container.querySelector('.lacir-figure-dashboard .lacir-figure-card .lacir-figure__canvas .lacir-figure__plot')).toBeInTheDocument();

    const quickGradBtn = screen.getByRole('button', { name: /Ativar modo gradiente em Heatmap de risco por região/i });
    await user.click(quickGradBtn);
    expect(screen.getByRole('button', { name: /Desativar modo gradiente em Heatmap de risco por região/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Escala do mapa de calor: 10 a 95')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Editar Heatmap de risco por região/i }));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByLabelText('Modo de escala do mapa de calor')).toHaveValue('gradient');
    expect(within(dialog).getByText('Cores do gradiente (5 tons)')).toBeVisible();

    const firstColor = within(dialog).getByRole('button', { name: 'Cor 1 (menor valor) do gradiente' });
    await user.click(firstColor);
    const hexInput = await screen.findByLabelText('Código da cor');
    await user.clear(hexInput);
    await user.type(hexInput, '#10b981');
    await user.keyboard('{Escape}');
    expect(within(dialog).getByRole('button', { name: 'Cor 1 (menor valor) do gradiente' })).toHaveAttribute('data-color', '#10b981');

    await user.click(within(dialog).getByRole('button', { name: '+ Adicionar tom' }));
    expect(within(dialog).getByText('Cores do gradiente (6 tons)')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Inverter' }));
    expect(within(dialog).getByRole('button', { name: 'Cor 1 (menor valor) do gradiente' })).toHaveAttribute('data-color', '#7f1d1d');
    expect(within(dialog).getByRole('button', { name: 'Cor 6 (maior valor) do gradiente' })).toHaveAttribute('data-color', '#10b981');

    await chooseOption(user, within(dialog).getByLabelText('Modo de escala do mapa de calor'), 'bands');
    expect(within(dialog).getByLabelText('Modo de escala do mapa de calor')).toHaveValue('bands');
  });
});
