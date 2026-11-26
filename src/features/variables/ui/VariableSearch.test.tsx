import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BookOpen } from 'lucide-react';
import catalogJson from '../catalog.json';
import { indexCatalog } from '../catalog';
import type { VariableCatalog } from '../types';
import type { TableNode } from '../datasus';
import { TableBrowser } from './TableBrowser';
import { VariableSearch } from './VariableSearch';

const index = indexCatalog(catalogJson as unknown as VariableCatalog);

describe('busca do topo → CID-10 completa', () => {
  it('oferece procurar o texto na CID-10 completa e passa o texto adiante', () => {
    const onBuscarNaCid = vi.fn();
    render(<VariableSearch index={index} selected={[]} onSelectedChange={() => {}} onBuscarNaCid={onBuscarNaCid} />);
    const campo = screen.getByRole('combobox', { name: 'Buscar qualquer variável' });
    fireEvent.focus(campo);
    fireEvent.change(campo, { target: { value: 'pneumonia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Procurar “pneumonia” na CID-10 completa' }));
    expect(onBuscarNaCid).toHaveBeenCalledWith('pneumonia');
  });

  it('sem a página ligada, a linha não aparece', () => {
    render(<VariableSearch index={index} selected={[]} onSelectedChange={() => {}} />);
    const campo = screen.getByRole('combobox', { name: 'Buscar qualquer variável' });
    fireEvent.focus(campo);
    fireEvent.change(campo, { target: { value: 'pneumonia' } });
    expect(screen.queryByRole('button', { name: /na CID-10 completa/ })).not.toBeInTheDocument();
  });

  it('o pedido abre a caixa da CID-10 com a busca já preenchida', async () => {
    const roots: TableNode[] = [{ code: 'J00-J99', label: 'Doenças do aparelho respiratório', nivel: 'capitulo', busca: 'doencas do aparelho respiratorio j00-j99', temFilhos: false }];
    render(<TableBrowser titulo="CID-10 completa (todas as doenças)" icon={BookOpen} rotuloRaiz="Capítulos da CID-10" roots={roots} all={roots}
      selected={new Set<string>()} onToggle={() => {}} selectedLabels={[]} placeholder="Buscar CID ou doença" pedido={{ consulta: 'pneumonia', n: 1 }} />);
    expect(await screen.findByDisplayValue('pneumonia')).toBeInTheDocument();
  });
});
