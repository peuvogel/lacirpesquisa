import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import TopicTreeSelector from './TopicTreeSelector';
import type { TopicNode } from './types';

const TREE: TopicNode[] = [
    {
        id: 'clinica',
        label: 'Clínica Médica',
        level: 'specialty',
        count: 1200,
        children: [
            {
                id: 'clinica/cardio',
                label: 'Cardiologia',
                level: 'theme',
                count: 320,
                children: [
                    { id: 'clinica/cardio/arritmias', label: 'Arritmias', level: 'subfocus', count: 80 },
                    { id: 'clinica/cardio/ic', label: 'Insuficiência cardíaca', level: 'subfocus', count: 60 },
                ],
            },
        ],
    },
];

describe('TopicTreeSelector', () => {
    it('seleciona e desmarca todos os itens sem tratar a seleção vazia como todos', () => {
        const nodes: TopicNode[] = [
            { id: 'a', label: 'Histograma', level: 'theme' },
            { id: 'b', label: 'Dispersão', level: 'theme' },
        ];
        const onToggle = vi.fn();
        const { rerender } = render(<TopicTreeSelector nodes={nodes} selected={[]} onToggle={onToggle} selectionMode="items" />);
        expect(screen.getByRole('checkbox', { name: 'Todos' })).toHaveAttribute('aria-checked', 'false');
        fireEvent.click(screen.getByRole('checkbox', { name: 'Todos' }));
        expect(onToggle).toHaveBeenLastCalledWith(['a', 'b']);
        rerender(<TopicTreeSelector nodes={nodes} selected={['a', 'b']} onToggle={onToggle} selectionMode="items" />);
        expect(screen.getByRole('checkbox', { name: 'Todos' })).toHaveAttribute('aria-checked', 'true');
        fireEvent.click(screen.getByRole('checkbox', { name: 'Todos' }));
        expect(onToggle).toHaveBeenLastCalledWith([]);
    });

    it('ranks exact clinical shortcuts before incidental matches and preserves full topic selection during search', () => {
        const onToggle = vi.fn();
        const nodes: TopicNode[] = [{id:'resp',label:'Infeções respiratórias',level:'specialty',count:0},
            {id:'nefro',label:'Nefrologia',level:'specialty',count:0,children:[{id:'nefro/lra',label:'Lesão renal aguda',aliases:['IRA','LRA'],level:'theme',count:0,children:[{id:'nefro/lra/diagnostico',label:'Diagnóstico',level:'subfocus',count:0}]}]}];
        render(<TopicTreeSelector nodes={nodes} selected={[]} onToggle={onToggle} />);
        fireEvent.change(screen.getByRole('textbox'), {target:{value:'ira'}});
        expect(screen.getAllByRole('checkbox')[0]).toHaveAccessibleName(/Lesão renal aguda/);
        fireEvent.click(screen.getAllByRole('checkbox')[0]);
        expect(onToggle).toHaveBeenLastCalledWith(['nefro/lra','nefro/lra/diagnostico']);
    });

    it('keeps expanded parent controls in a sticky stack and allows collapsing a nested branch', () => {
        render(<TopicTreeSelector nodes={TREE} selected={[]} onToggle={vi.fn()} />);
        fireEvent.click(screen.getByRole('button', {name:'Expandir Clínica Médica'}));
        fireEvent.click(screen.getByRole('button', {name:'Expandir Cardiologia'}));
        const root=screen.getByRole('checkbox',{name:/Clínica Médica/}).parentElement!;
        const child=screen.getByRole('checkbox',{name:/Cardiologia/}).parentElement!;
        expect(root).toHaveClass('mn-tree-row--sticky');
        expect(child).toHaveClass('mn-tree-row--sticky');
        expect(root).toHaveStyle({top:'0px'});
        expect(child).toHaveStyle({top:'32px'});
        fireEvent.click(screen.getByRole('button',{name:'Recolher Cardiologia'}));
        expect(screen.getByRole('button',{name:'Expandir Cardiologia'})).toHaveAttribute('aria-expanded','false');
    });
    it('com erro de digitação ainda acha o tópico, marca e mostra os vizinhos', () => {
        const onToggle = vi.fn();
        const leaf = (id: string, label: string): TopicNode => ({ id, label, level: 'subfocus', count: 0, children: [] });
        const tree: TopicNode[] = [{ id: 'cm', label: 'Clínica Médica', level: 'specialty', count: 0, children: [
            { id: 'cm/pn', label: 'Pneumologia', level: 'theme', count: 0, children: [
                { id: 'cm/pn/di', label: 'Doenças intersticiais', level: 'subfocus', count: 0, children: [
                    { id: 'cm/pn/di/pc', label: 'Pneumoconioses', level: 'subfocus', count: 0, children: [leaf('cm/pn/di/pc/as', 'Asbestose'), leaf('cm/pn/di/pc/si', 'Silicose')] },
                ] },
            ] },
        ] }];
        render(<TopicTreeSelector nodes={tree} selected={[]} onToggle={onToggle} />);
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'avestose' } });
        expect(screen.getByText('Você quis dizer')).toBeInTheDocument();
        expect(screen.getByText('Relacionados')).toBeInTheDocument();
        expect(screen.getByRole('checkbox', { name: /Silicose/ })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('checkbox', { name: /Asbestose/ }));
        expect(onToggle).toHaveBeenLastCalledWith(['cm/pn/di/pc/as']);
        // Só diz que não achou quando não há nada parecido.
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'xyzqwk' } });
        expect(screen.getByText('Nenhum tópico encontrado')).toBeInTheDocument();
    });

    it('finds canonical names through aliases and accents and lets zero-count topics be selected', () => {
        const onToggle = vi.fn();
        const node: TopicNode = { id: 'go/somp', label: 'Síndrome ovariana metabólica poliendócrina', aliases: ['SOMP', 'Síndrome dos ovários policísticos'], level: 'subfocus', count: 0 };
        render(<TopicTreeSelector nodes={[node]} selected={[]} onToggle={onToggle} />);
        for (const query of ['somp', 'sindrome dos ovarios policisticos', 'metabolica poliendocrina']) {
            fireEvent.change(screen.getByRole('textbox'), { target: { value: query } });
            fireEvent.click(screen.getByRole('checkbox', { name: /Síndrome ovariana metabólica poliendócrina/ }));
            expect(onToggle).toHaveBeenLastCalledWith(['go/somp']);
        }
    });

    it('has no folder, report or target icons', () => {
        const { container } = render(<TopicTreeSelector nodes={TREE} selected={[]} onToggle={vi.fn()} />);

        expect(container.querySelector('.lucide-folder, .lucide-file-text, .lucide-target')).toBeNull();
    });

    it('selecting only checks the box and brightens the name — the row is not painted', () => {
        const onToggle = vi.fn();
        const { rerender } = render(<TopicTreeSelector nodes={TREE} selected={[]} onToggle={onToggle} />);

        fireEvent.click(screen.getByRole('checkbox', { name: /clínica médica/i }));
        expect(onToggle).toHaveBeenCalledWith([
            'clinica',
            'clinica/cardio',
            'clinica/cardio/arritmias',
            'clinica/cardio/ic',
        ]);

        rerender(<TopicTreeSelector nodes={TREE} selected={['clinica', 'clinica/cardio', 'clinica/cardio/arritmias', 'clinica/cardio/ic']} onToggle={onToggle} />);

        const row = screen.getByRole('checkbox', { name: /clínica médica/i });
        expect(row).toHaveAttribute('aria-checked', 'true');
        expect(row.querySelector('[data-checked="true"]')).not.toBeNull();
        expect(screen.getByText('Clínica Médica')).toHaveClass('text-white');
        expect(row.parentElement?.className).not.toMatch(/violet|bg-/);
    });

    it('links expanded children with a rail and dots, lighting the selected dot', () => {
        render(
            <TopicTreeSelector
                nodes={TREE}
                selected={['clinica/cardio/arritmias']}
                onToggle={vi.fn()}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Expandir Clínica Médica' }));
        fireEvent.click(screen.getByRole('button', { name: 'Expandir Cardiologia' }));

        const groups = screen.getAllByRole('group');
        expect(groups).toHaveLength(2);
        for (const group of groups) expect(group).toHaveClass('border-l');

        const arritmiasRow = screen.getByRole('checkbox', { name: /arritmias/i }).parentElement!;
        const icRow = screen.getByRole('checkbox', { name: /insuficiência cardíaca/i }).parentElement!;
        const dot = (row: HTMLElement) => row.querySelector('span.rounded-full[aria-hidden="true"]');

        expect(dot(arritmiasRow)).toHaveClass('bg-white');
        expect(dot(icRow)).not.toHaveClass('bg-white');
        // O pai com só um filho marcado fica parcial, sem pintar a linha.
        expect(screen.getByRole('checkbox', { name: /cardiologia/i })).toHaveAttribute('aria-checked', 'mixed');
    });

    it('clicar no caminho do resultado leva o tópico para a árvore aberta', async () => {
        render(<TopicTreeSelector nodes={TREE} selected={[]} onToggle={vi.fn()} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        fireEvent.change(input, { target: { value: 'arritm' } });
        fireEvent.click(screen.getByRole('button', { name: 'Ver Cardiologia na árvore' }));
        expect(input.value).toBe('');
        expect(screen.getByRole('button', { name: 'Recolher Clínica Médica' })).toBeInTheDocument();
        // Depois de chegar, o próprio tópico abre.
        expect(await screen.findByRole('button', { name: 'Recolher Cardiologia' }, { timeout: 1500 })).toBeInTheDocument();
    });

    it('repousar num tópico com algo marcado mostra o que está marcado; clicar some com a dica', () => {
        vi.useFakeTimers();
        try {
            render(<TopicTreeSelector nodes={TREE} selected={['clinica/cardio/arritmias']} onToggle={vi.fn()} />);
            const row = document.querySelector('[data-topic-row="clinica"]')!;
            fireEvent.pointerEnter(row);
            act(() => { vi.advanceTimersByTime(1100); });
            const peek = screen.getByTestId('topic-selection-peek');
            expect(peek).toHaveTextContent('Marcados em Clínica Médica:');
            expect(peek).toHaveTextContent('Arritmias');
            fireEvent.pointerDown(row);
            expect(screen.queryByTestId('topic-selection-peek')).toBeNull();
            // Mudo até sair: entrar de novo sem ter saído não reabre.
            fireEvent.pointerEnter(row);
            act(() => { vi.advanceTimersByTime(1100); });
            expect(screen.queryByTestId('topic-selection-peek')).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it('galho inteiro marcado mostra só os filhos imediatos', () => {
        vi.useFakeTimers();
        try {
            const all = ['clinica', 'clinica/cardio', 'clinica/cardio/arritmias', 'clinica/cardio/ic'];
            render(<TopicTreeSelector nodes={TREE} selected={all} onToggle={vi.fn()} />);
            fireEvent.pointerEnter(document.querySelector('[data-topic-row="clinica"]')!);
            act(() => { vi.advanceTimersByTime(1100); });
            const peek = screen.getByTestId('topic-selection-peek');
            expect(peek).toHaveTextContent('Cardiologia');
            expect(peek).not.toHaveTextContent('Arritmias');
        } finally {
            vi.useRealTimers();
        }
    });

    it('configura marquee horizontal no hover apenas quando há overflow do texto', () => {
        render(<TopicTreeSelector nodes={TREE} selected={[]} onToggle={vi.fn()} />);
        const row = document.querySelector('[data-topic-row="clinica"]') as HTMLElement;
        const label = row.querySelector('.mn-hover-marquee') as HTMLElement;
        expect(label).toBeTruthy();

        let scrollW = 240;
        let clientW = 140;
        Object.defineProperty(label, 'scrollWidth', { configurable: true, get: () => scrollW });
        Object.defineProperty(label, 'clientWidth', { configurable: true, get: () => clientW });

        fireEvent.pointerEnter(row);
        expect(label.dataset.marqueeOverflow).toBe('true');
        expect(label.style.getPropertyValue('--mn-marquee-shift')).toBe('-108px');
        expect(label.style.getPropertyValue('--mn-marquee-duration')).not.toBe('');

        scrollW = 120;
        clientW = 140;
        fireEvent.pointerEnter(row);
        expect(label.dataset.marqueeOverflow).toBeUndefined();
        expect(label.style.getPropertyValue('--mn-marquee-shift')).toBe('');
        expect(label.style.getPropertyValue('--mn-marquee-duration')).toBe('');
    });
});
