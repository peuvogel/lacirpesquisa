const normalizeUncached = (text: string) => text.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Os nomes da taxonomia são sempre os mesmos (~8 mil): normaliza cada um uma
// vez. Sem isso a busca da árvore renormalizava tudo a cada tecla.
const normalizedCache = new Map<string, string>();
export const normalizeTaxonomySearch = (text: string) => {
    let value = normalizedCache.get(text);
    if (value === undefined) {
        value = normalizeUncached(text);
        if (normalizedCache.size > 50_000) normalizedCache.clear();
        normalizedCache.set(text, value);
    }
    return value;
};

const shortcuts: Record<string, string> = {
    ira: 'lesao renal aguda', lra: 'lesao renal aguda',
    dm: 'diabetes mellitus', dm1: 'diabetes mellitus tipo 1', dm2: 'diabetes mellitus tipo 2',
};

/** Exact disease names/aliases precede substrings such as IRA in "respiratória". */
export function taxonomySearchScore(label: string, aliases: readonly string[] = [], query: string): number {
    const q=normalizeTaxonomySearch(query), name=normalizeTaxonomySearch(label);
    if (!q) return 0;
    if (shortcuts[q] === name) return 120;
    const values=[name,...aliases.map(normalizeTaxonomySearch)];
    if (name===q) return 110;
    if (values.includes(q)) return 100;
    if (values.some(value=>value.startsWith(q))) return 80;
    if (values.some(value=>q.split(' ').every(token=>value.split(' ').includes(token)))) return 60;
    return values.some(value=>q.split(' ').every(token=>value.includes(token))) ? 40 : 0;
}
