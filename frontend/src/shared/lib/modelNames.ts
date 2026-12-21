const KNOWN: [RegExp, string][] = [
  [/^mlabonne qwen3 ([\d.]+b) abliterated$/i, "Qwen3 $1 Unfiltered"],
  [/^phi 4$/i, "Phi-4"],
  [/^granite 4\.0 micro$/i, "Granite 4.0 Micro"],
];

/** Turns a model file name such as "Qwen3-1.7B-Q8_0" into a name a person would say. */
export function friendlyModelName(name: string) {
  const short = name
    .replace(/\.gguf$/i, "")
    .replace(/[-_. ](?:Q\d\w*|B?F16|F32|FP16)$/i, "")
    .replace(/-GGUF$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  if (!short) return name;
  const known = KNOWN.find(([pattern]) => pattern.test(short));
  return known
    ? short.replace(known[0], known[1])
    : short[0].toUpperCase() + short.slice(1);
}
