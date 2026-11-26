/**
 * Bandeiras do Brasil, dos estados (public/flags/{BR|UF}.svg) e dos países (public/flags/world/{iso2}.svg), as mesmas do
 * projeto Mneuma. Decorativa: o nome já
 * está no texto ao lado. Se o arquivo faltar, some sem deixar ícone quebrado.
 */
import { resolvePublicAssetUrl } from '@/lib/publicAssets';
import { cn } from '@/lib/utils';

const SIGLAS = new Set(['BR', 'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO']);

export function Bandeira({ sigla, className }: { sigla: string; className?: string }) {
  const s = sigla.toUpperCase();
  if (!SIGLAS.has(s)) return null;
  return <img src={resolvePublicAssetUrl(import.meta.env.BASE_URL, `flags/${s}.svg`)} alt="" aria-hidden="true" draggable={false} data-bandeira={s}
    onError={(e) => { e.currentTarget.style.display = 'none'; }}
    className={cn('h-[11px] w-auto shrink-0 rounded-[2px] object-cover opacity-85 ring-1 ring-white/10', className)} />;
}

/** Códigos ISO2 com bandeira em public/flags/world (flag-icons, licença MIT, trazidas do projeto Mneuma). */
const PAISES = new Set('ae af al am ao aq ar at au az ba bd be bf bg bi bj bn bo br bs bt bw by bz ca cd cf cg ch ci cl cm cn co cr cu cy cz de dj dk do dz ec ee eg eh er es et fi fj fk fr ga gb ge gh gl gm gn gq gr gt gw gy hn hr ht hu id ie il in iq ir is it jm jo jp ke kg kh kp kr kw kz la lb lk lr ls lt lu lv ly ma md me mg mk ml mm mn mr mw mx my mz na nc ne ng ni nl no np nz om pa pe pg ph pk pl pr ps pt py qa ro rs ru rw sa sb sd se si sk sl sn so sr ss sv sy sz td tf tg th tj tl tm tn tr tt tw tz ua ug us uy uz ve vn vu xk ye za zm zw'.split(' '));

/** Bandeira de um país (ISO2, ex.: "ar"). Decorativa; some se o país não tiver bandeira. */
export function BandeiraPais({ iso2, className }: { iso2: string; className?: string }) {
  const c = iso2.toLowerCase();
  if (!PAISES.has(c)) return null;
  return <img src={resolvePublicAssetUrl(import.meta.env.BASE_URL, `flags/world/${c}.svg`)} alt="" aria-hidden="true" draggable={false} data-bandeira={c}
    onError={(e) => { e.currentTarget.style.display = 'none'; }}
    className={cn('h-[11px] w-auto shrink-0 rounded-[2px] object-cover opacity-85 ring-1 ring-white/10', className)} />;
}
