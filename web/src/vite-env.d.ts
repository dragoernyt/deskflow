/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string;
  readonly VITE_DESKFLOW_ENV?: string;
  readonly VITE_STUDIO_URL?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
declare const __DESKFLOW_VERSION__: string;
