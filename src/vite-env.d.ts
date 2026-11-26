/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** '1' habilita carregar pacotes por estudo (arquivo privado, fora do Git). */
  readonly VITE_LACIR_MODO_PRIVADO?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
