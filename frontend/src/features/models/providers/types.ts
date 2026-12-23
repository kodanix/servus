export type ProviderModel = {
  id: string;
  name: string;
  context_window: number;
  max_output_tokens: number;
  tools: boolean;
  temperature: boolean;
  input_per_million: number | null;
  output_per_million: number | null;
};
export type ProviderConnection = {
  id: string;
  name: string;
  kind: "openai" | "compatible";
  endpoint: string;
  local_endpoint: boolean;
  enabled: boolean;
  models: ProviderModel[];
  concurrency: number;
  monthly_budget_usd: number | null;
  has_key: boolean;
  storage: "system" | "session";
  status: "disabled" | "connected" | "needs_key" | "unverified";
  verified_models?: string[];
  verification_error?: string | null;
  last_verified_at?: string | null;
};
export type ProviderUsage = {
  id: string;
  connection_id: string;
  model_id: string;
  created_at: string;
  status: string;
  input_tokens?: number;
  output_tokens?: number;
  cost_usd: number | null;
  reserved_usd: number | null;
};
export const blankModel = (id: string): ProviderModel => ({
  id,
  name: "",
  context_window: 128000,
  max_output_tokens: 8192,
  tools: true,
  temperature: false,
  input_per_million: null,
  output_per_million: null,
});
/** A known service: only its key is missing. Local programs have no key page. */
export type Service = {
  id: string;
  name: string;
  kind: ProviderConnection["kind"];
  endpoint: string;
  key_page: string | null;
};
