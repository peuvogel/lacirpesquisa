import { expect, it } from 'vitest';
import { readableAxisTitle, valueLabels } from './figureLabels';
import { apexOptions } from './ApexFigure';
import { figure } from './statisticalFigures';
import { figureCsv } from './figureExports';
it('identifica CID sem misturar os códigos originais nem inventar descrições', () => {
  const labels = valueLabels('cid10_principal', ['I219', 'I21.9', 'U99.9']);
  expect(labels.get('I219')).toMatch(/^I219 · .*infarto/i);
  expect(labels.get('I21.9')).toMatch(/^I21.9 · .*infarto/i);
  expect(labels.get('U99.9')).toBe('U99.9');
  expect(readableAxisTitle('cid10_principal')).toBe('Diagnóstico principal (CID-10)');
});
it('resolve códigos IBGE, siglas, nomes de estados, municípios e países', () => {
  const ufs = valueLabels('uf_residencia', ['29', 'BA', 'São Paulo', '??']);
  expect(ufs.get('29')).toBe('Bahia (BA)'); expect(ufs.get('BA')).toBe('Bahia (BA)'); expect(ufs.get('São Paulo')).toBe('São Paulo (SP)'); expect(ufs.has('??')).toBe(false);
  expect(valueLabels('codmun6', ['292740']).get('292740')).toContain('Salvador');
  expect(valueLabels('pais', ['BRA']).get('BRA')).toContain('Brasil');
  expect(valueLabels('idade', ['29', '35']).size).toBe(0);
  expect(valueLabels('paciente', ['A01', 'A02']).size).toBe(0);
});
it('usa nomes legíveis nos eixos e tooltip sem alterar o CSV', () => {
  const source = figure({ statistic: 't', source: 'b', version: '1' }, 'f', 'bar', 'N', 2, { descricao: '', exemplo: '', xLabel: 'uf', yLabel: 'N', series: [{ name: 'N', data: [{ x: '29', y: 2 }] }] });
  const options = apexOptions(source, 'a', 300);
  expect(options.xaxis?.labels?.formatter?.('29')).toBe('Bahia (BA)');
  expect(options.xaxis?.title?.text).toBe('Estado (UF)');
  expect(figureCsv(source)).toContain('"29"'); expect(source.series[0].data[0].x).toBe('29');
});
