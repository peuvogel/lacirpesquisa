// Busca "como a da Netflix" sobre a taxonomia: quando o texto digitado não acha
// (quase) nada, ainda assim entrega o que a pessoa provavelmente queria.
//
//   typos    "abestose", "avestose" → Asbestose
//   related  Asbestose → Pneumoconioses, Silicose, Mesotelioma pleural
//            "dor de cabeça" → Cefaleias
//
// Quem chama continua dono dos resultados diretos (cada busca tem o seu critério)
// e só passa quais foram: aqui nada repete o que já apareceu. O índice é montado
// uma vez por catálogo, na primeira busca; nada aqui roda por render.
import { normalizeTaxonomySearch } from './taxonomySearch';

export interface NearbyDoc {
    id: string;
    label: string;
    aliases?: readonly string[];
    parentId?: string | null;
}

export interface NearbyResult {
    /** Ids do que parece ser o que a pessoa quis escrever, do mais provável ao menos. */
    typos: string[];
    /** Ids de temas vizinhos, sem repetir `typos` nem os diretos. */
    related: string[];
}

const EMPTY: NearbyResult = { typos: [], related: [] };

/** Com isso de resultados diretos já se achou o que queria: não há o que sugerir. */
const ENOUGH_DIRECT = 3;
/** Até aqui a lista está magra e cabe mostrar vizinhos. */
const FEW_RESULTS = 5;
const TYPO_LIMIT = 12;
const RELATED_LIMIT = 8;
/** Em quantos temas uma palavra ainda conta como rara o bastante para ligar dois deles. */
const RARE_WORD = 8;

// ─── Distância de edição ponderada ──────────────────────────────────────────
// Em "unidades": 4 = uma letra errada comum. Erro de som (b/v, s/z) e tecla vizinha
// custam menos, e por isso "avestose" fica perto de "asbestose" e longe do resto.
const INDEL = 4;
const REPEATED_LETTER = 2;
const TRANSPOSE = 3;
const SOUND_ALIKE = 2;
const NEIGHBOR_KEY = 3;
const SUBSTITUTE = 4;

const ALPHABET = 36;
const codeOf = (char: number) => (char >= 97 && char <= 122 ? char - 97 : char >= 48 && char <= 57 ? char - 22 : -1);

const SUBSTITUTION = (() => {
    const table = new Uint8Array(ALPHABET * ALPHABET).fill(SUBSTITUTE);
    const set = (pairs: string, cost: number) => {
        for (const pair of pairs.split(' ')) {
            const a = codeOf(pair.charCodeAt(0));
            const b = codeOf(pair.charCodeAt(1));
            // Tecla vizinha não pode encarecer um par que já soa igual.
            table[a * ALPHABET + b] = Math.min(table[a * ALPHABET + b], cost);
            table[b * ALPHABET + a] = Math.min(table[b * ALPHABET + a], cost);
        }
    };
    set('qw we er rt ty yu ui io op as sd df fg gh hj jk kl zx xc cv vb bn nm qa ws ed rf tg yh uj ik ol az sx dc fv gb hn jm', NEIGHBOR_KEY);
    set('bv sz cs ck cq kq gj xs xz xc iy ei ou mn fv dt pb ul', SOUND_ALIKE);
    for (let i = 0; i < ALPHABET; i += 1) table[i * ALPHABET + i] = 0;
    return table;
})();

const MAX_WORD = 48;
const rowA = new Uint16Array(MAX_WORD + 2);
const rowB = new Uint16Array(MAX_WORD + 2);
const rowC = new Uint16Array(MAX_WORD + 2);

/**
 * Damerau-Levenshtein restrita. `whole` compara a palavra inteira; `prefix` aceita
 * que a palavra do catálogo continue depois, porque a pessoa ainda está digitando.
 * Passou de `limit` em toda a linha, desiste: é o que torna a varredura barata.
 */
function editCosts(query: string, word: string, limit: number): { whole: number; prefix: number } {
    const m = Math.min(query.length, MAX_WORD);
    const n = Math.min(word.length, MAX_WORD);
    let prev2 = rowA;
    let prev = rowB;
    let current = rowC;
    prev[0] = 0;
    for (let j = 1; j <= n; j += 1) {
        const repeated = j > 1 && word.charCodeAt(j - 1) === word.charCodeAt(j - 2);
        prev[j] = prev[j - 1] + (repeated ? REPEATED_LETTER : INDEL);
    }
    for (let i = 1; i <= m; i += 1) {
        const qc = query.charCodeAt(i - 1);
        const qi = codeOf(qc);
        const qRepeated = i > 1 && qc === query.charCodeAt(i - 2);
        current[0] = prev[0] + (qRepeated ? REPEATED_LETTER : INDEL);
        let rowMin = current[0];
        for (let j = 1; j <= n; j += 1) {
            const wc = word.charCodeAt(j - 1);
            const wi = codeOf(wc);
            const wRepeated = j > 1 && wc === word.charCodeAt(j - 2);
            const sub = qc === wc ? 0 : qi < 0 || wi < 0 ? SUBSTITUTE : SUBSTITUTION[qi * ALPHABET + wi];
            let best = prev[j - 1] + sub;
            const del = prev[j] + (qRepeated ? REPEATED_LETTER : INDEL);
            if (del < best) best = del;
            const ins = current[j - 1] + (wRepeated ? REPEATED_LETTER : INDEL);
            if (ins < best) best = ins;
            if (i > 1 && j > 1 && qc === word.charCodeAt(j - 2) && query.charCodeAt(i - 2) === wc) {
                const swap = prev2[j - 2] + TRANSPOSE;
                if (swap < best) best = swap;
            }
            current[j] = best;
            if (best < rowMin) rowMin = best;
        }
        if (rowMin > limit) return { whole: Infinity, prefix: Infinity };
        const recycled = prev2;
        prev2 = prev;
        prev = current;
        current = recycled;
    }
    let prefix = Infinity;
    for (let j = 0; j <= n; j += 1) if (prev[j] < prefix) prefix = prev[j];
    return { whole: prev[n], prefix };
}

/** Quanto erro uma palavra aceita: curta quase nada, senão vira qualquer coisa. */
const wholeWordLimit = (length: number) => (length < 4 ? 0 : length < 6 ? 4 : length < 9 ? 8 : length < 13 ? 10 : 12);
const prefixLimit = (length: number) => (length < 5 ? 0 : length < 7 ? 4 : length < 9 ? 6 : 8);

/** Mesma pronúncia em português: "esquisofrenia"/"esquizofrenia", "neumonia"/"pneumonia". */
export function phoneticKey(word: string): string {
    return word
        .replace(/^pn/, 'n').replace(/^ps/, 's').replace(/^mn/, 'n').replace(/^gn/, 'n')
        .replace(/ph/g, 'f').replace(/th/g, 't').replace(/rh/g, 'r')
        .replace(/sch|ch|sh/g, 'x').replace(/lh/g, 'L').replace(/nh/g, 'N').replace(/h/g, '')
        .replace(/[sx]c(?=[ei])/g, 's').replace(/c(?=[ei])/g, 's').replace(/qu|q|c|k/g, 'k')
        .replace(/g(?=[ei])/g, 'j').replace(/z/g, 's').replace(/y/g, 'i').replace(/w/g, 'v')
        .replace(/m(?=[pb])/g, 'n').replace(/([a-z])\1+/g, '$1');
}

const letterMask = (word: string) => {
    let mask = 0;
    for (let i = 0; i < word.length; i += 1) {
        const code = codeOf(word.charCodeAt(i));
        if (code >= 0) mask |= 1 << (code % 32);
    }
    return mask;
};

const popCount = (value: number) => {
    let bits = value;
    let count = 0;
    while (bits) {
        bits &= bits - 1;
        count += 1;
    }
    return count;
};

// ─── Conceitos: quem escreve em linguagem leiga ─────────────────────────────
// Sinônimo do catálogo aponta para um tópico; isto liga uma ideia a uma família
// inteira de tópicos, pelo radical. Conferido contra o catálogo em teste.
export const CONCEPTS: readonly { terms: readonly string[]; stems: readonly string[] }[] = [
    { terms: ['dor de cabeca'], stems: ['cefale', 'enxaquec'] },
    { terms: ['pressao alta'], stems: ['hipertens'] },
    { terms: ['pressao baixa'], stems: ['hipotens'] },
    { terms: ['acucar no sangue', 'acucar alto', 'glicose alta'], stems: ['diabet', 'hiperglic'] },
    { terms: ['derrame', 'derrame cerebral'], stems: ['acidente vascular', 'cerebrovascular'] },
    { terms: ['rim', 'rins'], stems: ['renal', 'renais', 'nefr', 'glomerul'] },
    { terms: ['coracao'], stems: ['cardi', 'coronar', 'miocard'] },
    { terms: ['dor no peito', 'dor toracica'], stems: ['dor torac', 'angina est', 'angina inst', 'sindrome coronar'] },
    { terms: ['pulmao', 'pulmoes'], stems: ['pulmon', 'pneum'] },
    { terms: ['falta de ar'], stems: ['dispne', 'insuficiencia respirat'] },
    { terms: ['figado'], stems: ['hepat', 'cirrose'] },
    { terms: ['cerebro', 'encefalo'], stems: ['cerebr', 'encefal'] },
    { terms: ['pele'], stems: ['dermat', 'cutane'] },
    { terms: ['osso', 'ossos'], stems: ['osse', 'osteo', 'fratur'] },
    { terms: ['sangue'], stems: ['hemat', 'anemi', 'hemorrag'] },
    { terms: ['barriga', 'dor na barriga'], stems: ['abdom'] },
    { terms: ['estomago'], stems: ['gastr'] },
    { terms: ['intestino'], stems: ['intestin', 'enter', 'colon', 'colit'] },
    { terms: ['crianca', 'criancas', 'infancia', 'bebe'], stems: ['pediatr', 'crianca', 'neonat', 'lactent'] },
    { terms: ['gravidez', 'gravida', 'gestante'], stems: ['gestac', 'obstetr', 'gravidez'] },
    { terms: ['olho', 'olhos'], stems: ['oftalm', 'ocular', 'retin'] },
    { terms: ['ouvido', 'orelha'], stems: ['otite', 'auditiv', 'audicao'] },
    { terms: ['nariz'], stems: ['nasal', 'rinit', 'rinoss'] },
    { terms: ['garganta'], stems: ['faring', 'amigdal', 'laring'] },
    { terms: ['desmaio'], stems: ['sincop'] },
    { terms: ['convulsao', 'ataque epileptico'], stems: ['epilep', 'convuls'] },
    { terms: ['tontura'], stems: ['vertig', 'tontura'] },
    { terms: ['azia'], stems: ['refluxo', 'dispeps'] },
    { terms: ['cancer', 'tumor', 'tumores'], stems: ['neoplas', 'carcinom', 'tumor', 'linfom', 'leucem'] },
    { terms: ['amianto', 'asbesto'], stems: ['asbest', 'amianto', 'pneumocon'] },
    { terms: ['cigarro', 'tabaco', 'fumo', 'fumar'], stems: ['tabag', 'nicotin'] },
    { terms: ['bebida', 'alcoolismo', 'cachaca'], stems: ['alcool'] },
    { terms: ['esquecimento', 'memoria ruim', 'perda de memoria'], stems: ['demenc', 'alzheimer', 'amnes', 'cognitiv'] },
    { terms: ['idoso', 'idosos', 'velhice'], stems: ['geriatr', 'idos'] },
    { terms: ['colesterol', 'gordura no sangue'], stems: ['dislipid', 'colesterol', 'hipercolesterol'] },
    { terms: ['urina', 'xixi'], stems: ['urin', 'cistit', 'pielonefr'] },
    { terms: ['verme', 'vermes', 'lombriga'], stems: ['helmint', 'parasit', 'ascarid'] },
    { terms: ['fungo', 'fungos', 'micose'], stems: ['micose', 'fung'] },
    { terms: ['alergia'], stems: ['alerg', 'anafilax'] },
    { terms: ['vacina', 'vacinas'], stems: ['vacin', 'imuniz'] },
    { terms: ['dor nas costas'], stems: ['lombalg', 'lombar'] },
    { terms: ['insonia', 'sono ruim'], stems: ['insoni', 'sono'] },
    { terms: ['menstruacao'], stems: ['menstru', 'amenorr', 'sangramento uterino'] },
];

// ─── Índice ─────────────────────────────────────────────────────────────────
const STOPWORDS = new Set(['a', 'o', 'e', 'as', 'os', 'de', 'da', 'do', 'das', 'dos', 'em', 'na', 'no', 'nas', 'nos', 'com', 'por', 'para', 'pra', 'um', 'uma', 'ao', 'aos', 'sem', 'que']);

/** Onde a palavra aparece: 0 abre o nome, 1 está no nome, 2 só num sinônimo. */
type WordPlace = 0 | 1 | 2;

interface Posting {
    doc: number;
    place: WordPlace;
}

export interface NearbyIndex {
    docs: readonly NearbyDoc[];
    positions: Map<string, number>;
    childrenOf: Map<string, number[]>;
    depth: Int16Array;
    labels: string[];
    forms: string[][];
    vocabulary: string[];
    masks: Int32Array;
    postings: Map<string, Posting[]>;
    /** Palavra presente em muitos temas ("síndrome", "aguda") não distingue nada sozinha. */
    genericCutoff: number;
    phonetic: Map<string, string[]>;
    compactLabels: { compact: string; grams: Set<string> }[] | null;
    cache: Map<string, NearbyResult>;
}

export function buildNearbyIndex(docs: readonly NearbyDoc[]): NearbyIndex {
    const positions = new Map<string, number>();
    const childrenOf = new Map<string, number[]>();
    const postings = new Map<string, Posting[]>();
    const labels: string[] = [];
    const forms: string[][] = [];
    docs.forEach((doc, index) => {
        positions.set(doc.id, index);
        if (doc.parentId) {
            const siblings = childrenOf.get(doc.parentId);
            if (siblings) siblings.push(index);
            else childrenOf.set(doc.parentId, [index]);
        }
        const label = normalizeTaxonomySearch(doc.label);
        labels.push(label);
        const seen = new Map<string, WordPlace>();
        const addForm = (form: string, inLabel: boolean) => {
            const words = form.split(' ').filter(Boolean);
            const head = words.find(word => !STOPWORDS.has(word));
            for (const word of words) {
                const place: WordPlace = !inLabel ? 2 : word === head ? 0 : 1;
                const known = seen.get(word);
                if (known === undefined || place < known) seen.set(word, place);
            }
        };
        addForm(label, true);
        const aliases = (doc.aliases ?? []).map(normalizeTaxonomySearch);
        for (const alias of aliases) addForm(alias, false);
        forms.push([label, ...aliases]);
        for (const [word, place] of seen) {
            const list = postings.get(word);
            if (list) list.push({ doc: index, place });
            else postings.set(word, [{ doc: index, place }]);
        }
    });
    const depth = new Int16Array(docs.length);
    docs.forEach((doc, index) => {
        let level = 0;
        let parent = doc.parentId;
        const guard = new Set<string>();
        while (parent && !guard.has(parent)) {
            guard.add(parent);
            level += 1;
            const position = positions.get(parent);
            parent = position === undefined ? null : docs[position].parentId;
        }
        depth[index] = level;
    });
    const vocabulary = [...postings.keys()].sort();
    const masks = new Int32Array(vocabulary.length);
    const phonetic = new Map<string, string[]>();
    vocabulary.forEach((word, index) => {
        masks[index] = letterMask(word);
        const key = phoneticKey(word);
        const list = phonetic.get(key);
        if (list) list.push(word);
        else phonetic.set(key, [word]);
    });
    return {
        docs, positions, childrenOf, depth, labels, forms, vocabulary, masks, postings, phonetic,
        genericCutoff: Math.max(12, Math.round(docs.length * 0.008)),
        compactLabels: null,
        cache: new Map(),
    };
}

// ─── Casar uma palavra digitada com o vocabulário ───────────────────────────
function lowerBound(sorted: readonly string[], target: string): number {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (sorted[mid] < target) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

/** Palavra do catálogo → custo de ter sido ela a intenção (0 = igual). */
export function matchTaxonomyWord(index: NearbyIndex, token: string, memo: Map<string, Map<string, number>>): Map<string, number> {
    const remembered = memo.get(token);
    if (remembered) return remembered;
    const found = new Map<string, number>();
    memo.set(token, found);
    const { vocabulary, masks } = index;
    const length = token.length;
    // Palavra que existe no catálogo está certa: "amianto" não é "faminto" mal escrito.
    const known = index.postings.has(token);
    if (known) found.set(token, 0);
    // Ainda digitando: "asbes" já vale como começo de palavra.
    if (length >= 3) {
        for (let i = lowerBound(vocabulary, token); i < vocabulary.length && vocabulary[i].startsWith(token); i += 1) {
            if (!found.has(vocabulary[i])) found.set(vocabulary[i], 1);
        }
    }
    if (known || length < 4) return found;
    for (const word of index.phonetic.get(phoneticKey(token)) ?? []) {
        if (!found.has(word)) found.set(word, SOUND_ALIKE);
    }
    const wholeMax = wholeWordLimit(length);
    const prefixMax = prefixLimit(length);
    const limit = Math.max(wholeMax, prefixMax);
    const mask = letterMask(token);
    const maxMissing = Math.floor(limit / SOUND_ALIKE);
    for (let i = 0; i < vocabulary.length; i += 1) {
        const word = vocabulary[i];
        if (word.length < 3) continue;
        if ((word.length < length ? length - word.length : 0) * REPEATED_LETTER > limit) continue;
        if (word.length > length && (word.length - length) * REPEATED_LETTER > wholeMax && prefixMax === 0) continue;
        if (popCount(mask & ~masks[i]) > maxMissing) continue;
        const { whole, prefix } = editCosts(token, word, limit);
        let cost = Infinity;
        if (whole <= wholeMax) cost = whole;
        // O começo bateu, mas a palavra é maior: vale menos que a palavra inteira.
        if (prefix <= prefixMax && prefix + 1 < cost) cost = prefix + 1;
        if (cost === Infinity) continue;
        const current = found.get(word);
        if (current === undefined || cost < current) found.set(word, cost);
    }
    return found;
}

const significantTokens = (normalized: string) => {
    const all = normalized.split(' ').filter(Boolean);
    const kept = all.filter(token => !STOPWORDS.has(token));
    return kept.length ? kept : all;
};

const isGeneric = (index: NearbyIndex, word: string) => (index.postings.get(word)?.length ?? 0) > index.genericCutoff;

// ─── Camada 1: o que a pessoa quis escrever ─────────────────────────────────
function scoreTypos(index: NearbyIndex, tokens: readonly string[], memo: Map<string, Map<string, number>>): Map<number, number> {
    const matches = tokens.map(token => matchTaxonomyWord(index, token, memo));
    if (matches.some(match => match.size === 0)) return new Map();
    let scores: Map<number, number> | null = null;
    for (const match of matches) {
        const next = new Map<number, number>();
        for (const [word, cost] of match) {
            for (const { doc, place } of index.postings.get(word) ?? []) {
                // Mais barato pelo nome do que por um sinônimo, e pelo começo do nome
                // do que pelo meio: "Diabetes mellitus" antes de "Pré-diabetes".
                const total = cost + place * 0.5;
                const known = next.get(doc);
                if (known === undefined || total < known) next.set(doc, total);
            }
        }
        if (!scores) {
            scores = next;
            continue;
        }
        const merged = new Map<number, number>();
        for (const [doc, cost] of next) {
            const previous = scores.get(doc);
            if (previous !== undefined) merged.set(doc, previous + cost);
        }
        scores = merged;
    }
    return scores ?? new Map();
}

const wordCount = (label: string) => label.split(' ').length;

function findTypos(index: NearbyIndex, tokens: readonly string[], direct: ReadonlySet<number>, memo: Map<string, Map<string, number>>): [number, number][] {
    // Tudo escrito certo e já achou: não há o que corrigir, só ampliar.
    if (direct.size && tokens.every(token => index.postings.has(token))) return [];
    const scores = scoreTypos(index, tokens, memo);
    // Espaço a mais: "asbes tose" é uma palavra só. Só vale quase exato, senão
    // juntar "dor" e "peito" vira "direito".
    if (tokens.length > 1) {
        for (const [doc, cost] of scoreTypos(index, [tokens.join('')], memo)) {
            if (cost > INDEL) continue;
            const known = scores.get(doc);
            if (known === undefined || cost + 1 < known) scores.set(doc, cost + 1);
        }
    }
    let best = Infinity;
    for (const [doc, cost] of scores) if (!direct.has(doc) && cost < best) best = cost;
    if (best === Infinity) return [];
    return [...scores.entries()]
        .filter(([doc, cost]) => !direct.has(doc) && cost <= best + REPEATED_LETTER)
        // Mesmo custo: o nome mais enxuto é o tema; "Reabilitação na doença de Parkinson" é faceta.
        .sort((a, b) => a[1] - b[1]
            || wordCount(index.labels[a[0]]) - wordCount(index.labels[b[0]])
            || index.depth[a[0]] - index.depth[b[0]]
            || index.labels[a[0]].length - index.labels[b[0]].length
            || a[0] - b[0])
        .slice(0, TYPO_LIMIT);
}

const trigrams = (text: string) => {
    const grams = new Set<string>();
    for (let i = 0; i + 3 <= text.length; i += 1) grams.add(text.slice(i, i + 3));
    return grams;
};

/** Último recurso para palavras grudadas: "hipertensaoarterial". */
function findGlued(index: NearbyIndex, token: string, direct: ReadonlySet<number>): number[] {
    if (token.length < 10) return [];
    if (!index.compactLabels) {
        index.compactLabels = index.labels.map((label) => {
            const compact = label.replace(/ /g, '');
            return { compact, grams: trigrams(compact) };
        });
    }
    const wanted = trigrams(token);
    const scored: [number, number][] = [];
    index.compactLabels.forEach(({ grams }, doc) => {
        if (direct.has(doc) || !grams.size) return;
        let shared = 0;
        for (const gram of wanted) if (grams.has(gram)) shared += 1;
        const dice = (2 * shared) / (wanted.size + grams.size);
        if (dice >= 0.6) scored.push([doc, dice]);
    });
    return scored.sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, TYPO_LIMIT).map(([doc]) => doc);
}

// ─── Camada 2: vizinhos ─────────────────────────────────────────────────────
function relatedToAnchors(index: NearbyIndex, anchors: readonly number[], taken: ReadonlySet<number>): number[] {
    const out: number[] = [];
    const add = (doc: number | undefined) => {
        if (doc === undefined || taken.has(doc) || out.includes(doc)) return;
        out.push(doc);
    };
    for (const anchor of anchors) {
        const { parentId, id } = index.docs[anchor];
        // O pai só se a árvore já for específica: "Clínica Médica" não é parente de nada.
        const parent = parentId ? index.positions.get(parentId) : undefined;
        if (parent !== undefined && index.depth[parent] >= 2) add(parent);
        for (const child of (index.childrenOf.get(id) ?? []).slice(0, 4)) add(child);
        for (const sibling of (parentId ? index.childrenOf.get(parentId) : undefined) ?? []) {
            if (sibling !== anchor && index.depth[anchor] >= 3) add(sibling);
        }
    }
    // Quem cita a mesma palavra rara: Asbestose ↔ Mesotelioma ("exposição ao asbesto").
    // De cada nome, só a palavra mais rara: em "Exposição ao amianto" é "amianto",
    // senão "exposição" puxaria tudo o que é exposição.
    const related = new Map<number, number>();
    const frequency = (word: string) => index.postings.get(word)?.length ?? 0;
    for (const anchor of anchors) {
        for (const form of index.forms[anchor]) {
            const words = form.split(' ');
            // Sinônimo comprido ("X no contexto de Y") é descrição, não nome.
            if (words.length > 4) continue;
            const rarest = words
                .filter(word => word.length >= 5 && !STOPWORDS.has(word))
                .sort((a, b) => frequency(a) - frequency(b) || a.localeCompare(b))[0];
            if (!rarest || frequency(rarest) > RARE_WORD) continue;
            const stem = rarest.slice(0, Math.max(5, rarest.length - 2));
            const citing = new Set<number>();
            for (let i = lowerBound(index.vocabulary, stem); i < index.vocabulary.length && index.vocabulary[i].startsWith(stem); i += 1) {
                for (const { doc } of index.postings.get(index.vocabulary[i]) ?? []) citing.add(doc);
            }
            if (citing.size > RARE_WORD) continue;
            for (const doc of citing) {
                // Capítulo inteiro não é vizinho só porque um sinônimo dele cita a palavra.
                if (doc !== anchor && index.depth[doc] >= 2) related.set(doc, (related.get(doc) ?? 0) + 1);
            }
        }
    }
    const byStem = [...related.entries()].sort((a, b) => b[1] - a[1] || index.depth[a[0]] - index.depth[b[0]] || a[0] - b[0]);
    // Metade do espaço para a palavra em comum, para ela não sumir atrás dos irmãos.
    const stemSlots = byStem.slice(0, Math.ceil(RELATED_LIMIT / 2)).map(([doc]) => doc).filter(doc => !taken.has(doc) && !out.includes(doc));
    return [...out.slice(0, RELATED_LIMIT - stemSlots.length), ...stemSlots];
}

function findConcepts(index: NearbyIndex, normalized: string, tokens: readonly string[], taken: ReadonlySet<number>): number[] {
    const padded = ` ${normalized} `;
    const stems = new Set<string>();
    for (const concept of CONCEPTS) {
        const hit = concept.terms.some((term) => {
            if (term.includes(' ') || term.length < 5) return padded.includes(` ${term} `);
            return tokens.some(token => token === term || (token.length >= 5 && editCosts(token, term, INDEL).whole <= INDEL));
        });
        if (hit) concept.stems.forEach(stem => stems.add(stem));
    }
    if (!stems.size) return [];
    const scored = new Map<number, number>();
    for (const stem of stems) {
        // Radical com espaço casa a expressão inteira no nome ("dor torac").
        if (stem.includes(' ')) {
            index.labels.forEach((label, doc) => {
                if (` ${label}`.includes(` ${stem}`)) scored.set(doc, 0);
            });
            continue;
        }
        for (let i = lowerBound(index.vocabulary, stem); i < index.vocabulary.length && index.vocabulary[i].startsWith(stem); i += 1) {
            for (const { doc, place } of index.postings.get(index.vocabulary[i]) ?? []) {
                scored.set(doc, Math.min(scored.get(doc) ?? 2, place));
            }
        }
    }
    return [...scored.entries()]
        .filter(([doc]) => !taken.has(doc))
        .sort((a, b) => a[1] - b[1] || index.depth[a[0]] - index.depth[b[0]] || index.labels[a[0]].length - index.labels[b[0]].length || a[0] - b[0])
        .slice(0, RELATED_LIMIT)
        .map(([doc]) => doc);
}

/** Nada casou inteiro: quem casa com a maior parte das palavras importantes. */
function findPartial(index: NearbyIndex, tokens: readonly string[], taken: ReadonlySet<number>, memo: Map<string, Map<string, number>>): number[] {
    const significant = tokens.filter(token => token.length >= 3 && !isGeneric(index, token));
    if (!significant.length) return [];
    const needed = Math.ceil(significant.length / 2);
    const tally = new Map<number, { hits: number; cost: number }>();
    for (const token of significant) {
        const perDoc = new Map<number, number>();
        for (const [word, cost] of matchTaxonomyWord(index, token, memo)) {
            if (isGeneric(index, word)) continue;
            for (const { doc } of index.postings.get(word) ?? []) {
                const known = perDoc.get(doc);
                if (known === undefined || cost < known) perDoc.set(doc, cost);
            }
        }
        for (const [doc, cost] of perDoc) {
            const entry = tally.get(doc);
            if (entry) {
                entry.hits += 1;
                entry.cost += cost;
            } else tally.set(doc, { hits: 1, cost });
        }
    }
    return [...tally.entries()]
        .filter(([doc, entry]) => entry.hits >= needed && !taken.has(doc))
        .sort((a, b) => b[1].hits - a[1].hits || a[1].cost - b[1].cost || index.depth[a[0]] - index.depth[b[0]] || a[0] - b[0])
        .slice(0, RELATED_LIMIT)
        .map(([doc]) => doc);
}

/** Acima disso de resultados diretos não há o que oferecer: nem precisa montar o índice. */
export const NEARBY_MAX_DIRECT = FEW_RESULTS;

const indexes = new WeakMap<object, NearbyIndex>();
/** Um índice por fonte (a lista ou a árvore do catálogo), montado na primeira busca. */
export function nearbyIndexFor<T extends object>(source: T, toDocs: (source: T) => readonly NearbyDoc[]): NearbyIndex {
    let index = indexes.get(source);
    if (!index) {
        index = buildNearbyIndex(toDocs(source));
        indexes.set(source, index);
    }
    return index;
}

/**
 * O que oferecer além dos resultados diretos. `directIds` vem na ordem em que quem
 * chama já ranqueou: os primeiros são a âncora dos relacionados.
 */
export function findNearbyTopics(index: NearbyIndex, query: string, directIds: readonly string[] = []): NearbyResult {
    const normalized = normalizeTaxonomySearch(query);
    if (!normalized) return EMPTY;
    const key = `${normalized}\n${directIds.join('\n')}`;
    const cached = index.cache.get(key);
    if (cached) return cached;

    const directPositions = directIds.map(id => index.positions.get(id)).filter((doc): doc is number => doc !== undefined);
    const direct = new Set(directPositions);
    const tokens = significantTokens(normalized);

    const memo = new Map<string, Map<string, number>>();
    let scoredTypos: [number, number][] = [];
    let typos: number[] = [];
    let related: number[] = [];
    if (directPositions.length < ENOUGH_DIRECT) {
        scoredTypos = findTypos(index, tokens, direct, memo);
        typos = scoredTypos.map(([doc]) => doc);
        // Quem escreve em linguagem leiga ("dor de cabeça") vem antes de qualquer
        // aproximação por letras, que nesse caso só atrapalha.
        related = findConcepts(index, normalized, tokens, new Set([...direct, ...typos]));
    }
    if (directPositions.length + typos.length <= FEW_RESULTS) {
        // Só o que empata com o mais provável puxa vizinhos: "avestose" é Asbestose, e
        // Atetose aparece como parecida, sem trazer as coreias junto.
        const anchors = directPositions.length
            ? directPositions.slice(0, 2)
            : scoredTypos
                .filter(([doc, cost]) => cost === scoredTypos[0][1] && wordCount(index.labels[doc]) === wordCount(index.labels[scoredTypos[0][0]]))
                .slice(0, 2)
                .map(([doc]) => doc);
        const taken = new Set([...direct, ...typos, ...related]);
        if (anchors.length) related = [...related, ...relatedToAnchors(index, anchors, taken)];
        else if (!related.length) related = findPartial(index, tokens, taken, memo);
        if (!anchors.length && !related.length && tokens.length === 1) typos = findGlued(index, tokens[0], direct);
        related = related.slice(0, RELATED_LIMIT);
    }

    const result: NearbyResult = {
        typos: typos.map(doc => index.docs[doc].id),
        related: related.map(doc => index.docs[doc].id),
    };
    if (index.cache.size >= 40) index.cache.clear();
    index.cache.set(key, result);
    return result;
}
